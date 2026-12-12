// Eden Web, engine d358e857c49d26b078acfb6c4273d732d77904d3 (GPL-3.0-or-later).
// https://github.com/Shubin123/eden_emscripten/tree/d358e857c49d26b078acfb6c4273d732d77904d3
// Checksums from Shubin123/eden_web's web/runtime.lock.json. The Pages URL can
// change in place, so validate cached and freshly downloaded bytes before use.
const root='https://shubin123.github.io/eden_web/runtime/';
const files=[
 ['eden.js',335293,'2967294cac3b4f2923e8077beca53f7d51c142de923b42f644c4ba4b5d4fd549'],
 ['eden.wasm',21742901,'977365926b86a3cf399a6984aa31d8d491c06da1ff9c472a3365632088d8562c']
];

export async function getSwitchAssets(signal){
 let cache;
 try{cache=await caches.open('web-nds-eden:'+new URL('.',import.meta.url).pathname+':d358e857c4');}catch{}
 async function load([name,length,hash]){
  const url=root+name;
  async function verified(response){
   if(!response?.ok||response.redirected)return null;
   const bytes=new Uint8Array(await response.arrayBuffer());
   if(bytes.length!==length)return null;
   const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
   return Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')===hash?bytes:null;
  }
  try{
   const hit=await verified(await cache?.match(url));
   if(hit)return hit;
  }catch{/* Fetch a verified replacement. */}
  signal.throwIfAborted();
  const response=await fetch(url,{signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'})
   .catch(()=>{throw Error('无法下载 Eden 内核，请联网重试');});
  const bytes=await verified(response);
  if(!bytes)throw Error('Eden 内核校验失败，请检查版本');
  try{await cache?.put(url,new Response(bytes));}catch{/* Run this session without caching. */}
  return bytes;
 }
 const [js,wasm]=await Promise.all(files.map(load));
 signal.throwIfAborted();
 return {js,wasm};
}
