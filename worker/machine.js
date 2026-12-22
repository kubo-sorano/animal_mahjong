/* Shared, authoritative four-player riichi mahjong state machine. */
const M=globalThis.MJ;
const cpuNames=['CPU アオ','CPU ミドリ','CPU アカ','CPU シロ'];
const winds=['東','南','西','北'],digits=['一','二','三','四','五','六','七','八','九'];
const remove=(h,ts)=>{let r=h.slice();for(let t of ts)r.splice(r.indexOf(t),1);return r;};
const player=(name)=>({name,score:25000,h:[],draw:null,melds:[],discards:[],riichi:false,ippatsu:false,furiten:false,rinshan:false,kuikae:[],log:[],handLogStart:0});
function createGame(room,now){
 const cast=M.assignCharacters(room.members.map(m=>m?.lastCharacter),room.members.map(m=>m?.character));
 const g={players:room.members.map((m,i)=>({...player(m?.name||cpuNames[i]),character:cast[i]})),dealer:0,round:0,honba:0,pool:0,phase:'initial',turn:0,event:'',hands:0,matchId:crypto.randomUUID(),matchStats:M.newMatchStats()};
 room.game=g;room.status='game';newHand(room,now);return g;
}
const isHuman=(r,i)=>!!r.members[i];
const seat=(g,i)=>27+(i-g.dealer+4)%4;
const dora=g=>g.indicators.map(M.doraNext);
const withDraw=p=>[...p.h,...(p.draw!==null?[p.draw]:[])];
const roundName=g=>'東'+digits[g.round]+'局';
function newHand(r,now){
 const g=r.game,w=M.shuffle();g.dead=w.splice(-14);g.live=w;g.indicators=[g.dead[4]];g.last=null;g.pending=null;g.effect=null;g.kanCount=0;g.hands++;g.ended=null;g.skipsRon=[];g.skipsCall=[];M.resetClock(g,r.timeMode);
 for(let p of g.players)Object.assign(p,{h:M.sort(g.live.splice(-13)),draw:null,melds:[],discards:[],riichi:false,ippatsu:false,furiten:false,rinshan:false,kuikae:[],handLogStart:p.log.length});
 g.turn=g.dealer;g.event='配牌中';M.beginEffect(g,'deal',g.dealer,{},now,'deal');
}
const RIICHI_AUTO_DELAY=650;
function riichiAutoTurn(r,i){
 const g=r.game,p=g.players[i];
 return g.phase==='turn'&&g.turn===i&&isHuman(r,i)&&p.riichi&&M.shouldAutoTsumogiri(p,!!winScore(g,i,p.draw,true,false));
}
function draw(r,i,now,replacement=false){
 const g=r.game,p=g.players[i];
 if(!g.live.length){exhaustive(r,now);return;}
 g.turn=i;if(!p.riichi)p.furiten=false;p.kuikae=[];p.draw=replacement?g.dead[g.kanCount-1]:g.live.pop();if(replacement)g.live.pop();p.rinshan=replacement;
 g.phase='turn';g.event=p.name+'がツモ';g.nextAt=now+450;
 if(isHuman(r,i)){
  if(riichiAutoTurn(r,i)){g.nextAt=now+RIICHI_AUTO_DELAY;g.clock=null;}
  else{g.nextAt=0;M.startClock(g,i,now,'turn');}
 }
}
function viewCounts(g,i){let p=g.players[i];return M.counts([...withDraw(p),...g.indicators,...g.players.flatMap(p=>[...p.melds.flatMap(m=>m.tiles),...p.discards.filter(d=>!d.taken).map(d=>d.t)])]);}
function ranks(g,i,difficulty='normal',coach=false){let p=g.players[i];const context={seat:seat(g,i),roundWind:27,ownDiscards:p.discards,furiten:p.furiten,riichi:p.riichi,canRiichi:canRiichi(g,i),score:p.score,draw:p.draw,bans:p.kuikae,live:g.live.length};const args=[withDraw(p),p.melds,viewCounts(g,i),g.players.filter((_,j)=>j!==i),dora(g)];return (coach?M.coachRank(...args,context):M.rank(...args,difficulty!=='easy',context)).filter(x=>!M.isBanned(x.t,p.kuikae));}
function canRiichi(g,i){let p=g.players[i];return !p.riichi&&M.closed(p.melds)&&p.score>=1000&&g.live.length>=4&&p.draw!==null;}
function winScore(g,i,t,tsumo=false,ura=true){
 let p=g.players[i],h=tsumo?withDraw(p):[...p.h,t];
 if(!M.validTile(t))return null;
 if(!tsumo){if(p.furiten)return null;let waits=M.waitTiles(p.h,p.melds.length,p.melds);if(!waits.includes(M.baseTile(t))||p.discards.some(d=>waits.includes(M.baseTile(d.t))))return null;}
 if(M.shanten(h,p.melds.length)!==-1)return null;
 const ctx={tsumo,seat:seat(g,i),roundWind:27,riichi:p.riichi,ippatsu:p.ippatsu,doras:dora(g),last:g.live.length===0&&!(tsumo&&p.rinshan),rinshan:tsumo&&p.rinshan};
 if(p.riichi&&ura)ctx.ura=g.indicators.map((_,j)=>M.doraNext(g.dead[5+j*2]));
 return M.score(h,p.melds,t,ctx);
}
function discard(r,i,index,declare,now,record=true){
 let g=r.game,p=g.players[i],h=withDraw(p);
 if(g.phase!=='turn'||g.turn!==i||!Number.isInteger(index)||index<0||index>=h.length||p.riichi&&index!==p.h.length||M.isBanned(h[index],p.kuikae))return false;
 const t=h[index];let rest=h.slice();rest.splice(index,1);
 if(declare&&(!canRiichi(g,i)||M.shanten(rest,p.melds.length)!==0))return false;
 if(record&&isHuman(r,i)){
  let a=ranks(g,i,'normal',true),best=a[0],picked=a.find(z=>z.t===t);
  if(best&&picked)p.log.push({round:roundName(g),t,recommended:best.t,shanten:picked.s,bestShanten:best.s,total:picked.total,bestTotal:best.total,good:picked.priority>=best.priority-12});
 }
 M.stopClock(g,now);if(p.riichi)p.ippatsu=false;
 if(declare){p.riichi=true;p.ippatsu=true;p.score-=1000;g.pool++;}
 p.h=M.sort(rest);p.draw=null;p.rinshan=false;p.kuikae=[];
 p.discards.push({t,riichi:declare,taken:false});g.last={i,index:p.discards.length-1,t};
 g.skipsRon=[];g.skipsCall=[];g.pending=null;g.phase='reaction';g.nextAt=now+180;g.event=p.name+(declare?'がリーチ！':'：'+M.names[t]+'を捨てた');if(declare)M.beginEffect(g,'riichi',i,{tile:t,from:i},now,'reaction');return true;
}
function bans(t,opt){return M.callBans(t,opt);}
function callOptions(g,i,from,t){
 const p=g.players[i];if(p.riichi||!g.live.length)return [];
 return M.callChoices(p.h,t,i===(from+1)%4,g.kanCount<4&&g.live.length>=2);
}
function evaluateCall(g,i,t,opt){
 let p=g.players[i],rest=remove(p.h,opt.tiles),m=p.melds.length+1,before=M.shanten(p.h,p.melds.length),after=opt.type==='kan'?M.shanten(rest,m):Math.min(...M.uniq(rest).filter(x=>!M.isBanned(x,bans(t,opt))).map(x=>M.shanten(remove(rest,[x]),m)));
 let ms=[...opt.tiles,t],bt=M.baseTile(t),yak=opt.type!=='chi'&&(bt>=31||bt===seat(g,i)||bt===27),prev=p.melds.some(x=>x.type!=='chi'&&(M.baseTile(x.tiles[0])>=31||M.baseTile(x.tiles[0])===seat(g,i)||M.baseTile(x.tiles[0])===27));
 let opened=[...p.melds.flatMap(x=>x.tiles),...ms],tanyao=opened.every(x=>!M.terminal(x))&&[...rest,...opened].filter(M.terminal).length<=1;
 return {...opt,before,after,yak,good:(after<before&&(yak||prev||tanyao))||(yak&&after<=before&&before<=2),reason:yak?'役牌でアガリに必要な役を確保できます。':after<before?'テンパイに近づきます。ただし鳴くとリーチはできません。':'手の進みがあまり変わらず、見送りも有力です。'};
}
function react(r,now){
 let g=r.game,from=g.last.i,t=g.last.t,order=[1,2,3].map(k=>(from+k)%4);
 for(let i of order){if(g.skipsRon.includes(i))continue;let score=winScore(g,i,t);if(!score)continue;
  if(isHuman(r,i)){g.pending={i,from,t,kind:'ron'};g.phase='decision';g.nextAt=0;M.startClock(g,i,now,'decision');return;}
  finishWin(r,i,from,t,score,now);return;
 }
 let choices=[];
 for(let i of order){if(g.skipsCall.includes(i))continue;let opts=callOptions(g,i,from,t).map(o=>evaluateCall(g,i,t,o));if(!isHuman(r,i))opts=opts.filter(o=>o.good);if(opts.length){opts.sort((a,b)=>Number(b.type!=='chi')-Number(a.type!=='chi')||a.after-b.after||Number(b.yak)-Number(a.yak));choices.push({i,opts});}}
 choices.sort((a,b)=>Number(b.opts[0].type!=='chi')-Number(a.opts[0].type!=='chi')||order.indexOf(a.i)-order.indexOf(b.i));
 if(choices.length){let first=choices[0];
  if(isHuman(r,first.i)){let opts=first.opts.filter(o=>o.type!=='chi'||!choices.slice(1).some(c=>c.opts.some(o=>o.type!=='chi')));g.pending={i:first.i,from,t,kind:'call',opts};g.phase='decision';g.nextAt=0;M.startClock(g,first.i,now,'decision');return;}
  makeCall(r,first.i,from,t,first.opts[0],now);return;
 }
 g.pending=null;draw(r,(from+1)%4,now);
}
function cancelIppatsu(g){for(let p of g.players)p.ippatsu=false;}
function makeCall(r,i,from,t,opt,now){
 let g=r.game,p=g.players[i];M.stopClock(g,now);g.pending=null;p.h=M.sort(remove(p.h,opt.tiles));p.draw=null;p.melds.push({type:opt.type,tiles:M.sort([...opt.tiles,t]),closed:false,from,called:t});g.players[from].discards[g.last.index].taken=true;p.kuikae=bans(t,opt);cancelIppatsu(g);g.event=p.name+'が'+opt.label;g.turn=i;
 if(opt.type==='kan'){g.kanCount++;g.indicators.push(g.dead[4+2*g.kanCount]);}
 M.beginEffect(g,opt.type,i,{from,tile:t,tiles:p.melds.at(-1).tiles},now,opt.type==='kan'?'replacement':'turn');
}
function makeKan(r,i,t,now){
 let g=r.game,p=g.players[i];t=M.baseTile(t);if(!M.validTile(t)||g.phase!=='turn'||g.turn!==i||p.draw===null||g.kanCount>=4||g.live.length<2||M.counts(withDraw(p))[t]!==4||p.riichi)return false;
 const tiles=M.tileChoices(withDraw(p),[t,t,t,t])[0];if(!tiles)return false;
 M.stopClock(g,now);p.h=M.sort(remove(withDraw(p),tiles));p.draw=null;p.melds.push({type:'kan',tiles,closed:true});cancelIppatsu(g);g.kanCount++;g.indicators.push(g.dead[4+2*g.kanCount]);g.event=p.name+'が暗槓';M.beginEffect(g,'kan',i,{tile:tiles.find(M.isRed)??tiles[0],tiles,closed:true},now,'replacement');return true;
}
function pass(r,i,now){
 let g=r.game,d=g.pending;if(g.phase!=='decision'||d?.i!==i)return false;
 M.stopClock(g,now);if(d.kind==='ron'){g.players[i].furiten=true;g.skipsRon.push(i);}else g.skipsCall.push(i);
 g.pending=null;g.phase='reaction';g.nextAt=now;return true;
}
function cpuAct(r,i,now){
 let g=r.game,p=g.players[i],t=p.draw;
 if(t!==null){let score=winScore(g,i,t,true);if(score){finishWin(r,i,null,t,score,now);return;}}
 if(p.riichi){discard(r,i,p.h.length,false,now,false);return;}
 if(t!==null&&g.kanCount<4&&g.live.length>=2&&r.difficulty!=='easy'){let q=M.counts(withDraw(p)).findIndex(x=>x===4);if(q>=0&&makeKan(r,i,q,now))return;}
 let a=ranks(g,i,r.difficulty),best=a[0];if(!best){exhaustive(r,now);return;}
 if(r.difficulty==='easy'&&a.length>1&&Math.random()<.28)best=a[Math.min(a.length-1,1+Math.floor(Math.random()*2))];else if(r.difficulty==='normal'&&a.length>1&&a[1].s===best.s&&Math.random()<.12)best=a[1];
 discard(r,i,withDraw(p).lastIndexOf(best.t),canRiichi(g,i)&&best.s===0,now,false);
}
function finishWin(r,i,from,t,score,now){
 let g=r.game,p=g.players[i],before=g.players.map(p=>p.score);M.stopClock(g,now);
 if(from===null){for(let j=0;j<4;j++)if(j!==i){let v=(i===g.dealer||j===g.dealer?score.tsumoDealer:score.tsumoChild)+100*g.honba;g.players[j].score-=v;p.score+=v;}}
 else{let v=score.ron+300*g.honba;g.players[from].score-=v;p.score+=v;}
 p.score+=g.pool*1000;g.pool=0;g.phase='ended';g.nextAt=0;g.pending=null;g.event=p.name+'が'+(from===null?'ツモ！':'ロン！');
 g.ended={title:p.name+'のアガリ',subtitle:from===null?'ツモ和了':'ロン和了 ・ '+g.players[from].name+'の放銃',score,from,winTile:t,at:now,winnerName:p.name,fromName:from===null?null:g.players[from].name,hand:M.sort(from===null?withDraw(p):[...p.h,t]),melds:p.melds,winner:i,delta:g.players.map((x,j)=>x.score-before[j]),repeat:i===g.dealer,draw:false};saveResultDetails(g);M.beginEffect(g,from===null?'tsumo':'ron',i,{from,tile:t},now,'ended');
}
function exhaustive(r,now){
 let g=r.game,tenpai=g.players.map(p=>M.shanten(p.h,p.melds.length)===0),n=tenpai.filter(Boolean).length,before=g.players.map(p=>p.score);
 M.stopClock(g,now);if(n>0&&n<4)g.players.forEach((p,i)=>p.score+=tenpai[i]?3000/n:-3000/(4-n));
 g.phase='ended';g.pending=null;g.effect=null;g.nextAt=0;g.event='流局';g.ended={title:'流局',subtitle:'山の牌がなくなりました。テンパイ：'+(g.players.filter((p,i)=>tenpai[i]).map(p=>p.name).join('、')||'なし'),tenpai,repeat:tenpai[g.dealer],draw:true,delta:g.players.map((p,i)=>p.score-before[i]),at:now};saveResultDetails(g);
}
function saveResultDetails(g){
 const e=g.ended;if(!e)return;
 e.roundLabel=roundName(g)+' '+g.honba+'本場';
 e.resultPlayers=g.players.map((p,i)=>({name:p.name,score:p.score,wind:winds[seat(g,i)-27]}));
 M.trackMatchRound(g);
}
const matchOver=g=>g.players.some(p=>p.score<0)||g.round===3&&!g.ended.repeat;
function advance(r,now){
 const g=r.game;if(g.phase!=='ended')return false;
 if(matchOver(g)){if(g.pool){const top=M.finalStandings(g.players,g.pool)[0];g.players[top.i].score=top.score;g.pool=0;}r.status='finished';return true;}
 if(!g.ended.resultPlayers)saveResultDetails(g);g.previousResult=g.ended;
 if(g.ended.repeat)g.honba++;else{g.dealer=(g.dealer+1)%4;g.round++;g.honba=g.ended.draw?g.honba+1:0;}
 newHand(r,now);return true;
}
function expireClock(r,now){
 const g=r.game,c=g?.clock;if(r.status!=='game'||!c||now<c.deadline)return false;
 const i=c.i,p=g.players[i];
 if(g.phase==='turn'&&g.turn===i){
  const idx=M.timeoutIndex(p);if(!discard(r,i,idx,false,now))return false;
  g.event+='（時間切れ）';return true;
 }
 if(g.phase==='decision'&&g.pending?.i===i){
  if(!pass(r,i,now))return false;
  g.event=p.name+'：時間切れ・見送り';return true;
 }
 return false;
}
function step(r,now){
 if(r.status!=='game')return false;
 let g=r.game;
 if(expireClock(r,now))return true;
 if(g.phase==='effect'){
  if(now<g.nextAt)return false;
  const fx=g.effect;
  if(fx.resume==='deal'){g.effect=null;draw(r,g.dealer,now);}
  else if(fx.resume==='reaction'){g.phase='reaction';g.nextAt=now;}
  else if(fx.resume==='replacement')draw(r,fx.i,now,true);
  else if(fx.resume==='turn'){g.phase='turn';g.turn=fx.i;g.nextAt=isHuman(r,fx.i)?0:now+450;if(isHuman(r,fx.i))M.startClock(g,fx.i,now,'turn');}
  else if(fx.resume==='ended'){g.phase='ended';g.nextAt=0;}
  return true;
 }
 if(g.phase==='reaction'&&now>=g.nextAt){react(r,now);return true;}
 // Polling from any participant advances a forced riichi discard; no client click or timer is needed.
 if(g.phase==='turn'&&now>=g.nextAt&&riichiAutoTurn(r,g.turn)){
  const i=g.turn,p=g.players[i];if(!discard(r,i,p.h.length,false,now))return false;
  g.event=p.name+'：'+M.names[g.last.t]+'を自動ツモ切り';return true;
 }
 if(g.phase==='turn'&&!isHuman(r,g.turn)&&now>=g.nextAt){cpuAct(r,g.turn,now);return true;}
 if(g.phase==='decision'&&!isHuman(r,g.pending.i)){pass(r,g.pending.i,now);return true;}
 return false;
}
function applyGame(r,i,a,now){
 let g=r.game;if(r.status!=='game')return false;
 switch(a.type){
 case 'discard':return discard(r,i,a.index,a.riichi===true,now);
 case 'tsumo':{if(g.phase!=='turn'||g.turn!==i)return false;let t=g.players[i].draw,s=winScore(g,i,t,true);if(!s)return false;finishWin(r,i,null,t,s,now);return true;}
 case 'ankan':return makeKan(r,i,a.tile,now);
 case 'ron':{let d=g.pending;if(g.phase!=='decision'||d?.i!==i||d.kind!=='ron')return false;let s=winScore(g,i,d.t);if(!s)return false;finishWin(r,i,d.from,d.t,s,now);return true;}
 case 'call':{let d=g.pending;if(g.phase!=='decision'||d?.i!==i||d.kind!=='call'||!Number.isInteger(a.index)||!d.opts[a.index])return false;makeCall(r,i,d.from,d.t,d.opts[a.index],now);return true;}
 case 'pass':return pass(r,i,now);
 case 'advance':return r.host===i&&advance(r,now);
 default:return false;
 }
}
function publicView(r,i,rev,code){
 const members=r.members.map(m=>m?{name:m.name,avatar:M.avatarId(m.avatar),character:M.validCharacter(m.character)?m.character:null}:null);
 const base={room:code,rev,seat:i,host:r.host,status:r.status,members,difficulty:r.difficulty,timeMode:M.timeMode(r.timeMode,'off'),serverNow:Date.now()};
 if(!r.game||r.status==='lobby')return base;
 const g=r.game,rel=j=>(j-i+4)%4,order=[0,1,2,3].map(k=>(k+i)%4),p=g.players[i];
 const pending=g.pending?.i===i?{...g.pending,from:rel(g.pending.from),i:0}:null;
 let phase=g.phase==='turn'?(g.turn===i?'human':'cpu'):g.phase==='decision'?(pending?'decision':'reaction'):g.phase;
 const players=order.map(j=>{let x=g.players[j],own=j===i;return {name:x.name,character:M.characterId(x.character,j),avatar:M.avatarId(r.members[j]?.avatar),h:own?x.h:Array(x.h.length).fill(null),draw:own?x.draw:(x.draw===null?null:0),melds:x.melds.map(m=>({...m,...(m.from==null?{}:{from:rel(m.from)})})),discards:x.discards,score:x.score,riichi:x.riichi,ippatsu:own?x.ippatsu:false,furiten:own?x.furiten:false,rinshan:own?x.rinshan:false,kuikae:own?x.kuikae:[],isHuman:isHuman(r,j)};});
 const mapResult=e=>e?{...e,...(e.melds?{melds:e.melds.map(m=>({...m,...(m.from==null?{}:{from:rel(m.from)})}))}:{}),delta:order.map(j=>e.delta[j]),...(e.resultPlayers?{resultPlayers:order.map(j=>e.resultPlayers[j])}:{}),...(e.tenpai?{tenpai:order.map(j=>e.tenpai[j])}:{}),...(e.from==null?{}:{from:rel(e.from)}),...(e.winner==null?{}:{winner:rel(e.winner),title:e.winner===i?'アガリ！':e.title})}:null;
 const ended=mapResult(g.ended),previousResult=mapResult(g.previousResult);
 return {...base,game:{players,timeMode:base.timeMode,clock:g.clock?{...g.clock,i:rel(g.clock.i)}:null,dealer:rel(g.dealer),round:g.round,honba:g.honba,pool:g.pool,phase,turn:rel(g.turn),event:g.event,effect:g.effect?{...g.effect,i:rel(g.effect.i),from:g.effect.from==null?null:rel(g.effect.from)}:null,indicators:g.indicators,live:Array(g.live.length).fill(null),dead:[],last:g.last?{i:rel(g.last.i),index:g.last.index}:null,pending,kanCount:g.kanCount,ended,previousResult,log:p.log,handLogStart:p.handLogStart,hands:g.hands,matchId:g.matchId??null,personalStats:M.personalMatchStats(g,i),canTsumo:phase==='human'&&p.draw!==null&&!!winScore(g,i,p.draw,true,false),canRiichi:phase==='human'&&canRiichi(g,i),finished:r.status==='finished'}};
}
