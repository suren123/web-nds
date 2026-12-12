import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// The default suite uses tiny fixtures with real SHA-256. Set EJS_ASSET_DIR to
// the upstream 4.2.3 data directory to exercise the published bytes and pins.
const source=readFileSync(new URL('../dist/ejs-assets.mjs',import.meta.url),'utf8');
const base='https://cdn.emulatorjs.org/4.2.3/data/';
const stores=new Map(),requests=[],messages=[];
let network=true,corrupt=false,hang=false,denied=false,timedOut=false;
const caches={
 async open(name){
  if(denied)throw Error('Storage unavailable');
  if(!stores.has(name))stores.set(name,new Map());
  const items=stores.get(name);
  return {
   async match(url){return items.get(url)?.clone();},
   async put(url,response){items.set(url,response.clone());},
   async delete(url){items.delete(url);}
  };
 }
};
const files=new Map();
async function fetch(url,options){
 assert.equal(options.credentials,'omit');
 assert.equal(options.referrerPolicy,'no-referrer');
 assert.equal(options.redirect,'error');
 assert.equal(options.cache,'no-store');
 assert.ok(url.startsWith(base));
 requests.push(url);
 if(!network)throw Error('offline');
 if(hang)return new Promise((_,reject)=>{
  options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});
 });
 const bytes=files.get(url).slice();
 if(corrupt)bytes[0]^=1;
 return new Response(bytes);
}
function simulate(scope){
 const code=source.replace('import.meta.url',JSON.stringify('https://test.example'+scope+'ejs-assets.mjs'))
                  .replace('export async function','async function');
 const {getEJSAssets,ASSETS}=runInNewContext(code+'\n;({getEJSAssets,ASSETS})',{
  URL,caches,fetch,AbortController,Response,Uint8Array,crypto:webcrypto,clearTimeout,
  setTimeout:(fn,ms)=>setTimeout(fn,timedOut?5:ms)
 });
 for(const [key,pin]of Object.entries(ASSETS)){
  const url=base+key;
  if(process.env.EJS_ASSET_DIR){
   const bytes=new Uint8Array(readFileSync(process.env.EJS_ASSET_DIR+'/'+key));
   if(key.endsWith('.data'))assert.equal(Buffer.from(bytes.subarray(0,6)).toString('hex'),'377abcaf271c');
   files.set(url,bytes);
  }else{
   const bytes=new TextEncoder().encode('fixture:'+key);
   files.set(url,bytes);
   pin[0]=bytes.byteLength;
   pin[1]=createHash('sha256').update(bytes).digest('hex');
  }
 }
 return (core,signal)=>getEJSAssets(core,{signal,onStatus:s=>messages.push(s)});
}

const get=simulate('/web-nds/'),coreUrl=base+'cores/mgba-wasm.data';
await assert.rejects(get('../unknown'),/不支持/);
await assert.rejects(get('mgba',AbortSignal.abort()),{name:'AbortError'});
assert.equal(requests.length,0);
const gba=await get('mgba');
assert.deepEqual(gba.archive,files.get(coreUrl));
assert.deepEqual(gba.script,files.get(base+'emulator.min.js'));
assert.deepEqual(gba.extractor,files.get(base+'compression/extract7z.js'));
assert.equal(requests.length,3);
assert.equal(messages.length,1);
const cache=[...stores.values()][0];
assert.equal(cache.size,3);
for(const core of ['gambatte','fceumm','snes9x','genesis_plus_gx','pcsx_rearmed']){
 const {archive}=await get(core);
 assert.deepEqual(archive,files.get(base+'cores/'+core+'-wasm.data'));
}
assert.equal(requests.length,8,'download common code only once');
network=false;
await get('mgba');
assert.equal(requests.length,8);
assert.equal(messages.length,6,'cached load should stay silent');

const damaged=gba.archive.slice();
damaged[0]^=1;
cache.set(coreUrl,new Response(damaged));
await assert.rejects(get('mgba'),/联网/);
assert.equal(cache.has(coreUrl),false,'evict corrupt cached code');
network=true;
corrupt=true;
await assert.rejects(get('mgba'),/校验失败/);
assert.equal(cache.has(coreUrl),false,'do not store untrusted network bytes');
corrupt=false;
assert.deepEqual((await get('mgba')).archive,gba.archive);
assert.equal(cache.size,8);
assert.equal(requests.length,11,'only the damaged core is re-fetched');

const beta=simulate('/web-nds/beta/');
await beta('mgba');
assert.equal(stores.size,2);
assert.equal(requests.length,14,'different installs use separate caches');
denied=true;
assert.deepEqual((await get('mgba')).archive,gba.archive);
assert.match(messages.at(-1),/未能缓存/);

hang=true;
const controller=new AbortController();
const pending=get('mgba',controller.signal);
await new Promise(resolve=>setImmediate(resolve));
controller.abort();
await assert.rejects(pending,{name:'AbortError'});
timedOut=true;
await assert.rejects(get('mgba'),/超时/);
console.log('PASS EmulatorJS core integrity, offline reuse, isolation, cache repair, timeout and cancellation');
