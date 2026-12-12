import {SYSTEMS,detectSystem,fileExtension} from './systems.mjs?v=0.0.1-pwa24';

const DB='court-nds-v1';
let opening;
function open(){return opening||=(new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('data');r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();opening=null;};db.onclose=()=>{opening=null;};resolve(db);};r.onerror=()=>{opening=null;reject(r.error);};}));}
export async function dbGet(key){const db=await open();return new Promise((res,rej)=>{const r=db.transaction('data').objectStore('data').get(key);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
export async function dbPut(key,value){const db=await open();return new Promise((res,rej)=>{const tx=db.transaction('data','readwrite');tx.objectStore('data').put(value,key);tx.oncomplete=()=>res();tx.onabort=tx.onerror=()=>rej(tx.error||Error('本地存储失败'));});}
export async function dbDelete(key){const db=await open();return new Promise((res,rej)=>{const tx=db.transaction('data','readwrite');tx.objectStore('data').delete(key);tx.oncomplete=()=>res();tx.onabort=tx.onerror=()=>rej(tx.error);});}
export async function dbEntries(prefix=''){
 const db=await open();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('data'),store=tx.objectStore('data'),result=[];
  // Listing games, saves and profiles must not read the ROMs and snapshots.
  const range=prefix&&globalThis.IDBKeyRange?IDBKeyRange.bound(prefix,prefix+'\uffff'):undefined;
  const request=store.openCursor(range);
  request.onsuccess=()=>{
   const cursor=request.result;
   if(!cursor)return;
   if(String(cursor.key).startsWith(prefix))result.push([cursor.key,cursor.value]);
   cursor.continue();
  };
  tx.oncomplete=()=>resolve(result);
  tx.onabort=tx.onerror=()=>reject(tx.error||Error('无法读取本机数据'));
 });
}
export async function dbPutMany(entries,deletes=[]){const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction('data','readwrite'),store=tx.objectStore('data');for(const [key,value]of entries)store.put(value,key);for(const key of deletes)store.delete(key);tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error||Error('无法写入本机数据'));});}

// Read and change a small set of records in the same transaction. The callback
// is synchronous so the transaction stays active between the reads and writes.
export async function dbMutate(keys, change) {
 const db = await open();
 return new Promise((resolve, reject) => {
  const tx = db.transaction('data', 'readwrite');
  const store = tx.objectStore('data');
  const values = new Map();
  let remaining = keys.length;
  let result;
  let failure;

  tx.oncomplete = () => resolve(result);
  tx.onabort = tx.onerror = () => reject(failure || tx.error || Error('无法写入本机数据'));

  function apply() {
   try {
    const update = change(values);
    for (const [key, value] of update.puts || []) store.put(value, key);
    for (const key of update.deletes || []) store.delete(key);
    result = update.result;
   } catch (error) {
    failure = error;
    tx.abort();
   }
  }

  if (!remaining) apply();
  for (const key of keys) {
   const request = store.get(key);
   request.onsuccess = () => {
    values.set(key, request.result);
    remaining--;
    if (!remaining) apply();
   };
  }
 });
}
export async function legacyRomIdentity(file){const header=await file.slice(0,512).arrayBuffer();const digest=await crypto.subtle.digest('SHA-256',header);return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('')+'-'+file.size;}
// ISO and PBP are shared between systems. Inspect bounded sections before
// starting the hash worker, without reading a DVD or UMD into RAM.
const readText=(file,offset,length)=>file.slice(offset,offset+length).text();
const readView=async(file,offset,length)=>new DataView(await file.slice(offset,offset+length).arrayBuffer());
async function discSystem(file){
 const sector=2048;
 const pvd=await readView(file,16*sector,sector);
 if(pvd.byteLength===sector&&pvd.getUint8(0)===1&&
    new TextDecoder().decode(new Uint8Array(pvd.buffer,1,5))==='CD001'){
  const offset=pvd.getUint32(158,true)*sector,size=pvd.getUint32(166,true);
  if(size>0&&size<=2*1048576&&offset+size<=file.size){
   const dir=await readView(file,offset,size);
   for(let i=0;i<size;){
    const length=dir.getUint8(i);
    if(!length){i+=sector-i%sector;continue;}
    if(length<34||i+length>size)break;
    const n=dir.getUint8(i+32);
    if(n+33>length)break;
    const name=new TextDecoder().decode(new Uint8Array(dir.buffer,i+33,n)).split(';')[0].toUpperCase();
    if(name==='PSP_GAME'&&(dir.getUint8(i+25)&2))return 'psp';
    if(name==='SYSTEM.CNF'){
     const pos=dir.getUint32(i+2,true)*sector,bytes=Math.min(dir.getUint32(i+10,true),4096);
     if(/(^|[\r\n])\s*BOOT2\s*=/i.test(await readText(file,pos,bytes)))return 'ps2';
    }
    i+=length;
   }
  }
 }
 throw Error('无法识别 ISO，请选择 PSP 或 PS2 的完整游戏镜像');
}

export async function identifyGame(file){
 const ext=fileExtension(file.name);
 let system=detectSystem(file.name);
 if(!system)throw Error('不支持此游戏格式，请选择已解压的游戏文件');
 const min={nds:512,gba:192,gb:336,gbc:336,nes:16,switch:128}[system]??(ext==='3dsx'?32:512);
 if(file.size<min)throw Error('游戏文件不完整');
 if(ext==='iso')system=await discSystem(file);
 if(ext==='elf'){
  const elf=await readView(file,0,52);
  if(await readText(file,0,6)!=='\x7fELF\x01\x01'||elf.getUint16(18,true)!==8)throw Error('请选择 PSP 或 PS2 的 ELF');
  const entry=elf.getUint32(24,true);
  if(elf.getUint16(16,true)===0xffa0||entry>=0x08000000&&entry<0x0c000000)system='psp';
  else if(entry>0&&entry<0x02000000)system='ps2';
  else throw Error('无法识别 ELF 平台');
 }
 const magic={nes:'NES\x1a',chd:'MComprHD',exe:'PS-X EXE',pbp:'\0PBP',cso:'CISO','3dsx':'3DSX',nro:'NRO0'}[ext];
 if(magic&&await readText(file,ext==='nro'?16:0,magic.length)!==magic)throw Error('游戏文件头无效，文件可能不完整');
 if(ext==='pbp'){
  const header=await readView(file,0,40);
  const data=header.getUint32(32,true),archive=header.getUint32(36,true);
  const marker=await readText(file,archive,10);
  if(archive>=40&&marker.startsWith('PSISOIMG'))system='psx';
  else if(marker.startsWith('PSTITLEIMG'))throw Error('仅支持 PS1 单碟 PBP');
  else if(data>=40&&data<archive&&archive<=file.size&&
   (['\x7fELF','~PSP'].includes(await readText(file,data,4))||marker.startsWith('NPUMDIMG')))system='psp';
  else throw Error('无法识别 PBP，请选择 PSP 或 PS1 单碟 PBP');
 }
 if(system==='3ds'&&ext!=='3dsx'&&!['NCCH','NCSD'].includes(await readText(file,256,4)))throw Error('请选择完整的未加密 3DS 文件');
 const max=ext==='elf'?64*1048576:SYSTEMS[system].maxBytes;
 if(file.size>max)throw Error(SYSTEMS[system].name+' 游戏大小无效（最大 '+max/1048576+' MB）');
 if(system==='nds'){
  const v=await readView(file,0,512);
  for(const off of [0x20,0x30]){const pos=v.getUint32(off,true),size=v.getUint32(off+12,true);if(pos<512||!size||pos+size>file.size)throw Error('NDS 文件头无效，文件可能不完整');}
 }
 return system;
}

export async function romIdentity(file,onProgress=()=>{}){
 const system=await identifyGame(file);
 // NDS hashes stay byte-for-byte compatible. A renamed file on another
 // platform must never open the original game's save, layout or snapshot.
 const prefix=system==='nds'?'':system+'-';
 return new Promise((resolve,reject)=>{
  const worker=new Worker('hash-worker.mjs?v=0.0.1-pwa24',{type:'module'});
  const stop=()=>{clearTimeout(timeout);worker.terminate();};
  let timeout;
  const resetTimer=()=>{
   clearTimeout(timeout);
   timeout=setTimeout(()=>{stop();reject(Error('游戏校验超时，请重新导入'));},180000);
  };
  resetTimer();
  worker.onmessage=({data})=>{
   if(data.progress!==undefined){resetTimer();onProgress(data.progress);return;}
   stop();
   if(data.error)reject(Error(data.error));
   else resolve(prefix+'sha256-'+data.hash+'-'+file.size);
  };
  worker.onerror=()=>{stop();reject(Error('游戏校验失败，请重试'));};
  worker.postMessage({file});
 });
}
