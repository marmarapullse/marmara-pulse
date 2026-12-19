'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),net=require('node:net'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),http=require('node:http');
async function freePort(){const s=net.createServer();await new Promise((r,j)=>s.once('error',j).listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
function get(url,headers={}){return new Promise((resolve,reject)=>http.get(url,{headers},res=>{const a=[];res.on('data',x=>a.push(x));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(a)}));}).on('error',reject));}
test('server serves new app shell, JavaScript, CSS, compressed files, config and SSE',{timeout:20000},async t=>{
 const port=await freePort(),child=spawn(process.execPath,[path.join(__dirname,'server.js')],{cwd:__dirname,env:{...process.env,PORT:String(port),MARMARA_TEST_MODE:'1',GOOGLE_CLIENT_ID:'test-client-id.apps.googleusercontent.com'},stdio:['ignore','ignore','pipe']});
 t.after(()=>{if(child.exitCode===null)child.kill('SIGTERM');});const base='http://127.0.0.1:'+port,until=Date.now()+8000;
 for(;;){try{if((await get(base+'/health')).status===200)break;}catch{}if(Date.now()>until)throw Error('server did not start');await new Promise(r=>setTimeout(r,100));}
 const html=fs.readFileSync(path.join(__dirname,'index.html')),gz=await get(base+'/',{'Accept-Encoding':'gzip'});assert.equal(gz.status,200);assert.equal(gz.headers['content-encoding'],'gzip');assert.deepEqual(zlib.gunzipSync(gz.body),html);
 const br=await get(base+'/',{'Accept-Encoding':'br, gzip'});assert.equal(br.headers['content-encoding'],'br');assert.deepEqual(zlib.brotliDecompressSync(br.body),html);
 assert.equal((await get(base+'/',{'If-None-Match':gz.headers.etag})).status,304);
 const app=await get(base+'/app.js?v=1');assert.equal(app.status,200);assert.match(app.headers['content-type'],/javascript/);assert.ok(app.body.toString().includes("new EventSource('/stream')"));
 const css=await get(base+'/app.css?v=1');assert.equal(css.status,200);assert.ok(css.headers['content-type'].includes('text/css'));
 const sw=await get(base+'/sw.js');assert.equal(sw.status,200);assert.equal(sw.headers['service-worker-allowed'],'/');assert.ok(sw.body.toString().includes('marmara-pulse-shell-v22'));
 const cfg=JSON.parse((await get(base+'/config')).body.toString());assert.equal(cfg.googleClientId,'test-client-id.apps.googleusercontent.com');
 const station=JSON.parse((await get(base+'/station-health')).body.toString());assert.equal(station.dataIngestion,false);
 const sse=await new Promise((resolve,reject)=>{const req=http.get(base+'/stream',res=>{let b='';res.setEncoding('utf8');res.on('data',c=>{b+=c;if(b.includes('event: snapshot')&&b.includes('event: status')){req.destroy();resolve({headers:res.headers,body:b});}});});req.on('error',e=>{if(e.code!=='ECONNRESET')reject(e);});setTimeout(()=>reject(Error('SSE timeout')),5000);});
 assert.equal(sse.headers['x-accel-buffering'],'no');assert.ok(sse.headers['content-type'].includes('text/event-stream'));assert.ok(sse.body.startsWith('retry: 3000'));
});
