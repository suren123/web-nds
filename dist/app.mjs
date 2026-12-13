import {installDataManager} from './data-manager.mjs?v=0.0.1-pwa31';
import {FrameMeter} from './frame-meter.mjs?v=0.0.1-pwa31';
import {installViewport} from './viewport.mjs?v=0.0.1-pwa31';
import {objectFor,geometry,snapPosition,alignControls,arrangeEight,placeAddedControls,addCircle,moveToCircle,setTopKey,pausePosition,hitForEdit} from './editor.mjs?v=0.0.1-pwa31';
import {SYSTEMS,systemOf,gameFileTypes} from './systems.mjs?v=0.0.1-pwa31';
import {EJSEngine} from './ejs-engine.mjs?v=0.0.1-pwa31';
import {SwitchEngine,switchAvailable} from './switch-engine.mjs?v=0.0.1-pwa31';
import {PSPEngine} from './psp-engine.mjs?v=0.0.1-pwa31';
import {PlayEngine,iosWebKit,playMode} from './play-engine.mjs?v=0.0.1-pwa31';
import {ThreeEngine} from './three-engine.mjs?v=0.0.1-pwa31';
import {NDSEngine} from './emulator.mjs?v=0.0.1-pwa31';
import {dbGet,dbPutMany} from './storage.mjs?v=0.0.1-pwa31';
import {saveFilename,validateSave,migrateLibrary,listGames,importGame,getGame,getGameFile,removeGameROM,markPlayed,putGameRenderScale,putPS2Mode,getGameLayout,putGameLayout,getDefaultLayout,putDefaultLayout,getGameSave,getGameSnapshot,putGameSnapshot,snapshotEntry,snapshotKey} from './library.mjs?v=0.0.1-pwa31';
import {W,H,playLayout,stickAxes,dualScreen,swapScreens,setBottomHidden,FLOATING_STICK_ZONE,DEFAULT,clone,rects,screens,expanded,contains,conflicts,hit,inputsAt,deltaMapping,validState,arrangeRows,applyOpacity,applySizes,defaultLayout as factoryLayout,assignable,keyLabel,screenRatio,isShoulder,isCustom,isCircle,normalizeGeometry} from './layout.mjs?v=0.0.1-pwa31';
const $=s=>document.querySelector(s),board=$('#board'),STORAGE='court-touch-layout-v1',controlLayers=new Map();
let ctx=board.getContext('2d');
const playSurface=globalThis.getComputedStyle?.(board).getPropertyValue('--play-surface').trim()||'#173544';
// Keep backing buffers independent of Safari's animated viewport. CSS scales the canvas.
const renderRatio=Math.min(globalThis.devicePixelRatio||1,2);
board.width=Math.round(W*renderRatio);board.height=Math.round(H*renderRatio);
const portraitQuery=window.matchMedia?.('(orientation: portrait)');
const isPortrait=()=>portraitQuery?.matches??false;
let orientationSettled=true,appReady=false;
const viewport=installViewport({
 onResize:releasePointers,
 onSettled:()=>{
  orientationSettled=true;
  if(appReady){
   handleOrientation();
   if(view==='game')refreshPlayLayout();
  }
 }
});
if(/iPhone/i.test(navigator.userAgent||''))document.body.classList.add('iphone');
let controlsDirty=true;
let state=clone(DEFAULT),selected='dpad',pointers=new Map(),keys=new Set(),history=[],drag=null,saveTimer,toastTimer,active=new Set(),guides=[],multi=new Set(),multiMode=false;
const pressedControls=new Set(),lockedControls=new Map();
let defaultLayout,editingTemplate,layoutGameId=null,layoutRevision=0,writtenRevision=0,layoutWrites=Promise.resolve(true);
let layoutRecovery=null,layoutNotice='';
function readLegacyLayout(raw){
 const layout=validState(raw);
 if(layout.system)throw Error('原有布局仅支持 NDS');
 if(raw.version<3)placeAddedControls(layout);
 if(raw.version===1)arrangeRows(layout);
 return layout;
}
try{const saved=localStorage.getItem(STORAGE);if(saved){layoutRecovery=localStorage.getItem('court-layout-recovery');try{const raw=JSON.parse(saved);state=readLegacyLayout(raw);if(raw.version===4&&JSON.stringify({...raw,stickMode:state.stickMode})!==JSON.stringify(state))layoutNotice='已修复布局边界并保留原始备份';}catch{layoutRecovery=saved;layoutNotice='保存的布局无法读取，已保留原始备份，可在本机数据中导出';}if(layoutNotice){localStorage.setItem('court-layout-recovery',saved);layoutRecovery=saved;}}}catch{}

const names={dpad:'圆形摇杆',face:'ABXY',comboA:'自定义 1',comboB:'自定义 2',custom3:'自定义 3',custom4:'自定义 4',l:'L',r:'R',a:'A',b:'B',x:'X',y:'Y',menu:'MENU',select:'SELECT',start:'START',swap:'换屏键',main:'中央大屏',mini:'左上小屏',边界:'画布边界'};
function toast(message){
 const notice=$('#gameDialog').open?$('#gameStatus'):$('#toast');
 notice.textContent=message;
 notice.classList.add('show');
 clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>notice.classList.remove('show'),2800);
}
function remember(){history.push(clone(state));if(history.length>40)history.shift();$('#undo').disabled=false;}
function flushLayout(){
 clearTimeout(saveTimer);
 if(layoutRevision===writtenRevision)return layoutWrites;
 let layout;
 try{layout=validState(state);}catch{toast('当前布局无法保存');return Promise.resolve(false);}
 const revision=layoutRevision,id=layoutGameId;
 layoutWrites=layoutWrites.then(async()=>{
  if(revision<=writtenRevision)return true;
  if(id)await putGameLayout(id,layout);
  else{await putDefaultLayout(layout);if(!layout.system)defaultLayout=layout;}
  writtenRevision=revision;
  return true;
 }).catch(()=>{toast('布局未能保存，请导出备份后重试');return false;});
 return layoutWrites;
}
function save(){normalizeGeometry(state);refreshScreenButtons();layoutRevision++;clearTimeout(saveTimer);saveTimer=setTimeout(flushLayout,180);}
function useLayout(layout,id){
 state=validState(layout);
 buildCombinations();
 layoutGameId=id;
 showTopKeys(false);
 selected='dpad';
 history=[];
 multi.clear();
 multiMode=false;
 release();
 $('#undo').disabled=true;
 $('#resetLayout').textContent=id?'套用默认布局':'恢复出厂布局';
 refreshScreenButtons();
 syncControls();
}
// Only the part of a safe inset that reaches the canvas matters. Safari's
// toolbars can leave margins that already clear a cutout. Measure on layout
// changes, never in the animation loop or on each pointer move.
let playing=state;
function refreshPlayLayout(){
 if(isPortrait())return;
 controlsDirty=true;
 playing=state;
 const area=$('#workspace').getBoundingClientRect(),rect=board.getBoundingClientRect();
 if(!rect.width||!rect.height)return;
 const style=globalThis.getComputedStyle?.(board);
 const inset=edge=>parseFloat(style?.getPropertyValue('--game-safe-'+edge))||0;
 const left=Math.max(0,inset('left')+area.left-rect.left);
 const right=Math.max(0,inset('right')+rect.left+rect.width-area.left-area.width);
 const top=Math.max(0,inset('top')+area.top-rect.top);
 const bottom=Math.max(0,inset('bottom')+rect.top+rect.height-area.top-area.height);
 const bounds={
  x:left*W/rect.width,y:top*H/rect.height,
  width:W-(left+right)*W/rect.width,height:H-(top+bottom)*H/rect.height
 };
 playing=playLayout(state,bounds);
 const fps=$('#fpsOverlay');
 fps.style?.setProperty('right',right+8+'px');
 fps.style?.setProperty('top',top+8+'px');
 const button=$('#exitFocus'),key=objectFor(playing,'menu');
 button.classList[key?'remove':'add']('pause-icon');
 const menu=key||pausePosition(playing,bounds,Math.min(44*W/rect.width,bounds.width,bounds.height),showFPS);
 for(const [edge,value,base]of [['left',menu.x,W],['top',menu.y,H],['width',menu.width,W],['height',menu.height,H]]){
  button.style?.setProperty(edge,`${100*value/base}%`);
 }
}
function refreshScreenButtons(){
 $('#screenActions').hidden=!dualScreen(state);
 $('#rows').textContent=state.system?'排列基础圆键':'将 ABXY 排成两行';
 $('#hideBottom').textContent=state.hideBottom?'显示下屏':'隐藏下屏';
 if(view==='game')refreshPlayLayout();
}

function check(){const c=conflicts(state);$('#warning').hidden=!c.length;$('#warning').textContent=c.length?'触控区有重叠或越界：'+c.slice(0,4).map(([a,b])=>(names[a]||a)+' / '+(names[b]||b)).join('、')+'。画布外的部分不会响应；按键之间重叠时可调整间距。':'';return c;}
function releasePointers(){
 controlsDirty=true;
 pointers.clear();keys.clear();active.clear();pressedControls.clear();drag=null;guides=[];
 if(lockedControls.size&&view==='game'&&engine.running&&!isPortrait()&&!document.hidden)updateActive();
 else engine?.setInput(new Set(),null);
}
function release(){lockedControls.clear();releasePointers();}
function updated(){normalizeGeometry(state);if(!objectFor(state,selected))selected='dpad';release();save();check();updateReadout();}
function swap(){if(!dualScreen(state))return;remember();releasePointers();swapScreens(state);$('#hideBottom').textContent='隐藏下屏';save();if(view==='editor')syncControls();toast(state.swapped?'下屏放大，触控区域已移到大屏':'上屏放大，触控区域已移到小屏');}
$('#open').onclick=()=>requestEditor(selectedGame,'detail');
$('#defaultLayout').onclick=()=>requestEditor(null,'settings');
$('#exitFocus').onclick=openPause;
$('#close').onclick=()=>finishEditor();
$('#resetLayout').onclick=()=>{
 if(!confirm(layoutGameId?'将默认布局套用到这款游戏？':'将默认布局恢复为出厂设置？'))return;
 remember();
 state=layoutGameId?clone(editingTemplate):factoryLayout(state.system);
 updated();
 syncControls();
};
$('#swap').onclick=swap;
$('#hideBottom').onclick=()=>{
 if(!dualScreen(state))return;
 remember();
 setBottomHidden(state,!state.hideBottom);
 if(state.hideBottom&&screens(state).every(r=>r.id!==selected)&&['main','mini'].includes(selected))selected='dpad';
 updated();
 syncControls();
};
$('#rows').onclick=()=>{remember();arrangeRows(state);updated();syncControls();toast('已排列基础圆键');};
$('#allOpacity').addEventListener('pointerdown',remember);$('#allOpacity').addEventListener('keydown',e=>{if(!e.repeat)remember();});$('#allOpacity').oninput=e=>{const n=Number(e.target.value);if(!Number.isFinite(n))return;applyOpacity(state,Math.max(0,Math.min(100,Math.round(n))));updated();syncControlValues();};
$('#stickMode').onchange=e=>{
 remember();
 state.stickMode=e.target.value;
 updated();
 syncControls();
};
$('#directionSource').onchange=e=>{
 if(!state.directionSource)return;
 remember();
 state.directionSource=e.target.value;
 updated();
 syncControls();
};
$('#selected').onchange=e=>{selected=e.target.value;syncControls();};
$('#undo').onclick=()=>{if(!history.length){toast('还没有可撤销的调整');return;}state=history.pop();updated();syncControls();toast('已撤销');};
document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{remember();state=factoryLayout(state.system);if(b.dataset.preset==='large'){state.dpad={x:60,y:214,size:160,padding:0,opacity:100};state.faces.forEach(f=>{f.x+=2;f.y+=2;f.size=58;f.padding=0;});}updated();syncControls();toast('已切换预设，可用“撤销调整”恢复');});
const getObject=()=>objectFor(state,selected);
function fields(){if(selected==='dpad'){
 const size=['size','摇杆直径',48,200];
 return state.stickMode==='floating'?[size]:[size,['padding','触控半径外扩',0,64],['x','水平位置',0,W],['y','垂直位置',0,H]];
 }
 if(isCircle(selected))return[['circleSize','圆键统一直径',24,96],['padding','触控外扩（每边）',0,32],['x','水平位置',0,W],['y','垂直位置',0,H]];
 if(['main','mini'].includes(selected))return[['width','画面宽度（等比例）',80,Math.floor(H/screenRatio(state,selected))],['x','水平位置',0,W],['y','垂直位置',0,H]];
 return [['width','按钮宽度',36,240],['height','按钮高度',24,100],['padding','触控外扩（每边）',0,30],['x','水平位置',0,W],['y','垂直位置',0,H]];}
function fieldValue(key){return key==='circleSize'?state.circleSize:getObject()[key];}
function setValue(key,n,min,max){const o=getObject();if(!Number.isFinite(n))return;n=Math.round(Math.max(min,Math.min(max,n)));
 if(key==='circleSize'){const delta=n-state.circleSize;for(const r of rects(state).filter(r=>r.kind==='face'||r.kind==='custom')){const obj=objectFor(state,r.id);obj.x-=delta/2;obj.y-=delta/2;}state.circleSize=n;applySizes(state);}
 else if(['width','height'].includes(key)&&!['main','mini'].includes(selected)){state[isShoulder(selected)?'shoulderSize':'menuSize'][key]=n;applySizes(state);}
 else{if(selected==='dpad'&&key==='size'){const delta=n-o.size;o.x-=delta/2;o.y-=delta/2;}o[key]=n;}
 updated();syncControlValues();}
function syncControlValues(){$('#allOpacity').value=state.controlsOpacity;$('#allOpacityValue').textContent=state.controlsOpacity+'%';const o=getObject();for(const [key]of fields()){const el=$('#c-'+key),nu=$('#n-'+key);if(el)el.value=fieldValue(key);if(nu)nu.value=fieldValue(key);}updateReadout();}
function syncControls(){refreshControlList();const container=$('#controls');container.replaceChildren();$('#selected').value=selected;
 const position=document.createElement('details');
 const positionTitle=document.createElement('summary');
 positionTitle.textContent='精确位置';
 position.append(positionTitle);
 for(const [key,label,min,max]of fields()){
  const wrap=document.createElement('div');wrap.className='control';const head=document.createElement('div');head.className='control-head';const lab=document.createElement('label');lab.textContent=label;lab.htmlFor='c-'+key;head.append(lab);const stepper=document.createElement('div');stepper.className='stepper';
  const dec=document.createElement('button');dec.textContent='−';dec.setAttribute('aria-label',label+'减一');const inc=document.createElement('button');inc.textContent='+';inc.setAttribute('aria-label',label+'加一');const num=document.createElement('input');num.type='number';num.id='n-'+key;num.min=min;num.max=max;num.step=1;num.inputMode='numeric';num.setAttribute('aria-label',label+'数值');
  stepper.append(dec,num,inc);head.append(stepper);const range=document.createElement('input');range.type='range';range.id='c-'+key;range.min=min;range.max=max;range.step=1;range.setAttribute('aria-label',label);
  range.addEventListener('pointerdown',remember);range.addEventListener('keydown',e=>{if(!e.repeat)remember();});range.oninput=e=>setValue(key,+e.target.value,min,max);num.onfocus=remember;num.onchange=e=>{setValue(key,Number(e.target.value),min,max);syncControlValues();};dec.onclick=()=>{remember();setValue(key,fieldValue(key)-1,min,max);};inc.onclick=()=>{remember();setValue(key,fieldValue(key)+1,min,max);};wrap.append(head,range);
  (key==='x'||key==='y'?position:container).append(wrap);
 }
 if(selected!=='dpad'||state.stickMode!=='floating')container.append(position);
 syncControlValues();syncEditor();check();}
function updateReadout(){const o=getObject();let description;if(selected==='dpad')description=state.stickMode==='floating'?`摇杆直径 ${o.size} · 左半屏可起杆`:`摇杆直径 ${o.size} · 圆形触控直径 ${o.size+2*o.padding}`;else if(isCircle(selected))description=`圆键直径 ${state.circleSize} · 圆形触控直径 ${state.circleSize+2*o.padding} · 圆键大小同步`;else if(['main','mini'].includes(selected))description=`画面 ${o.width} × ${Math.round(o.width*screenRatio(state,selected))}`;else description=`可见 ${o.width} × ${o.height} · ${isShoulder(selected)?'肩键':'顶部按键'}大小同步`;$('#sizeReadout').textContent=description;}
function exportData(){return {app:'Web Arcade',version:4,referenceSize:{width:W,height:H},device:'iPhone 17 Pro landscape',savedAt:new Date().toISOString(),layout:state,deltaMapping:deltaMapping(state),warnings:conflicts(state),note:state.system?undefined:'网页布局参数。deltaMapping 仅作固定摇杆的位置和尺寸参考。'};}
function json(){return JSON.stringify(exportData(),null,2);}
$('#download').onclick=()=>{const blob=new Blob([json()],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Web-'+SYSTEMS[systemOf(state)].name+'-layout.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);toast('已导出；可把 JSON 文件发回聊天');};
$('#copy').onclick=async()=>{try{await navigator.clipboard.writeText(json());toast('已复制完整布局参数');}catch{const t=$('#fallback');t.hidden=false;t.value=json();t.focus();t.select();toast('请长按下方文本框，选择全选并复制');}};
let importLayoutTarget=null;
$('#import').onclick=()=>{if(view==='editor'&&!busy){importLayoutTarget={id:layoutGameId};$('#file').click();}};
$('#file').onchange=e=>{
 const file=e.target.files[0],target=importLayoutTarget;
 e.target.value='';
 importLayoutTarget=null;
 if(!file||view!=='editor'||target?.id!==layoutGameId)return;
 return runBusy(async()=>{
  if(file.size>200000)throw Error('文件太大，请选择布局 JSON');
  const raw=JSON.parse(await file.text()),layout=validState(raw);
  if(systemOf(layout)!==systemOf(state))throw Error('请选择 '+SYSTEMS[systemOf(state)].name+' 的按键布局');
  if((raw.layout||raw).version<3)placeAddedControls(layout);
  remember();
  state=layout;
  updated();
  syncControls();
  if(await flushLayout())toast('布局已导入');
 });
};
function point(e){const r=board.getBoundingClientRect();return {x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height};}
function choose(r){selected=r.id;$('#selected').value=selected;syncControls();}
board.addEventListener('pointerdown',e=>{
 e.preventDefault();
 if(busy||isPortrait())return;
 board.setPointerCapture(e.pointerId);
 const p=point(e);
 if(view==='editor'){
  const r=hitForEdit(state,p,selected);
  if(!r||drag)return;
  if(multiMode&&!['main','mini'].includes(r.id)){
   if(multi.has(r.id))multi.delete(r.id);else multi.add(r.id);
   choose(r);
   return;
  }
  choose(r);
  drag={id:e.pointerId,start:p,original:clone(getObject()),moved:false};
  return;
 }
 if(view!=='game'||!engine.running||$('#gameDialog').open)return;
 if(state.system&&engine.audio?.state!=='running')engine.sound();
 const floating=state.stickMode==='floating';
 if(floating)p.stick=false;
 const r=hit(playing,p);
 if(r?.id==='menu'){openPause();return;}
 if(r?.id==='swap'){swap();return;}
 if(floating&&!r?.kind&&!r?.touch&&contains(FLOATING_STICK_ZONE,p)){
  p.stickOrigin={x:p.x,y:p.y};
 }
 if(floating&&r?.touch)p.stylusId=r.id;
 p.stick=Boolean(p.stickOrigin)||r?.id==='dpad';
 if(p.stick&&[...pointers.values()].some(v=>v.stick&&!v.ignored))p.ignored=true;
 if(r?.holdToggle&&r.inputs.length)p.toggleTarget=r.id;
 pointers.set(e.pointerId,p);
 updateActive();
});
board.addEventListener('pointermove',e=>{
 if(isPortrait())return;
 if(view==='editor'&&drag?.id===e.pointerId){
  const p=point(e),dx=p.x-drag.start.x,dy=p.y-drag.start.y;
  if(!drag.moved){
   if(Math.hypot(dx,dy)<2)return;
   remember();
   drag.moved=true;
  }
  const snapped=snapPosition(state,selected,drag.original.x+dx,drag.original.y+dy);
  const object=getObject();
  object.x=snapped.x;
  object.y=snapped.y;
  guides=snapped.guides;
  syncControlValues();
  check();
  save();
  return;
 }
 if(pointers.has(e.pointerId)){
  e.preventDefault();
  Object.assign(pointers.get(e.pointerId),point(e));
  updateActive();
 }
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])board.addEventListener(type,e=>{
 const p=pointers.get(e.pointerId);
 pointers.delete(e.pointerId);
 if(type==='pointerup'&&p?.toggleTarget&&view==='game'&&engine.running&&!isPortrait()&&!document.hidden){
  const r=hit(playing,{...point(e),stick:false});
  if(r?.id===p.toggleTarget){
   if(!lockedControls.delete(r.id))lockedControls.set(r.id,r.inputs);
  }
 }
 if(drag?.id===e.pointerId){drag=null;guides=[];}
 updateActive();
});
for(const type of ['touchstart','touchmove','touchend','gesturestart','gesturechange','gestureend'])board.addEventListener(type,e=>{if(e.cancelable)e.preventDefault();if(type==='touchstart')window.getSelection?.()?.removeAllRanges();},{passive:false});
for(const type of ['contextmenu','selectstart','dragstart'])document.addEventListener(type,e=>{if(!e.target?.closest?.('input,textarea,[contenteditable=true]'))e.preventDefault();});
let pressedElement,pressPointer;
function clearTouchPress(){
 pressedElement?.classList.remove('touch-pressed');
 pressedElement=null;
 pressPointer=null;
}
document.addEventListener('pointerdown',e=>{
 if(!e.isPrimary||!['touch','pen'].includes(e.pointerType))return;
 clearTouchPress();
 const control=e.target.closest?.('button, summary, select, .switch-row, a[href]');
 if(!control||control.matches(':disabled, .switch-row:has(input:disabled)'))return;
 pressedElement=control;
 pressPointer=e.pointerId;
 control.classList.add('touch-pressed');
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,e=>{
 if(e.pointerId===pressPointer)clearTouchPress();
});
window.addEventListener('blur',()=>{clearTouchPress();release();});
const keyboard={c:'c',d:'z',e:'l2',r:'r2',t:'l3',g:'r3',Shift:'select',ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',z:'b',x:'a',a:'y',s:'x',q:'l',w:'r',Enter:'start'};
window.addEventListener('keydown',e=>{
 if(busy||$('#rotateDialog').open||$('#gameDialog').open)return;
 if(e.key==='Escape'){
  if(view==='editor')finishEditor();
  else if(view==='game')openPause();
  return;
 }
 if(view!=='game'||!engine.running||isPortrait()||['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName))return;
 const key=state.system==='md'&&e.key==='Shift'?'mode':keyboard[e.key];
 if(key){e.preventDefault();keys.add(key);updateActive();}
});
window.addEventListener('keyup',e=>{
 const key=state.system==='md'&&e.key==='Shift'?'mode':keyboard[e.key];
 if(key&&keys.delete(key))updateActive();
});
function updateActive(){
 controlsDirty=true;
 if(view!=='game'||!engine.running||isPortrait())return;
 active=new Set(keys);
 for(const inputs of lockedControls.values())for(const key of inputs)active.add(key);
 pressedControls.clear();
 let touch=null,axes;
 for(const p of pointers.values()){
  const r=hit(playing,p);
  if(r?.kind)pressedControls.add(r.id);
  if(r?.kind==='dpad'&&state.directionSource&&state.directionSource!=='digital')axes=stickAxes(r,p);
  if(p.toggleTarget||r?.holdToggle)continue;
  for(const key of inputsAt(r,p))active.add(key);
  if(touch||!r?.touch)continue;
  touch={
   x:Math.min(255,Math.max(0,Math.floor((p.x-r.x)/r.width*256))),
   y:Math.min(191,Math.max(0,Math.floor((p.y-r.y)/r.height*192)))
  };
 }
 engine.setInput(active,touch,axes);
}
function circle(x,y,r,fill,stroke){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1.5;ctx.stroke();}}
function round(x,y,w,h,r,fill,stroke){ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke();}}
function text(t,x,y,size=12,color='#e9f3ed',align='center',weight=500){ctx.fillStyle=color;ctx.font=`${weight} ${size}px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif`;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(t,x,y);}
function drawHoldIndicator(button,ink,locked){
 const size=Math.min(12,button.width*.2);
 const x=button.x+button.width*.72,y=button.y+button.height*.24;
 ctx.beginPath();
 ctx.arc(x,y,size*.25,Math.PI,2*Math.PI);
 ctx.lineWidth=1;
 ctx.strokeStyle=ink;
 ctx.stroke();
 round(x-size/2,y,size,size*.62,1.5,locked?ink:null,ink);
}
let showFPS=false,lastMeterLabel=0;const frameMeter=new FrameMeter();
try{showFPS=localStorage.getItem('web-nds-show-fps')==='true';}catch{}
$('#showFPS').checked=showFPS;$('#fpsOverlay').hidden=!showFPS;
$('#showFPS').onchange=e=>{showFPS=e.target.checked;$('#fpsOverlay').hidden=!showFPS;try{localStorage.setItem('web-nds-show-fps',String(showFPS));}catch{toast('无法保存帧率开关设置');}};
function draw(){
 if((view!=='editor'&&view!=='game')||isPortrait()){requestAnimationFrame(draw);return;}
 if(showFPS||!(engine instanceof PlayEngine))engine.presentFrame();
 if(showFPS){
  const now=performance.now(),meter=frameMeter.sample(engine.framesReceived,now,engine.loaded&&engine.running);
  if(now-lastMeterLabel>250||!engine.running){const label=!engine.loaded?'FPS —':!engine.running?'已暂停':`FPS ${meter.fps??'—'}`;if($('#fpsOverlay').textContent!==label)$('#fpsOverlay').textContent=label;lastMeterLabel=now;}
 }
 // EmulatorJS owns its video surface. A static control layer can stay
 // composited across frames, including on 120 Hz displays.
 if(view==='game'&&engine.position&&!controlsDirty){requestAnimationFrame(draw);return;}
 controlsDirty=false;
 ctx.setTransform(board.width/W,0,0,board.height/H,0,0);
 const layout=view==='game'?playing:state;
 ctx.fillStyle=playSurface;
 ctx.fillRect(0,0,W,H);
 for(const s of screens(layout)){round(s.x-2,s.y-2,s.width+4,s.height+4,4,'#0b2230','#416374');ctx.fillStyle='#102c39';ctx.fillRect(s.x,s.y,s.width,s.height);
  ctx.save();ctx.beginPath();ctx.rect(s.x,s.y,s.width,s.height);ctx.clip();
  if(engine.loaded&&layoutGameId===gameId){
   if(engine.position){
    engine.position(s,W,H);
    ctx.clearRect(s.x,s.y,s.width,s.height);
   }else{
    ctx.imageSmoothingEnabled=false;
    ctx.drawImage(engine.screens[s.touch?1:0],s.x,s.y,s.width,s.height);
   }
  }
  if(s.touch)for(const p of pointers.values())if(!p.toggleTarget&&contains(s,p)&&hit(layout,p)?.id===s.id){ctx.strokeStyle='#b9a5ff';ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,12,0,Math.PI*2);ctx.stroke();}ctx.restore();
 }
 if(view==='editor'&&state.editor.grid){ctx.strokeStyle='#c9bbff29';ctx.lineWidth=.6;ctx.beginPath();for(let x=0;x<=W;x+=state.editor.gridSize){ctx.moveTo(x,0);ctx.lineTo(x,H);}for(let y=0;y<=H;y+=state.editor.gridSize){ctx.moveTo(0,y);ctx.lineTo(W,y);}ctx.stroke();}
 const all=rects(layout);
 const stickPointer=[...pointers.values()].find(p=>p.stick&&!p.ignored);
 const touchedStick=stickPointer&&hit(layout,stickPointer);
 if(state.stickMode==='floating'){
  all.shift();
  if(touchedStick)all.unshift(touchedStick);
  if(view==='editor'){
   const {width,height}=FLOATING_STICK_ZONE;
   ctx.fillStyle='#8ad6e812';ctx.fillRect(0,0,width,height);
   ctx.strokeStyle='#8ad6e8';ctx.lineWidth=1;ctx.setLineDash([5,4]);
   ctx.beginPath();ctx.moveTo(width,0);ctx.lineTo(width,height);ctx.stroke();ctx.setLineDash([]);
  }
 }
 for(const r of all){const mapped=r.kind==='dpad'?['up','down','left','right'].some(k=>active.has(k)):r.inputs.length>0&&r.inputs.every(k=>active.has(k));const on=pressedControls.has(r.id)||mapped;const isCombo=r.kind==='custom';const shade=r.color||(isCombo?(r.id==='comboA'?'lime':'blue'):'dark');let color=isCircle(r.id)?{dark:on?'#5884a4':'#21475c',lime:'#c4ec72',blue:'#8ad6e8'}[shade]:(on?'#5884a4':'#21475c');const ink=isCircle(r.id)&&shade!=='dark'?'#102a35':'#e9f3ed';
  const mainContext=ctx,pad=6,ratio=board.width/W,lw=r.width+pad*2,lh=r.height+pad*2;
  let layer=controlLayers.get(r.id);if(!layer){const canvas=document.createElement('canvas');layer={canvas,context:canvas.getContext('2d')};controlLayers.set(r.id,layer);}
  const width=Math.ceil(lw*ratio),height=Math.ceil(lh*ratio);if(layer.canvas.width!==width||layer.canvas.height!==height){layer.canvas.width=width;layer.canvas.height=height;}
  const finger=r.kind==='dpad'&&touchedStick?stickPointer:null;
  const locked=lockedControls.has(r.id);
  const layerKey=JSON.stringify([r.kind,r.label,state.system,r.customLabel,r.color,r.x,r.y,r.width,r.height,on,r.holdToggle,locked,finger?.x,finger?.y,r.kind==='dpad'?[...active].filter(k=>['up','down','left','right'].includes(k)):null]);
  if(layer.key!==layerKey){ctx=layer.context;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);ctx.setTransform(width/lw,0,0,height/lh,-(r.x-pad)*width/lw,-(r.y-pad)*height/lh);
  if(r.kind==='dpad'){
   const cx=r.x+r.width/2,cy=r.y+r.height/2,R=r.width/2;
   circle(cx,cy,R,'#112d3c','#a9cbd9');circle(cx,cy,R*.78,'#295469','#9fc7d8');circle(cx,cy,R*.2,'#2d566b');
   let vx=(active.has('right')?1:0)-(active.has('left')?1:0),vy=(active.has('down')?1:0)-(active.has('up')?1:0);
   if(finger){vx=(finger.x-cx)/R;vy=(finger.y-cy)/R;}const len=Math.hypot(vx,vy),factor=len?Math.min(1,len)*R*.52/len:0;
   for(const [dx,dy]of [[0,-1],[1,0],[0,1],[-1,0]])circle(cx+dx*R*.88,cy+dy*R*.88,2,'#ccc7fa');
   circle(cx+vx*factor,cy+vy*factor+3,R*.36,'#080811');circle(cx+vx*factor,cy+vy*factor,R*.36,on?'#b9a5ff':'#648fa4',on?'#c4ec72':'#c2e4ec');
  }else{ctx.save();const radius=['face','custom'].includes(r.kind)?r.width/2:Math.min(r.height/2,15);round(r.x,r.y+3,r.width,r.height,radius,'#080918');round(r.x,r.y,r.width,r.height,radius,color,on?'#f6f4ff':isCombo?null:'#9fc7d8');if(isCombo)drawCustomLabel(r,ink);else text(r.customLabel||r.label,r.x+r.width/2,r.y+r.height/2,r.kind==='face'?Math.min(26,r.width/Math.max(2,(r.customLabel||r.label).length*.65)):isShoulder(r.id)?21:12,ink,undefined,700);if(on){ctx.strokeStyle='#f6f4ff';ctx.lineWidth=2;ctx.beginPath();ctx.roundRect(r.x-2,r.y-2,r.width+4,r.height+4,radius+2);ctx.stroke();}ctx.restore();}
  if(r.holdToggle)drawHoldIndicator(r,ink,locked);
  layer.key=layerKey;}
  ctx=mainContext;ctx.save();ctx.globalAlpha=state.controlsOpacity/100;ctx.drawImage(layer.canvas,r.x-pad,r.y-pad,lw,lh);ctx.restore();
 }
 if(view==='editor'){const bad=new Set(conflicts(state).flat());ctx.setLineDash([5,4]);for(const r of all){const f=expanded(r);ctx.fillStyle=bad.has(r.id)?'#ff9b6220':'#8ad6e80d';if(['dpad','face','custom'].includes(r.kind)){ctx.beginPath();ctx.arc(r.x+r.width/2,r.y+r.height/2,f.width/2,0,Math.PI*2);ctx.fill();}else ctx.fillRect(f.x,f.y,f.width,f.height);ctx.strokeStyle=bad.has(r.id)?'#ffb17f':'#8ad6e8';ctx.lineWidth=1;if(['dpad','face','custom'].includes(r.kind)){ctx.beginPath();ctx.arc(r.x+r.width/2,r.y+r.height/2,f.width/2,0,Math.PI*2);ctx.stroke();}else ctx.strokeRect(f.x,f.y,f.width,f.height);}ctx.setLineDash([]);}
 if(view==='editor'){const chosen=all.filter(r=>r.id===selected||multi.has(r.id)).concat(screens(state).filter(r=>r.id===selected));for(const r of chosen){ctx.strokeStyle='#b9a5ff';ctx.lineWidth=2;if(['dpad','face','custom'].includes(r.kind)){ctx.beginPath();ctx.arc(r.x+r.width/2,r.y+r.height/2,r.width/2+5,0,Math.PI*2);ctx.stroke();}else ctx.strokeRect(r.x-5,r.y-5,r.width+10,r.height+10);}}
 if(view==='editor'&&guides.length){ctx.strokeStyle='#f5c86a';ctx.lineWidth=1;ctx.setLineDash([4,3]);for(const g of guides){ctx.beginPath();if(g.axis==='x'){ctx.moveTo(g.value,0);ctx.lineTo(g.value,H);}else{ctx.moveTo(0,g.value);ctx.lineTo(W,g.value);}ctx.stroke();}ctx.setLineDash([]);}
 requestAnimationFrame(draw);
}

let view='library',selectedGame=null,gameId=null,gameFile=null,busy=false;
let editorReturn='detail',pendingRotation=null,backgroundPaused=false;
let currentSave=null,topGame=null,canRecoverSave=false;
const pages={library:'#libraryPage',detail:'#detailPage',saves:'#savesPage',settings:'#settingsPage'};
const pageTitles={library:'Web Arcade',detail:'游戏详情',saves:'存档',settings:'设置'};

function showView(next){
 controlsDirty=true;
 view=next;
 for(const [name,selector]of Object.entries(pages))$(selector).hidden=name!==view;
 const game=view==='game',editor=view==='editor';
 $('#workspace').hidden=!game&&!editor;
 $('#panel').hidden=!editor;
 $('#appHeader').hidden=game||editor;
 document.body.classList[game?'add':'remove']('focus');
 document.body.classList[editor?'add':'remove']('panel');
 if(game)refreshPlayLayout();
 $('#homeBack').hidden=view==='library';
 $('#chooseROM').hidden=view!=='library';
 $('#openSettings').hidden=view!=='library';
 $('#pageTitle').textContent=pageTitles[view]||'';
 if(!game&&!editor){window.scrollTo?.(0,0);$('#pageTitle').focus?.({preventScroll:true});}
}
function refreshActions(){
 const hasROM=selectedGame?.hasROM===true;
 $('#panel').inert=busy;
 for(const id of ['chooseROM','importEmpty','recentROM','openSettings','homeBack','open','defaultLayout','restoreOriginalLayout','restoreSave','updateApp','importAll','exportAll','pauseControls','pauseLibrary','pauseExport','close'])$('#'+id).disabled=busy;
 $('#playGame').disabled=busy||!hasROM;
 $('#detailRenderScale').disabled=busy||!hasROM;
 $('#ps2Mode').disabled=busy||!hasROM;
 $('#pauseRenderScale').disabled=busy||!engine.loaded;
 $('#forgetROM').disabled=busy||!hasROM;
 $('#resumeGame').disabled=busy||!engine.loaded;
 $('#saveSnapshot').disabled=busy||!engine.loaded;
 $('#saveSnapshot').hidden=SYSTEMS[systemOf(selectedGame)].canSnapshot===false;
 if(SYSTEMS[systemOf(selectedGame)].canBattery===false)$('#pauseExport').hidden=true;
 $('#readSave').disabled=busy;
 $('#viewSaves').disabled=busy;
 $('#launchSave').disabled=busy||!hasROM||!currentSave;
 $('#backupSave').disabled=busy||!currentSave;
 $('#recentROM').disabled=busy||!topGame;
}
async function runBusy(work,{propagate=false}={}){
 if(busy)return;
 busy=true;
 refreshActions();
 try{return await work();}
 catch(error){if(propagate)throw error;toast(error?.name==='QuotaExceededError'?'本机空间不足，未能保存':error?.message||'操作失败，请重试');}
 finally{busy=false;refreshActions();if(pendingRotation&&!isPortrait()&&!document.hidden)handleOrientation();}
}
const gameName=game=>game?.name?.replace(/\.[^.]+$/,'')||'游戏';
// Some iOS document providers only recognize a subset of ROM extensions.
// Let the Files picker show all documents and validate the actual selection.
const iosFiles=/iP(hone|ad|od)/i.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
const switchOK=switchAvailable();
const switchError='Switch 自制程序需要支持 WebGPU 和 Memory64 的浏览器';
$('#romFile').accept=iosFiles?'':gameFileTypes.split(',').filter(x=>switchOK||x!=='.nro').join(',');
for(const [id,system]of Object.entries(SYSTEMS)){
 if(id==='switch'&&!switchOK)continue;
 const option=document.createElement('option');
 option.value=id;
 option.textContent=system.name;
 $('#layoutSystem').append(option);
 const row=document.createElement('li');
 const icon=document.createElement('img');
 icon.alt='';
 icon.src='consoles/'+id+'.webp';
 const title=document.createElement('strong'),formats=document.createElement('span');
 title.textContent=system.name;
 formats.textContent=id==='switch'?'仅自制 .nro · 实验':system.extensions.map(ext=>'.'+ext).join('  ')+(system.experimental?'  · 实验':'');
 row.append(icon,title,formats);
 $('#supportedFormats').append(row);
}
let systemFilter='all';
function platformFilter(available){
 const ids=Object.keys(SYSTEMS).filter(id=>available.some(g=>systemOf(g)===id));
 const nav=$('#systemFilter');
 const scroll=nav.scrollLeft;
 nav.hidden=ids.length<2;
 if(nav.hidden||!ids.includes(systemFilter))systemFilter='all';
 nav.replaceChildren();
 for(const id of ['all',...ids]){
  const item=document.createElement('button');
  item.type='button';
  item.textContent=id==='all'?'全部':SYSTEMS[id].name;
  item.setAttribute('aria-pressed',String(id===systemFilter));
  item.onclick=()=>{
   if(busy||systemFilter===id)return;
   systemFilter=id;
   renderLibrary(available);
  };
  nav.append(item);
 }
 nav.scrollLeft=scroll;
 return systemFilter==='all'?available:available.filter(g=>systemOf(g)===systemFilter);
}
function renderCover(target,game){
 target.replaceChildren();
 const system=systemOf(game);
 target.dataset.system=system;
 const photo=document.createElement('img');
 photo.alt='';
 photo.src='consoles/'+system+'.webp';
 photo.decoding='async';
 photo.onerror=()=>{photo.hidden=true;};
 target.append(photo);
 if(game.icon?.length===4096){
  const icon=document.createElement('canvas');
  icon.width=32;
  icon.height=32;
  icon.setAttribute('aria-hidden','true');
  const context=icon.getContext('2d');
  const pixels=context.createImageData(32,32);
  pixels.data.set(game.icon);
  context.putImageData(pixels,0,0);
  target.append(icon);
 }
}
async function refreshLibrary(){
 renderLibrary((await listGames()).filter(game=>game.hasROM));
}
function renderLibrary(games){
 const available=platformFilter(games);
 topGame=available.find(game=>game.lastPlayed)||null;
 $('#recentCard').hidden=!topGame;
 if(topGame){
  $('#recentTitle').textContent=gameName(topGame);
  $('#recentSystem').textContent=SYSTEMS[systemOf(topGame)].name;
  $('#recentAction').textContent=SYSTEMS[systemOf(topGame)].canSnapshot===false?'启动游戏':'继续上次';
  renderCover($('#recentCover'),topGame);
 }
 $('#libraryEmpty').hidden=available.length>0;
 $('#gameCount').textContent=String(available.length);
 const grid=$('#gameGrid');
 grid.replaceChildren();
 for(const game of available){
  const card=document.createElement('button');
  card.type='button';
  card.className='game-card';
  card.dataset.gameId=game.id;
  const cover=document.createElement('span'),title=document.createElement('span');
  cover.className='game-cover';
  cover.setAttribute('aria-hidden','true');
  renderCover(cover,game);
  title.className='game-card-title';
  title.textContent=gameName(game);
  const tag=document.createElement('span');
  tag.className='platform-name';
  tag.textContent=SYSTEMS[systemOf(game)].name;
  card.append(cover,title,tag);
  card.onclick=()=>{if(!busy)openDetail(game);};
  grid.append(card);
 }
 refreshActions();
}
function openDetail(game){
 selectedGame=game;
 currentSave=null;
 const platform=SYSTEMS[systemOf(game)];
 $('#detailStatus').textContent=game.system==='switch'?'仅限自制程序 · 使用 2 号手柄 · 不支持存档':'';
 $('#detailSystem').textContent=platform.name+(platform.experimental?' · 实验':'');
 $('#playLabel').textContent=game.lastPlayed&&platform.canSnapshot!==false?'继续游戏':'启动游戏';
 $('#readSave').hidden=$('#viewSaves').hidden=platform.canBattery===false;
 $('#detailTitle').textContent=gameName(game);
 $('#forgetROM').hidden=!game.hasROM;
 renderCover($('#detailCover'),game);
 showView('detail');
 syncPS2Mode();
 syncRenderScale();
 refreshActions();
}
function syncRenderScale(){
 $('#detailScaleRow').hidden=$('#pauseScaleRow').hidden=systemOf(selectedGame)!=='nds';
 const value=String(selectedGame?.renderScale??1);
 $('#detailRenderScale').value=value;
 $('#pauseRenderScale').value=value;
}
function changeRenderScale(e){
 if(busy||!selectedGame||systemOf(selectedGame)!=='nds'){syncRenderScale();return;}
 const scale=Number(e.target.value);
 return runBusy(async()=>{
  try{selectedGame=await putGameRenderScale(selectedGame.id,scale);}
  finally{syncRenderScale();}
 });
}
$('#detailRenderScale').onchange=changeRenderScale;
$('#pauseRenderScale').onchange=changeRenderScale;
if(iosWebKit())$('#ps2Mode').add(new Option('iOS 并行增强','ios'));
function syncPS2Mode(){
 const ps2=systemOf(selectedGame)==='ps2';
 $('#ps2ModeRow').hidden=!ps2;
 $('#ps2Mode').value=playMode(selectedGame?.ps2Mode);
 $('#ps2Hint').hidden=!ps2||!['ee75','gs75'].includes(selectedGame.ps2Mode);
}
$('#ps2Mode').onchange=e=>{
 if(busy||systemOf(selectedGame)!=='ps2'){syncPS2Mode();return;}
 const mode=e.target.value;
 return runBusy(async()=>{
  try{selectedGame=await putPS2Mode(selectedGame.id,mode);}
  finally{syncPS2Mode();}
 });
};
async function initializeLibrary(){
 defaultLayout=clone(state);
 $('#libraryStatus').textContent='正在打开游戏库…';
 try{
  const stored=await getDefaultLayout();
  if(stored)defaultLayout=validState(stored);
  useLayout(defaultLayout,null);
  await migrateLibrary(defaultLayout);
  $('#libraryStatus').textContent='';
 }catch(error){$('#libraryStatus').textContent='旧游戏迁移未完成：'+error.message;}
 try{
  await refreshLibrary();
 }catch(error){$('#libraryStatus').textContent='游戏库暂不可用：'+error.message;}
 refreshOriginalLayoutAction();
 if(layoutNotice)toast(layoutNotice);
 // On static hosts only a navigation controlled by our own service worker
 // can opt in to threaded WebAssembly. Consume the intent exactly once.
 let intent;
 try{
  intent=JSON.parse(sessionStorage.getItem(launchKey));
  sessionStorage.removeItem(launchKey);
 }catch{}
 if(intent?.id&&Date.now()-intent.time<90000){
  const game=await getGame(intent.id);
  if(game?.hasROM&&SYSTEMS[systemOf(game)].threaded){
   openDetail(game);
   if(threadSupport())requestPlay(game,intent.restart);
   else{unavailableThreads=true;$('#detailStatus').textContent=threadError;}
  }
 }
}

let backgroundSaveWarning='';
async function persistCurrent({pause=false,captureState=false}={}){
 if(SYSTEMS[engine.context?.system]?.canSnapshot===false)captureState=false;
 try{
  if(engine.loaded)await (pause?engine.pause({persist:true,captureState}):engine.save({captureState}));
  else if(engine.faulted&&gameId){
   const bytes=await engine.readSave();
   if(bytes.length)await writeGameSave(gameId,gameFile?.name,bytes);
  }
  canRecoverSave=false;
 }catch(error){
  canRecoverSave=true;
  $('#pauseExport').hidden=false;
  throw error;
 }
}
function writeGameSave(id,name,bytes,discardSnapshot=false,snapshot){
 const entries=[
  ['save:'+id,bytes],
  ['save-meta:'+id,{name,updatedAt:new Date().toISOString()}]
 ];
 if(snapshot?.length)entries.push(snapshotEntry(id,snapshot));
 return dbPutMany(entries,discardSnapshot&&!snapshot?.length?[snapshotKey(id)]:[]);
}
const engineEvents={
 onSave:async(bytes,context,snapshot,batteryChanged)=>{
  if(!context?.saveId)return;
  // One transaction keeps the battery and the resume point together if
  // WebKit freezes a background page in the middle of a checkpoint.
  if(bytes.length)await writeGameSave(context.saveId,context.gameName,bytes,batteryChanged,snapshot);
  else if(snapshot?.length)await putGameSnapshot(context.saveId,snapshot);
 },
 onStatus:message=>toast(message),
 onError:message=>{
  canRecoverSave=true;
  $('#pauseExport').hidden=false;
  if(engine.faulted){
   release();
   if(view==='game')openPause();
   refreshActions();
  }
  toast(message);
 }
};
const ndsEngine=new NDSEngine(engineEvents);
let engine=ndsEngine,preparedEngine=null;
const engines={psp:PSPEngine,switch:SwitchEngine,ps2:PlayEngine,'3ds':ThreeEngine};
function prepareEngine(game,restart){
 preparedEngine?.stop();
 preparedEngine=null;
 if(systemOf(game)==='nds'){ndsEngine.setMuted(muted);ndsEngine.sound();}
 else if(gameId===game.id&&engine.loaded&&!restart)engine.sound();
 else{
  const Engine=engines[systemOf(game)]||EJSEngine;
  preparedEngine=new Engine({...engineEvents,container:$('#canvasWrap'),onStatus:message=>{if($('#loadingDialog').open)$('#coreStatus').textContent=message;else toast(message);}});
  preparedEngine.setMuted(muted);
  preparedEngine.sound();
 }
}
function clearPrepared(){
 preparedEngine?.stop();
 preparedEngine=null;
}
let preparingThreads;
function cancelCoreLoad(){
 if(preparingThreads){preparingThreads.abort(Error('已取消启动'));return;}
 if(engine!==ndsEngine&&!engine.loaded)engine.controller?.abort(Error('已取消启动'));
}
$('#cancelCore').onclick=cancelCoreLoad;
$('#loadingDialog').addEventListener('cancel',e=>{e.preventDefault();cancelCoreLoad();});
let muted=false;
try{muted=localStorage.getItem('web-nds-mute')==='true';}catch{}
function setMute(value){
 muted=value;
 engine.setMuted(value);
 $('#mute').checked=value;
 $('#pauseMute').textContent=value?'取消静音':'静音';
 $('#pauseMute').setAttribute('aria-pressed',String(value));
 try{localStorage.setItem('web-nds-mute',String(value));}catch{}
}
setMute(muted);
$('#mute').onchange=e=>{setMute(e.target.checked);if(!muted&&engine.loaded)engine.sound();};
$('#pauseMute').onclick=()=>setMute(!muted);

function resumeGame(){
 controlsDirty=true;
 if(view!=='game'||!engine.loaded||engine.running||isPortrait()||document.hidden||backgroundPaused)return;
 if($('#gameDialog').open||$('#rotateDialog').open)return;
 frameMeter.reset();
 engine.resume(selectedGame?.renderScale);
}
function openPause(){
 if(view!=='game'||$('#rotateDialog').open)return;
 release();
 if(engine.running)engine.pause();
 $('#gameTitle').textContent=gameName({name:gameFile?.name});
 const rates=showFPS&&engine instanceof PlayEngine&&engine.rates;
 $('#ps2Rates').textContent=rates?`内核 ${rates.core} 帧/秒 · 画面 ${rates.visible} FPS`:'';
 if(rates&&typeof rates.worker==='boolean'){
  const platform=rates.groups===undefined?'':engine.previousIOS?'iOS 旧版 · ':
   rates.groups<0?'iOS 兼容执行 · ':'iOS · ';
  $('#ps2Rates').textContent+=`\n${platform}${rates.worker?'独立渲染':'兼容渲染'} · 图形等待 ${rates.wait}% · 每帧 ${rates.draws} 次绘制`;
  if(rates.workMs!==undefined){
   $('#ps2Rates').textContent+=`\n内核耗时 ${rates.workMs.toFixed(1)} ms/帧 · 超时帧 ${rates.overBudget}%`;
   if(rates.groupCoverage!==undefined)$('#ps2Rates').textContent+=`\nEE 合并 ${rates.groupCoverage}%`;
   if(rates.idleFold!==undefined)$('#ps2Rates').textContent+=` · 空转合并 ${rates.idleFold}%`;
  }
 }
 $('#gameStatus').textContent=engine.faulted?'游戏已停止，请返回游戏库重新打开':backgroundSaveWarning;
 syncRenderScale();
 $('#pauseExport').hidden=!canRecoverSave;
 if(!$('#gameDialog').open)$('#gameDialog').showModal();
 refreshActions();
}
function closePause(){if($('#gameDialog').open)$('#gameDialog').close();}
$('#resumeGame').onclick=()=>{
 if(busy||!engine.loaded)return;
 backgroundPaused=false;
 closePause();
 if(isPortrait())queueRotation({kind:'return-game'});
 else resumeGame();
};
$('#gameDialog').addEventListener('cancel',e=>{e.preventDefault();if(!busy)$('#resumeGame').click();});
$('#pauseControls').onclick=()=>{
 if(!busy&&selectedGame?.id===gameId)return requestEditor(selectedGame,'game');
};
$('#saveSnapshot').onclick=()=>runBusy(async()=>{
 if(!engine.loaded)return;
 if(SYSTEMS[systemOf(selectedGame)].canSnapshot===false)return;
 if(engine!==ndsEngine&&!engine.started)throw Error('请先继续游戏，再保存快照');
 await persistCurrent({captureState:true});
 backgroundSaveWarning='';
 toast('快照已保存');
});
async function returnToLibrary(){
 return runBusy(async()=>{
  release();
  engine.pause();
  if(!await flushLayout())throw Error('请先保存布局');
  await persistCurrent({captureState:true});
  await engine.saveWrites;
  if(engine!==ndsEngine){
   engine.stop();
   gameId=gameFile=null;
   engine=ndsEngine;
   engine.setMuted(muted);
  }
  await refreshLibrary();
  closePause();
  showView('library');
 });
}
$('#pauseLibrary').onclick=returnToLibrary;
$('#pauseExport').onclick=()=>runBusy(async()=>{
 const bytes=await engine.readSave();
 if(!bytes.length)throw Error('尚无游戏内存档');
 downloadBytes(bytes,saveFilename(gameId,gameFile?.name));
 toast('已导出存档');
});

function queueRotation(action){
 pendingRotation=action;
 if(!$('#rotateDialog').open)$('#rotateDialog').showModal();
}
function clearRotation(){
 const action=pendingRotation;
 pendingRotation=null;
 if($('#rotateDialog').open)$('#rotateDialog').close();
 return action;
}
function cancelRotation(){
 const action=clearRotation();
 if(!action)return;
 if(action.kind==='play')clearPrepared();
 if(action.kind==='return-game'||action.kind==='return-editor'&&editorReturn==='game'){
  void returnToLibrary().then(()=>{
   if(view==='game')openPause();
   else if(view==='editor'&&isPortrait())queueRotation(action);
  });
 }else if(action.kind==='return-editor'){
  void finishEditor({resume:false});
 }
}
$('#cancelRotate').onclick=cancelRotation;
$('#rotateDialog').addEventListener('cancel',e=>{e.preventDefault();cancelRotation();});
function handleOrientation(){
 if(isPortrait()){
  if(view==='game'&&engine.running){
   release();
   engine.pause();
   queueRotation({kind:'return-game'});
  }else if(view==='editor'&&!pendingRotation){
   release();
   queueRotation({kind:'return-editor'});
  }
  return;
 }
 if(!orientationSettled||!pendingRotation||busy||document.hidden)return;
 const action=clearRotation();
 if(action.kind==='play')void beginPlay(action.game,action.restart);
 else if(action.kind==='editor')void beginEditor(action.game,action.origin);
 else if(action.kind==='return-game'){
  if(backgroundPaused)openPause();
  else resumeGame();
 }
}
portraitQuery?.addEventListener?.('change',()=>{
 orientationSettled=false;
 if(isPortrait())handleOrientation();
 viewport.anchor();
});

const launchKey='arcade:launch:'+new URL('.',import.meta.url).pathname;
const threadError='此浏览器未启用多线程所需的共享内存，请用支持跨源隔离的浏览器打开';
const threadSupport=()=>globalThis.crossOriginIsolated&&typeof SharedArrayBuffer==='function';
let unavailableThreads=false;
async function prepareThreads(game,restart){
 if(unavailableThreads||!navigator.serviceWorker)throw Error(threadError);
 $('#loadingTitle').textContent='正在准备 '+SYSTEMS[systemOf(game)].name;
 $('#coreStatus').textContent='首次启用多线程，需要重新载入页面';
 $('#loadingDialog').showModal();
 const ctl=new AbortController();
 preparingThreads=ctl;
 try{
  await activeWorker(await registration(),ctl.signal);
  if(!await flushLayout())throw Error('布局尚未保存');
  await persistCurrent();
  ctl.signal.throwIfAborted();
  try{sessionStorage.setItem(launchKey,JSON.stringify({time:Date.now(),id:game.id,restart}));}
  catch{throw Error('请手动刷新页面以启用多线程');}
  location.reload();
 }finally{
  preparingThreads=null;
  if($('#loadingDialog').open)$('#loadingDialog').close();
 }
}
function requestPlay(game,restart=false){
 if(busy||!game?.hasROM)return;
 if(systemOf(game)==='switch'&&!switchOK){toast(switchError);return;}
 if(SYSTEMS[systemOf(game)].threaded&&!threadSupport())return runBusy(()=>prepareThreads(game,restart));
 backgroundPaused=false;
 backgroundSaveWarning='';
 prepareEngine(game,restart);
 if(isPortrait()){queueRotation({kind:'play',game,restart});return;}
 return beginPlay(game,restart);
}
async function beginPlay(game,restart){
 return runBusy(async()=>{
  await libraryReady;
  if(isPortrait()){queueRotation({kind:'play',game,restart});return;}
  if(!await flushLayout())throw Error('请先保存布局');
  const [profile,metadata]=await Promise.all([getGameLayout(game.id),getGame(game.id)]);
  if(gameId!==game.id||!engine.loaded||restart){
   const file=await getGameFile(game.id);
   if(!file)throw Error('找不到游戏文件，请重新导入');
   release();
   engine.pause();
   await persistCurrent();
   const [save,snapshot]=await Promise.all([getGameSave(game.id),restart?undefined:getGameSnapshot(game.id)]);
   if(isPortrait()){queueRotation({kind:'play',game,restart});return;}
   engine.stop();
   await engine.saveWrites;
   engine=preparedEngine||ndsEngine;
   preparedEngine=null;
   engine.setMuted(muted);
   gameId=game.id;
   gameFile=file;
   const context={system:systemOf(game),saveId:gameId,gameName:game.name,renderScale:metadata?.renderScale};
   if(context.system==='ps2')context.ps2Mode=metadata?.ps2Mode;
   if(context.system!=='nds'){
    $('#loadingTitle').textContent='正在启动 '+SYSTEMS[context.system].name;
    $('#coreStatus').textContent='';
    $('#loadingDialog').showModal();
   }
   try{await engine.load(file,save,context,snapshot);}
   catch(error){
    if(error.code!=='SNAPSHOT_INVALID')throw error;
    await engine.load(file,save,context);
    toast(save?.length?'快照无法读取，已载入游戏内存档':'快照无法读取，已从游戏开头载入');
   }
   finally{if($('#loadingDialog').open)$('#loadingDialog').close();}
  }
  useLayout(profile||await getDefaultLayout(systemOf(game))||defaultLayout,game.id);
  selectedGame=metadata||game;
  closePause();
  showView('game');
  viewport.anchor();
  if(document.hidden||backgroundPaused){
   if(!document.hidden)openPause();
  }else if(isPortrait())queueRotation({kind:'return-game'});
  else resumeGame();
  try{await markPlayed(game.id);}catch{toast('最近游玩记录未能保存');}
 }).finally(()=>{if(pendingRotation?.kind!=='play')clearPrepared();});
}
$('#playGame').onclick=()=>requestPlay(selectedGame);
$('#recentROM').onclick=()=>requestPlay(topGame);
$('#launchSave').onclick=()=>requestPlay(selectedGame,true);

function requestEditor(game,origin){
 if(busy)return;
 if(isPortrait()){queueRotation({kind:'editor',game,origin});return;}
 return beginEditor(game,origin);
}
async function beginEditor(game,origin){
 await runBusy(async()=>{
  await libraryReady;
  if(isPortrait()){queueRotation({kind:'editor',game,origin});return;}
  if(!await flushLayout())throw Error('请先保存布局');
  const system=game?systemOf(game):$('#layoutSystem').value||'nds';
  editingTemplate=system==='nds'?defaultLayout:await getDefaultLayout(system);
  const profile=game?await getGameLayout(game.id)||editingTemplate:editingTemplate;
  if(engine.running)engine.pause();
  release();
  useLayout(profile,game?.id||null);
  editorReturn=origin;
  closePause();
  $('#editorTitle').textContent=game?gameName(game)+' · 按键设置':SYSTEMS[system].name+' · 默认布局';
  showView('editor');
  if(isPortrait())handleOrientation();
 });
 if(view==='editor'&&!pendingRotation)$('#close').focus?.({preventScroll:true});
}
async function finishEditor({resume=true}={}){
 return runBusy(async()=>{
  if(!await flushLayout())return;
  multiMode=false;
  release();
  if(editorReturn==='game'&&engine.loaded&&resume){
   showView('game');
   viewport.anchor();
   if(isPortrait())queueRotation({kind:'return-game'});
   else if(backgroundPaused)openPause();
   else resumeGame();
  }else if(editorReturn==='settings')showView('settings');
  else if(selectedGame)openDetail(selectedGame);
  else showView('library');
 });
}

$('#homeBack').onclick=()=>{
 if(busy)return;
 if(view==='saves'&&selectedGame)openDetail(selectedGame);
 else void runBusy(async()=>{await refreshLibrary();showView('library');});
};
$('#openSettings').onclick=()=>{
 if(busy)return;
 showView('settings');
 refreshOriginalLayoutAction();
 void dataManager.refresh();
};
function originalLayout(){
 const originalKey=STORAGE.replace(/^beta-/,'');
 if(originalKey===STORAGE)return null;
 try{
  const layout=readLegacyLayout(JSON.parse(localStorage.getItem(originalKey)));
  return JSON.stringify(layout)===JSON.stringify(defaultLayout)?null:layout;
 }catch{return null;}
}
function refreshOriginalLayoutAction(){
 const system=$('#layoutSystem').value||'nds';
 $('#platformPhoto').src='consoles/'+system+'.webp';
 $('#defaultLayoutLabel').textContent=SYSTEMS[system].name+' 默认按键布局';
 $('#restoreOriginalLayout').hidden=system!=='nds'||!originalLayout();
}
$('#layoutSystem').onchange=refreshOriginalLayoutAction;
$('#restoreOriginalLayout').onclick=()=>runBusy(async()=>{
 if(($('#layoutSystem').value||'nds')!=='nds')return;
 await libraryReady;
 const layout=originalLayout();
 if(!layout||!confirm('用正式版 NDS 布局替换测试版的 NDS 默认布局？'))return;
 if(!await flushLayout())throw Error('请先保存当前布局');
 await putDefaultLayout(layout);
 defaultLayout=layout;
 useLayout(layout,null);
 refreshOriginalLayoutAction();
 toast('已导入正式版布局');
});
$('#chooseROM').onclick=()=>{if(!busy)$('#romFile').click();};
$('#importEmpty').onclick=$('#chooseROM').onclick;
$('#romFile').onchange=e=>{
 const file=e.target.files[0];
 e.target.value='';
 if(!file)return;
 return runBusy(async()=>{
  await libraryReady;
  if(!switchOK&&/\.nro$/i.test(file.name))throw Error(switchError);
  $('#libraryStatus').textContent='正在导入…';
  try{
   const game=await importGame(file,defaultLayout,percent=>{$('#libraryStatus').textContent='正在导入 · '+percent+'%';});
   if(systemFilter!=='all')systemFilter=systemOf(game);
   await refreshLibrary();
   openDetail(game);
   navigator.storage?.persist?.().catch(()=>{});
  }finally{$('#libraryStatus').textContent='';}
 });
};
$('#forgetROM').onclick=()=>{
 const game=selectedGame;
 if(busy||!game?.hasROM||!confirm('移除「'+gameName(game)+'」的游戏文件？存档和按键设置会保留。'))return;
 return runBusy(async()=>{
  if(gameId===game.id){
   engine.pause();
   await persistCurrent();
   engine.stop();
   await engine.saveWrites;
   gameId=null;
   gameFile=null;
  }
  await removeGameROM(game.id);
  await refreshLibrary();
  showView('library');
  toast('已移除游戏');
 });
};

function downloadBytes(bytes,name,type='application/octet-stream'){
 const url=URL.createObjectURL(new Blob([bytes],{type})),a=document.createElement('a');
 a.href=url;
 a.download=name;
 document.body.append(a);
 a.click();
 a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),15000);
}
async function refreshSaves(game,mode){
 const {saveExt}=SYSTEMS[systemOf(game)];
 $('#saveFile').accept=iosFiles?'':saveExt;
 $('#restoreSave').textContent='导入 '+saveExt+' 存档';
 $('#backupSave').textContent='导出 '+saveExt+' 存档';
 currentSave=await getGameSave(game.id);
 const metadata=currentSave?.length?await dbGet('save-meta:'+game.id):null;
 const lines=[];
 if(currentSave?.length){
  if(metadata?.updatedAt){
   const updated=new Date(metadata.updatedAt);
   if(Number.isFinite(updated.getTime()))lines.push(updated.toLocaleString('zh-CN',{hour12:false}));
  }
  lines.push((currentSave.length/1024).toFixed(1)+' KB');
 }else lines.push('尚无游戏内存档');
 $('#saveStatus').textContent=lines.join(' · ');
 $('#saveGameTitle').textContent=gameName(game);
 $('#backupSave').hidden=mode==='read';
 $('#launchSave').hidden=!currentSave?.length||!game.hasROM;
 $('#pageTitle').textContent=mode==='read'?'读取存档':'查看存档';
 refreshActions();
}
let savesMode='view',restoreTarget=null;
function openSaves(mode){
 if(busy||!selectedGame)return;
 savesMode=mode;
 const game=selectedGame;
 showView('saves');
 $('#saveStatus').textContent='正在读取…';
 return runBusy(()=>refreshSaves(game,mode));
}
$('#readSave').onclick=()=>openSaves('read');
$('#viewSaves').onclick=()=>openSaves('view');
$('#backupSave').onclick=()=>{
 if(currentSave&&selectedGame)downloadBytes(currentSave,saveFilename(selectedGame.id,selectedGame.name));
};
$('#restoreSave').onclick=()=>{
 if(busy||!selectedGame)return;
 restoreTarget=selectedGame;
 $('#saveFile').click();
};
$('#saveFile').onchange=e=>{
 const file=e.target.files[0],game=restoreTarget;
 e.target.value='';
 restoreTarget=null;
 if(!file||!game)return;
 return runBusy(async()=>{
  if(!file.size||file.size>(SYSTEMS[systemOf(game)].maxSave||16777216))throw Error('存档尺寸不正确');
  if(!file.name.toLowerCase().endsWith(SYSTEMS[systemOf(game)].saveExt))throw Error('请选择 '+SYSTEMS[systemOf(game)].saveExt+' 存档');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(!validateSave(game.id,bytes))throw Error('请选择有效的 '+SYSTEMS[systemOf(game)].saveExt+' 存档');
  if(!confirm('将存档导入「'+gameName(game)+'」，替换当前游戏内存档。继续吗？'))return;
  if(gameId===game.id){
   release();
   engine.pause();
   await persistCurrent();
   engine.stop();
   await engine.saveWrites;
   gameId=null;
   gameFile=null;
  }
  await writeGameSave(game.id,game.name,bytes,true);
  if(view==='saves'&&selectedGame?.id===game.id)await refreshSaves(game,savesMode);
  toast('存档已导入');
 });
};
function pauseInBackground(){
 const shouldSave=!backgroundPaused&&engine.loaded&&(view==='game'||view==='editor'&&editorReturn==='game');
 backgroundPaused=true;
 clearTouchPress();
 release();
 if(shouldSave){
  backgroundSaveWarning='';
  void persistCurrent({pause:true,captureState:true}).catch(()=>{
   backgroundSaveWarning=SYSTEMS[systemOf(selectedGame)].canSnapshot===false?'游戏内存档未能写入':'最新快照未能保存';
   if(!engine.faulted)$('#gameStatus').textContent=backgroundSaveWarning;
  });
 }else if(engine.running)engine.pause();
 void flushLayout();
}
window.addEventListener('pagehide',pauseInBackground);
function returnFromBackground(){
 if(document.hidden)return;
 if(view==='game'&&engine.loaded&&backgroundPaused){
  if(!isPortrait()){
   clearRotation();
   openPause();
  }else{
   queueRotation({kind:'return-game'});
  }
 }else handleOrientation();
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden)pauseInBackground();
 else returnFromBackground();
});
window.addEventListener('pageshow',e=>{if(e.persisted)returnFromBackground();});
const BUILD='0.0.1-pwa31';
let swRegistration,allowUpdateReload=false;
function askWorker(worker,message){return new Promise((resolve,reject)=>{if(!worker){reject(Error('离线服务尚未准备好'));return;}const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();reject(Error('离线服务响应超时'));},30000);channel.port1.onmessage=({data})=>{clearTimeout(timer);channel.port1.close();resolve(data);};worker.postMessage(message,[channel.port2]);});}
async function registration(){if(!('serviceWorker' in navigator))throw Error('此浏览器不支持离线缓存');return swRegistration||=await navigator.serviceWorker.register('sw.js',{updateViaCache:'none'});}
async function activeWorker(reg,signal){
 if(!reg)throw Error('浏览器未启用应用缓存');
 // A parent service worker can already be ready while this app is installing.
 const deadline=Date.now()+60000;
 while(reg.active?.state!=='activated'){
  signal?.throwIfAborted();
  if(Date.now()>=deadline)throw Error('应用文件准备超时，请检查网络并重试');
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 return reg.active;
}
async function checkAppFiles(report=false){
 const status=$('#offlineStatus');
 if(report)status.textContent='正在检查应用文件…';
 let message='';
 try{
  const worker=await activeWorker(await registration());
  const result=await askWorker(worker,{type:'status',repair:navigator.onLine===true});
  if(!result.ready)message='缓存不完整或损坏，请联网后重新检查';
  else if(report)message='应用文件校验通过';
 }catch(error){message=error.message;}
 if(report)status.textContent=message;
}
async function waitForUpdate(reg){if(reg.waiting)return reg.waiting;await reg.update();if(reg.waiting)return reg.waiting;if(!reg.installing)return null;const installing=reg.installing;return await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('新版下载超时，请保持联网后重试')),60000);const done=()=>{if(installing.state==='installed'){clearTimeout(timer);resolve(reg.waiting);}else if(installing.state==='redundant'){clearTimeout(timer);reject(Error('新版校验失败，请稍后重试'));}};installing.addEventListener('statechange',done);done();});}
navigator.serviceWorker?.addEventListener?.('controllerchange',()=>{if(allowUpdateReload){allowUpdateReload=false;location.reload();}});
$('#checkOffline').onclick=()=>checkAppFiles(true);
$('#updateApp').onclick=()=>runBusy(async()=>{
 if(!await flushLayout())throw Error('布局尚未保存，请先导出布局');
 engine.pause();
 await persistCurrent();
 const reg=await registration(),waiting=await waitForUpdate(reg);
 if(!waiting){
  const current=await askWorker(await activeWorker(reg),{type:'status',repair:navigator.onLine===true});
  if(current.ready&&current.version!==BUILD){location.reload();return;}
  toast('已是最新版本 · '+BUILD);
  return;
 }
 const check=await askWorker(waiting,{type:'status',repair:true});
 if(!check.ready)throw Error('新版离线文件未通过校验，请重试');
 await persistCurrent();
 allowUpdateReload=true;
 try{
  const result=await askWorker(waiting,{type:'ACTIVATE'});
  if(!result.ready)throw Error('更新校验失败，已保留当前版本');
 }catch(error){allowUpdateReload=false;throw error;}
});
const dataManager=installDataManager({
 $,getLayout:()=>defaultLayout,validateLayout:validState,getRecovery:()=>layoutRecovery,
 canImport:()=>!busy,
 readCurrent:async()=>{
  if(!await flushLayout())throw Error('布局未保存，请重试');
  if(!gameId)return null;
  engine.pause();
  return {id:gameId,name:gameFile?.name,bytes:await engine.readSave()};
 },
 download:downloadBytes,notify:toast,
 applyLayout:async(layout,entries)=>{
  if(busy)throw Error('请等待当前操作完成');
  await runBusy(async()=>{
   if(!await flushLayout())throw Error('布局未保存，请重试');
   engine.pause();
   await persistCurrent();
   engine.stop();
   await engine.saveWrites;
   gameId=null;
   gameFile=null;
   const replacedStates=entries.filter(([key])=>key.startsWith('save:')).map(([key])=>snapshotKey(key.slice(5)));
   await dbPutMany(entries,replacedStates);
   defaultLayout=validState(layout);
   useLayout(defaultLayout,null);
  },{propagate:true});
 }
});
refreshScreenButtons();

function drawCustomLabel(r,color='#102a35'){const cx=r.x+r.width/2,cy=r.y+r.height/2;if(r.customLabel){text(r.customLabel,cx,cy,Math.min(16,r.width/Math.max(3,r.customLabel.length*.65)),color,undefined,700);return;}const labels=r.inputs.map(k=>keyLabel(state,k));if(labels.length===3){text(labels.slice(0,2).join('+'),cx,cy-r.height*.15,r.width*.18,color,undefined,700);text(labels[2],cx,cy+r.height*.18,r.width*.28,color,undefined,700);}else if(labels.length<=2){text(labels.join('+')||'未设置',cx,cy,labels.length?Math.min(18,r.width/(labels.join('+').length*.65)):12,color,undefined,700);}else{text('组合',cx,cy-6,12,color,undefined,700);text(labels.length+' 键',cx,cy+10,11,color);}}
function syncSelection(){$('#selectionCount').textContent='已选 '+multi.size+' 个按键';$('#multiSelect').setAttribute('aria-pressed',multiMode);for(const el of document.querySelectorAll('[data-select-control]'))el.checked=multi.has(el.dataset.selectControl);}
function syncEditor(){
 $('#stickMode').value=state.stickMode;
 $('#directionOptions').hidden=!state.directionSource;
 $('#directionSource').value=state.directionSource||'digital';
 $('#gridEnabled').checked=state.editor.grid;$('#snapEnabled').checked=state.editor.snap;$('#gridStep').value=state.editor.gridSize;
 const editable=isCircle(selected);$('#customEditor').hidden=!editable;
 $('#holdToggle').checked=editable&&getObject().holdToggle===true;
 if(editable){const b=getObject();$('#controlColor').value=b.color||(isCustom(selected)?(selected==='comboA'?'lime':'blue'):'dark');$('#customName').value=b.customLabel||'';$('#combinationReadout').textContent=(b.inputs||[b.id]).length?'同时按住：'+(b.inputs||[b.id]).map(k=>keyLabel(state,k)).join(' + '):'尚未设置，游戏中不会触发输入';for(const box of document.querySelectorAll('[data-combo-input]'))box.checked=(b.inputs||[b.id]).includes(box.dataset.comboInput);}
 const top=state.buttons.find(b=>b.id===selected&&!isCustom(b.id));
 $('#deleteControl').disabled=!editable&&!top;
 const transfer=$('#moveToCircle');
 transfer.hidden=!top||!assignable(state).includes(selected);
 if(!transfer.hidden)transfer.textContent='将 '+top.label+' 移到下方圆键';
 if(!$('#topKeys').hidden)renderTopKeys();
 syncSelection();
}
for(const [id,key]of [['gridEnabled','grid'],['snapEnabled','snap']])$('#'+id).onchange=e=>{remember();state.editor[key]=e.target.checked;save();};
$('#gridStep').onchange=e=>{remember();state.editor.gridSize=Math.max(4,Math.min(32,Number(e.target.value)||8));save();};
$('#controlColor').onchange=e=>{if(!isCircle(selected)||!['dark','lime','blue'].includes(e.target.value))return;remember();getObject().color=e.target.value;updated();syncEditor();};
$('#holdToggle').onchange=e=>{
 if(!isCircle(selected))return;
 remember();
 const button=getObject();
 if(e.target.checked)button.holdToggle=true;
 else delete button.holdToggle;
 updated();
};
$('#customName').onchange=e=>{if(!isCircle(selected))return;remember();getObject().customLabel=e.target.value.trim().slice(0,8);updated();refreshControlList();$('#selected').value=selected;syncEditor();};
function buildCombinations(){
 const choices=$('#comboChoices');
 choices.replaceChildren();
 for(const key of assignable(state)){
  const label=document.createElement('label'),box=document.createElement('input');
  box.type='checkbox';
  box.dataset.comboInput=key;
  label.append(box,' '+keyLabel(state,key));
  choices.append(label);
 }
 for(const box of document.querySelectorAll('[data-combo-input]'))box.onchange=()=>{
  if(!isCircle(selected))return;
  remember();
  const b=getObject();
  b.inputs=assignable(state).filter(k=>document.querySelector('[data-combo-input="'+k+'"]').checked);
  b.label=b.inputs.map(k=>keyLabel(state,k)).join(' + ')||'未设置';
  updated();
  refreshControlList();
  $('#selected').value=selected;
  syncEditor();
 };
}
$('#multiSelect').onclick=()=>{multiMode=!multiMode;release();syncSelection();};
for(const box of document.querySelectorAll('[data-select-control]'))box.onchange=()=>{if(box.checked)multi.add(box.dataset.selectControl);else multi.delete(box.dataset.selectControl);syncSelection();};
$('#selectEight').onclick=()=>{multi=new Set(rects(state).filter(r=>isCircle(r.id)).map(r=>r.id));syncSelection();};
$('#clearSelection').onclick=()=>{multi.clear();syncSelection();};
for(const button of document.querySelectorAll('[data-align]'))button.onclick=()=>{try{const draft=clone(state);alignControls(draft,[...multi],button.dataset.align);remember();state=draft;updated();syncControls();}catch(e){toast(e.message);}};
$('#eightRows').onclick=()=>{try{const draft=clone(state);arrangeEight(draft);remember();state=draft;updated();syncControls();toast('圆键已排列，可撤销');}catch(e){toast(e.message);}};
function refreshControlList(){
 const list=$('#selected');list.replaceChildren();
 const title=r=>{
  const label=r.customLabel||r.label||names[r.id]||r.id;
  return r.kind==='button'?label+' · 长键':label;
 };
 for(const r of [...rects(state),...screens({...state,hideBottom:false})]){const o=document.createElement('option');o.value=r.id;o.textContent=title(r);list.append(o);}
 const group=$('#controlSelection');group.replaceChildren();multi=new Set([...multi].filter(id=>objectFor(state,id)));
 for(const r of rects(state)){const label=document.createElement('label'),box=document.createElement('input');box.type='checkbox';box.dataset.selectControl=r.id;box.checked=multi.has(r.id);box.onchange=()=>{if(box.checked)multi.add(r.id);else multi.delete(r.id);syncSelection();};label.append(box);const text=document.createElement('span');text.textContent=title(r);label.append(text);group.append(label);}
}
function showTopKeys(open){
 $('#topKeys').hidden=!open;
 $('#toggleTopKeys').setAttribute('aria-expanded',String(open));
 if(open)renderTopKeys();
}
function renderTopKeys(){
 const group=$('#topKeys');
 group.replaceChildren();
 for(const key of state.buttons.filter(b=>!isCustom(b.id))){
  const button=document.createElement('button');
  button.type='button';
  button.dataset.topKey=key.id;
  button.textContent=key.label;
  button.setAttribute('aria-label',key.label);
  button.setAttribute('aria-pressed',String(!key.hidden));
  button.onclick=()=>toggleTopKey(key.id);
  group.append(button);
 }
}
function editKeys(edit){
 // Commit a single undo step only after validation and placement have succeeded.
 const draft=clone(state);
 let next;
 try{next=edit(draft);}catch(error){toast(error.message);return;}
 remember();
 state=draft;
 selected=next;
 updated();
 syncControls();
}
function toggleTopKey(id){
 const adding=!objectFor(state,id);
 editKeys(draft=>{
  setTopKey(draft,id,adding);
  if(adding)return id;
  return selected===id?'dpad':selected;
 });
 if(!adding&&id==='menu')toast('游玩时点暂停图标打开菜单');
}
$('#toggleTopKeys').onclick=()=>showTopKeys($('#topKeys').hidden);
$('#addControl').onclick=()=>editKeys(draft=>addCircle(draft));
$('#moveToCircle').onclick=()=>editKeys(draft=>moveToCircle(draft,selected));
$('#deleteControl').onclick=()=>{
 if($('#deleteControl').disabled)return;
 if(!isCircle(selected)){toggleTopKey(selected);return;}
 editKeys(draft=>{
  draft.faces=draft.faces.filter(b=>b.id!==selected);
  draft.buttons=draft.buttons.filter(b=>b.id!==selected);
  controlLayers.delete(selected);
  return 'dpad';
 });
};

syncControls();
$('#undo').disabled=true;
showView('library');
appReady=true;
requestAnimationFrame(draw);
const libraryReady=initializeLibrary();
checkAppFiles();
