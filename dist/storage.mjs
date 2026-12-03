const DB='court-nds-v1';
let opening;
function open(){return opening||=(new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('data');r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();opening=null;};db.onclose=()=>{opening=null;};resolve(db);};r.onerror=()=>{opening=null;reject(r.error);};}));}
export async function dbGet(key){const db=await open();return new Promise((res,rej)=>{const r=db.transaction('data').objectStore('data').get(key);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});}
export async function dbPut(key,value){const db=await open();return new Promise((res,rej)=>{const tx=db.transaction('data','readwrite');tx.objectStore('data').put(value,key);tx.oncomplete=()=>res();tx.onabort=tx.onerror=()=>rej(tx.error||Error('本地存储失败'));});}
export async function dbDelete(key){const db=await open();return new Promise((res,rej)=>{const tx=db.transaction('data','readwrite');tx.objectStore('data').delete(key);tx.oncomplete=()=>res();tx.onabort=tx.onerror=()=>rej(tx.error);});}
export async function dbEntries(prefix=''){const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction('data'),store=tx.objectStore('data'),result=[];const request=store.openCursor();request.onsuccess=()=>{const cursor=request.result;if(cursor){if(String(cursor.key).startsWith(prefix))result.push([cursor.key,cursor.value]);cursor.continue();}};tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(tx.error||Error('无法读取本机数据'));});}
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
 if(!/\.nds$/i.test(file.name)||file.size<512||file.size>536870912)throw Error('请选择未压缩的 .nds 文件（最大 512 MB）');
 const header=await file.slice(0,512).arrayBuffer(),v=new DataView(header);
 for(const off of [0x20,0x30]){const pos=v.getUint32(off,true),size=v.getUint32(off+12,true);if(pos<512||!size||pos+size>file.size)throw Error('NDS 文件头无效，文件可能不完整');}
 return new Promise((resolve,reject)=>{const worker=new Worker('hash-worker.mjs?v=0.0.1-pwa19',{type:'module'});const stop=()=>{clearTimeout(timeout);worker.terminate();};const timeout=setTimeout(()=>{stop();reject(Error('游戏校验超时，请重新导入'));},180000);worker.onmessage=({data})=>{if(data.progress!==undefined){onProgress(data.progress);return;}stop();if(data.error)reject(Error(data.error));else resolve('sha256-'+data.hash+'-'+file.size);};worker.onerror=()=>{stop();reject(Error('游戏校验失败，请重试'));};worker.postMessage({file});});
}
