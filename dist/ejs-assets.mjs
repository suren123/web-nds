// EmulatorJS assets are fetched directly from the versioned upstream release.
// Keep this cache independent of PWA shell upgrades and of other install paths.
const RELEASE='4.2.3';
const CDN='https://cdn.emulatorjs.org/'+RELEASE+'/data/';
const CACHE='web-nds-ejs:'+new URL('.',import.meta.url).pathname+':'+RELEASE;
const ASSETS={
 'emulator.min.js':[426343,'6aec3fd7bb2721255801b0a6af02e47e78b05e28a1822b1f213aacbd348abaee'],
 'compression/extract7z.js':[280155,'4ac9933b995a516cb6b3ca4027db860278372a20c21c405d93ceb1998498853a'],
 'cores/mgba-wasm.data':[1055616,'01fcaf6d4296ef1db6676e0c69400c4474e24572d0b2b99cc097e4ae885e02d7'],
 'cores/gambatte-wasm.data':[967156,'ad67c7bf57f8f8b62606048e6ea498afac5b5abc76ad8de5f9dfc2a6719374bb'],
 'cores/fceumm-wasm.data':[1054015,'8c449fd5c36646fb0769423ed6ffa9efbdfc21fbfdc9bac7952b559d34d5b493'],
 'cores/snes9x-wasm.data':[1093765,'eaa0bcfce67673809886e50387a80a616b719502175db64c090d04c9d75958ee'],
 'cores/genesis_plus_gx-wasm.data':[1203661,'190297a6f86757405090f1a2266f67dfe1a570a528c583434ed3641a5664f768'],
 'cores/pcsx_rearmed-wasm.data':[1039627,'fe5515f6c29f093f0e8c01824b213804f1f76eb9cb4c97c72fe2cc17606bfbc2']
};

// Validate even a previous cache hit. Only return the exact bytes that were hashed.
async function verified(response,path){
 if(!response?.ok||response.redirected)return null;
 const [length,hash]=ASSETS[path];
 const bytes=new Uint8Array(await response.arrayBuffer());
 if(bytes.length!==length)return null;
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
 return Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')===hash?bytes:null;
}

export async function getEJSAssets(core,{signal,onStatus}={}){
 const archivePath='cores/'+core+'-wasm.data';
 if(typeof core!=='string'||!Object.hasOwn(ASSETS,archivePath))throw Error('不支持这个模拟器内核');
 signal?.throwIfAborted();
 const controller=new AbortController();
 const cancel=()=>controller.abort(signal.reason);
 signal?.addEventListener('abort',cancel,{once:true});
 const timeout=setTimeout(()=>controller.abort(Error('内核下载超时，请检查网络后重试')),30000);
 let cache,downloading=false,cacheFailed=false;

 async function read(path){
  const url=CDN+path;
  if(cache){
   try{
    const saved=await cache.match(url);
    if(saved){
     const bytes=await verified(saved,path);
     if(bytes)return bytes;
     await cache.delete(url);
    }
   }catch{/* An unreadable cache can still be repaired from the network. */}
  }
  controller.signal.throwIfAborted();
  if(!downloading){
   downloading=true;
   onStatus?.('正在下载模拟器内核…');
  }
  let bytes;
  try{
   const response=await fetch(url,{
    signal:controller.signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'
   });
   if(!response.ok)throw Error();
   bytes=await verified(response,path);
  }catch{
   controller.signal.throwIfAborted();
   throw Error('无法下载模拟器内核，请联网后重试');
  }
  controller.signal.throwIfAborted();
  if(!bytes)throw Error('模拟器内核校验失败，请稍后重试');
  if(cache){
   try{await cache.put(url,new Response(bytes));}
   catch{cacheFailed=true;}
  }
  return bytes;
 }

 async function load(){
  try{cache=await caches.open(CACHE);}catch{cacheFailed=true;}
  const [script,extractor,archive]=await Promise.all([
   read('emulator.min.js'),read('compression/extract7z.js'),read(archivePath)
  ]);
  controller.signal.throwIfAborted();
  if(cacheFailed)onStatus?.('内核未能缓存，下次启动需要联网');
  return {script,extractor,archive};
 }

 // CacheStorage and digest() don't accept an AbortSignal. Bound those waits too.
 const aborted=new Promise((_,reject)=>{
  controller.signal.addEventListener('abort',()=>reject(controller.signal.reason),{once:true});
 });
 try{
  return await Promise.race([load(),aborted]);
 }finally{
  clearTimeout(timeout);
  signal?.removeEventListener('abort',cancel);
  controller.abort();
 }
}
