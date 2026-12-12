// Azahar libretro, GAEMBOY's GPL-3.0-or-later Emscripten build. The immutable
// deployment's SOURCE.txt points to github.com/DomenicoGonnelli/gaemboy-3ds-web
// at 4e7b35f99338ca0f5be579e2819ca40c32b8d70b. No frontend, ROMs or keys.
const REV='0441d8f3e350160fc8487b6c9205eb61bc64765e';
const ROOT='https://raw.githubusercontent.com/DomenicoGonnelli/gaemboy-3ds-web/'+REV+'/';
const FILES={
 js:['gaemboy3ds.js',1111727,'c14546dc2857fffffa8dc0b2f3af3387d1ff460c6dd3aeb7ba83e90b63e83c75'],
 wasm:['gaemboy3ds.wasm',10898753,'992bcd979e91b667109ca6a50e87d5c4a292437a47f46d320e78af27f2e97820'],
 audio:['gaemboy3ds-audio.js',2499,'911349d735759a9aa0ba4d411886f3cec4bc14b60bfaf71beb4399a9ca3463ba']
};

async function checked(response,length,hash){
 if(!response?.ok||response.redirected)return null;
 const bytes=new Uint8Array(await response.arrayBuffer());
 if(bytes.length!==length)return null;
 const sha=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(sha),n=>n.toString(16).padStart(2,'0')).join('')===hash?bytes:null;
}

export async function getThreeAssets(signal,onStatus){
 let cache,downloading=false;
 try{cache=await caches.open('web-nds-3ds:'+new URL('.',import.meta.url).pathname+':'+REV);}catch{}
 async function read([name,size,hash]){
  const url=ROOT+name;
  try{
   const hit=await checked(await cache?.match(url),size,hash);
   if(hit)return hit;
  }catch{/* Repair an unreadable entry through a verified download. */}
  signal.throwIfAborted();
  if(!downloading)onStatus?.('正在下载 3DS 内核…');
  downloading=true;
  let bytes;
  try{
   const res=await fetch(url,{signal,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
   bytes=await checked(res,size,hash);
  }catch{
   signal.throwIfAborted();
   throw Error('3DS 内核下载失败，请检查网络后重试');
  }
  if(!bytes)throw Error('3DS 内核校验失败，请稍后重试');
  try{await cache?.put(url,new Response(bytes));}catch{cache=null;}
  return bytes;
 }
 const [js,wasm,audio]=await Promise.all(Object.values(FILES).map(read));
 signal.throwIfAborted();
 if(!cache)onStatus?.('内核未能缓存，下次启动需要联网');
 return {js,wasm,audio};
}

// Per-game virtual SD/NAND. Each length-prefixed entry is a relative UTF-8
// path plus the bytes of a regular file. Decode completely before mounting.
const MAGIC=0x31534433; // 3DS1
const LIMIT=32*1024*1024;
const invalid=()=>Error('3DS 存档格式或尺寸无效');
function validPath(path){
 const parts=path.split('/');
 return /^(sdmc|nand)\//.test(path)&&parts.length<=32&&
  parts.every(s=>s&&s!=='.'&&s!=='..'&&!/[\\\x00-\x1f]/.test(s)&&!Object.hasOwn(Object.prototype,s));
}
export function unpackThreeSave(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length<8||bytes.length>LIMIT)throw invalid();
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const count=view.getUint32(4,true);
 if(view.getUint32(0,true)!==MAGIC||!count||count>8192)throw invalid();
 const decoder=new TextDecoder('utf-8',{fatal:true}),files=new Map();
 let p=8;
 for(let i=0;i<count;i++){
  if(p+6>bytes.length)throw invalid();
  const n=view.getUint16(p,true),length=view.getUint32(p+2,true);
  p+=6;
  if(!n||n>1024||p+n+length>bytes.length)throw invalid();
  const path=decoder.decode(bytes.subarray(p,p+n));
  if(!validPath(path)||files.has(path))throw invalid();
  p+=n;
  files.set(path,bytes.subarray(p,p+length));
  p+=length;
 }
 if(p!==bytes.length)throw invalid();
 for(const path of files.keys()){
  for(let i=path.indexOf('/');i>=0;i=path.indexOf('/',i+1))if(files.has(path.slice(0,i)))throw invalid();
 }
 return files;
}
export function isThreeSave(bytes){
 try{unpackThreeSave(bytes);return true;}catch{return false;}
}
export function packThreeSave(files){
 if(!files.size)return new Uint8Array();
 if(files.size>8192)throw invalid();
 const encoder=new TextEncoder(),parts=[];
 let size=8;
 for(const [path,data] of files){
  const name=encoder.encode(path);
  size+=6+name.length+data.length;
  if(!validPath(path)||name.length>1024||size>LIMIT)throw invalid();
  parts.push([name,data]);
 }
 const bytes=new Uint8Array(size),view=new DataView(bytes.buffer);
 view.setUint32(0,MAGIC,true);
 view.setUint32(4,parts.length,true);
 let p=8;
 for(const [name,data] of parts){
  view.setUint16(p,name.length,true);
  view.setUint32(p+2,data.length,true);
  bytes.set(name,p+6);
  bytes.set(data,p+6+name.length);
  p+=6+name.length+data.length;
 }
 return bytes;
}
