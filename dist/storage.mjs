import {SYSTEMS,detectSystem,fileExtension} from './systems.mjs?v=0.0.1-pwa22';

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
export async function romIdentity(file,onProgress=()=>{}){
 const system=detectSystem(file.name);
 if(!system)throw Error('不支持此游戏格式，请选择已解压的游戏文件');
 const max=SYSTEMS[system].maxBytes;
 const min={nds:512,gba:192,gb:336,gbc:336,nes:16}[system]??512;
 if(file.size<min||file.size>max)throw Error(SYSTEMS[system].name+' 游戏大小无效（最大 '+max/1048576+' MB）');
 if(system==='nds'){
  const header=await file.slice(0,512).arrayBuffer(),v=new DataView(header);
  for(const off of [0x20,0x30]){const pos=v.getUint32(off,true),size=v.getUint32(off+12,true);if(pos<512||!size||pos+size>file.size)throw Error('NDS 文件头无效，文件可能不完整');}
 }
 const magic={nes:'NES\x1a',chd:'MComprHD',exe:'PS-X EXE',pbp:'\0PBP'}[fileExtension(file.name)];
 if(magic&&await file.slice(0,magic.length).text()!==magic)throw Error('游戏文件头无效，文件可能不完整');
 if(fileExtension(file.name)==='pbp'){
  const header=new DataView(await file.slice(0,40).arrayBuffer());
  const offset=header.getUint32(36,true);
  const marker=await file.slice(offset,offset+10).text();
  if(offset<40||!marker.startsWith('PSISOIMG'))throw Error('目前只支持 PS1 单碟 PBP，不支持 PSP 或多碟包');
 }
 // NDS hashes stay byte-for-byte compatible. A renamed file on another
 // platform must never open the original game's save, layout or snapshot.
 const prefix=system==='nds'?'':system+'-';
 return new Promise((resolve,reject)=>{
  const worker=new Worker('hash-worker.mjs?v=0.0.1-pwa22',{type:'module'});
  const stop=()=>{clearTimeout(timeout);worker.terminate();};
  const timeout=setTimeout(()=>{stop();reject(Error('游戏校验超时，请重新导入'));},180000);
  worker.onmessage=({data})=>{
   if(data.progress!==undefined){onProgress(data.progress);return;}
   stop();
   if(data.error)reject(Error(data.error));
   else resolve(prefix+'sha256-'+data.hash+'-'+file.size);
  };
  worker.onerror=()=>{stop();reject(Error('游戏校验失败，请重试'));};
  worker.postMessage({file});
 });
}
