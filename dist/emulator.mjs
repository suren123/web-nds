export const KEY_ORDER=['right','left','down','up','select','start','b','a','y','x','l','r'];
export function keyMask(keys){let n=0;for(const k of keys){const i=KEY_ORDER.indexOf(k);if(i>=0)n|=1<<i;}return n;}
export class NDSEngine{
 constructor({onSave,onStatus,onError,onFPS}){Object.assign(this,{onSave,onStatus,onError,onFPS});this.screens=[0,1].map(()=>Object.assign(document.createElement('canvas'),{width:256,height:192}));this.contexts=this.screens.map(c=>c.getContext('2d'));this.pending=new Map();this.seq=0;this.queue=[];this.offset=0;this.muted=false;this.framesReceived=0;this.pendingFrame=null;this.lastSave=new Uint8Array();this.faulted=false;this.saveWrites=Promise.resolve();}
 async sound(){
  if(this.muted)return;
  try{
   // Call resume immediately while a tap still counts as a Safari user gesture.
   if(this.audio?.state==='closed'){this.audio=null;this.node=null;}
   if(!this.audio){
    this.audio=new (window.AudioContext||window.webkitAudioContext)({sampleRate:44100,latencyHint:'interactive'});
   }
   const audio=this.audio;
   const resume=audio.state==='running'?Promise.resolve():audio.resume();
   if(!this.node&&!this.audioSetup){
    this.audioSetup=(async()=>{
     if(audio.audioWorklet){try{await audio.audioWorklet.addModule('audio-worklet.js?v=0.0.1-pwa21');this.node=new AudioWorkletNode(audio,'court-audio',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});}catch{}}
     if(!this.node){this.node=audio.createScriptProcessor(2048,0,2);this.node.onaudioprocess=e=>{const l=e.outputBuffer.getChannelData(0),r=e.outputBuffer.getChannelData(1);for(let i=0;i<l.length;i++){const a=this.queue[0];if(!a)break;l[i]=a[this.offset++]/32768;r[i]=a[this.offset++]/32768;if(this.offset>=a.length){this.offset=0;this.queue.shift();}}};}
     this.node.connect(audio.destination);
    })().finally(()=>{this.audioSetup=null;});
   }
   await Promise.all([resume,this.audioSetup]);
  }catch{this.onStatus('声音暂不可用，点一下游戏画面重试');}
 }

 clearAudio(){this.node?.port?.postMessage({clear:true});this.queue=[];this.offset=0;}
 setMuted(v){this.muted=v;this.clearAudio();}
 setInput(keys,touch){if(this.loaded)this.worker.postMessage({type:'input',mask:keyMask(keys),touch});}
 presentFrame(){
  const frame=this.pendingFrame;if(!frame)return false;this.pendingFrame=null;
  try{
   let offset=frame.pixels.byteOffset;
   for(let i=0;i<2;i++){
    const scale=frame.scales[i],width=256*scale,height=192*scale;
    const screen=this.screens[i],length=width*height*4;
    if(screen.width!==width)screen.width=width;
    if(screen.height!==height)screen.height=height;
    const pixels=new Uint8ClampedArray(frame.pixels.buffer,offset,length);
    this.contexts[i].putImageData(new ImageData(pixels,width,height),0,0);
    offset+=length;
   }
   this.framesReceived++;return true;
  }
  finally{this.worker?.postMessage({type:'frameAck',frameId:frame.frameId});}
 }
 async load(file,save,context={},state){
  this.stop();this.faulted=false;this.lastSave=save?.slice()||new Uint8Array();this.framesReceived=0;
  const worker=this.worker=new Worker('nds-worker.js?v=0.0.1-pwa21');
  await new Promise((resolve,reject)=>{
   this.loadReject=reject;
   this.loadTimer=setTimeout(()=>{if(worker===this.worker)this.fail('内核加载超时，请联网后重试');},45000);
   worker.onerror=()=>{if(worker===this.worker)this.fail('内核加载或运行失败，请重新载入保留的游戏');};
   worker.onmessageerror=()=>{if(worker===this.worker)this.fail('游戏数据传输失败，请重新载入保留的游戏');};
   worker.onmessage=({data:d})=>{
    if(worker!==this.worker)return;
    if(d.type==='ready')worker.postMessage({type:'load',file,save,state,renderScale:context.renderScale});
    else if(d.type==='loaded'){clearTimeout(this.loadTimer);this.loadReject=null;this.loaded=true;resolve();}
    else if(d.type==='snapshotError'){
     this.loadReject=null;
     this.stop();
     reject(Object.assign(Error('无法恢复快照'),{code:'SNAPSHOT_INVALID'}));
    }
    else if(d.type==='error')this.fail(d.message);
    else if(d.type==='frame'){
     if(this.running)this.pendingFrame=d;
     else worker.postMessage({type:'frameAck',frameId:d.frameId});
    }else if(d.type==='audio'){
     if(this.running&&!this.muted&&this.audio?.state==='running'){
      if(this.node?.port)this.node.port.postMessage({samples:d.samples},[d.samples.buffer]);
      else{const samples=d.samples.length>4096?d.samples.slice(-4096):d.samples;while(this.queue.length&&this.queue.reduce((n,a)=>n+a.length,0)-this.offset+samples.length>4096){this.queue.shift();this.offset=0;}this.queue.push(samples);}
     }
     worker.postMessage({type:'audioAck',audioId:d.audioId});
    }else if(d.type==='save'){
     const battery=d.bytes.slice();if(battery.length)this.lastSave=battery;
     if(d.persist===false){this.pending.get(d.id)?.resolve(battery);this.pending.delete(d.id);return;}
     const task=async()=>{
      if(worker!==this.worker)throw Error('模拟器已关闭');
      if(battery.length||d.state?.length)await this.onSave(battery,context,d.state,d.batteryChanged);
      if(worker===this.worker)worker.postMessage({type:'saveAck',saveToken:d.saveToken,ok:true});
      const pending=this.pending.get(d.id);
      if(d.stateFailed)pending?.reject(Error('未能生成游戏快照'));
      else pending?.resolve(battery);
      this.pending.delete(d.id);
     };
     this.saveWrites=this.saveWrites.then(task,task).catch(error=>{
      if(worker===this.worker)worker.postMessage({type:'saveAck',saveToken:d.saveToken,ok:false});
      this.pending.get(d.id)?.reject(error);this.pending.delete(d.id);
      if(worker===this.worker)this.onError?.('存档未能写入手机，请立即导出备份');
     });
    }else if(d.type==='fps')this.onFPS?.(d.value);
   };
  });
 }
 fail(message){
  this.faulted=true;this.running=false;this.loaded=false;this.pendingFrame=null;this.clearAudio();
  clearTimeout(this.loadTimer);this.loadReject?.(Error(message));this.loadReject=null;
  this.worker?.terminate();this.worker=null;
  for(const p of this.pending.values())p.reject(Error(message));this.pending.clear();this.onError?.(message);
 }

 resume(renderScale=1){if(!this.loaded||this.faulted)return false;this.clearAudio();this.running=true;this.worker.postMessage({type:'resume',renderScale});if(!this.muted)this.sound();return true;}
 pause({persist=false,captureState=false}={}){
  this.running=false;
  this.clearAudio();
  if(this.pendingFrame){this.worker?.postMessage({type:'frameAck',frameId:this.pendingFrame.frameId});this.pendingFrame=null;}
  if(persist&&this.loaded)return this.requestSave(true,'pause',captureState);
  this.worker?.postMessage({type:'pause'});
 }
 requestSave(persist,type='save',captureState=false){
  if(!this.loaded||!this.worker){if(!persist)return Promise.resolve(this.lastSave.slice());return this.faulted?Promise.reject(Error('内核已停止，请先导出最近取得的存档备份')):Promise.resolve(new Uint8Array());}
  const id=++this.seq;return new Promise((resolve,reject)=>{const t=setTimeout(()=>{this.pending.delete(id);reject(Error(captureState?'保存快照超时':'读取存档超时'));},5000);this.pending.set(id,{resolve:v=>{clearTimeout(t);resolve(v);},reject:e=>{clearTimeout(t);reject(e);}});this.worker.postMessage({type,id,persist,captureState});});
 }
 save({captureState=false}={}){return this.requestSave(true,'save',captureState);}
 readSave(){return this.requestSave(false);}
 stop(){this.running=false;this.loaded=false;this.pendingFrame=null;this.clearAudio();clearTimeout(this.loadTimer);this.loadReject?.(Error('模拟器已关闭'));this.loadReject=null;this.worker?.terminate();this.worker=null;for(const p of this.pending.values())p.reject(Error('模拟器已关闭'));this.pending.clear();}
}
