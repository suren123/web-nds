// Interoperable ZIP_STORED files, relative to the PPSSPP memory stick's
// SAVEDATA folder. Accept only this application's export format on restore.
// The comment keeps an unrelated .zip from silently replacing a PSP save.
const SAVE_ROOT='/home/web_user/.config/ppsspp/PSP/SAVEDATA';
const LIMIT=16*1024*1024, MAX_ENTRIES=4096, MAX_PATH=512;
const encode=new TextEncoder(),decode=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const marker=encode.encode('PSP/SAVEDATA');
const invalid=()=>Error('PSP 存档格式无效，请选择本应用导出的 ZIP');
const crcTable=Uint32Array.from({length:256},(_,n)=>{
 for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);
 return n;
});
function crc32(bytes){
 let crc=0xffffffff;
 for(let i=0;i<bytes.length;i++)crc=(crc>>>8)^crcTable[(crc^bytes[i])&255];
 return (crc^0xffffffff)>>>0;
}
function safePart(name){
 if(!name||name==='.'||name==='..'||name==='__proto__'||/[\x00-\x1f\x7f\\/<>:"|?*]|[. ]$/.test(name))throw invalid();
}
// The writer emits parent directories before children. Check every component,
// reject duplicates (even by case) and never treat a file as a directory.
function pathValidator(){
 const seen=new Set(),dirs=new Set(['']);
 return (path,isDir)=>{
  const parts=path.split('/');
  parts.forEach(safePart);
  parts.pop();
  const key=path.normalize('NFC').toLowerCase();
  if(parts.length>=8||!dirs.has(parts.join('/'))||seen.has(key))throw invalid();
  seen.add(key);
  if(isDir)dirs.add(path);
 };
}
function stat(fs,path){
 try{return fs.lstat(path);}
 catch(e){
  if(e.errno===44||e.code==='ENOENT')return null; // Emscripten ENOENT
  throw e;
 }
}
// Check ancestors separately. Even lstat follows symlinks in the middle.
function rootExists(fs,root,create){
 if(!root.startsWith('/')||root.length>MAX_PATH)throw invalid();
 let dir='';
 for(const part of root.slice(1).split('/')){
  safePart(part);
  dir+='/'+part;
  const info=stat(fs,dir);
  if(info){if(!fs.isDir(info.mode))throw invalid();}
  else if(create)fs.mkdir(dir);
  else return false;
 }
 return true;
}

export function packPSPSave(fs,root=SAVE_ROOT){
 if(!rootExists(fs,root,false))return new Uint8Array();
 const entries=[],check=pathValidator();
 let total=22+marker.length,files=0;
 function visit(prefix){
  for(const part of fs.readdir(root+'/'+prefix).sort()){
   if(part==='.'||part==='..')continue;
   safePart(part);
   const path=prefix+part,info=fs.lstat(root+'/'+path),dir=fs.isDir(info.mode);
   if(!dir&&!fs.isFile(info.mode))throw invalid();
   check(path,dir);
   const name=encode.encode(path+(dir?'/':'')),size=dir?0:info.size;
   if(!Number.isSafeInteger(size)||size<0||entries.length>=MAX_ENTRIES||name.length>MAX_PATH)throw invalid();
   total+=30+46+2*name.length+size;
   if(total>LIMIT)throw Error('PSP 存档超过 16 MiB');
   entries.push({path,name,size,dir});
   if(dir)visit(path+'/');
   else files++;
  }
 }
 visit('');
 if(!files)return new Uint8Array();
 const out=new Uint8Array(total),view=new DataView(out.buffer);
 const u16=(p,n)=>view.setUint16(p,n,true),u32=(p,n)=>view.setUint32(p,n,true);
 let p=0;
 for(const entry of entries){
  const {name,size,dir,path}=entry;
  entry.offset=p;
  u32(p,0x04034b50);
  u16(p+4,20);
  u16(p+6,0x800); // UTF-8, no encryption, no data descriptor
  u16(p+12,0x21); // 1980-01-01, stable across repeated reads
  u32(p+18,size);
  u32(p+22,size);
  u16(p+26,name.length);
  out.set(name,p+30);
  if(!dir){
   const data=fs.readFile(root+'/'+path);
   if(data.length!==size)throw Error('PSP 存档正在写入，请稍后重试');
   u32(p+14,crc32(data));
   out.set(data,p+30+name.length);
  }
  p+=30+name.length+size;
 }
 const start=p;
 for(const {offset,name,dir} of entries){
  u32(p,0x02014b50);
  u16(p+4,20);
  out.set(out.subarray(offset+4,offset+30),p+6);
  u32(p+38,dir?16:0);
  u32(p+42,offset);
  out.set(name,p+46);
  p+=46+name.length;
 }
 u32(p,0x06054b50);
 u16(p+8,entries.length);
 u16(p+10,entries.length);
 u32(p+12,p-start);
 u32(p+16,start);
 u16(p+20,marker.length);
 out.set(marker,p+22);
 return out;
}

function parse(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length>LIMIT||bytes.length<22+marker.length)throw invalid();
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const u16=p=>view.getUint16(p,true),u32=p=>view.getUint32(p,true);
 const equals=(p,slice)=>slice.every((v,i)=>bytes[p+i]===v);
 const end=bytes.length-22-marker.length,start=u32(end+16),count=u16(end+10);
 if(u32(end)!==0x06054b50||u32(end+4)!==0||!count||count>MAX_ENTRIES||
    u16(end+8)!==count||start+u32(end+12)!==end||u16(end+20)!==marker.length||
    !equals(end+22,marker))throw invalid();
 const check=pathValidator(),entries=[];
 let c=start,p=0,files=0;
 for(let i=0;i<count;i++){
  if(c+46>end||p+30>start||u32(c)!==0x02014b50||u32(p)!==0x04034b50||
     u16(c+4)!==20||u16(p+4)!==20||u16(p+6)!==0x800||u16(p+8)!==0||
     u16(p+28)!==0||u32(c+32)!==0||u16(c+36)!==0||u32(c+42)!==p||
     !equals(c+6,bytes.subarray(p+4,p+30)))throw invalid();
  const size=u32(p+18),length=u16(p+26),dataStart=p+30+length;
  if(!length||length>MAX_PATH||c+46+length>end||size!==u32(p+22)||dataStart+size>start)throw invalid();
  const name=bytes.subarray(p+30,dataStart),data=bytes.subarray(dataStart,dataStart+size);
  if(!equals(c+46,name)||crc32(data)!==u32(p+14))throw invalid();
  const full=decode.decode(name),dir=full.endsWith('/'),path=dir?full.slice(0,-1):full;
  if((dir&&size)||u32(c+38)!==(dir?16:0))throw invalid();
  check(path,dir);
  entries.push({path,dir,data});
  if(!dir)files++;
  p=dataStart+size;
  c+=46+length;
 }
 if(c!==end||p!==start||!files)throw invalid();
 return entries;
}
export function isPSPSave(bytes){
 try{parse(bytes);return true;}catch{return false;}
}
export function restorePSPSave(fs,bytes,root=SAVE_ROOT){
 const entries=parse(bytes);
 rootExists(fs,root,true);
 // Check any pre-existing nodes before the first file write. Directory entries
 // were validated in order, so a symlink can never redirect a descendant.
 for(const {path,dir} of entries){
  const info=stat(fs,root+'/'+path);
  if(info&&!(dir?fs.isDir(info.mode):fs.isFile(info.mode)))throw invalid();
 }
 for(const {path,dir,data} of entries){
  const target=root+'/'+path;
  if(dir){if(!stat(fs,target))fs.mkdir(target);}
  else fs.writeFile(target,data);
 }
}
