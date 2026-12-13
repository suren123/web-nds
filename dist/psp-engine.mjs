// PPSSPP 1.20.4-wasm (SDL2/WebGL 2). Keep the emulator's canvas, gamepad,
// MEMFS, worker pool and audio inside an individual game session.
import {pspAssets} from './psp-assets.mjs?v=0.0.1-pwa31';
import {packPSPSave,restorePSPSave} from './psp-save.mjs?v=0.0.1-pwa31';
import {fileExtension} from './systems.mjs?v=0.0.1-pwa31';

const ROOT='/home/web_user/.config/ppsspp/PSP', SAVES=ROOT+'/SAVEDATA';
// SDL reads the browser's standard gamepad layout, including analog values.
const PAD=['b','a','y','x','l','r',null,null,'select','start',null,null,'up','down','left','right',null];
const config='[General]\nFirstRun = False\nCheckForNewVersion = False\n[Control]\nShowTouchControls = False\n[Graphics]\nInternalResolution = 1\nDisplayRefreshRate = 60\n[Sound]\nAudioBufferSize = 1024\n';

export class PSPEngine {
 constructor({container,onError,onStatus,onSave}){
  Object.assign(this,{container,onError,onStatus,onSave});
  this.saveWrites=Promise.resolve();
  this.framesReceived=0;
  this.running=this.loaded=this.faulted=this.started=false;
  this.lastSave=new Uint8Array();
  this.urls=[];
 }
 sound(){
  try{
   if(!this.audio||this.audio.state==='closed')this.audio=new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'});
   this.audio.resume().catch(()=>{});
  }catch{this.onStatus?.('声音暂不可用');}
 }
 setMuted(muted){
  this.muted=muted;
  if(this.gain)this.gain.gain.value=muted?0:1;
 }
 async load(file,save,context){
  this.context=context;
  this.lastSave=save?.slice()||new Uint8Array();
  const controller=this.controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(Error('PSP 启动超时，请重试')),120000);
  try{
   if(!globalThis.crossOriginIsolated||typeof SharedArrayBuffer==='undefined')throw Error('PSP 需要支持多线程的浏览器');
   await Promise.race([
    this.start(file,save,controller.signal),
    new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(controller.signal.reason),{once:true})),
   ]);
   this.loaded=true;
  }catch(error){
   this.stop();
   if(error?.message?.match(/[\u4e00-\u9fa5]/))throw error;
   throw Error('PSP 启动失败，请检查网络和设备内存');
  }finally{
   clearTimeout(timeout);
   this.restoreWorkspace?.();
   this.restoreWorkspace=null;
  }
 }
 async start(file,save,signal){
  const {js,wasm,data}=await pspAssets(signal,this.onStatus);
  this.onStatus?.('正在载入游戏…');
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  // A zero-sized SDL viewport at startup leaves some WebKit contexts black
  // after the workspace appears. Give the hidden host layout but no hit area.
  const workspace=this.container.closest('[hidden]');
  if(workspace){
   const style=workspace.style.cssText;
   workspace.style.cssText='display:block!important;position:fixed;top:0;left:0;width:480px;height:272px;pointer-events:none;opacity:0';
   this.restoreWorkspace=()=>{workspace.style.cssText=style;};
  }
  const frame=this.frame=document.createElement('iframe');
  frame.className='core-video';
  frame.tabIndex=-1;
  frame.setAttribute('aria-hidden','true');
  // SDL tries to enter system fullscreen on small displays. Keep it in the
  // user's chosen screen rectangle so the surrounding controls stay tappable.
  frame.allow="fullscreen 'none'";
  frame.width=480;
  frame.height=272;
  this.container.prepend(frame);
  const win=frame.contentWindow,doc=win.document;
  doc.body.style.cssText='margin:0;overflow:hidden;background:black';
  // WebKit logs a policy error each time the SDL canvas probes the
  // optional fullscreen API. Tell this guest document it is unavailable.
  Object.defineProperty(doc,'fullscreenEnabled',{value:false});
  const canvas=doc.createElement('canvas');
  canvas.id='canvas';
  canvas.width=480;
  canvas.height=272;
  canvas.style.cssText='display:block;width:100vw;height:100vh';
  doc.body.append(canvas);
  const pad=this.pad={
   id:'Web Arcade (STANDARD GAMEPAD)',index:0,mapping:'standard',timestamp:1,connected:true,
   axes:[0,0,0,0],buttons:PAD.map(()=>({value:0,pressed:false,touched:false}))
  };
  win.navigator.getGamepads=()=>[pad];
  const url=(buffer,type)=>{
   const src=URL.createObjectURL(new Blob([buffer],{type}));
   this.urls.push(src);
   return src;
  };
  const wasmURL=url(wasm,'application/wasm');
  const fatal=()=>{
   if(signal.aborted||this.faulted)return;
   const message='PSP 内核停止，请检查游戏格式和设备内存';
   if(!this.loaded){this.controller.abort(Error(message));return;}
   this.faulted=true;
   this.pause();
   this.loaded=false;
   this.onError?.(message);
  };
  win.addEventListener('error',fatal);
  win.addEventListener('unhandledrejection',fatal);
  canvas.addEventListener('webglcontextlost',fatal);
  const path='/games/game.'+fileExtension(file.name);
  await new Promise((resolve,reject)=>{
   const log=line=>{
    if(String(line).includes('Booted '+path)){
     this.started=true;
     resolve();
    }
   };
   win.Module={
    canvas,arguments:['--dpi','1','--xres','480','--yres','272',path],
    webglContextAttributes:{powerPreference:'high-performance',antialias:false,alpha:false,depth:true,stencil:true},
    SDL2:this.audio?{audioContext:this.audio}:{},
    locateFile:()=>wasmURL,getPreloadedPackage:()=>data,
    print:log,printErr:log,onAbort:fatal,
    preRun:[()=>{
     try{
      const fs=this.fs=win.FS;
      fs.mkdirTree(ROOT+'/SYSTEM');
      fs.writeFile(ROOT+'/SYSTEM/ppsspp.ini',config);
      if(save?.length)restorePSPSave(fs,save,SAVES);
      fs.mkdirTree('/games');
      fs.writeFile(path,bytes,{canOwn:true});
     }catch(error){reject(error);throw error;}
    }],
    onRuntimeInitialized:()=>{
     // Skip the emulator step while paused. Restarting the Emscripten
     // timer after it has been torn down can strand the audio worker.
     win.MainLoop.preMainLoop.push(()=>!this.started||this.running);
     // Count completed native main-loop callbacks, not browser refreshes.
     win.MainLoop.postMainLoop.push(()=>{
      if(this.running)this.framesReceived++;
     });
    },
   };
   const script=doc.createElement('script');
   script.src=url(js,'text/javascript');
   script.onerror=fatal;
   doc.head.append(script);
  });
  signal.throwIfAborted();
  this.module=win.Module;
  const sdl=this.module.SDL2;
  if(sdl?.audioContext&&sdl.audio?.scriptProcessorNode){
   this.audio=sdl.audioContext;
   const output=sdl.audio.scriptProcessorNode;
   this.gain=this.audio.createGain();
   this.setMuted(this.muted);
   output.disconnect();
   output.connect(this.gain);
   this.gain.connect(this.audio.destination);
  }
  // Preserve Safari's tap-primed context when the next step is resume().
  if(document.hidden)this.audio?.suspend().catch(()=>{});
 }
 position(screen,width,height){
  if(!this.frame)return;
  const {x,y,width:w,height:h}=screen;
  const style='left:'+x/width*100+'%;top:'+y/height*100+'%;width:'+w/width*100+'%;height:'+h/height*100+'%';
  if(this.style!==style){this.frame.style.cssText=style;this.style=style;}
 }
 presentFrame(){}
 setInput(keys,touch,axes){
  if(!this.pad)return;
  const pad=this.pad;
  pad.axes[0]=axes?.x||0;
  pad.axes[1]=axes?.y||0;
  for(let i=0;i<PAD.length;i++){
   const b=pad.buttons[i];
   b.pressed=b.touched=keys.has(PAD[i]);
   b.value=Number(b.pressed);
  }
  pad.timestamp++;
 }
 resume(){
  if(!this.loaded||this.running)return;
  this.sound();
  this.running=true;
  this.timer=setInterval(()=>this.save().catch(()=>this.onError?.('PSP 存档保存失败')),15000);
 }
 pause({persist=false}={}){
  this.setInput(new Set());
  this.running=false;
  clearInterval(this.timer);
  this.audio?.suspend().catch(()=>{});
  if(persist)return this.save();
 }
 async readSave(){
  return this.fs&&this.started?packPSPSave(this.fs,SAVES):this.lastSave.slice();
 }
 async save(){
  if(!this.loaded||!this.started)return;
  const bytes=packPSPSave(this.fs,SAVES);
  if(!bytes.length||bytes.length===this.lastSave.length&&bytes.every((b,i)=>b===this.lastSave[i]))return;
  const persist=async()=>{
   await this.onSave(bytes,this.context,undefined,true);
   this.lastSave=bytes;
  };
  const pending=this.saveWrites.then(persist,persist);
  this.saveWrites=pending.catch(()=>{});
  return pending;
 }
 stop(){
  this.controller?.abort();
  clearInterval(this.timer);
  this.running=this.loaded=this.started=false;
  this.module?.pauseMainLoop();
  this.audio?.close().catch(()=>{});
  this.frame?.remove();
  this.urls.splice(0).forEach(src=>URL.revokeObjectURL(src));
  this.frame=this.fs=this.module=this.gain=this.audio=this.pad=this.style=null;
  this.framesReceived=0;
 }
}
