import assert from 'node:assert/strict';
import {createCanvas} from '@napi-rs/canvas';
import {indexedDB} from 'fake-indexeddb';
import fs from 'node:fs';
const els=new Map(),arrays=new Map(),windowEvents={},documentEvents={};
class Element{
 constructor(tag='DIV'){this.tagName=tag;this.listeners={};this.children=[];this.value='';this.dataset={};this.open=false;const c=new Set();this.classList={add(...v){v.forEach(x=>c.add(x));},remove(...v){v.forEach(x=>c.delete(x));},contains:v=>c.has(v)};}
 set id(v){this._id=v;els.set('#'+v,this);}get id(){return this._id;}
 append(...children){this.children.push(...children);}replaceChildren(){this.children=[];}
 setAttribute(k,v){this[k]=v;}addEventListener(k,f){(this.listeners[k]??=[]).push(f);}emit(k,e){for(const f of this.listeners[k]||[])f(e);}
 getBoundingClientRect(){return {left:0,top:0,width:874,height:402};}setPointerCapture(){}showModal(){this.open=true;}close(){this.open=false;this.emit('close',{});}click(){return this.onclick?.();}
}
const el=id=>{if(!els.has(id))els.set(id,new Element());return els.get(id);};
for(const [key,values]of [['comboInput',['a','b','x','y','l','r','start','select']],['selectControl',['dpad','a','b','x','y','comboA','comboB','custom3','custom4','l','r','menu','select','start','swap']],['align',['horizontal','vertical','space-x','space-y']]]){
 const attr=key.replace(/[A-Z]/g,m=>'-'+m.toLowerCase()),items=values.map(v=>{const e=new Element();e.dataset[key]=v;els.set('[data-'+attr+'="'+v+'"]',e);return e;});arrays.set('[data-'+attr+']',items);
}
const board=createCanvas(874,402);board.listeners={};for(const k of ['addEventListener','emit','getBoundingClientRect','setPointerCapture'])board[k]=Element.prototype[k];els.set('#board',board);
globalThis.document={querySelector:el,querySelectorAll:s=>arrays.get(s)||[],createElement:t=>t==='canvas'?createCanvas(1,1):new Element(t.toUpperCase()),body:new Element(),documentElement:new Element(),addEventListener(k,f){(documentEvents[k]??=[]).push(f);}};
globalThis.window={addEventListener(k,f){(windowEvents[k]??=[]).push(f);}};globalThis.indexedDB=indexedDB;globalThis.devicePixelRatio=1;
let frame,copied,worker,deferLoad=false,deliverLoad;globalThis.requestAnimationFrame=f=>frame=f;globalThis.localStorage={getItem(){return null;},setItem(){}};
Object.defineProperty(globalThis,'navigator',{value:{clipboard:{async writeText(v){copied=JSON.parse(v);}}},configurable:true});
globalThis.Worker=class{constructor(url){this.url=url;this.messages=[];if(!url.includes('hash-worker')){worker=this;queueMicrotask(()=>this.onmessage({data:{type:'ready'}}));}}postMessage(d){this.messages.push(d);if(this.url.includes('hash-worker')){Promise.resolve().then(async()=>{const data=await d.file.arrayBuffer();this.onmessage({data:{hash:[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(v=>v.toString(16).padStart(2,'0')).join('')}});});return;}if(d.type==='load'){const complete=()=>this.onmessage({data:{type:'loaded'}});if(deferLoad)deliverLoad=complete;else queueMicrotask(complete);}if(d.type==='save'||d.type==='readSave')queueMicrotask(()=>this.onmessage({data:{type:'save',id:d.id,bytes:new Uint8Array()}}));}terminate(){}};
const {dbPut,dbGet,legacyRomIdentity}=await import('../dist/storage.mjs');const header=new Uint8Array(1024),view=new DataView(header.buffer);view.setUint32(0x20,512,true);view.setUint32(0x2c,4,true);view.setUint32(0x30,516,true);view.setUint32(0x3c,4,true);const file=new File([header],'test.nds');await dbPut('recent',{file,name:file.name});
await import('../dist/app.mjs');
const pauseAndEdit=async()=>{el('#exitFocus').onclick();await el('#pauseControls').onclick();};
for(let n=0;n<100&&!el('#gameGrid').children.length;n++)await new Promise(r=>setTimeout(r,5));
assert.equal(el('#gameGrid').children.length,1);
const gameId=el('#gameGrid').children[0].dataset.gameId;
await el('#recentROM').onclick();
await pauseAndEdit();
if(process.env.COURT_RENDER_PATH){frame();fs.writeFileSync(process.env.COURT_RENDER_PATH,board.toBuffer('image/png'));}
const exportState=async()=>{await el('#copy').onclick();return copied.layout;};const select=id=>el('#selected').onchange({target:{value:id}});const input=(id,value)=>el('#'+id).oninput({target:{value:String(value)}});
let s=await exportState();assert.equal(s.version,4);assert.equal(s.buttons.length,10);
select('custom4');assert.equal(el('#customEditor').hidden,false);
for(const box of arrays.get('[data-combo-input]'))box.checked=['x','y','l'].includes(box.dataset.comboInput);arrays.get('[data-combo-input]')[0].onchange();el('#customName').onchange({target:{value:'双打'}});s=await exportState();assert.deepEqual(s.buttons.find(b=>b.id==='custom4').inputs,['l','x','y']);assert.equal(s.buttons.find(b=>b.id==='custom4').customLabel,'双打');
el('#holdToggle').onchange({target:{checked:true}});
assert.equal((await exportState()).buttons.find(b=>b.id==='custom4').holdToggle,true);
input('c-circleSize',70);s=await exportState();assert.ok(s.faces.every(f=>f.size===70));assert.ok(s.buttons.filter(b=>['comboA','comboB','custom3','custom4'].includes(b.id)).every(b=>b.width===70&&b.height===70));
select('menu');input('c-width',90);s=await exportState();assert.ok(s.buttons.filter(b=>['menu','select','start','swap'].includes(b.id)).every(b=>b.width===90));select('l');input('c-height',48);s=await exportState();assert.ok(s.buttons.filter(b=>['l','r'].includes(b.id)).every(b=>b.height===48));
input('allOpacity',40);s=await exportState();assert.equal(s.controlsOpacity,40);assert.ok([...s.faces,...s.buttons].every(b=>b.opacity===40));
el('#eightRows').onclick();s=await exportState();const circles=[...s.faces.map(f=>({...f,width:f.size,height:f.size})),...s.buttons.filter(b=>['comboA','comboB','custom3','custom4'].includes(b.id))];assert.equal(new Set(circles.map(r=>r.y)).size,2);
frame();const bufferSize=[board.width,board.height];
// Rotation changes CSS geometry, never the backing store or saved layout coordinates.
const layoutBeforeRotation=await exportState();
for(const [width,height]of [[402,185],[650,299],[874,402]]){board.getBoundingClientRect=()=>({left:0,top:0,width,height});frame();assert.deepEqual([board.width,board.height],bufferSize);}
assert.deepEqual(await exportState(),layoutBeforeRotation);
const event=(x,y,id=1)=>({clientX:x,clientY:y,pointerId:id,preventDefault(){}}),center=id=>{const b=circles.find(r=>r.id===id);return{x:b.x+b.width/2,y:b.y+b.height/2};};
await el('#close').onclick();const lastInput=()=>worker.messages.filter(m=>m.type==='input').at(-1);
const a=center('comboA'),b=center('comboB');board.emit('pointerdown',event(a.x,a.y,1));assert.equal(lastInput().mask,(1<<7)|(1<<10)|(1<<11));board.emit('pointerdown',event(b.x,b.y,2));assert.equal(lastInput().mask,(1<<7)|(1<<6)|(1<<10)|(1<<11));board.emit('pointerup',event(a.x,a.y,1));assert.equal(lastInput().mask,(1<<6)|(1<<10)|(1<<11));board.emit('pointerup',event(b.x,b.y,2));assert.equal(lastInput().mask,0);
const c=center('custom4'),comboMask=(1<<8)|(1<<9)|(1<<10);
board.emit('pointerdown',event(c.x,c.y,3));assert.equal(lastInput().mask,0);
board.emit('pointercancel',event(c.x,c.y,3));assert.equal(lastInput().mask,0);
board.emit('pointerdown',event(c.x,c.y,3));board.emit('pointerup',event(c.x,c.y,3));assert.equal(lastInput().mask,comboMask);
frame();
board.emit('pointerdown',event(b.x,b.y,2));assert.equal(lastInput().mask,comboMask|(1<<6)|(1<<11));
board.emit('pointerup',event(b.x,b.y,2));assert.equal(lastInput().mask,comboMask);
board.emit('pointerdown',event(c.x,c.y,3));board.emit('pointerup',event(c.x,c.y,3));assert.equal(lastInput().mask,0);
board.emit('pointerdown',event(c.x,c.y,3));board.emit('pointerup',event(c.x,c.y,3));assert.equal(lastInput().mask,comboMask);
// Editor controls and drag keep position independent from group size.
await pauseAndEdit();assert.equal(el('#workspace').hidden,false);
assert.equal(lastInput().mask,0,'pausing releases locked inputs');
board.emit('pointerdown',event(270,20));assert.equal(el('#selected').value,'menu');assert.equal(el('#gameDialog').open,false);board.emit('pointerup',event(270,20));
el('#snapEnabled').onchange({target:{checked:false}});const originalA=circles.find(r=>r.id==='a'),ap=center('a');board.emit('pointerdown',event(ap.x,ap.y));board.emit('pointermove',event(ap.x-20,ap.y-10));board.emit('pointerup',event(ap.x-20,ap.y-10));s=await exportState();assert.equal(s.faces.find(r=>r.id==='a').x,originalA.x-20);assert.equal(s.faces.find(r=>r.id==='a').y,originalA.y-10);
el('#selectEight').onclick();el('[data-align="horizontal"]').onclick();s=await exportState();assert.equal(new Set([...s.faces,...s.buttons.filter(b=>['comboA','comboB','custom3','custom4'].includes(b.id))].map(b=>b.y)).size,1);
el('#undo').onclick();await el('#close').onclick();assert.equal(worker.messages.at(-1).type,'resume');
// Exported schema can be imported without losing assignments or group dimensions.
await pauseAndEdit();const exported=await exportState();el('#import').onclick();await el('#file').onchange({target:{files:[{size:1000,async text(){return JSON.stringify({layout:exported});}}],value:''}});await new Promise(r=>setTimeout(r,0));assert.deepEqual(await exportState(),exported);
frame();console.log('PASS UI: custom checkbox assignment/name, synchronized dimension groups, opacity, eight-key preset, real input bridge/shared release, free dragging, multiselect alignment/undo and JSON round trip');


await new Promise(r=>setTimeout(r,200));assert.deepEqual(await dbGet('layout:'+gameId),await exportState());console.log('PASS local layout persistence and stable canvas buffers through rotation');

assert.equal(el('#fpsOverlay').hidden,true);el('#showFPS').onchange({target:{checked:true}});worker.onmessage({data:{type:'fps',value:58.7}});frame();assert.equal(el('#fpsOverlay').textContent,'已暂停');el('#showFPS').onchange({target:{checked:false}});assert.equal(el('#fpsOverlay').hidden,true);console.log('PASS FPS overlay toggle and emulator FPS reporting');

// Dynamic key lifecycle: create, assign, remove, undo, export/import.
el('#addControl').onclick();select('custom5');
for(const box of arrays.get('[data-combo-input]'))box.checked=['l','a'].includes(box.dataset.comboInput);
arrays.get('[data-combo-input]')[0].onchange();el('#customName').onchange({target:{value:'快攻'}});
s=await exportState();assert.deepEqual(s.buttons.find(b=>b.id==='custom5').inputs,['l','a']);assert.equal(s.buttons.length,11);
el('#deleteControl').onclick();assert.equal((await exportState()).buttons.length,10);el('#undo').onclick();assert.equal((await exportState()).buttons.length,11);
select('a');el('#deleteControl').onclick();assert.equal((await exportState()).faces.length,3);el('#undo').onclick();assert.equal((await exportState()).faces.length,4);
select('a');for(const box of arrays.get('[data-combo-input]'))box.checked=['x','r'].includes(box.dataset.comboInput);arrays.get('[data-combo-input]')[0].onchange();
const dynamic=await exportState();el('#import').onclick();await el('#file').onchange({target:{files:[{size:1000,async text(){return JSON.stringify({layout:dynamic});}}],value:''}});await new Promise(r=>setTimeout(r,0));assert.deepEqual(await exportState(),dynamic);
console.log('PASS dynamic keys: add, assignments, delete ABXY/custom, undo and JSON round trip');

select('a');el('#controlColor').onchange({target:{value:'lime'}});assert.equal((await exportState()).faces.find(b=>b.id==='a').color,'lime');frame();el('#undo').onclick();assert.equal((await exportState()).faces.find(b=>b.id==='a').color,undefined);select('custom5');el('#controlColor').onchange({target:{value:'dark'}});const colored=await exportState();el('#import').onclick();await el('#file').onchange({target:{files:[{size:1000,async text(){return JSON.stringify({layout:colored});}}],value:''}});await new Promise(r=>setTimeout(r,0));assert.deepEqual(await exportState(),colored);frame();console.log('PASS circle colors: face/custom selection, render cache invalidation, undo and import/export');

// A load finishing after iOS backgrounds the app must not resume behind the lock screen.
await el('#close').onclick();deferLoad=true;deliverLoad=null;const loading=el('#launchSave').onclick();
for(let n=0;n<100&&!deliverLoad;n++)await new Promise(r=>setTimeout(r,1));assert.ok(deliverLoad);
document.hidden=true;for(const f of documentEvents.visibilitychange||[])f();deliverLoad();await loading;
assert.equal(worker.messages.some(m=>m.type==='resume'),false);
document.hidden=false;for(const f of documentEvents.visibilitychange||[])f();await el('#resumeGame').onclick();assert.equal(worker.messages.some(m=>m.type==='resume'),true);deferLoad=false;
await pauseAndEdit();select('a');input('c-x',0);input('c-circleSize',96);const bounded=await exportState();assert.ok(bounded.faces.every(f=>f.x>=0&&f.x+f.size<=874));
const legacyId=await legacyRomIdentity(file);await dbPut('save:'+legacyId,new Uint8Array([42]));await el('#close').onclick();await el('#launchSave').onclick();const migrated=await dbGet('save:sha256-'+[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(v=>v.toString(16).padStart(2,'0')).join('')+'-'+file.size);assert.deepEqual(migrated,new Uint8Array([42]));
console.log('PASS PWA lifecycle: background load stays paused, explicit resume, edge resize stays reloadable, legacy save migration');
