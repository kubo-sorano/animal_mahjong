/* Optional browser-bound profile. Only accepted mutual friends can read aggregate stats. */
const stampKinds=Object.freeze({happy:'喜ぶ',sad:'悲しむ',angry:'怒り',sulk:'すねる',hello:'よろしく！',nice:'ナイス！',wow:'すごい！',thanks:'ありがとう！',sorry:'ごめん！',thinking:'考え中…',laugh:'笑った！'});
function profileCode(){return Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>codeAlphabet[b%codeAlphabet.length]).join('');}
const profileCodeValid=v=>typeof v==='string'&&/^[A-HJ-NP-Z2-9]{12}$/.test(v);
function cleanStats(raw){
 const out={};
 for(const mode of ['cpu','online']){
  const s=raw?.[mode];if(!s||!Array.isArray(s.ranks)||s.ranks.length!==4||!s.ranks.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000))return null;
  const count=s.ranks.reduce((a,b)=>a+b,0),r=s.rounds;
  if(!r||!['count','wins','tsumos','dealIns'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0&&r[k]<=count*1000)||r.tsumos>r.wins||r.wins+r.dealIns>r.count)return null;
  if(count&&(!Number.isInteger(s.bestScore)||Math.abs(s.bestScore)>1000000))return null;
  out[mode]={count,ranks:s.ranks,firstRate:count?s.ranks[0]/count:null,averageRank:count?s.ranks.reduce((a,b,i)=>a+b*(i+1),0)/count:null,bestScore:count?s.bestScore:null,rounds:{count:r.count,wins:r.wins,tsumos:r.tsumos,dealIns:r.dealIns}};
 }
 return out;
}
async function profileAuth(req,db){
 const token=req.headers.get('x-dojo-profile')||'';
 if(token.length<60||token.length>100)return null;
 return db.prepare('SELECT code,name,avatar,stats FROM dojo_profiles WHERE secret_hash=?').bind(await digest(token)).first();
}
function profilePublic(row,withStats=false){
 return {code:row.code,name:row.name,avatar:M.avatarId(row.avatar),...(withStats?{stats:JSON.parse(row.stats||'{}')}: {})};
}
async function profileList(db,me){
 const {results}=await db.prepare(
  'SELECT p.code,p.name,p.avatar,p.stats,f.sender,f.accepted FROM dojo_friends f JOIN dojo_profiles p ON p.code=CASE WHEN f.a=? THEN f.b ELSE f.a END WHERE f.a=? OR f.b=? ORDER BY f.updated DESC LIMIT 100'
 ).bind(me.code,me.code,me.code).all();
 return {profile:profilePublic(me,true),friends:results.map(p=>({...profilePublic(p,!!p.accepted),status:p.accepted?'friend':p.sender===me.code?'sent':'received'}))};
}
async function socialRoute(req,db,path,a){
 if(path==='/api/profile'&&req.method==='POST'){
  const name=nameFrom(a.name),stats=cleanStats(a.stats);if(!name||!stats)return err('名前と成績を確認してください。');
  const token=makeToken(),hash=await digest(token),now=Date.now();
  for(let i=0;i<4;i++){
   const code=profileCode(),r=await db.prepare('INSERT OR IGNORE INTO dojo_profiles(code,secret_hash,name,avatar,stats,updated) VALUES(?,?,?,?,?,?)').bind(code,hash,name,M.avatarId(a.avatar),JSON.stringify(stats),now).run();
   if(r.meta.changes===1)return json({token,profile:{code,name,avatar:M.avatarId(a.avatar),stats},friends:[]},201);
  }
  return err('フレンドプロフィールを作成できませんでした。',503);
 }
 const me=await profileAuth(req,db);if(!me)return err('このブラウザのフレンド登録が必要です。',401);
 if(path==='/api/profile'&&req.method==='GET')return json(await profileList(db,me));
 if(path==='/api/profile/invites')return inviteRoute(req,db,me,a);
 if(path==='/api/profile/sync'&&req.method==='POST'){
  const stats=cleanStats(a.stats),name=nameFrom(a.name)||me.name;if(!stats)return err('成績の形式が正しくありません。');
  const avatar=M.avatarId(a.avatar);
  await db.prepare('UPDATE dojo_profiles SET name=?,avatar=?,stats=?,updated=? WHERE code=?').bind(name,avatar,JSON.stringify(stats),Date.now(),me.code).run();
  return json({ok:true});
 }
 if(path==='/api/profile/friends'&&req.method==='POST'){
  const other=a.code;if(!profileCodeValid(other)||other===me.code)return err('相手のフレンドコードを確認してください。');
  const [x,y]=[me.code,other].sort(),now=Date.now();
  if(a.type==='request'){
   const target=await db.prepare('SELECT code FROM dojo_profiles WHERE code=?').bind(other).first();if(!target)return err('フレンドコードが見つかりません。',404);
   const count=await db.prepare('SELECT COUNT(*) AS n FROM dojo_friends WHERE a=? OR b=?').bind(me.code,me.code).first();
   if(count.n>=100)return err('フレンド・申請の上限です。',409);
   await db.prepare('INSERT OR IGNORE INTO dojo_friends(a,b,sender,accepted,updated) VALUES(?,?,?,0,?)').bind(x,y,me.code,now).run();
  }else if(a.type==='accept'){
   const r=await db.prepare('UPDATE dojo_friends SET accepted=1,updated=? WHERE a=? AND b=? AND sender=? AND accepted=0').bind(now,x,y,other).run();
   if(!r.meta.changes)return err('承認できる申請がありません。',409);
  }else if(a.type==='remove'){
   await db.prepare('DELETE FROM dojo_friends WHERE a=? AND b=?').bind(x,y).run();
  }else return err('操作を選び直してください。');
  return json(await profileList(db,me));
 }
 return err('見つかりません。',404);
}
async function roomStamps(db,code,now,r){
 const q=await db.prepare('SELECT id,seat,name,kind,at FROM dojo_emotes WHERE room=? AND at>=? ORDER BY at ASC LIMIT 24').bind(code,now-9000).all();
 return q.results.flatMap(e=>{const [kind,match,character]=e.kind.split('|');if(match&&match!==r?.game?.matchId)return [];return [{...e,kind,character:M.characterId(character||r?.game?.players?.[e.seat]?.character,e.seat)}];});
}
async function sendStamp(db,code,r,seat,kind,now){
 if(r.status!=='game'||typeof kind!=='string'||!Object.hasOwn(stampKinds,kind))return err('対局中のスタンプを選び直してください。');
 const id=crypto.randomUUID();
 // Separate table: stamps never change a room revision or interrupt a turn.
 const result=await db.prepare('INSERT INTO dojo_emotes(id,room,seat,name,kind,at) SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM dojo_emotes WHERE room=? AND seat=? AND at>?)').bind(id,code,seat,r.members[seat].name,[kind,r.game?.matchId||'',M.characterId(r.game?.players?.[seat]?.character,seat)].join('|'),now,code,seat,now-1800).run();
 if(!result.meta.changes)return err('少し待ってから送ってね。',429);
 await db.prepare('DELETE FROM dojo_emotes WHERE at<?').bind(now-60000).run();
 return json({emotes:await roomStamps(db,code,now,r),serverNow:now});
}

// A private invitation is visible only to the authenticated recipient, for ten minutes.
const inviteTTL=10*60*1000;
const roomCodeValid=v=>typeof v==='string'&&/^[A-HJ-NP-Z2-9]{8}$/.test(v);
async function areFriends(db,one,two){
 const [a,b]=[one,two].sort();
 return !!(await db.prepare('SELECT 1 AS ok FROM dojo_friends WHERE a=? AND b=? AND accepted=1').bind(a,b).first());
}
function inviteRoomValid(row,invite){
 return !!row&&row.state.status==='lobby'&&row.state.members.some(m=>m?.hash===invite.sender_hash)&&row.state.members.some(m=>m===null);
}
async function pendingInvites(db,me,now){
 const {results}=await db.prepare(
  'SELECT i.id,i.room,i.sender_hash,i.created,i.expires,p.name,p.avatar FROM dojo_invites i JOIN dojo_profiles p ON p.code=i.sender JOIN dojo_friends f ON f.accepted=1 AND ((f.a=i.sender AND f.b=i.recipient) OR (f.b=i.sender AND f.a=i.recipient)) WHERE i.recipient=? AND i.expires>? ORDER BY i.created DESC LIMIT 24'
 ).bind(me.code,now).all();
 const out=[];
 for(const inv of results){
  const row=await readRoom(db,inv.room);
  if(!inviteRoomValid(row,inv)||row.state.members.some(m=>m?.profileCode===me.code))continue;
  out.push({id:inv.id,name:inv.name,avatar:M.avatarId(inv.avatar),created:inv.created,expires:inv.expires,humans:row.state.members.filter(Boolean).length,timeMode:M.timeMode(row.state.timeMode)});
 }
 return out;
}
async function inviteRoute(req,db,me,a){
 const now=Date.now();
 if(req.method==='GET')return json({invites:await pendingInvites(db,me,now),serverNow:now});
 if(req.method!=='POST')return err('許可されていない操作です。',405);
 if(a.type==='send'){
  const other=a.code,code=a.room;
  if(!profileCodeValid(other)||other===me.code||!roomCodeValid(code))return err('フレンドとルームを確認してください。');
  if(!await areFriends(db,me.code,other))return err('承認済みのフレンドにのみ招待を送れます。',403);
  const token=req.headers.get('x-mahjong-session')||'';
  if(token.length<32||token.length>100)return err('ルームに入り直してください。',401);
  const hash=await digest(token),row=await readRoom(db,code);
  if(!row||!row.state.members.some(m=>m?.hash===hash))return err('このルームの参加者ではありません。',403);
  if(row.state.status!=='lobby'||!row.state.members.some(m=>m===null))return err('対局開始前の空席があるルームから招待してください。',409);
  if(row.state.members.some(m=>m?.profileCode===other))return err('そのフレンドはすでにルームに参加しています。',409);
  await db.prepare('DELETE FROM dojo_invites WHERE expires<=?').bind(now).run();
  const id=crypto.randomUUID();
  const result=await db.prepare('INSERT INTO dojo_invites(id,sender,recipient,room,sender_hash,created,expires) VALUES(?,?,?,?,?,?,?) ON CONFLICT(sender,recipient,room) DO UPDATE SET id=excluded.id,sender_hash=excluded.sender_hash,created=excluded.created,expires=excluded.expires WHERE dojo_invites.created<?').bind(id,me.code,other,code,hash,now,now+inviteTTL,now-10000).run();
  if(!result.meta.changes)return json({ok:true,already:true});
  return json({ok:true,expires:now+inviteTTL});
 }
 if(typeof a.id!=='string'||!/^[0-9a-f-]{36}$/i.test(a.id))return err('招待を選び直してください。');
 const inv=await db.prepare('SELECT * FROM dojo_invites WHERE id=? AND recipient=?').bind(a.id,me.code).first();
 if(!inv)return err('招待が見つかりません。',404);
 if(a.type==='decline'){await db.prepare('DELETE FROM dojo_invites WHERE id=? AND recipient=?').bind(a.id,me.code).run();return json({ok:true});}
 if(a.type!=='accept')return err('操作を選び直してください。');
 if(inv.expires<=now||!await areFriends(db,me.code,inv.sender))return err('招待の有効期限が切れたか、フレンドが解除されました。',409);
 const name=nameFrom(a.name)||me.name,avatar=M.avatarId(a.avatar??me.avatar),token=makeToken(),hash=await digest(token);
 for(let k=0;k<4;k++){
  const row=await readRoom(db,inv.room);
  if(!inviteRoomValid(row,inv))return err('ルームが満員、開始済み、または終了しています。',409);
  const r=row.state;if(r.members.some(m=>m?.profileCode===me.code))return err('すでにこのルームに参加しています。',409);
  const i=r.members.findIndex(m=>m===null);
  r.members[i]={name,hash,avatar,profileCode:me.code,...(M.validCharacter(a.lastCharacter)?{lastCharacter:a.lastCharacter}:{}),...(M.validCharacter(a.character)?{character:a.character}:{})};
  if(await saveRoom(db,inv.room,row.rev,r)){
   await db.prepare('DELETE FROM dojo_invites WHERE recipient=? AND room=?').bind(me.code,inv.room).run();
   return json({token,...view(r,i,row.rev+1,inv.room)});
  }
 }
 return err('ルームの状態が変わりました。もう一度お試しください。',409);
}
