/* Web NDS adapter. DeSmuME-wasm core: see core/NOTICE.html. */
let ready=false,loaded=false,running=false,mask=0,touch=null,next=0,timer,frames=0,fpsStart=0,loading=false;
let saveGeneration=0,persistedGeneration=0,saveToken=0,autoToken=null,retryTimer;
let lastCheckpoint=0,needsCheckpoint=false,restoringState=false;
const pendingSaves=new Map(),FRAME_MS=1000/60;
const MAX_STATE_SIZE=32*1024*1024,CHECKPOINT_INTERVAL=15000;
// A single video message may be in flight. Keep only the current core framebuffer.
let videoVersion=0,sentVideoVersion=0,frameId=0,videoFlight=null;
let renderScale=1;
function setRenderScale(value){
 const scale=[1,1.5,2].includes(value)?value:1;
 if(scale!==renderScale){Module._setRenderScale(scale);renderScale=scale;}
}
// Audio is independent from video/rAF, with one in-flight packet and <= 46ms queued.
let audioId=0,audioFlight=null,audioPending=new Int16Array();
var Module={locateFile:p=>'core/'+p+'?v=0.0.1-pwa21',print:()=>{},printErr:()=>{},onAbort:()=>{if(!restoringState)postMessage({type:'error',message:'模拟器内核停止，请重新载入游戏'});}};
function wasmReady(){ready=true;postMessage({type:'ready'});}
importScripts('core/nds.js?v=0.0.1-pwa21');
function changed(){if(Module._savUpdateChangeFlag()){saveGeneration++;needsCheckpoint=true;}}
function flushDirtySave(){
 if(retryTimer!==undefined||pendingSaves.size)return;
 const dirty=saveGeneration>persistedGeneration;
 const elapsed=performance.now()-lastCheckpoint;
 const capture=running&&typeof Module._stateCapture==='function'&&
  (elapsed>=CHECKPOINT_INTERVAL||needsCheckpoint&&elapsed>=2000);
 if(dirty||capture)sendSave(undefined,true,capture,dirty);
}
function retrySave(){
 if(retryTimer!==undefined||saveGeneration<=persistedGeneration)return;
 retryTimer=setTimeout(()=>{retryTimer=undefined;flushDirtySave();},1000);
}
function captureState(){
 lastCheckpoint=performance.now();
 needsCheckpoint=false;
 const size=Module._stateCapture();
 const pointer=size>0&&size<=MAX_STATE_SIZE?Module._stateBuffer(0):0;
 return pointer?Module.HEAPU8.slice(pointer,pointer+size):null;
}
function restoreState(bytes){
 if(bytes.length<32||bytes.length>MAX_STATE_SIZE)return false;
 restoringState=true;
 try{
  const pointer=Module._stateBuffer(bytes.length);
  if(!pointer)return false;
  Module.HEAPU8.set(bytes,pointer);
  return Module._stateRestore()===1;
 }catch{return false;}
 finally{restoringState=false;}
}
function sendSave(id,persist=true,capture=false,includeBattery=true){
 if(!loaded){postMessage({type:'save',id,persist,bytes:new Uint8Array(0)});return;}
 changed();if(id===undefined&&autoToken!==null)return;
 const state=capture&&typeof Module._stateCapture==='function'?captureState():null;
 const size=includeBattery?Module._savGetSize():0,p=size?Module._savGetPointer(0):0,bytes=size?Module.HEAPU8.slice(p,p+size):new Uint8Array();
 const batteryChanged=includeBattery&&saveGeneration>persistedGeneration;
 const token=++saveToken;
 if(persist){pendingSaves.set(token,saveGeneration);if(id===undefined)autoToken=token;}
 const transfer=state?[bytes.buffer,state.buffer]:[bytes.buffer];
 postMessage({type:'save',id,persist,saveToken:token,generation:saveGeneration,bytes,batteryChanged,state,stateFailed:capture&&!state},transfer);
}
function sendVideo(){
 if(!running||videoFlight!==null||sentVideoVersion===videoVersion)return;
 const scales=[Module._getScreenScale(0),Module._getScreenScale(1)];
 const length=256*192*4*(scales[0]**2+scales[1]**2);
 const p=Module._getSymbol(4),pixels=Module.HEAPU8.slice(p,p+length);
 sentVideoVersion=videoVersion;videoFlight=++frameId;
 postMessage({type:'frame',frameId:videoFlight,scales,pixels},[pixels.buffer]);
}
function sendAudio(){
 if(!running||audioFlight!==null||!audioPending.length)return;
 const samples=audioPending;audioPending=new Int16Array();audioFlight=++audioId;
 postMessage({type:'audio',audioId:audioFlight,samples},[samples.buffer]);
}
function captureAudio(){
 const count=Module._fillAudioBuffer(4096),p=Module._getSymbol(6),incoming=new Int16Array(Module.HEAPU8.buffer,p,count*2);
 const keep=Math.min(4096,audioPending.length+incoming.length),next=new Int16Array(keep);
 const fromIncoming=Math.min(keep,incoming.length),fromPending=keep-fromIncoming;
 if(fromPending)next.set(audioPending.subarray(audioPending.length-fromPending));
 next.set(incoming.subarray(incoming.length-fromIncoming),fromPending);audioPending=next;sendAudio();
}
function loop(){
 if(!running)return;
 try{
  const now=performance.now();if(now<next){timer=setTimeout(loop,next-now);return;}
  if(now-next>100)next=now;
  Module._runFrame(1,mask,touch?1:0,touch?.x||0,touch?.y||0);
  changed();flushDirtySave();
  videoVersion++;sendVideo();captureAudio();
  frames++;if(frames%120===0){const t=performance.now();postMessage({type:'fps',value:120000/(t-fpsStart)});fpsStart=t;}
  next+=FRAME_MS;timer=setTimeout(loop,Math.max(0,next-performance.now()));
 }catch(e){running=false;postMessage({type:'error',message:'游戏运行失败：'+e.message});}
}
onmessage=async({data:d})=>{
 try{
  if(d.type==='load'){
   if(!ready||loading||loaded)throw Error('内核尚未准备好');loading=true;
   const ptr=Module._prepareRomBuffer(d.file.size);if(!ptr)throw Error('内存不足，请关闭其他页面');
   for(let n=0;n<d.file.size;n+=4194304){const b=await d.file.slice(n,n+4194304).arrayBuffer();Module.HEAPU8.set(new Uint8Array(b),ptr+n);}
   if(d.save?.length)Module.HEAPU8.set(d.save,Module._savGetPointer(d.save.length));
   Module._savUpdateChangeFlag();const code=Module._loadROM(d.file.size);
   if(code!==1)throw Error(code===-1001?'此游戏文件已加密，当前内核无法读取':'游戏载入失败，代码 '+code);
   setRenderScale(d.renderScale);
   if(d.state&&!restoreState(d.state)){
    loading=false;
    postMessage({type:'snapshotError'});
    return;
   }
   if(d.state)Module._savUpdateChangeFlag();
   lastCheckpoint=performance.now();loading=false;loaded=true;postMessage({type:'loaded'});
  }else if(d.type==='input'){mask=d.mask;touch=d.touch;}
  else if(d.type==='resume'&&loaded&&!running){
   setRenderScale(d.renderScale);
   running=true;next=performance.now();fpsStart=next;frames=0;loop();
  }
  else if(d.type==='pause'){running=false;clearTimeout(timer);mask=0;touch=null;audioPending=new Int16Array();if(loaded)sendSave(d.id,true,d.captureState);}
  else if(d.type==='save')sendSave(d.id,d.persist!==false,d.captureState);
  else if(d.type==='saveAck'&&pendingSaves.has(d.saveToken)){
   const generation=pendingSaves.get(d.saveToken);pendingSaves.delete(d.saveToken);if(autoToken===d.saveToken)autoToken=null;
   if(d.ok){
    persistedGeneration=Math.max(persistedGeneration,generation);
    flushDirtySave();
   }else retrySave();
  }else if(d.type==='frameAck'&&d.frameId===videoFlight){videoFlight=null;sendVideo();}
  else if(d.type==='audioAck'&&d.audioId===audioFlight){audioFlight=null;sendAudio();}
 }catch(e){loading=false;postMessage({type:'error',message:e.message});}
};
