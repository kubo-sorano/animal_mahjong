/* HTTP room service. The DB is the sole authority. Mutations use compare-and-swap. */
const RESP_HEADERS={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:RESP_HEADERS});
const err=(message,status=400)=>json({error:message},status);
const codeAlphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>codeAlphabet[b%codeAlphabet.length]).join('');
const makeToken=()=>crypto.randomUUID()+crypto.randomUUID();
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('');
const nameFrom=x=>typeof x==='string'?x.trim().replace(/[\x00-\x1f\x7f]/g,'').slice(0,18):'';
const expiry=3*24*60*60*1000;
async function readRoom(db,code){
 const row=await db.prepare('SELECT rev, updated, state FROM rooms WHERE code = ?').bind(code).first();
 if(!row||Date.now()-row.updated>expiry)return null;
 return {rev:row.rev,state:JSON.parse(row.state)};
}
async function saveRoom(db,code,rev,state){
 let res=await db.prepare('UPDATE rooms SET rev = rev + 1, updated = ?, state = ? WHERE code = ? AND rev = ?').bind(Date.now(),JSON.stringify(state),code,rev).run();
 return res.meta.changes===1;
}
function view(r,seat,rev,code){return publicView(r,seat,rev,code)}
function removeMember(r,j,now){
 r.members[j]=null;
 if(r.game&&r.status==='game'){
  r.game.players[j].name=cpuNames[j]+'（代打）';
  if(r.game.clock?.i===j)M.stopClock(r.game,now);
  if(r.game.turn===j&&r.game.phase==='turn')r.game.nextAt=now;
 }
 if(r.host===j)r.host=r.members.findIndex(Boolean);
 if(r.host<0){r.status='closed';r.game=null;}
}
async function route(req,env){
 const url=new URL(req.url),path=url.pathname,db=env.DB;
 if(!db)return err('オンライン対戦用のデータベースに接続できません。',503);
 if(req.method!=='POST'&&req.method!=='GET')return err('許可されていない操作です。',405);
 let a={};if(req.method==='POST'){try{const raw=await req.text();if(raw.length>5000)return err('入力が長すぎます。',413);a=JSON.parse(raw);if(!a||typeof a!=='object'||Array.isArray(a))return err('入力形式が違います。');}catch{return err('入力形式が違います。');}}
 if(path==='/api/profile'||path.startsWith('/api/profile/'))return socialRoute(req,db,path,a);
 if(path==='/api/rooms'&&req.method==='POST'){
  let name=nameFrom(a.name);if(!name)return err('ニックネームを入力してください。');
  let token=makeToken(),hash=await digest(token),profile=await profileAuth(req,db),state={members:[{name,hash,avatar:M.avatarId(a.avatar),...(M.validCharacter(a.lastCharacter)?{lastCharacter:a.lastCharacter}:{}),...(M.validCharacter(a.character)?{character:a.character}:{}),...(profile?{profileCode:profile.code}:{})},null,null,null],host:0,status:'lobby',difficulty:['easy','normal','hard'].includes(a.difficulty)?a.difficulty:'normal',timeMode:M.timeMode(a.timeMode),game:null};
  for(let k=0;k<4;k++){let code=makeCode();let res=await db.prepare('INSERT OR IGNORE INTO rooms (code,rev,updated,state) VALUES (?,0,?,?)').bind(code,Date.now(),JSON.stringify(state)).run();if(res.meta.changes===1){if(Math.random()<.08)await db.prepare('DELETE FROM rooms WHERE updated < ?').bind(Date.now()-expiry).run();return json({token,...view(state,0,0,code)},201);}}
  return err('ルームの作成に失敗しました。もう一度お試しください。',503);
 }
 const match=path.match(/^\/api\/rooms\/([A-Z2-9]{8})\/(join|state|action|emote)$/);if(!match)return err('見つかりません。',404);
 const code=match[1],op=match[2];if((op==='state'&&req.method!=='GET')||(op!=='state'&&req.method!=='POST'))return err('許可されていない操作です。',405);
 const now=Date.now();
 if(op==='join'){
  const name=nameFrom(a.name);if(!name)return err('ニックネームを入力してください。');const token=makeToken(),hash=await digest(token),profile=await profileAuth(req,db);
  for(let k=0;k<4;k++){let row=await readRoom(db,code);if(!row)return err('ルームが見つかりません（コードをご確認ください）。',404);let r=row.state;if(r.status!=='lobby')return err('対局が開始済みです。次の対局で参加してください。',409);
   if(profile&&r.members.some(m=>m?.profileCode===profile.code))return err('このプロフィールはすでにルームに参加しています。',409);
   let i=r.members.findIndex(x=>x===null);if(i<0)return err('ルームは満員です。',409);
   r.members[i]={name,hash,avatar:M.avatarId(a.avatar),...(M.validCharacter(a.lastCharacter)?{lastCharacter:a.lastCharacter}:{}),...(M.validCharacter(a.character)?{character:a.character}:{}),...(profile?{profileCode:profile.code}:{})};if(await saveRoom(db,code,row.rev,r))return json({token,...view(r,i,row.rev+1,code)});
  }return err('ルームの状態が変わりました。もう一度お試しください。',409);
 }
 let token=req.headers.get('x-mahjong-session')||'';if(token.length>100||token.length<32)return err('ルームに入り直してください。',401);
 let hash=await digest(token);
 for(let attempt=0;attempt<4;attempt++){
  let row=await readRoom(db,code);if(!row)return err('ルームの有効期限が切れたか、見つかりません。',404);let r=row.state,i=r.members.findIndex(x=>x?.hash===hash);
  if(i<0)return err('ルームへの参加権限がありません。',403);
  if(op==='emote')return sendStamp(db,code,r,i,a.kind,now);
  if(op==='state'){
   // A single CPU/river transition per request makes CPU moves visible to all browsers.
   if(!step(r,now))return json({...view(r,i,row.rev,code),...(r.status==='game'?{emotes:await roomStamps(db,code,now,r)}:{})});
   if(await saveRoom(db,code,row.rev,r))return json({...view(r,i,row.rev+1,code),...(r.status==='game'?{emotes:await roomStamps(db,code,now,r)}:{})});
   continue;
  }
  // Profile metadata belongs only to the authenticated member. It is independent of turn revision.
  if(a.type==='avatar'){
   if(typeof a.avatar!=='string'||!M.validAvatar(a.avatar))return err('アイコンを選び直してください。');
   if(r.members[i].avatar===a.avatar)return json(view(r,i,row.rev,code));
   r.members[i].avatar=M.avatarId(a.avatar);
   if(await saveRoom(db,code,row.rev,r))return json(view(r,i,row.rev+1,code));
   continue;
  }
  // Match-character changes are allowed only in the lobby and only on your own seat.
  if(a.type==='character'){
   if(!M.validCharacter(a.character))return err('キャラクターを選び直してください。');
   if(r.status!=='lobby')return err('キャラクターは対局開始前に変更してください。',409);
   if(r.members[i].character===a.character)return json(view(r,i,row.rev,code));
   r.members[i].character=a.character;
   if(await saveRoom(db,code,row.rev,r))return json(view(r,i,row.rev+1,code));
   continue;
  }
  // Leaving acts on the authenticated seat, not the last observed turn revision.
  // It must work even if another player discarded or a clock expired meanwhile.
  if(a.type==='leave'){
   removeMember(r,i,now);
   if(await saveRoom(db,code,row.rev,r))return json({left:true});
   continue;
  }
  // Deadline is enforced on the server even if a client submits a late action before polling.
  if(expireClock(r,now)){
   if(await saveRoom(db,code,row.rev,r))return json({error:'制限時間を過ぎました。',view:view(r,i,row.rev+1,code)},409);
   continue;
  }
  if(a.rev!==row.rev)return json({error:'対局の状態が更新されました。もう一度操作してください。',view:view(r,i,row.rev,code)},409);
  let good=false;
  if(a.type==='start'&&r.status==='lobby'&&r.host===i){createGame(r,now);good=true;}
  else if(a.type==='timeMode'&&r.status==='lobby'&&r.host===i&&M.timeMode(a.timeMode,'invalid')!=='invalid'){r.timeMode=a.timeMode;good=true;}
  else if(a.type==='lobby'&&r.status==='finished'&&r.host===i){r.status='lobby';r.game=null;good=true;}
  else if(a.type==='replace'&&r.host===i&&Number.isInteger(a.seat)&&a.seat>=0&&a.seat<4&&a.seat!==i&&r.members[a.seat]){
   removeMember(r,a.seat,now);good=true;
  }else good=applyGame(r,i,a,now);
  if(!good)return json({error:'今はその操作を行えません。',view:view(r,i,row.rev,code)},409);
  if(await saveRoom(db,code,row.rev,r))return json(view(r,i,row.rev+1,code));
  // No replay of user actions after a competing update.
  let fresh=await readRoom(db,code);if(!fresh)return err('ルームは終了しました。',404);
  let j=fresh.state.members.findIndex(x=>x?.hash===hash);if(j<0)return err('ルームを退出しました。',403);
  return json({error:'対局の状態が更新されました。もう一度操作してください。',view:view(fresh.state,j,fresh.rev,code)},409);
 }
 return err('通信が混み合っています。少し待って再試行してください。',503);
}
export default {
 async fetch(req,env){
  const u=new URL(req.url);
  if(u.pathname.startsWith('/api/')){try{return await route(req,env);}catch(e){console.error('Mahjong API request failed:',e?.message||'unknown');return err('オンライン対戦の通信エラーです。再試行してください。',500);}}
  const name=u.pathname==='/'?'index.html':u.pathname.slice(1);
  if(Object.hasOwn(IMAGE_ASSETS,name)){
   const bytes=Uint8Array.from(atob(IMAGE_ASSETS[name]),c=>c.charCodeAt(0));
   return new Response(req.method==='HEAD'?null:bytes,{headers:{'content-type':name.endsWith('.png')?'image/png':'image/webp','content-length':String(bytes.length),'cache-control':'public, max-age=3600','x-content-type-options':'nosniff'}});
  }
  if(Object.hasOwn(BGM_ASSETS,name)){
   const bytes=Uint8Array.from(atob(BGM_ASSETS[name]),c=>c.charCodeAt(0));
   return new Response(req.method==='HEAD'?null:bytes,{headers:{'content-type':'application/octet-stream','content-length':String(bytes.length),'cache-control':'public, max-age=86400','x-content-type-options':'nosniff'}});
  }
  if(Object.hasOwn(AUDIO_ASSETS,name)){
   const bytes=Uint8Array.from(atob(AUDIO_ASSETS[name]),c=>c.charCodeAt(0));
   return new Response(req.method==='HEAD'?null:bytes,{headers:{'content-type':'audio/mpeg','content-length':String(bytes.length),'cache-control':'public, max-age=86400','x-content-type-options':'nosniff'}});
  }
  const asset=Object.hasOwn(ASSETS,name)?ASSETS[name]:null;
  if(!asset)return new Response('Not found',{status:404});
  const types={'index.html':'text/html; charset=utf-8','style.css':'text/css; charset=utf-8','engine.js':'application/javascript; charset=utf-8','voice.js':'application/javascript; charset=utf-8','records.js':'application/javascript; charset=utf-8','game.js':'application/javascript; charset=utf-8','music.js':'application/javascript; charset=utf-8'};
  return new Response(asset,{headers:{'content-type':types[name]||'text/plain','cache-control':'no-cache','x-content-type-options':'nosniff'}});
 }
};
