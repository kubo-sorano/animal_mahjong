/* Device speech adapter for the seven fixed mahjong callouts. No personal text is spoken. */
(function(root){
'use strict';
const phrases={
 on:{ron:'Ron!',chance:'Ron chance!',tsumo:'Tsoo moh!',riichi:'Ree chee!',pon:'Pohn!',chi:'Chee!',kan:'Kahn!'},
 kansai:{ron:'Ron ya deh!',chance:'Ron deh kee roo deh!',tsumo:'Tsoo motta deh!',riichi:'Ree chee ya deh!',pon:'Pohn soo roo deh!',chi:'Chee soo roo deh!',kan:'Kahn ya deh!'},
 ren:{ron:'ロン！',chance:'ロンのチャンス！',tsumo:'ツモ！',riichi:'リーチ！',pon:'ポン！',chi:'チー！',kan:'カン！'},
 amara:{ron:'Ron!',chance:'Ron chance!',tsumo:'Tsoo moh!',riichi:'Ree chee!',pon:'Pohn!',chi:'Chee!',kan:'Kahn!'},
 meilin:{ron:'Ron！',chance:'Ron 的机会！',tsumo:'自摸！',riichi:'立直！',pon:'碰！',chi:'吃！',kan:'杠！'},
 priya:{ron:'रॉन!',chance:'रॉन का मौका!',tsumo:'त्सुमो!',riichi:'रीची!',pon:'पोन!',chi:'ची!',kan:'कान!'},
 lukas:{ron:'Ron!',chance:'Ron möglich!',tsumo:'Tsumo!',riichi:'Riichi!',pon:'Pon!',chi:'Chi!',kan:'Kan!'},
 mateo:{ron:'¡Ron!',chance:'¡Puedes hacer Ron!',tsumo:'¡Tsumo!',riichi:'¡Riichi!',pon:'¡Pon!',chi:'¡Chi!',kan:'¡Kan!'},
 isla:{ron:'Ron!',chance:'Ron chance!',tsumo:'Tsumo!',riichi:'Riichi!',pon:'Pon!',chi:'Chi!',kan:'Kan!'},
 eagle:{ron:'Ron!',chance:'Ron chance!',tsumo:'Tsoo moh!',riichi:'Ree chee!',pon:'Pohn!',chi:'Chee!',kan:'Kahn!'},
 unicorn:{ron:'Ron!',chance:'A chance to call Ron!',tsumo:'Tsoo moh!',riichi:'Ree chee!',pon:'Pon!',chi:'Chee!',kan:'Kahn!'},
 lion:{ron:'Ron!',chance:'Ron chance!',tsumo:'Tsoo moh!',riichi:'Ree chee!',pon:'Pohn!',chi:'Chee!',kan:'Kahn!'},
 kiwi:{ron:'Ron!',chance:'Ron chance!',tsumo:'Tsoo moh!',riichi:'Ree chee!',pon:'Pohn!',chi:'Chee!',kan:'Kahn!'},
 jp:{ron:'ロン！',chance:'ロンのチャンス！',tsumo:'ツモ！',riichi:'リーチ！',pon:'ポン！',chi:'チー！',kan:'カン！'}
};
const mascotIds=['ren','jack','amara','meilin','priya','lukas','mateo','isla'];
const mascotMode=id=>'mascot-'+id;
for(const id of mascotIds)phrases[mascotMode(id)]=phrases.jp;
const language=mode=>mode.startsWith('mascot-')?'ja-JP':({jp:'ja-JP',ren:'ja-JP',meilin:'zh-CN',amara:'en-NG',priya:'hi-IN',lukas:'de-DE',mateo:'es-MX',isla:'fil-PH',eagle:'en-US',unicorn:'en-GB',lion:'en-GB',kiwi:'en-NZ'}[mode]||'en-US');
const naturalMode=mode=>typeof mode==='string'&&Object.hasOwn(phrases,mode);
// Web Speech does not expose gender. Recognize explicit male labels and known
// masculine voice names; when unsure use the dedicated male fallback clip.
const maleVoice=v=>/\b(?:male|alex|aaron|albert|arthur|andrew|brian|bruce|charlie|daniel|david|dave|eric|fred|guy|george|grant|henry|jacob|james|john|liam|lee|mark|matthew|michael|nathan|oliver|paul|peter|ralph|richard|ryan|sam|scott|steve|thomas|tom|william|terry|gordon|reed|eddy|rocko|junior|otoya|keita|takumi|ichiro|naoki|hattori|chikara|yunxi|yunyang|yunjian|yunjie|yunhao|yunfeng|kangkang|markus|stefan|hans|jorge|diego|juan|carlos|pablo|hector|henrik)\b|男性|男声|おとや|オトヤ|音也|一郎|啓太|健太|たくみ|匠|云希|云扬|雲希|雲揚/i.test(String(v.name||''));
const femaleVoice=v=>/\b(?:female|ava|allison|samantha|serena|moira|victoria|karen|zira|aria|jenny|michelle|emma|olivia|natasha|francisca|luciana|fernanda|maria|vitoria|bianca|raquel|ines|joana|catarina|xiaoxiao|xiaoyi|xiaohan|xiaomo|xiaorui|yaoyao|huihui|lili|jingjing|tingting|meijia|sinji|evelyn|amy|susan|jessica|jane|catherine|sara|sarah|kyoko|haruka|ayumi|nanami|mizuki|aoi|mayu|kazuha|lucy|susan|nana|ehi|aditi|raveena|kalpana|heera|sangeeta|sara|isabel)\b|女性|女声|きょうこ|キョウコ|京子|恭子|はるか|ななみ|晓晓|曉曉|婷婷|美佳|慧慧/i.test(String(v.name||''));
const gendered=mode=>['ren','kansai','amara','meilin','priya','lukas','mateo','isla'].includes(mode);
function matchGender(v,mode){
 if(!gendered(mode))return 1;
 const male=maleVoice(v),female=femaleVoice(v);
 if(male===female)return 0;
 return (['ren','kansai','lukas','mateo'].includes(mode)?male:female)?1:-1;
}
function priority(v,lang,mode){
 const name=String(v.name||'');
 const scottish=/scottish|scotland|\bfiona\b|\bmairi\b/i.test(name)||/^en[-_]GB[-_]SCT$/i.test(String(v.lang||''));
 return (/natural|neural|premium|enhanced|高品質|拡張|高质量/i.test(name)?160:0)
  + (/google|siri|ava|allison|samantha|daniel|kyoko|otoya|nanami|keita/i.test(name)?40:0)
  + (matchGender(v,mode)===1?60:0)
  +(v.lang?.toLowerCase().replace('_','-')===lang.toLowerCase()?20:0)
  +(mode==='unicorn'&&scottish?350:0)-(mode==='lion'&&scottish?60:0)
  +(v.default?3:0)+(v.localService?2:0);
}
const delivery={
 ren:{rate:1.00,pitch:1.00},
 kansai:{rate:1.05,pitch:.88},
 amara:{rate:.99,pitch:.94},
 meilin:{rate:1.03,pitch:1.08},
 priya:{rate:1.06,pitch:1.05},lukas:{rate:.95,pitch:.89},mateo:{rate:1.07,pitch:1.02},isla:{rate:1.02,pitch:1.12},
 eagle:{rate:.99,pitch:1.03},unicorn:{rate:1.04,pitch:1.18},lion:{rate:.93,pitch:.91},kiwi:{rate:1.07,pitch:1.22},
 on:{rate:1.01,pitch:1},
 jp:{rate:1.00,pitch:1}
};
// If an optional device voice is used, retain each mascot's distinct rhythm.
Object.assign(delivery,{
 'mascot-ren':{rate:1.06,pitch:1.24}, 'mascot-jack':{rate:.96,pitch:1.12},
 'mascot-amara':{rate:1.10,pitch:1.17}, 'mascot-meilin':{rate:.94,pitch:1.35},
 'mascot-priya':{rate:1.14,pitch:1.29}, 'mascot-lukas':{rate:.92,pitch:1.42},
 'mascot-mateo':{rate:.92,pitch:1.08}, 'mascot-isla':{rate:1.16,pitch:1.50}
});
const emphasis={
 ron:{rate:.96,pitch:.08},tsumo:{rate:.96,pitch:.06},
 riichi:{rate:1,pitch:.035},pon:{rate:1.07,pitch:0},
 chi:{rate:1.08,pitch:.025},kan:{rate:1.03,pitch:-.02},
 chance:{rate:1.0,pitch:0}
};
function create(synth,Utterance){
 let active=null,generation=0;
 function all(){
  try{return synth&&typeof Utterance==='function'?Array.from(synth.getVoices()||[]):[];}catch{return [];}
 }
 function voices(mode){
  if(!naturalMode(mode))return [];
  const lang=language(mode);
  const compatible=all().filter(v=>(String(v.lang).toLowerCase().split(/[-_]/)[0]===lang.toLowerCase().split('-')[0]||(mode==='isla'&&/^(?:tl|en)[-_]PH$/i.test(v.lang)))&&matchGender(v,mode)>=0)
    .sort((a,b)=>priority(b,lang,mode)-priority(a,lang,mode)||String(a.name).localeCompare(String(b.name)));
  if(mode==='unicorn'){
   const scots=compatible.filter(v=>/scottish|scotland|\bfiona\b|\bmairi\b/i.test(String(v.name||''))||/^en[-_]GB[-_]SCT$/i.test(String(v.lang||'')));
   if(scots.length)return [...scots,...compatible.filter(v=>!scots.includes(v)&&/^en[-_]GB$/i.test(String(v.lang||'')))];
  }
  if(['eagle','unicorn','lion','kiwi'].includes(mode)){
   const exact=compatible.filter(v=>String(v.lang).replace('_','-').toLowerCase()===lang.toLowerCase());
   if(exact.length)return exact;
  }
  return compatible;
 }
 const key=v=>v.voiceURI||v.name;
 function cancel(){
  generation++;
  if(!active)return;
  const old=active;active=null;old.finish(false);old.done();
  try{synth.cancel();}catch{}
 }
 function waitForInventory(){
  if(all().length||!synth?.addEventListener)return Promise.resolve();
  return new Promise(resolve=>{
   let timer;
   const finish=()=>{clearTimeout(timer);synth.removeEventListener('voiceschanged',finish);resolve();};
   synth.addEventListener('voiceschanged',finish,{once:true});timer=setTimeout(finish,180);
   if(all().length)finish();
  });
 }
 async function play(kind,mode,volume,chosen='',timeout=900,onDone=()=>{}){
  if(!synth||typeof Utterance!=='function'||!naturalMode(mode)||!Object.hasOwn(phrases[mode],kind)||volume<=0)return false;
  cancel();const request=generation;
  if(!all().length)await waitForInventory();
  if(request!==generation)return false;
  const compatible=voices(mode),selected=compatible.find(v=>key(v)===chosen)||compatible[0];
  // Unknown gender labels can now use a suitable device voice rather than a robotic clip.
  // A clearly opposite-gender voice is still excluded automatically.
  if(!selected&&(gendered(mode)||all().length))return false;
  try{
   const utterance=new Utterance(phrases[mode][kind]);
   utterance.lang=selected?.lang||language(mode);if(selected)utterance.voice=selected;
   utterance.volume=Math.min(1,Math.max(0,volume/100));
   const base=delivery[mode],accent=emphasis[kind];
   utterance.rate=Math.round(base.rate*accent.rate*100)/100;
   utterance.pitch=Math.round((base.pitch+accent.pitch)*100)/100;
   return new Promise(resolve=>{
    let settled=false,completed=false,timer=null;
    const finish=ok=>{if(settled)return;settled=true;clearTimeout(timer);resolve(ok);};
    const done=()=>{if(completed)return;completed=true;try{onDone();}catch{}};
    const record={finish,utterance,done};active=record;
    utterance.onstart=()=>{if(active===record)finish(true);};
    utterance.onend=()=>{if(active===record){active=null;finish(true);done();}};
    utterance.onerror=()=>{if(active===record){active=null;finish(false);done();}};
    timer=setTimeout(()=>{
     if(active!==record)return;
     active=null;finish(false);done();try{synth.cancel();}catch{}
    },timeout);
    try{synth.speak(utterance);}catch{if(active===record)active=null;finish(false);done();}
   });
  }catch{return false;}
 }
 return {voices,play,cancel,key};
}
root.MJVoice={create,naturalMode,mascotMode};
})(typeof window==='undefined'?globalThis:window);
