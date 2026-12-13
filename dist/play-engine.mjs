// Play! 0.77-20-gc15873b5. scripts/prepare-play.py stages this build and
// its license. Keep the optional PS2 download separate from PWA installation.
const standard={base:new URL('./play/',import.meta.url),version:'c15873b5',assets:{
 'Play.js':[206594,'ff2b26ab864d39a6da817b6815614fdd84b98fe3948e8a6272fca4d43b6954b3'],
 'Play.wasm':[2211871,'1261215ca7eb593d18a2a73516cb5d5a864d137700f3ca1329bb3ac1e322d0a7']
}};
// Built from the same upstream commit by scripts/build-play-mobile.py.
// Keep the official build and its offline cache independent of this experiment.
const mobile={base:new URL('./play-mobile/',import.meta.url),version:'c15873b5-mobile1',assets:{
 'Play.js':[206290,'9a92dcab61e8ab0a9d8868aa42d73b364ff6e9f2a32d0f7dee9b326469a6c394'],
 'Play.wasm':[2241291,'f5a73f05004c27200e8096bb2c885bbe1f015ce0af6c5f283acaf9d32c7ba4f6']
}};
const gs={base:new URL('./play-gs/',import.meta.url),version:'c15873b5-gs1',assets:{
 'Play.js':[205102,'c47a0406b90b0370c598f2856daa3672408791a45c9a206503510263ea7ef5dd'],
 'Play.wasm':[2243775,'7df7922f38d751a31364a053b1d0c2741e8631ca4c3bf92d78f5e8fb253f31b3']
}};
const ios={base:new URL('./play-ios/',import.meta.url),version:'c15873b5-ios4',assets:{
 'Play.js':[205505,'442571afcefab29e32ed4562cf5359918f1b850d54758654713a1d2e19edbccb'],
 'Play.wasm':[2270507,'32dc67ede0566deec031915fe70e2a19076369604c8a0560d5cef2d2529bca0a']
}};
// An app update can arrive before the first online launch of this core.
// In that case reuse only a complete, verified pair from an older cache.
const previousIOS={base:new URL('./play-ios/',import.meta.url),version:'c15873b5-ios3',assets:{
 'Play.js':[205335,'8eb7feebbf48bad5c0e962626dcfdd45ec8c8e18ccd2fe505d763b741d7f2ea4'],
 'Play.wasm':[2265924,'2fe9c80e0fc56922142dc2e0fd5393c15ed2dff3f0522147f4d7e8aa48fcd3f4']
}};
const ios2={base:new URL('./play-ios/',import.meta.url),version:'c15873b5-ios2',assets:{
 'Play.js':[205492,'50f55568f14f23e8251e5b3f68992b3cdea9a9639d180eeab165f235c5aea0e5'],
 'Play.wasm':[2264796,'39619df3635db41033cec31f7b96758374d927fec2eca1e6c56e96c42092cbab']
}};
const legacyIOS={base:new URL('./play-ios/',import.meta.url),version:'c15873b5-ios1',assets:{
 'Play.js':[205492,'034ca48f4ddc3ab8ab9a2f21221a0c55b7ab72a64489ad2e1df4c467ef3c62bb'],
 'Play.wasm':[2258350,'48d526ba6c51fb4172794e44ac7045895e448bcb1f9df9d8b1237d2f82ba9409']
}};
// iPadOS can identify itself as desktop Safari. Keep the iOS build opt-in
// and out of desktop and Android downloads, even after restoring a backup.
export function iosWebKit(nav=globalThis.navigator){
 const ua=nav?.userAgent||'';
 return /AppleWebKit\//.test(ua)&&!/(?:Chrome|Chromium|Firefox)\/|Android/i.test(ua)&&
  (/iPhone|iPad|iPod/i.test(ua)||(nav.platform==='MacIntel'&&nav.maxTouchPoints>1));
}
export function playMode(mode,nav){
 if(mode==='ios'&&!iosWebKit(nav))return 'gs';
 return mode||'standard';
}
async function readAsset({base,version,assets},name,signal,cachedOnly=false){
 const cacheName='web-nds-play:'+base.pathname+':'+version;
 const [size,hash]=assets[name],url=new URL(name,base);
 async function verify(response){
  if(!response?.ok||response.redirected)return;
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length!==size)return;
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  if(Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')===hash)return bytes;
 }
 let cache;
 try{
  cache=await caches.open(cacheName);
  const cached=await verify(await cache.match(url));
  if(cached)return cached;
 }catch{/* Storage can be disabled. */}
 signal.throwIfAborted();
 if(cachedOnly)return;
 const response=await fetch(url,{signal,cache:'no-store',redirect:'error',credentials:'omit'})
  .catch(()=>{throw Error('无法载入 Play! 内核，请联网重试');});
 if(!response.ok)throw Error('此站点暂未提供 Play! 内核');
 const bytes=await verify(response);
 if(!bytes)throw Error('Play! 内核校验失败');
 try{await cache?.put(url,new Response(bytes));}catch{/* This session can still run. */}
 return bytes;
}

// Play! maps its memory cards to two directories, not a raw PCSX2 image.
// .playcard v1 = magic, little-endian index length, UTF-8 JSON index, file data.
// Only rebuild ordinary files and directories below the two card roots.
const vfs='/home/web_user/.local/share/Play Data Files/vfs/';
const roots=['mc0','mc1'],magic='PLAYCARD1',maxSave=16*1024*1024;
const badCard=()=>Error('Play! 记忆卡文件无效');
function parseCard(bytes){
 const decoder=new TextDecoder('utf-8',{fatal:true});
 if(!(bytes instanceof Uint8Array)||bytes.length>maxSave||decoder.decode(bytes.subarray(0,9))!==magic)throw badCard();
 const start=13+new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(9,true);
 if(start>bytes.length||start>1024*1024)throw badCard();
 const entries=JSON.parse(decoder.decode(bytes.subarray(13,start)));
 if(!Array.isArray(entries)||entries.length>4096)throw badCard();
 const dirs=new Set(roots),seen=new Set();
 let offset=start;
 for(const entry of entries){
  if(!Array.isArray(entry)||entry.length!==2)throw badCard();
  const [path,length]=entry;
  if(typeof path!=='string'||path.length>512||seen.has(path))throw badCard();
  const parts=path.split('/'),name=parts.pop();
  if(!dirs.has(parts.join('/'))||parts.length>8||!name||name==='.'||name==='..'||name==='__proto__'||/[\0\\]/.test(name))throw badCard();
  seen.add(path);
  if(length===null)dirs.add(path);
  else{
   if(!Number.isSafeInteger(length)||length<0||length>bytes.length-offset)throw badCard();
   entry[1]=bytes.subarray(offset,offset+length);
   offset+=length;
  }
 }
 if(offset!==bytes.length)throw badCard();
 return entries;
}
export function validatePlaySave(bytes){
 try{parseCard(bytes);return true;}catch{return false;}
}
function packCard(fs,previous){
 const entries=[];
 let total=0;
 function visit(path){
  for(const name of fs.readdir(vfs+path).sort()){
   if(name==='.'||name==='..')continue;
   const file=path+'/'+name,stat=fs.lstat(vfs+file);
   if(entries.length>=4096||file.split('/').length>9)throw badCard();
   if(fs.isDir(stat.mode)){
    entries.push([file,null]);
    visit(file);
   }else if(fs.isFile(stat.mode)){
    total+=stat.size;
    entries.push([file,stat.size]);
   }else throw badCard();
  }
 }
 roots.forEach(visit);
 // If all saves were deleted in game, persist that deletion across restarts.
 if(!entries.length&&!previous.length)return new Uint8Array();
 const header=new TextEncoder().encode(JSON.stringify(entries));
 if(total+13+header.length>maxSave)throw Error('Play! 记忆卡备份超过 16 MB');
 const bytes=new Uint8Array(13+header.length+total);
 bytes.set(new TextEncoder().encode(magic));
 new DataView(bytes.buffer).setUint32(9,header.length,true);
 bytes.set(header,13);
 let offset=13+header.length;
 for(const [file,size] of entries){
  if(size===null)continue;
  bytes.set(fs.readFile(vfs+file),offset);
  offset+=size;
 }
 if(!validatePlaySave(bytes))throw badCard();
 return bytes;
}

// The pinned Web build asks for individual sectors through this interface.
// Sequential reads hit a small window. A DVD never becomes one ArrayBuffer.
function discDevice(vm,file,signal,fail){
 let done=true,windowStart=0,windowBytes=new Uint8Array();
 return {
  getFileSize:()=>file.size,isDone:()=>done,
  async read(dest,offset,size){
   done=false;
   try{
    if(offset<0||size<0||offset+size>file.size)throw Error();
    if(offset<windowStart||offset+size>windowStart+windowBytes.length){
     windowStart=offset;
     windowBytes=new Uint8Array(await file.slice(offset,offset+Math.max(size,128*1024)).arrayBuffer());
    }
    if(signal.aborted)return;
    if(offset+size>windowStart+windowBytes.length)throw Error();
    vm.HEAPU8.set(windowBytes.subarray(offset-windowStart,offset-windowStart+size),dest);
   }catch{fail('PS2 光盘镜像读取失败');}
   finally{done=true;}
  }
 };
}

// Play! Source/ui_js/Main.cpp reads KeyboardEvent.code and explicitly uses
// Key0...Key9 for the shoulder buttons, unlike browser-generated Digit codes.
const keys={
 up:'ArrowUp',down:'ArrowDown',left:'ArrowLeft',right:'ArrowRight',
 start:'Enter',select:'Backspace',a:'KeyX',b:'KeyZ',x:'KeyS',y:'KeyA',
 l:'Key1',l2:'Key2',l3:'Key3',r:'Key8',r2:'Key9',r3:'Key0',
 stickLeft:'KeyF',stickRight:'KeyH',stickUp:'KeyT',stickDown:'KeyG'
};

export class PlayEngine {
 constructor({container,onStatus,onError,onSave}){
  Object.assign(this,{container,onStatus,onError,onSave});
  this.saveWrites=Promise.resolve();
  this.keys=new Set();
  this.workers=new Set();
  this.lastSave=new Uint8Array();
  this.loaded=this.running=this.faulted=this.started=false;
  this.framesReceived=0;
 }
 sound(){
  try{
   if(!this.audio||this.audio.state==='closed'){
    this.audio=new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'});
    // OpenAL connects its first gain directly to the context's destination.
    const makeGain=this.audio.createGain.bind(this.audio);
    this.audio.createGain=()=>{
     const node=makeGain();
     if(!this.gain){this.gain=node;this.setMuted(this.muted);}
     return node;
    };
   }
   this.audio.resume().catch(()=>{});
  }catch{this.onStatus?.('声音暂不可用');}
 }
 setMuted(value){
  this.muted=value;
  if(this.gain)this.gain.gain.value=value?0:1;
 }
 async load(file,save,context){
  this.context=context;
  this.lastSave=save?.slice()||new Uint8Array();
  this.started=this.faulted=false;
  const controller=this.controller=new AbortController(),signal=controller.signal;
  const timer=setTimeout(()=>controller.abort(Error('PS2 启动超时，请检查镜像和浏览器支持')),60000);
  try{
   await Promise.race([
    this.start(file,save,signal),
    new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
   ]);
   this.loaded=this.started=true;
   this.pause();
  }catch(error){
   this.stop();
   if(error.message?.match(/[\u4e00-\u9fa5]/))throw error;
   throw Error('Play! 启动失败，请检查游戏格式和设备支持');
  }finally{clearTimeout(timer);}
 }
 async start(file,save,signal){
  if(!globalThis.crossOriginIsolated||typeof SharedArrayBuffer!=='function'){
   throw Error('PS2 需要跨源隔离，请刷新页面后再试');
  }
  if(typeof WebGL2RenderingContext==='undefined')throw Error('PS2 需要浏览器支持 WebGL 2');
  const elf=/\.elf$/i.test(file.name);
  if(elf&&file.size>64*1048576)throw Error('PS2 ELF 文件不能超过 64 MB');
  if(!elf&&!/\.iso$/i.test(file.name))throw Error('请选择 PS2 ISO 或 ELF 文件');
  if(!this.audio)this.sound();
  this.onStatus?.('正在载入 Play! 内核…');
  const mode=playMode(this.context.ps2Mode);
  const build=mode==='ios'?ios:mode==='gs'||mode==='gs75'?gs:mode==='mobile'||mode==='ee75'?mobile:standard;
  const glError=build===ios?'iOS 图形输出失败，请切回「并行优化」':'PS2 图形输出失败，请切回「移动优化」';
  const assets=(version,cachedOnly=false)=>Promise.all(
   ['Play.js','Play.wasm'].map(name=>readAsset(version,name,signal,cachedOnly)));
  this.previousIOS=false;
  const [js,wasmBinary]=await assets(build).catch(async error=>{
   if(build!==ios||signal.aborted)throw error;
   for(const version of [previousIOS,ios2,legacyIOS]){
    const previous=await assets(version,true);
    if(!previous.every(Boolean))continue;
    this.previousIOS=true;
    return previous;
   }
   throw error;
  });
  signal.throwIfAborted();
  const frame=this.frame=document.createElement('iframe');
  frame.className='core-video';
  frame.tabIndex=-1;
  frame.setAttribute('aria-hidden','true');
  this.container.prepend(frame);
  const win=frame.contentWindow,doc=win.document;
  doc.body.style.cssText='margin:0;overflow:hidden;background:black';
  const canvas=this.canvas=doc.createElement('canvas');
  canvas.id='outputCanvas';
  canvas.width=640;
  canvas.height=480;
  canvas.style.cssText='display:block;width:100vw;height:100vh';
  doc.body.append(canvas);
  this.useGS=build===gs||build===ios;
  const fail=message=>{
   if(signal.aborted)return;
   if(!this.loaded){this.controller.abort(Error(message));return;}
   this.faulted=true;
   this.stop();
   this.onError?.(message);
  };
  const fatal=()=>fail('Play! 已停止，请检查设备和游戏兼容性');
  win.addEventListener('error',fatal);
  win.addEventListener('unhandledrejection',fatal);
  const graphicsError=()=>{
   // A lost surface leaves the VM file system intact. Capture the card before
   // tearing down its realm, but never trust memory after a generic Wasm trap.
   if(this.loaded&&!signal.aborted)this.save({immediate:true}).catch(()=>this.onError?.('记忆卡保存失败，请尝试导出存档'));
   fail(glError);
  };
  canvas.addEventListener('webglcontextlost',this.useGS?graphicsError:fatal);
  if(this.audio){
   const primed=this.audio;
   win.AudioContext=function(){return primed;};
  }
  this.setupThreads(win,fatal,graphicsError);
  // Both the ESM import and all pthreads execute the very same verified bytes.
  const url=this.scriptURL=URL.createObjectURL(new Blob([js],{type:'text/javascript'}));
  const loader=URL.createObjectURL(new Blob(['import Play from '+JSON.stringify(url)+';window.Play=Play;'],{type:'text/javascript'}));
  await new Promise((resolve,reject)=>{
   const script=doc.createElement('script');
   script.type='module';
   signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
   script.src=loader;
   script.onload=resolve;
   script.onerror=()=>reject(Error('Play! 模块载入失败'));
   doc.head.append(script);
  }).finally(()=>URL.revokeObjectURL(loader));
  signal.throwIfAborted();
  const vm=await win.Play({
   mainScriptUrlOrBlob:url,wasmBinary,onAbort:fatal,printErr:()=>{},
   // Upstream reports boot errors via stdout instead of rejecting bootElf().
   print:line=>{if(line.startsWith('Failed to start:'))fail('Play! 无法启动此游戏，请检查镜像兼容性');}
  });
  signal.throwIfAborted();
  this.module=vm;
  vm.FS.mkdir('/work');
  vm.discImageDevice=discDevice(vm,file,signal,fail);
  if(this.useGS){
   vm.onPlayPresent=()=>{if(!signal.aborted)this.framesReceived++;};
   vm.ccall('initVm',null,['number'],[mode==='gs75'?75:100]);
   while(!vm.getGsStatus()){
    await new Promise(resolve=>setTimeout(resolve,16));
    signal.throwIfAborted();
   }
   if(vm.getGsStatus()<0)throw Error(glError);
   if(vm.getGsStatus()===2){
    this.output=canvas.getContext('bitmaprenderer')||canvas.getContext('2d',{alpha:false});
    if(!this.output)throw Error(glError);
   }
  }else if(build===mobile)vm.ccall('initVm',null,['number'],[mode==='ee75'?75:100]);
  else vm.ccall('initVm',null,[],[]);
  if(save?.length){
   for(const [name,data] of parseCard(save)){
    if(data===null)vm.FS.mkdir(vfs+name);
    else vm.FS.writeFile(vfs+name,data);
   }
  }
  this.onStatus?.('正在启动 PS2…');
  if(elf){
   const data=new Uint8Array(await file.arrayBuffer());
   signal.throwIfAborted();
   vm.FS.writeFile('/game.elf',data,{canOwn:true});
   vm.bootElf('game.elf');
  }else vm.bootDiscImage('game.iso');
  while(vm.getFrames()<2){
   await new Promise(resolve=>setTimeout(resolve,40));
   signal.throwIfAborted();
  }
 }
 // Only the older builds need the UI gate. The GS build can pause the VM
 // directly even if the worker has no synchronous requests to the UI thread.
 setupThreads(win,fatal,graphicsError){
  const engine=this,wait=!this.useGS&&win.Atomics.waitAsync;
  const signal=this.controller.signal;
  if(wait)win.Atomics.waitAsync=(...args)=>{
   const result=wait(...args);
   if(result.async)result.value=result.value.then(value=>engine.gate?.then(()=>value)??value);
   return result;
  };
  win.Worker=class extends win.Worker{
   constructor(...args){
    super(...args);
    engine.workers.add(this);
    this.addEventListener('error',fatal);
    if(engine.useGS)this.addEventListener('messageerror',graphicsError);
    // Older browsers use postMessage instead of Atomics.waitAsync.
    this.addEventListener('message',event=>{
     if(event.data?.cmd==='playFrame'||event.data?.cmd==='playFrameError'){
      event.stopImmediatePropagation();
      const image=event.data.image;
      if(signal.aborted){image?.close();return;}
      if(!image){graphicsError();return;}
      try{
       if(engine.output.transferFromImageBitmap)engine.output.transferFromImageBitmap(image);
       else engine.output.drawImage(image,0,0);
       engine.framesReceived++;
      }catch{graphicsError();}
      finally{
       try{image.close();}
       finally{if(!signal.aborted)engine.module?.releaseFrame();}
      }
      return;
     }
     if(event.data?.cmd==='checkMailbox'&&engine.gate){
      event.stopImmediatePropagation();
      engine.gate.then(()=>this.onmessage?.(event));
     }
    });
   }
  };
 }
 position(screen,width,height){
  if(!this.frame)return;
  const {x,y,width:w,height:h}=screen;
  const css='left:'+x/width*100+'%;top:'+y/height*100+'%;width:'+w/width*100+'%;height:'+h/height*100+'%';
  if(this.style!==css){this.frame.style.cssText=css;this.style=css;}
 }
 // Play! owns the WebGL canvas. Query its mutex-protected GS counter only
 // for the FPS display. Several GS ticks can occur between browser frames.
 presentFrame(){
  if(!this.running)return;
  const sequence=this.module.getFrames(),now=performance.now();
  if(!this.useGS)this.framesReceived=sequence;
  const sample=this.sampleWindow??=this.newSample(now,sequence);
  if(this.framesReceived!==sample.last)sample.changes++;
  sample.last=this.framesReceived;
  const elapsed=now-sample.time;
  if(elapsed>=3000){
   const ticks=(sequence-sample.sequence)>>>0,next=this.newSample(now,sequence);
   this.rates={core:Math.round(ticks*1000/elapsed),visible:Math.round(sample.changes*1000/elapsed)};
   if(this.useGS){
    this.rates.worker=!!this.output;
    if(this.module.getWebGroups)this.rates.groups=this.module.getWebGroups();
    if(next.work&&sample.work){
     // Work counters are cumulative uint32s. Use deltas from the same
     // active window as the frame rate, independent of RAF callback cadence.
     const [micros,frames,over,cycles,grouped,folded]=next.work.map((v,i)=>(v-sample.work[i])>>>0);
     if(frames){
      this.rates.workMs=Math.round(micros/(100*frames))/10;
      this.rates.overBudget=Math.min(100,Math.round(over*100/frames));
      if(cycles)this.rates.groupCoverage=Math.min(100,Math.round(grouped*100/cycles));
      // Both counters sample the same EE slices. Folded cycles still
      // advance guest time, but are excluded from executed group coverage.
      if(!this.previousIOS&&cycles+folded)this.rates.idleFold=Math.round(folded*100/(cycles+folded));
     }
    }
    this.rates.wait=Math.min(100,Math.round(((next.wait-sample.wait)>>>0)/(10*elapsed)));
    this.rates.draws=ticks>0?Math.round(((next.draws-sample.draws)>>>0)/ticks):0;
   }
   this.sampleWindow=next;
  }
 }
 newSample(time,sequence){
  return {time,sequence,changes:0,last:this.framesReceived,
   work:this.module.getWebMetric?(this.previousIOS?[0,1,2,3,4]:[0,1,2,3,4,5]).map(i=>this.module.getWebMetric(i)):null,
   wait:this.module.getGsWaitMicros?.(),draws:this.module.getDrawCalls?.()};
 }
 setInput(active,touch,axes){
  if(!this.loaded)return;
  const next=new Set(active);
  if(axes?.x<-.3)next.add('stickLeft');
  if(axes?.x>.3)next.add('stickRight');
  if(axes?.y<-.3)next.add('stickUp');
  if(axes?.y>.3)next.add('stickDown');
  const send=(id,type)=>{
   if(!Object.hasOwn(keys,id))return;
   const win=this.frame.contentWindow;
   this.canvas.dispatchEvent(new win.KeyboardEvent(type,{code:keys[id],bubbles:true,cancelable:true}));
  };
  for(const id of this.keys)if(!next.has(id))send(id,'keyup');
  for(const id of next)if(!this.keys.has(id))send(id,'keydown');
  this.keys=next;
 }
 resume(){
  if(!this.loaded||this.running)return;
  this.sampleWindow=this.rates=null;
  this.running=true;
  this.sound();
  if(this.useGS)this.module.setWebPaused(false);
  this.releaseGate?.();
  this.releaseGate=this.gate=null;
  this.autoSave=setInterval(()=>{
   if(this.running)this.save().catch(()=>this.onError?.('Play! 记忆卡保存失败'));
  },30000);
 }
 pause({persist=false}={}){
  if(!this.loaded)return;
  this.setInput(new Set());
  if(this.useGS)this.module.setWebPaused(true);
  else if(!this.gate)this.gate=new Promise(resolve=>this.releaseGate=resolve);
  this.running=false;
  clearInterval(this.autoSave);
  this.audio?.suspend().catch(()=>{});
  // pagehide can freeze the VM and timers immediately.
  if(persist)return this.save({immediate:true});
 }
 async readSave(){
  if(this.loaded)this.lastSave=packCard(this.module.FS,this.lastSave);
  return this.lastSave.slice();
 }
 async save({immediate=false}={}){
  if(!this.loaded)return;
  if(this.useGS&&!this.running&&!immediate){
   // For explicit save-and-quit, let the VM finish its current tick before
   // reading MEMFS. Never synchronously block the UI servicing the worker.
   const vm=this.module,until=performance.now()+1500;
   while(vm.webTransitionPending()){
    if(performance.now()>until)throw Error('PS2 暂停超时，请再试一次');
    await new Promise(resolve=>setTimeout(resolve,10));
    if(vm!==this.module||!this.loaded)return;
   }
  }
  const bytes=this.lastSave=packCard(this.module.FS,this.lastSave),context=this.context;
  if(!bytes.length)return;
  const persist=()=>this.onSave(bytes,context,undefined,false);
  const pending=this.saveWrites.then(persist,persist);
  this.saveWrites=pending.catch(()=>{});
  return pending;
 }
 stop(){
  this.running=this.loaded=false;
  this.controller?.abort();
  clearInterval(this.autoSave);
  this.keys.clear();
  for(const worker of this.workers)worker.terminate();
  this.workers.clear();
  this.audio?.close().catch(()=>{});
  this.frame?.remove();
  if(this.scriptURL)URL.revokeObjectURL(this.scriptURL);
  this.scriptURL=this.frame=this.module=this.canvas=this.audio=this.gain=this.style=null;
  this.output=null;
  this.useGS=false;
  this.gate=this.releaseGate=null;
  this.framesReceived=0;
  this.sampleWindow=this.rates=null;
 }
}
