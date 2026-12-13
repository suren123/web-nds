// One dedicated worker per game. The verified upstream module owns its
// Emscripten pthreads, canvas and transient virtual filesystem for this session.
import {packThreeSave,unpackThreeSave} from './three-assets.mjs?v=0.0.1-pwa27';

const ROOT='/gaemboy/3ds/saves/Azahar/';
const STATE='/tmp/game.state';
const DSP='sdmc/3ds/dspfirm.cdc';
let core,running=false,waiting=false;

function mount(FS,file,save){
 FS.mkdir('/rom');
 FS.mount(FS.filesystems.WORKERFS,{blobs:[{name:file.name,data:file}]},'/rom');
 // A file imported from browser storage can be several GiB. Read 512 KiB
 // blocks lazily rather than expanding it into wasm memory. Bound cache at 8 MiB.
 const ops=FS.filesystems.WORKERFS.stream_ops;
 const cache=new Map(),reader=new FileReaderSync(),blockSize=512*1024;
 ops.read=(stream,buffer,offset,length,pos)=>{
  const end=Math.min(file.size,pos+length);
  let total=0;
  while(pos<end){
   const start=Math.floor(pos/blockSize)*blockSize;
   let block=cache.get(start);
   if(!block){
    block=new Uint8Array(reader.readAsArrayBuffer(file.slice(start,start+blockSize)));
    if(block.length!==Math.min(blockSize,file.size-start))throw Error('读取游戏文件失败');
    if(cache.size>=16)cache.delete(cache.keys().next().value);
   }
   cache.delete(start);
   cache.set(start,block);
   const n=Math.min(end-pos,start+block.length-pos);
   buffer.set(block.subarray(pos-start,pos-start+n),offset+total);
   total+=n;
   pos+=n;
  }
  return total;
 };
 function put(path,bytes){
  FS.mkdirTree(ROOT+path.slice(0,path.lastIndexOf('/')));
  FS.writeFile(ROOT+path,bytes);
 }
 // libctru checks for this file. Azahar uses its own high-level audio engine.
 put(DSP,new Uint8Array(1024));
 if(save?.length)for(const [path,bytes] of unpackThreeSave(save))put(path,bytes);
}

function battery(){
 const fs=core.FS,files=new Map();
 let size=0;
 function visit(path){
  if(path===DSP)return;
  const absolute=ROOT+path;
  const {mode,size:length}=fs.lstat(absolute);
  if(fs.isDir(mode)){
   for(const part of fs.readdir(absolute)){
    if(part!=='.'&&part!=='..')visit(path+'/'+part);
   }
  }else if(fs.isFile(mode)){
   size+=length;
   if(size>32*1024*1024)throw Error('3DS 存档过大');
   files.set(path,fs.readFile(absolute));
  }
 }
 for(const dir of ['nand','sdmc'])if(fs.analyzePath(ROOT+dir).exists)visit(dir);
 return packThreeSave(files);
}

function snapshot(load){
 const fs=core.FS,bytes=new TextEncoder().encode(STATE+'\0');
 const pointer=core._malloc(bytes.length);
 if(!pointer)throw Error('3DS 快照可用内存不足');
 try{
  new Uint8Array(core.wasmMemory.buffer,pointer,bytes.length).set(bytes);
  if(load){
   fs.writeFile(STATE,load);
   if(!core._gb3ds_load_state_file(pointer))throw Error('3DS 快照无法读取');
  }else{
   if(!core._gb3ds_save_state_file(pointer))throw Error('此游戏暂时无法保存快照');
   return fs.readFile(STATE);
  }
 }finally{
  core._free(pointer);
  if(fs.analyzePath(STATE).exists)fs.unlink(STATE);
 }
}

async function boot({file,save,state,canvas,js,wasm}){
 // The Emscripten factory starts its pthreads from its own module URL. A
 // relative URL cannot be resolved against blob:, so use that same blob URL.
 const glue=new TextDecoder().decode(js).replace('new URL("gaemboy3ds.js",import.meta.url)','import.meta.url');
 const url=URL.createObjectURL(new Blob([glue],{type:'text/javascript'}));
 const wasmUrl=URL.createObjectURL(new Blob([wasm],{type:'application/wasm'}));
 const {default:create}=await import(url);
 const name='game.'+file.name.split('.').pop().toLowerCase();
 const rom=new File([file],name);
 const gpu=!!canvas&&!!new OffscreenCanvas(1,1).getContext('webgl2');
 core=await create({
  canvas:gpu?canvas:undefined,locateFile:()=>wasmUrl,
  arguments:['/rom/'+name,...gpu?[]:['--sw']],
  print:()=>{},printErr:()=>{},onAbort:()=>postMessage({type:'failed'}),
  preRun:[m=>mount(m.FS,rom,save)]
 });
 URL.revokeObjectURL(wasmUrl);
 const memory=core.wasmMemory,base=core._gb3ds_state();
 if(core._gb3ds_state_size()!==360||Atomics.load(new Int32Array(memory.buffer),base>>2)!==2){
  throw Error('3DS 无法启动，请检查文件格式，仅支持未加密游戏或自制程序');
 }
 // Azahar queues exactly one tick via MessageChannel at the end of each
 // frame. Park that tick during pause, including the first one after boot.
 const channel=self.__gb3ds_mc;
 const tick=channel.port1.onmessage;
 channel.port1.onmessage=event=>{
  if(!running){waiting=true;return;}
  tick.call(channel.port1,event);
 };
 if(state?.length){
  try{snapshot(state);}catch{postMessage({type:'invalid'});return;}
 }
 postMessage({type:'ready',base,memory,gpu});
}

self.onmessage=async({data})=>{
 if(data.type==='boot'){
  try{await boot(data);}
  catch(error){postMessage({type:'failed',message:error.message});}
 }else if(data.type==='run'){
  running=data.running;
  if(running&&waiting){
   waiting=false;
   self.__gb3ds_mc.port2.postMessage(0);
  }
 }else if(data.type==='save'){
  const id=data.id;
  try{
   const bytes=battery();
   let state;
   if(data.captureState)try{state=snapshot();}catch{}
   postMessage({type:'saved',id,bytes,state},state?[state.buffer,bytes.buffer]:[bytes.buffer]);
  }catch(error){postMessage({type:'saved',id,error:error.message});}
 }
};
