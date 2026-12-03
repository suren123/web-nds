import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {NDSEngine} from '../dist/emulator.mjs';
let writes=0,failWrites=true,errors=[],receivedContext,receivedState,blits=0;
globalThis.document={createElement:()=>({getContext:()=>({putImageData(){blits++;}})})};
globalThis.ImageData=class{constructor(data,width,height){this.data=data;this.width=width;this.height=height;}};
globalThis.Worker=class{
 constructor(){this.messages=[];queueMicrotask(()=>this.onmessage({data:{type:'ready'}}));}
 postMessage(d){this.messages.push(d);if(d.type==='load')queueMicrotask(()=>this.onmessage({data:{type:'loaded'}}));if(d.type==='save'||d.type==='pause'&&d.id!==undefined)queueMicrotask(()=>this.onmessage({data:{type:'save',id:d.id,persist:d.persist,saveToken:d.id,bytes:new Uint8Array([9,8]),state:d.captureState?new Uint8Array([7,6]):null}}));}
 terminate(){this.terminated=true;}
};
const engine=new NDSEngine({onSave:async(bytes,context,state)=>{writes++;receivedContext=context;receivedState=state;if(failWrites)throw Error('QuotaExceededError');},onError:m=>errors.push(m)});
await engine.load({},null,{saveId:'gameA'});const firstWorker=engine.worker;
await assert.rejects(engine.save(),/QuotaExceededError/);assert.equal(writes,1);assert.equal(receivedContext.saveId,'gameA');assert.equal(firstWorker.messages.at(-1).ok,false);
assert.deepEqual(await engine.readSave(),new Uint8Array([9,8]));assert.equal(writes,1);
failWrites=false;assert.deepEqual(await engine.save(),new Uint8Array([9,8]));assert.equal(firstWorker.messages.at(-1).ok,true);
engine.running=true;firstWorker.onmessage({data:{type:'frame',frameId:3,scales:[1,1],pixels:new Uint8Array(256*384*4)}});assert.equal(blits,0);assert.equal(engine.presentFrame(),true);assert.equal(blits,2);assert.equal(engine.framesReceived,1);assert.equal(firstWorker.messages.at(-1).type,'frameAck');assert.equal(engine.presentFrame(),false);
firstWorker.onmessage({data:{type:'frame',frameId:4,scales:[1.5,1],pixels:new Uint8Array((384*288+256*192)*4)}});
assert.equal(engine.presentFrame(),true);
assert.deepEqual(engine.screens.map(({width,height})=>[width,height]),[[384,288],[256,192]]);
const checkpoint=engine.pause({persist:true,captureState:true});
assert.equal(engine.running,false);
assert.equal(firstWorker.messages.at(-1).type,'pause');
assert.equal(writes,2);
assert.deepEqual(await checkpoint,new Uint8Array([9,8]));
assert.deepEqual(receivedState,new Uint8Array([7,6]));
assert.equal(writes,3);
firstWorker.onerror();assert.equal(engine.loaded,false);assert.equal(engine.running,false);assert.equal(engine.faulted,true);assert.equal(engine.resume(),false);assert.ok(firstWorker.terminated);assert.deepEqual(await engine.readSave(),new Uint8Array([9,8]));await assert.rejects(engine.save(),/内核已停止/);
await engine.load({},null,{saveId:'gameB'});firstWorker.onmessage({data:{type:'save',bytes:new Uint8Array([1]),persist:true}});assert.equal(writes,3);firstWorker.onerror();firstWorker.onmessageerror();assert.equal(engine.faulted,false,'late errors from terminated worker must not stop new game');engine.stop();
console.log('PASS engine: persistence failure rejects, read-only export, session context, rAF presentation, fatal teardown and stale-worker guard');

// Execute the real worker adapter with a synthetic core and deterministic clocks.
let now=0,changed=false,frameNumber=0,nextTimer=0;
const timers=new Map(),messages=[],heap=new Uint8Array(1024*1024);
const sandbox={performance:{now:()=>now},Uint8Array,Int16Array,Map,Error,postMessage:d=>messages.push(d),setTimeout(fn,delay){const id=++nextTimer;timers.set(id,{fn,at:now+delay});return id;},clearTimeout:id=>timers.delete(id)};
let renderScale=1;
sandbox.importScripts=()=>{Object.assign(sandbox.Module,{HEAPU8:heap,_prepareRomBuffer:()=>600000,_savGetPointer:()=>500032,_savGetSize:()=>2,_loadROM:()=>1,_runFrame:()=>{frameNumber++;heap[1024]=frameNumber;},_setRenderScale:v=>{renderScale=v;},_getScreenScale:i=>i===0?renderScale:1,_getSymbol:id=>id===4?1024:500000,_fillAudioBuffer:()=>735,_savUpdateChangeFlag:()=>{const result=changed;changed=false;return result;}});heap[500032]=8;sandbox.wasmReady();};
vm.createContext(sandbox);vm.runInContext(fs.readFileSync(new URL('../dist/nds-worker.js',import.meta.url),'utf8'),sandbox);
const send=d=>sandbox.onmessage({data:d});
const advance=ms=>{const until=now+ms;for(let steps=0;steps<10000;steps++){const due=[...timers].filter(([,t])=>t.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;timers.delete(due[0]);now=due[1].at;due[1].fn();}now=until;};
await send({type:'load',file:{size:512,slice:()=>({arrayBuffer:async()=>new ArrayBuffer(512)})}});
changed=true;await send({type:'resume'});
assert.equal(messages.filter(d=>d.type==='save').length,1,'save changes are sent before the first FPS interval');
advance(2100);
assert.equal(messages.filter(d=>d.type==='frame').length,1,'no video ACK means exactly one video packet');assert.equal(messages.filter(d=>d.type==='audio').length,1,'audio also has one in-flight packet');
const oldFrame=messages.find(d=>d.type==='frame');await send({type:'frameAck',frameId:oldFrame.frameId});const newest=messages.filter(d=>d.type==='frame').at(-1);assert.notEqual(newest.pixels[0],oldFrame.pixels[0],'ACK captures the latest core framebuffer');
const oldAudio=messages.find(d=>d.type==='audio');await send({type:'audioAck',audioId:oldAudio.audioId});assert.ok(messages.filter(d=>d.type==='audio').at(-1).samples.length<=4096);
let snapshots=messages.filter(d=>d.type==='save');assert.equal(snapshots.length,1);const firstSave=snapshots[0];await send({type:'saveAck',saveToken:firstSave.saveToken,ok:false});advance(1100);snapshots=messages.filter(d=>d.type==='save');assert.equal(snapshots.length,2,'failed autosave is retried without another game write');
const retry=snapshots.at(-1);changed=true;advance(20);await send({type:'saveAck',saveToken:retry.saveToken,ok:true});advance(1100);snapshots=messages.filter(d=>d.type==='save');assert.ok(snapshots.length>=3,'new writes remain dirty after older generation ACK');
await send({type:'saveAck',saveToken:snapshots.at(-1).saveToken,ok:true});const n=snapshots.length;advance(2500);assert.equal(messages.filter(d=>d.type==='save').length,n,'persisted generation stops retries');
changed=true;advance(20);const inFlight=messages.filter(d=>d.type==='save').at(-1);
heap[500032]=0x7a;changed=true;
await send({type:'pause',id:99,persist:true});
const pauseSave=messages.filter(d=>d.type==='save').at(-1);
assert.equal(pauseSave.id,99,'background checkpoint bypasses an older in-flight autosave');
assert.equal(pauseSave.bytes[0],0x7a);
await send({type:'saveAck',saveToken:inFlight.saveToken,ok:true});
await send({type:'saveAck',saveToken:pauseSave.saveToken,ok:true});
await send({type:'frameAck',frameId:messages.filter(d=>d.type==='frame').at(-1).frameId});
await send({type:'resume',renderScale:1.5});
const mixedFrame=messages.filter(d=>d.type==='frame').at(-1);
assert.deepEqual(Array.from(mixedFrame.scales),[1.5,1]);
assert.equal(mixedFrame.pixels.length,(384*288+256*192)*4);
console.log('PASS worker: bounded video/audio, latest frame ACK, persistence ACK generations and retry after failure');

let Worklet;const workletContext={Float32Array,AudioWorkletProcessor:class{constructor(){this.port={};}},registerProcessor:(name,C)=>Worklet=C};vm.createContext(workletContext);vm.runInContext(fs.readFileSync(new URL('../dist/audio-worklet.js',import.meta.url),'utf8'),workletContext);const node=new Worklet();node.port.onmessage({data:{samples:new Int16Array(20000).fill(16384)}});assert.equal(node.length,2048);const output=[new Float32Array(128).fill(9),new Float32Array(128).fill(9)];node.process([], [output]);assert.equal(output[0][0],.5);node.port.onmessage({data:{clear:true}});node.process([], [output]);assert.ok(output[0].every(n=>n===0));
console.log('PASS worklet: bounded 46ms queue and silence after clearing');
