import {getThreeAssets,isThreeSave} from './three-assets.mjs?v=0.0.1-pwa27';
import {inputMap} from './systems.mjs?v=0.0.1-pwa27';
export {isThreeSave};

// Indices (32-bit words) of GAEMBOY's 360-byte SharedState, checked by worker.
const FB_WIDTH=2,FB_HEIGHT=3,FB_PTR=4,BUTTONS=6,TOUCH_X=7,TOUCH_Y=8,TOUCH_DOWN=9,
      CIRCLE_X=10,CIRCLE_Y=11,FRAME=1,AUDIO_PTR=85,AUDIO_FRAMES=86,AUDIO_WRITE=87,AUDIO_READ=88;
const axis=value=>Math.round(32767*Math.max(-1,Math.min(1,value||0)));
const surface=width=>Object.assign(document.createElement('canvas'),{width,height:240});

export class ThreeEngine{
 constructor({onSave,onStatus,onError}){
  Object.assign(this,{onSave,onStatus,onError});
  this.screens=[surface(400),surface(320)];
  this.ctx=this.screens.map(c=>c.getContext('2d',{alpha:false}));
  this.saveWrites=Promise.resolve();
  this.lastSave=new Uint8Array();
  this.pending=new Map();
  this.seq=this.framesReceived=0;
  this.loaded=this.running=this.started=this.faulted=false;
 }
 sound(){
  if(this.muted)return;
  try{
   if(!this.audio||this.audio.state==='closed'){
    this.audio=new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'});
   }
   this.audio.resume().catch(()=>{});
   if(this.audioCode&&!this.node&&!this.settingAudio)this.setupAudio(this.audio);
  }catch{this.onStatus?.('声音暂不可用');}
 }
 async setupAudio(audio){
  this.settingAudio=true;
  const url=URL.createObjectURL(new Blob([this.audioCode],{type:'text/javascript'}));
  try{
   await audio.audioWorklet.addModule(url);
   if(audio!==this.audio||!this.memory)return;
   this.node=new AudioWorkletNode(audio,'gaemboy3ds-audio',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});
   this.node.port.postMessage({type:'init',buffer:this.memory.buffer,state:this.base,srcRate:32728,
    ringPtr:this.words[AUDIO_PTR],ringFrames:this.words[AUDIO_FRAMES]});
   this.node.connect(audio.destination);
   this.setMuted(this.muted);
  }catch{
   if(audio===this.audio){this.audioCode=null;this.onStatus?.('此浏览器无法播放 3DS 音频');}
  }finally{URL.revokeObjectURL(url);this.settingAudio=false;}
 }
 setMuted(value){
  this.muted=value;
  this.node?.port.postMessage({type:'mute',muted:value});
  if(this.words)Atomics.store(this.words,AUDIO_READ,Atomics.load(this.words,AUDIO_WRITE));
 }
 async load(file,save,context,state){
  const controller=this.controller=new AbortController();
  const {signal}=controller;
  this.context=context;
  this.lastSave=save?.slice()||new Uint8Array();
  this.faulted=this.started=false;
  const timer=setTimeout(()=>controller.abort(Error('3DS 内核启动超时，请重新打开游戏')),60000);
  try{
   if(!globalThis.crossOriginIsolated||typeof SharedArrayBuffer==='undefined'){
    throw Error('3DS 需要跨源隔离。请关闭并重新打开应用，或使用支持共享内存的浏览器');
   }
   if(save?.length&&!isThreeSave(save))throw Error('3DS 存档格式无效');
   await Promise.race([
    this.boot(file,save,state,signal),
    new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
   ]);
   this.loaded=true;
  }catch(error){
   this.stop();
   if(error?.code==='SNAPSHOT_INVALID'||/[\u4e00-\u9fff]/.test(error?.message))throw error;
   throw Error('3DS 启动失败，请检查未加密的游戏文件和设备可用内存');
  }finally{clearTimeout(timer);}
 }
 async boot(file,save,state,signal){
  const {js,wasm,audio}=await getThreeAssets(signal,this.onStatus);
  signal.throwIfAborted();
  this.audioCode=audio;
  const source=this.source=Object.assign(surface(400),{height:480});
  let canvas;
  try{canvas=source.transferControlToOffscreen?.();}catch{/* Software renderer. */}
  const worker=this.worker=new Worker(new URL('./three-worker.mjs?v=0.0.1-pwa27',import.meta.url),{type:'module'});
  await new Promise((resolve,reject)=>{
   const fail=message=>{
    if(signal.aborted)return;
    const error=Error(message||'3DS 内核异常停止，请重新载入游戏');
    if(!this.loaded){reject(error);return;}
    this.faulted=true;
    this.stop();
    this.onError?.(error.message);
   };
   worker.onerror=event=>{event.preventDefault();fail();};
   worker.onmessageerror=()=>fail();
   worker.onmessage=({data:d})=>{
    if(signal.aborted)return;
    if(d.type==='ready'){
     this.memory=d.memory;
     this.base=d.base;
     this.words=new Int32Array(d.memory.buffer,d.base,90);
     this.gpu=d.gpu;
     if(!this.gpu){
      // A transferred canvas cannot acquire a new 2D context. This occurs
      // on WebKit builds with OffscreenCanvas but without worker WebGL2.
      this.source=Object.assign(surface(400),{height:480});
      this.soft=this.source.getContext('2d');
     }
     resolve();
    }else if(d.type==='saved'){
     const item=this.pending.get(d.id);
     if(!item)return;
     this.pending.delete(d.id);
     clearTimeout(item.timer);
     if(d.error)item.reject(Error(d.error));else item.resolve(d);
    }else if(d.type==='invalid')reject(Object.assign(Error('3DS 快照无法读取'),{code:'SNAPSHOT_INVALID'}));
    else if(d.type==='failed')fail(d.message);
   };
   worker.postMessage({type:'boot',file,save,state,canvas,js,wasm},[js.buffer,wasm.buffer,...canvas?[canvas]:[]]);
  });
 }
 setInput(keys,touch,axes){
  if(!this.loaded)return;
  const pad=inputMap('3ds');
  let mask=0;
  for(const key of keys){
   if(!Object.hasOwn(pad,key))continue;
   mask|=1<<pad[key];
  }
  const words=this.words;
  Atomics.store(words,BUTTONS,mask);
  Atomics.store(words,CIRCLE_X,axis(axes?.x));
  Atomics.store(words,CIRCLE_Y,axis(axes?.y));
  // Libretro pointer coordinates span the combined 400×480 image. The
  // 320×240 lower screen starts at (40,240) beneath the upper display.
  if(touch){
   Atomics.store(words,TOUCH_X,axis(((touch.x+0.5)/256-0.5)*1.6));
   Atomics.store(words,TOUCH_Y,axis((touch.y+0.5)/192));
  }
  Atomics.store(words,TOUCH_DOWN,touch?1:0);
 }
 presentFrame(){
  if(!this.running)return;
  const seq=Atomics.load(this.words,FRAME)>>>0;
  if(seq===this.framesReceived)return;
  const w=this.words[FB_WIDTH],h=this.words[FB_HEIGHT];
  if(w!==400||h!==480)return;
  if(!this.gpu){
   const pixels=new Uint8ClampedArray(this.memory.buffer,this.words[FB_PTR]>>>0,w*h*4);
   this.image??=this.soft.createImageData(w,h);
   this.image.data.set(pixels);
   this.soft.putImageData(this.image,0,0);
  }
  this.ctx[0].drawImage(this.source,0,0,400,240,0,0,400,240);
  this.ctx[1].drawImage(this.source,40,240,320,240,0,0,320,240);
  this.framesReceived=seq;
  this.started=true;
 }
 resume(){
  if(!this.loaded||this.running)return;
  this.sound();
  this.worker.postMessage({type:'run',running:true});
  this.running=true;
  // Serializing a 3DS state can stall emulation. Keep periodic writes light
  // and take snapshots only at explicit checkpoints and lifecycle boundaries.
  this.autoSave=setInterval(()=>{
   if(!this.pending.size)this.save().catch(()=>this.onStatus?.('3DS 存档写入失败'));
  },30000);
 }
 pause({persist=false,captureState=false}={}){
  if(!this.loaded)return;
  this.setInput(new Set());
  this.running=false;
  clearInterval(this.autoSave);
  this.worker.postMessage({type:'run',running:false});
  this.audio?.suspend().catch(()=>{});
  if(persist)return this.save({captureState});
 }
 async capture(captureState){
  const id=++this.seq;
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{
    this.pending.delete(id);
    reject(Error('3DS 存档超时'));
   },30000);
   this.pending.set(id,{resolve,reject,timer});
   this.worker.postMessage({type:'save',id,captureState});
  });
 }
 async readSave(){
  if(this.loaded&&this.started)this.lastSave=(await this.capture(false)).bytes;
  return this.lastSave.slice();
 }
 async save({captureState=false}={}){
  if(!this.loaded||!this.started)return;
  const context=this.context;
  const task=async()=>{
   const {bytes,state}=await this.capture(captureState);
   this.lastSave=bytes;
   await this.onSave(bytes,context,state,false);
   if(captureState&&!state?.length)throw Error('3DS 游戏内存档已写入，快照生成失败');
  };
  const write=this.saveWrites.then(task,task);
  this.saveWrites=write.catch(()=>{});
  return write;
 }
 stop(){
  this.controller?.abort();
  this.worker?.terminate();
  for(const item of this.pending.values()){
   clearTimeout(item.timer);
   item.reject(Error('3DS 模拟器已关闭'));
  }
  this.pending.clear();
  clearInterval(this.autoSave);
  this.node?.disconnect();
  this.audio?.close().catch(()=>{});
  this.worker=this.node=this.audio=this.audioCode=this.source=this.soft=this.words=this.memory=null;
  this.running=this.loaded=this.started=false;
  this.framesReceived=0;
 }
}
