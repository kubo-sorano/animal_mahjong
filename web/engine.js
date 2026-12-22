/* Original Japanese mahjong rules and visible-information coaching engine. */
(function(root){
const names=['一萬','二萬','三萬','四萬','五萬','六萬','七萬','八萬','九萬','一筒','二筒','三筒','四筒','五筒','六筒','七筒','八筒','九筒','一索','二索','三索','四索','五索','六索','七索','八索','九索','東','南','西','北','白','發','中','赤五萬','赤五筒','赤五索'];
const short=['1萬','2萬','3萬','4萬','5萬','6萬','7萬','8萬','9萬','1筒','2筒','3筒','4筒','5筒','6筒','7筒','8筒','9筒','1索','2索','3索','4索','5索','6索','7索','8索','9索','東','南','西','北','白','發','中','赤5萬','赤5筒','赤5索'];
const orphan=[0,8,9,17,18,26,27,28,29,30,31,32,33];
const redTypes=[4,13,22];
const isRed=t=>Number.isInteger(t)&&t>=34&&t<=36;
const baseTile=t=>isRed(t)?redTypes[t-34]:t;
const validTile=t=>Number.isInteger(t)&&t>=0&&t<=36;
// A locked riichi hand can automatically discard only the freshly drawn non-winning tile.
const shouldAutoTsumogiri=(p,canTsumo)=>!!(p?.riichi&&validTile(p.draw)&&!canTsumo);
const terminal=tile=>{const t=baseTile(tile);return t>=27||t%9===0||t%9===8;};
const counts=h=>{let c=Array(34).fill(0);for(let t of h)if(validTile(t))c[baseTile(t)]++;return c};
const uniq=h=>[...new Set(h)];
const sort=h=>h.sort((a,b)=>baseTile(a)-baseTile(b)||Number(isRed(a))-Number(isRed(b)));
const isBanned=(t,bans=[])=>bans.some(x=>baseTile(x)===baseTile(t));
const normalizeMelds=m=>m.map(g=>({...g,tiles:g.tiles.map(baseTile).sort((a,b)=>a-b)}));
// List physical tile combinations so calls retain (and display) actual red fives.
function tileChoices(hand,required){
 const result=new Map();
 function visit(rest,i,picked){
  if(i===required.length){const ts=sort(picked.slice());result.set(ts.join(','),ts);return;}
  for(const t of uniq(rest).filter(t=>baseTile(t)===baseTile(required[i]))){const next=rest.slice();next.splice(next.indexOf(t),1);visit(next,i+1,[...picked,t]);}
 }
 visit(hand,0,[]);
 return [...result.values()].sort((a,b)=>b.filter(isRed).length-a.filter(isRed).length);
}
function callBans(tile,opt){const t=baseTile(tile),a=[t];if(opt.type==='chi'){const x=Math.min(t,...opt.tiles.map(baseTile)),y=x+2;if(t===x&&y%9<8)a.push(y+1);if(t===y&&x%9>0)a.push(x-1);}return a;}
function callChoices(h,tile,canChi,canKan){
 const t=baseTile(tile),c=counts(h),out=[];
 const add=(type,label,required)=>tileChoices(h,required).forEach(tiles=>out.push({type,label,tiles}));
 if(c[t]>=2)add('pon','ポン',[t,t]);
 if(canKan&&c[t]>=3)add('kan','カン',[t,t,t]);
 if(canChi&&t<27)for(let a=t-2;a<=t;a++)if(a>=0&&Math.floor(a/9)===Math.floor(t/9)&&a%9<=6){const take=[a,a+1,a+2].filter(x=>x!==t);if(take.length===2&&take.every(x=>c[x]))add('chi','チー',take);}
 return out.filter(o=>{if(o.type==='kan')return true;let r=h.slice();for(const x of o.tiles)r.splice(r.indexOf(x),1);return r.some(x=>!isBanned(x,callBans(tile,o)));});
}
const closed=m=>m.every(g=>g.closed);
const memo=new Map();
function chunks(c,suited){
  const key=(suited?'s':'h')+c.join('');
  if(memo.has(key))return memo.get(key);
  let i=c.findIndex(x=>x>0);
  if(i<0)return [[0,0,0]];
  let res=new Map();
  function branch(tiles,add){
    for(const t of tiles)c[t]--;
    for(const r of chunks(c,suited)){
      const p=r[2]+add[2],m=r[0]+add[0],d=r[1]+add[1];
      if(p<=1&&m<=4&&d<=4){let k=m*100+d*10+p;res.set(k,[m,d,p]);}
    }
    for(const t of tiles)c[t]++;
  }
  branch([i],[0,0,0]);
  if(c[i]>=3)branch([i,i,i],[1,0,0]);
  if(c[i]>=2){branch([i,i],[0,1,0]);branch([i,i],[0,0,1]);}
  if(suited){
    if(i<=6&&c[i+1]&&c[i+2])branch([i,i+1,i+2],[1,0,0]);
    if(i<=7&&c[i+1])branch([i,i+1],[0,1,0]);
    if(i<=6&&c[i+2])branch([i,i+2],[0,1,0]);
  }
  const result=[...res.values()];
  if(memo.size>100000)memo.clear();
  memo.set(key,result);return result;
}
const shantenMemo=new Map();
function shantenForms(h,open=0){
  const c=counts(h),key=open+":"+c.join("");
  if(shantenMemo.has(key))return shantenMemo.get(key);
  let a=[[open,0,0]];
  for(let i=0;i<4;i++){
    let b=chunks(c.slice(i*9,i===3?34:i*9+9),i<3),r=new Map();
    for(let x of a)for(let y of b){let m=x[0]+y[0],d=x[1]+y[1],p=x[2]+y[2];if(m<=4&&p<=1){d=Math.min(d,4);r.set(m*100+d*10+p,[m,d,p]);}}
    a=[...r.values()];
  }
  const forms={standard:Math.min(...a.map(([m,d,p])=>8-2*m-Math.min(d,4-m)-p)),chiitoi:Infinity,kokushi:Infinity};
  if(open===0){
    let pair=c.filter(x=>x>=2).length,distinct=c.filter(x=>x>0).length;
    forms.chiitoi=6-pair+Math.max(0,7-distinct);
    forms.kokushi=13-orphan.filter(t=>c[t]).length-(orphan.some(t=>c[t]>=2)?1:0);
  }
  if(shantenMemo.size>35000)shantenMemo.clear();
  shantenMemo.set(key,forms);return forms;
}
function shanten(h,open=0){const f=shantenForms(h,open);return Math.min(f.standard,f.chiitoi,f.kokushi);}
const routeLabels={standard:'通常手',chiitoi:'七対子',kokushi:'国士無双'};
function routeImprovements(h,open,visible=counts(h)){
 const forms=shantenForms(h,open),routes=Object.keys(routeLabels).filter(k=>Number.isFinite(forms[k])).map(k=>({kind:k,s:forms[k],tiles:[],total:0}));
 const min=Math.min(...routes.map(x=>x.s)),shortest={tiles:[],total:0};
 for(let t=0;t<34;t++){
  const remaining=Math.max(0,4-(visible[t]||0));
  if(!remaining)continue;
  const after=shantenForms([...h,t],open);
  let advances=false;
  for(const r of routes)if(after[r.kind]<r.s){r.tiles.push(t);r.total+=remaining;if(r.s===min)advances=true;}
  if(advances){shortest.tiles.push(t);shortest.total+=remaining;}
 }
 return {routes,shortest,min};
}
// One shanten step must outweigh any realistic ukeire gain (up to ~80 tiles at
// 5 points each), so the coach never recommends going backwards for width alone.
const SHANTEN_STEP=400;
// Riichi defense was tuned against a 165-point shanten step; keep that balance.
const DEFENSE_SCALE=SHANTEN_STEP/165;
function chooseRoute(h,open,visible,ctx={},ready=null){
 const plan=routeImprovements(h,open,visible),c=counts(h),pairs=c.filter(x=>x>=2).length,terminals=orphan.filter(t=>c[t]).length;
 for(const r of plan.routes){
  // Normal shapes have flexible two-sided waits and can improve without immediately
  // reducing shanten. Pair-only and orphan routes count as extra shanten: seven
  // pairs needs five pairs before it is preferred over a normal hand of equal speed.
  const handicap=r.kind==='standard'?0:r.kind==='chiitoi'?(pairs>=5?.6:1.1):(terminals>=10?.5:1);
  r.priority=-SHANTEN_STEP*(r.s+handicap)+5*r.total+1.2*r.tiles.length-(r.s>=0&&r.total===0?2*SHANTEN_STEP:0);
 }
 let route;
 if(ready?.total){
  // Preserve real legal tenpai, and identify the route which actually has a live wait.
  route=plan.routes.find(r=>r.s===0&&r.tiles.some(t=>ready.tiles.includes(t)));
 }
 route??=plan.routes.slice().sort((a,b)=>b.priority-a.priority||a.s-b.s)[0];
 return {...plan,route};
}
function honorHan(tile,ctx={}){
 const t=baseTile(tile);
 return t<27?0:Number(t>=31)+Number(t===(ctx.seat??27))+Number(t===(ctx.roundWind??27));
}
function discardShapeValue(tile,c,visible,ctx,melds){
 const t=baseTile(tile),unseen=Math.max(0,4-Math.max(c[t],visible[t]||0));
 if(t>=27){
  const han=honorHan(t,ctx);
  if(c[t]===1){
   // An isolated non-value wind is expendable. A live value honor can form a
   // callable yaku; reduce that preference when the copies are already exhausted.
   let value=11+(3-unseen)*2;
   if(han&&unseen>=2)value-=(13+5*(han-1))*(unseen/3)+(closed(melds)?0:6);
   else if(han&&unseen===1)value-=3;
   return value;
  }
  return (c[t]===2?-3:-10)-(han&&unseen>0?16*han:0);
 }
 const n=t%9,edge=Math.min(n,8-n);
 const nearby=[t-2,t-1,t+1,t+2].filter(x=>x>=0&&x<27&&Math.floor(x/9)===Math.floor(t/9));
 let value=edge===0?6:edge===1?3:edge===2?-1:-4;
 for(const x of nearby)if(c[x]>0)value-=Math.abs(x-t)===1?4:2;
 if(c[t]>=2)value-=2;
 // Dead isolated tiles lose flexibility; a useful central float can be worth keeping.
 if(c[t]===1&&nearby.every(x=>(visible[x]||0)>=4&&!c[x]))value+=6;
 return value;
}
function improvements(h,open,visible=counts(h),s=shanten(h,open)){
  let tiles=[],total=0;
  for(let t=0;t<34;t++)if(visible[t]<4){
    if(shanten([...h,t],open)<s){tiles.push(t);total+=4-visible[t];}
  }
  return {tiles,total};
}
function waitTiles(h,open=0,melds=[]){
 let c=counts([...h,...melds.flatMap(g=>g.tiles)]);
 if(shanten(h,open)!==0)return [];
 return Array.from({length:34},(_,t)=>t).filter(t=>c[t]<4&&shanten([...h,t],open)===-1);
}
function doraNext(tile){if(!validTile(tile))return null;const t=baseTile(tile);return t<27?Math.floor(t/9)*9+(t+1)%9:t<31?27+(t-27+1)%4:31+(t-31+1)%3}
function danger(tile,opponents,visible=[]){
 const t=baseTile(tile);let r=0;
 for(let p of opponents){
  const ds=new Set(p.discards.map(d=>baseTile(d.t)));
  if(ds.has(t))continue;
  let s=p.riichi?52:p.melds?.length>=3?24:9;
  if(t<27){
   let n=t%9;const sides=[t-3,t+3].filter(x=>x>=Math.floor(t/9)*9&&x<Math.floor(t/9)*9+9);
   const safe=sides.filter(x=>ds.has(x)).length;
   if(sides.length&&safe===sides.length)s-=p.riichi?21:4;
   else if(safe)s-=p.riichi?8:2;
   if(n===0||n===8)s-=p.riichi?8:2;
   if(n>0&&n<8&&(visible[t-1]===4||visible[t+1]===4))s-=p.riichi?7:2;
  }else{s-=Math.min(p.riichi?32:6,Math.max(0,(visible[t]||1)-1)*(p.riichi?10:2));}
  r+=Math.max(1,s);
 }
 return r;
}
// Count live, legally winnable waits; shape-only waits do not become a yaku.
function waitQuality(h,melds,visible,ctx={},discard=null){
 const waits=waitTiles(h,melds.length,melds);
 const furiten=!!ctx.furiten||[...(ctx.ownDiscards||[]).map(d=>baseTile(typeof d==='number'?d:d.t)),...(discard===null?[]:[baseTile(discard)])].some(t=>waits.includes(t));
 const result={waits,tiles:[],total:0,ronTiles:[],ronTotal:0,tsumoTiles:[],tsumoTotal:0,furiten,value:0,shapeTotal:0,details:[]};
 const futureRiichi=closed(melds)&&(ctx.riichi||ctx.canRiichi);
 const c={seat:ctx.seat??27,roundWind:ctx.roundWind??27,doras:ctx.doras||[],riichi:!!futureRiichi};
 for(const t of waits){
  const remain=Math.max(0,4-(visible[t]||0));
  result.shapeTotal+=remain;
  const ron=furiten?null:score([...h,t],melds,t,{...c,tsumo:false});
  const tsumo=score([...h,t],melds,t,{...c,tsumo:true});
  result.details.push({t,remain,ron:!!ron,tsumo:!!tsumo});
  if(!remain)continue;
  if(ron){result.ronTiles.push(t);result.ronTotal+=remain;}
  if(tsumo){result.tsumoTiles.push(t);result.tsumoTotal+=remain;}
  if(ron||tsumo){result.tiles.push(t);result.total+=remain;result.value+=remain*((ron?.points||0)*.6+(tsumo?.points||0)*.4);}
 }
 result.value=result.total?result.value/result.total:0;return result;
}
function rank(h,melds,visible,opponents=[],doras=[],defensive=true,ctx={}){
 const m=melds.length,res=[],c=counts(h),threat=opponents.some(p=>p.riichi);
 const context={...ctx,doras};
 for(let tile of uniq(h)){
  const t=baseTile(tile),rest=h.slice();rest.splice(rest.indexOf(tile),1);
  const s=shanten(rest,m),risk=danger(tile,opponents,visible);
  let val=discardShapeValue(tile,c,visible,ctx,melds);
  const discardDora=doras.filter(d=>baseTile(d)===t).length+Number(isRed(tile));
  val-=discardDora*25;
  const quality=s===0?waitQuality(rest,melds,visible,context,tile):null;
  const plan=chooseRoute(rest,m,visible,ctx,quality);
  const imp=quality?{tiles:quality.tiles,total:quality.total}:plan.shortest;
  let priority;
  if(s===0){
   // A real legal tenpai normally outranks an incomplete hand; safety can still override it.
   priority=quality.total?150+quality.ronTotal*9+quality.tsumoTotal*4+Math.min(45,quality.value/250)+val:-1.95*SHANTEN_STEP+val;
  }else priority=Math.min(98,plan.route.priority)+val;
  if(defensive)priority-=risk*(threat?(plan.route.s>=2?5:plan.route.s===1?3.4:1.7)*DEFENSE_SCALE:.3);
  res.push({t:tile,s,tiles:imp.tiles,total:imp.total,risk,priority,quality,discardDora,shapeTotal:quality?.shapeTotal??imp.total,route:plan.route,routes:plan.routes,honorHan:honorHan(t,ctx),unseen:Math.max(0,4-(visible[t]||0))});
 }
 return res.sort((a,b)=>b.priority-a.priority||a.s-b.s||b.total-a.total||a.t-b.t);
}
// A bounded one-draw search comparing the strength of the resulting waits.
function coachRank(h,melds,visible,opponents=[],doras=[],ctx={}){
 const ranks=rank(h,melds,visible,opponents,doras,true,ctx).filter(r=>!isBanned(r.t,ctx.bans||[])&&(!ctx.riichi||r.t===ctx.draw));
 const m=melds.length,threat=opponents.filter(p=>p.riichi).length;
 if(!ranks.length)return ranks;
 const live=ctx.live??70,base=ranks[0].priority;
 // Protect a distant hand against riichi more strongly, especially late in the hand.
 if(threat)for(const r of ranks){
  if(r.route.s>=2)r.priority-=r.risk*(live<30?4:2.6)*DEFENSE_SCALE;
  else if(r.route.s===1&&live<20)r.priority-=r.risk*1.4*DEFENSE_SCALE;
 }
 // Look past the raw ukeire count: how often does the next improving draw
 // lead to a broad legal wait, rather than a dead, no-yaku or furiten shape?
 const top=ranks.filter(r=>r.s===1&&r.route.s===1&&r.route.total>0&&r.priority>=base-100).slice(0,5);
 for(const r of top){
  const rest=h.slice();rest.splice(rest.indexOf(r.t),1);
  let weighted=0,weight=0,liveChance=0,legalWeight=0;
  const prospectiveCtx={...ctx,doras,canRiichi:closed(melds)&&(ctx.riichi||ctx.canRiichi||ctx.score>=1000&&live>4),ownDiscards:[...(ctx.ownDiscards||[]),r.t]};
  for(const t of r.route.tiles){
   const n=4-(visible[t]||0);if(n<=0)continue;
   const drawn=[...rest,t],nextVis=visible.slice();nextVis[t]++;
   let best=0,bestLive=0,bestLegal=false;
   const candidates=[];
   for(const d of uniq(drawn)){
    const after=drawn.slice();after.splice(after.indexOf(d),1);
    if(shantenForms(after,m)[r.route.kind]!==0)continue;
    const waits=waitTiles(after,m,melds).filter(w=>shantenForms([...after,w],m)[r.route.kind]===-1);
    const breadth=waits.reduce((sum,w)=>sum+Math.max(0,4-nextVis[w]),0);
    const furiten=prospectiveCtx.ownDiscards.some(x=>waits.includes(baseTile(typeof x==='number'?x:x.t)))||waits.includes(baseTile(d));
    candidates.push({d,after,breadth,furiten});
   }
   candidates.sort((a,b)=>(b.breadth*(b.furiten?.35:1))-(a.breadth*(a.furiten?.35:1)));
   for(const c of candidates.slice(0,3)){
    const q=waitQuality(c.after,melds,nextVis,prospectiveCtx,c.d);
    const doraLoss=doras.filter(x=>baseTile(x)===baseTile(c.d)).length+Number(isRed(c.d));
    const value=q.ronTotal*1.6+q.tsumoTotal*.7+Math.min(12,q.value/650)-doraLoss*2;
    if(value>best){best=value;bestLive=q.total;bestLegal=q.total>0;}
   }
   weighted+=n*best;liveChance+=n*bestLive;weight+=n;if(bestLegal)legalWeight+=n;
  }
  r.lookahead=weight?{averageWait:liveChance/weight,legalRate:legalWeight/weight}:null;
  if(weight)r.priority+=Math.min(50,weighted/weight*2.5)+14*legalWeight/weight;
 }
 return ranks.sort((a,b)=>b.priority-a.priority||a.s-b.s||b.total-a.total||a.t-b.t);
}
function decompose(c,left){
  if(left===0)return c.every(v=>v===0)?[[]]:[];
  let t=c.findIndex(x=>x);if(t===-1)return [];
  let out=[];
  if(c[t]>=3){c[t]-=3;for(let rest of decompose(c,left-1))out.push([{type:'pon',tiles:[t,t,t],closed:true},...rest]);c[t]+=3;}
  if(t<27&&t%9<=6&&c[t+1]&&c[t+2]){c[t]--;c[t+1]--;c[t+2]--;for(let rest of decompose(c,left-1))out.push([{type:'chi',tiles:[t,t+1,t+2],closed:true},...rest]);c[t]++;c[t+1]++;c[t+2]++;}
  return out;
}
function score(h,melds,win,ctx={}){
  if(!validTile(win)||h.length!==14-3*melds.length||!h.every(validTile))return null;
  const physical=[...h,...melds.flatMap(x=>x.tiles)];if(counts(physical).some(x=>x>4))return null;
  const red=physical.filter(isRed).length;
  h=h.map(baseTile);melds=normalizeMelds(melds);win=baseTile(win);
  const c=counts(h),all=[...h,...melds.flatMap(x=>x.tiles)],menzen=closed(melds),n=melds.length,round=ctx.roundWind??27,seat=ctx.seat??27,tsumo=!!ctx.tsumo;
  const baseYaku=[];
  if(ctx.riichi&&menzen)baseYaku.push(['リーチ',1]);
  if(ctx.ippatsu&&ctx.riichi&&menzen)baseYaku.push(['一発',1]);
  if(tsumo&&menzen)baseYaku.push(['門前清自摸和',1]);
  if(ctx.last)baseYaku.push([tsumo?'海底摸月':'河底撈魚',1]);
  if(ctx.rinshan&&tsumo)baseYaku.push(['嶺上開花',1]);
  if(all.every(t=>!terminal(t)))baseYaku.push(['タンヤオ',1]);
  let suits=uniq(all.filter(t=>t<27).map(t=>Math.floor(t/9)));
  if(suits.length===1){if(all.some(t=>t>=27))baseYaku.push(['混一色',menzen?3:2]);else baseYaku.push(['清一色',menzen?6:5]);}
  if(all.every(terminal))baseYaku.push(['混老頭',2]);
  let dora=(ctx.doras||[]).reduce((a,t)=>a+all.filter(x=>x===t).length,0),ura=(ctx.ura||[]).reduce((a,t)=>a+all.filter(x=>x===t).length,0);
  function finish(y,fu,yakuman=0){
    if(!y.length)return null;
    let han=y.reduce((a,x)=>a+x[1],0);
    if(!yakuman&&dora){y=[...y,['ドラ',dora]];han+=dora;} if(!yakuman&&ura){y=[...y,['裏ドラ',ura]];han+=ura;} if(!yakuman&&red){y=[...y,['赤ドラ',red]];han+=red;}
    let raw=fu*2**(han+2),base=yakuman?8000*yakuman:han>=13?8000:han>=11?6000:han>=8?4000:han>=6?3000:han>=5||raw>=2000?2000:raw;
    const dealer=seat===27,roundUp=x=>Math.ceil(x/100)*100;
    const ron=roundUp(base*(dealer?6:4)),tsumoDealer=roundUp(base*2),tsumoChild=roundUp(base*(dealer?2:1));
    return {yaku:y,han,fu,base,ron,tsumoDealer,tsumoChild,points:tsumo?(dealer?tsumoDealer*3:tsumoDealer+tsumoChild*2):ron,yakuman,limit:yakuman?'役満':han>=13?'数え役満':han>=11?'三倍満':han>=8?'倍満':han>=6?'跳満':base===2000?'満貫':''};
  }
  if(n===0&&orphan.every(t=>c[t])&&h.length===14&&h.every(terminal)&&h.every(t=>orphan.includes(t)))return finish([['国士無双',13]],0,1);
  let best=null;
  function consider(v){if(v&&(!best||v.points>best.points||v.points===best.points&&v.han>best.han))best=v;}
  if(n===0&&c.filter(x=>x===2).length===7)consider(all.every(t=>t>=27)?finish([['字一色',13]],0,1):finish([...baseYaku,['七対子',2]],25));
  for(let pair=0;pair<34;pair++)if(c[pair]>=2){
    c[pair]-=2;const forms=decompose(c,4-n);c[pair]+=2;
    for(let form of forms){
      const gs=[...form,...melds], seq=gs.filter(g=>g.type==='chi'),trip=gs.filter(g=>g.type!=='chi');
      let placements=[];
      if(pair===win)placements.push(-1);
      form.forEach((g,i)=>{if(g.tiles.includes(win))placements.push(i)});
      if(!placements.length)continue;
      for(let pos of placements){
        let y=[...baseYaku],yak=[];
        const w=pos<0?'pair':form[pos].type==='chi'?(win===form[pos].tiles[1]?'closed':(form[pos].tiles[0]%9===0&&win%9===2)||(form[pos].tiles[0]%9===6&&win%9===6)?'edge':'two-sided'):'trip';
        const valuePair=pair>=31||pair===seat||pair===round;
        const concealed=trip.filter(g=>g.closed&&(tsumo||g!==form[pos])).length;
        if(trip.filter(g=>g.tiles[0]>=31).length===3)yak.push('大三元');
        if(trip.filter(g=>g.tiles[0]>=27&&g.tiles[0]<=30).length===4)yak.push('大四喜');
        if(trip.filter(g=>g.tiles[0]>=27&&g.tiles[0]<=30).length===3&&pair>=27&&pair<=30)yak.push('小四喜');
        if(concealed===4)yak.push('四暗刻');
        if(all.every(t=>t>=27))yak.push('字一色');
        if(all.every(t=>t<27&&terminal(t)))yak.push('清老頭');
        if(gs.every(g=>g.type==='kan'))yak.push('四槓子');
        if(all.every(t=>[19,20,21,23,25,32].includes(t)))yak.push('緑一色');
        if(yak.length){consider(finish(yak.map(v=>[v,13]),0,yak.length));continue;}
        let pinfu=menzen&&seq.length===4&&!valuePair&&w==='two-sided';
        if(pinfu)y.push(['平和',1]);
        for(let g of trip){let t=g.tiles[0];if(t>=31)y.push([names[t]+'（役牌）',1]);if(t===seat)y.push(['自風 '+names[t],1]);if(t===round)y.push(['場風 '+names[t],1]);}
        if(trip.length===4)y.push(['対々和',2]);
        if(concealed===3)y.push(['三暗刻',2]);
        if(gs.filter(g=>g.type==='kan').length===3)y.push(['三槓子',2]);
        if(trip.filter(g=>g.tiles[0]>=31).length===2&&pair>=31)y.push(['小三元',2]);
        if(menzen){const st=counts(seq.map(g=>g.tiles[0]));const p=st.reduce((a,x)=>a+Math.floor(x/2),0);if(p===2)y.push(['二盃口',3]);else if(p===1)y.push(['一盃口',1]);}
        for(let i=0;i<7;i++)if([i,i+9,i+18].every(t=>seq.some(g=>g.tiles[0]===t))){y.push(['三色同順',menzen?2:1]);break;}
        for(let i=0;i<9;i++)if([i,i+9,i+18].every(t=>trip.some(g=>g.tiles[0]===t))){y.push(['三色同刻',2]);break;}
        for(let i=0;i<3;i++)if([i*9,i*9+3,i*9+6].every(t=>seq.some(g=>g.tiles[0]===t))){y.push(['一気通貫',menzen?2:1]);break;}
        if(seq.length&&terminal(pair)&&gs.every(g=>g.tiles.some(terminal))){
          if(all.some(t=>t>=27))y.push(['混全帯么九',menzen?2:1]);else y.push(['純全帯么九',menzen?3:2]);
        }
        if(!y.length)continue;
        let fu=20;
        if(pinfu&&tsumo)fu=20;
        else{
          if(tsumo)fu+=2;else if(menzen)fu+=10;
          fu+=pair>=31?2:0;fu+=pair===seat?2:0;fu+=pair===round?2:0;
          if(['pair','closed','edge'].includes(w))fu+=2;
          for(let g of trip){
            let f=g.type==='kan'?8:2;
            if(g.closed&&(tsumo||g!==form[pos]))f*=2;
            if(terminal(g.tiles[0]))f*=2;
            fu+=f;
          }
          fu=Math.max(30,Math.ceil(fu/10)*10);
        }
        consider(finish(y,fu));
      }
    }
  }
  return best;
}
function goals(h,melds,ctx={}){
 h=h.map(baseTile);melds=normalizeMelds(melds);let result=[],c=counts(h),all=[...h,...melds.flatMap(g=>g.tiles)],menzen=closed(melds);
 const add=(name,desc,level)=>result.push({name,desc,level});
 if(menzen){const distance=shanten(h,melds.length);add('リーチ','鳴かずに手を進め、テンパイしたら宣言できます。',distance<=1?3:distance<=3?2:1);}
 const terminals=all.filter(terminal).length;
 if(melds.every(g=>g.tiles.every(t=>!terminal(t)))&&terminals<=5)add('タンヤオ',terminals?'1・9・字牌を手放し、2〜8だけにする。':'すべて2〜8の牌。この形を維持しよう。',terminals<=1?3:terminals<=3?2:1);
 for(let t of uniq([31,32,33,ctx.seat??27,ctx.roundWind??27]))if(c[t]>=2||melds.some(g=>g.type!=='chi'&&g.tiles[0]===t))add('役牌 '+names[t],'同じ牌を3枚そろえると1翻の役になる。',c[t]>=3||melds.some(g=>g.tiles[0]===t)?3:2);
 const forms=shantenForms(h,melds.length),pairCount=c.filter(x=>x>=2).length;
 const preferred=ctx.route?.kind;
 if(menzen&&melds.length===0&&pairCount>=4&&forms.chiitoi<=2&&(preferred==='chiitoi'||(!preferred&&forms.chiitoi<forms.standard)||(forms.chiitoi===0&&forms.standard>0)))add('七対子','対子が多く、通常手より有利な場合に検討。異なる7種類の対子をそろえる。',forms.chiitoi<=1?3:2);
 if(menzen&&melds.length===0&&preferred==='kokushi'&&forms.kokushi<=3)add('国士無双','1・9牌と字牌13種類を集める。',forms.kokushi<=1?3:2);
 for(let s=0;s<3;s++){let same=all.filter(t=>t>=27||Math.floor(t/9)===s).length;if(same>=all.length-4&&melds.every(g=>g.tiles.every(t=>t>=27||Math.floor(t/9)===s)))add(all.some(t=>t>=27)?'混一色':'清一色','1種類の数牌'+(all.some(t=>t>=27)?'と字牌':'だけ')+'でそろえる。',same>=all.length-2?2:1);}
 if(menzen&&all.filter(t=>t>=27).length<=3)add('平和','順番の3枚を4組、役牌以外のアタマ、両面待ちを目指す。',1);
 if(c.filter(x=>x>=3).length+melds.filter(g=>g.type!=='chi').length>=2&&melds.every(g=>g.type!=='chi'))add('対々和','同じ牌3枚の組を4組そろえる。',2);
 return result.sort((a,b)=>b.level-a.level);
}
// Explain the goal of the selected shape, without pretending the heuristic has
// optimized a particular yaku. Only count a value-honor pair if a third tile is live.
function coachTarget(h,melds,best,visible,ctx={}){
 const route=best?.route,quality=best?.quality,menzen=closed(melds),c=counts(h);
 if(ctx.riichi)return {title:'リーチ中・アガリ待ち',detail:'手を変えず、待ち牌をツモるかロンできるのを待ちます。'};
 if(quality&&!quality.total)return {title:'アガれる待ちを作る',detail:quality.shapeTotal?'形はテンパイですが、役のある待ちがないため、役が成立する形への変更を検討します。':'待ち牌が残っていないため、別の待ちに変えることを検討します。'};
 const safety=ctx.threat?' 相手のリーチに対する安全性も考慮しています。':'';
 if(route?.kind==='chiitoi')return {title:'七対子',detail:'異なる7種類の対子をそろえてアガリを目指す方針です。'+safety};
 if(route?.kind==='kokushi')return {title:'国士無双',detail:'13種類の1・9・字牌を集め、うち1種類を2枚そろえます。'+safety};
 const canAimRiichi=menzen&&(ctx.canRiichi||((ctx.score??25000)>=1000&&(ctx.live??70)>=4));
 if(quality?.total){
  const yaku=new Set();
  for(const w of quality.details.filter(d=>d.remain>0)){
   for(const tsumo of [false,true]){
    if(!(tsumo?w.tsumo:w.ron))continue;
    const win=score([...h,w.t],melds,w.t,{seat:ctx.seat,roundWind:ctx.roundWind,riichi:canAimRiichi,tsumo,doras:ctx.doras||[]});
    for(const [name] of win?.yaku||[])if(!/ドラ|一発/.test(name))yaku.add(name);
   }
  }
  const names=[...yaku];
  return {title:canAimRiichi?'リーチでアガリを目指す':names.slice(0,2).join('・')||'役のあるテンパイ',detail:'アガれる待ちを残す方針です。'+(names.length?' 成立し得る役：'+names.slice(0,4).join('・')+'（待ちや和了方法による）。':'')+safety};
 }
 const candidates=goals(h,melds,{...ctx,route}).filter(g=>{
  if(['リーチ','七対子','国士無双'].includes(g.name))return false;
  if(g.name.startsWith('役牌 ')){
   const t=names.indexOf(g.name.slice(3));
   return melds.some(m=>m.type!=='chi'&&baseTile(m.tiles[0])===t)||c[t]>=3||c[t]>=2&&(visible[t]||0)<4;
  }
  return g.level>=2;
 });
 if(canAimRiichi)return {title:'通常手 → リーチ',detail:'4面子＋1雀頭を作り、門前のままテンパイを目指します。'+(candidates.length?' '+candidates.slice(0,2).map(g=>g.name).join('・')+'も候補です。':'')+safety};
 if(candidates.length)return {title:candidates[0].name+' を目指す',detail:candidates[0].desc+(candidates.length>1?' '+candidates[1].name+'も候補です。':'')+safety};
 return {title:'役のある通常手',detail:menzen?'4面子＋1雀頭を整え、役が成立する形を目指します。':'鳴いているためリーチはできません。4面子＋1雀頭と、役牌・タンヤオなどの役が必要です。'+safety};
}
function shuffle(){let w=Array.from({length:136},(_,i)=>i>>2);redTypes.forEach((t,i)=>{w[t*4]=34+i;});for(let i=w.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[w[i],w[j]]=[w[j],w[i]];}return w;}
// Turn time rules: reserve is shared across decisions within one hand, per player.
const timeModes={bank:{base:5000,bank:20000,label:'5秒＋持ち時間20秒'},15:{base:15000,bank:0,label:'15秒'},30:{base:30000,bank:0,label:'30秒'},off:{base:0,bank:0,label:'制限なし'}};
const timeMode=(v,fallback='off')=>typeof v==='string'&&Object.hasOwn(timeModes,v)?v:fallback;
function resetClock(g,mode){g.timeMode=timeMode(mode,'off');g.timeBank=Array(4).fill(timeModes[g.timeMode].bank);g.clock=null;}
function startClock(g,i,now,kind){const rule=timeModes[timeMode(g.timeMode,'off')];g.clock=rule.base?{i,kind,base:rule.base,bank:g.timeBank[i],start:now,deadline:now+rule.base+g.timeBank[i]}:null;}
function stopClock(g,now){const c=g.clock;if(c){g.timeBank[c.i]=Math.max(0,c.bank-Math.max(0,now-c.start-c.base));g.clock=null;}}
function timeoutIndex(p){if(p.draw!==null)return p.h.length;for(let i=p.h.length-1;i>=0;i--)if(!isBanned(p.h[i],p.kuikae))return i;return -1;}
// A shared presentation phase is part of the match, not a client-only delay.
const effectDurations={deal:2800,chi:1500,pon:1500,kan:1650,riichi:1550,ron:2500,tsumo:2500};
function beginEffect(g,kind,i,details,now,resume){
 if(!Object.hasOwn(effectDurations,kind))throw Error('Unknown action effect');
 stopClock(g,now);
 const id=(g.effectSerial??0)+1;g.effectSerial=id;
 g.effect={id,kind,i,from:details.from??null,tile:details.tile??null,tiles:details.tiles??[],closed:!!details.closed,at:now,until:now+effectDurations[kind],resume};
 g.phase='effect';g.nextAt=g.effect.until;return g.effect;
}
const characters={
 ren:{portraitTile:9,name:'きじまる',animal:'ニホンキジ',country:'日本',flag:'jp',voice:'ren'},
 jack:{portraitTile:11,name:'メープル',animal:'ビーバー',country:'カナダ',flag:'ca',voice:'kansai'},
 amara:{portraitTile:0,name:'イーグル',animal:'ハクトウワシ',country:'アメリカ',flag:'us',voice:'eagle',fallbackVoice:'amara',fallbackRate:.95},
 meilin:{portraitTile:33,name:'ぱんぱん',animal:'ジャイアントパンダ',country:'中国',flag:'cn',voice:'meilin'},
 priya:{portraitTile:21,name:'トララ',animal:'ベンガルトラ',country:'インド',flag:'in',voice:'priya',fallbackVoice:'amara',fallbackRate:1.08},
 lukas:{portraitTile:27,name:'ユニベル',animal:'ユニコーン',country:'スコットランド',flag:'gb-sct',voice:'unicorn',fallbackVoice:'amara',fallbackRate:1.18},
 mateo:{portraitTile:4,name:'レオ',animal:'ライオン',country:'イギリス',flag:'gb',voice:'lion',fallbackVoice:'kansai',fallbackRate:.92},
 isla:{portraitTile:14,name:'キウィン',animal:'キーウィ',country:'ニュージーランド',flag:'nz',voice:'kiwi',fallbackVoice:'amara',fallbackRate:1.22}
};
const characterIds=Object.keys(characters);
// Profile icons are independent of the chosen match character.
const avatarExpressions={ren:'hello',jack:'happy',amara:'angry',meilin:'hello',priya:'happy',lukas:'happy',mateo:'hello',isla:'sulk'};
const avatars=Object.fromEntries(characterIds.map(id=>[id,{icon:'',label:characters[id].name,expression:avatarExpressions[id]}]));
const legacyAvatars={name:'ren',dog:'jack',cat:'priya',fox:'lukas',panda:'meilin',rabbit:'lukas',owl:'amara',dragon:'mateo',penguin:'isla',tile:'ren'};
const validAvatar=v=>typeof v==='string'&&(Object.hasOwn(avatars,v)||Object.hasOwn(legacyAvatars,v));
const avatarId=v=>validAvatar(v)?(Object.hasOwn(avatars,v)?v:legacyAvatars[v]):'ren';
const badgeYaku=['リーチ','一発','門前清自摸和','タンヤオ','平和','役牌','一盃口','二盃口','七対子','三色同順','三色同刻','一気通貫','対々和','三暗刻','三槓子','小三元','混全帯么九','純全帯么九','混老頭','混一色','清一色','海底摸月','河底撈魚','嶺上開花','国士無双','四暗刻','大三元','小四喜','大四喜','字一色','清老頭','四槓子','緑一色'];
function achievedYaku(score){return [...new Set((score?.yaku||[]).map(([n])=>/役牌|^自風 |^場風 /.test(n)?'役牌':n).filter(n=>badgeYaku.includes(n)))];}
const characterId=(v,i=0)=>typeof v==='string'&&Object.hasOwn(characters,v)?v:characterIds[((i%4)+4)%4];
const validCharacter=v=>typeof v==='string'&&characterIds.includes(v);
function assignCharacters(previous=[],chosen=[]){
 // Human selections are honored even if two friends choose the same animal.
 // CPUs (and legacy clients without a preference) use different unused animals.
 const cast=Array.from({length:4},(_,i)=>validCharacter(chosen[i])?chosen[i]:null);
 const unused=characterIds.filter(id=>!cast.includes(id));
 for(let i=unused.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[unused[i],unused[j]]=[unused[j],unused[i]];}
 for(let i=0;i<4;i++)if(!cast[i]){
  const j=unused.findIndex(id=>id!==previous[i]);
  cast[i]=unused.splice(j<0?0:j,1)[0];
 }
 return cast;
}
// Final standings use the original East/South/West/North starting-seat order
// as the tie-break. This keeps every player's online result consistent.
function finalStandings(players,pool=0,seatOffset=0){
 const order=players.map((p,i)=>({i,score:p.score,seat:(i+seatOffset+4)%4})).sort((a,b)=>b.score-a.score||a.seat-b.seat);
 if(order.length&&pool>0)order[0].score+=pool*1000;
 return order;
}
function newMatchStats(){return {rounds:0,lastHand:0,wins:[0,0,0,0],tsumos:[0,0,0,0],dealIns:[0,0,0,0],yaku:[[],[],[],[]]};}
function trackMatchRound(g){
 const s=g.matchStats,e=g.ended;
 // Old in-progress rooms without a counter remain unknown, never deceptively zero.
 if(!s||!e||!Number.isInteger(g.hands)||g.hands<=s.lastHand)return;
 s.lastHand=g.hands;s.rounds++;
 if(!e.draw){s.yaku??=[[],[],[],[]];s.yaku[e.winner]=[...new Set([...s.yaku[e.winner],...achievedYaku(e.score)])];s.wins[e.winner]++;if(e.from===null)s.tsumos[e.winner]++;else if(Number.isInteger(e.from))s.dealIns[e.from]++;}
}
function personalMatchStats(g,i){
 const s=g.matchStats;
 return s&&s.rounds===g.hands?{rounds:s.rounds,wins:s.wins[i],tsumos:s.tsumos[i],dealIns:s.dealIns[i],yaku:s.yaku?.[i]||[]}:null;
}
root.MJ={shouldAutoTsumogiri,finalStandings,newMatchStats,trackMatchRound,personalMatchStats,effectDurations,beginEffect,characters,characterIds,characterId,validCharacter,assignCharacters,avatars,avatarId,validAvatar,badgeYaku,achievedYaku,timeModes,timeMode,resetClock,startClock,stopClock,timeoutIndex,names,short,orphan,isRed,baseTile,validTile,isBanned,tileChoices,callBans,callChoices,terminal,counts,uniq,sort,closed,shanten,shantenForms,chooseRoute,routeLabels,honorHan,improvements,waitTiles,waitQuality,doraNext,danger,rank,coachRank,score,goals,coachTarget,shuffle};
})(typeof window!=='undefined'?window:globalThis);
