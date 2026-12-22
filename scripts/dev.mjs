import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {DB} from './local-db.mjs';
execFileSync(process.execPath,['scripts/build.mjs']);
const {default:worker}=await import('../dist/server/index.js');
let port=Number(process.env.PORT||process.env.SITES_PREVIEW_PORT||4173);
const idx=process.argv.indexOf('--port');if(idx>=0&&process.argv[idx+1])port=Number(process.argv[idx+1]);
createServer(async(req,res)=>{
 try{
 let body; if(req.method!=='GET'&&req.method!=='HEAD'){let bufs=[];for await(const c of req)bufs.push(c);body=Buffer.concat(bufs);}
 const response=await worker.fetch(new Request('http://localhost:'+port+req.url,{method:req.method,headers:req.headers,body}),{DB});
 res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){res.writeHead(500);res.end('Preview error: '+e.message);}
}).listen(port,'0.0.0.0',()=>console.log('Mahjong preview listening on '+port));
