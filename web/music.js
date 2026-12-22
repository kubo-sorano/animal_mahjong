((root)=>{
 'use strict';
 // Scene separation allows a normal-match track to be added later without changing the game engine.
 const tracks=Object.freeze({
  lobby:{title:'手作りスコーン',artist:'MATSU',source:'https://opentracks.com/bgm/detail/13089'},
  riichi:{title:'戦いの旅路を征く',artist:'MATSU',source:'https://opentracks.com/bgm/detail/12447'}
 });
 function scene(game,roomStatus){
  if(roomStatus==='finished')return 'off';
  if(roomStatus==='lobby'||!game)return 'lobby';
  if(game.phase==='ended'||game.ended||game.effect?.resume==='ended')return 'off';
  return game.players?.some(p=>p.riichi)?'riichi':'normal';
 }
 // Browser-compatible packaging: AES-GCM prevents casual direct audio extraction.
 // The browser necessarily has the decoding key; this is not DRM.
 const keyHex='5ff4bfc998f5d11dd04e9ffdd55fa3f608c3cd84c8c91695030e5af273195b0a';
 const keyBytes=Uint8Array.from(keyHex.match(/../g),s=>parseInt(s,16));
 async function unpack(bytes){
  if(bytes.byteLength<29)throw Error('Invalid BGM package');
  const data=new Uint8Array(bytes),key=await root.crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['decrypt']);
  return root.crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12)},key,data.subarray(12));
 }
 async function load(id,context){
  if(!Object.hasOwn(tracks,id))throw Error('Unknown BGM');
  const response=await root.fetch('/music/'+id+'.bgm');
  if(!response.ok)throw Error('BGM package not available');
  return context.decodeAudioData(await unpack(await response.arrayBuffer()));
 }
 root.MJBGM=Object.freeze({tracks,scene,unpack,load});
})(globalThis);
