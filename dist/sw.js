const VERSION='0.0.1-pwa31';
// Updated by scripts/build-assets.py after all runtime files are finalized.
const MANIFEST_HASH='427ea55b1152210bda8c8cda703ddde03ad245a8c65c9c90f12ca93fea0e9040';
const SCOPE=new URL(self.registration.scope);
const CACHE='web-nds:'+SCOPE.pathname+':'+VERSION;
const MANIFEST_URL=new URL('assets-manifest.json?v='+VERSION,SCOPE).href;
let manifestPromise;
const absolute=p=>new URL(p,SCOPE).href;
async function digest(bytes){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');}
async function checked(response,hash,size){
 if(!response||!response.ok||response.redirected)return false;
 if(response.url&&new URL(response.url).origin!==SCOPE.origin)return false;
 const bytes=await response.clone().arrayBuffer();
 return (size===undefined||bytes.byteLength===size)&&await digest(bytes)===hash;
}
async function fetchFresh(url){return fetch(new Request(url,{cache:'reload',credentials:'same-origin'}));}
async function readManifest(force=false){
 if(manifestPromise&&!force)return manifestPromise;
 manifestPromise=(async()=>{
  const cache=await caches.open(CACHE);let response=force?null:await cache.match(MANIFEST_URL);
  if(!await checked(response,MANIFEST_HASH))response=await fetchFresh(MANIFEST_URL);
  if(!await checked(response,MANIFEST_HASH))throw Error('离线资源清单校验失败');
  const manifest=await response.clone().json();
  if(manifest.version!==VERSION||!Array.isArray(manifest.assets))throw Error('离线版本不一致');
  await cache.put(MANIFEST_URL,response);
  return manifest;
 })();
 try{return await manifestPromise;}catch(error){manifestPromise=null;throw error;}
}
async function verifyAssets(repair=false){
 manifestPromise=null;
 const manifest=await readManifest(),cache=await caches.open(CACHE),missing=[];
 // Bounded concurrency keeps first launch responsive as the photo set grows.
 let cursor=0;
 async function verifyNext(){
  while(cursor<manifest.assets.length){
   const entry=manifest.assets[cursor++];
   const url=absolute(entry.url);
   let response=await cache.match(url);
   if(await checked(response,entry.sha256,entry.bytes))continue;
   if(response)await cache.delete(url);
   if(repair){
    try{
     response=await fetchFresh(url);
     if(await checked(response,entry.sha256,entry.bytes)){await cache.put(url,response);continue;}
    }catch{}
   }
   missing.push(entry.path);
  }
 }
 await Promise.all(Array.from({length:4},verifyNext));
 return {ready:missing.length===0,version:VERSION,missing};
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 await readManifest(true);
 const result=await verifyAssets(true);
 if(!result.ready)throw Error('离线文件校验失败：'+result.missing.join(', '));
 // A new release waits until the app saves safely and sends ACTIVATE.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 // Previous clients may still reference older URLs. Keep their caches intact.
 await self.clients.claim();
 for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
  if(client.url?.startsWith(SCOPE.href))client.postMessage({type:'VERSION_ACTIVATED',version:VERSION});
 }
})()));
async function assetResponse(entry){
 const cache=await caches.open(CACHE),url=absolute(entry.url);let response=await cache.match(url);
 if(await checked(response,entry.sha256,entry.bytes))return response;
 if(response)await cache.delete(url);
 try{response=await fetchFresh(url);if(await checked(response,entry.sha256,entry.bytes)){await cache.put(url,response.clone());return response;}}catch{}
 return new Response('应用文件缺失或校验失败，请联网后检查应用文件。',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}});
}
// Static hosts cannot configure response headers. A controlled navigation
// needs origin isolation for WebAssembly threads, as do its worker scripts.
async function isolatedAsset(entry){
 const response=await assetResponse(entry);
 if(!response.ok||!entry.path.match(/\.(html|m?js)$/))return response;
 const result=new Response(response.body,{headers:response.headers,status:response.status});
 result.headers.set('Cross-Origin-Opener-Policy','same-origin');
 result.headers.set('Cross-Origin-Embedder-Policy','require-corp');
 return result;
}
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==SCOPE.origin||!url.pathname.startsWith(SCOPE.pathname))return;
 event.respondWith((async()=>{
  const manifest=await readManifest();
  const relative=url.pathname.slice(SCOPE.pathname.length);
  // Navigations always belong to this controller's release, including update.html.
  // New HTML is exposed only after a complete waiting release is safely activated.
  if(request.mode==='navigate'&&['','index.html','update.html'].includes(relative)){
   const entry=manifest.assets.find(e=>e.path===(relative==='update.html'?'update.html':'index.html'));
   return isolatedAsset(entry);
  }
  const version=url.searchParams.get('v');
  if(version&&version!==VERSION){const previous=await caches.match(request);return previous||new Response('旧版本文件缺失，请保存游戏后更新应用。',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}});}
  const entry=manifest.assets.find(e=>absolute(e.url)===url.href||(!url.search&&e.path===relative));
  if(entry)return isolatedAsset(entry);
  return fetch(request);
 })().catch(()=>new Response('离线版本校验失败，请联网后重试。',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}})));
});
self.addEventListener('message',event=>{
 const reply=value=>event.ports?.[0]?.postMessage(value);
 if(event.data?.type==='status')event.waitUntil((async()=>{
  try{reply(await verifyAssets(event.data.repair===true));}catch(error){reply({ready:false,version:VERSION,error:error.message});}
 })());
 if(event.data?.type==='ACTIVATE')event.waitUntil((async()=>{
  try{const result=await verifyAssets(false);if(!result.ready){reply(result);return;}reply({...result,activating:true});await self.skipWaiting();}
  catch(error){reply({ready:false,version:VERSION,error:error.message});}
 })());
});
