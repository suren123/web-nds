export const W=874,H=402;
export const FLOATING_STICK_ZONE={x:0,y:0,width:W/2,height:H};
export const DEFAULT={"version":4,"hideBottom":false,"swapped":false,"dpad":{"x":76.5,"y":206,"size":164,"padding":46,"opacity":35},"faces":[{"id":"x","x":681.5,"y":225.5,"size":63,"padding":4,"opacity":35},{"id":"y","x":581.5,"y":225.5,"size":63,"padding":4,"opacity":35},{"id":"a","x":681.5,"y":313.5,"size":63,"padding":4,"opacity":35},{"id":"b","x":581.5,"y":313.5,"size":63,"padding":4,"opacity":35}],"screens":{"main":{"x":219,"y":10,"width":500},"mini":{"x":40,"y":16,"width":160}},"buttons":[{"id":"l","label":"L","x":48,"y":3,"width":170,"height":44,"padding":0,"inputs":["l"],"opacity":35},{"id":"r","label":"R","x":672,"y":3,"width":170,"height":44,"padding":0,"inputs":["r"],"opacity":35},{"id":"comboA","label":"L + R + A","x":681.5,"y":63.5,"width":63,"height":63,"padding":5,"inputs":["l","r","a"],"opacity":35,"customLabel":""},{"id":"comboB","label":"L + R + B","x":681.5,"y":142.5,"width":63,"height":63,"padding":4,"inputs":["l","r","b"],"opacity":35,"customLabel":""},{"id":"menu","label":"MENU","x":240,"y":3,"width":88,"height":36,"padding":0,"inputs":["menu"],"opacity":35},{"id":"select","label":"SELECT","x":344,"y":3,"width":88,"height":36,"padding":0,"inputs":["select"],"opacity":35},{"id":"start","label":"START","x":456,"y":3,"width":88,"height":36,"padding":0,"inputs":["start"],"opacity":35},{"id":"swap","label":"SWAP","x":556.5,"y":3,"width":88,"height":36,"padding":0,"inputs":["reverseScreens"],"opacity":35},{"id":"custom3","label":"L + R","x":581.5,"y":63.5,"width":63,"height":63,"padding":4,"inputs":["l","r"],"opacity":35,"customLabel":""},{"id":"custom4","label":"L + R + X","x":581.5,"y":142.5,"width":63,"height":63,"padding":4,"inputs":["l","r","x"],"opacity":35,"customLabel":""}],"controlsOpacity":35,"circleSize":63,"menuSize":{"width":88,"height":36},"shoulderSize":{"width":170,"height":44},"editor":{"grid":true,"snap":true,"gridSize":8},"stickMode":"fixed"};
export const CUSTOM_IDS=['comboA','comboB','custom3','custom4'];
export const isCustom=id=>typeof id==='string'&&(CUSTOM_IDS.includes(id)||/^custom[0-9]+$/.test(id));
export const isCircle=id=>['a','b','c','x','y','z'].includes(id)||isCustom(id);
export const isShoulder=id=>['l','r','l2','r2','l3','r3'].includes(id);
export const MENU_IDS=['menu','select','start','swap'];
export const ASSIGNABLE=['l','r','a','b','x','y','start','select'];
export const clone=v=>JSON.parse(JSON.stringify(v));
// Old profiles have no system field. Keep their serialized NDS shape intact.
const twoKeys={rows:[['b','a']],shoulders:[],menu:['select','start']};
const fourKeys={...twoKeys,rows:[['y','x'],['b','a']],shoulders:['l','r']};
const sonyLabels={a:'○',b:'×',x:'△',y:'□'};
const playStation={...fourKeys,shoulders:['l','r','l2','r2'],labels:{...sonyLabels,l:'L1',r:'R1'}};
const profiles={
 gba:{...twoKeys,shoulders:['l','r'],ratio:160/240},
 gb:{...twoKeys,ratio:144/160},
 gbc:{...twoKeys,ratio:144/160},
 nes:twoKeys,
 snes:fourKeys,
 md:{rows:[['x','y','z'],['a','b','c']],shoulders:[],menu:['mode','start']},
 psx:playStation,
 switch:{...fourKeys,ratio:9/16,analog:true,shoulders:[...playStation.shoulders,'l3','r3'],labels:{l2:'ZL',r2:'ZR',start:'+',select:'−'}},
 psp:{...fourKeys,ratio:272/480,labels:sonyLabels,analog:true},
 ps2:{...playStation,shoulders:[...playStation.shoulders,'l3','r3'],analog:true},
 '3ds':{...fourKeys,shoulders:['l','r','l2','r2'],labels:{l2:'ZL',r2:'ZR'},analog:true}
};
function profile(system='nds'){
 if(system==='nds')return null;
 if(typeof system!=='string'||!Object.hasOwn(profiles,system))throw Error('不支持的布局平台');
 return profiles[system];
}
export function assignable(s){
 const p=profile(s.system);
 return p?[...p.shoulders,...p.rows.flat().sort(),...p.menu]:[...ASSIGNABLE];
}
export function keyLabel(s,id){return profile(s.system)?.labels?.[id]??id.toUpperCase();}
export const dualScreen=s=>!s.system||s.system==='3ds';
const touchScreen=(s,id)=>dualScreen(s)&&(id==='main')===s.swapped;
export function screenRatio(s,id='main'){
 if(s.system==='3ds')return touchScreen(s,id)?240/320:240/400;
 return profile(s.system)?.ratio??.75;
}
export function setBottomHidden(s,hidden){
 if(dualScreen(s))s.hideBottom=Boolean(hidden);
 return s;
}
export function swapScreens(s){
 if(!dualScreen(s))return s;
 s.hideBottom=false;
 s.swapped=!s.swapped;
 // The 3DS displays have different aspect ratios. Keep the center and height
 // of each slot stable, so swapping twice restores the original placement.
 if(s.system==='3ds'){
  for(const [id,r] of Object.entries(s.screens)){
   const width=Math.max(60,r.width*(touchScreen(s,id)?.8:1.25));
   r.x+=(r.width-width)/2;
   r.width=width;
  }
  normalizeGeometry(s);
 }
 return s;
}
export function defaultLayout(system='nds'){
 const p=profile(system),s=clone(DEFAULT);
 if(!p)return s;
 s.system=system;
 if(p.analog)s.directionSource='both';
 const ratio=screenRatio(s),width=Math.floor(H/ratio/8)*8;
 s.screens={main:{x:(W-width)/2,y:(H-width*ratio)/2,width}};
 // Keep the familiar thumb positions and fit the complete circular touch area.
 s.dpad.y=H-s.dpad.size-s.dpad.padding;
 if(system==='3ds'){
  s.screens={main:{x:212,y:6,width:650},mini:{x:38,y:55,width:160}};
  // Leave a real gap between the lower touch screen and the stick hit area.
  Object.assign(s.dpad,{x:80.5,y:216,size:156,padding:30});
 }
 s.faces=p.rows.flatMap((row,i)=>row.map((id,j)=>({
  id,x:681.5-(row.length-1-j)*(row.length===3?88:100),y:313.5-(p.rows.length-1-i)*88,
  size:s.circleSize,padding:4,opacity:s.controlsOpacity
 })));
 const button=(id,x,size)=>({id,label:keyLabel(s,id),x,y:3,...size,padding:0,inputs:[id],opacity:s.controlsOpacity});
 const row=['menu',...p.menu];
 if(dualScreen(s))row.push('swap');
 const rowStart=(W-s.menuSize.width-(row.length-1)*104)/2;
 s.buttons=row.map((id,i)=>button(id,rowStart+104*i,s.menuSize));
 if(dualScreen(s))s.buttons.find(b=>b.id==='swap').inputs=['reverseScreens'];
 if(p.shoulders.length===4)s.shoulderSize.width=dualScreen(s)?86:110;
 if(p.shoulders.length===6)s.shoulderSize.width=70;
 for(const id of p.shoulders){
  const order=id.endsWith('2')?0:id.endsWith('3')?2:p.shoulders.length>=4?1:0;
  const offset=48+order*(s.shoulderSize.width+8);
  s.buttons.push(button(id,id.startsWith('l')?offset:W-offset-s.shoulderSize.width,s.shoulderSize));
 }
 if(system==='gba'){
  for(const f of s.faces){
   const combo=clone(DEFAULT.buttons.find(b=>b.id==='combo'+f.id.toUpperCase()));
   s.buttons.push({...combo,x:f.x,y:f.y-88});
  }
 }
 return s;
}
export function rects(s){
 const d=s.dpad;
 const a=[{id:'dpad',kind:'dpad',x:d.x,y:d.y,width:d.size,height:d.size,padding:d.padding,opacity:d.opacity??100}];
 if(s.directionSource)a[0].directionSource=s.directionSource;
 for(const f of s.faces)a.push({...f,kind:'face',label:f.customLabel||(f.inputs?(f.inputs.map(k=>keyLabel(s,k)).join('+')||'未设置'):keyLabel(s,f.id)),inputs:f.inputs||[f.id],width:f.size,height:f.size});
 return a.concat(s.buttons.filter(b=>!b.hidden).map(b=>({...b,kind:isCustom(b.id)?'custom':'button'})));
}
export function screens(s){
 return Object.entries(s.screens).map(([id,r])=>({id,...r,height:r.width*screenRatio(s,id),touch:touchScreen(s,id)})).filter(r=>!s.hideBottom||!r.touch);
}

// Keep thumb positions and game pixels independent of the wide shoulder row.
// Work on derived rectangles only. Edits, exports and SWAP use the original profile.
function fitGroup(items,box){
 if(!items.length)return;
 const left=Math.min(...items.map(r=>r.x)),top=Math.min(...items.map(r=>r.y));
 const width=Math.max(...items.map(r=>r.x+r.width))-left;
 const height=Math.max(...items.map(r=>r.y+r.height))-top;
 const scale=Math.min(1,box.width/width,box.height/height);
 const x=Math.max(box.x,Math.min(left+width*(1-scale)/2,box.x+box.width-width*scale));
 const y=Math.max(box.y,Math.min(top+height*(1-scale)/2,box.y+box.height-height*scale));
 for(const r of items){
  r.x=x+(r.x-left)*scale;
  r.y=y+(r.y-top)*scale;
  r.width*=scale;
  r.height*=scale;
  if(r.padding)r.padding*=scale;
 }
}

function fitScreens(items,box){
 const main=items.find(r=>r.id==='main'),mini=items.find(r=>r.id==='mini');
 if(!main||!mini)return fitGroup(items,box);
 const left=mini.x+mini.width<=main.x;
 if(!left&&main.x+main.width>mini.x)return fitGroup(items,box);
 // For side-by-side displays spend the empty gap before moving the main view.
 // Reserve enough space for a usable touch screen on unusually narrow layouts.
 const gap=Math.min(6,box.width/8,left?main.x-mini.x-mini.width:mini.x-main.x-main.width);
 const reserved=Math.min(mini.width,box.width/8);
 fitGroup([main],{...box,width:box.width-reserved-gap,x:box.x+(left?reserved+gap:0)});
 const miniWidth=Math.min(mini.width,box.width-main.width-gap);
 if(left)main.x=Math.max(main.x,box.x+miniWidth+gap);
 else main.x=Math.min(main.x,box.x+box.width-miniWidth-gap-main.width);
 const x=left?box.x:main.x+main.width+gap;
 fitGroup([mini],{...box,x,width:(left?main.x-gap:box.x+box.width)-x});
}

export function playLayout(s,box){
 if(box.width<=0||box.height<=0||box.width>=W&&box.height>=H)return s;
 const displays=screens(s),originals=rects(s);
 fitScreens(displays,box);
 const fixed=r=>r.kind!=='dpad'||s.stickMode!=='floating';
 const controls=originals.map(r=>({...r}));
 const row=controls.filter(r=>r.kind==='button');
 const thumbs=controls.filter(r=>r.kind!=='button'&&fixed(r));
 fitGroup(row,box);
 fitGroup(thumbs,box);
 // Very dense custom layouts may not have room to move each group separately.
 const before=new Map(originals.map(r=>[r.id,expanded(r)]));
 if(row.some(a=>thumbs.some(b=>overlap(expanded(a),expanded(b))&&
   !overlap(before.get(a.id),before.get(b.id))))){
  controls.forEach((r,i)=>Object.assign(r,originals[i]));
  fitGroup(controls.filter(fixed),box);
 }
 const fitted=clone(s);
 for(const r of displays)Object.assign(fitted.screens[r.id],{x:r.x,y:r.y,width:r.width});
 const byId=new Map(controls.map(r=>[r.id,r]));
 for(const obj of [fitted.dpad,...fitted.faces,...fitted.buttons]){
  if(obj.hidden)continue;
  const {x,y,width,height,padding}=byId.get(obj.id??'dpad');
  Object.assign(obj,{x,y,padding},'size' in obj?{size:width}:{width,height});
 }
 return fitted;
}
export const expanded=r=>({x:r.x-r.padding,y:r.y-r.padding,width:r.width+2*r.padding,height:r.height+2*r.padding,shape:['dpad','face','custom'].includes(r.kind)?'circle':'rect'});
export const contains=(r,p)=>r.shape==='circle'?Math.hypot(p.x-r.x-r.width/2,p.y-r.y-r.height/2)<=r.width/2:p.x>=r.x&&p.y>=r.y&&p.x<r.x+r.width&&p.y<r.y+r.height;
export function overlap(a,b){if(a.shape==='circle'&&b.shape==='circle')return Math.hypot(a.x+a.width/2-b.x-b.width/2,a.y+a.height/2-b.y-b.height/2)<(a.width+b.width)/2;if(a.shape==='circle'||b.shape==='circle'){const c=a.shape==='circle'?a:b,r=c===a?b:a,cx=c.x+c.width/2,cy=c.y+c.height/2;return Math.hypot(cx-Math.max(r.x,Math.min(cx,r.x+r.width)),cy-Math.max(r.y,Math.min(cy,r.y+r.height)))<c.width/2;}return Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>0.01&&Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>0.01;}

export function conflicts(s){const a=rects(s).filter(r=>r.kind!=='dpad'||s.stickMode!=='floating').map(r=>({...expanded(r),id:r.id,isScreen:false})).concat(screens(s).map(r=>({...r,isScreen:true})));const out=[];
 for(let i=0;i<a.length;i++){const r=a[i];if(r.x<0||r.y<0||r.x+r.width>W||r.y+r.height>H)out.push([r.id,'边界']);for(let j=i+1;j<a.length;j++)if(r.isScreen===a[j].isScreen&&overlap(r,a[j]))out.push([r.id,a[j].id]);}return out;}
export function hit(s,p){
 if(p.ignored)return null;
 if(p.stylusId)return screens(s).find(r=>r.id===p.stylusId&&r.touch&&contains(r,p))||null;
 const controls=rects(s);
 if(p.stick){
  const r=controls[0];
  if(p.stickOrigin)return {...r,x:p.stickOrigin.x-r.width/2,y:p.stickOrigin.y-r.height/2};
  return contains(expanded(r),p)?r:null;
 }
 const found=controls.filter(r=>(r.kind!=='dpad'||p.stick!==false)&&contains(expanded(r),p));
 if(found.length>1)found.sort((a,b)=>Math.hypot(p.x-a.x-a.width/2,p.y-a.y-a.height/2)-Math.hypot(p.x-b.x-b.width/2,p.y-b.y-b.height/2));
 if(found.length)return found[0];
 const visible=screens(s);
 if(s.stickMode==='floating'){
  const stylus=visible.find(r=>r.touch&&contains(r,p));
  if(stylus)return stylus;
 }
 return visible.find(r=>contains(r,p))||null;
}
const DIRECTIONS=[['right'],['right','down'],['down'],['left','down'],['left'],['left','up'],['up'],['right','up']];
// Positive axes point right and down. Match the digital stick's radial dead
// zone and map the remaining thumb travel continuously to the unit circle.
export function stickAxes(r,p){
 if(r?.kind!=='dpad'||!r.directionSource||r.directionSource==='digital'||p.ignored||
    (!p.stickOrigin&&!contains(expanded(r),p)))return {x:0,y:0};
 const dx=p.x-r.x-r.width/2,dy=p.y-r.y-r.height/2;
 const length=Math.hypot(dx,dy),dead=r.width*.1;
 if(length<=dead)return {x:0,y:0};
 const gain=Math.min(1,(length-dead)/(r.width/2-dead))/length;
 return {x:dx*gain,y:dy*gain};
}
export function inputsAt(r,p){
 if(!r)return [];
 if(r.kind!=='dpad')return r.inputs||[];
 if(r.directionSource==='analog')return [];
 if(!p.stickOrigin&&!contains(expanded(r),p))return [];
 const dx=p.x-r.x-r.width/2,dy=p.y-r.y-r.height/2;
 if(Math.hypot(dx,dy)<r.width*.1)return [];
 const sector=(Math.round(Math.atan2(dy,dx)/(Math.PI/4))+8)%8;
 return DIRECTIONS[sector];
}
export function applyOpacity(s,value){s.controlsOpacity=value;s.dpad.opacity=value;for(const b of [...s.faces,...s.buttons])b.opacity=value;return s;}

export function held(s,pointers){const result=new Set();for(const p of pointers){const r=hit(s,p);for(const x of inputsAt(r,p))result.add(x);}return result;}
export function deltaMapping(s){if(s.system)return;s={...s,hideBottom:false};const items=rects(s).map(r=>({inputs:r.kind==='dpad'?{up:'up',down:'down',left:'left',right:'right'}:r.inputs,frame:{x:r.x,y:r.y,width:r.width,height:r.height},extendedEdges:{top:r.padding,bottom:r.padding,left:r.padding,right:r.padding}}));
 const scr=screens(s),touch=scr.find(r=>r.touch);items.push({inputs:{x:'touchScreenX',y:'touchScreenY'},frame:{x:touch.x,y:touch.y,width:touch.width,height:touch.height},extendedEdges:{top:0,bottom:0,left:0,right:0}});
 return {mappingSize:{width:W,height:H},items,screens:scr.map(r=>({inputFrame:{x:0,y:r.touch?192:0,width:256,height:192},outputFrame:{x:r.x,y:r.y,width:r.width,height:r.height}})),translucent:false};}
export function arrangeRows(s){
 if(!s.faces.length)return s;
 const cx=s.faces.reduce((n,f)=>n+f.x+f.size/2,0)/s.faces.length,cy=s.faces.reduce((n,f)=>n+f.y+f.size/2,0)/s.faces.length;
 const gap=Math.max(88,...s.faces.map(f=>f.size+2*f.padding+12));
 const rows=profile(s.system)?.rows??fourKeys.rows;
 rows.forEach((row,i)=>row.forEach((id,j)=>{
  const f=s.faces.find(f=>f.id===id);
  if(!f)return;
  f.x=cx+(j-(row.length-1)/2)*gap-f.size/2;
  f.y=cy+(i-(rows.length-1)/2)*gap-f.size/2;
 }));
 return s;
}
export function applySizes(s){
 for(const f of s.faces)f.size=s.circleSize;
 for(const b of s.buttons){if(isCustom(b.id))b.width=b.height=s.circleSize;else Object.assign(b,isShoulder(b.id)?s.shoulderSize:s.menuSize);}
 return s;
}
// Keep visible geometry inside the logical canvas. Touch padding may extend beyond
// it intentionally; moving a button back on screen must not shrink its hit area.
export function normalizeGeometry(s){
 const clamp=(o,width,height)=>{o.x=Math.max(0,Math.min(Math.max(0,W-width),o.x));o.y=Math.max(0,Math.min(Math.max(0,H-height),o.y));};
 clamp(s.dpad,s.dpad.size,s.dpad.size);
 for(const f of s.faces)clamp(f,f.size,f.size);
 for(const b of s.buttons)clamp(b,b.width,b.height);
 for(const [id,screen] of Object.entries(s.screens)){
  const ratio=screenRatio(s,id);
  if(s.system)screen.width=Math.min(screen.width,Math.floor(H/ratio));
  clamp(screen,screen.width,screen.width*ratio);
 }
 return s;
}
export function validState(input){
 const x=input?.layout||input;if(!x||![1,2,3,4].includes(x.version))throw Error('文件不是调校台导出的布局');
 const s=defaultLayout(x.system),keys=assignable(s);
 const num=(v,min,max)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('布局数值超出范围');return v;};
 if(s.system&&x.version!==4)throw Error('旧版布局仅支持 NDS');
 if(typeof x.swapped!=='boolean'||!dualScreen(s)&&(x.swapped||x.hideBottom||x.screens?.mini))throw Error('屏幕状态无效');
 s.swapped=x.swapped;
 s.hideBottom=x.hideBottom===true;
 for(const k of ['x','y','size','padding'])s.dpad[k]=num(x.dpad?.[k],k==='x'?-W:k==='y'?-H:k==='size'?48:0,k==='padding'?80:k==='size'?240:k==='x'?W:H);
 if(x.version===1){const f={};for(const k of ['cx','cy','size','spacing','padding'])f[k]=num(x.face?.[k],0,k==='padding'?40:k==='size'?100:k==='spacing'?130:k==='cx'?W:H);if(f.size<24||f.spacing<24)throw Error('圆键尺寸无效');s.faces=[['x',0,-1],['y',-1,0],['a',1,0],['b',0,1]].map(([id,dx,dy])=>({id,x:f.cx+dx*f.spacing-f.size/2,y:f.cy+dy*f.spacing-f.size/2,size:f.size,padding:f.padding,opacity:85}));}
 else{
  const faceIds=s.faces.map(f=>f.id);
  if(!Array.isArray(x.faces)||(x.version<4&&x.faces.length!==4)||x.faces.length>faceIds.length||x.faces.some(f=>!faceIds.includes(f.id))||new Set(x.faces.map(f=>f.id)).size!==x.faces.length)throw Error('圆键数据无效');
  s.faces=s.faces.filter(f=>x.faces.some(z=>z.id===f.id));
  for(const f of s.faces){
   const src=x.faces.find(z=>z.id===f.id);
   for(const k of ['x','y','size','padding'])f[k]=num(src[k],k==='x'?-W:k==='y'?-H:k==='size'?24:0,k==='x'?W:k==='y'?H:k==='size'?100:40);
  }
 }
 for(const id of Object.keys(s.screens))for(const k of ['x','y','width'])s.screens[id][k]=num(x.screens?.[id]?.[k],k==='x'?-W:k==='y'?-H:k==='width'?60:0,k==='y'?H:W);
 const fixed=s.buttons.filter(b=>!isCustom(b.id)).map(b=>b.id);
 const expected=x.version>=3?10:8;
 if(!Array.isArray(x.buttons)||(x.version<4&&x.buttons.length!==expected)||x.buttons.length>fixed.length+32||new Set(x.buttons.map(b=>b.id)).size!==x.buttons.length)throw Error('按键数据不完整');
 if(x.version===4){
  if(!fixed.every(id=>x.buttons.some(b=>b.id===id))||x.buttons.some(b=>!isCustom(b.id)&&!fixed.includes(b.id)))throw Error('按键标识无效');
  s.buttons=x.buttons.map(b=>clone(s.buttons.find(z=>z.id===b.id)||{id:b.id,label:'未设置',inputs:[],customLabel:''}));
 }
 for(const b of s.buttons){
  const src=x.buttons.find(z=>z.id===b.id);
  if(!src&&x.version<3&&['custom3','custom4'].includes(b.id))continue;
  if(!src)throw Error('按键数据不完整');
  // Keep the original key and its coordinates in v4 for restoration and for
  // older clients that require every system key to be present in the profile.
  if(x.version===4&&src.hidden!==undefined){
   if(typeof src.hidden!=='boolean'||isCustom(b.id))throw Error('顶部按键状态无效');
   if(src.hidden)b.hidden=true;
  }
  for(const k of ['x','y','width','height','padding'])b[k]=num(src[k],k==='x'?-W:k==='y'?-H:['width','height'].includes(k)?20:0,k==='padding'?40:k==='height'?160:k==='y'?H:W);
 }
 for(const b of [...s.faces,...s.buttons].filter(b=>isCircle(b.id))){
  const custom=isCustom(b.id);
  const src=(custom?x.buttons:x.faces)?.find(z=>z.id===b.id);
  if(!src)continue;
  if(custom||x.version===4&&src.inputs!==undefined){
   const inputs=src.inputs;
   if(!Array.isArray(inputs)||inputs.some(k=>!keys.includes(k))||new Set(inputs).size!==inputs.length)throw Error('自定义按键组合无效');
   b.inputs=[...inputs];
   b.label=inputs.map(k=>keyLabel(s,k)).join(' + ')||'未设置';
  }
  if(custom||x.version===4&&src.customLabel!==undefined){
   if(src.customLabel!==undefined&&(typeof src.customLabel!=='string'||src.customLabel.length>8))throw Error('自定义名称最多 8 个字符');
   b.customLabel=src.customLabel||'';
  }
  if(src.color!==undefined){if(!['dark','lime','blue'].includes(src.color))throw Error('圆键颜色无效');b.color=src.color;}
  if(src.holdToggle===true)b.holdToggle=true;
 }
 s.circleSize=num(x.version>=3?x.circleSize:s.faces.find(f=>f.id==='a').size,24,100);
 for(const [group,defaultValue]of [['menuSize',{width:88,height:36}],['shoulderSize',{width:170,height:44}]])for(const k of ['width','height'])s[group][k]=num(x.version>=3?x[group]?.[k]:defaultValue[k],20,k==='width'?240:100);
 if(x.version>=3){if(typeof x.editor?.grid!=='boolean'||typeof x.editor?.snap!=='boolean')throw Error('网格设置无效');s.editor={grid:x.editor.grid,snap:x.editor.snap,gridSize:num(x.editor.gridSize,4,32)};}
 if(x.stickMode!==undefined){
  if(!['fixed','floating'].includes(x.stickMode))throw Error('方向控制模式无效');
  s.stickMode=x.stickMode;
 }
 if(x.directionSource!==undefined){
  if(!s.directionSource||!['both','analog','digital'].includes(x.directionSource))throw Error('摇杆输出无效');
  s.directionSource=x.directionSource;
 }
 applySizes(s);normalizeGeometry(s);applyOpacity(s,num(x.controlsOpacity??x.faces?.find(f=>f.id==='a')?.opacity??85,0,100));
 return s;
}
