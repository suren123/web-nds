const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {webcrypto,createHash}=require('node:crypto');
const root=require('node:path').resolve(__dirname,'../dist')+'/';
const scope='https://court.test'+(process.env.TEST_BASE||'/');
const manifestBytes=fs.readFileSync(root+'assets-manifest.json');
const manifest=JSON.parse(manifestBytes),version=manifest.version;
const absolute=p=>new URL(p,scope).href;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function harness(){
 const listeners={},cacheMap=new Map(),clientMessages=[];
 let network=true,badPath=null,skipCount=0,claimCount=0;
 const caches={
  async open(name){if(!cacheMap.has(name))cacheMap.set(name,new Map());const c=cacheMap.get(name);return {
   async match(r){return c.get(typeof r==='string'?r:r.url)?.clone();},
   async put(r,v){c.set(typeof r==='string'?r:r.url,v.clone());},
   async delete(r){return c.delete(typeof r==='string'?r:r.url);}
  };},
  async match(r){for(const c of cacheMap.values()){const v=c.get(typeof r==='string'?r:r.url);if(v)return v.clone();}},
  async keys(){return [...cacheMap.keys()];},async delete(k){return cacheMap.delete(k);}
 };
 const context={caches,crypto:webcrypto,URL,Request,Response,DataView,Promise,fetch:async r=>{
  if(!network)throw Error('offline');const url=new URL(typeof r==='string'?r:r.url),rel=url.pathname.slice(new URL(scope).pathname.length);
  const bytes=rel===badPath?Buffer.from('<html>temporary invalid response</html>'):fs.readFileSync(root+rel);
  const response=new Response(bytes);Object.defineProperty(response,'url',{value:url.href});return response;
 },self:{registration:{scope},location:{origin:new URL(scope).origin},clients:{claim:async()=>{claimCount++;},matchAll:async()=>[{url:scope,postMessage:v=>clientMessages.push(v)},{url:'https://elsewhere.test/unrelated/',postMessage:v=>{throw Error('unrelated client notified');}}]},skipWaiting:async()=>{skipCount++;},addEventListener:(t,fn)=>listeners[t]=fn}};
 vm.createContext(context);vm.runInContext(fs.readFileSync(root+'sw.js','utf8'),context);
 async function event(type,data={}){let pending;listeners[type]({...data,waitUntil:p=>pending=p});await pending;}
 async function status(repair=false){let value;await event('message',{data:{type:'status',repair},ports:[{postMessage:v=>value=v}]});return value;}
 async function fetchResponse(path,mode){let pending;listeners.fetch({request:{url:absolute(path),method:'GET',mode},respondWith:p=>pending=p});return pending;}
 return {cacheMap,clientMessages,event,status,fetchResponse,setNetwork:v=>network=v,setBadPath:v=>badPath=v,get skipCount(){return skipCount;},get claimCount(){return claimCount;},get cache(){return [...cacheMap.entries()].find(([k])=>k.startsWith('web-nds:'))?.[1];}};
}
(async()=>{
 assert.ok(manifest.assets.length>10);assert.ok(!manifest.assets.some(a=>a.path==='sw.js'||a.path==='assets-manifest.json'));
 for(const a of manifest.assets){assert.equal(a.url,a.path+'?v='+version);assert.equal(hash(fs.readFileSync(root+a.path)),a.sha256);}
 const h=harness();const oldURL=absolute('app.mjs?v=older-release');h.cacheMap.set('court-nds-offline-old',new Map([[oldURL,new Response('old-module')]]));
 await h.event('install');assert.equal(h.skipCount,0,'install must wait for safe activation');assert.equal(h.claimCount,0);
 assert.equal((await h.status()).ready,true);assert.equal((await h.status()).version,version);
 await h.event('activate');assert.equal(h.claimCount,1);assert.ok(h.cacheMap.has('court-nds-offline-old'));assert.equal(h.clientMessages[0].type,'VERSION_ACTIVATED');
 h.setNetwork(false);
 for(const route of ['', 'index.html','update.html?v=new-online-version']){const response=await h.fetchResponse(route,'navigate');assert.equal(response.status,200);assert.equal(response.headers.get('Cross-Origin-Opener-Policy'),'same-origin');assert.equal(response.headers.get('Cross-Origin-Embedder-Policy'),'require-corp');assert.match(await response.text(),/Web Arcade/);}
 for(const a of manifest.assets){const response=await h.fetchResponse(a.url);assert.equal(response.status,200);assert.equal(hash(Buffer.from(await response.arrayBuffer())),a.sha256);}
 assert.equal(await(await h.fetchResponse('app.mjs?v=older-release')).text(),'old-module','old clients keep exact old assets');
 assert.equal((await h.fetchResponse('emulator.mjs?v=uncached-old-release')).status,503,'never substitute current network bytes for an old-version URL');
 assert.equal(await h.fetchResponse('https://elsewhere.test/auth'),undefined);if(new URL(scope).pathname!=='/')assert.equal(await h.fetchResponse('https://court.test/outside-scope/file'),undefined);
 // Presence alone is insufficient: a same-origin HTTP 200 HTML body cannot pass as WASM.
 const wasm=manifest.assets.find(a=>a.path==='core/nds.wasm'),wasmURL=absolute(wasm.url);
 h.cache.set(wasmURL,new Response('<html>damaged cache</html>'));assert.equal((await h.status()).ready,false);assert.equal(h.cache.has(wasmURL),false);
 assert.equal((await h.fetchResponse(wasm.url)).status,503);
 h.setNetwork(true);h.setBadPath('core/nds.wasm');assert.equal((await h.status(true)).ready,false);assert.equal(h.cache.has(wasmURL),false);
 h.setBadPath(null);assert.equal((await h.status(true)).ready,true);
 // Updating update.html must never fetch a newer release under the old controller.
 h.setBadPath('update.html');assert.equal((await h.fetchResponse('update.html?v=network-latest','navigate')).status,200);h.setBadPath(null);
 let activation;await h.event('message',{data:{type:'ACTIVATE'},ports:[{postMessage:v=>activation=v}]});assert.equal(activation.activating,true);assert.equal(h.skipCount,1);
 h.cache.set(wasmURL,new Response('broken'));await h.event('message',{data:{type:'ACTIVATE'},ports:[{postMessage:v=>activation=v}]});assert.equal(activation.ready,false);assert.equal(h.skipCount,1,'broken release cannot activate');
 await h.status(true);
 const manifestURL=absolute('assets-manifest.json?v='+version);h.cache.set(manifestURL,new Response('{"version":"forged"}'));h.setNetwork(false);assert.equal((await h.status()).ready,false,'cached manifest must be authenticated again');
 const bad=harness();bad.setBadPath('core/nds.wasm');await assert.rejects(bad.event('install'));assert.equal(bad.skipCount,0);assert.equal(bad.claimCount,0);
 console.log('PASS offline PWA: hashed assets/manifest, corrupt-cache repair, offline navigation, controlled activation, preserved old clients and root/subpath isolation');
})().catch(e=>{console.error(e);process.exitCode=1;});
