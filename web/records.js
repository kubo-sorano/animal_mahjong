/* Browser-local completed match history. No account, player token or hand data is stored. */
(function(root){
'use strict';
const key='mahjong-dojo-records-v1';
function valid(r){
 return r&&typeof r.id==='string'&&r.id.length>0&&r.id.length<=200&&['cpu','online'].includes(r.mode)&&
 Number.isFinite(r.at)&&r.at>0&&r.at<=8640000000000000&&typeof r.name==='string'&&r.name.length<=50&&typeof r.character==='string'&&
 Number.isInteger(r.rank)&&r.rank>=1&&r.rank<=4&&Number.isInteger(r.score)&&Number.isInteger(r.hands)&&r.hands>=1&&
 (r.roundStats===null||(r.roundStats&&['wins','tsumos','dealIns'].every(k=>Number.isInteger(r.roundStats[k])&&r.roundStats[k]>=0&&r.roundStats[k]<=r.hands)&&
  (r.roundStats.yaku===undefined||Array.isArray(r.roundStats.yaku)&&r.roundStats.yaku.every(y=>root.MJ.badgeYaku.includes(y)))&&r.roundStats.tsumos<=r.roundStats.wins&&r.roundStats.wins+r.roundStats.dealIns<=r.hands));
}
function makeRecord(g,{id,mode,seatOffset=0}){
 if(!g?.ended||!g.players?.length||!id||!(g.finished||g.phase==='ended'&&(g.players.some(p=>p.score<0)||g.round===3&&!g.ended.repeat)))return null;
 const M=root.MJ,order=M.finalStandings(g.players,g.pool,seatOffset),me=g.players[0],rank=order.findIndex(x=>x.i===0)+1;
 const stats=mode==='online'?g.personalStats:M.personalMatchStats(g,0);
 let r={id,mode,at:g.ended.at,name:me.name,character:M.characterId(me.character,seatOffset),rank,score:order[rank-1].score,hands:g.hands,roundStats:stats?{wins:stats.wins,tsumos:stats.tsumos,dealIns:stats.dealIns,yaku:stats.yaku||[]}:null};
 return valid(r)?r:null;
}
function read(storage){
 try{
  const raw=storage.getItem(key);
  if(raw===null)return {ok:true,records:[]};
  const parsed=JSON.parse(raw);
  if(!Array.isArray(parsed)||!parsed.every(valid))return {ok:false,records:[]};
  return {ok:true,records:[...new Map(parsed.map(r=>[r.id,r])).values()].sort((a,b)=>b.at-a.at)};
 }catch{return {ok:false,records:[]};}
}
function add(storage,record){
 if(!valid(record))return {ok:false,added:false};
 const prev=read(storage);if(!prev.ok)return {ok:false,added:false};
 if(prev.records.some(r=>r.id===record.id))return {ok:true,added:false};
 try{
  storage.setItem(key,JSON.stringify([record,...prev.records]));
  return {ok:true,added:true};
 }catch{return {ok:false,added:false};}
}
function summarize(records){
 const count=records.length,ranks=[0,0,0,0],rounds={count:0,wins:0,tsumos:0,dealIns:0};
 let scores=0,rankTotal=0,bestScore=null;
 for(const r of records){
  ranks[r.rank-1]++;rankTotal+=r.rank;scores+=r.score;bestScore=bestScore===null?r.score:Math.max(bestScore,r.score);
  if(r.roundStats){rounds.count+=r.hands;rounds.wins+=r.roundStats.wins;rounds.tsumos+=r.roundStats.tsumos;rounds.dealIns+=r.roundStats.dealIns;}
 }
 return {count,ranks,firstRate:count?ranks[0]/count:null,averageRank:count?rankTotal/count:null,averageScore:count?scores/count:null,bestScore,rounds};
}
function badges(records){
 const info=summarize(records),wins=info.ranks[0],hands=info.rounds.wins;
 const badge=(id,icon,name,description,current,target)=>({id,icon,name,description,current:Math.min(current,target),target,unlocked:current>=target});
 const yaku=new Set(records.flatMap(r=>r.roundStats?.yaku||[]));
 return [
  badge('first','🏅','はじめの一勝','東風戦で1位になる',wins,1),
  badge('win10','🥈','卓の人気者','東風戦で10回1位',wins,10),
  badge('win50','🏆','森のチャンピオン','東風戦で50回1位',wins,50),
  badge('win100','👑','どうぶつ麻雀王','東風戦で100回1位',wins,100),
  badge('play10','🐾','旅のはじまり','10対局を完走する',info.count,10),
  badge('play50','🧭','常連さん','50対局を完走する',info.count,50),
  badge('agari','🀄','初和了','初めて和了する',hands,1),
  badge('agari50','🌟','和了の名人','50回和了する',hands,50),
  badge('tsumo','🌈','ツモ！','初めてツモ和了する',info.rounds.tsumos,1),
  badge('collector','🎖️','役コレクター','10種類の役で和了する',yaku.size,10),
  ...root.MJ.badgeYaku.map((y,i)=>badge('yaku-'+i,i>=24?'💎':'🎴',y,'この役で和了する',yaku.has(y)?1:0,1))
 ];
}
root.MJRecords={badges,key,valid,makeRecord,read,add,summarize};
})(typeof window==='undefined'?globalThis:window);
