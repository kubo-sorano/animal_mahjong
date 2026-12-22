import assert from 'node:assert/strict';
import {DB,sqlite} from './local-db.mjs';
import worker from '../dist/server/index.js';
await import('../web/records.js');
const MR=globalThis.MJRecords;
let calls=0;
const req=async(path,body,token)=>{const res=await worker.fetch(new Request('https://dojotest.invalid'+path,{method:body===undefined?'GET':'POST',headers:{...(token?{'x-mahjong-session':token}:{}),...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}),{DB});calls++;return {status:res.status,data:await res.json()}};
const create=async name=>(await req('/api/rooms',{name})).data;
const join=async(code,name)=>(await req('/api/rooms/'+code+'/join',{name})).data;
const state=async s=>{let r=await req('/api/rooms/'+s.room+'/state',undefined,s.token);assert.equal(r.status,200);return Object.assign(s,r.data)};
const action=async(s,type,more={})=>{let r=await req('/api/rooms/'+s.room+'/action',{type,rev:s.rev,...more},s.token);assert.equal(r.status,200,JSON.stringify(r.data));Object.assign(s,r.data);if(['start','advance'].includes(type)&&s.game?.effect?.kind==='deal'&&s.game.phase==='effect'){fast(s.room);await state(s);}return s};
const read=code=>JSON.parse(sqlite.prepare('SELECT state FROM rooms WHERE code=?').get(code).state);
const fast=code=>{let r=read(code);if(r.game?.nextAt){r.game.nextAt=0;sqlite.prepare('UPDATE rooms SET state=? WHERE code=?').run(JSON.stringify(r),code)}};
function invariants(r){let g=r.game;if(!g)return;let a=[...g.live,...g.dead.slice(g.kanCount),...g.players.flatMap(p=>[...p.h,...(p.draw!==null?[p.draw]:[]),...p.melds.flatMap(m=>m.tiles),...p.discards.filter(d=>!d.taken).map(d=>d.t)])];assert.equal(a.length,136-g.kanCount);assert(globalThis.MJ.counts(a).every(x=>x<=4));assert([34,35,36].every(t=>a.filter(x=>x===t).length<=1));assert.equal(g.players.reduce((n,p)=>n+p.score,0)+g.pool*1000,100000);g.players.forEach((p,i)=>p.melds.forEach(m=>{if(!m.closed){assert(Number.isInteger(m.from)&&m.from!==i);assert(m.tiles.includes(m.called));}}));}
function privacy(v){if(!v.game)return;assert.equal(v.game.dead.length,0);assert(v.game.live.every(x=>x===null));assert(v.game.players[0].h.every(Number.isInteger));assert(v.game.players.slice(1).every(p=>p.h.every(x=>x===null)));assert(v.members.every(m=>!m||!('hash'in m)));assert(!('state'in v));}
const mjEarlyAuto=(p,g)=>globalThis.MJ.shouldAutoTsumogiri(p,globalThis.MJ.shanten([...p.h,p.draw],p.melds.length)===-1);
let stats={hands:0,discards:0,call:0,wins:0,draw:0,riichi:0,effects:0};
for(const n of [1,2,3,4]){
 let a=await create('ホスト'),seats=[a];assert.equal(a.status,'lobby');assert.equal(a.timeMode,'off');
 for(let i=1;i<n;i++)seats.push(await join(a.room,'友達'+i));
 // Unauthenticated, foreign tokens, unauthorized lobby starts, and active join.
 assert.equal((await req('/api/rooms/'+a.room+'/state')).status,401);
 assert.equal((await req('/api/rooms/'+a.room+'/state',undefined,'bad'.repeat(20))).status,403);
 for(let s of seats)await state(s);
 if(n>1)assert.equal((await req('/api/rooms/'+a.room+'/action',{type:'start',rev:seats[1].rev},seats[1].token)).status,409);
 await action(a,'start');
 assert.equal((await req('/api/rooms/'+a.room+'/join',{name:'遅刻'})).status,409);
 let g=read(a.room).game;
 if(n>1){
  await state(seats[1]);privacy(seats[1]);assert.equal(seats[1].game.players[0].name,'友達1');
  assert.equal((await req('/api/rooms/'+a.room+'/action',{type:'discard',index:0,rev:seats[1].rev},seats[1].token)).status,409);
 }
 for(let k=0;k<3200;k++){
  let r=read(a.room),g=r.game;invariants(r);if(r.status==='finished'){await state(a);assert.equal(a.status,'finished');break;}
  if(g.phase==='effect'){
   stats.effects++;const fx=g.effect;assert.equal(g.clock,null);assert.equal(fx.until-fx.at,globalThis.MJ.effectDurations[fx.kind]);assert.equal(g.nextAt,fx.until);
   assert(Number.isInteger(fx.i)&&fx.i>=0&&fx.i<=3);
   if(fx.kind==='ron'||fx.kind==='tsumo')assert.equal(g.ended.winner,fx.i);
   if(Date.now()<g.nextAt-150){await state(a);assert.equal(a.game.phase,'effect');assert.equal(a.game.effect.id,fx.id);assert.equal(a.game.effect.i,(fx.i-a.seat+4)%4);assert.equal(a.game.clock,null);privacy(a);}
  }
  if(g.phase==='ended'){
   stats.hands++;if(g.ended.draw)assert.equal(g.effect,null);stats[g.ended.draw?'draw':'wins']++;stats.riichi+=g.players.filter(p=>p.riichi).length;
   const e=g.ended;assert(e.resultPlayers?.length===4);
   if(!e.draw){assert(Number.isInteger(e.winTile)&&e.hand.includes(e.winTile));assert.equal(e.winnerName,g.players[e.winner].name);if(e.from!==null){assert.notEqual(e.from,e.winner);assert(e.delta[e.from]<0);assert.equal(e.fromName,g.players[e.from].name);}}
   for(const s of seats){await state(s);assert.deepEqual(s.game.ended.delta,[0,1,2,3].map(k=>e.delta[(k+s.seat)%4]));if(!e.draw){assert.equal(s.game.ended.winner,(e.winner-s.seat+4)%4);assert.equal(s.game.ended.from,e.from===null?null:(e.from-s.seat+4)%4);assert.equal(s.game.ended.winTile,e.winTile);}}
   assert.equal(g.matchStats.rounds,g.hands);const final=g.players.some(p=>p.score<0)||g.round===3&&!e.repeat;
   const initialRecords=[];
   for(const s of seats){
    const v=s.game,me=s.seat;
    assert.deepEqual(v.personalStats,{rounds:g.hands,wins:g.matchStats.wins[me],tsumos:g.matchStats.tsumos[me],dealIns:g.matchStats.dealIns[me],yaku:g.matchStats.yaku[me]});
    const id='online:'+s.room+':'+v.matchId+':'+me;
    const record=MR.makeRecord(v,{id,mode:'online',seatOffset:me});
    if(final){assert(record);assert.equal(record.rank,globalThis.MJ.finalStandings(g.players,g.pool).findIndex(x=>x.i===me)+1);initialRecords.push(record);}
    else assert.equal(record,null);
   }
   await action(a,'advance');
   if(a.status==='finished'){for(let j=0;j<seats.length;j++){const s=seats[j];await state(s);const post=MR.makeRecord(s.game,{id:initialRecords[j].id,mode:'online',seatOffset:s.seat});assert.deepEqual(post,initialRecords[j]);}}
   if(a.status!=='finished'){assert.equal(a.game.previousResult.at,e.at);assert.equal(a.game.previousResult.resultPlayers[0].name,e.resultPlayers[0].name);}
   continue;
  }
  if(g.phase==='turn'&&r.members[g.turn]){
   const before=g.players[g.turn];
   if(before.riichi&&mjEarlyAuto(before,g)){
    fast(a.room);await state(a);stats.discards++;continue;
   }
   let s=seats[g.turn];await state(s);privacy(s);let v=s.game;assert.equal(v.phase,'human');assert.equal(v.turn,0);
   if(v.canTsumo){await action(s,'tsumo');continue;}
   let p=v.players[0],h=[...p.h,...(p.draw===null?[]:[p.draw])],visible=globalThis.MJ.counts([...h,...v.indicators,...v.players.flatMap(q=>[...q.melds.flatMap(m=>m.tiles),...q.discards.filter(d=>!d.taken).map(d=>d.t)])]);
   let best=globalThis.MJ.rank(h,p.melds,visible,v.players.slice(1),v.indicators.map(globalThis.MJ.doraNext)).find(x=>!globalThis.MJ.isBanned(x.t,p.kuikae));assert(best);
   let index=p.riichi?p.h.length:h.lastIndexOf(best.t);await action(s,'discard',{index,riichi:v.canRiichi&&best.s===0});stats.discards++;continue;
  }
  if(g.phase==='decision'&&r.members[g.pending.i]){
   let s=seats[g.pending.i];await state(s);privacy(s);assert.equal(s.game.phase,'decision');
   if(s.game.pending.kind==='ron'){await action(s,'ron');continue;}
   let index=s.game.pending.opts.findIndex(x=>x.good);if(index>=0){await action(s,'call',{index});stats.call++}else await action(s,'pass');continue;
  }
  fast(a.room);await state(a);privacy(a);
  if(k===3199)throw new Error('Game stalled');
 }
}
let host=await create('退席テスト'),guest=await join(host.room,'客');await state(host);await action(host,'start');await state(guest);await action(guest,'leave');assert.equal(read(host.room).members[1],null);assert(read(host.room).game.players[1].name.includes('代打'));
// Guests can leave from an outdated revision without losing or assuming another player's identity.
let leaveHost=await create('山下'),leaveGuest=await join(leaveHost.room,'友人A');
assert.equal(leaveGuest.members[leaveGuest.seat].name,'友人A');
assert.equal(leaveGuest.status,'lobby');assert.equal(leaveGuest.game,undefined);
await state(leaveHost);await action(leaveHost,'start');
const staleLeave=await req('/api/rooms/'+leaveGuest.room+'/action',{type:'leave',rev:leaveGuest.rev},leaveGuest.token);
assert.equal(staleLeave.status,200);assert.equal(staleLeave.data.left,true);
await state(leaveHost);assert.equal(leaveHost.game.players[0].name,'山下');assert.equal(leaveHost.members[1],null);assert(leaveHost.game.players[1].name.includes('代打'));
assert.equal((await req('/api/rooms/'+leaveGuest.room+'/state',undefined,leaveGuest.token)).status,403);
let waitingHost=await create('ホストB'),waitingGuest=await join(waitingHost.room,'友人B');
await action(waitingHost,'leave',{rev:-1});await state(waitingGuest);
assert.equal(waitingGuest.host,waitingGuest.seat);assert.equal(waitingGuest.members[waitingGuest.seat].name,'友人B');assert.equal(waitingGuest.status,'lobby');assert.equal(waitingGuest.game,undefined);
await action(waitingGuest,'leave',{rev:-1});assert.equal(read(waitingGuest.room).status,'closed');
assert(stats.effects>0);console.log('Online simulation passed',stats,'HTTP requests:',calls);

// Time limits, reserve consumption, late actions, and automatic fallback.
const mj=globalThis.MJ,clockGame={};
mj.resetClock(clockGame,'bank');mj.startClock(clockGame,2,1000,'turn');
assert.equal(clockGame.clock.deadline,26000);
mj.stopClock(clockGame,9000);assert.equal(clockGame.timeBank[2],17000);assert.equal(clockGame.timeBank[0],20000);
mj.startClock(clockGame,2,10000,'decision');assert.equal(clockGame.clock.deadline,32000);
mj.stopClock(clockGame,32000);assert.equal(clockGame.timeBank[2],0);
mj.resetClock(clockGame,'bank');assert.equal(clockGame.timeBank[2],20000);
assert.equal(mj.timeoutIndex({h:[1,2,3],draw:5,kuikae:[]}),3);
assert.equal(mj.timeoutIndex({h:[1,2,3],draw:null,kuikae:[3]}),1);
const write=(code,r)=>sqlite.prepare('UPDATE rooms SET state=? WHERE code=?').run(JSON.stringify(r),code);
for(const mode of ['15','30','bank','off']){
 let s=(await req('/api/rooms',{name:'タイマー',timeMode:mode})).data;
 assert.equal(s.timeMode,mode);await action(s,'start');let r=read(s.room),g=r.game;
 if(mode==='off'){assert.equal(g.clock,null);assert.equal((await state(s)).game.clock,null);continue;}
 assert.equal(g.clock.base,mode==='bank'?5000:Number(mode)*1000);
 assert.equal(g.clock.deadline-g.clock.start,g.clock.base+(mode==='bank'?20000:0));
 let t=g.players[0].draw;
 g.clock.start=Date.now()-30000;g.clock.deadline=Date.now()-1;write(s.room,r);
 // Posting after the deadline cannot override the automatic discard.
 const late=await req('/api/rooms/'+s.room+'/action',{type:'discard',index:0,rev:s.rev},s.token);
 assert.equal(late.status,409);assert.match(late.data.error,/制限時間/);
 r=read(s.room);g=r.game;assert.equal(g.players[0].discards.at(-1).t,t);assert.equal(g.clock,null);assert.equal(g.phase,'reaction');invariants(r);
 // A different player's timeout is handled and visible when anyone polls.
 let g2=(await req('/api/rooms',{name:'ホスト',timeMode:mode})).data,guest2=await join(g2.room,'ゲスト');
 await state(g2);await action(g2,'start');await state(guest2);assert.equal(guest2.game.clock.i,3);
 let r2=read(g2.room);r2.game.clock.deadline=Date.now()-1;write(g2.room,r2);
 await state(guest2);assert.equal(guest2.game.clock,null);assert.match(guest2.game.event,/時間切れ/);
 // Expired reaction is a pass, not a call or ron.
 r2=read(g2.room);r2.game.phase='decision';r2.game.pending={i:1,from:0,t:r2.game.last.t,kind:'ron'};
 mj.startClock(r2.game,1,Date.now()-30000,'decision');write(g2.room,r2);
 await state(guest2);r2=read(g2.room);assert.equal(r2.game.pending,null);assert(r2.game.skipsRon.includes(1));assert(r2.game.players[1].furiten);
}
// Local record storage and deterministic final ranking, even with equal scores.
const fakeStore={map:new Map(),getItem(k){return this.map.has(k)?this.map.get(k):null;},setItem(k,v){this.map.set(k,v);}};
const match={players:[{name:'やまぴ',character:'ren',score:30000},{name:'CPU 1',score:30000},{name:'CPU 2',score:20000},{name:'CPU 3',score:19000}],pool:1,phase:'ended',round:3,hands:2,matchStats:mj.newMatchStats(),ended:{at:Date.now(),repeat:false,draw:false,winner:0,from:1,score:{yaku:[['リーチ',1],['自風 東',1],['ドラ',2]]}}};
match.hands=1;mj.trackMatchRound(match);mj.trackMatchRound(match);assert.equal(match.matchStats.rounds,1);
match.hands=2;match.ended={...match.ended,winner:2,from:0};mj.trackMatchRound(match);
assert.deepEqual(mj.finalStandings(match.players,1).map(v=>[v.i,v.score]),[[0,31000],[1,30000],[2,20000],[3,19000]]);
const rotated=[...match.players.slice(1),match.players[0]];
assert.equal(mj.finalStandings(rotated,1,1)[0].i,3);
const rec=MR.makeRecord(match,{id:'test-cpu',mode:'cpu'});
assert.equal(rec.rank,1);assert.equal(rec.score,31000);assert.deepEqual(rec.roundStats,{wins:1,tsumos:0,dealIns:1,yaku:['リーチ','役牌']});
assert.deepEqual(MR.add(fakeStore,rec),{ok:true,added:true});assert.deepEqual(MR.add(fakeStore,rec),{ok:true,added:false});
const rec2={...rec,id:'test-online',mode:'online',rank:3,score:20000,roundStats:null};
assert(MR.add(fakeStore,rec2).ok);const totals=MR.summarize(MR.read(fakeStore).records);
assert.equal(MR.badges([rec]).find(b=>b.id==='first').unlocked,true);assert.equal(MR.badges([rec]).find(b=>b.id==='win50').unlocked,false);assert.equal(MR.badges([rec]).find(b=>b.name==='リーチ').unlocked,true);assert.equal(MR.badges([rec]).find(b=>b.name==='役牌').unlocked,true);assert.equal(MR.badges([rec]).find(b=>b.name==='七対子').unlocked,false);assert.equal(MR.badges(Array(50).fill(rec)).find(b=>b.id==='win50').unlocked,true);assert.equal(totals.count,2);assert.equal(totals.firstRate,.5);assert.equal(totals.averageRank,2);assert.equal(totals.bestScore,31000);assert.deepEqual(totals.ranks,[1,0,1,0]);
assert.deepEqual(totals.rounds,{count:2,wins:1,tsumos:0,dealIns:1});
assert(!MR.add({getItem:()=>null,setItem:()=>{throw Error('quota');}},rec).ok);
assert(!MR.read({getItem:()=>'{broken'}).ok);
assert.equal(MR.makeRecord({...match,round:1},{id:'incomplete',mode:'cpu'}),null);
const recordsAsset=await worker.fetch(new Request('https://dojotest.invalid/records.js'),{DB});
assert.equal(recordsAsset.status,200);assert.match(recordsAsset.headers.get('content-type'),/javascript/);
console.log('Completed-match records, rank ties, deduplication, persistence and personal statistics tests passed');
console.log('Clock tests passed');

let clockHost=(await req('/api/rooms',{name:'設定変更',timeMode:'15'})).data,clockGuest=await join(clockHost.room,'参加者');
await state(clockHost);await state(clockGuest);
assert.equal((await req('/api/rooms/'+clockHost.room+'/action',{type:'timeMode',timeMode:'off',rev:clockGuest.rev},clockGuest.token)).status,409);
await action(clockHost,'timeMode',{timeMode:'30'});assert.equal(clockHost.timeMode,'30');
await state(clockGuest);assert.equal(clockGuest.timeMode,'30');await action(clockHost,'start');assert.equal(clockHost.game.clock.base,30000);
assert.equal((await req('/api/rooms/'+clockHost.room+'/action',{type:'timeMode',timeMode:'off',rev:clockHost.rev},clockHost.token)).status,409);
console.log('Lobby clock change tests passed');

// Fixed voice clips are served locally with the correct binary MIME type.
for(const name of ['ron','chance','tsumo','riichi','pon','chi','kan']){
 const res=await worker.fetch(new Request('https://dojotest.invalid/audio/'+name+'.mp3'),{DB});
 assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'audio/mpeg');
 const bytes=new Uint8Array(await res.arrayBuffer());assert(bytes.length>1000);assert.equal(bytes.length,Number(res.headers.get('content-length')));
 assert(bytes[0]===0xff||String.fromCharCode(...bytes.subarray(0,3))==='ID3');
}
assert.equal((await worker.fetch(new Request('https://dojotest.invalid/audio/unknown.mp3'),{DB})).status,404);
console.log('Voice asset tests passed');

// Profile preferences are validated and shared in seat-relative views.
let profileHost=(await req('/api/rooms',{name:'いぬ',avatar:'dog',timeMode:'off',lastCharacter:'ren'})).data;
let profileGuest=(await req('/api/rooms/'+profileHost.room+'/join',{name:'ねこ',avatar:'cat'})).data;
await state(profileHost);assert.equal(profileHost.members[0].avatar,'jack');assert.equal(profileHost.members[1].avatar,'priya');
assert(profileHost.members.every(m=>!m||!('hash' in m)));
let invalid=await req('/api/rooms/'+profileHost.room+'/action',{type:'avatar',avatar:'<script>',seat:1},profileHost.token);assert.equal(invalid.status,400);
let changed=await req('/api/rooms/'+profileHost.room+'/action',{type:'avatar',avatar:'fox',seat:0},profileGuest.token);
assert.equal(changed.status,200);assert.equal(changed.data.members[0].avatar,'jack');assert.equal(changed.data.members[1].avatar,'lukas');
await state(profileHost);await action(profileHost,'start');assert.equal(profileHost.game.players[0].avatar,'jack');assert.equal(profileHost.game.players[1].avatar,'lukas');
await state(profileGuest);assert.equal(profileGuest.game.players[0].avatar,'lukas');assert.equal(profileGuest.game.players[3].avatar,'jack');
changed=await req('/api/rooms/'+profileHost.room+'/action',{type:'avatar',avatar:'panda'},profileGuest.token);
assert.equal(changed.status,200);assert.equal(changed.data.game.players[0].avatar,'meilin');
await state(profileHost);assert.equal(profileHost.game.players[1].avatar,'meilin');
assert.equal(mj.avatarId('__proto__'),'ren');assert.equal(Object.keys(mj.avatars).length,8);
console.log('Profile avatar tests passed');
// Licensed BGM packages: previous tracks removed, encrypted assets decode to MP3.
await import('../web/music.js');
const bgm=globalThis.MJBGM;
for(const name of ['japan','jazz','lofi','tension','chill','rain']){
 const res=await worker.fetch(new Request('https://dojotest.invalid/audio/bgm-'+name+'.mp3'),{DB});
 assert.equal(res.status,404);
}
for(const name of ['lobby','riichi']){
 const res=await worker.fetch(new Request('https://dojotest.invalid/music/'+name+'.bgm'),{DB});
 assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'application/octet-stream');
 const packed=await res.arrayBuffer();assert.equal(packed.byteLength,Number(res.headers.get('content-length')));
 assert(packed.byteLength>1000000&&packed.byteLength<4000000);
 const bytes=new Uint8Array(await bgm.unpack(packed));
 assert(bytes.length===packed.byteLength-28);
 assert(bytes[0]===0xff||String.fromCharCode(...bytes.subarray(0,3))==='ID3');
}
const noReach={phase:'human',players:Array.from({length:4},()=>({riichi:false}))};
assert.equal(bgm.scene(null),'lobby');assert.equal(bgm.scene(noReach,'lobby'),'lobby');
assert.equal(bgm.scene(noReach),'normal');
for(let i=0;i<4;i++){
 const g=structuredClone(noReach);g.players[i].riichi=true;g.phase='effect';g.effect={kind:'riichi',resume:'reaction'};
 assert.equal(bgm.scene(g),'riichi');g.phase='cpu';g.effect=null;assert.equal(bgm.scene(g,'game'),'riichi');
 g.phase='effect';g.effect={kind:'ron',resume:'ended'};assert.equal(bgm.scene(g),'off');
 g.phase='ended';assert.equal(bgm.scene(g),'off');assert.equal(bgm.scene(g,'finished'),'off');
}
assert.equal(bgm.scene(noReach,'game'),'normal');
assert.equal(bgm.scene(null,'lobby'),'lobby');
console.log('BGM package and scene transition tests passed');

// Native device voice adapter: voice selection, pronunciation, volume, cancellation, fallback.
await import('../web/voice.js');
class SampleUtterance{constructor(text){this.text=text;}}
const spoken=[];
let inventory=[
 {name:'Basic English',lang:'en-US',voiceURI:'basic',localService:true},
 {name:'Enhanced Natural English',lang:'en-US',voiceURI:'enhanced',localService:true},
 {name:'Japanese',lang:'ja-JP',voiceURI:'ja',localService:true}
];
let behavior='start',cancelCount=0;
const fakeSpeech={
 getVoices:()=>inventory,
 speak(u){spoken.push(u);if(behavior==='start')queueMicrotask(()=>u.onstart());if(behavior==='error')queueMicrotask(()=>u.onerror());},
 cancel(){cancelCount++;}
};
const device=globalThis.MJVoice.create(fakeSpeech,SampleUtterance);
assert.equal(device.voices('on')[0].voiceURI,'enhanced');
assert.equal(await device.play('riichi','on',65),true);
assert.equal(spoken.at(-1).text,'Ree chee!');assert.equal(spoken.at(-1).voice.voiceURI,'enhanced');assert.equal(spoken.at(-1).volume,.65);
assert.equal(await device.play('pon','on',70,'basic'),true);assert.equal(spoken.at(-1).voice.voiceURI,'basic');
assert.equal(await device.play('ron','jp',80),true);assert.equal(spoken.at(-1).text,'ロン！');assert.equal(spoken.at(-1).lang,'ja-JP');
device.cancel();assert(cancelCount>=3);
behavior='error';assert.equal(await device.play('tsumo','on',70),false);
behavior='silent';assert.equal(await device.play('kan','jp',70,'',15),false);
const pending=device.play('chi','on',70,'',300);device.cancel();assert.equal(await pending,false);
inventory=[{name:'Japanese',lang:'ja-JP',voiceURI:'ja'}];const before=spoken.length;
assert.equal(await device.play('ron','on',70),false);assert.equal(spoken.length,before);
assert.equal(await globalThis.MJVoice.create(null,null).play('ron','on',70),false);
assert.equal(await device.play('ron','off',70),false);
// Generic and localized device voices should not unnecessarily trigger the synthetic fallback.
inventory=[
 {name:'Google 日本語',voiceURI:'jaGoogle',lang:'ja-JP'},
 {name:'Microsoft おとや Enhanced',voiceURI:'otoya',lang:'ja-JP'},
 {name:'Microsoft はるか',voiceURI:'haruka',lang:'ja-JP'}
];
behavior='start';
assert.deepEqual(device.voices('ren').map(v=>v.voiceURI),['otoya','jaGoogle']);
let completed=0;
assert.equal(await device.play('ron','ren',70,'',900,()=>completed++),true);
const winSpeech=spoken.at(-1);assert.equal(winSpeech.voice.voiceURI,'otoya');
winSpeech.onend();assert.equal(completed,1);
assert.equal(await device.play('chi','ren',70,'jaGoogle'),true);
assert.equal(spoken.at(-1).voice.voiceURI,'jaGoogle');assert(winSpeech.pitch>spoken.at(-1).pitch);assert(winSpeech.rate<spoken.at(-1).rate);
device.cancel();
inventory=[{name:'Google 日本語',voiceURI:'jaGoogle',lang:'ja-JP'}];
assert.equal(await device.play('pon','ren',70),true);device.cancel();
// A temporarily empty speech inventory can become available after the first voiceschanged event.
const lateSpeech=new EventTarget();let lateInventory=[];
lateSpeech.getVoices=()=>lateInventory;lateSpeech.speak=u=>queueMicrotask(()=>u.onstart());lateSpeech.cancel=()=>{};
const lateDevice=globalThis.MJVoice.create(lateSpeech,SampleUtterance);
const waiting=lateDevice.play('ron','ren',70);
lateInventory=[{name:'Keita Natural',lang:'ja-JP',voiceURI:'newKeita'}];lateSpeech.dispatchEvent(new Event('voiceschanged'));
assert.equal(await waiting,true);lateDevice.cancel();
console.log('Native voice adapter tests passed');
const js=await worker.fetch(new Request('https://dojotest.invalid/voice.js'),{DB});
assert.equal(js.status,200);assert.match(js.headers.get('content-type'),/javascript/);assert.match(await js.text(),/MJVoice/);

// Kansai variant always has its own male fallback assets and fixed callouts.
inventory=[
 {name:'Google UK English Female',lang:'en-GB',voiceURI:'female'},
 {name:'Enhanced Natural Daniel',lang:'en-GB',voiceURI:'daniel',localService:true},
 {name:'Microsoft David',lang:'en-US',voiceURI:'david',localService:true},
 {name:'Japanese Male',lang:'ja-JP',voiceURI:'jaMale'}
];
behavior='start';
assert.deepEqual(device.voices('kansai').map(v=>v.voiceURI),['daniel','david']);
for(const [kind,phrase] of Object.entries({ron:'Ron ya deh!',chance:'Ron deh kee roo deh!',tsumo:'Tsoo motta deh!',riichi:'Ree chee ya deh!',pon:'Pohn soo roo deh!',chi:'Chee soo roo deh!',kan:'Kahn ya deh!'})){
 assert.equal(await device.play(kind,'kansai',70),true);assert.equal(spoken.at(-1).text,phrase);
 assert.equal(spoken.at(-1).voice.voiceURI,'daniel');assert(spoken.at(-1).pitch<1);
 const clip=await worker.fetch(new Request('https://dojotest.invalid/audio/kansai-'+kind+'.mp3'),{DB});
 assert.equal(clip.status,200);assert.equal(clip.headers.get('content-type'),'audio/mpeg');
 const bytes=new Uint8Array(await clip.arrayBuffer());assert(bytes.length>1000);assert.equal(bytes.length,Number(clip.headers.get('content-length')));
 assert(bytes[0]===0xff||String.fromCharCode(...bytes.subarray(0,3))==='ID3');
}
assert.equal(await device.play('ron','kansai',65,'david'),true);assert.equal(spoken.at(-1).voice.voiceURI,'david');
device.cancel();inventory=[{name:'Google US English Female',lang:'en-US',voiceURI:'female'}];
const kansaiBefore=spoken.length;assert.equal(await device.play('ron','kansai',70),false);assert.equal(spoken.length,kansaiBefore);
inventory=[];assert.equal(await device.play('ron','kansai',70),false);
console.log('Kansai male voice and fallback asset tests passed');

// Every match has a complete, unique random cast. Online views agree on absolute seats.
const ids=[...mj.characterIds].sort();assert.equal(ids.length,8);
assert.equal(mj.characters.ren.name,'きじまる');assert.equal(mj.characters.ren.voice,'ren');
const draws=new Set(),seen=new Set();
for(let k=0;k<80;k++){const cast=mj.assignCharacters();assert.equal(cast.length,4);assert.equal(new Set(cast).size,4);assert(cast.every(id=>ids.includes(id)));cast.forEach(id=>seen.add(id));draws.add(cast.join(','));const next=mj.assignCharacters(cast);assert.equal(new Set(next).size,4);assert(next.every((id,i)=>id!==cast[i]));}
assert(draws.size>8);assert.equal(seen.size,8);
const castHost=(await req('/api/rooms',{name:'キャラホスト',avatar:'dog',timeMode:'off',lastCharacter:'ren'})).data;
const castGuest=(await req('/api/rooms/'+castHost.room+'/join',{name:'キャラゲスト',avatar:'cat',lastCharacter:'jack'})).data;
await state(castHost);await action(castHost,'start');
const castOrder=castHost.game.players.map(p=>p.character);
assert.equal(new Set(castOrder).size,4);assert(castOrder.every(id=>ids.includes(id)));assert.notEqual(castOrder[0],'ren');assert.notEqual(castOrder[1],'jack');
assert.equal(castHost.game.players[0].avatar,'jack');assert.equal(castHost.game.players[1].avatar,'priya');
await state(castGuest);
assert.deepEqual(castGuest.game.players.map(p=>p.character),[...castOrder.slice(1),castOrder[0]]);
assert.equal(castGuest.game.players[0].avatar,'priya');
await state(castHost);assert.deepEqual(castHost.game.players.map(p=>p.character),castOrder);
// Explicit character choices persist through lobby changes and the deal.
for(const id of ids){
 const c=mj.assignCharacters([], [id]);assert.equal(c[0],id);assert.equal(new Set(c).size,4);
 const same=mj.assignCharacters([], [id,id]);assert.deepEqual(same.slice(0,2),[id,id]);assert.equal(new Set(same).size,3);
}
const selHost=(await req('/api/rooms',{name:'選択ホスト',character:'lukas',timeMode:'15'})).data;
const selGuest=(await req('/api/rooms/'+selHost.room+'/join',{name:'選択ゲスト',character:'priya'})).data;
assert.equal(selGuest.members[0].character,'lukas');assert.equal(selGuest.members[1].character,'priya');
let badChar=await req('/api/rooms/'+selHost.room+'/action',{type:'character',character:'__proto__'},selGuest.token);assert.equal(badChar.status,400);
let pickedChar=await req('/api/rooms/'+selHost.room+'/action',{type:'character',character:'lukas',seat:0},selGuest.token);
assert.equal(pickedChar.status,200);assert.equal(pickedChar.data.members[1].character,'lukas');assert.equal(read(selHost.room).members[0].character,'lukas');
await state(selHost);
const dealStart=await req('/api/rooms/'+selHost.room+'/action',{type:'start',rev:selHost.rev},selHost.token);
assert.equal(dealStart.status,200);Object.assign(selHost,dealStart.data);
assert.equal(selHost.game.phase,'effect');assert.equal(selHost.game.effect.kind,'deal');assert.equal(selHost.game.effect.resume,'deal');assert.equal(selHost.game.clock,null);
assert.equal(selHost.game.players[0].character,'lukas');assert.equal(selHost.game.players[1].character,'lukas');assert.equal(new Set(selHost.game.players.map(p=>p.character)).size,3);assert(read(selHost.room).game.players.every(p=>p.h.length===13&&p.draw===null));
await state(selGuest);privacy(selGuest);assert.equal(selGuest.game.effect.kind,'deal');assert.equal(selGuest.game.players[0].character,'lukas');assert.equal(selGuest.game.clock,null);
assert.equal((await req('/api/rooms/'+selHost.room+'/action',{type:'discard',index:0,rev:selHost.rev},selHost.token)).status,409);
assert.equal((await req('/api/rooms/'+selHost.room+'/action',{type:'character',character:'ren'},selHost.token)).status,409);
fast(selHost.room);await state(selHost);assert.equal(selHost.game.phase,'human');assert.equal(selHost.game.effect,null);assert.equal(selHost.game.clock.base,15000);assert(selHost.game.players[0].draw!==null);invariants(read(selHost.room));
console.log('Selected characters, duplicate human choices, CPU uniqueness and clock-free dealing passed');
// Old matches lacking characters have stable unique seat-index fallbacks.
let legacy=read(castHost.room);for(const p of legacy.game.players)delete p.character;write(castHost.room,legacy);
await state(castHost);assert.deepEqual(castHost.game.players.map(p=>p.character),mj.characterIds.slice(0,4));
await state(castGuest);assert.deepEqual(castGuest.game.players.map(p=>p.character),[...mj.characterIds.slice(1,4),mj.characterIds[0]]);
for(const filename of mj.characterIds.map(id=>'animal-'+id+'.webp')){
const portrait=await worker.fetch(new Request('https://dojotest.invalid/characters/'+filename),{DB});
assert.equal(portrait.status,200);assert.equal(portrait.headers.get('content-type'),'image/webp');
const portraitBytes=new Uint8Array(await portrait.arrayBuffer());
assert.equal(String.fromCharCode(...portraitBytes.slice(8,12)),'WEBP');}
inventory=[
 {name:'Keita',voiceURI:'ren',lang:'ja-JP'},
 {name:'Google UK English Male',voiceURI:'jack',lang:'en-GB'},
 {name:'Aria Natural',voiceURI:'amara',lang:'en-US'},
 {name:'Xiaoxiao Natural',voiceURI:'meilin',lang:'zh-CN'},
 {name:'Aditi Natural',voiceURI:'priya',lang:'hi-IN'},
 {name:'Fiona Natural Scottish',voiceURI:'lukas',lang:'en-GB'},
 {name:'Daniel Natural',voiceURI:'mateo',lang:'en-GB'},
 {name:'Maria Natural',voiceURI:'isla',lang:'en-NZ'}
];
behavior='start';
for(const id of mj.characterIds){
 const mode=mj.characters[id].voice;
 assert.equal(await device.play('ron',mode,70,id),true);assert.equal(spoken.at(-1).voice.voiceURI,id);device.cancel();
 for(const kind of ['ron','chance','tsumo','riichi','pon','chi','kan']){
  const res=await worker.fetch(new Request('https://dojotest.invalid/audio/'+(mj.characters[id].fallbackVoice||mode)+'-'+kind+'.mp3'),{DB});
  assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'audio/mpeg');assert((await res.arrayBuffer()).byteLength>1000);
 }
}
console.log('Character cast, seat synchronization, portraits and individual voice tests passed');

// Red fives are physical tiles (one of each), but share their normal five's type.
for(let i=0;i<20;i++){const w=mj.shuffle();assert.equal(w.length,136);assert(mj.counts(w).every(x=>x===4));for(const [red,normal] of [[34,4],[35,13],[36,22]]){assert.equal(w.filter(t=>t===red).length,1);assert.equal(w.filter(t=>t===normal).length,3);assert.equal(mj.baseTile(red),normal);assert.equal(mj.doraNext(red),normal+1);assert(!mj.terminal(red));}}
assert.deepEqual(mj.sort([36,5,34,4,35,13,22]),[4,34,5,13,35,22,36]);
assert.equal(mj.counts([4,4,34])[4],3);
assert.equal(mj.shanten([1,2,3,34,3,5,10,11,12,23,24,25,13,13]),-1);
const akaTanyao=[1,2,3,3,34,5,10,11,12,23,24,25,13,13];
const redScore=mj.score(akaTanyao,[],13,{seat:28,roundWind:27,tsumo:true,doras:[4]});
assert(redScore);assert(redScore.yaku.some(a=>a[0]==='赤ドラ'&&a[1]===1));assert(redScore.yaku.some(a=>a[0]==='ドラ'&&a[1]===1));
const baseScore=mj.score(akaTanyao.map(mj.baseTile),[],13,{seat:28,roundWind:27,tsumo:true,doras:[4]});
assert.equal(redScore.han,baseScore.han+1);
const opened=[{type:'chi',tiles:[0,1,2],closed:false,called:1,from:3}];
const noYaku=[3,34,5,15,16,17,19,20,21,28];
assert.deepEqual(mj.waitTiles(noYaku,1,opened),[28]);
assert.equal(mj.score([...noYaku,28],opened,28,{seat:29,roundWind:27,doras:[4],tsumo:false}),null);
assert.equal(mj.score([...noYaku,28],opened,28,{seat:29,roundWind:27,doras:[4],tsumo:true}),null);
let quality=mj.waitQuality(noYaku,opened,mj.counts([...noYaku,...opened[0].tiles]),{seat:29,roundWind:27,doras:[4]});
assert.equal(quality.total,0);assert.equal(quality.shapeTotal,3);
const yakMelds=[{type:'pon',tiles:[31,31,31],closed:false,called:31,from:1}];
const ready=[1,2,3,15,16,17,23,24,25,13];
assert.deepEqual(mj.waitTiles(ready,1,yakMelds),[13]);
assert(mj.score([...ready,35],yakMelds,35,{seat:28,roundWind:27,doras:[13]}).yaku.some(y=>y[0]==='赤ドラ'));
quality=mj.waitQuality(ready,yakMelds,mj.counts([...ready,31,31,31,35]),{seat:28,roundWind:27,ownDiscards:[{t:35}]});
assert(quality.furiten);assert.equal(quality.ronTotal,0);assert.equal(quality.tsumoTotal,2);
quality=mj.waitQuality(ready,yakMelds,mj.counts([...ready,31,31,31,35,13,13]),{seat:28,roundWind:27});
assert.equal(quality.total,0);
const choiceHand=[3,34,4,4,5,8];
const callsRed=mj.callChoices(choiceHand,4,true,true);
assert(callsRed.some(o=>o.type==='pon'&&o.tiles.includes(34)));
assert(callsRed.some(o=>o.type==='pon'&&!o.tiles.includes(34)));
assert(callsRed.some(o=>o.type==='chi'&&o.tiles.join(',')==='3,5'));
assert(mj.callChoices([3,4,5,7,8],34,true,false).some(o=>o.type==='chi'));
assert.deepEqual(mj.tileChoices([4,4,4,34],[4,4,4,4]),[[4,4,4,34]]);
assert(mj.isBanned(34,mj.callBans(4,{type:'pon',tiles:[4,4]})));
assert.equal(mj.danger(34,[{riichi:true,discards:[{t:4}],melds:[]}]),0);
const rankHand=[1,2,3,4,34,5,10,11,12,19,20,21,27,27];
const rr=mj.rank(rankHand,[],mj.counts(rankHand),[],[],true,{seat:28,roundWind:27,canRiichi:true});
assert(rr.find(x=>x.t===4).priority>rr.find(x=>x.t===34).priority);
assert.deepEqual(rr.find(x=>x.t===4).tiles,rr.find(x=>x.t===34).tiles);
assert.equal(mj.timeoutIndex({h:[1,34],draw:null,kuikae:[4]}),0);
console.log('Red-five wall, scoring, calls, actual waits, furiten and discard ranking tests passed');

// Effects stop the clock immediately and the shared state rejects actions until the animation finishes.
for(const kind of ['chi','pon','kan','riichi','ron','tsumo']){
 const fixture={};mj.resetClock(fixture,'15');mj.startClock(fixture,2,1000,'decision');
 const fx=mj.beginEffect(fixture,kind,2,{from:1,tile:34,tiles:[4,4,34]},1234,kind==='ron'||kind==='tsumo'?'ended':'turn');
 assert.equal(fixture.phase,'effect');assert.equal(fixture.clock,null);assert.equal(fixture.nextAt,1234+mj.effectDurations[kind]);assert.equal(fx.id,1);
}
let fxHost=(await req('/api/rooms',{name:'演出ホスト',timeMode:'15'})).data,fxGuest=await join(fxHost.room,'演出ゲスト');
await state(fxHost);await action(fxHost,'start');await state(fxGuest);
let fr=read(fxHost.room),fg=fr.game;
fg.players[1].h=[4,4,0,1,2,7,8,9,10,11,18,19,20];fg.players[1].draw=null;
fg.players[0].discards=[{t:34,riichi:false,taken:false}];fg.players[0].draw=null;
fg.last={i:0,index:0,t:34};fg.pending={i:1,from:0,t:34,kind:'call',opts:[{type:'pon',label:'ポン',tiles:[4,4]}]};
fg.phase='decision';fg.turn=0;fg.nextAt=0;fg.live=Array(60).fill(3);mj.startClock(fg,1,Date.now(),'decision');write(fxHost.room,fr);
await state(fxGuest);assert.equal(fxGuest.game.phase,'decision');
await action(fxGuest,'call',{index:0});assert.equal(fxGuest.game.phase,'effect');assert.equal(fxGuest.game.effect.kind,'pon');assert.equal(fxGuest.game.effect.i,0);assert.equal(fxGuest.game.effect.from,3);assert.deepEqual(fxGuest.game.effect.tiles,[4,4,34]);assert.equal(fxGuest.game.clock,null);
await state(fxHost);assert.equal(fxHost.game.effect.i,1);assert.equal(fxHost.game.effect.from,0);
const early=await req('/api/rooms/'+fxHost.room+'/action',{type:'discard',index:0,rev:fxGuest.rev},fxGuest.token);assert.equal(early.status,409);
assert.equal(read(fxHost.room).game.phase,'effect');
fast(fxHost.room);await state(fxGuest);assert.equal(fxGuest.game.phase,'human');assert.equal(fxGuest.game.clock.i,0);assert.equal(fxGuest.game.clock.deadline-fxGuest.game.clock.start,15000);
assert.equal(fxGuest.game.players[0].melds[0].tiles.at(-1),34);
assert(fxGuest.game.players[3].discards[0].taken);
assert.equal(fxGuest.game.effect.kind,'pon'); // retained as the last public call

// Valid tsumo: delay result navigation until the winner's cut-in finishes.
fr=read(fxHost.room);fg=fr.game;fg.turn=1;fg.phase='turn';fg.players[1].melds=[];fg.players[1].kuikae=[];fg.players[1].h=[1,2,3,3,34,5,10,11,12,23,24,25,13];fg.players[1].draw=13;fg.players[1].riichi=false;mj.startClock(fg,1,Date.now(),'turn');write(fxHost.room,fr);
await state(fxGuest);await action(fxGuest,'tsumo');assert.equal(fxGuest.game.phase,'effect');assert.equal(fxGuest.game.effect.kind,'tsumo');assert.equal(fxGuest.game.effect.i,0);assert.equal(fxGuest.game.effect.tile,13);
await state(fxHost);assert.equal(fxHost.game.effect.i,1);assert.equal(fxHost.game.effect.from,null);
assert.equal((await req('/api/rooms/'+fxHost.room+'/action',{type:'advance',rev:fxHost.rev},fxHost.token)).status,409);
fast(fxHost.room);await state(fxHost);assert.equal(fxHost.game.phase,'ended');assert.equal(fxHost.game.ended.winner,1);
console.log('Shared call and win animation, seat mapping, action lock, and restarted clock tests passed');

// Social profiles: mutual consent is required; only aggregate stats are exposed.
const blankStats=MR.summarize([]),socialStats={cpu:MR.summarize([{rank:1,score:38600,hands:4,roundStats:{wins:2,tsumos:1,dealIns:0}}]),online:blankStats};
const profileReq=async(path,body,token,roomToken)=>{const res=await worker.fetch(new Request('https://dojotest.invalid/api/profile'+path,{method:body===undefined?'GET':'POST',headers:{...(token?{'x-dojo-profile':token}:{}),...(roomToken?{'x-mahjong-session':roomToken}:{}),...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}),{DB});return {status:res.status,data:await res.json()}};
const socialA=(await profileReq('',{name:'友達A',avatar:'panda',stats:socialStats})).data,socialB=(await profileReq('',{name:'友達B',avatar:'cat',stats:{cpu:blankStats,online:blankStats}})).data;
assert.equal(socialA.profile.code.length,12);assert.notEqual(socialA.profile.code,socialB.profile.code);assert(socialA.token);
assert.equal((await profileReq('')).status,401);
assert.equal((await profileReq('',undefined,socialB.profile.code)).status,401);
let socialView=(await profileReq('/friends',{type:'request',code:socialB.profile.code},socialA.token)).data;
assert.equal(socialView.friends[0].status,'sent');assert.equal(socialView.friends[0].stats,undefined);
assert.equal((await profileReq('/friends',{type:'accept',code:socialB.profile.code},socialA.token)).status,409);
socialView=(await profileReq('',undefined,socialB.token)).data;assert.equal(socialView.friends[0].status,'received');assert.equal(socialView.friends[0].stats,undefined);
socialView=(await profileReq('/friends',{type:'accept',code:socialA.profile.code},socialB.token)).data;
assert.equal(socialView.friends[0].stats.cpu.count,1);assert.equal(socialView.friends[0].stats.cpu.bestScore,38600);assert.equal(socialView.friends[0].token,undefined);
assert.equal((await profileReq('/sync',{name:'友達A',avatar:'name',stats:{cpu:blankStats,online:socialStats.cpu}},socialA.token)).status,200);
socialView=(await profileReq('',undefined,socialB.token)).data;assert.equal(socialView.friends[0].stats.online.count,1);
assert.equal((await profileReq('/friends',{type:'remove',code:socialA.profile.code},socialB.token)).status,200);
assert.equal((await profileReq('',undefined,socialA.token)).data.friends.length,0);
// Private direct invites: consent, membership, recipient-scoped inbox, join/decline/expiry.
const ih=await create('招待ホスト'),iv={type:'send',code:socialB.profile.code,room:ih.room};
assert.equal((await profileReq('/invites',iv,socialA.token,ih.token)).status,403);
await profileReq('/friends',{type:'request',code:socialB.profile.code},socialA.token);
await profileReq('/friends',{type:'accept',code:socialA.profile.code},socialB.token);
assert.equal((await profileReq('/invites',iv,socialA.token)).status,401);
assert.equal((await profileReq('/invites',iv,socialA.token,'x'.repeat(72))).status,403);
assert.equal((await profileReq('/invites',iv,socialA.token,ih.token)).status,200);
assert.equal((await profileReq('/invites',iv,socialA.token,ih.token)).data.already,true);
assert.equal((await profileReq('/invites',undefined,socialA.token)).data.invites.length,0);
let inbox=(await profileReq('/invites',undefined,socialB.token)).data.invites;
assert.equal(inbox.length,1);assert.equal(inbox[0].name,'友達A');assert.equal(inbox[0].humans,1);assert.equal(inbox[0].room,undefined);assert.equal(inbox[0].sender_hash,undefined);
assert.equal((await profileReq('/invites',{type:'accept',id:inbox[0].id},socialA.token)).status,404);
let guestInvite=await profileReq('/invites',{type:'accept',id:inbox[0].id,name:'招待ゲスト',character:'isla'},socialB.token);
assert.equal(guestInvite.status,200);assert.equal(guestInvite.data.room,ih.room);assert.equal(guestInvite.data.members[1].name,'招待ゲスト');assert.equal(guestInvite.data.members[1].character,'isla');
assert.equal(guestInvite.data.members[1].profileCode,undefined);assert.equal(guestInvite.data.members[1].hash,undefined);
await state(ih);assert.equal(ih.status,'lobby');assert.equal(ih.members[1].name,'招待ゲスト');
assert.equal((await profileReq('/invites',{type:'accept',id:inbox[0].id},socialB.token)).status,404);
assert.equal((await profileReq('/invites',iv,socialA.token,ih.token)).status,409);
const ih2=await create('別の招待');
const send2=()=>profileReq('/invites',{...iv,room:ih2.room},socialA.token,ih2.token);
assert.equal((await send2()).status,200);
inbox=(await profileReq('/invites',undefined,socialB.token)).data.invites;
assert.equal((await profileReq('/invites',{type:'decline',id:inbox[0].id},socialB.token)).status,200);
assert.equal((await profileReq('/invites',undefined,socialB.token)).data.invites.length,0);
assert.equal((await send2()).status,200);
inbox=(await profileReq('/invites',undefined,socialB.token)).data.invites;
sqlite.prepare('UPDATE dojo_invites SET expires=? WHERE id=?').run(Date.now()-1,inbox[0].id);
assert.equal((await profileReq('/invites',{type:'accept',id:inbox[0].id},socialB.token)).status,409);
assert.equal((await profileReq('/invites',undefined,socialB.token)).data.invites.length,0);
assert.equal((await send2()).status,200);
inbox=(await profileReq('/invites',undefined,socialB.token)).data.invites;
await state(ih2);await action(ih2,'start');
assert.equal((await profileReq('/invites',{type:'accept',id:inbox[0].id},socialB.token)).status,409);
assert.equal((await send2()).status,409);
assert.equal((await profileReq('/invites',undefined,socialB.token)).data.invites.length,0);
console.log('Private friend invitation, authorization, lobby join, decline, expiration and started-game tests passed');
// Stamps reach other players but never alter turn revisions, and are authenticated/rate limited.
let emHost=await create('スタンプA'),emGuest=await join(emHost.room,'スタンプB');
assert.equal((await req('/api/rooms/'+emHost.room+'/emote',{kind:'nice'},emGuest.token)).status,400);
await state(emHost);await action(emHost,'start');await state(emGuest);
let stampRev=emGuest.rev;
let stampResponse=await req('/api/rooms/'+emHost.room+'/emote',{kind:'nice'},emGuest.token);assert.equal(stampResponse.status,200);
assert.equal(stampResponse.data.emotes.at(-1).name,'スタンプB');assert.equal(stampResponse.data.emotes.at(-1).seat,emGuest.seat);assert.equal(stampResponse.data.emotes.at(-1).character,emGuest.game.players[0].character);
await state(emHost);assert.equal(emHost.rev,stampRev);assert(emHost.emotes.some(e=>e.kind==='nice'));
assert.equal((await req('/api/rooms/'+emHost.room+'/emote',{kind:'nice'},emGuest.token)).status,429);
assert.equal((await req('/api/rooms/'+emHost.room+'/emote',{kind:'injection'},emHost.token)).status,400);
assert.equal((await req('/api/rooms/'+emHost.room+'/emote',{kind:'nice'},'invalid')).status,401);
for(const id of mj.characterIds)for(const kind of ['hello','happy','sad','angry','sulk','thinking']){
 const asset=await worker.fetch(new Request('https://dojotest.invalid/characters/stamp-'+id+'-'+kind+'.webp'),{DB});assert.equal(asset.status,200);assert.match(asset.headers.get('content-type'),/webp/);
}
for(const id of mj.characterIds){const art=await worker.fetch(new Request('https://dojotest.invalid/characters/cutin-'+id+'.webp'),{DB});assert.equal(art.status,200);assert.match(art.headers.get('content-type'),/webp/);}
for(const filename of [...mj.characterIds.map(id=>'avatar-'+id+'.webp'),...['solo','friends','stamps','records','badges','yaku','settings','home'].map(name=>'ui-'+name+'.webp'),'forest-clearing.webp','woodland-table.webp','forest-maple.webp','forest-fern.webp','forest-mushroom.webp','forest-flowers.webp']){
 const asset=await worker.fetch(new Request('https://dojotest.invalid/characters/'+filename),{DB});assert.equal(asset.status,200);assert.match(asset.headers.get('content-type'),/webp/);
}
console.log('Storybook profile portraits and illustrated interface assets passed');
assert.equal((await req('/api/rooms/'+emHost.room+'/emote',{kind:'gg'},emHost.token)).status,400);
const newStamp=await req('/api/rooms/'+emHost.room+'/emote',{kind:'thinking'},emHost.token);assert.equal(newStamp.status,200);assert.equal(newStamp.data.emotes.at(-1).kind,'thinking');
await state(emGuest);assert(emGuest.emotes.some(e=>e.kind==='thinking'));
for(const id of mj.characterIds)assert.equal((await worker.fetch(new Request('https://dojotest.invalid/characters/stamp-'+id+'-gg.webp'),{DB})).status,404);

const forecast=[0,1,2,3,4,5,6,7,10,11,22,22,17,26];
const forecastRanks=mj.coachRank(forecast,[],mj.counts(forecast),[],[],{score:25000,canRiichi:true,live:50});
assert.equal(forecastRanks[0].s,1);assert(forecastRanks[0].lookahead.averageWait>0);assert(forecastRanks[0].lookahead.legalRate>0);
const bannedRank=mj.coachRank(forecast,[],mj.counts(forecast),[],[],{bans:[17],score:25000,canRiichi:true,live:50});assert(!bannedRank.some(x=>x.t===17));
const waitDetails=mj.waitQuality(ready,yakMelds,mj.counts([...ready,31,31,31,35,13,13]),{seat:28,roundWind:27});
assert.deepEqual(waitDetails.details.map(x=>[x.t,x.remain]),[[13,0]]);
const redWait=mj.waitQuality(ready,yakMelds,mj.counts([...ready,31,31,31,35]),{seat:28,roundWind:27});
assert.equal(redWait.details[0].remain,2);
console.log('Friend consent, private stats, synchronization, independent emotes, waiting-tile counts and lookahead passed');

// Route-aware coaching: protect live value honors on equal efficiency, favor normal hands
// when pairs also form sequences, but retain genuinely advantageous seven-pair tenpai.
const windHand=[0,1,2,6,7,8,9,10,11,19,20,23,28,29];
const windCtx={seat:28,roundWind:27,score:25000,canRiichi:true,live:50};
const windRanks=mj.coachRank(windHand,[],mj.counts(windHand),[],[],windCtx);
assert(windRanks.findIndex(x=>x.t===29)<windRanks.findIndex(x=>x.t===28));
assert.equal(mj.honorHan(28,windCtx),1);assert.equal(mj.honorHan(29,windCtx),0);
assert.equal(mj.honorHan(27,{...windCtx,seat:27}),2);
const roundHand=windHand.map(t=>t===28?27:t);
const roundRanks=mj.coachRank(roundHand,[],mj.counts(roundHand),[],[],windCtx);
assert(roundRanks.findIndex(x=>x.t===29)<roundRanks.findIndex(x=>x.t===27));
const pairedRun=[0,0,1,1,2,2,3,3,4,4,5,6,7,29];
const pairRanks=mj.coachRank(pairedRun,[],mj.counts(pairedRun),[],[],windCtx);
assert.equal(pairRanks[0].s,0);assert.equal(pairRanks[0].route.kind,'standard');
const sixPairs=[0,0,1,1,3,3,4,4,9,9,10,10,20,29];
const sevenRanks=mj.coachRank(sixPairs,[],mj.counts(sixPairs),[],[],windCtx);
assert.equal(sevenRanks[0].s,0);assert.equal(sevenRanks[0].route.kind,'chiitoi');
// Never trade a shanten step for raw ukeire width: 456m8m 234p7p9p 56s8s 白白 keeps 1-shanten.
const widthHand=[3,4,5,7,10,11,12,15,17,22,23,25,31,31];
const widthRanks=mj.coachRank(widthHand,[],mj.counts(widthHand),[],[],windCtx);
assert.equal(widthRanks[0].s,1);assert.equal(widthRanks[0].route.kind,'standard');
// Four pairs alone do not justify seven pairs over a normal hand only one step slower.
const fourPairs=[0,0,1,1,3,3,4,7,8,20,23,29,29,30];
const fourPairRanks=mj.coachRank(fourPairs,[],mj.counts(fourPairs),[],[],windCtx);
assert.equal(fourPairRanks[0].route.kind,'standard');
console.log('Value honors, ordinary-hand balance and genuine seven-pair tenpai tests passed');

// Flag assets and coach intent follow the actual preferred route and legal waits.
for(const id of mj.characterIds){
 const c=mj.characters[id];assert(/^[a-z]{2}(?:-[a-z]{3})?$/.test(c.flag));
 const res=await worker.fetch(new Request('https://dojotest.invalid/characters/flag-'+c.flag+'.webp'),{DB});
 assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'image/webp');
 const bytes=new Uint8Array(await res.arrayBuffer());assert.equal(String.fromCharCode(...bytes.slice(8,12)),'WEBP');
}
function targetFor(h,best,ctx=windCtx){const rest=h.slice();rest.splice(rest.indexOf(best.t),1);return mj.coachTarget(rest,[],best,mj.counts(h),ctx);}
assert.match(targetFor(windHand,windRanks[0]).title,/通常手|リーチ/);
assert.equal(targetFor(sixPairs,sevenRanks[0]).title,'七対子');
assert.match(targetFor(pairedRun,pairRanks[0]).title,/リーチ/);
const noYakuQ=mj.waitQuality(noYaku,opened,mj.counts([...noYaku,...opened[0].tiles]),{seat:29,roundWind:27});
assert.equal(mj.coachTarget(noYaku,opened,{route:{kind:'standard'},quality:noYakuQ},mj.counts(noYaku),{seat:29,roundWind:27}).title,'アガれる待ちを作る');
const yakQ=mj.waitQuality(ready,yakMelds,mj.counts([...ready,...yakMelds[0].tiles]),windCtx);
assert.match(mj.coachTarget(ready,yakMelds,{route:{kind:'standard'},quality:yakQ},mj.counts(ready),windCtx).title,/白|役牌/);
assert.match(mj.coachTarget(ready,yakMelds,{route:{kind:'standard'}},mj.counts(ready),windCtx).title,/役牌/);
console.log('Country flag assets and actual coach target tests passed');

// All eight are newly named animal mascots; stable seat IDs preserve compatible games.
assert.deepEqual(mj.characterIds.map(id=>mj.characters[id].animal),['ニホンキジ','ビーバー','ハクトウワシ','ジャイアントパンダ','ベンガルトラ','ユニコーン','ライオン','キーウィ']);
assert.equal(new Set(mj.characterIds.map(id=>mj.characters[id].name)).size,8);
assert.deepEqual(mj.characterIds.map(id=>mj.characters[id].flag),['jp','ca','us','cn','in','gb-sct','gb','nz']);
for(const [mode,locale] of [['eagle','en-US'],['unicorn','en-GB'],['lion','en-GB'],['kiwi','en-NZ']]){
 assert(device.voices(mode).length);
 assert(device.voices(mode).every(v=>v.lang===locale));
}
assert.equal(mj.characters.lukas.country,'スコットランド');assert.equal(mj.characters.lukas.name,'ユニベル');assert.equal(device.voices('unicorn')[0].voiceURI,'lukas');
assert.deepEqual(mj.characterIds.map(id=>mj.names[mj.characters[id].portraitTile]),['一筒','三筒','一萬','中','四索','東','五萬','六筒']);
assert.equal(new Set(mj.characterIds.map(id=>mj.characters[id].portraitTile)).size,8);
console.log('Eight unique portrait tiles, Scottish unicorn, flag mapping and national voice locale tests passed');

// The renderer paints the same accurately counted face in hands, discards,
 // melds, coach recommendations and yaku examples; numeric identity is unchanged.
const faceRes=await worker.fetch(new Request('https://dojotest.invalid/game.js?v=35'),{DB});
assert.equal(faceRes.status,200);
const faceSource=await faceRes.text();
const faceCode=faceSource.slice(faceSource.indexOf('const pipLayouts='),faceSource.indexOf('const my=()=>'));
const paintTile=new Function('M','digits',faceCode+'\nreturn tile;')(mj,['一','二','三','四','五','六','七','八','九']);
for(let i=0;i<37;i++){
 const html=paintTile(i,{mini:true});assert(html.includes('aria-label="'+mj.names[i]+'"'));
 const base=mj.baseTile(i);if(base>=9&&base<27){
  if(base===18)assert(html.includes('bird-pattern'));
  else assert.equal((html.match(/class="real-mark /g)||[]).length,base%9+1);
 }
 if(i>=34)assert(html.includes('aka-dora'));
}
assert(paintTile(31).includes('white-dragon-face'));
const paintSeatWind=new Function('M',faceSource.slice(faceSource.indexOf('function seatWindTile('),faceSource.indexOf('const my=()=>'))+'\nreturn seatWindTile;')(mj);
for(let t=27;t<=30;t++){
 const markup=paintSeatWind(t);assert(markup.includes('aria-label="自風：'+mj.names[t]+'"'));assert(markup.includes('class="tile-num" aria-hidden="true">'+mj.names[t]+'</span>'));assert(markup.includes('wind-tile'));assert.equal(markup.includes('dealer-wind'),t===27);
}
const effectDescription=new Function(faceSource.slice(faceSource.indexOf('const effectLabels='),faceSource.indexOf('function riichiStageHTML('))+'\nreturn effectText;')();
const sampleNames=[{name:'自分'},{name:'友人'},{name:'CPU'},{name:'CPU2'}];
for(const fx of [{kind:'deal',i:0},{kind:'ron',i:1,from:null},{kind:'tsumo',i:0},{kind:'chi',i:2,from:undefined},{kind:'pon',i:1,from:0},{kind:'kan',i:0,closed:true},{kind:'kan',i:1,from:null},{kind:'unknown'}]){
 const desc=effectDescription(fx,sampleNames,null);assert(!/undefined|null/.test(desc.detail));assert(!/undefined|null/.test(desc.name));assert(desc.label);
}
assert.equal(effectDescription({kind:'deal',i:0},sampleNames,null).detail,'配牌中');
assert.equal(effectDescription({kind:'tsumo',i:0},sampleNames,null).detail,'ツモ和了');
assert.equal(effectDescription({kind:'pon',i:1,from:0},sampleNames,null).detail,'自分の捨て牌を鳴いた');
assert.equal(mj.timeMode(undefined),'off');assert.equal(mj.timeMode('15'),'15');assert.equal(mj.timeMode('bad'),'off');assert(faceSource.includes("timeMode:'off'"));
console.log('Safe action and round-end descriptions, default untimed play');
assert(faceSource.includes('delete options.timeMode;'));
assert(faceSource.includes("$('homeTimeMode').value='off'"));
assert(faceSource.includes("timeSelect('roomTimeMode','off')"));
assert(faceSource.includes("G={timeMode:M.timeMode(mode,'off')"));
assert.equal((faceSource.match(/options\.timeMode/g)||[]).length,1);
const cutinMarkup=new Function('characterArtRevision',faceSource.slice(faceSource.indexOf('const speciesMotion='),faceSource.indexOf('function effectCardHTML('))+'\nreturn cutinAnimal;')(()=> '');
for(const id of mj.characterIds){
 for(const call of ['chi','pon','kan']){const html=cutinMarkup(id,call);assert(!html.includes('🀄'));assert(!html.includes('cutin-prop'));assert(html.includes('cutin-art'));}
 assert(cutinMarkup(id,'ron').includes('cutin-art'));
}
console.log('New matches default to unlimited independent of saved clocks; decorative red-dragon icon removed from calls');

const dealDelay=new Function(faceSource.slice(faceSource.indexOf('function dealStartDelay('),faceSource.indexOf('function clearDealAnimation('))+'\nreturn dealStartDelay;')();
for(let dealer=0;dealer<4;dealer++){
 const starts=[];
 for(let pass=0;pass<4;pass++)for(let n=0;n<4;n++){
  const i=(dealer+n)%4;
  for(let j=4*pass;j<Math.min(13,4*pass+4);j++)starts.push(dealDelay(i,j,dealer));
 }
 assert.equal(starts.length,52);assert.equal(new Set(starts).size,52);
 assert(starts.every((d,i)=>i===0||d>starts[i-1]));assert(starts.at(-1)+280<mj.effectDurations.deal);
}
assert(!faceSource.includes('dealCutinHTML'));assert(faceSource.includes("el.hidden=!active||fx?.kind==='deal'"));
console.log('On-table deal: dealer-first 4/4/4/1 distribution of 52 tiles, no cut-in window');
const ownTurnKey=new Function('M',faceSource.slice(faceSource.indexOf('function ownTurnKey('),faceSource.indexOf('let lastTurnNotice='))+'\nreturn ownTurnKey;')(mj);
const turnTest={matchId:'test',hands:1,kanCount:0,turn:0,phase:'human',players:Array.from({length:4},()=>({h:[],draw:5,melds:[],discards:[],riichi:false}))};
const firstTurn=ownTurnKey(turnTest,false);assert(firstTurn);assert.equal(ownTurnKey(turnTest,false),firstTurn);
turnTest.players[3].discards.push({t:1});assert.notEqual(ownTurnKey(turnTest,false),firstTurn);
turnTest.phase='cpu';assert.equal(ownTurnKey(turnTest,false),'');
turnTest.phase='effect';assert.equal(ownTurnKey(turnTest,false),'');
turnTest.phase='human';turnTest.players[0].riichi=true;assert.equal(ownTurnKey(turnTest,false),'');assert(ownTurnKey(turnTest,true));
turnTest.finished=true;assert.equal(ownTurnKey(turnTest,true),'');
assert(faceSource.includes("turnSound:'on'"));console.log('Turn notification key: only actionable personal turns (including manual tsumo)');

assert(faceSource.includes('seatWindTile(seat(i))'));assert(faceSource.includes('seatWindTile(seat(0))'));
console.log('All four seat-wind tiles use current wind and accessible labels');

const stumpRes=await worker.fetch(new Request('https://dojotest.invalid/characters/giant-stump.webp?v=35'),{DB});
assert.equal(stumpRes.status,200);assert.equal(stumpRes.headers.get('content-type'),'image/webp');
assert((await stumpRes.arrayBuffer()).byteLength>10000);
console.log('Stump artwork, all 37 accessible tile identities, pip counts and red fives passed');
const sceneRes=await worker.fetch(new Request('https://dojotest.invalid/'),{DB});
const sceneHTML=await sceneRes.text();
const scene=sceneHTML.slice(sceneHTML.indexOf('<div class="table-scene">'),sceneHTML.indexOf('<aside class="coach"'));
assert(scene.includes('class="table-frame seat-arena"'));
assert(scene.includes('class="stump-player-tiles"'));
assert(faceSource.includes('class="self-stamp-rail"'));
assert(faceSource.includes('class="self-character-panel"'));
assert(faceSource.includes("el.querySelector('.self-stamp-rail').append(stampSeatSlots[i])"));
console.log('Self portrait and reserved stamp rail are independent');

for(const id of ['felt','river0','river1','river2','river3','op1','op2','op3','eventBanner','myMelds','hand','character0','actionGroup'])assert.equal((scene.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
assert(scene.indexOf('id="eventBanner"')<scene.indexOf('class="stump-player-tiles"'));
assert(scene.indexOf('id="myMelds"')<scene.indexOf('class="hand-zone"'));
console.log('Continuous stump scene, all four rivers, melds, player hand and control IDs passed');

// Branding and desktop cursor assets: PNGs have native cursor-size transparency.
for (const kind of ['normal','hover']) {
 const res=await worker.fetch(new Request('https://dojotest.invalid/characters/cursor-mushroom-'+kind+'.png'),{DB});
 assert.equal(res.status,200);
 assert.equal(res.headers.get('content-type'),'image/png');
 const b=new Uint8Array(await res.arrayBuffer());
 assert.deepEqual([...b.subarray(0,8)],[137,80,78,71,13,10,26,10]);
 const dims=new DataView(b.buffer);assert.equal(dims.getUint32(16),32);assert.equal(dims.getUint32(20),32);
}
const branded=await (await worker.fetch(new Request('https://dojotest.invalid/'),{DB})).text();
assert(branded.includes('<title>あにまるまーじゃん</title>'));
assert(branded.includes('class="welcome-game-name"'));
assert(branded.includes('Ver. 48'));
console.log('Game branding and mushroom cursor assets passed');


// Relative-seat placement, cut-in timing, multiple declarations and carried pool.
const riichiCode=faceSource.slice(faceSource.indexOf('function seatRiichiState('),faceSource.indexOf('function renderRiichiPool('));
const seatRiichi=new Function(riichiCode+'\nreturn seatRiichiState;')();
const makeRiichi=(pool,seats,extra={})=>({pool,phase:'human',players:Array.from({length:4},(_,i)=>({riichi:seats.includes(i)})),...extra});
for(let i=0;i<4;i++){
 const g=makeRiichi(1,[i]);assert.deepEqual(seatRiichi(g),[0,1,2,3].map(j=>i===j));
 g.phase='effect';g.effect={kind:'riichi',i};assert.deepEqual(seatRiichi(g),[false,false,false,false]);
 g.phase='reaction';assert.equal(seatRiichi(g)[i],true);
 assert(branded.includes('id="seatRiichi'+i+'" class="table-seat-riichi" data-seat="'+i+'"'));
}
assert.deepEqual(seatRiichi(makeRiichi(4,[0,1,2,3])),[true,true,true,true]);
assert.deepEqual(seatRiichi(makeRiichi(2,[0,3],{phase:'effect',effect:{kind:'riichi',i:3}})),[true,false,false,false]);
assert.deepEqual(seatRiichi(makeRiichi(2,[])),[false,false,false,false]); // prior hand carry-over
assert.deepEqual(seatRiichi(makeRiichi(0,[1,3],{phase:'ended'})),[false,false,false,false]); // claimed
assert.deepEqual(seatRiichi(makeRiichi(3,[1,3],{finished:true})),[false,false,false,false]);
console.log('Forest riichi stick seat placement, cut-in timing and pool lifecycle passed');

// Forced human riichi discards are server-authoritative, including no-clock rooms.
// A genuine winning tile and every ron decision remain explicit user choices.
const readyHand=[0,1,2,9,10,11,18,19,20,24,25,26,27];
assert.equal(mj.shanten(readyHand),0);
assert.deepEqual(mj.waitTiles(readyHand),[27]);
assert(mj.shouldAutoTsumogiri({riichi:true,draw:8},false));
assert(!mj.shouldAutoTsumogiri({riichi:true,draw:27},true));
assert(!mj.shouldAutoTsumogiri({riichi:false,draw:8},false));
assert(!mj.shouldAutoTsumogiri({riichi:true,draw:null},false));
function prepareRiichiDraw(code,drawTile,riverTile=8,allowRon=false){
 const r=read(code),g=r.game,wall=mj.shuffle();
 // Allocate real tiles without exceeding four copies, preserving the scores.
 const take=t=>{const i=wall.indexOf(t);assert(i>=0);wall.splice(i,1);};
 readyHand.forEach(take);take(drawTile);take(riverTile);
 g.dead=wall.splice(-14);g.indicators=[g.dead[4]];g.kanCount=0;g.pool=1;
 g.players.forEach((p,i)=>Object.assign(p,{h:i===0?readyHand.slice():mj.sort(wall.splice(-13)),draw:null,melds:[],discards:[],riichi:i===0,ippatsu:false,furiten:false,rinshan:false,kuikae:[],score:i===0?24000:25000}));
 g.live=wall;g.live.push(drawTile);g.players[3].discards=[{t:riverTile,riichi:false,taken:false}];
 g.last={i:3,index:0,t:riverTile};g.skipsRon=allowRon?[1,2]:[0,1,2];g.skipsCall=[0,1,2];g.pending=null;g.effect=null;g.ended=null;g.turn=3;g.phase='reaction';g.nextAt=0;mj.resetClock(g,r.timeMode);write(code,r);invariants(r);
}
for(const mode of ['off','15','bank']){
 const h=(await req('/api/rooms',{name:'自動ツモ切り',timeMode:mode})).data,f=await join(h.room,'友人');
 await state(h);await action(h,'start');
 prepareRiichiDraw(h.room,8,6);
 await state(f);let r=read(h.room),g=r.game;
 assert.equal(g.turn,0);assert.equal(g.phase,'turn');assert.equal(g.players[0].draw,8);assert.equal(g.clock,null);
 assert(g.nextAt>0);
 // Another player's polling advances the discard even when the riichi player's browser makes no action.
 fast(h.room);await state(f);r=read(h.room);g=r.game;
 assert.equal(g.phase,'reaction');assert.equal(g.players[0].draw,null);assert.equal(g.players[0].discards.at(-1).t,8);assert.deepEqual(g.players[0].h,readyHand);assert.match(g.event,/自動ツモ切り/);invariants(r);
 prepareRiichiDraw(h.room,27,6);await state(f);await state(h);
 assert.equal(h.game.phase,'human');assert(h.game.canTsumo);assert.equal(h.game.players[0].draw,27);
 r=read(h.room);g=r.game;assert.equal(g.nextAt,0);assert.equal(g.clock===null,mode==='off');
 await state(f);await state(h);assert(h.game.canTsumo);assert.equal(h.game.players[0].discards.length,0);
 await action(h,'tsumo');assert.equal(h.game.effect.kind,'tsumo');
 prepareRiichiDraw(h.room,8,27,true);await state(f);await state(h);
 assert.equal(h.game.phase,'decision');assert.equal(h.game.pending.kind,'ron');
 await state(f);await state(h);assert.equal(h.game.pending.kind,'ron');await action(h,'ron');assert.equal(h.game.effect.kind,'ron');
}
console.log('Automatic riichi tsumogiri from another player polling, clock modes, and manual tsumo/ron passed');

// Each character gets seven distinct, local Japanese clips with a Japanese-only device fallback.
const mascotModes=mj.characterIds.map(globalThis.MJVoice.mascotMode);
assert.equal(new Set(mascotModes).size,8);
const mascotClipHashes=new Set();
for(const id of mj.characterIds){
 const mode=globalThis.MJVoice.mascotMode(id);
 assert(globalThis.MJVoice.naturalMode(mode));
 inventory=[{name:'Enhanced Natural Japanese',voiceURI:'mascotja',lang:'ja-JP'},{name:'Natural English',voiceURI:'mascoten',lang:'en-US'}];
 assert.deepEqual(device.voices(mode).map(v=>v.voiceURI),['mascotja']);
 for(const [kind,phrase] of Object.entries({ron:'ロン！',chance:'ロンのチャンス！',tsumo:'ツモ！',riichi:'リーチ！',pon:'ポン！',chi:'チー！',kan:'カン！'})){
  const res=await worker.fetch(new Request('https://dojotest.invalid/audio/'+mode+'-'+kind+'.mp3'),{DB});
  assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'audio/mpeg');
  const bytes=await res.arrayBuffer();assert(bytes.byteLength>1000);
  const hash=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
  assert(!mascotClipHashes.has(hash));mascotClipHashes.add(hash);
  assert.equal(await device.play(kind,mode,70),true);
  assert.equal(spoken.at(-1).text,phrase);assert.equal(spoken.at(-1).lang,'ja-JP');device.cancel();
 }
}
assert.equal(mascotClipHashes.size,56);
const gameVoiceSource=await (await worker.fetch(new Request('https://dojotest.invalid/game.js'),{DB})).text();
assert(gameVoiceSource.includes("if(options.mascotVoiceVersion!==1){options.characterVoices={};"));
assert(gameVoiceSource.includes('const buffer=await loadVoiceClip(kind,mode)'));
assert(gameVoiceSource.includes("return 'mascot'"));
assert(gameVoiceSource.includes('全員が聞き取りやすい日本語'));
assert(branded.includes('マスコットボイス：VOICEVOX Nemo'));
assert(branded.includes('バージョン48'));
console.log('56 unique mascot clips, all eight Japanese voice profiles and same-device playback defaults passed');
