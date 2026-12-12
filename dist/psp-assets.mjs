// PPSSPP community WebAssembly build from root-hunter/ppsspp-web.
// Pin every file of revision 21294328817e37a1. Do not run an updated script
// against stale data or WebAssembly even when the host republishes in place.
const BASE='https://root-hunter.github.io/ppsspp-web/build-wasm/PPSSPPSDL.';
const FILES={
 js:[370244,'a5fe3c77961d8609c6337e7174dc6bce5fc7809bd023be9e0dc820864fb1d000'],
 wasm:[17598636,'88111ce288230617f0f1589bdca16980d4d750af96a2ffff9418ef47db32a157'],
 data:[22417335,'87076b1c68519a2bf03e347f8a16222521f06beca9f3fc74d8743f968eb2c5da'],
};
const CACHE='web-arcade-psp:'+new URL('.',import.meta.url).pathname+':21294328817e37a1';

async function check(response,[size,hash]){
 if(!response?.ok||response.redirected)return;
 const bytes=await response.arrayBuffer();
 if(bytes.byteLength!==size)return;
 const sha=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
 if(Array.from(sha,b=>b.toString(16).padStart(2,'0')).join('')===hash)return bytes;
}

export async function pspAssets(signal,onStatus){
 let cache,downloading=false;
 try{cache=await caches.open(CACHE);}catch{}
 async function read(ext){
  const url=BASE+ext;
  try{
   const local=await cache?.match(url);
   if(local){
    const bytes=await check(local,FILES[ext]);
    if(bytes)return bytes;
    await cache.delete(url);
   }
  }catch{}
  signal.throwIfAborted();
  if(!downloading){
   downloading=true;
   onStatus?.('正在下载 PSP 内核 · 40 MB');
  }
  const response=await fetch(url,{signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
  const bytes=await check(response,FILES[ext]);
  if(!bytes)throw Error('PSP 内核文件校验失败，请检查更新');
  signal.throwIfAborted();
  try{await cache?.put(url,new Response(bytes));}catch{}
  return bytes;
 }
 const [js,wasm,data]=await Promise.all(['js','wasm','data'].map(read));
 signal.throwIfAborted();
 return {js,wasm,data};
}
