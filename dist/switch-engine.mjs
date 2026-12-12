import {getSwitchAssets} from './switch-assets.mjs?v=0.0.1-pwa25';

// The pinned Eden build imports a shared i64 memory (256 to 262144 pages).
// Validate the module shape without reserving its heap while browsing the library.
// Check actual isolation on launch, after the service worker takes control.
export function switchAvailable(){
 try{
  return !!globalThis.navigator?.gpu?.requestAdapter&&'crossOriginIsolated' in globalThis&&
   typeof globalThis.HTMLCanvasElement?.prototype?.transferControlToOffscreen==='function'&&
   typeof Worker==='function'&&WebAssembly.validate(new Uint8Array([
    0,97,115,109,1,0,0,0,5,7,1,7,128,2,128,128,16
   ]));
 }catch{return false;}
}

// The pinned build leaves player 1 disconnected on NRO startup. Its public
// connection API accepts players 2–8; use the first available Pro Controller.
// Programs that exclusively read player 1 cannot receive these controls.
const player=1;
const buttons={a:0,b:1,x:2,y:3,l3:4,r3:5,l:6,r:7,l2:8,r2:9,start:10,select:11,left:12,up:13,right:14,down:15};
const clamp=value=>Math.max(-1,Math.min(1,value||0));
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

export class SwitchEngine{
 constructor({container,onStatus,onError}){
  Object.assign(this,{container,onStatus,onError});
  this.workers=new Set();
  this.keys=new Set();
  this.framesReceived=this.x=this.y=0;
  this.lastSave=new Uint8Array();
  this.saveWrites=Promise.resolve();
  this.loaded=this.running=this.faulted=this.started=false;
 }
 async load(file,save,context){
  this.context=context;
  this.faulted=false;
  const controller=this.controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(Error('Switch 启动超时，请检查内存和程序兼容性')),120000);
  try{
   await Promise.race([
    this.start(file,controller.signal),
    new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(controller.signal.reason),{once:true}))
   ]);
   this.module._eden_set_player_connected(player,1);
   this.loaded=this.started=true;
   this.pause();
  }catch(error){
   this.stop();
   if(error.message?.match(/[\u4e00-\u9fa5]/))throw error;
   throw Error('Eden 启动失败，请检查浏览器兼容性与可用内存');
  }finally{clearTimeout(timer);}
 }
 async start(file,signal){
  if(!switchAvailable())throw Error('Switch 需要 WebGPU 和共享 WebAssembly Memory64');
  if(!globalThis.crossOriginIsolated||typeof SharedArrayBuffer!=='function')throw Error('Switch 需要跨源隔离，请刷新后重试');
  if(!/\.nro$/i.test(file.name)||file.size<128||file.size>64*1024*1024||
     await file.slice(16,20).text()!=='NRO0')throw Error('请使用不超过 64 MB 的 Switch 自制 NRO 程序');
  if(!await navigator.gpu.requestAdapter())throw Error('此设备无法使用 WebGPU');
  this.onStatus?.('正在加载 Eden 内核…');
  const {js,wasm}=await getSwitchAssets(signal);
  signal.throwIfAborted();
  const frame=this.frame=document.createElement('iframe');
  frame.className='core-video';
  frame.tabIndex=-1;
  frame.setAttribute('aria-hidden','true');
  this.container.prepend(frame);
  const win=frame.contentWindow,doc=win.document;
  doc.body.style.cssText='margin:0;overflow:hidden;background:black';
  const canvas=doc.createElement('canvas');
  canvas.id='canvas';
  canvas.width=1280;
  canvas.height=720;
  canvas.style.cssText='display:block;width:100vw;height:100vh';
  doc.body.append(canvas);

  const fatal=()=>{
   if(signal.aborted)return;
   const message='Eden 已停止，请检查程序兼容性、WebGPU 与可用内存';
   if(!this.loaded){this.controller.abort(Error(message));return;}
   this.faulted=true;
   this.stop();
   this.onError?.(message);
  };
  win.addEventListener('error',fatal);
  win.addEventListener('unhandledrejection',fatal);
  const workers=this.workers;
  win.Worker=class extends win.Worker{
   constructor(...args){
    super(...args);
    workers.add(this);
    this.addEventListener('error',fatal);
   }
  };
  // The runtime reuses the script's URL for pthreads. Keep it alive until stop().
  this.scriptURL=URL.createObjectURL(new Blob([js],{type:'text/javascript'}));
  this.wasmURL=URL.createObjectURL(new Blob([wasm],{type:'application/wasm'}));
  await new Promise((resolve,reject)=>{
   const script=doc.createElement('script');
   script.src=this.scriptURL;
   script.onload=resolve;
   script.onerror=()=>reject(Error('Eden 模块加载失败'));
   doc.head.append(script);
  });
  signal.throwIfAborted();
  const log=line=>{
   if(/WebGPU device lost|Failed to initialize GPU|Failed to allocate fallback buffer/.test(line))fatal();
  };
  const vm=await win.createEdenModule({locateFile:()=>this.wasmURL,canvas,print:log,printErr:log,onAbort:fatal});
  signal.throwIfAborted();
  this.module=vm;
  const bytes=new Uint8Array(await file.arrayBuffer());
  signal.throwIfAborted();
  this.onStatus?.('正在启动 Switch 自制程序…');
  vm.FS.mkdirTree('/roms');
  vm.FS.writeFile('/roms/homebrew.nro',bytes);
  this.setMuted(this.muted);
  if(vm.ccall('eden_boot','number',['string'],['/roms/homebrew.nro'])!==0)throw Error('无法启动此 NRO 程序');
  while(!signal.aborted){
   const state=vm._eden_get_state();
   if(state===4||state===5)throw Error('此 NRO 程序未能在 Eden 上运行');
   if(state===2&&vm._eden_get_game_frames()>0)return;
   await sleep(80);
  }
  signal.throwIfAborted();
 }
 position(screen,width,height){
  if(!this.frame)return;
  const {x,y,width:w,height:h}=screen;
  const style='left:'+x/width*100+'%;top:'+y/height*100+'%;width:'+w/width*100+'%;height:'+h/height*100+'%';
  if(this.style!==style){this.frame.style.cssText=style;this.style=style;}
 }
 presentFrame(){
  if(!this.running)return;
  this.framesReceived=this.module._eden_get_game_frames();
  if(this.module._eden_get_state()>=4){
   this.faulted=true;
   this.stop();
   this.onError?.('Switch 程序已停止');
  }
 }
 setInput(keys,touch,axes){
  if(!this.loaded)return;
  for(const key of this.keys)if(!keys.has(key)&&Object.hasOwn(buttons,key))this.module._eden_set_button(player,buttons[key],0);
  for(const key of keys)if(!this.keys.has(key)&&Object.hasOwn(buttons,key))this.module._eden_set_button(player,buttons[key],1);
  this.keys=new Set(keys);
  const x=clamp(axes?.x),y=-clamp(axes?.y);
  if(this.x!==x||this.y!==y){
   this.module._eden_set_stick(player,0,x,y);
   this.x=x;
   this.y=y;
  }
 }
 sound(){
  if(!this.muted)this.module?._eden_resume_audio();
 }
 setMuted(value){
  this.muted=!!value;
  this.module?._eden_set_audio_volume(100,value?1:0);
  if(!value&&this.running)this.sound();
 }
 resume(){
  if(!this.loaded||this.running)return;
  this.module._eden_resume();
  this.running=true;
  this.sound();
 }
 pause(){
  if(!this.loaded)return;
  this.setInput(new Set());
  this.module._eden_pause();
  this.running=false;
 }
 async readSave(){return new Uint8Array();}
 async save(){}
 stop(){
  this.running=this.loaded=this.started=false;
  this.controller?.abort();
  this.keys.clear();
  for(const worker of this.workers)worker.terminate();
  this.workers.clear();
  this.frame?.remove();
  for(const url of [this.scriptURL,this.wasmURL])if(url)URL.revokeObjectURL(url);
  this.scriptURL=this.wasmURL=this.frame=this.module=this.style=null;
  this.framesReceived=this.x=this.y=0;
 }
}
