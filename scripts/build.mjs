import fs from 'node:fs';
const read=p=>fs.readFileSync(p,'utf8');
fs.mkdirSync('dist/server',{recursive:true});fs.mkdirSync('dist/.openai',{recursive:true});
const assets=Object.fromEntries(['index.html','style.css','engine.js','voice.js','records.js','music.js','game.js'].map(n=>[n,read('web/'+n)]));
const portraits=Object.fromEntries(fs.readdirSync("web/characters").filter(n=>/\.(webp|png)$/.test(n)).map(n=>["characters/"+n,fs.readFileSync("web/characters/"+n).toString("base64")]));
const voices=Object.fromEntries(fs.readdirSync('web/audio').filter(n=>n.endsWith('.mp3')).map(n=>['audio/'+n,fs.readFileSync('web/audio/'+n).toString('base64')]));
const music=Object.fromEntries(fs.readdirSync('web/music').filter(n=>n.endsWith('.bgm')).map(n=>['music/'+n,fs.readFileSync('web/music/'+n).toString('base64')]));
fs.writeFileSync('dist/server/index.js',read('web/engine.js')+'\nconst ASSETS='+JSON.stringify(assets)+';\nconst AUDIO_ASSETS='+JSON.stringify(voices)+';\nconst BGM_ASSETS='+JSON.stringify(music)+';\nconst IMAGE_ASSETS='+JSON.stringify(portraits)+';\n'+read('worker/machine.js')+'\n'+read('worker/social.js')+'\n'+read('worker/api.js'));
fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
