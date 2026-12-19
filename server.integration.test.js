'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),net=require('node:net'),path=require('node:path'),WebSocket=require('ws');
async function freePort(){const s=net.createServer();await new Promise((r,j)=>s.once('error',j).listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
test('production server keeps station waveform intake paused until research validation is complete',{timeout:15000},async t=>{
 const port=await freePort(),child=spawn(process.execPath,[path.join(__dirname,'server.js')],{cwd:__dirname,env:{...process.env,PORT:String(port),MARMARA_TEST_MODE:'1'},stdio:['ignore','ignore','pipe']});
 t.after(()=>{if(child.exitCode===null)child.kill('SIGTERM');});const base='http://127.0.0.1:'+port,until=Date.now()+8000;
 for(;;){try{if((await fetch(base+'/health')).ok)break;}catch{}if(Date.now()>until)throw Error('server did not start');await new Promise(r=>setTimeout(r,100));}
 const health=await(await fetch(base+'/station-health')).json();assert.equal(health.dataIngestion,false);assert.equal(health.liveStream,false);assert.equal(health.mode,'disabled-by-product-decision');
 const ingest=await fetch(base+'/station-ingest',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});assert.equal(ingest.status,503);
 const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws/stations');const closeCode=await new Promise((resolve,reject)=>{ws.on('unexpected-response',(req,res)=>resolve(res.statusCode));ws.on('error',e=>{if(!String(e.message).includes('Unexpected server response'))reject(e);});setTimeout(()=>reject(Error('expected disabled websocket endpoint')),3000);});assert.equal(closeCode,410);
});
