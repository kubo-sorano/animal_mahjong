(()=>{
'use strict';
const M=window.MJ,R=window.MJRecords,$=id=>document.getElementById(id),wind=['東','南','西','北'],digits=['一','二','三','四','五','六','七','八','九'],cpuNames=['CPU アオ','CPU ミドリ','CPU アカ'];
const options={difficulty:'normal',mode:'beginner',speed:'normal',sound:'character',soundVolume:70,turnSound:'on',bgm:'auto',bgmVolume:30,avatar:'name',cursor:'mushroom'};
try{Object.assign(options,JSON.parse(localStorage.getItem('mahjong-dojo-options')||'{}'))}catch{}
// A time limit applies only to the current match or room, never to the next lobby.
delete options.timeMode;
options.cursor=options.cursor==='standard'?'standard':'mushroom';
document.documentElement.dataset.cursor=options.cursor;
// Migrate every previous voice selection to the assigned character; retain explicit mute.
options.sound=options.sound==='off'?'off':'character';
options.turnSound=options.turnSound==='off'?'off':'on';
for(const key of ['voiceEn','voiceJa','voiceKansai','characterVoiceV1'])delete options[key];
options.soundVolume=Number.isFinite(Number(options.soundVolume))?Math.max(0,Math.min(100,Number(options.soundVolume))):70;
const BGM=window.MJBGM;
const bgmTracks=BGM.tracks;
options.bgm=options.bgm==='off'?'off':'auto';
options.bgmVolume=Number.isFinite(Number(options.bgmVolume))?Math.max(0,Math.min(100,Number(options.bgmVolume))):30;
options.avatar=M.avatarId(options.avatar);
const savedVoiceChoices=options.characterVoices;
options.characterVoices=Object.fromEntries(M.characterIds.flatMap(id=>typeof savedVoiceChoices?.[id]==='string'&&savedVoiceChoices[id].length<=400?[[id,savedVoiceChoices[id]]]:[]));
// The old regional speech selections are replaced with the Japanese mascot defaults.
if(options.mascotVoiceVersion!==1){options.characterVoices={};options.mascotVoiceVersion=1;}
let clockPausedAt=null,serverClock=null,ronPromptKey='',alertedResult=null,audioContext=null;
let online=null, onlinePoll=null, onlineBusy=false, G=null, timer, token=0, selected=null, riichiMode=false, hintRequested=false, coachCache=null, modalKind='', modalPaused=false;
const fmt=n=>n.toLocaleString('ja-JP');
const esc=s=>String(s).replace(/[&<>"']/g,t=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[t]));
const voiceNames=['ron','chance','tsumo','riichi','pon','chi','kan'];
const voiceBuffers={};
const naturalVoice=window.MJVoice.create(window.speechSynthesis,window.SpeechSynthesisUtterance);
let voiceSettingsRefresh=null;
window.speechSynthesis?.addEventListener?.('voiceschanged',()=>{if(modalKind==='settings'&&$('deviceVoice'))voiceSettingsRefresh?.();});
let voiceActivated=false;
const voiceLoads=new Map();
const mascotMode=window.MJVoice.mascotMode;
const individualModes=M.characterIds.map(mascotMode);
const voiceClip=(kind,mode)=>mode+'-'+kind;
let audioReady=null,voiceSource=null,voiceEpoch=0,seenEffect=null;
const lastCharacterKey='mahjong-dojo-last-character-v1';
let lastOwnCharacter='';try{const id=localStorage.getItem(lastCharacterKey);if(Object.hasOwn(M.characters,id))lastOwnCharacter=id;}catch{}
options.character=M.validCharacter(options.character)?options.character:M.avatarId(options.avatar);
function saveCharacter(id){if(!M.validCharacter(id))return;options.character=id;try{localStorage.setItem('mahjong-dojo-options',JSON.stringify(options))}catch{}}
function rememberOwnCharacter(id){if(id!==lastOwnCharacter){lastOwnCharacter=id;try{localStorage.setItem(lastCharacterKey,id);}catch{}}}
function loadVoiceClip(kind,mode){
 if(!audioContext||!individualModes.includes(mode)||!voiceNames.includes(kind))return Promise.reject(Error('Voice not available'));
 const name=voiceClip(kind,mode);
 if(voiceBuffers[name])return Promise.resolve(voiceBuffers[name]);
 if(!voiceLoads.has(name))voiceLoads.set(name,(async()=>{
  const response=await fetch('/audio/'+name+'.mp3');
  if(!response.ok)throw Error('Voice file missing');
  return voiceBuffers[name]=await audioContext.decodeAudioData(await response.arrayBuffer());
 })().catch(e=>{voiceLoads.delete(name);throw e;}));
 return voiceLoads.get(name);
}
function prepareVoices(mode=options.sound){
 if(!audioContext||mode==='off')return Promise.resolve();
 if(mode==='character'){
  // Preload just the current table (or mascot selected in settings) rather than 56 requests at once.
  const cast=G?.players?.map(p=>p.character)||[$('characterVoice')?.value||options.character];
  return Promise.all([...new Set(cast.map(id=>mascotMode(M.characterId(id))))].map(m=>prepareVoices(m)));
 }
 if(!individualModes.includes(mode))return Promise.resolve();
 return Promise.allSettled(voiceNames.map(kind=>loadVoiceClip(kind,mode)));
}
const musicBuffers=new Map();
let musicSource=null,musicGain=null,musicKey='',musicEpoch=0,voiceDucking=false,voiceDuckTimer=null;
const musicLevel=volume=>volume/100*.7*(voiceDucking ? .42 : 1);
function duckMusic(on){
 clearTimeout(voiceDuckTimer);voiceDuckTimer=null;voiceDucking=on;
 if(musicGain&&audioContext){const [,volume]=selectedMusic();musicGain.gain.setTargetAtTime(musicLevel(volume),audioContext.currentTime,on ? .045 : .18);}
 // A browser may omit the speech end event; always restore the music.
 if(on)voiceDuckTimer=setTimeout(()=>duckMusic(false),3500);
}
function selectedMusic(){
 const draft=modalKind==='settings'&&$('bgm');
 const enabled=(draft?$('bgm').value:options.bgm)!=='off';
 return [enabled?BGM.scene(G,online?.status):'off',draft?Number($('bgmVolume').value):options.bgmVolume];
}
function musicStatus(message){const el=$('bgmPlaybackStatus');if(el)el.textContent=message;const btn=$('enableBgm');if(btn)btn.hidden=audioContext?.state==='running'||options.bgm==='off'||!options.bgmVolume;}
function stopMusic(){
 musicEpoch++;musicKey='';
 if(musicSource){try{musicSource.stop();musicSource.disconnect();musicGain.disconnect();}catch{}}
 musicSource=null;musicGain=null;
}
async function syncMusic(key=selectedMusic()[0],volume=selectedMusic()[1]){
 if(key==='off'||!Object.hasOwn(bgmTracks,key)||volume<=0){stopMusic();musicStatus(key==='normal'&&volume>0?'通常対局のBGMは準備中です。':'BGMは停止中です。');return true;}
 if(audioContext?.state!=='running'){musicStatus('画面をタップすると再生できます。');return false;}
 if(musicKey===key&&musicSource){
  musicGain.gain.setTargetAtTime(musicLevel(volume),audioContext.currentTime,.045);musicStatus('再生中：'+bgmTracks[key].title);return true;
 }
 if(musicKey===key&&!musicSource)return false; // already loading the desired track
 stopMusic();musicKey=key;const epoch=musicEpoch;musicStatus('BGMを読み込み中…');
 try{
  if(!musicBuffers.has(key)){
   musicBuffers.set(key,BGM.load(key,audioContext).catch(e=>{musicBuffers.delete(key);throw e;}));
  }
  const buffer=await musicBuffers.get(key);if(!buffer)throw Error('BGM not available');
  if(epoch!==musicEpoch||audioContext.state!=='running'){if(epoch===musicEpoch)musicKey='';return false;}
  const [current,level]=selectedMusic();
  if(current!==key||!level){if(epoch===musicEpoch)stopMusic();return false;}
  musicSource=audioContext.createBufferSource();musicGain=audioContext.createGain();
  musicSource.buffer=buffer;musicSource.loop=true;musicGain.gain.value=musicLevel(level);
  musicSource.connect(musicGain).connect(audioContext.destination);musicSource.start();musicStatus('再生中：'+bgmTracks[key].title);
  if(key==='lobby'&&!musicBuffers.has('riichi'))musicBuffers.set('riichi',BGM.load('riichi',audioContext).catch(()=>{musicBuffers.delete('riichi');return null;}));
  return true;
 }catch{if(epoch===musicEpoch){stopMusic();musicStatus('BGMを再生できませんでした。設定でBGMをONにし直すか、画面をタップしてください。');}return false;}
}
function unlockAudio(mode=options.sound){
 if(typeof mode!=='string')mode=options.sound;
 voiceActivated=true;
 const [bgm,volume]=selectedMusic();
 if(mode==='off'&&options.turnSound==='off'&&!$('turnSound')&&((options.bgm==='off'&&bgm==='off')||!volume))return Promise.resolve(false);
 try{
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return Promise.resolve(false);
  if(!audioContext)audioContext=new AC();
  audioReady=audioContext.state==='running'?Promise.resolve(true):audioContext.resume().then(()=>audioContext.state==='running').catch(()=>false);
  if(mode==='character')prepareVoices(mode);
  audioReady.then(ok=>{if(ok)syncMusic(...selectedMusic());});
  return audioReady;
 }catch{return Promise.resolve(false);}
}
// A soft, two-note wooden chime; independent of BGM and character voices.
function playTurnChime(){
 if(audioContext?.state!=='running')return false;
 try{
  const now=audioContext.currentTime;
  for(const [note,offset] of [[659.25,0],[880,.12]]){
   for(const [ratio,level,tail] of [[1,.13,.23],[2.76,.024,.09],[5.4,.009,.045]]){
    const osc=audioContext.createOscillator(),gain=audioContext.createGain(),t=now+offset;
    osc.type='sine';osc.frequency.value=note*ratio;
    gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(level,t+.005);gain.gain.exponentialRampToValueAtTime(.0001,t+tail);
    osc.connect(gain).connect(audioContext.destination);osc.start(t);osc.stop(t+tail+.02);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};
   }
  }
  return true;
 }catch{return false;}
}
// A key describes the actual turn, not a redraw of the interface or a polling revision.
function ownTurnKey(game,canTsumo){
 if(!game||game.finished||game.phase!=='human'||game.turn!==0||M.shouldAutoTsumogiri(game.players[0],canTsumo))return '';
 return [game.matchId,game.hands,game.kanCount,game.players.map(p=>p.discards.length+':'+p.melds.length).join(',')].join('|');
}
let lastTurnNotice='';
function updateTurnNotice(canTsumo){
 const key=ownTurnKey(G,canTsumo),status=$('turnStatus');
 status.classList.toggle('own-turn',!!key);
 if(key&&key!==lastTurnNotice&&options.turnSound==='on')playTurnChime();
 lastTurnNotice=key;
}
document.addEventListener('pointerdown',unlockAudio,{passive:true});
document.addEventListener('keydown',unlockAudio);
const characterArtRevision=id=>id==='lukas'?'?v=33':'';
function stampArt(id,kind,cls='stamp-art'){id=M.characterId(id);return '<img class="'+cls+'" src="/characters/stamp-'+id+'-'+kind+'.webp'+characterArtRevision(id)+'" alt="" draggable="false">';}
function avatarHTML(id,name,cpu=false,character){const a=cpu?M.characterId(character):M.avatarId(id);return '<img class="profile-icon" src="/characters/avatar-'+a+'.webp'+characterArtRevision(a)+'" alt="'+esc(M.avatars[a].label)+'" title="'+esc(name||M.avatars[a].label)+'" draggable="false">';}
function characterSelect(id,selected,legacy=false){return '<select id="'+id+'">'+(legacy?'<option value="" '+(!M.validCharacter(selected)?'selected':'')+'>キャラを選んでね</option>':'')+M.characterIds.map(key=>'<option value="'+key+'" '+(key===selected?'selected':'')+'>'+esc(M.characters[key].name)+'（'+esc(M.characters[key].animal)+'）</option>').join('')+'</select>';}
function avatarSelect(id,selected){return '<select id="'+id+'">'+Object.entries(M.avatars).map(([key,v])=>'<option value="'+key+'" '+(key===M.avatarId(selected)?'selected':'')+'>'+v.label+'</option>').join('')+'</select>';}
function stopVoice(){voiceEpoch++;naturalVoice.cancel();duckMusic(false);if(voiceSource){try{voiceSource.stop();}catch{}voiceSource=null;}}
async function playVoice(kind,actor=G?.players?.[0]?.character,volume=options.soundVolume,enabled=options.sound==='character',chosen){
 if(!enabled||volume<=0||!voiceActivated||!voiceNames.includes(kind))return false;
 const id=M.characterId(actor),mode=mascotMode(id),choice=chosen??options.characterVoices[id]??'';
 stopVoice();const serial=voiceEpoch,started=performance.now();
 const release=()=>{if(serial===voiceEpoch)duckMusic(false);};
 const bundled=async()=>{
  if(!audioContext){release();return false;}
  if(audioContext.state!=='running'&&!(await audioReady)){release();return false;}
  if(serial!==voiceEpoch||audioContext.state!=='running'){release();return false;}
  try{
   const buffer=await loadVoiceClip(kind,mode);
   if(serial!==voiceEpoch||audioContext.state!=='running'||performance.now()-started>1650){release();return false;}
   if(!buffer){release();return false;}
   const source=audioContext.createBufferSource(),gain=audioContext.createGain();
   source.buffer=buffer;gain.gain.value=Math.min(1,Math.max(0,volume/100));
   source.connect(gain).connect(audioContext.destination);voiceSource=source;
   source.onended=()=>{if(voiceSource===source){voiceSource=null;release();}try{source.disconnect();gain.disconnect();}catch{}};
   duckMusic(true);source.start();return 'mascot';
  }catch{release();return false;}
 };
 // Play the mascot's own Japanese asset by default on every device.
 // An explicitly chosen Japanese device voice remains an optional alternative.
 if(!choice){
  const fixed=await bundled();if(fixed||serial!==voiceEpoch)return fixed;
 }
 // Use Japanese device speech only as an alternative or fallback.
 duckMusic(true);
 const ok=await naturalVoice.play(kind,mode,volume,choice,760,release);
 if(serial!==voiceEpoch)return false;
 if(ok)return 'natural';
 if(choice)return bundled();
 release();return false;
}
const effectLabels={deal:'配牌',chi:'チー',pon:'ポン',kan:'カン',riichi:'リーチ',ron:'ロン',tsumo:'ツモ'};
function effectText(fx,players=G?.players??[],result=G?.ended){
 const actor=players[fx?.i]??null,source=Number.isInteger(fx?.from)?players[fx.from]:null;
 const label=Object.hasOwn(effectLabels,fx?.kind)?effectLabels[fx.kind]:'対局';
 const actorName=actor?.name||result?.winnerName||'プレイヤー',name=fx?.i===0?'あなた（'+actorName+'）':actorName;
 const fromName=source?.name||result?.fromName||'対戦相手';
 let detail;
 switch(fx?.kind){
  case 'deal':detail='配牌中';break;
  case 'ron':detail=fx.from===0?'あなたの放銃':fromName+'からロン';break;
  case 'tsumo':detail='ツモ和了';break;
  case 'riichi':detail='リーチ宣言・1000点供託';break;
  case 'kan':detail=fx.closed?'暗槓':source?source.name+'の捨て牌をカン':'カン';break;
  case 'chi':case 'pon':detail=source?source.name+'の捨て牌を鳴いた':label+'を宣言';break;
  default:detail='対局の演出';
 }
 return {actor,label,name,detail};
}
function riichiStageHTML(seat=0){
 return '<div class="riichi-stage" data-flight-seat="'+seat+'" aria-label="1000点のリーチ棒を供託"><span class="riichi-stage-center"></span><span class="riichi-stick riichi-stage-stick"></span><span class="riichi-stage-value">1000点供託</span></div>';
}
// A declaration remains visible at the relative seat for the current hand.
 // The shared pool also includes unclaimed points carried over after a draw.
function seatRiichiState(game){
 return Array.from({length:4},(_,i)=>!!(game?.pool>0&&game.players?.[i]?.riichi&&!game.finished&&!(game.phase==='effect'&&game.effect?.kind==='riichi'&&game.effect.i===i)));
}
function renderRiichiPool(){
 const pool=$('centerRiichiPool');pool.hidden=!G.pool;
 $('centerRiichiCount').textContent='×'+G.pool;
 pool.title='供託リーチ棒 '+G.pool+'本（'+fmt(G.pool*1000)+'点）';
 pool.setAttribute('aria-label',pool.title);
 const placed=seatRiichiState(G);
 placed.forEach((visible,i)=>{
  const slot=$('seatRiichi'+i);
  const label=G.players[i].name+'のリーチ棒（1000点）';
  slot.setAttribute('aria-label',label);slot.title=label;
  // A persistent element prevents the placement animation restarting each poll.
  if(slot.hidden===visible)slot.hidden=!visible;
 });
}
const speciesMotion={ren:'🪶',jack:'💦',amara:'🪶',meilin:'🎋',priya:'✦',lukas:'✨',mateo:'✷',isla:'🌿'};
function cutinAnimal(id,kind){return '<div class="cutin-animal" data-species="'+id+'"><div class="cutin-trail" aria-hidden="true"></div><div class="cutin-mark mark-a" aria-hidden="true">'+speciesMotion[id]+'</div><div class="cutin-mark mark-b" aria-hidden="true">'+speciesMotion[id]+'</div>'+'<img class="cutin-art" src="/characters/cutin-'+id+'.webp'+characterArtRevision(id)+'" alt="" draggable="false">'+(['chi','pon','kan'].includes(kind)?'':'<div class="cutin-prop" aria-hidden="true">🀄</div>')+'</div>';}
function effectCardHTML({id,kind,label,name,detail,tiles=[],points=null,seat=0}){
 const win=kind==='ron'||kind==='tsumo',c=M.characters[id],sparkCount=win?22:12;
 const sparks=Array.from({length:sparkCount},(_,j)=>{const angle=2*Math.PI*j/sparkCount,dx=Math.round(Math.cos(angle)*(win?340:250)),dy=Math.round(Math.sin(angle)*(win?210:155));return '<i style="--dx:'+dx+'px;--dy:'+dy+'px;--spark-delay:'+(j%5*35)+'ms;--spark-size:'+(4+(j%4)*2)+'px"></i>';}).join('');
 return '<div class="effect-aura" aria-hidden="true"></div><div class="effect-card"><div class="effect-sparks" aria-hidden="true">'+sparks+'</div><div class="effect-identity">'+cutinAnimal(id,kind)+'<div><span class="effect-character">'+esc(c.name)+'</span><b>'+esc(name)+'</b></div></div><div class="effect-body"><div class="effect-title">'+label+'！</div><p class="effect-detail">'+esc(detail)+'</p>'+(tiles.length?'<div class="effect-tiles">'+tiles.map(t=>tile(t,{cls:'effect-tile'})).join('')+'</div>':'')+(points!=null?'<p class="effect-points">'+(points>0?'+':'')+fmt(points)+' 点（'+(name==='演出サンプル'?'表示例':'あなた')+'）</p>':'')+(kind==='riichi'?riichiStageHTML(seat):'')+'</div><div class="effect-track"><i></i></div></div>';
}
let previewEffectTimer=null;
function dismissEffectPreview(){
 clearTimeout(previewEffectTimer);previewEffectTimer=null;
 const sample=$('effectPreview');if(sample){sample.hidden=true;sample.replaceChildren();}
}
function sampleEffect(kind,id){
 if(!Object.hasOwn(effectLabels,kind))return false;
 const sample=$('effectPreview');if(!sample)return false;
 dismissEffectPreview();
 const win=kind==='ron'||kind==='tsumo',tone=win?'win':kind==='riichi'?'riichi':'call';
 const sampleTiles={chi:[2,3,4],pon:[13,13,13],kan:[31,31,31,31],riichi:[4],ron:[13],tsumo:[13]};
 const detail={chi:'捨て牌をチー',pon:'捨て牌をポン',kan:'暗槓',riichi:'リーチ宣言・1000点供託',ron:'ロン和了',tsumo:'ツモ和了'};
 sample.className='action-effect effect-preview effect-'+tone+' effect-kind-'+kind;
 sample.style.setProperty('--effect-time',M.effectDurations[kind]+'ms');
 sample.innerHTML=effectCardHTML({id,kind,label:effectLabels[kind],name:'演出サンプル',detail:detail[kind],tiles:sampleTiles[kind],points:win?8000:null});
 sample.hidden=false;
 previewEffectTimer=setTimeout(dismissEffectPreview,M.effectDurations[kind]);
 return true;
}
// Simulate the normal dealer-first 4 / 4 / 4 / 1 deal, without revealing opponents' hands.
const dealFlightTime=280;
function dealStartDelay(seat,tileIndex,dealer){
 const order=(seat-dealer+4)%4,pass=Math.floor(tileIndex/4);
 return 80+(pass*4+order)*140+(tileIndex%4)*18;
}
function clearDealAnimation(){
 const layer=$('dealLayer');layer.replaceChildren();layer.hidden=true;
 document.querySelectorAll('.deal-arrival').forEach(tile=>{tile.classList.remove('deal-arrival');tile.style.removeProperty('--deal-arrive-delay');});
}
function renderDealAnimation(fx){
 clearDealAnimation();
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const elapsed=Math.max(0,timeNow()-fx.at);
 if(elapsed>=M.effectDurations.deal)return;
 const layer=$('dealLayer'),scene=layer.parentElement,frame=$('felt').getBoundingClientRect(),center=document.querySelector('.table-center').getBoundingClientRect(),origin=scene.getBoundingClientRect();
 if(!origin.width||!origin.height)return;
 const cx=center.left+center.width/2-origin.left,cy=center.top+center.height/2-origin.top;
 const xOffset=center.width/2+20,yOffset=center.height/2+18;
 const clamp=(x,min,max)=>Math.min(max,Math.max(min,x));
 layer.hidden=false;
 const fragment=document.createDocumentFragment();
 for(let seat=0;seat<4;seat++){
  const rack=seat===0?$('hand'):$('op'+seat),targets=[...rack.querySelectorAll(seat===0?'.tile':'.cpu-hand .back')].slice(0,13);
  const sx=clamp(cx+([0,1].includes(seat)?1:-1)*xOffset,frame.left-origin.left+18,frame.right-origin.left-18);
  const sy=clamp(cy+([0,3].includes(seat)?1:-1)*yOffset,frame.top-origin.top+18,frame.bottom-origin.top-18);
  // Small temporary wall stacks, inside the felt, feed the actual four racks.
  const lastDeparture=dealStartDelay(seat,12,fx.i);
  if(elapsed<lastDeparture){
   const pile=document.createElement('span');pile.className='deal-wall-stack';
   pile.style.cssText='left:'+sx+'px;top:'+sy+'px;--pile-end:'+(lastDeparture-elapsed)+'ms';
   pile.innerHTML='<i></i><i></i><i></i><i></i>';fragment.append(pile);
  }
  targets.forEach((tile,j)=>{
   const delay=dealStartDelay(seat,j,fx.i)-elapsed,end=delay+dealFlightTime;
   if(end<=0)return;
   const r=tile.getBoundingClientRect();if(!r.width||!r.height)return;
   tile.classList.add('deal-arrival');tile.style.setProperty('--deal-arrive-delay',Math.max(0,end-28)+'ms');
   const flying=document.createElement('span');flying.className='deal-flying-tile';flying.dataset.seat=seat;
   const left=r.left-origin.left,top=r.top-origin.top;
   flying.style.cssText='left:'+left+'px;top:'+top+'px;width:'+r.width+'px;height:'+r.height+'px;--from-x:'+(sx-left-r.width/2+(j%4-1.5)*6)+'px;--from-y:'+(sy-top-r.height/2)+'px;--deal-delay:'+delay+'ms;--flight-time:'+dealFlightTime+'ms';
   fragment.append(flying);
  });
 }
 layer.append(fragment);
}
// Recompute paths after responsive layout changes, using the original synchronized start time.
window.addEventListener('resize',()=>{if(G?.phase==='effect'&&G.effect?.kind==='deal')renderDealAnimation(G.effect);});
function renderActionEffect(){
 const el=$('actionEffect'),recent=$('recentAction'),fx=G.effect,valid=!!fx&&Object.hasOwn(effectLabels,fx.kind)&&Number.isInteger(fx.i)&&fx.i>=0&&fx.i<4&&!!G.players[fx.i],active=G.phase==='effect'&&valid;
 el.hidden=!active||fx?.kind==='deal';recent.hidden=!valid||G.phase==='ended'||!!G.finished;
 for(let i=0;i<4;i++)$('character'+i).classList.toggle('effect-actor',active&&fx.i===i);
 if(!active||fx?.kind!=='deal')clearDealAnimation();
 if(!valid||G.phase==='ended'||G.finished){el.replaceChildren();recent.replaceChildren();delete el.dataset.effect;seenEffect=null;return;}
 if(fx.kind==='deal'){
  recent.hidden=true;el.hidden=true;el.replaceChildren();delete el.dataset.effect;
  if(active)seenEffect=fx.id;
  return;
 }
 const {actor,label,name,detail}=effectText(fx);
 const win=fx.kind==='ron'||fx.kind==='tsumo',tone=fx.kind==='ron'&&fx.from===0?'loss':win?'win':fx.kind==='riichi'?'riichi':'call';
 recent.innerHTML='<span class="recent-action-tag">'+label+'</span><b>'+esc(name)+'</b><span class="recent-action-detail">'+esc(detail)+(Number.isInteger(fx.tile)?' ・ '+M.names[fx.tile]:'')+'</span>';
 if(active){
  const id=M.characterId(actor.character,fx.i);
  if(el.dataset.effect!==String(fx.id)||!el.childElementCount){
   el.dataset.effect=String(fx.id);el.className='action-effect effect-'+tone+' effect-kind-'+fx.kind;
   const tiles=fx.tiles?.length?fx.tiles:(Number.isInteger(fx.tile)?[fx.tile]:[]);
   el.innerHTML=effectCardHTML({id,kind:fx.kind,label,name,detail,tiles,points:win&&G.ended?.delta?G.ended.delta[0]:null,seat:fx.i});
   el.style.setProperty('--effect-time',String(Math.max(250,online?fx.until-timeNow():M.effectDurations[fx.kind]))+'ms');
  }
  if(seenEffect!==fx.id){
   seenEffect=fx.id;
   dismissEffectPreview();
   if(win&&G.ended)alertedResult=G.ended.at;
   playVoice(fx.kind,actor.character);
  }
  if(G.last&&fx.from===G.last.i){const river=$('river'+fx.from);const target=river?.children[G.last.index??p(fx.from).discards.indexOf(G.last.d)];target?.classList.add('effect-source');}
  if(['chi','pon','kan'].includes(fx.kind)){const container=fx.i===0?$('myMelds'):$('op'+fx.i);const meld=container?.querySelector('.meld-set:last-child');meld?.classList.add('effect-meld');}
 }else{el.replaceChildren();delete el.dataset.effect;}
}
// Tile faces are positioned individually so small rivers, melds and full hand
// sizes share exactly the same legible, conventional markings.
const pipLayouts={
 1:[[50,50]],2:[[50,23],[50,77]],3:[[20,20],[50,50],[80,80]],
 4:[[25,25],[75,25],[25,75],[75,75]],5:[[25,19],[75,19],[50,50],[25,81],[75,81]],
 6:[[25,16],[75,16],[25,50],[75,50],[25,84],[75,84]],
 7:[[20,11],[50,23],[80,35],[25,61],[75,61],[25,87],[75,87]],
 8:[[25,12],[75,12],[25,37],[75,37],[25,63],[75,63],[25,88],[75,88]],
 9:[[18,15],[50,15],[82,15],[18,50],[50,50],[82,50],[18,85],[50,85],[82,85]]
};
const bambooLayouts={
 2:[[50,27],[50,73]],3:[[50,19],[24,73],[76,73]],
 4:[[25,24],[75,24],[25,76],[75,76]],5:[[23,18],[77,18],[50,50],[23,82],[77,82]],
 6:[[25,17],[75,17],[25,50],[75,50],[25,83],[75,83]],
 7:[[50,13],[25,39],[75,39],[25,63],[75,63],[25,87],[75,87]],
 8:[[17,25,-24],[39,25,24],[61,25,-24],[83,25,24],[17,75,24],[39,75,-24],[61,75,24],[83,75,-24]],
 9:[[18,16],[50,16],[82,16],[18,50],[50,50],[82,50],[18,84],[50,84],[82,84]]
};
function tilePattern(n,sou,red){
 if(sou&&n===1)return '<span class="tile-pattern bird-pattern" aria-hidden="true"><span class="bird-tail"></span><span class="bird-wing"></span><span class="bird-body"></span><span class="bird-head"></span><span class="bird-beak"></span><span class="bird-legs"></span></span>';
 const marks=(sou?bambooLayouts:pipLayouts)[n];
 return '<span class="tile-pattern real-pattern '+(sou?'bamboo-pattern':'circle-pattern')+' count-'+n+'" aria-hidden="true">'+marks.map(([x,y,r=0],i)=>{
  const special=red||(n===5&&i===2)||(sou&&n===7&&i===0)||(sou&&n===9&&i>=3&&i<6)||(!sou&&n===9&&i>=3&&i<6)||(!sou&&n===3&&i===1)||(!sou&&n===1)||(!sou&&n===6&&i<2);
  const green=!sou&&!special&&(n===2&&i===0||n===3&&i===0||n===4&&i<2||n===5&&i<2||n===7&&i<3||n===9&&i>=6);
  return '<i class="real-mark '+(special?'red-mark':green?'green-mark':'')+'" style="--x:'+x+'%;--y:'+y+'%;--rot:'+r+'deg"></i>';
 }).join('')+'</span>';
}
function tile(t,opt={}){
 const actual=t,red=M.isRed(t);t=M.baseTile(t);
 const cl=t<9?'man':t<18?'pin':t<27?'sou':'honor '+(t===33?'red':t===32?'green':t===31?'white':'');
 const n=t%9+1;
 const face=t<9?'<span class="tile-num">'+digits[t]+'</span><span class="tile-suit">萬</span>':t<27?'<span class="tile-caption">'+n+['筒','索'][Math.floor(t/9)-1]+'</span>'+tilePattern(n,t>=18,red) : t===31?'<span class="white-dragon-face" aria-hidden="true"></span>':'<span class="tile-num">'+M.names[t]+'</span>';
 const attr='class="tile '+cl+' '+(red?'aka-dora ':'')+(opt.mini?'mini ':'')+(opt.cls||'')+'" title="'+M.names[actual]+'" aria-label="'+M.names[actual]+(opt.cls?.split(' ').includes('recommended')?'（おすすめ）':'')+'"';
 return opt.button?'<button '+attr+' data-index="'+opt.i+'" '+(opt.disabled?'disabled':'')+'>'+face+'</button>':'<span '+attr+'>'+face+'</span>';
}
// Use the same ivory-and-bamboo visual language as the actual mahjong tiles.
function seatWindTile(t){
 const name=M.names[t],parent=t===27?' dealer-wind':'';
 return '<span class="tile honor seat-wind wind-tile'+parent+'" role="img" aria-label="自風：'+name+'" title="自風：'+name+'"><span class="tile-num" aria-hidden="true">'+name+'</span></span>';
}
const my=()=>G.players[0],p=i=>G.players[i],seat=i=>27+(i-G.dealer+4)%4,roundWind=()=>27,roundName=()=>wind[0]+digits[G.round]+'局',doras=()=>G.indicators.map(M.doraNext);
const allTiles=pl=>[...pl.h,...pl.melds.flatMap(g=>g.tiles),...(pl.draw!=null?[pl.draw]:[])];
function visible(i,extra=[]){return M.counts([...p(i).h,...(p(i).draw!=null?[p(i).draw]:[]),...G.indicators,...G.players.flatMap(pl=>[...pl.melds.flatMap(m=>m.tiles),...pl.discards.filter(d=>!d.taken).map(d=>d.t)]),...extra]);}
function context(i,tsumo,rinshan=false){return {tsumo,seat:seat(i),roundWind:roundWind(),riichi:p(i).riichi,ippatsu:p(i).ippatsu,doras:doras(),last:G.live.length===0&&!rinshan,rinshan}}
function handWithDraw(i){return [...p(i).h,...(p(i).draw!=null?[p(i).draw]:[])];}
function opponents(i){return G.players.filter((_,j)=>i!==j);}
function winScore(i,t,tsumo=false){
 if(online&&i===0&&tsumo)return G.canTsumo?{points:0}:null;
 let pl=p(i),h=tsumo?handWithDraw(i):[...pl.h,t];
 if(!tsumo){let waits=M.waitTiles(pl.h,pl.melds.length,pl.melds);if(!waits.includes(M.baseTile(t))||pl.furiten||pl.discards.some(d=>waits.includes(M.baseTile(d.t))))return null;}
 if(M.shanten(h,pl.melds.length)!==-1)return null;
 const ctx=context(i,tsumo,tsumo&&pl.rinshan); if(pl.riichi)ctx.ura=G.indicators.map((_,j)=>M.doraNext(G.dead[5+j*2])); return M.score(h,pl.melds,t,ctx);
}
function clearTimer(){if(timer){clearTimeout(timer);timer=null;}token++;}
function later(fn,delay){const k=token;clearTimeout(timer);timer=setTimeout(()=>{timer=null;if(k!==token)return;if(modalPaused){later(fn,120);return;}fn();},delay);}
function beginLocalEffect(kind,i,details,resume){
 const fx=M.beginEffect(G,kind,i,details,Date.now(),resume);
 coachCache=null;render();later(()=>{
  if(G.phase!=='effect'||G.effect?.id!==fx.id)return;
  if(resume==='deal'){G.effect=null;draw(i);}
  else if(resume==='reaction'){G.phase='reaction';react(i,fx.tile);}
  else if(resume==='replacement')draw(i,true);
  else if(resume==='turn'){G.phase=i===0?'human':'cpu';if(i===0)M.startClock(G,0,Date.now(),'turn');coachCache=null;render();if(i!==0)later(()=>cpuAct(i),delay());}
  else if(resume==='ended'){G.phase='ended';coachCache=null;render();showResult(true);}
 },M.effectDurations[kind]);
}
function delay(){return options.speed==='fast'?170:options.speed==='slow'?700:360;}
function timeModeEntries(){return [['off',M.timeModes.off],...Object.entries(M.timeModes).filter(([k])=>k!=='off')];}
function timeSelect(id,value='off'){return '<select id="'+id+'">'+timeModeEntries().map(([k,v])=>'<option value="'+k+'" '+(k===value?'selected':'')+'>'+v.label+'</option>').join('')+'</select>';}
function startGame(mode='off'){
 if(online)return;
 clearTimer();closeRonPrompt();closeDialog(true);clearDealAnimation();alertedResult=null;seenEffect=null;lastTurnNotice='';delete $('actionEffect').dataset.effect;$('actionEffect').replaceChildren();stopVoice();const cast=M.assignCharacters([], [options.character]);G={timeMode:M.timeMode(mode,'off'),players:[storedNick()||'ゲスト',...cpuNames].map((name,i)=>({name,character:cast[i],score:25000,h:[],draw:null,melds:[],discards:[],riichi:false,ippatsu:false,furiten:false,rinshan:false,kuikae:[]})),dealer:0,round:0,honba:0,pool:0,log:[],history:[],matchId:crypto.randomUUID(),matchStats:M.newMatchStats(),phase:'initial',turn:0,event:''};showGameScreen();startHand();
}
function startHand(){
 clearTimer();selected=null;riichiMode=false;hintRequested=false;coachCache=null; G.pending=null;G.last=null;G.effect=null;seenEffect=null;G.kanCount=0;G.hands=(G.hands??0)+1;
 const w=M.shuffle();G.dead=w.splice(-14);G.live=w;G.indicators=[G.dead[4]];
 for(let pl of G.players){Object.assign(pl,{h:M.sort(G.live.splice(-13)),draw:null,melds:[],discards:[],riichi:false,ippatsu:false,furiten:false,rinshan:false,kuikae:[]});}
 M.resetClock(G,G.timeMode??'off');G.phase='draw';G.turn=G.dealer;G.event='配牌中';G.handLogStart=G.log.length;beginLocalEffect('deal',G.dealer,{},'deal');
}
function draw(i,replacement=false){
 if(G.phase==='ended')return;
 if(!G.live.length){exhaustive();return;}
 G.turn=i;let pl=p(i);if(!pl.riichi)pl.furiten=false;
 pl.kuikae=[];pl.draw=replacement?G.dead[G.kanCount-1]:G.live.pop(); 
 if(replacement){G.live.pop();}pl.rinshan=replacement;
 G.event=pl.name+'がツモ'; G.phase=i===0?'human':'cpu'; selected=null;riichiMode=false;hintRequested=false;coachCache=null;
 const auto=i===0&&pl.riichi&&M.shouldAutoTsumogiri(pl,!!winScore(i,pl.draw,true));
 if(i===0&&!auto)M.startClock(G,0,Date.now(),'turn');render();
 if(i!==0)later(()=>cpuAct(i),delay());
 else if(auto){later(()=>{
  if(G?.phase==='human'&&G.turn===0&&M.shouldAutoTsumogiri(my(),!!winScore(0,my().draw,true)))discard(0,my().h.length,false,true);
 },options.speed==='fast'?180:500);}

}
function canRiichi(i){if(online&&i===0)return !!G.canRiichi;let pl=p(i);return !pl.riichi&&M.closed(pl.melds)&&pl.score>=1000&&G.live.length>=4&&pl.draw!=null;}
function ranks(i){let h=handWithDraw(i);return (i===0?M.coachRank(h,p(i).melds,visible(i),opponents(i),doras(),{seat:seat(i),roundWind:roundWind(),ownDiscards:p(i).discards,furiten:p(i).furiten,riichi:p(i).riichi,canRiichi:canRiichi(i),score:p(i).score,draw:p(i).draw,bans:p(i).kuikae,live:G.live.length}):M.rank(h,p(i).melds,visible(i),opponents(i),doras(),options.difficulty!=='easy',{seat:seat(i),roundWind:roundWind(),ownDiscards:p(i).discards,furiten:p(i).furiten,riichi:p(i).riichi,canRiichi:canRiichi(i)})).filter(r=>!M.isBanned(r.t,p(i).kuikae));}
function cpuAct(i){
 if(G.phase!=='cpu'||G.turn!==i)return;
 let pl=p(i),t=pl.draw;
 if(t!=null){let score=winScore(i,t,true);if(score){finishWin(i,null,t,score);return;}}
 if(pl.riichi){discard(i,pl.h.length,false);return;}
 // Concealed kan when the hand remains legal and the wall can provide a replacement.
 if(t!=null&&G.kanCount<4&&G.live.length>=2&&options.difficulty!=='easy'){
  const cs=M.counts(handWithDraw(i)),q=cs.findIndex(x=>x===4);
  if(q>=0){makeKan(i,q);return;}
 }
 let ordered=ranks(i),best=ordered[0];if(!best){exhaustive();return;}
 if(options.difficulty==='easy'&&ordered.length>1&&Math.random()<.28)best=ordered[Math.min(ordered.length-1,1+Math.floor(Math.random()*2))];
 else if(options.difficulty==='normal'&&ordered.length>1&&ordered[1].s===best.s&&Math.random()<.12)best=ordered[1];
 let h=handWithDraw(i),idx=h.lastIndexOf(best.t);
 discard(i,idx,canRiichi(i)&&best.s===0);
}
function getCoach(){
 if(coachCache)return coachCache;
 if(G.phase==='human'&&G.turn===0&&handWithDraw(0).length%3===2){
   let r=ranks(0);
   if(my().riichi)r=r.filter(x=>x.t===my().draw);
   const h=handWithDraw(0),after=h.slice();if(r[0])after.splice(after.indexOf(r[0].t),1);
   coachCache={rank:r,best:r[0],goals:M.goals(after,my().melds,{seat:seat(0),roundWind:roundWind(),route:r[0]?.route}),hand:h};
 }else{
   const h=my().h.slice(),s=M.shanten(h,my().melds.length),vis=visible(0),quality=s===0?M.waitQuality(h,my().melds,vis,{seat:seat(0),roundWind:roundWind(),ownDiscards:my().discards,furiten:my().furiten,riichi:my().riichi,doras:doras()}):null,imp=quality||M.improvements(h,my().melds.length,vis,s);
   const plan=M.chooseRoute(h,my().melds.length,vis,{},quality);
   coachCache={rank:[],best:{s,tiles:imp.tiles,total:imp.total,quality,route:plan.route,routes:plan.routes},goals:M.goals(h,my().melds,{seat:seat(0),roundWind:roundWind(),route:plan.route}),hand:h};
 }
 return coachCache;
}
function discard(i,idx,declare=false,automatic=false){
 if(G.turn!==i||!['human','cpu'].includes(G.phase))return;
 const pl=p(i),h=handWithDraw(i);if(idx<0||idx>=h.length||pl.riichi&&idx!==pl.h.length)return;
 const t=h[idx];if(M.isBanned(t,pl.kuikae))return;h.splice(idx,1);
 if(declare&&(!canRiichi(i)||M.shanten(h,pl.melds.length)!==0))return;
 if(i===0){const a=getCoach(),picked=a.rank.find(r=>r.t===t);
  if(a.best?.t!=null)G.log.push({round:roundName(),t,recommended:a.best.t,shanten:picked?.s??0,bestShanten:a.best.s,total:picked?.total??0,bestTotal:a.best.total,good:!!picked&&picked.priority>=a.best.priority-12,reason:why(a.best,a.hand)});
 }
 M.stopClock(G,Date.now());if(pl.riichi)pl.ippatsu=false;
 if(declare){pl.riichi=true;pl.ippatsu=true;pl.score-=1000;G.pool++;}
 pl.h=M.sort(h);pl.draw=null;pl.rinshan=false;pl.kuikae=[];
 let d={t,riichi:declare,taken:false};pl.discards.push(d);G.last={i,d};G.phase='reaction';G.turn=i;
 G.event=pl.name+(declare?'がリーチ！':'：'+M.names[t]+(automatic?'を自動ツモ切り':'を捨てた'));
 selected=null;riichiMode=false;hintRequested=false;coachCache=null;
 if(declare){beginLocalEffect('riichi',i,{tile:t,from:i},'reaction');return;}
 render();later(()=>react(i,t),delay()/2);
}
function callOptions(i,from,t){
 const pl=p(i);if(pl.riichi||G.live.length===0)return [];
 return M.callChoices(pl.h,t,i===(from+1)%4,G.kanCount<4&&G.live.length>=2);
}
function removal(h,ts){let rest=h.slice();for(let t of ts)rest.splice(rest.indexOf(t),1);return rest;}
function evaluateCall(i,from,t,opt){
 const pl=p(i),rest=removal(pl.h,opt.tiles),m=pl.melds.length+1;
 let before=M.shanten(pl.h,pl.melds.length),after=opt.type==='kan'?M.shanten(rest,m):Math.min(...M.uniq(rest).filter(x=>!M.isBanned(x,M.callBans(t,opt))).map(x=>M.shanten(removal(rest,[x]),m)));
 let meldTiles=[...opt.tiles,t],bt=M.baseTile(t),yak=opt.type!=='chi'&&(bt>=31||bt===seat(i)||bt===roundWind()),prevYak=pl.melds.some(g=>g.type!=='chi'&&(M.baseTile(g.tiles[0])>=31||M.baseTile(g.tiles[0])===seat(i)||M.baseTile(g.tiles[0])===roundWind()));
 let terminals=[...rest,...pl.melds.flatMap(g=>g.tiles),...meldTiles].filter(M.terminal).length;
 let tanyao=terminals<=1&&[...pl.melds.flatMap(g=>g.tiles),...meldTiles].every(x=>!M.terminal(x));
 let good=(after<before&&(yak||prevYak||tanyao))||(yak&&after<=before&&before<=2);
 return {...opt,before,after,yak,good,reason:yak?'役牌の3枚組でアガリに必要な役を確保できます。':after<before?'テンパイまでの距離が縮まりますが、鳴くとリーチはできません。':'鳴いても手牌の進みはあまり変わらず、リーチを失うので見送りも有力です。'};
}
function react(from,t,skipHumanRon=false,skipHumanCall=false){
 if(G.phase==='ended')return;
 let order=[1,2,3].map(k=>(from+k)%4);
 for(let i of order){if(i===0&&skipHumanRon)continue;let score=winScore(i,t,false);if(!score)continue;
  if(i===0){G.phase='decision';G.pending={from,t,kind:'ron',score};M.startClock(G,0,Date.now(),'decision');coachCache=null;render();return;}
  finishWin(i,from,t,score);return;
 }
 let cpuCalls=[];for(let i of order)if(i!==0){let c=callOptions(i,from,t).map(o=>evaluateCall(i,from,t,o)).filter(o=>o.good);if(c.length){c.sort((a,b)=>a.after-b.after||Number(b.yak)-Number(a.yak));let o=c[0];if(options.difficulty!=='easy'||Math.random()<.55)cpuCalls.push({i,opt:o});}}
 cpuCalls.sort((a,b)=>Number(b.opt.type!=='chi')-Number(a.opt.type!=='chi')||order.indexOf(a.i)-order.indexOf(b.i));
 const humanOpts=from!==0&&!skipHumanCall?callOptions(0,from,t).map(o=>evaluateCall(0,from,t,o)):[];
 if(humanOpts.length){
  const prioritized=humanOpts.filter(o=>o.type!=='chi'||!cpuCalls.some(c=>c.opt.type!=='chi'));
  const valid=prioritized.filter(o=>o.type==='chi'||!cpuCalls.some(c=>c.opt.type!=='chi'&&order.indexOf(c.i)<order.indexOf(0)));
  if(valid.length){G.phase='decision';G.pending={from,t,kind:'call',opts:valid};M.startClock(G,0,Date.now(),'decision');coachCache=null;render();return;}
 }
 if(cpuCalls.length){makeCall(cpuCalls[0].i,from,t,cpuCalls[0].opt);return;}
 G.phase='draw';draw((from+1)%4);
}
function cancelIppatsu(){for(let pl of G.players)pl.ippatsu=false;}
function makeCall(i,from,t,opt){
 M.stopClock(G,Date.now());G.pending=null;let pl=p(i);pl.h=M.sort(removal(pl.h,opt.tiles));pl.draw=null;pl.melds.push({type:opt.type,tiles:M.sort([...opt.tiles,t]),closed:false,from,called:t});if(G.last)G.last.d.taken=true;
 pl.kuikae=M.callBans(t,opt);cancelIppatsu();G.event=pl.name+'が'+opt.label;G.turn=i;coachCache=null;hintRequested=false;selected=null;
 if(opt.type==='kan'){G.kanCount++;G.indicators.push(G.dead[4+2*G.kanCount]);}
 beginLocalEffect(opt.type,i,{from,tile:t,tiles:pl.melds.at(-1).tiles},opt.type==='kan'?'replacement':'turn');
}
function makeKan(i,t){
 t=M.baseTile(t);if(G.kanCount>=4||G.live.length<2||M.counts(handWithDraw(i))[t]!==4||p(i).riichi)return;
 const tiles=M.tileChoices(handWithDraw(i),[t,t,t,t])[0];if(!tiles)return;
 clearTimer();M.stopClock(G,Date.now());let pl=p(i);pl.h=M.sort(removal(handWithDraw(i),tiles));pl.draw=null;pl.melds.push({type:'kan',tiles,closed:true});cancelIppatsu();G.kanCount++;G.indicators.push(G.dead[4+2*G.kanCount]);G.event=pl.name+'が暗槓';beginLocalEffect('kan',i,{tile:tiles.find(M.isRed)??tiles[0],tiles,closed:true},'replacement');
}
function pass(){
 const d=G.pending;if(!d)return;M.stopClock(G,Date.now());G.pending=null;G.phase='reaction';
 if(d.kind==='ron'){my().furiten=true;coachCache=null;react(d.from,d.t,true,false);}
 else react(d.from,d.t,true,true);
}
function finishWin(i,from,t,score){
 clearTimer();M.stopClock(G,Date.now());G.phase='ended';G.pending=null;let before=G.players.map(x=>x.score),winner=p(i);
 if(from===null){for(let j=0;j<4;j++)if(j!==i){let v=(i===G.dealer||j===G.dealer?score.tsumoDealer:score.tsumoChild)+100*G.honba;p(j).score-=v;winner.score+=v;}}
 else{let v=score.ron+300*G.honba;p(from).score-=v;winner.score+=v;}
 winner.score+=1000*G.pool;G.pool=0;G.event=winner.name+'が'+(from===null?'ツモ！':'ロン！');
 const hand=from===null?handWithDraw(i):[...winner.h,t];
 G.ended={at:Date.now(),from,winTile:t,winnerName:winner.name,fromName:from===null?null:p(from).name,title:(i===0?'アガリ！':winner.name+'のアガリ'),subtitle:from===null?'ツモ和了':'ロン和了 ・ '+p(from).name+'の放銃',score,hand:M.sort(hand),melds:winner.melds,winner:i,delta:G.players.map((x,j)=>x.score-before[j]),repeat:i===G.dealer,draw:false};
 saveResultDetails();G.history.push({round:roundName(),...G.ended});coachCache=null;beginLocalEffect(from===null?'tsumo':'ron',i,{from,tile:t},'ended');
}
function exhaustive(){
 clearTimer();M.stopClock(G,Date.now());G.phase='ended';G.pending=null;G.effect=null;const tenpai=G.players.map(pl=>M.shanten(pl.h,pl.melds.length)===0),n=tenpai.filter(Boolean).length,before=G.players.map(x=>x.score);
 if(n>0&&n<4)G.players.forEach((pl,i)=>pl.score+=tenpai[i]?3000/n:-3000/(4-n));
 G.event='流局';G.ended={at:Date.now(),title:'流局',subtitle:'山の牌がなくなりました。テンパイ：'+(tenpai.map((v,i)=>v?p(i).name:null).filter(Boolean).join('、')||'なし'),tenpai,repeat:tenpai[G.dealer],draw:true,delta:G.players.map((x,i)=>x.score-before[i])};saveResultDetails();G.history.push({round:roundName(),...G.ended});coachCache=null;render();showResult(true);
}
function saveResultDetails(){
 const e=G.ended;if(!e)return;
 e.roundLabel=roundName()+' '+G.honba+'本場';
 e.resultPlayers=G.players.map((pl,i)=>({name:pl.name,score:pl.score,wind:wind[seat(i)-27]}));
 M.trackMatchRound(G);
}
function matchOverAfter(){return !!G?.ended&&(G.players.some(pl=>pl.score<0)||G.round===3&&!G.ended.repeat);}
function advance(){
 if(online){sendAction('advance');return;}
 closeDialog(true);if(matchOverAfter()){showFinal();return;}
 G.previousResult=G.ended;G.ended=null;
 if(G.previousResult.repeat){G.honba++;}
 else{G.dealer=(G.dealer+1)%4;G.round++;G.honba=G.previousResult.draw?G.honba+1:0;}
 startHand();
}
function meldHTML(ms,owner=0){
 return ms.map(g=>{
  const type=g.closed?'暗槓':({chi:'チー',pon:'ポン',kan:'明槓'}[g.type]||'副露');
  const ts=g.tiles.slice(),from=g.from==null?null:(g.from-owner+4)%4;
  // Older saved chi melds may not know the called tile; keep them upright instead of guessing.
  const called=g.called??(g.type==='chi'?null:ts[0]);
  let calledAt=-1;
  if(!g.closed&&from&&called!=null&&ts.includes(called)){
   ts.splice(ts.indexOf(called),1);
   calledAt=from===3?0:from===2?1:ts.length;
   ts.splice(calledAt,0,called);
  }
  const slots=ts.map((t,j)=>'<span class="meld-slot'+(j===calledAt?' called':'')+'">'+(g.closed&&(j===0||j===ts.length-1)?'<span class="tile mini meld-back" title="暗槓 '+M.names[t]+'" aria-label="暗槓の伏せ牌"></span>':tile(t,{mini:true}))+'</span>').join('');
  return '<span class="meld-set" role="group" aria-label="'+type+' '+g.tiles.map(t=>M.names[t]).join('・')+'" title="'+type+' '+g.tiles.map(t=>M.names[t]).join('・')+'">'+slots+'</span>';
 }).join('');
}
function portraitLabel(c){return c.animal+'（'+M.names[c.portraitTile]+'を持つ）';}
function characterProfile(pl,i=0){return M.characters[M.characterId(pl?.character,i)];}
function countryFlag(c){return '<img class="country-flag" src="/characters/flag-'+c.flag+'.webp" alt="'+esc(c.country)+'" title="'+esc(c.country)+'">';}
function renderCharacters(){
 const positions=['自分','右家','対面','左家'];
 for(let i=0;i<4;i++){
  const pl=p(i),id=M.characterId(pl.character,i),c=M.characters[id],active=G.turn===i&&G.phase!=='ended',el=$('character'+i);
  el.classList.toggle('current',active);el.dataset.character=id;
  el.title=c.name+'（'+c.animal+'・'+c.country+'） / '+pl.name;
  el.setAttribute('aria-label',positions[i]+' '+c.name+' '+pl.name);
  const portrait='<div class="portrait-anchor"><span class="character-portrait char-'+id+'" role="img" aria-label="'+esc(portraitLabel(c))+'"></span></div>';
  const meta='<span class="character-meta"><strong>'+c.name+'</strong>'+countryFlag(c)+'</span>';
  if(i===0){
   rememberOwnCharacter(id);
   // Keep the stamp rail separate: its reserved height must never stretch the portrait card.
   el.innerHTML='<div class="self-stamp-rail"></div><div class="self-character-panel">'+portrait+meta+'</div>';
   el.querySelector('.self-stamp-rail').append(stampSeatSlots[i]);
   continue;
  }
  const avatar=avatarHTML(pl.avatar,pl.name,online?!pl.isHuman:true,id);
  el.innerHTML='<span class="seat-position">'+positions[i]+'</span>'+portrait+'<div class="seat-identity">'+meta+'<div class="seat-player">'+seatWindTile(seat(i))+'<span class="opp-avatar">'+avatar+'</span><b title="'+esc(pl.name)+'">'+esc(pl.name)+'</b></div><span class="seat-score">'+fmt(pl.score)+(pl.riichi?' <span class="seat-riichi">立直</span>':'')+'</span></div>';
  el.querySelector('.portrait-anchor').prepend(stampSeatSlots[i]);
 }
}
function render(){
 if(!G)return;
 syncMusic();
 if(G.phase==='ended')saveCompletedMatch();
 renderCharacters();
 $('roundTitle').textContent=roundName();$('centerRound').textContent=roundName();$('roundMeta').textContent=G.honba+'本場 ・ リーチ棒 '+G.pool;
 $('wallCount').textContent=G.live.length;$('centerRemaining').textContent=G.live.length;
 $('turnStatus').innerHTML='<i></i>'+ (G.phase==='effect'?(effectLabels[G.effect?.kind]??'対局')+'演出中':G.phase==='ended'?'局終了':G.phase==='decision'?'あなたの選択':G.phase==='reaction'?'鳴き・和了の確認中':G.turn===0&&G.phase==='human'?'あなたの番':esc(p(G.turn).name)+'の番');
 $('centerScores').innerHTML=G.players.map((pl,i)=>'<span class="'+(G.turn===i?'active':'')+'">'+wind[seat(i)-27]+' '+fmt(pl.score)+'</span>').join('');
 $('doraTiles').innerHTML=G.indicators.map(t=>tile(t,{mini:true})).join('');
 for(let i=1;i<4;i++){let pl=p(i);$('op'+i).innerHTML='<div class="op-tiles"><div class="cpu-hand">'+Array.from({length:pl.h.length+(pl.draw!=null?1:0)},()=>'<span class="back"></span>').join('')+'</div>'+ (pl.melds.length?'<div class="op-melds">'+meldHTML(pl.melds,i)+'</div>':'')+'</div>';}
 for(let i=0;i<4;i++)$('river'+i).innerHTML=p(i).discards.map(d=>tile(d.t,{mini:true,cls:(d.taken?'taken ':'')+(d.riichi?'riichi ':'')+(G.last?.d===d?'last ':'')+((G.phase==='ended'||G.phase==='effect'&&G.effect?.kind==='ron')&&G.last?.d===d&&resultInfo(G.ended).kind==='ron'?'ron-hit':'')})).join('');
 $('eventBanner').textContent=G.event;$('myName').textContent=my().name;document.querySelector('.player-avatar').innerHTML=avatarHTML(online?my().avatar:options.avatar,my().name);$('myScore').textContent=fmt(my().score);$('myWind').innerHTML=seatWindTile(seat(0));$('myRiichi').hidden=!my().riichi;$('myMelds').innerHTML=meldHTML(my().melds);
 renderRiichiPool();renderResultNotice();renderHand();renderDecision();renderActionEffect();renderCoach();updateClock();
}
function timeNow(){
 if(online&&serverClock)return serverClock.now+performance.now()-serverClock.local;
 return clockPausedAt??Date.now();
}
function localTimeout(){
 if(online||modalPaused||!G?.clock||Date.now()<G.clock.deadline)return false;
 if(G.phase==='human'){
  const i=M.timeoutIndex(my());discard(0,i,false);G.event+='（時間切れ）';$('eventBanner').textContent=G.event;
 }else if(G.phase==='decision'){
  pass();G.event+='（時間切れで見送り）';$('eventBanner').textContent=G.event;
 }else return false;
 return true;
}
function updateClock(){
 updateRonClock();const el=$('turnClock');if(!G||online&&online.status!=='game'||G.timeMode==='off'||!G.timeMode){el.hidden=true;return;}
 if(localTimeout())return;
 el.hidden=false;
 const c=G.clock;
 if(!c){
  $('clockName').textContent=G.phase==='effect'?'演出中（時間は進みません）':G.phase==='ended'?'局終了':G.phase==='reaction'?'鳴き・和了の確認中':G.phase==='human'&&my().riichi?'リーチ中・自動ツモ切り':'次の操作を待機中';
  $('clockSeconds').textContent='–';$('clockReserve').textContent='';$('clockProgress').value=0;el.classList.remove('urgent');return;
 }
 const now=timeNow(),remain=Math.max(0,c.deadline-now),base=Math.max(0,c.start+c.base-now),reserve=Math.max(0,remain-base);
 const own=c.i===0;
 $('clockName').textContent=(own?'あなた':p(c.i).name)+(c.kind==='decision'?'の選択時間':'の打牌時間')+(!online&&modalPaused?'（一時停止）':'');
 $('clockSeconds').textContent=Math.ceil(base/1000)+'秒';
 $('clockReserve').textContent=G.timeMode==='bank'?'＋持ち時間 '+Math.ceil(reserve/1000)+'秒':'';
 $('clockProgress').value=remain/(c.base+c.bank);
 el.classList.toggle('urgent',remain<=5000);
}
function showing(){return options.mode!=='off'&&(options.mode!=='ask'||hintRequested);}
function renderHand(){
 const isMy=G.phase==='human',pl=my(),h=handWithDraw(0),canTsumo=isMy&&pl.draw!=null&&!!winScore(0,pl.draw,true),auto=isMy&&M.shouldAutoTsumogiri(pl,canTsumo),advisor=isMy?getCoach():null,rec=riichiMode?advisor?.rank.find(x=>x.s===0)?.t:advisor?.best?.t,riichiCandidates=riichiMode&&advisor?advisor.rank.filter(x=>x.s===0).map(x=>x.t):[];
 $('hand').innerHTML=h.map((t,i)=>tile(t,{button:true,i,disabled:!isMy||auto||M.isBanned(t,pl.kuikae)||(pl.riichi&&i!==pl.h.length)||(riichiMode&&!riichiCandidates.includes(t)),cls:(pl.draw!=null&&i===h.length-1?'drawn ':'')+(selected===i?'selected ':'')+(isMy&&!auto&&!canTsumo&&showing()&&t===rec&&i===h.lastIndexOf(t)&&(!riichiMode||riichiCandidates.includes(t))?'recommended':'')})).join('');
 $('hand').querySelectorAll('button').forEach(el=>el.onclick=()=>{const i=Number(el.dataset.index);if(selected===i)doDiscard(i);else{selected=i;renderHand();}});
 $('coachToggle').textContent=options.mode==='off'?'ヒント OFF':options.mode==='ask'&&!hintRequested?'ヒント表示':'ヒント ON';$('coachToggle').classList.toggle('active',showing());
 const guide=G.phase==='effect'?(G.effect?.kind==='deal'?'配牌中です。少しお待ちください。':'宣言の演出中です。少しお待ちください。'):G.phase==='ended'?'局が終了しました。':G.phase==='decision'?'鳴き・ロンを選択できます。':auto?'リーチ中：自動ツモ切りします。':isMy&&pl.riichi&&canTsumo?'ツモできます！ 和了するか見送るか選択してください。':pl.riichi?'リーチ中：自動ツモ切り・ロンとツモは手動。':!isMy?(online?'ほかのプレイヤーの操作を待っています…':'CPUの打牌を待っています…'):riichiMode?'リーチできる牌を選んでください。':'牌をクリックで選択、もう一度クリックで捨てる。';
 $('turnGuide').textContent=guide;updateTurnNotice(canTsumo);
 const btns=[];
 if(isMy&&!auto){
   if(canTsumo)btns.push(['tsumo','ツモ','primary',false]);
   if(canRiichi(0)&&advisor?.rank.some(x=>x.s===0))btns.push(['riichi',riichiMode?'取消':'リーチ','',false]);
   if(!pl.riichi&&pl.draw!=null&&G.kanCount<4&&G.live.length>=2&&M.counts(h).some(x=>x===4))btns.push(['ankan','暗槓','',false]);
   btns.push(['discard',pl.riichi&&canTsumo?'見送ってツモ切り':riichiMode?'リーチ宣言':'捨てる',pl.riichi&&canTsumo?'':'primary',!(pl.riichi&&canTsumo)&&selected===null]);
 }
 $('actionGroup').innerHTML=btns.map(([id,label,cls,disabled])=>'<button id="act-'+id+'" class="'+cls+'" '+(disabled?'disabled':'')+'>'+label+'</button>').join('');
 if($('act-discard'))$('act-discard').onclick=()=>doDiscard(pl.riichi&&canTsumo?pl.h.length:selected);
 if($('act-riichi'))$('act-riichi').onclick=()=>{riichiMode=!riichiMode;selected=null;renderHand();};
 if($('act-tsumo'))$('act-tsumo').onclick=()=>{if(localTimeout())return;let s=winScore(0,my().draw,true);if(s){if(online)sendAction('tsumo');else finishWin(0,null,my().draw,s)}};
 if($('act-ankan'))$('act-ankan').onclick=()=>{if(localTimeout())return;let q=M.counts(handWithDraw(0)).findIndex(x=>x===4);if(online)sendAction('ankan',{tile:q});else makeKan(0,q);};
 if(G.phase==='effect'&&G.effect?.kind==='deal')renderDealAnimation(G.effect);
}
function doDiscard(i){if(localTimeout())return;if(i==null||G.phase!=='human')return;if(online)sendAction('discard',{index:i,riichi:riichiMode});else discard(0,i,riichiMode);}
function closeRonPrompt(){const a=$('ronPrompt');if(a?.open)a.close();ronPromptKey='';}
function updateRonClock(){
 const el=$('ronPromptTime');if(!$('ronPrompt').open||!el)return;
 const c=G?.clock,seconds=c?Math.max(0,Math.ceil((c.deadline-timeNow())/1000)):null;
 el.textContent=seconds===null?'制限時間なし':seconds===0?'時間切れの処理中':'残り '+seconds+' 秒';
 el.classList.toggle('urgent',seconds!==null&&seconds<=5);
}
$('ronPrompt').addEventListener('cancel',e=>e.preventDefault());
function renderDecision(){
 const el=$('decision'),d=G.pending,active=G.phase==='decision'&&d;
 el.hidden=!active||d.kind==='ron';
 if(!active||d.kind!=='ron')closeRonPrompt();
 if(!active)return;
 if(d.kind==='ron'){
  const key=[G.hands??roundName(),G.honba,d.from,d.t,G.players[d.from].discards.length].join(':');
  const prompt=$('ronPrompt');
  if(ronPromptKey!==key||!prompt.open){
   ronPromptKey=key;
   $('ronPromptContent').innerHTML='<div class="ron-opportunity"><p class="ron-kicker">和了のチャンス</p><h2 id="ronPromptHeading" tabindex="-1">ロンできます！</h2><div class="ron-discard">'+tile(d.t)+'<div><strong>'+M.names[d.t]+'</strong><span>'+esc(p(d.from).name)+'の捨て牌</span></div></div><div id="ronPromptTime" class="ron-prompt-time"></div><button id="ronBtn" class="ron-confirm">ロン</button><button id="passBtn" class="ron-pass">見送る</button><p class="ron-furiten">見送るとフリテンになる場合があります。</p></div>';
   $('ronBtn').onclick=()=>{if(localTimeout())return;online?sendAction('ron'):finishWin(0,d.from,d.t,d.score);};
   $('passBtn').onclick=()=>{if(localTimeout())return;online?sendAction('pass'):pass();};
   if(!prompt.open)prompt.showModal();
   $('ronPromptHeading').focus({preventScroll:true});playVoice('chance');
  }
  updateRonClock();return;
 }
 el.innerHTML='<strong>'+M.names[d.t]+'を鳴きますか？</strong>'+d.opts.map((o,i)=>'<button data-call="'+i+'" class="'+(o.good?'primary':'')+'">'+o.label+(o.type==='chi'||[...o.tiles,d.t].some(M.isRed)||d.opts.filter(x=>x.type===o.type).length>1?' '+M.sort([...o.tiles,d.t]).map(t=>M.short[t]).join('・'):'')+'</button>').join('')+'<button id="callPassBtn">見送る</button>';
 el.querySelectorAll('[data-call]').forEach(b=>b.onclick=()=>{if(localTimeout())return;online?sendAction('call',{index:Number(b.dataset.call)}):makeCall(0,d.from,d.t,d.opts[Number(b.dataset.call)]);});
 $('callPassBtn').onclick=()=>{if(localTimeout())return;online?sendAction('pass'):pass();};
}
function shanText(s){return s===-1?'完成':s===0?'テンパイ':s+'シャンテン'}
function why(best,h){
 if(!best||best.t==null)return '';let c=M.counts(h),t=M.baseTile(best.t),neighbors=t<27&&[t-2,t-1,t+1,t+2].filter(x=>x>=0&&x<27&&Math.floor(x/9)===Math.floor(t/9)).some(x=>c[x]);
 if(best.s===0){const q=best.quality;if(q&&!q.total)return q.shapeTotal?'形はテンパイですが、役がなくアガれない待ちです。役を作れる形への変更も検討しましょう。':'形はテンパイですが、見えていない待ち牌がありません。';return 'この牌を切るとテンパイ。残り最大'+best.total+'枚。'+(q?.furiten?' フリテンになるのでロン不可（ツモのみ）。':q?.ronTotal?' ロンできる待ちもあります（門前の場合はリーチ宣言を含む評価）。':' ツモでアガれる待ちです。');}
 let lead=c[t]===1&&t>=27?'他の牌と組にしにくい孤立した字牌です。':c[t]===1&&t<27&&!neighbors?'周りに組める牌が少ない孤立牌です。': '組み合わせを残して、手牌全体の完成に近づけやすい候補です。';
 if(t>=27&&c[t]===1){
  const han=M.honorHan(t,{seat:seat(0),roundWind:roundWind()});
  if(!han)lead='オタ風（自風・場風ではない風牌）で、3枚集めても役牌の役になりません。孤立しているため切りやすい候補です。';
  else if(best.unseen<2)lead='役牌ですが、見えていない同じ牌が'+best.unseen+'枚なので、刻子にできる見込みが低いです。';
  else lead='役牌ですが、牌効率・待ち・ドラ・安全性を合わせて評価するとこの打牌が有力です。';
 }
 if(best.discardDora===0&&h.some(M.isRed))lead+=' 赤ドラを手に残せます。';
 if(opponents(0).some(x=>x.riichi)&&best.risk<=35)lead='相手がリーチしています。公開されている捨て牌も考慮して、安全性も重視した候補です。';
 return lead+' 切った後は'+shanText(best.s)+'、有効牌は最大'+best.total+'枚。'+(best.route&&best.route.s!==best.s?' 最短の形だけでなく、'+M.routeLabels[best.route.kind]+'（'+shanText(best.route.s)+'・有効牌'+best.route.total+'枚）を重視。':'')+(best.lookahead?' 次の有効牌を引いた後の待ちも比較しました（平均約'+best.lookahead.averageWait.toFixed(1)+'枚）。':'');
}
function riskText(t){let risk=M.danger(t,opponents(0),visible(0));let threats=opponents(0).filter(pl=>pl.riichi);
 if(threats.length&&threats.every(pl=>pl.discards.some(d=>M.baseTile(d.t)===M.baseTile(t))))return ['現物',''];
 if(risk>=80)return ['要注意','high'];if(risk>=40)return ['注意','warn'];return ['比較的低め',''];
}
function targetHTML(a,best){
 const hand=a.hand.slice();if(best?.t!=null){const i=hand.indexOf(best.t);if(i>=0)hand.splice(i,1);}
 const target=M.coachTarget(hand,my().melds,best,visible(0),{seat:seat(0),roundWind:roundWind(),score:my().score,live:G.live.length,canRiichi:canRiichi(0),riichi:my().riichi,doras:doras(),threat:opponents(0).some(p=>p.riichi)});
 return '<div class="coach-target"><div class="target-label">目指している役・方針</div><strong>'+esc(target.title)+'</strong><p>'+esc(target.detail)+'</p></div>';
}
function renderCoach(){
 let el=$('coachContent');$('coachStatus').textContent=showing()?'分析中':'非表示';
 if(!showing()){el.innerHTML='<div class="empty-coach"><div class="empty-icon">✦</div><h3>自分の力で考える</h3><p>ヒントを表示すると、今の手牌の分析を確認できます。</p><button class="outline" id="showHint">ヒントを表示</button></div>';$('showHint').onclick=()=>{if(options.mode==='off')options.mode='beginner';hintRequested=true;renderHand();renderCoach();};return;}
 if(G.phase==='effect'&&G.effect?.kind==='deal'){el.innerHTML='<div class="recommend-card"><div class="eyebrow">配牌中</div><h3>'+roundName()+' が始まります</h3><p class="reason">配牌の演出が終わると手牌を分析します。</p></div>';return;}
 if(G.phase==='effect'){const fx=G.effect,{label,name,detail}=effectText(fx);el.innerHTML='<div class="recommend-card"><div class="eyebrow">対局の動き</div><div class="rec-main"><strong>'+esc(name)+'の'+label+'</strong></div><p class="reason">'+esc(detail)+'</p></div><p class="muted">'+(fx?.resume==='ended'?'演出後に局の結果を表示します。':'演出後に対局を再開します。')+'</p>';return;}
 if(G.phase==='ended'){let e=G.ended;el.innerHTML='<div class="recommend-card"><div class="eyebrow">対局結果</div><h3>'+esc(e.title)+'</h3><p class="reason">'+esc(e.subtitle)+'</p><button class="outline" id="openResult">結果を見る</button></div><p class="muted">打牌ログから、牌効率の観点で選択を振り返れます。</p>';$('openResult').onclick=G.finished?showFinal:()=>showResult();return;}
 const a=getCoach(),best=a.best,s=best?.s??0,turn=G.phase==='human',d=G.pending,furiten=(!turn&&M.waitTiles(my().h,my().melds.length,my().melds).some(t=>my().discards.some(x=>M.baseTile(x.t)===t)))||my().furiten;
 let content='<div class="metricrow"><div class="metric"><span>'+(turn?'推奨打牌後':'現在の手牌')+'</span><strong>'+ (s===0?'テンパイ':s===-1?'完成':s+' <small>シャンテン</small>')+'</strong><p>'+(s<=0?'あと1枚でアガリの形':'テンパイまであと '+s+' 段階')+'</p></div><div class="metric"><span>有効牌（見えていない）</span><strong>'+ (best?.total??0)+' <small>枚</small></strong><p>'+(s===0?'役のある待ち牌（残り最大）':'手が進む牌の最大数')+'</p></div></div>';
 if(d){content+='<div class="recommend-card"><div class="eyebrow">鳴き・和了のアドバイス</div><div class="rec-main">'+tile(d.t)+'<div><strong>'+(d.kind==='ron'?'ロンがおすすめ':d.opts.some(o=>o.good)?d.opts.find(o=>o.good).label+'を検討':'見送りがおすすめ')+'</strong></div></div><p class="reason">'+(d.kind==='ron'?'役があり、ロンできます。':esc(d.opts.find(o=>o.good)?.reason||d.opts[0].reason))+'</p></div>';}
 else if(turn&&my().draw!=null&&winScore(0,my().draw,true))content+='<div class="recommend-card"><div class="eyebrow">アガリ</div><div class="rec-main">'+tile(my().draw)+'<strong>ツモできます！</strong></div><p class="reason">役が成立しています。「ツモ」でアガりましょう。</p></div>';
 else if(turn&&best?.t!=null){const [risk,cl]=riskText(best.t);content+='<div class="recommend-card discard-recommend-card"><div class="eyebrow">おすすめの捨て牌</div><div class="rec-main">'+tile(best.t)+'<div><strong>'+M.names[best.t]+'</strong><span>危険度の目安：'+risk+'</span></div></div><p class="reason">'+esc(why(best,a.hand))+'</p>'+targetHTML(a,best)+'</div>';}
 else content+=targetHTML(a,best)+'<p class="muted">次のツモ牌が来ると、捨てる牌の候補を比較します。</p>';
 const visibleCounts=visible(0),details=s===0?best?.quality?.details:best?.tiles?.map(t=>({t,remain:Math.max(0,4-visibleCounts[t])}));
 if(details?.length)content+='<div class="effective"><div class="section-heading">'+(s===0?'待ち牌・残り枚数':'有効牌・残り枚数')+'<small>'+details.length+'種類</small></div><div class="counted-tiles">'+details.map(x=>'<div class="counted-tile '+(x.remain===0?'exhausted':'')+'">'+tile(x.t,{mini:true})+'<strong>'+x.remain+'枚</strong>'+(s===0?'<small>'+(x.remain===0?'残りなし':x.ron?'ロン可':x.tsumo?'ツモのみ':'役なし')+'</small>':'')+'</div>').join('')+'</div><p class="muted">見えていない枚数の上限です。'+(s===0?' 門前はリーチ可能時のリーチも含めて評価。'+((furiten||best.quality?.furiten)?' フリテン中はロンできません。':''):'')+'</p></div>';
 if(s===0&&best?.quality){const q=best.quality;content+='<div class="wait-breakdown"><span>ロン待ち（最大）<b>'+q.ronTotal+'枚</b></span><span>ツモ待ち（最大）<b>'+q.tsumoTotal+'枚</b></span></div>'+(!q.total?'<p class="muted">'+(q.shapeTotal?'形はテンパイですが、役のある有効な待ちがありません。':'待ち牌はすべて見えており、残り枚数は0枚です。')+'</p>':'');}
 if(turn&&a.rank.length>1){content+='<div><div class="section-heading">ほかの打牌候補 <small>総合評価順</small></div>'+a.rank.filter(r=>r.t!==best.t).slice(0,options.mode==='advanced'?4:2).map(r=>{let [risk,cl]=riskText(r.t);return '<div class="candidate">'+tile(r.t,{mini:true})+'<div><b>'+M.names[r.t]+'</b><br><small>'+shanText(r.s)+' ・ '+r.total+'枚'+(r.quality?.furiten?' ・ フリテン':r.s===0&&!r.total?' ・ アガリ待ちなし':'')+'</small></div><span class="risk '+cl+'">'+risk+'</span></div>'}).join('')+'</div>';}
 if(best?.route&&best.routes?.length>1){const comparable=best.routes.filter(r=>r.kind!=='kokushi'||r.s<=3);content+='<div class="route-panel"><div class="section-heading">手の進め方 <small>'+esc(M.routeLabels[best.route.kind])+'を優先</small></div>'+comparable.map(r=>'<div class="route-option '+(r.kind===best.route.kind?'route-preferred':'')+'"><b>'+esc(M.routeLabels[r.kind])+'</b><span>'+shanText(r.s)+' ・ '+r.total+'枚</span></div>').join('')+'</div>';}
 content+='<div><div class="section-heading">狙える役 <small>成立前の方針</small></div>'+(a.goals.length?a.goals.slice(0,5).map(g=>'<div class="goal"><div class="goal-line"><strong>'+esc(g.name)+'</strong><span class="goal-level">'+(g.level===3?'狙いやすい':g.level===2?'検討':'可能性あり')+'</span></div><p>'+esc(g.desc)+'</p></div>').join(''):'<p class="muted">役牌やタンヤオなど、役のある形を意識して手を進めましょう。</p>')+'</div>';
 if(turn&&opponents(0).some(x=>x.riichi))content+='<p class="muted">リーチ相手の現物・スジや見えている牌も考慮しています。最善手・安全性を保証するものではありません。</p>';
 el.innerHTML=content;
}
function dialog(html,kind){const wasSettings=modalKind==='settings';if(!online&&!modalPaused&&G?.clock)clockPausedAt=Date.now();modalKind=kind;modalPaused=true;$('modalContent').innerHTML=html;const d=$('modal');if(!d.open)d.showModal();const cls=$('closeModal');if(cls)cls.onclick=()=>closeDialog();if(wasSettings&&kind!=='settings'){dismissEffectPreview();stopVoice();syncMusic();}updateInvitePopup();}
function closeDialog(force=false){if(!online&&clockPausedAt!==null&&G?.clock){const paused=Date.now()-clockPausedAt;G.clock.start+=paused;G.clock.deadline+=paused;}clockPausedAt=null;const d=$('modal');if(d.open)d.close();const wasSettings=modalKind==='settings';modalPaused=false;modalKind='';if(wasSettings){dismissEffectPreview();stopVoice();syncMusic();}updateInvitePopup();}
$('modal').addEventListener('cancel',e=>{e.preventDefault();closeDialog();});
function resultInfo(r){
 if(!r||r.draw)return {kind:'draw',tone:'neutral',heading:'流局',detail:r?.subtitle||'',tile:null};
 const kind=r.from!==undefined?(r.from===null?'tsumo':'ron'):(r.subtitle?.startsWith('ロン')?'ron':'tsumo');
 const from=kind==='ron'?(Number.isInteger(r.from)?r.from:r.delta.findIndex(n=>n<0)):null;
 const own=r.winner===0,loss=kind==='ron'&&from===0;
 const players=r.resultPlayers??G.players;
 const winnerName=r.winnerName??players[r.winner]?.name??'対戦相手';
 const fromName=r.fromName??players[from]?.name??'対戦相手';
 const heading=kind==='ron'?'ロン！':'ツモ！';
 const detail=loss?winnerName+'にロンされました（あなたの放銃）':own?'あなたが'+(kind==='ron'?fromName+'からロン和了':'ツモ和了')+'しました':winnerName+'が'+(kind==='ron'?fromName+'からロン和了':'ツモ和了')+'しました';
 return {kind,from,tone:loss?'loss':own?'win':'neutral',heading,detail,tile:Number.isInteger(r.winTile)?r.winTile:(r===G.ended&&kind==='ron'?G.last?.d?.t:null)};
}
function renderResultNotice(){
 const current=G.phase==='ended',r=current?G.ended:G.previousResult,el=$('resultNotice');el.hidden=!r||G.phase==='effect';if(el.hidden)return;
 const info=resultInfo(r),delta=r.delta?.[0]??0;
 el.className='result-notice '+info.tone;
 el.innerHTML='<div class="result-notice-text"><span>'+esc(current?'この局の結果':r.roundLabel??'前局の結果')+'</span><strong>'+esc(info.heading)+' '+esc(info.detail)+'</strong></div><b class="notice-delta">'+(delta>0?'+':'')+fmt(delta)+'点</b><button id="viewRoundResult" class="outline">'+(current?'結果を見る':'前局の結果')+'</button>';
 $('viewRoundResult').onclick=()=>current?(G.finished?showFinal():showResult()):showResult(false,true);
}
function notifyResult(r){
 if(!r||r.draw)return;
 const key=r.at??[r.roundLabel??roundName(),r.winner,r.subtitle,r.delta.join()].join(':');
 if(alertedResult===key)return;alertedResult=key;
 const info=resultInfo(r);playVoice(info.kind,G.players[r.winner]?.character);
}
function showResult(notify=false,previous=false){
 closeRonPrompt();
 const r=previous?G.previousResult:G.ended;if(!r)return;const y=r.score,info=resultInfo(r),players=r.resultPlayers??G.players;
 if(notify)notifyResult(r);
 let html='<div class="dialog-head"><h2>'+esc(r.roundLabel??roundName())+' 結果</h2><button class="close" id="closeModal">閉じる</button></div>';
 const delta=r.delta?.[0]??0;
 html+='<div class="result-hero '+info.tone+'"><h3 tabindex="-1" id="resultHeading">'+info.heading+'</h3><p class="result-who">'+esc(info.detail)+'</p>'+(Number.isInteger(info.tile)?'<div class="result-winning-tile">'+tile(info.tile)+'<div><span>'+(info.kind==='ron'?'ロン牌':'ツモ牌')+'</span><strong>'+M.names[info.tile]+'</strong></div></div>':'')+'<div class="result-personal"><span>あなたの点数</span><strong>'+(delta>0?'+':'')+fmt(delta)+' 点</strong><span>現在 '+fmt(players[0].score)+' 点</span></div></div>';
 if(!previous&&matchOverAfter())html+=recordSavedMessage(saveCompletedMatch());
 if(!previous)html+='<div class="modal-actions result-actions"><button id="resultReview">打牌ログ</button><button class="primary" id="nextHand">'+(matchOverAfter()?'最終結果':'次の局')+'</button></div>';
 if(y)html+='<h3>アガリ形</h3><div class="tile-list">'+r.hand.map(t=>tile(t,{mini:true})).join('')+'</div><div class="my-melds">'+meldHTML(r.melds,r.winner??0)+'</div><h3>'+y.yaku.map(x=>esc(x[0])+' '+x[1]+'翻').join(' ・ ')+'</h3><div class="result-points">'+fmt(y.points)+'点 <small style="font-size:13px">'+(y.limit||y.han+'翻 '+y.fu+'符')+'</small></div>';
 html+='<h3>点数の内訳</h3>'+players.map((pl,i)=>'<div class="score-row '+(i===0?'your-score':'')+'"><strong>'+esc(pl.wind??wind[seat(i)-27])+' '+esc(pl.name)+(i===0?'（あなた）':'')+(i===r.winner?' ・ 和了':i===info.from?' ・ 放銃':'')+'</strong><span class="'+(r.delta[i]>0?'plus':r.delta[i]<0?'minus':'')+'">'+(r.delta[i]>0?'+':'')+fmt(r.delta[i])+'　'+fmt(pl.score)+'</span></div>').join('');
 if(previous){html+='<div class="modal-actions"><button class="primary" id="closePrevious">対局に戻る</button></div>';dialog(html,'previous');$('closePrevious').onclick=()=>closeDialog();}else{
  const logs=G.log.slice(G.handLogStart),good=logs.filter(l=>l.good).length;
  html+='<p>今回の打牌ログ：'+logs.length+'回'+(logs.length?'（牌効率上の推奨と同等：'+good+'回）':'')+'。</p>';
  dialog(html,'result');if(online&&online.host!==online.seat){$('nextHand').disabled=true;$('nextHand').textContent='ホストの操作を待っています';}else $('nextHand').onclick=advance;$('resultReview').onclick=showReview;
 }
 $('modal').scrollTop=0;$('resultHeading').focus({preventScroll:true});
}
let savedMatchStatus=null;
function recordStorage(){try{return localStorage;}catch{return null;}}
function saveCompletedMatch(){
 if(!G?.ended||online&&['lobby','connecting','closed'].includes(online.status))return null;
 const id=online?'online:'+online.code+':'+(G.matchId||G.ended.at)+':'+online.seat:'cpu:'+G.matchId;
 const record=R.makeRecord(G,{id,mode:online?'online':'cpu',seatOffset:online?.seat??0});
 if(!record)return null;
 if(savedMatchStatus?.record.id===record.id&&savedMatchStatus.ok)return savedMatchStatus;
 const before=R.read(recordStorage());
 savedMatchStatus={record,...R.add(recordStorage(),record)};
 if(before.ok&&savedMatchStatus.added){const old=new Set(R.badges(before.records).filter(b=>b.unlocked).map(b=>b.id));savedMatchStatus.newBadges=R.badges([record,...before.records]).filter(b=>b.unlocked&&!old.has(b.id));}
 if(savedMatchStatus.ok&&savedMatchStatus.added)syncFriendStats().catch(()=>{});
 return savedMatchStatus;
}
const pct=n=>n==null?'—':(n*100).toFixed(1)+'%';
const recordModeLabels={cpu:'CPU対局',online:'オンライン'};
const recordDate=at=>new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeStyle:'short'}).format(new Date(at));
function recordSavedMessage(saved){
 return saved?(saved.ok?'<p class="record-saved">✓ 対局成績に自動保存しました</p>'+(saved.newBadges?.length?'<div class="new-badge-notice"><strong>新しいバッジ獲得！</strong>'+saved.newBadges.map(b=>'<span>'+b.icon+' '+esc(b.name)+'</span>').join('')+'</div>':''):'<p class="record-warning">成績を保存できませんでした。ブラウザの保存設定・空き容量をご確認ください。</p>'):'';
}
function showFinal(){
 const saved=saveCompletedMatch(),order=M.finalStandings(G.players,G.pool,online?.seat??0),rank=order.findIndex(x=>x.i===0)+1;
 if(!online){G.finished=true;if(G.pool){G.players[order[0].i].score=order[0].score;G.pool=0;}render();}
 dialog('<div class="dialog-head"><h2>東風戦 終了</h2><button class="close" id="closeModal">閉じる</button></div><div class="final-personal"><span>あなたの順位</span><strong class="rank-'+rank+'">'+rank+'<small> 位</small></strong><span>'+fmt(order[rank-1].score)+' 点</span></div>'+recordSavedMessage(saved)+order.map((entry,i)=>'<div class="score-row '+(entry.i===0?'your-score':'')+'"><strong>'+ (i+1)+'位　'+esc(p(entry.i).name)+(entry.i===0?'（あなた）':'')+'</strong><span>'+fmt(entry.score)+'</span></div>').join('')+'<div class="modal-actions"><button id="finalReview">打牌ログ</button><button id="finalRecords">成績を見る</button><button class="primary" id="restartGame">もう一度対局</button></div>','final');
 if(online){$('restartGame').textContent=online.host===online.seat?'ルームに戻る':'ホストの操作を待っています';$('restartGame').disabled=online.host!==online.seat;$('restartGame').onclick=()=>sendAction('lobby');}else {$('restartGame').textContent='ロビーへ戻る';$('restartGame').onclick=returnHome;}
 $('finalReview').onclick=showReview;$('finalRecords').onclick=showRecords;
}
function showRecords(){
 // Retry a failed save for the current completed match (e.g. temporary storage denial).
 saveCompletedMatch();
 let filter='all',limit=15;
 dialog('<div class="dialog-head"><h2>対局成績</h2><button class="close" id="closeModal">閉じる</button></div><p class="records-intro">終了した東風戦を自動で記録します。途中退出は含みません。</p><button class="outline" id="recordsBadges">🏆 バッジを見る</button><div class="record-filters" role="group" aria-label="対局種類"><button data-record-filter="all" aria-pressed="true">すべて</button><button data-record-filter="cpu" aria-pressed="false">CPU戦</button><button data-record-filter="online" aria-pressed="false">オンライン</button></div><div id="recordsContent"></div><p class="settings-hint">成績はこのブラウザに保存されます。別端末との同期はありません。ブラウザのサイトデータを消すと記録も消えます。'+(online?.status==='game'?' オンライン対局中は制限時間が進みます。':'')+'</p><div class="modal-actions"><button class="primary" id="closeRecords">戻る</button></div>','records');
 const drawRecords=()=>{
  const stored=R.read(recordStorage()),records=stored.records.filter(r=>filter==='all'||r.mode===filter),s=R.summarize(records),h=s.rounds;
  const metric=(label,value,detail='')=>'<div class="record-metric"><span>'+label+'</span><strong>'+value+'</strong>'+(detail?'<small>'+detail+'</small>':'')+'</div>';
  let html='<div class="record-metrics">'+metric('対局数',s.count+'<small> 戦</small>')+metric('1位率',pct(s.firstRate),s.count?s.ranks[0]+' 勝 / '+(s.count-s.ranks[0])+' 敗（2〜4位）':'')+metric('平均順位',s.averageRank==null?'—':s.averageRank.toFixed(2)+'<small> 位</small>')+metric('最高点',s.bestScore==null?'—':fmt(s.bestScore)+'<small> 点</small>')+'</div>';
  html+='<section class="record-distribution"><h3>順位の分布</h3>'+s.ranks.map((n,i)=>'<div class="rank-distribution-row"><b class="rank-'+(i+1)+'">'+(i+1)+'位</b><div class="rank-distribution-track" aria-hidden="true"><div class="rank-bar rank-bar-'+(i+1)+'" style="width:'+(s.count?n/s.count*100:0)+'%"></div></div><span>'+n+' 回</span><span>'+pct(s.count?n/s.count:null)+'</span></div>').join('')+'</section>';
  if(h.count)html+='<section class="round-records"><h3>局ごとの成績</h3><div class="round-record-grid"><div><span>和了率</span><b>'+pct(h.wins/h.count)+'</b><small>'+h.wins+' / '+h.count+'局（ツモ '+h.tsumos+'回）</small></div><div><span>放銃率</span><b>'+pct(h.dealIns/h.count)+'</b><small>'+h.dealIns+' / '+h.count+'局</small></div></div></section>';
  html+='<div class="record-history-heading"><h3>対局履歴</h3><span>'+records.length+'件</span></div>';
  if(!stored.ok)html+='<p class="record-warning">成績を読み込めません。ブラウザの保存設定をご確認ください。</p>';
  else if(!records.length)html+='<div class="record-empty"><span aria-hidden="true">🀄</span><strong>まだ対局記録がありません</strong><p>東風戦を最後までプレイするとここに表示されます。</p></div>';
  else html+='<div class="record-history">'+records.slice(0,limit).map(r=>'<article class="record-row"><div class="record-rank rank-'+r.rank+'"><strong>'+r.rank+'</strong><small>位</small></div><div class="record-row-info"><b>'+recordModeLabels[r.mode]+' <span>'+esc(r.name)+'</span></b><small>'+esc(recordDate(r.at))+' ・ '+esc(M.characters[M.characterId(r.character)].name)+' ・ '+r.hands+'局</small>'+(r.roundStats?'<small>和了 '+r.roundStats.wins+'回 / 放銃 '+r.roundStats.dealIns+'回</small>':'')+'</div><div class="record-row-score"><strong>'+fmt(r.score)+'</strong><small>'+(r.score>=25000?'+':'')+fmt(r.score-25000)+' 点</small></div></article>').join('')+'</div>'+(records.length>limit?'<button id="moreRecords" class="outline record-more">さらに表示（残り '+(records.length-limit)+' 件）</button>':'');
  $('recordsContent').innerHTML=html;
  if($('moreRecords'))$('moreRecords').onclick=()=>{limit+=15;drawRecords();};
 };
 $('modalContent').querySelectorAll('[data-record-filter]').forEach(b=>b.onclick=()=>{
  filter=b.dataset.recordFilter;limit=15;
  $('modalContent').querySelectorAll('[data-record-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  drawRecords();
 });
 $('closeRecords').onclick=()=>closeDialog();$('recordsBadges').onclick=showBadges;
 drawRecords();
}
function showBadges(){
 saveCompletedMatch();
 const stored=R.read(recordStorage()),badges=R.badges(stored.records),total=badges.filter(b=>b.unlocked).length;
 const cards=items=>'<div class="badge-grid">'+items.map(b=>'<article class="achievement '+(b.unlocked?'unlocked':'locked')+'"><span class="achievement-medal" aria-hidden="true">'+b.icon+'</span><div><strong>'+esc(b.name)+'</strong><small>'+esc(b.description)+'</small><div class="achievement-track"><i style="width:'+(b.current/b.target*100)+'%"></i></div><span class="achievement-progress">'+(b.unlocked?'獲得済み ✓':b.current+' / '+b.target)+'</span></div></article>').join('')+'</div>';
 dialog('<div class="dialog-head"><h2>バッジコレクション</h2><button class="close" id="closeModal">閉じる</button></div><div class="badge-hero"><span>🏆</span><div><strong>'+total+' / '+badges.length+' 獲得</strong><p>対局を完走してバッジを集めよう！</p><progress value="'+total+'" max="'+badges.length+'"></progress></div></div>'+(!stored.ok?'<p class="record-warning">成績を読み込めませんでした。</p>':'')+'<h3>対局・勝利</h3>'+cards(badges.filter(b=>!b.id.startsWith('yaku-')))+'<h3>役達成</h3>'+cards(badges.filter(b=>b.id.startsWith('yaku-')))+'<p class="settings-hint">CPU戦・友達対局の完走記録から集計します。「勝利」は東風戦の1位。役はこのバージョン以降の完走記録から記録します。バッジはブラウザに保存されます。</p>','badges');
}
// Optional social profile; local match records stay private until the player enables sharing.
const friendStorageKey='mahjong-dojo-friend-token-v1';
let friendToken='';try{friendToken=localStorage.getItem(friendStorageKey)||'';}catch{}
let friendSync=Promise.resolve(),friendData=null;
let inviteInbox=[],invitePollBusy=false,inviteActionBusy=false,friendInviteBusy=false,lobbyInviteNotice='';
let inviteToastProfile='',inviteToastSeen=new Set(),inviteToastQueue=new Set(),inviteToastTimer=null,inviteToastSignature='';
function dismissInvitePopup(){
 clearTimeout(inviteToastTimer);inviteToastTimer=null;inviteToastQueue.clear();inviteToastSignature='';$('inviteToast').hidden=true;
}
function updateInvitePopup(){
 if(inviteToastProfile!==friendToken){
  dismissInvitePopup();inviteToastSeen.clear();inviteToastProfile=friendToken;
 }
 const activeIds=new Set(inviteInbox.map(i=>i.id));
 for(const id of inviteToastQueue)if(!activeIds.has(id))inviteToastQueue.delete(id);
 for(const i of inviteInbox)if(!inviteToastSeen.has(i.id)){
  inviteToastSeen.add(i.id);
  if(modalKind!=='invites')inviteToastQueue.add(i.id);
 }
 if(inviteToastSeen.size>250)inviteToastSeen=new Set([...inviteToastSeen].filter(id=>activeIds.has(id)));
 const pending=friendToken?inviteInbox.filter(i=>inviteToastQueue.has(i.id)):[];
 const toast=$('inviteToast');
 if(!pending.length){dismissInvitePopup();return;}
 if(modalKind||$('ronPrompt').open){clearTimeout(inviteToastTimer);inviteToastTimer=null;toast.hidden=true;return;}
 const signature=pending.map(i=>i.id).join(',');
 if(toast.hidden||signature!==inviteToastSignature){
  $('inviteToastIcon').innerHTML=pending.length===1?avatarHTML(pending[0].avatar,pending[0].name):'友';
  $('inviteToastText').textContent=pending.length===1?pending[0].name+'さんからのお誘いです。':pending.length+'件の新しい招待があります。';
  inviteToastSignature=signature;toast.hidden=false;
  clearTimeout(inviteToastTimer);inviteToastTimer=setTimeout(dismissInvitePopup,12000);
 }
}
const canInviteFriend=()=>online?online.status==='lobby'&&online.members?.some(m=>m===null):!G;
const canAcceptInvite=()=>!online&&!G&&!friendInviteBusy;
function updateInviteUI(){
 const n=inviteInbox.length;$('invitesBtn').hidden=!friendToken;$('inviteCount').hidden=!n;$('inviteCount').textContent=String(n);
 $('inviteNotice').hidden=!n||!!G||!friendToken;
 $('inviteNoticeText').textContent=n===1?inviteInbox[0].name+'さんから対局のお誘いが届きました！':n+'件の対局への招待が届いています！';
 if(modalKind==='friends')$('friendContent')?.querySelectorAll('[data-invite-code]').forEach(b=>b.disabled=!canInviteFriend()||friendInviteBusy);
 updateInvitePopup();
}
async function refreshInvites(){
 if(!friendToken||invitePollBusy)return;
 const token=friendToken;invitePollBusy=true;
 try{
  const data=await profileFetch('/invites',undefined,token);
  if(token!==friendToken)return;
  const changed=JSON.stringify(inviteInbox)!==JSON.stringify(data.invites);
  inviteInbox=data.invites||[];updateInviteUI();
  if(changed&&modalKind==='invites'&&!inviteActionBusy)renderInviteInbox();
 }catch(e){if(e.status===401&&token===friendToken){inviteInbox=[];updateInviteUI();}}
 finally{invitePollBusy=false;}
}
function renderInviteInbox(){
 if(modalKind!=='invites')return;
 const area=$('inviteContent'),eligible=canAcceptInvite();
 area.innerHTML='<p class="muted">招待は10分間有効です。参加すると待機ルームに移動します。</p>'+(!eligible?'<p class="entry-error">参加するには、いまの対局・ルームを退出してホームロビーに戻ってください。</p>':'')+(inviteInbox.length?inviteInbox.map(i=>'<article class="friend-card invite-card"><div class="friend-card-head"><span class="lobby-avatar">'+avatarHTML(i.avatar,i.name)+'</span><div><strong>'+esc(i.name)+'さんからの招待</strong><small>参加者 '+i.humans+'/4人 ・ '+esc(M.timeModes[i.timeMode]?.label||'')+'</small></div></div><div class="invite-card-bottom"><small>有効期限 '+new Date(i.expires).toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})+'</small><div class="friend-actions"><button class="outline" data-invite-decline="'+esc(i.id)+'">辞退</button><button class="online-button" data-invite-accept="'+esc(i.id)+'" '+(!eligible?'disabled':'')+'>参加</button></div></div></article>').join(''):'<p class="muted">現在、対局への招待はありません。</p>')+'<p id="inviteError" class="entry-error" role="status"></p><button class="outline" id="reloadInvites">更新</button>';
 area.querySelectorAll('[data-invite-accept]').forEach(b=>b.onclick=()=>respondInvite('accept',b.dataset.inviteAccept));
 area.querySelectorAll('[data-invite-decline]').forEach(b=>b.onclick=()=>respondInvite('decline',b.dataset.inviteDecline));
 $('reloadInvites').onclick=refreshInvites;
}
function showInvites(){
 dismissInvitePopup();
 if(!friendToken){showFriends();return;}
 dialog('<div class="dialog-head"><h2>対局への招待</h2><button class="close" id="closeModal">閉じる</button></div><div id="inviteContent"></div>','invites');renderInviteInbox();refreshInvites();
}
async function respondInvite(type,id){
 if(inviteActionBusy||(type==='accept'&&!canAcceptInvite()))return;
 inviteActionBusy=true;$('inviteContent')?.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{
  const data=await profileFetch('/invites',{type,id,name:storedNick(),avatar:options.avatar,lastCharacter:lastOwnCharacter,character:options.character});
  inviteInbox=inviteInbox.filter(i=>i.id!==id);
  if(type==='accept'){lobbyInviteNotice='';enterOnline(data);}
  updateInviteUI();renderInviteInbox();
 }catch(e){renderInviteInbox();if($('inviteError'))$('inviteError').textContent=e.message;}
 finally{inviteActionBusy=false;refreshInvites();}
}
async function inviteFriend(code,name){
 if(friendInviteBusy||inviteActionBusy||!canInviteFriend())return;
 friendInviteBusy=true;updateInviteUI();
 let room=online,created=false;
 try{
  if(!room){
   const data=await api('/api/rooms',{name:storedNick()||friendData.profile.name,avatar:options.avatar,difficulty:options.difficulty,timeMode:'off',lastCharacter:lastOwnCharacter,character:options.character},null);
   lobbyInviteNotice='';enterOnline(data);room=online;created=true;
  }
  await profileFetch('/invites',{type:'send',code,room:room.code},friendToken,room.token);
  if(online!==room)return;
  lobbyInviteNotice=name+'さんに招待を送りました。';
  if($('lobbyInviteStatus'))$('lobbyInviteStatus').textContent=lobbyInviteNotice;
  if($('friendError')){$('friendError').textContent=lobbyInviteNotice;$('friendError').className='invite-success';}
 }catch(e){
  if($('friendError')){$('friendError').textContent=e.message;$('friendError').className='entry-error';}
  if(created&&online===room){lobbyInviteNotice='招待を送れませんでした：'+e.message;if($('lobbyInviteStatus'))$('lobbyInviteStatus').textContent=lobbyInviteNotice;}
 }finally{friendInviteBusy=false;updateInviteUI();}
}
function friendStats(){
 const data=R.read(recordStorage());
 if(!data.ok)throw Error('このブラウザの成績を読み込めませんでした。');
 return Object.fromEntries(['cpu','online'].map(mode=>[mode,R.summarize(data.records.filter(r=>r.mode===mode))]));
}
async function profileFetch(path,body,token=friendToken,roomToken){
 const headers={'Accept':'application/json',...(token?{'X-Dojo-Profile':token}:{}),...(roomToken?{'X-Mahjong-Session':roomToken}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})};
 const res=await fetch('/api/profile'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
 const data=await res.json();if(!res.ok){const e=Error(data.error||'フレンド機能に接続できません。');e.status=res.status;throw e;}return data;
}
function syncFriendStats(){
 if(!friendToken)return Promise.resolve();
 const tok=friendToken;
 friendSync=friendSync.catch(()=>{}).then(()=>profileFetch('/sync',{name:storedNick(),avatar:options.avatar,stats:friendStats()},tok));
 return friendSync;
}
function friendStatsHTML(stats){
 return ['cpu','online'].map(mode=>{
  const s=stats?.[mode],count=s?.count||0,r=s?.rounds;
  return '<div class="friend-stat-mode"><h4>'+recordModeLabels[mode]+'</h4><div class="friend-metrics"><span>対局数 <b>'+count+'戦</b></span><span>1位率 <b>'+pct(s?.firstRate)+'</b></span><span>平均順位 <b>'+(count?s.averageRank.toFixed(2)+'位':'—')+'</b></span><span>最高得点 <b>'+(count?fmt(s.bestScore)+'点':'—')+'</b></span><span>和了率 <b>'+pct(r?.count?r.wins/r.count:null)+'</b></span><span>放銃率 <b>'+pct(r?.count?r.dealIns/r.count:null)+'</b></span></div></div>';
 }).join('');
}
function renderFriendDialog(data){
 if(modalKind!=='friends')return;
 friendData=data;const area=$('friendContent');
 if(!data){
  area.innerHTML='<div class="friend-intro"><h3>フレンドと成績を比べよう</h3><p>フレンドプロフィールを作成すると、このブラウザの対局成績（集計のみ）をサーバーに保存し、承認したフレンドに共有します。手牌や対局ログは共有されません。</p><p>登録は任意です。フレンドコードとニックネームを使います。ブラウザの保存データを消すと同じプロフィールに戻れなくなります。</p><div class="entry-field"><label for="friendNick">ニックネーム</label><input id="friendNick" maxlength="18" placeholder="ニックネーム"></div><button class="online-button" id="enableFriends">登録して成績共有を有効にする</button></div><p id="friendError" role="status" class="entry-error"></p>';
  $('friendNick').value=storedNick();$('enableFriends').onclick=async()=>{
   const name=cleanNick($('friendNick').value);
   if(!name){$('friendError').textContent='ニックネームを入力してください。';return;}
   const button=$('enableFriends');button.disabled=true;
   try{const d=await profileFetch('',{name,avatar:options.avatar,stats:friendStats()},'');friendToken=d.token;localStorage.setItem(friendStorageKey,friendToken);setNick(name);if(!G&&!online){$('homeNick').value=name;refreshHomeAvatar();}renderFriendDialog(d);updateInviteUI();refreshInvites();}
   catch(e){if($('friendError'))$('friendError').textContent=e.message;if($('enableFriends')===button)button.disabled=false;}
  };return;
 }
 const groups=[['received','フレンド申請'],['friend','フレンド一覧'],['sent','送信済みの申請']];
 const card=f=>{
  const code=esc(f.code),name=esc(f.name);
  return '<article class="friend-card"><div class="friend-card-head"><span class="lobby-avatar">'+avatarHTML(f.avatar,f.name)+'</span><div><strong>'+name+'</strong><small>'+code+'</small></div><div class="friend-actions">'+(f.status==='received'?'<button class="online-button" data-friend-action="accept" data-code="'+code+'">承認</button>':'')+(f.status==='friend'?'<button class="online-button" data-invite-code="'+code+'" '+(!canInviteFriend()||friendInviteBusy?'disabled':'')+'>招待</button>':'')+'<button class="outline" data-friend-action="remove" data-code="'+code+'">'+(f.status==='friend'?'解除':f.status==='received'?'拒否':'取消')+'</button></div></div>'+(f.status==='friend'?'<details class="friend-stats"><summary>対局成績を見る</summary>'+friendStatsHTML(f.stats)+'</details>':'')+'</article>';
 };
 area.innerHTML='<div class="friend-list-toolbar"><button class="outline" id="refreshFriends">最新の申請・成績に更新</button></div><div class="friend-code"><span>あなたのフレンドコード</span><strong>'+esc(data.profile.code)+'</strong><button id="copyFriend" class="outline">コピー</button></div><p class="muted">承認済みのフレンドに招待を送れます。ホームから招待すると、新しいルームが作成されます。</p><div class="friend-request"><label for="friendCodeInput">友達のフレンドコード</label><div><input id="friendCodeInput" maxlength="12" placeholder="12文字のコード" autocomplete="off" autocapitalize="characters"><button id="requestFriend" class="online-button">申請する</button></div></div><p id="friendError" class="entry-error" role="status"></p>'+groups.map(([status,title])=>'<section class="friend-group"><h3>'+title+' <small>'+data.friends.filter(x=>x.status===status).length+'</small></h3>'+(data.friends.some(x=>x.status===status)?data.friends.filter(x=>x.status===status).map(card).join(''):'<p class="muted">まだありません。</p>')+'</section>').join('')+'<p class="settings-hint">成績は各ブラウザから送信される参考値です。集計だけを共有します。フレンド解除後は相手から成績が見えなくなります。</p>';
 $('refreshFriends').onclick=showFriends;
 $('copyFriend').onclick=async()=>{try{await navigator.clipboard.writeText(data.profile.code);$('copyFriend').textContent='コピー済み';}catch{$('friendError').textContent='上に表示されたコードをコピーしてください。';}};
 const change=async(type,code)=>{
  const buttons=[...area.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
  try{const d=await profileFetch('/friends',{type,code});renderFriendDialog(d);}
  catch(e){if($('friendError'))$('friendError').textContent=e.message;buttons.forEach(b=>b.disabled=false);}
 };
 $('requestFriend').onclick=()=>change('request',$('friendCodeInput').value.trim().toUpperCase().replace(/[^A-Z2-9]/g,''));
 area.querySelectorAll('[data-invite-code]').forEach(b=>b.onclick=()=>inviteFriend(b.dataset.inviteCode,data.friends.find(f=>f.code===b.dataset.inviteCode)?.name||'フレンド'));
 area.querySelectorAll('[data-friend-action]').forEach(b=>b.onclick=()=>change(b.dataset.friendAction,b.dataset.code));
}
async function showFriends(){
 dialog('<div class="dialog-head"><h2>フレンド</h2><button class="close" id="closeModal">閉じる</button></div><div id="friendContent"><p>読み込み中…</p></div>','friends');
 if(!friendToken){renderFriendDialog(null);return;}
 try{await syncFriendStats();const data=await profileFetch('');renderFriendDialog(data);}
 catch(e){if(modalKind==='friends')$('friendContent').innerHTML='<p class="entry-error">'+esc(e.message)+'</p><button class="outline" id="retryFriends">再読み込み</button>';if($('retryFriends'))$('retryFriends').onclick=showFriends;if(e.status===401&&modalKind==='friends'){const b=document.createElement('button');b.className='outline';b.textContent='新しいプロフィールを登録';b.onclick=()=>{if(!confirm('新しいフレンドプロフィールを作りますか？ 以前のフレンド登録は引き継がれません。'))return;friendToken='';localStorage.removeItem(friendStorageKey);inviteInbox=[];updateInviteUI();renderFriendDialog(null);};$('friendContent').append(b);}}
}
function showReview(){
 if(!G)return;
 let a=G.log.slice().reverse();dialog('<div class="dialog-head"><h2>打牌ログ</h2><button class="close" id="closeModal">閉じる</button></div><p>シャンテン数・有効な待ち・ドラ・公開情報から推定した守備を合わせた比較です。</p>'+(a.length?a.map(l=>'<div class="log-row">'+tile(l.t,{mini:true})+'<div><strong>'+l.round+' ・ '+M.names[l.t]+'</strong><br><span>推奨 '+M.names[l.recommended]+' / '+shanText(l.shanten)+' ・ '+l.total+'枚</span></div><span class="log-mark '+(l.good?'good':'other')+'">'+(l.good?'効率◎':'要検討')+'</span></div>').join(''):'<p>牌を捨てると、ここに記録されます。</p>')+'<div class="modal-actions">'+(G.phase==='ended'?'<button id="backResult">局の結果</button>':'')+'<button class="primary" id="closeReview">戻る</button></div>','review');$('closeReview').onclick=()=>closeDialog();if($('backResult'))$('backResult').onclick=()=>showResult();
}
function showSettings(){
 const currentAvatar=online?M.avatarId(online.members?.[online.seat]?.avatar):options.avatar;
 dialog(`<div class="dialog-head"><h2>対局設定</h2><button class="close" id="closeModal">閉じる</button></div>
 <h3 class="settings-section">プレイヤーアイコン</h3>
 <div class="avatar-grid" role="group" aria-label="プレイヤーアイコン">${Object.entries(M.avatars).map(([id,v])=>`<button type="button" class="avatar-choice" data-avatar="${id}" aria-pressed="${id===currentAvatar}"><span>${avatarHTML(id,online?.members?.[online.seat]?.name||storedNick()||'ゲスト')}</span><small>${v.label}</small></button>`).join('')}</div>
 <div class="field"><label for="cursor" class="cursor-option"><img src="/characters/cursor-mushroom-normal.png" alt="">マウスカーソル（PC）</label><select id="cursor"><option value="mushroom">キノコ 🍄</option><option value="standard">標準</option></select></div>
 <h3 class="settings-section">BGM</h3>
 <div class="field"><label for="bgm">BGM</label><select id="bgm"><option value="auto">ON（自動切り替え）</option><option value="off">OFF</option></select></div>
 <div class="bgm-credits"><div><b>ロビー</b> <a href="https://opentracks.com/bgm/detail/13089" target="_blank" rel="noopener">手作りスコーン</a> / MATSU</div><div><b>通常対局</b> BGM準備中</div><div><b>リーチ</b> <a href="https://opentracks.com/bgm/detail/12447" target="_blank" rel="noopener">戦いの旅路を征く</a> / MATSU</div><p>楽曲提供：OpenTracks。音源の抽出・ゲーム外での利用・再配布は禁止します。</p></div>
 <div class="field sound-volume"><label for="bgmVolume">BGM音量</label><input id="bgmVolume" type="range" min="0" max="100" step="5"><output id="bgmValue" for="bgmVolume"></output></div>
 <p class="settings-hint" id="bgmPlaybackStatus" aria-live="polite">対局の状況に応じて自動で選曲します。</p>
 <h3 class="settings-section">キャラクターボイス</h3>
 <div class="field"><label for="sound">キャラクターボイス</label><select id="sound"><option value="character">ON</option><option value="off">OFF</option></select></div>
 <p class="settings-hint">8匹それぞれの絵本風マスコットボイスを収録。全員が聞き取りやすい日本語で発声します。下の試聴で全キャラクターの声を確認できます。</p>
 <div class="field"><label for="characterVoice">試聴するキャラクター</label><select id="characterVoice">${M.characterIds.map(id=>`<option value="${id}">${M.characters[id].name}（${M.characters[id].country}）</option>`).join('')}</select></div>
 <div class="field"><label for="deviceVoice">使用する音声</label><select id="deviceVoice"><option value="">マスコットボイス（おすすめ）</option></select></div><p id="deviceVoiceHint" class="settings-hint"></p><p class="settings-hint">マスコットボイス：VOICEVOX Nemo 音声を加工</p>
 <div class="field sound-volume"><label for="soundVolume">ボイス音量</label><input id="soundVolume" type="range" min="0" max="100" step="5" value="70"><output id="soundValue" for="soundVolume">70%</output></div>
 <div class="field"><label for="voiceSample">ボイスの試聴</label><select id="voiceSample"><option value="ron">ロン</option><option value="tsumo">ツモ</option><option value="riichi">リーチ</option><option value="pon">ポン</option><option value="chi">チー</option><option value="kan">カン</option><option value="chance">ロンのチャンス</option></select><button id="previewSound" class="outline">再生</button></div><div class="effect-preview-controls"><button id="previewEffectBtn" type="button" class="outline">ボイス・演出を確認</button></div><p id="soundPreviewStatus" class="muted" aria-live="polite"></p><div id="effectPreview" class="action-effect effect-preview" role="status" aria-live="polite" hidden></div>
 <h3 class="settings-section">対局</h3>
 <div class="field"><label for="turnSound">自分の番の通知音</label><select id="turnSound"><option value="on">ON</option><option value="off">OFF</option></select><button id="previewTurnSound" type="button" class="outline">試聴</button></div>
 <div class="field"><label for="difficulty">CPUの難易度</label><select id="difficulty"><option value="easy">やさしい</option><option value="normal">ふつう</option><option value="hard">むずかしい</option></select></div>
 <div class="field"><label for="mode">コーチモード</label><select id="mode"><option value="beginner">初心者・自動ヒント</option><option value="advanced">中級者・候補多め</option><option value="ask">実戦・必要な時だけ</option><option value="off">ヒントなし</option></select></div>
 <div class="field"><label for="speed">CPUの打牌速度</label><select id="speed"><option value="slow">ゆっくり</option><option value="normal">ふつう</option><option value="fast">速い</option></select></div>
 <p>設定はこのブラウザに保存されます。オンライン対局のCPU難易度はルーム作成時の設定、打牌速度は固定です。</p><div class="modal-actions settings-save"><button id="saveSettings" class="primary">保存</button></div>`,'settings');
 let avatar=currentAvatar;const voiceChoices={...options.characterVoices};
 const avatarBtns=[...$('modalContent').querySelectorAll('[data-avatar]')];
 avatarBtns.forEach(btn=>btn.onclick=()=>{avatar=btn.dataset.avatar;avatarBtns.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.avatar===avatar)));});
 for(let k of ['difficulty','mode','speed','sound','soundVolume','turnSound','bgm','bgmVolume','cursor'])$(k).value=options[k];
 const updateMusic=()=>{$('bgmValue').textContent=$('bgmVolume').value+'%';unlockAudio($('sound').value).then(()=>syncMusic(...selectedMusic()));};
 $('bgmVolume').oninput=updateMusic;$('bgm').onchange=updateMusic;$('bgmValue').textContent=$('bgmVolume').value+'%';syncMusic(...selectedMusic());
 $('characterVoice').value=M.characterId(G?.players?.[0]?.character||options.character);
 const refreshDeviceVoices=()=>{
  const actor=$('characterVoice').value,mode=mascotMode(actor),voices=naturalVoice.voices(mode),select=$('deviceVoice');
  select.replaceChildren(new Option(M.characters[actor].name+'専用ボイス（おすすめ）',''));
  for(const v of voices)select.add(new Option(v.name,v.voiceURI||v.name));
  select.value=voices.some(v=>(v.voiceURI||v.name)===voiceChoices[actor])?voiceChoices[actor]:'';
  $('deviceVoiceHint').textContent=voices.length?'専用ボイスのほか、端末の日本語音声も選べます。選択はキャラクターごとに保存されます。':'専用ボイスが端末に関係なく再生されます。';
  if(audioContext?.state==='running')prepareVoices(mode);
 };
 refreshDeviceVoices();
 // Only the current settings dialog is refreshed if the OS finishes loading voices.
 voiceSettingsRefresh=refreshDeviceVoices;
 $('characterVoice').onchange=()=>{dismissEffectPreview();stopVoice();refreshDeviceVoices();$('soundPreviewStatus').textContent='';};
 $('deviceVoice').onchange=()=>{stopVoice();voiceChoices[$('characterVoice').value]=$('deviceVoice').value;$('soundPreviewStatus').textContent='';};
 const updateSoundPreview=()=>{$('soundValue').textContent=$('soundVolume').value+'%';$('previewSound').disabled=$('sound').value==='off'||Number($('soundVolume').value)===0;$('previewEffectBtn').disabled=!Object.hasOwn(effectLabels,$('voiceSample').value);};
 $('voiceSample').onchange=()=>{dismissEffectPreview();stopVoice();updateSoundPreview();$('soundPreviewStatus').textContent='';};
 $('soundVolume').oninput=()=>{if(Number($('soundVolume').value)===0)stopVoice();updateSoundPreview();};
 $('sound').onchange=()=>{stopVoice();updateSoundPreview();$('soundPreviewStatus').textContent='';};
 updateSoundPreview();
 const preview=async(withEffect)=>{
  const mode=$('sound').value,volume=Number($('soundVolume').value),kind=$('voiceSample').value,status=$('soundPreviewStatus');
  const actor=$('characterVoice').value,previewCharacter=M.characters[M.characterId(actor)],selectedVoice=$('deviceVoice').value;
  if(withEffect&&!sampleEffect(kind,actor))return;
  if(mode==='off'||volume===0){status.textContent='演出のみ再生しました。';return;}
  status.textContent='試聴中…';
  unlockAudio(mode);const ok=await playVoice(kind,actor,volume,mode==='character',selectedVoice);
  if($('soundPreviewStatus')!==status||$('sound').value!==mode||$('characterVoice').value!==actor||$('deviceVoice').value!==selectedVoice||$('voiceSample').value!==kind)return;
  status.textContent=ok==='mascot'?previewCharacter.name+'：専用マスコットボイスで再生しました。':ok==='natural'?previewCharacter.name+'：端末の日本語音声で再生しました。':'音が再生できませんでした。端末の音量や消音設定をご確認ください。';
 };
 $('previewSound').onclick=()=>preview(false);
 $('previewTurnSound').onclick=async()=>{await unlockAudio($('sound').value);playTurnChime();};
 $('previewEffectBtn').onclick=()=>preview(true);
 $('effectPreview').onclick=()=>{dismissEffectPreview();stopVoice();};
 $('saveSettings').onclick=async()=>{
  for(let k of ['difficulty','mode','speed','sound','soundVolume','turnSound','bgm','bgmVolume','cursor'])options[k]=k.endsWith('Volume')?Number($(k).value):$(k).value;
  options.avatar=avatar;options.characterVoices=voiceChoices;
  document.documentElement.dataset.cursor=options.cursor;
  if(options.sound==='off'||!options.soundVolume)stopVoice();
  try{localStorage.setItem('mahjong-dojo-options',JSON.stringify(options))}catch{}
  hintRequested=false;coachCache=null;closeDialog();unlockAudio();
  if(online?.status==='lobby')renderLobby();else if(G)render();else {refreshHomeAvatar();$('homeDifficulty').value=options.difficulty;}
  if(online&&currentAvatar!==avatar){
   const session=online;
   try{const data=await api('/api/rooms/'+session.code+'/action',{type:'avatar',avatar},session);if(online===session)applyView(data);}
   catch(e){if(online===session)statusNotice('アイコンを反映できませんでした。設定から再度保存してください。','warn');}
  }
 };
}
const yakuGroups=[
 ['1翻',[
  ['立直（リーチ）','1翻','門前のみ','鳴かずにテンパイし、1000点を出して宣言。'],
  ['一発（イッパツ）','1翻','門前のみ','リーチの直後、鳴きが入らず最初の自分のツモまでに和了。'],
  ['門前清自摸和（メンゼンツモ）','1翻','門前のみ','鳴かずに自分でアガリ牌を引く。'],
  ['平和（ピンフ）','1翻','門前のみ','4組とも順子、役牌以外の頭、両面待ち。',[1,2,3,12,13,14]],
  ['断么九（タンヤオ）','1翻','鳴きOK','すべて2〜8の数牌。1・9・字牌は使わない。',[1,2,3,12,13,14,23]],
  ['一盃口（イーペーコー）','1翻','門前のみ','同じ種類・数字の順子を2組作る。',[1,2,3,1,2,3]],
  ['役牌（ヤクハイ）','各1翻','鳴きOK','白・發・中、または自風・場風を3枚（槓でも可）。自風と場風が同じなら2翻。',[31,31,31]],
  ['海底摸月（ハイテイ）','1翻','鳴きOK','山の最後の通常ツモで和了。'],
  ['河底撈魚（ホウテイ）','1翻','鳴きOK','局の最後の捨て牌でロン。'],
  ['嶺上開花（リンシャンカイホウ）','1翻','鳴きOK','カンした後に引く嶺上牌でツモ。'],
 ]],
 ['2翻',[
  ['七対子（チートイツ）','2翻','門前のみ','異なる7種類の対子（同じ牌2枚）を作る。4枚を2対子には数えない。',[0,0,4,4,11,11,28,28]],
  ['対々和（トイトイ）','2翻','鳴きOK','4組とも刻子（同じ牌3枚）または槓子。',[1,1,1,16,16,16]],
  ['三暗刻（サンアンコウ）','2翻','鳴きOK','鳴かずに作った刻子・槓子を3組。ロンで完成する刻子は暗刻ではない。'],
  ['三槓子（サンカンツ）','2翻','鳴きOK','カンを3組作る。'],
  ['三色同刻（サンショクドウコウ）','2翻','鳴きOK','3種類の数牌で同じ数字の刻子・槓子を作る。',[2,2,2,11,11,11,20,20,20]],
  ['小三元（ショウサンゲン）','2翻','鳴きOK','白・發・中のうち2種類を刻子・槓子、あと1種類を頭にする。',[31,31,31,32,32,32,33,33]],
  ['混老頭（ホンロウトウ）','2翻','鳴きOK','1・9・字牌だけでそろえる。'],
  ['三色同順（サンショクドウジュン）','2翻／鳴き1翻','食い下がり','3種類の数牌で同じ数字の順子を作る。',[0,1,2,9,10,11,18,19,20]],
  ['一気通貫（イッキツウカン）','2翻／鳴き1翻','食い下がり','1種類の数牌で123・456・789の順子を作る。',[0,1,2,3,4,5,6,7,8]],
  ['混全帯么九（チャンタ）','2翻／鳴き1翻','食い下がり','すべての組と頭に1・9・字牌のいずれかが含まれる。順子と字牌も必要。'],
 ]],
 ['3翻以上',[
  ['二盃口（リャンペーコー）','3翻','門前のみ','同じ順子2組のセットを2つ作る。'],
  ['純全帯么九（ジュンチャン）','3翻／鳴き2翻','食い下がり','すべての組と頭に1・9が含まれ、字牌は使わない。順子も必要。'],
  ['混一色（ホンイツ）','3翻／鳴き2翻','食い下がり','数牌は1種類だけ、残りは字牌。',[1,2,3,5,6,7,31,31,31]],
  ['清一色（チンイツ）','6翻／鳴き5翻','食い下がり','1種類の数牌だけで和了。字牌なし。',[0,1,2,3,4,5,6,7,8]],
 ]],
 ['役満',[
  ['国士無双（コクシムソウ）','役満','門前のみ','13種類すべての1・9・字牌と、そのうち1種類の対子。',[0,8,9,17,18,26,27,28,29,30,31,32,33]],
  ['四暗刻（スーアンコウ）','役満','門前のみ','4組とも暗刻・暗槓。ロンで刻子を完成する形は不可。'],
  ['大三元（ダイサンゲン）','役満','鳴きOK','白・發・中をすべて刻子・槓子にする。',[31,31,31,32,32,32,33,33,33]],
  ['小四喜（ショウスーシー）','役満','鳴きOK','東南西北の3種類を刻子・槓子、残り1種類を頭にする。'],
  ['大四喜（ダイスーシー）','役満','鳴きOK','東南西北をすべて刻子・槓子にする。'],
  ['字一色（ツーイーソー）','役満','鳴きOK','字牌だけで和了。'],
  ['清老頭（チンロウトウ）','役満','鳴きOK','1・9の数牌だけで和了。'],
  ['緑一色（リューイーソー）','役満','鳴きOK','2・3・4・6・8索と發だけで和了。',[19,20,21,23,25,32]],
  ['四槓子（スーカンツ）','役満','鳴きOK','カンを4組作る。'],
 ]],
 ['ドラ（役ではない）',[
  ['ドラ','1枚1翻','鳴きOK','ドラ表示牌の次の牌。役がある手に加算される。'],
  ['赤ドラ','1枚1翻','鳴きOK','赤い5萬・5筒・5索が各1枚。通常ドラにも該当すると両方加算。赤ドラだけでは和了できない。',[34,35,36]],
  ['裏ドラ','1枚1翻','門前のみ','リーチして和了したとき、裏ドラ表示牌に対応する牌を加算。'],
 ]],
 ['未対応の役・特殊ルール',[
  ['ダブルリーチ','2翻','未対応','第1打で鳴きがないうちにリーチ。現在は通常リーチ扱い。'],
  ['槍槓（チャンカン）','1翻','未対応','他家の加槓をロン。加槓自体が未対応。'],
  ['天和・地和','役満','未対応','親の最初の配牌、または子の最初の通常ツモでの和了。'],
  ['九蓮宝燈（チューレンポウトウ）','役満','未対応','同一種類の数牌1112345678999にもう1枚を加えた門前形。'],
 ]]
];
function showYaku(){
 dialog('<div class="dialog-head"><h2>役一覧</h2><button class="close" id="closeModal">閉じる</button></div><p class="yaku-intro">アガリに必要な役を確認しよう。ドラ・赤ドラだけでは役になりません。</p><div class="yaku-controls"><label for="yakuSearch" class="sr-only">役を検索</label><input id="yakuSearch" type="search" placeholder="役名・条件を検索"><label class="yaku-open-only"><input id="yakuOpenOnly" type="checkbox"> 鳴いても成立する役</label></div><div id="yakuList"></div>','yaku');
 const drawList=()=>{
  const query=$('yakuSearch').value.trim().toLowerCase(),openOnly=$('yakuOpenOnly').checked;
  const groups=yakuGroups.map(([group,rows])=>[group,rows.filter(row=>(!query||row.slice(0,4).join(' ').toLowerCase().includes(query))&&(!openOnly||(!['ドラ（役ではない）','未対応の役・特殊ルール'].includes(group)&&row[2]!=='門前のみ')))]).filter(g=>g[1].length);
  $('yakuList').innerHTML=groups.length?groups.map(([group,rows])=>'<section class="yaku-group"><h3>'+esc(group)+'</h3>'+rows.map(([name,han,access,desc,example])=>'<article class="yaku-entry"><div class="yaku-row"><strong>'+esc(name)+'</strong><span>'+esc(han)+'</span></div><small class="yaku-access '+(access==='未対応'?'unsupported':'')+'">'+esc(access)+'</small><p>'+esc(desc)+'</p>'+(example?'<div class="yaku-example" aria-label="牌の組み合わせ例">'+example.map(t=>tile(t,{mini:true})).join('')+'</div>':'')+'</article>').join('')+'</section>').join(''):'<p class="muted">一致する役がありません。</p>';
 };
 $('yakuSearch').oninput=drawList;$('yakuOpenOnly').onchange=drawList;drawList();
}
function showHelp(){dialog('<div class="dialog-head"><h2>遊び方</h2><button class="close" id="closeModal">閉じる</button></div><p>CPU練習または友達とオンライン対戦する四人麻雀・東風戦です。25,000点からスタートします。</p><p>友達と遊ぶには「友達と対戦」でルームを作り、友達に招待リンクまたはルームコードを共有します。空席にはCPUが入ります。</p><h3>打牌</h3><p>手牌を選択し、もう一度クリックするか「捨てる」を押します。黄色い枠はコーチの推奨牌です。リーチはまず「リーチ」を押して、テンパイになる牌を選択します。</p><h3>AIコーチ</h3><ul><li>シャンテン数：テンパイまでの距離。0ならテンパイです。</li><li>有効牌：次に引くと手が進む牌。残り枚数は見えていない最大枚数です。</li><li>狙える役：今の手から目指せそうな役。成立を保証するものではありません。</li><li>危険度：相手の公開された捨て牌から推定します。</li></ul><h3>練習用ルール</h3><p>一般的な役・点数計算、チー・ポン・明槓・暗槓、ロン・ツモ・リーチに対応。赤ドラは各色の5に1枚ずつ（計3枚）、通常ドラと重複して加算されます。加槓・槍槓・途中流局・複数人ロン・責任払い・九蓮宝燈など一部の特殊ルールは未対応です。オーラスの親アガリ止めなし。リーチ後の暗槓は不可です。</p><p>制限時間は対局開始前に選べます。時間切れは自動ツモ切り（鳴いた直後は捨てられる牌を自動選択）、鳴き・ロンは見送り。5秒＋持ち時間20秒では、各局で20秒の持ち時間が回復します。CPU練習中はメニューで一時停止できますが、オンラインでは止まりません。</p><p>対局中の牌効率の比較は、隠れているCPUの手牌を使わずに行います。CPUは生成AIでなく牌効率ベースのルールで行動します。</p><div class="modal-actions"><button class="primary" id="helpDone">戻る</button></div>','help');$('helpDone').onclick=()=>closeDialog();}
$('newBtn').onclick=()=>{
 if(online){showLeave();return;}
 if(!G||G.finished||matchOverAfter()&&G.phase==='ended'){returnHome();return;}
 dialog('<div class="dialog-head"><h2>ロビーへ戻る</h2><button class="close" id="closeModal">閉じる</button></div><p>対局を中断してロビーに戻りますか？ 中断した対局は成績に記録されません。</p><div class="modal-actions"><button id="cancelNew">キャンセル</button><button class="primary" id="confirmNew">ロビーへ戻る</button></div>','new');
 $('cancelNew').onclick=()=>closeDialog();$('confirmNew').onclick=returnHome;
};
$('settingsBtn').onclick=showSettings;$('helpBtn').onclick=showHelp;$('yakuBtn').onclick=showYaku;$('coachYakuBtn').onclick=showYaku;$('reviewBtn').onclick=showReview;
$('coachToggle').onclick=()=>{if(options.mode==='ask'){hintRequested=!hintRequested;}else options.mode=options.mode==='off'?'beginner':'off';renderHand();renderCoach();};
$('sortBtn').onclick=()=>{M.sort(my().h);selected=null;renderHand();};
document.addEventListener('keydown',e=>{if($('modal').open||$('ronPrompt').open||online?.status==='lobby'||G?.phase!=='human')return;if(e.key==='Enter'&&selected!==null){doDiscard(selected);e.preventDefault();}if(e.key==='Escape'){selected=null;riichiMode=false;renderHand();}});
/* Browser room client: only the player's own hand and public board are received. */
const onlineStore='mahjong-dojo-room-v2';
const nickStore='mahjong-dojo-nickname';
function statusNotice(msg,kind=''){const n=$('onlineNotice');n.hidden=!msg;n.textContent=msg||'';n.className='online-notice '+kind;}
function roomCode(raw){return String(raw||'').trim().toUpperCase().replace(/[^A-Z2-9]/g,'').slice(0,8);}
const cleanNick=v=>String(v||'').trim().replace(/[\x00-\x1f\x7f]/g,'').slice(0,18);
let nickname='';try{nickname=cleanNick(localStorage.getItem(nickStore));}catch{}
function storedNick(){return nickname;}
function setNick(v){nickname=cleanNick(v);try{localStorage.setItem(nickStore,nickname)}catch{}}
function rememberRoomProfile(data){
 const current=data.members?.[data.seat];if(!current)return;
 setNick(current.name);options.avatar=M.avatarId(current.avatar);if(M.validCharacter(current.character))options.character=current.character;
 try{localStorage.setItem('mahjong-dojo-options',JSON.stringify(options))}catch{}
}
function clearInvite(){const u=new URL(location.href);if(u.searchParams.has('room')){u.searchParams.delete('room');history.replaceState(null,'',u);}}

function sessionSave(){try{if(online)sessionStorage.setItem(onlineStore,JSON.stringify({code:online.code,token:online.token}));else sessionStorage.removeItem(onlineStore)}catch{}}
async function api(path,body,session=online){
 const headers={'Accept':'application/json'};if(body!==undefined)headers['Content-Type']='application/json';if(session?.token)headers['X-Mahjong-Session']=session.token;if(friendToken)headers['X-Dojo-Profile']=friendToken;
 let response;
 try{response=await fetch(path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});}catch{throw new Error('通信が切れました。再接続しています。');}
 let data;try{data=await response.json()}catch{throw new Error('サーバーから応答を取得できませんでした。');}
 if(!response.ok){const e=new Error(data.error||'通信エラーが発生しました。');e.status=response.status;e.view=data.view;throw e;}
 return data;
}
function resetSelection(){selected=null;riichiMode=false;hintRequested=false;coachCache=null;}
function headerOnline(){
 const connected=online&&online.status!=='connecting',inGame=!!G;
 $('modeLabel').textContent=online?(online.status==='lobby'?'オンラインロビー':online.status==='connecting'?'接続中':'オンライン対局'):inGame?'CPU対局':'ロビー';
 $('gameLive').hidden=!inGame;$('friendsBtn').hidden=!!(online&&online.status==='game');
 $('onlineBtn').hidden=!connected;
 $('onlineBtn').textContent='ルーム情報';
 $('newBtn').hidden=!connected&&!inGame;
 $('newBtn').textContent=connected?'ルーム退出':'ロビーへ戻る';updateInviteUI();
}
function clearTable(){
 clearTimer();closeRonPrompt();closeDialog(true);clearDealAnimation();clockPausedAt=null;G=null;alertedResult=null;seenEffect=null;lastTurnNotice='';for(let i=0;i<4;i++)$('seatRiichi'+i).hidden=true;resetSelection();
 for(const id of ['actionEffect','recentAction','resultNotice','turnClock','decision'])$(id).hidden=true;
 delete $('actionEffect').dataset.effect;$('actionEffect').replaceChildren();stopVoice();clearStamps();
}
function showGameScreen(){
 if(audioContext?.state==='running'&&options.sound==='character')prepareVoices('character');
 $('homeLobby').hidden=true;$('lobby').hidden=true;$('mainGame').hidden=false;$('gameFooter').hidden=false;headerOnline();$('stampToolbar').hidden=online?.status!=='game';$('mainGame').classList.toggle('online-stamps',!$('stampToolbar').hidden);if($('stampToolbar').hidden)closeStampTray();
}
function refreshHomeAvatar(){
 $('homeAvatar').innerHTML=avatarHTML(options.avatar,cleanNick($('homeNick').value)||'ゲスト');
}
function renderHomeCast(){
 $('homeCastNote').textContent='選択中：'+M.characters[options.character].name+'　・　CPUはランダム';
 $('homeCast').innerHTML=M.characterIds.map(id=>'<button type="button" class="home-character" data-character="'+id+'" aria-pressed="'+(id===options.character)+'" '+(online?'disabled':'')+' title="'+esc(M.characters[id].animal+'・'+M.characters[id].country)+'"><span class="character-portrait char-'+id+'" role="img" aria-label="'+esc(portraitLabel(M.characters[id]))+'"></span><strong>'+esc(M.characters[id].name)+'</strong>'+countryFlag(M.characters[id])+'<span class="cast-check" aria-hidden="true">✓</span></button>').join('');
 $('homeCast').querySelectorAll('button').forEach(btn=>btn.onclick=()=>{if(online||G||friendInviteBusy||inviteActionBusy)return;saveCharacter(btn.dataset.character);$('homeCastNote').textContent='選択中：'+M.characters[options.character].name+'　・　CPUはランダム';$('homeCast').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.character===options.character)));});
}
function renderHome(){
 $('homeLobby').hidden=false;$('lobby').hidden=true;$('mainGame').hidden=true;$('gameFooter').hidden=true;
 $('homeNick').value=storedNick();
 $('homeTimeMode').innerHTML=timeModeEntries().map(([k,v])=>'<option value="'+k+'">'+v.label+'</option>').join('');
 $('homeTimeMode').value='off';$('homeDifficulty').value=options.difficulty;
 renderHomeCast();
 const connecting=!!online;
 for(const id of ['startCpu','startFriends','homeNick','homeTimeMode','homeDifficulty'])$(id).disabled=connecting;
 refreshHomeAvatar();headerOnline();syncMusic();
}
function returnHome(){
 if(online)return;
 saveCompletedMatch();clearTable();renderHome();statusNotice('');
}
function enterOnline(data){
 clearTimeout(onlinePoll);clearTable();rememberRoomProfile(data);clearInvite();
 serverClock=null;online={code:data.room,token:data.token,rev:-1,status:'connecting'};sessionSave();onlineBusy=false;resetSelection();applyView(data);schedulePoll(200);
}
function exitLocal(msg='',kind=''){
 lobbyInviteNotice='';
 clearTimeout(onlinePoll);onlinePoll=null;
 // The nickname from the authenticated seat survives leaving or being removed.
 if(online?.members?.[online.seat])rememberRoomProfile(online);
 online=null;serverClock=null;onlineBusy=false;sessionSave();clearInvite();clearTable();renderHome();statusNotice(msg,kind);
}
function schedulePoll(ms=850){
 clearTimeout(onlinePoll);
 if(!online)return;
 const session=online;
 onlinePoll=setTimeout(async()=>{
  if(session!==online)return;
  if(onlineBusy||session.leaving){schedulePoll();return;}
  try{
   const data=await api('/api/rooms/'+session.code+'/state',undefined,session);
   if(online!==session)return;
   if(!session.leaving){statusNotice('');applyView(data);}
  }catch(e){
   if(online!==session)return;
   if([401,403,404].includes(e.status)){exitLocal(e.message,'warn');return;}
   statusNotice(e.message,'warn');
  }finally{if(online===session)schedulePoll(session.status==='lobby'?1200:G?.phase==='effect'?300:750);}
 },ms);
}
function applyView(data){
 if(!online||data.room!==online.code)return;
 if(Number.isFinite(data.serverNow)&&(!serverClock||data.serverNow>=serverClock.now))serverClock={now:data.serverNow,local:performance.now()};
 if(data.emotes)receiveStamps(data.emotes,data.serverNow,data.seat);
 if(data.rev<=online.rev)return;
 const prevStatus=online.status,prevHands=G?.hands,prevPhase=G?.phase,previousAt=G?.previousResult?.at;
 Object.assign(online,{rev:data.rev,seat:data.seat,host:data.host,status:data.status,members:data.members,difficulty:data.difficulty,timeMode:M.timeMode(data.timeMode,'off')});
 rememberRoomProfile(data);
 if(data.status==='lobby'){
  if(prevStatus!=='lobby')clearTable();
  $('homeLobby').hidden=true;$('mainGame').hidden=true;$('gameFooter').hidden=true;$('lobby').hidden=false;
  headerOnline();renderLobby();return;
 }
 if(!data.game)return;
 resetSelection();G=data.game;showGameScreen();
 if(G.last)G.last.d=G.players[G.last.i].discards[G.last.index];
 if(G.phase==='effect'&&G.effect?.resume==='ended'&&$('modal').open)closeDialog(true);
 if((prevStatus==='lobby'||prevStatus==='connecting'||prevHands!==G.hands)&&['result','final','review','room','previous'].includes(modalKind))closeDialog(true);
 render();
 if(data.status==='finished'&&prevStatus!=='finished'){showFinal();return;}
 if(G.phase==='ended'&&(prevPhase!=='ended'||prevHands!==G.hands||prevStatus==='connecting'||prevStatus==='lobby'))showResult(true);
 else if(prevStatus==='game'&&G.phase!=='effect'&&G.previousResult?.at&&G.previousResult.at!==previousAt)notifyResult(G.previousResult);
}
async function sendAction(type,fields={}){
 if(!online||online.leaving||onlineBusy&&type!=='leave')return;
 const session=online;if(type==='leave')session.leaving=true;onlineBusy=true;statusNotice('');
 try{
  const data=await api('/api/rooms/'+session.code+'/action',{type,...fields,rev:session.rev},session);
  if(online!==session||session.leaving&&type!=='leave')return;
  if(data.left){exitLocal('ルームを退出しました。');return;}
  applyView(data);
 }catch(e){
  if(online!==session||session.leaving&&type!=='leave')return;
  if([401,403,404].includes(e.status)){exitLocal(e.message,'warn');return;}
  if(e.view)applyView(e.view);
  statusNotice(e.message,'warn');
 }finally{if(online===session){if(type==='leave')session.leaving=false;if(!session.leaving){onlineBusy=false;schedulePoll(250);}}}
}
async function copyRoomLink(button){
 if(!online)return;const url=location.origin+'/?room='+online.code;
 try{await navigator.clipboard.writeText(url);button.textContent='招待リンクをコピー済み';}
 catch{statusNotice('招待リンク：'+url,'');}
}
const stampChoices={hello:'よろしく！',happy:'うれしい！',sad:'しくしく…',angry:'ぷんぷん！',sulk:'むぅ…',thinking:'うーん…'};
const stampThemes={hello:'よろしく',happy:'喜ぶ',sad:'悲しむ',angry:'怒り',sulk:'すねる',thinking:'考える'};
const legacyStamps={nice:'happy',wow:'happy',thanks:'happy',sorry:'sad',laugh:'happy'};
let stampSeen=new Set(),stampBusy=false,stampCooldown=0;
const stampSeatSlots=Array.from({length:4},(_,i)=>{
 const slot=document.createElement('div');slot.className='seat-stamp-slot';slot.dataset.stampSeat=i;
 slot.setAttribute('aria-live','polite');slot.setAttribute('aria-atomic','true');return slot;
});
function stampBubbleHTML(character,kind){return stampArt(character,kind)+'<strong>'+stampChoices[kind]+'</strong>';}
function stampButtons(id,attr){return Object.entries(stampThemes).map(([kind,label])=>'<button class="stamp-choice" '+attr+'="'+kind+'" aria-label="'+label+'">'+stampArt(id,kind)+'<small>'+label+'</small></button>').join('');}
function showStampPreview(){
 let id=M.avatarId(options.avatar);
 dialog('<div class="dialog-head"><h2>スタンプ図鑑</h2><button class="close" id="closeModal">閉じる</button></div><p>8匹 × 6種類、計48種類のオリジナルスタンプ。キャラクターを選んで試せます。</p><div class="stamp-cast-picker" id="stampCastPicker">'+M.characterIds.map(c=>'<button class="avatar-choice" data-stamp-character="'+c+'" aria-pressed="'+(c===id)+'">'+avatarHTML(c,M.characters[c].name)+'<small>'+M.characters[c].name+'</small></button>').join('')+'</div><div class="stamp-preview-field stamp-preview-characters" id="stampSample"></div><div class="stamp-preview-grid" id="stampPreviewGrid"></div><p class="muted">対局中、送信したキャラクターの真上にスタンプが出ます。</p>','stamps');
 function paint(kind='hello',rebuild=true){
  $('stampSample').innerHTML='<div class="stamp-preview-seat"><div class="portrait-anchor"><div class="seat-stamp-slot"><div class="seat-stamp-bubble">'+stampBubbleHTML(id,kind)+'</div></div><span class="character-portrait char-'+id+'"></span></div><strong>'+M.characters[id].name+'</strong></div>';
  if(rebuild)$('stampPreviewGrid').innerHTML=stampButtons(id,'data-preview-stamp');
  $('stampPreviewGrid').querySelectorAll('[data-preview-stamp]').forEach(b=>b.onclick=()=>paint(b.dataset.previewStamp,false));
  $('stampCastPicker').querySelectorAll('[data-stamp-character]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.stampCharacter===id)));
 }
 $('stampCastPicker').querySelectorAll('[data-stamp-character]').forEach(b=>b.onclick=()=>{id=b.dataset.stampCharacter;paint();});paint();
}
function closeStampTray(){$('stampTray').hidden=true;$('stampBtn').setAttribute('aria-expanded','false');}
function clearStamps(){stampSeen.clear();stampSeatSlots.forEach(e=>e.replaceChildren());$('mainGame').classList.remove('online-stamps');$('stampToolbar').hidden=true;closeStampTray();$('stampStatus').textContent='';stampCooldown=0;stampBusy=false;}
function receiveStamps(list,serverNow=Date.now(),ownSeat=online?.seat){
 if(!online||!Number.isInteger(ownSeat))return;
 for(const e of list){
  const kind=Object.hasOwn(stampChoices,e.kind)?e.kind:legacyStamps[e.kind];
  if(!Object.hasOwn(stampChoices,kind)||stampSeen.has(e.id)||!Number.isInteger(e.seat)||e.seat<0||e.seat>3)continue;
  stampSeen.add(e.id);if(serverNow-e.at>5000)continue;
  const seat=(e.seat-ownSeat+4)%4,target=stampSeatSlots[seat],id=M.characterId(e.character||G?.players?.[seat]?.character,seat);
  const el=document.createElement('div');el.className='seat-stamp-bubble';el.title=e.name+'：'+stampChoices[kind];el.setAttribute('aria-label',el.title);el.innerHTML=stampBubbleHTML(id,kind);
  target.replaceChildren(el);setTimeout(()=>el.remove(),4200);
 }
 if(stampSeen.size>250)stampSeen=new Set(list.map(e=>e.id));
}
async function sendEmote(kind){
 if(online?.status!=='game'||stampBusy||Date.now()<stampCooldown)return;
 const session=online;stampBusy=true;closeStampTray();$('stampStatus').textContent='送信中…';
 try{const data=await api('/api/rooms/'+session.code+'/emote',{kind},session);if(online!==session)return;stampCooldown=Date.now()+1800;receiveStamps(data.emotes,data.serverNow,session.seat);$('stampStatus').textContent='スタンプ送信！';setTimeout(()=>{if(online===session)$('stampStatus').textContent='';},1800);}
 catch(e){if(online===session)$('stampStatus').textContent=e.message;}
 finally{if(online===session)stampBusy=false;}
}
$('stampBtn').onclick=()=>{
 const tray=$('stampTray');if(online?.status!=='game')return;
 if(!tray.hidden){closeStampTray();return;}
 tray.innerHTML=stampButtons(M.characterId(G?.players?.[0]?.character),'data-stamp');
 tray.querySelectorAll('[data-stamp]').forEach(b=>b.onclick=()=>sendEmote(b.dataset.stamp));
 tray.hidden=false;$('stampBtn').setAttribute('aria-expanded','true');
};
function slotHTML(i,m,editable){
 const host=i===online.host,me=i===online.seat;
 return '<div class="lobby-seat '+(m?'occupied':'')+'"><span class="lobby-avatar">'+(m?avatarHTML(m.avatar,m.name):'🤖')+'</span><div class="lobby-person"><strong>'+ (m?esc(m.name):'空席・CPUで参加')+'</strong><small>'+ (m?[host?'ホスト':'参加者',me?'あなた':''].filter(Boolean).join(' ・ '):(online.status==='lobby'?'友達の参加を待機中':'CPUが対局中'))+'</small></div>'+(m&&M.validCharacter(m.character)?'<span class="lobby-character-name">'+esc(M.characters[m.character].name)+'</span>':'')+(editable&&m&&!me?'<button class="small-btn" data-replace="'+i+'">CPUに交代</button>':'')+'</div>';
}
function renderLobby(){
 syncMusic();
 const isHost=online.host===online.seat,humans=online.members.filter(Boolean).length;
 $('lobby').innerHTML='<div class="lobby-main"><div class="lobby-title"><span class="lobby-kicker">オンライン対戦</span><h2>友達を待っています</h2><p>参加した人数に合わせて、空席にはCPUが入ります。</p></div><div class="room-code-card"><div><span>ルームコード</span><strong id="roomCodeText">'+online.code+'</strong></div><div class="lobby-invite-buttons"><button class="online-button" id="inviteFriendsLobby">フレンドを招待</button><button class="outline" id="copyLobby">招待リンクをコピー</button></div></div><p class="invite-success" id="lobbyInviteStatus" role="status">'+esc(lobbyInviteNotice)+'</p><p class="private-note">🔒 このルームのコードを知っている友達だけが参加できます。</p><div class="lobby-seats">'+online.members.map((m,i)=>slotHTML(i,m,isHost)).join('')+'</div><div class="field lobby-character-setting"><label for="lobbyCharacter">対局キャラクター</label>'+characterSelect('lobbyCharacter',online.members[online.seat]?.character,true)+'</div><div class="lobby-summary"><span>人間 '+humans+'人</span><span>CPU '+(4-humans)+'人</span><span>東風戦</span>'+(isHost?'':'<span>制限時間：'+M.timeModes[online.timeMode].label+'</span>')+'</div>'+(isHost?'<div class="field lobby-clock-setting"><label for="lobbyTimeMode">打牌の制限時間</label>'+timeSelect('lobbyTimeMode',online.timeMode)+'</div>':'')+'<div class="lobby-actions"><button class="outline" id="leaveLobby">退出</button><button class="online-button" id="startOnline" '+(!isHost?'disabled':'')+'>'+ (isHost?'対局開始':'ホストの開始を待っています')+'</button></div></div><aside class="lobby-tip"><div class="coach-logo">✦</div><h3>みんなで練習</h3><p>それぞれのプレイヤーが、自分の手牌だけを見ながらAIコーチのヒントを受け取れます。</p><ol><li>ルームコードか招待リンクを共有</li><li>参加者がそろったらホストが開始</li><li>全員同じ麻雀卓で対局</li></ol><p class="muted">ログインは不要です。招待リンクは一緒に遊ぶ友達だけに共有してください。</p></aside>';
 $('inviteFriendsLobby').onclick=showFriends;$('inviteFriendsLobby').disabled=humans===4;$('copyLobby').onclick=()=>copyRoomLink($('copyLobby'));$('leaveLobby').onclick=showLeave;$('startOnline').onclick=()=>sendAction('start');if($('lobbyTimeMode'))$('lobbyTimeMode').onchange=async()=>{const el=$('lobbyTimeMode');$('startOnline').disabled=true;el.disabled=true;await sendAction('timeMode',{timeMode:el.value});if($('lobbyTimeMode')===el){el.value=online.timeMode;el.disabled=false;$('startOnline').disabled=false;}};
 $('lobbyCharacter').onchange=async()=>{const select=$('lobbyCharacter');if(!M.validCharacter(select.value))return;select.disabled=true;
  if($('startOnline'))$('startOnline').disabled=true;await sendAction('character',{character:select.value});
  if($('lobbyCharacter')===select){select.value=online?.members?.[online.seat]?.character||'';select.disabled=false;if($('startOnline'))$('startOnline').disabled=!isHost;}};
 $('lobby').querySelectorAll('[data-replace]').forEach(b=>b.onclick=()=>showReplace(Number(b.dataset.replace)));
}
function showReplace(i){
 if(!online||online.host!==online.seat)return;
 let name=online.members[i]?.name;if(!name)return;
 dialog('<div class="dialog-head"><h2>CPUに交代</h2><button class="close" id="closeModal">閉じる</button></div><p>'+esc(name)+'さんをこのルームから退出させますか？ 対局中はCPUが引き継ぎます。</p><div class="modal-actions"><button id="cancelReplace">キャンセル</button><button class="primary" id="confirmReplace">CPUに交代</button></div>','replace');
 $('cancelReplace').onclick=closeDialog;$('confirmReplace').onclick=()=>{closeDialog();sendAction('replace',{seat:i});};
}
function showLeave(){
 if(!online)return;dialog('<div class="dialog-head"><h2>ルームから退出</h2><button class="close" id="closeModal">閉じる</button></div><p>退出すると、対局中の場合はCPUがあなたの席を引き継ぎます。ほかの参加者はそのまま遊べます。</p><div class="modal-actions"><button id="cancelLeave">キャンセル</button><button class="primary" id="confirmLeave">退出</button></div>','leave');
 $('cancelLeave').onclick=closeDialog;$('confirmLeave').onclick=()=>{closeDialog();sendAction('leave');};
}
function showRoomInfo(){
 if(!online){showOnlineEntry();return;}
 const isHost=online.host===online.seat;
 dialog('<div class="dialog-head"><h2>ルーム情報</h2><button class="close" id="closeModal">閉じる</button></div><div class="room-code-card"><div><span>ルームコード</span><strong>'+online.code+'</strong></div><button class="outline" id="copyRoom">招待リンクをコピー</button></div><p>現在の参加者</p><div class="lobby-seats">'+online.members.map((m,i)=>slotHTML(i,m,isHost)).join('')+'</div><p class="muted">対局中の新規参加はできません。退席したプレイヤーはCPUになります。</p><div class="modal-actions"><button id="leaveRoom">退出</button><button class="primary" id="backRoom">戻る</button></div>','room');
 $('copyRoom').onclick=()=>copyRoomLink($('copyRoom'));$('leaveRoom').onclick=showLeave;$('backRoom').onclick=closeDialog;
 $('modal').querySelectorAll('[data-replace]').forEach(b=>b.onclick=()=>showReplace(Number(b.dataset.replace)));
}
function showOnlineEntry(prefill=''){
 dialog('<div class="dialog-head"><h2>友達と対戦</h2><button class="close" id="closeModal">閉じる</button></div><p>自分と友達、空席のCPUで四人麻雀を始めよう。</p><div class="entry-field"><label for="onlineNick">ニックネーム</label><input id="onlineNick" type="text" maxlength="18" placeholder="ニックネーム"></div><div class="field"><label for="entryAvatar">アイコン</label>'+avatarSelect('entryAvatar',options.avatar)+'</div><div class="field"><label for="entryCharacter">対局キャラクター</label>'+characterSelect('entryCharacter',options.character)+'</div><div class="entry-choice"><div><h3>ルームを作る</h3><p>友達に招待リンクを送って待機します。</p><div class="entry-time"><label for="roomTimeMode">打牌の制限時間</label>'+timeSelect('roomTimeMode','off')+'</div></div><button class="online-button" id="createRoom">作成</button></div><div class="entry-choice join-choice"><div><h3>ルームに参加</h3><p>友達から受け取ったコードを入力。</p><input id="joinCode" type="text" maxlength="8" autocapitalize="characters" placeholder="例：ABCD2345" autocomplete="off"></div><button class="outline" id="joinRoom">参加</button></div><p id="entryError" role="status" class="entry-error"></p><p class="muted">ChatGPTへのログインやアカウント登録は不要です。参加するにはルームコードが必要です。</p>','entry');
 $('onlineNick').value=storedNick();$('joinCode').value=roomCode(prefill);
 const submit=async isNew=>{
  const name=cleanNick($('onlineNick').value),code=roomCode($('joinCode').value);
  if(!name){$('entryError').textContent='ニックネームを入力してください。';return;}
  if(!isNew&&code.length!==8){$('entryError').textContent='8文字のコードを入力してください。';return;}
  $('entryError').textContent='接続しています…';$('createRoom').disabled=true;$('joinRoom').disabled=true;
  try{let data=await api(isNew?'/api/rooms':'/api/rooms/'+code+'/join',{name,avatar:$('entryAvatar').value,difficulty:options.difficulty,lastCharacter:lastOwnCharacter,character:$('entryCharacter').value,...(isNew?{timeMode:$('roomTimeMode').value}:{})},null);enterOnline(data);}
  catch(e){if($('entryError')){$('entryError').textContent=e.message;$('createRoom').disabled=false;$('joinRoom').disabled=false;}}
 };
 $('createRoom').onclick=()=>submit(true);$('joinRoom').onclick=()=>submit(false);
}
$('onlineBtn').onclick=()=>online?showRoomInfo():showOnlineEntry();
$('recordsBtn').onclick=showRecords;$('coachRecordsBtn').onclick=showRecords;
$('homeNick').addEventListener('input',()=>{setNick($('homeNick').value);refreshHomeAvatar();});
$('homeNick').addEventListener('change',()=>{$('homeNick').value=storedNick();});
$('homeDifficulty').onchange=()=>{options.difficulty=$('homeDifficulty').value;try{localStorage.setItem('mahjong-dojo-options',JSON.stringify(options))}catch{}};
$('startCpu').onclick=()=>{if(online||G||friendInviteBusy||inviteActionBusy)return;setNick($('homeNick').value);options.difficulty=$('homeDifficulty').value;startGame($('homeTimeMode').value);};
$('startFriends').onclick=()=>{if(online||G||friendInviteBusy||inviteActionBusy)return;setNick($('homeNick').value);showOnlineEntry();};
$('friendsBtn').onclick=showFriends;$('homeFriends').onclick=showFriends;$('homeStamps').onclick=showStampPreview;$('homeAvatar').onclick=showSettings;$('homeBadges').onclick=showBadges;
$('homeRecords').onclick=showRecords;$('homeYaku').onclick=showYaku;$('homeSettings').onclick=showSettings;$('enableBgm').onclick=()=>unlockAudio();
$('invitesBtn').onclick=showInvites;$('openInvites').onclick=showInvites;$('viewInviteToast').onclick=showInvites;$('dismissInviteToast').onclick=dismissInvitePopup;
renderHome();setInterval(updateClock,100);refreshInvites();setInterval(refreshInvites,4000);window.addEventListener('focus',refreshInvites);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshInvites();});
(async()=>{
 let saved;try{saved=JSON.parse(sessionStorage.getItem(onlineStore)||'null')}catch{}
 const linkCode=roomCode(new URLSearchParams(location.search).get('room'));
 if(saved?.code&&saved?.token&&(!linkCode||linkCode===saved.code)){
  clearTimer();seenEffect=null;online={code:saved.code,token:saved.token,rev:-1,status:'connecting'};
  renderHome();statusNotice('ルームに再接続しています…');
  try{let data=await api('/api/rooms/'+saved.code+'/state',undefined,online);clearInvite();statusNotice('');applyView(data);schedulePoll();}
  catch(e){exitLocal(e.message,'warn');if(linkCode)showOnlineEntry(linkCode);}
 }else if(linkCode)showOnlineEntry(linkCode);
})();
})();
