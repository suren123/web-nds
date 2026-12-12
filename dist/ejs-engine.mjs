// Headless EmulatorJS 4.2.3. Use its GameManager, core settings and RetroArch
// runtime, with our own player, single source of saves, controls and audio focus.
import {getEJSAssets} from './ejs-assets.mjs?v=0.0.1-pwa24';
import {SYSTEMS,inputMap,fileExtension} from './systems.mjs?v=0.0.1-pwa24';

function scriptURL(bytes){
 return URL.createObjectURL(new Blob([bytes],{type:'text/javascript'}));
}

async function installScript(doc,bytes){
 const url=scriptURL(bytes);
 try{
  await new Promise((resolve,reject)=>{
   const script=doc.createElement('script');
   script.onload=resolve;
   script.onerror=()=>reject(Error('加载模拟器组件失败'));
   script.src=url;
   doc.head.append(script);
  });
 }finally{URL.revokeObjectURL(url);}
}

// Use the official release's 7z worker only for verified core bytes. Never
// extract user-controlled paths or executable code from an imported game.
async function unpack({archive,extractor},signal){
 const url=scriptURL(extractor);
 let worker;
 try{
  worker=new Worker(url);
  return await new Promise((resolve,reject)=>{
   const result={};
   const abort=()=>reject(signal.reason);
   signal.addEventListener('abort',abort,{once:true});
   worker.onerror=()=>reject(Error('内核解压失败'));
   worker.onmessage=({data})=>{
    if(data.t===2){
     if(data.file.endsWith('.wasm'))result.wasm=data.data;
     if(data.file.endsWith('.js'))result.js=data.data;
     if(data.file==='core.json')result.info=JSON.parse(new TextDecoder().decode(data.data));
    }else if(data.t===1){
     signal.removeEventListener('abort',abort);
     resolve(result);
    }
   };
   worker.postMessage(archive,[archive.buffer]);
  });
 }finally{worker?.terminate();URL.revokeObjectURL(url);}
}

function snapshotError(){
 return Object.assign(Error('快照无法读取'),{code:'SNAPSHOT_INVALID'});
}

export class EJSEngine {
 constructor({container,onStatus,onError,onSave}){
  Object.assign(this,{container,onStatus,onError,onSave});
  this.saveWrites=Promise.resolve();
  this.keys=new Set();
  this.framesReceived=0;
  this.loaded=this.running=this.faulted=false;
  this.lastSave=new Uint8Array();
 }
 // Safari can require creation and resume during the original Play tap,
 // before a download, rotation or IndexedDB lookup consumes user activation.
 sound(){
  // The OpenAL clock also paces the core. Mute the gain, never the clock.
  try{
   if(!this.audio||this.audio.state==='closed'){
    this.audio=new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'});
   }
   this.audio.resume().catch(()=>{});
  }catch{this.onStatus?.('声音暂不可用');}
 }
 setMuted(value){
  this.muted=value;
  const gain=this.module?.AL?.currentCtx?.gain;
  if(gain)gain.gain.value=value?0:1;
 }
 async load(file,save,context,state){
  this.context=context;
  this.started=false;
  this.map=inputMap(context.system);
  this.lastSave=save?.slice()||new Uint8Array();
  this.faulted=false;
  const controller=this.controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(Error('内核启动超时，请重新打开游戏')),60000);
  try{
   await Promise.race([
    this.start(file,save,state,controller.signal),
    new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(controller.signal.reason),{once:true}))
   ]);
   this.loaded=true;
  }catch(error){
   this.stop();
   if(error.code==='SNAPSHOT_INVALID'||error.message?.match(/[\u4e00-\u9fa5]/))throw error;
   throw Error('游戏启动失败，请检查游戏格式及设备内存');
  }finally{clearTimeout(timer);}
 }
 async start(file,save,state,signal){
  const {core}=SYSTEMS[this.context.system];
  const assets=await getEJSAssets(core,{signal,onStatus:this.onStatus});
  signal.throwIfAborted();
  const frame=this.frame=document.createElement('iframe');
  frame.className='core-video';
  frame.tabIndex=-1;
  frame.setAttribute('aria-hidden','true');
  this.container.prepend(frame);
  // A disposable realm keeps the Emscripten global, listeners, GL context,
  // animation loop and virtual files local to one game session.
  const win=frame.contentWindow,doc=win.document;
  doc.body.style.cssText='margin:0;overflow:hidden;background:black';
  const canvas=doc.createElement('canvas');
  canvas.id='canvas';
  const [w,h]=this.context.system==='gba'?[480,320]:
   ['gb','gbc'].includes(this.context.system)?[320,288]:[640,480];
  canvas.width=w;
  canvas.height=h;
  frame.width=w;
  frame.height=h;
  canvas.style.cssText='display:block;width:100vw;height:100vh;image-rendering:pixelated';
  doc.body.append(canvas);
  const [bundle]=await Promise.all([unpack(assets,signal),installScript(doc,assets.script)]);
  signal.throwIfAborted();
  const {info,js,wasm}=bundle;
  if(info?.name!==core||!js||!wasm)throw Error('内核文件不匹配');
  await installScript(doc,js);
  signal.throwIfAborted();
  if(this.audio){
   const primed=this.audio;
   win.AudioContext=function(){return primed;};
  }
  const fatal=()=>{
   if(signal.aborted)return;
   const message='模拟器内核停止，请重新载入游戏';
   if(!this.loaded){this.controller.abort(Error(message));return;}
   this.faulted=true;
   this.running=this.loaded=false;
   clearInterval(this.autoSave);
   this.audio?.suspend().catch(()=>{});
   this.onError?.(message);
  };
  win.addEventListener('error',fatal);
  canvas.addEventListener('webglcontextlost',fatal);
  const module=await win.EJS_Runtime({
   noInitialRun:true,wasmBinary:wasm,canvas,callbacks:{},parent:doc.body,
   getSavExt:()=>'.srm',onAbort:fatal,print:()=>{},printErr:()=>{}
  });
  signal.throwIfAborted();
  this.module=module;
  const host=Object.assign(Object.create(win.EmulatorJS.prototype),{
   config:{system:core,disableLocalStorage:true},defaultCoreOpts:info.options,retroarchOpts:info.retroarchOpts
  });
  const manager=this.manager=new win.EJS_GameManager(module,host);
  // Use per-session MEMFS instead of the shared EmulatorJS IDBFS mount.
  const fs=manager.FS;
  manager.mkdir('/data');
  manager.mkdir('/data/saves');

  const path='/game.'+fileExtension(file.name);
  const data=new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  fs.writeFile(path,data,{canOwn:true});
  module.callMain([path]);
  signal.throwIfAborted();
  module.resumeMainLoop();
  manager.toggleMainLoop(0);
  if(!manager.getSaveFilePath()||!manager.supportsStates())throw Error('此游戏无法在当前内核运行');
  if(save?.length){
   fs.writeFile(manager.getSaveFilePath(),save);
   manager.loadSaveFiles();
  }
  this.audio=module.AL?.currentCtx?.audioCtx||this.audio;
  this.setMuted(this.muted);
  if(state){
   try{
    // This build queues loads and returns 0 even on success. Reject bad
    // RetroArch headers and truncated memory blocks before invoking it.
    const header=new TextDecoder().decode(state.subarray(0,12));
    const size=new DataView(state.buffer,state.byteOffset).getUint32(12,true);
    if(header!=='RASTATE\x01MEM '||!size||size>state.length-16)throw snapshotError();
    manager.loadState(state);
   }catch{throw snapshotError();}
  }
 }
 position(screen,width,height){
  if(!this.frame)return;
  const {x,y,width:w,height:h}=screen;
  const style='left:'+x/width*100+'%;top:'+y/height*100+'%;width:'+w/width*100+'%;height:'+h/height*100+'%';
  if(this.style!==style){this.frame.style.cssText=style;this.style=style;}
 }
 presentFrame(){
  if(!this.running)return;
  this.framesReceived=this.manager.getFrameNum();
  if(this.framesReceived>1)this.started=true;
 }
 setInput(keys){
  if(!this.loaded)return;
  for(const key of this.keys)if(!keys.has(key)&&Object.hasOwn(this.map,key))this.manager.simulateInput(0,this.map[key],0);
  for(const key of keys)if(!this.keys.has(key)&&Object.hasOwn(this.map,key))this.manager.simulateInput(0,this.map[key],1);
  this.keys=new Set(keys);
 }
 resume(){
  if(!this.loaded||this.running)return;
  this.sound();
  this.manager.toggleMainLoop(1);
  this.running=true;
  this.autoSave=setInterval(()=>{
   if(this.running&&!this.saving)this.save({captureState:true}).catch(()=>this.onError?.('最新快照未能保存'));
  },15000);
 }
 pause({persist=false,captureState=false}={}){
  if(!this.loaded)return;
  this.setInput(new Set());
  this.running=false;
  clearInterval(this.autoSave);
  this.manager.toggleMainLoop(0);
  this.audio?.suspend().catch(()=>{});
  if(persist)return this.save({captureState});
 }
 battery(){
  if(this.loaded&&this.started){
   const bytes=this.manager.getSaveFile();
   if(bytes?.length)this.lastSave=new Uint8Array(bytes);
  }
  return this.lastSave;
 }
 async readSave(){return this.battery().slice();}
 async save({captureState=false}={}){
  // RetroArch applies a queued restore during its first frame. Suspending
  // sooner must leave the previous checkpoint and battery intact.
  if(!this.loaded||!this.started)return;
  // Capture synchronously before Safari can freeze a background page.
  const bytes=this.battery(),context=this.context;
  const snapshot=captureState?new Uint8Array(this.manager.getState()):undefined;
  if(captureState&&!snapshot?.length)throw Error('未能生成游戏快照');
  const persist=()=>this.onSave(bytes,context,snapshot,false);
  this.saving=true;
  const pending=this.saveWrites.then(persist,persist);
  this.saveWrites=pending.catch(()=>{});
  try{await pending;}finally{this.saving=false;}
 }
 stop(){
  this.running=this.loaded=false;
  this.controller?.abort();
  clearInterval(this.autoSave);
  this.keys.clear();
  this.module?.pauseMainLoop?.();
  this.audio?.close().catch(()=>{});
  this.frame?.remove();
  this.frame=this.manager=this.module=this.audio=this.style=null;
  this.framesReceived=0;
 }
}
