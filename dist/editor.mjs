import {W,H,rects,expanded,overlap,contains,hit,screens,screenRatio,isCustom,isShoulder,assignable,keyLabel} from './layout.mjs?v=0.0.1-pwa29';
export const circleControls=s=>rects(s).filter(r=>r.kind==='face'||r.kind==='custom');
export const objectFor=(s,id)=>id==='dpad'?s.dpad:s.faces.find(r=>r.id===id)||s.buttons.find(r=>r.id===id&&!r.hidden)||s.screens[id];
export function geometry(s,id){return rects(s).find(r=>r.id===id)||{id,...s.screens[id],height:s.screens[id].width*screenRatio(s,id)};}
export function snapPosition(s,id,x,y){const r=geometry(s,id),step=s.editor.gridSize,guides=[];x=Math.max(0,Math.min(W-r.width,x));y=Math.max(0,Math.min(H-r.height,y));if(!s.editor.snap)return{x:Math.min(W-r.width,Math.round(x)),y:Math.min(H-r.height,Math.round(y)),guides};
 const candidates=rects(s).filter(v=>v.id!==id);
 function axis(value,size,key){let best=null;for(const other of candidates){const os=key==='x'?other.width:other.height;for(const a of [0,.5,1])for(const b of [0,.5,1]){const target=other[key]+os*b-size*a,delta=Math.abs(target-value);if(delta<=5&&(!best||delta<best.delta))best={target,delta,line:other[key]+os*b};}}if(best){guides.push({axis:key,value:best.line});return best.target;}return Math.round(value/step)*step;}
 return{x:Math.max(0,Math.min(W-r.width,axis(x,r.width,'x'))),y:Math.max(0,Math.min(H-r.height,axis(y,r.height,'y'))),guides};
}
export function alignControls(s,ids,mode){const rs=rects(s).filter(r=>ids.includes(r.id));if(rs.length<2)throw Error('请至少选择两个按键');const axis=mode==='horizontal'||mode==='space-x'?'x':'y';
 if(mode==='horizontal'||mode==='vertical'){const coordinate=axis==='x'?'y':'x',dim=axis==='x'?'height':'width',center=rs.reduce((n,r)=>n+r[coordinate]+r[dim]/2,0)/rs.length;for(const r of rs)objectFor(s,r.id)[coordinate]=center-r[dim]/2;}
 else{if(rs.length<3)throw Error('等间距排列需要至少三个按键');const dim=axis==='x'?'width':'height';rs.sort((a,b)=>a[axis]-b[axis]);const first=rs[0][axis],last=rs.at(-1)[axis]+rs.at(-1)[dim],total=rs.reduce((n,r)=>n+r[dim],0),gap=(last-first-total)/(rs.length-1);if(gap<0)throw Error('当前间距不足，请先拉开两端按键');let pos=first;for(const r of rs){objectFor(s,r.id)[axis]=pos;pos+=r[dim]+gap;}}
 return s;
}
export function arrangeEight(s){const controls=circleControls(s),size=s.circleSize,pad=Math.max(4,...controls.map(r=>r.padding)),gap=size+2*pad+8,cols=Math.min(4,Math.max(1,controls.length)),rows=Math.ceil(controls.length/cols),left=Math.max(0,W-cols*gap),top=Math.max(40,H-rows*gap);if(rows*gap>H-40)throw Error('圆键较多，请缩小直径或手动排列');controls.forEach((r,i)=>{const o=objectFor(s,r.id);o.x=left+(i%cols)*gap;o.y=top+Math.floor(i/cols)*gap;});return s;}
export function placeAddedControls(s){
 if(s.system)return s;
 // Existing controls retain their positions. Place only the two newly introduced controls.
 const pending=new Set(['custom3','custom4']);
 for(const id of pending){const o=objectFor(s,id),r=geometry(s,id),occupied=rects(s).filter(z=>z.id!==id&&(!pending.has(z.id)||z.id==='custom3'&&id==='custom4')).map(expanded);let chosen=null;
 for(let y=56;y<=H-r.height-r.padding;y+=8)for(let x=W-r.width-r.padding;x>=r.padding;x-=8){const test=expanded({...r,x,y});if(!occupied.some(z=>overlap(test,z))){const score=Math.hypot(x-o.x,y-o.y);if(!chosen||score<chosen.score)chosen={x,y,score};}}
 if(chosen){o.x=chosen.x;o.y=chosen.y;}
 }
 return s;
}

// Used only in layout editing: an explicitly selected overlapping control stays
// draggable without altering normal gameplay's nearest-target hit testing.
export function hitForEdit(s,p,selectedId){
 const floating=s.stickMode==='floating';
 const selected=rects(s).find(r=>r.id===selectedId&&(!floating||r.kind!=='dpad'))||screens({...s,hideBottom:false}).find(r=>r.id===selectedId);
 if(selected&&contains(selected.kind?expanded(selected):selected,p))return selected;
 return hit(s,floating?{...p,stick:false}:p);
}
// Controls may overlay the game picture. The fallback pause button also
// avoids the touch screen and FPS display when there is room.
export function findFreePosition(s,frame,{excludeId=frame.id,bounds={x:0,y:0,width:W,height:H},avoid=[]}={}){
 const padding=frame.padding||0,width=frame.width??frame.size,height=frame.height??frame.size;
 const kind=frame.kind||'custom',preferred={x:frame.x??W-width-16,y:frame.y??H-height-16};
 const occupied=rects(s).filter(r=>r.id!==excludeId).map(expanded).concat(avoid);
 const minX=bounds.x+padding,minY=bounds.y+padding,maxX=bounds.x+bounds.width-width-padding,maxY=bounds.y+bounds.height-height-padding;
 if(maxX<minX||maxY<minY)throw Error('画布空间不足，请缩小圆键或减少触控外扩');
 const xs=new Set([Math.max(minX,Math.min(maxX,preferred.x)),maxX]);
 const ys=new Set([Math.max(minY,Math.min(maxY,preferred.y)),maxY]);
 for(let x=minX;x<=maxX;x+=8)xs.add(x);
 for(let y=minY;y<=maxY;y+=8)ys.add(y);
 let result=null,best=Infinity;
 for(const y of ys)for(const x of xs){
  if(occupied.some(r=>overlap(expanded({x,y,width,height,padding,kind}),r)))continue;
  const distance=Math.hypot(x-preferred.x,y-preferred.y);
  if(distance<best){result={x,y};best=distance;}
 }
 if(!result)throw Error('没有不重叠的空位，请先移动、缩小或删除部分按键');
 return result;
}

export function addCircle(s,input){
 if(input!==undefined&&!assignable(s).includes(input))throw Error('这个按键不能改为圆键');
 if(s.buttons.filter(b=>isCustom(b.id)).length>=32)throw Error('最多 32 个自定义键');
 let n=5;
 while(s.buttons.some(b=>b.id==='custom'+n))n++;
 const size=s.circleSize,id='custom'+n;
 const frame={id,kind:'custom',width:size,height:size,padding:4};
 if(input){
  // Prefer a new pair next to the bottom action row, aligned with B and A.
  const bottom=s.faces.filter(f=>f.y>H/2).sort((a,b)=>b.y-a.y)[0];
  const x=bottom?Math.min(...s.faces.filter(f=>Math.abs(f.y-bottom.y)<size/2).map(f=>f.x)):W*.85-size;
  const gap=size+16;
  frame.x=x-gap*(isShoulder(input)&&input.startsWith('l')?2:1);
  frame.y=bottom?.y??H-size-24;
 }
 const position=findFreePosition(s,frame);
 s.buttons.push({id,label:input?keyLabel(s,input):'未设置',customLabel:'',inputs:input?[input]:[],
  ...position,width:size,height:size,padding:frame.padding,opacity:s.controlsOpacity});
 return id;
}

export function moveToCircle(s,id){
 const button=s.buttons.find(b=>b.id===id&&!b.hidden);
 if(!button||!assignable(s).includes(id))throw Error('这个按键不能改为圆键');
 const existing=circleControls(s).find(r=>r.inputs.length===1&&r.inputs[0]===id);
 // Find room before hiding the source, so a full layout is left untouched.
 const target=existing?.id??addCircle(s,id);
 button.hidden=true;
 return target;
}

export function setTopKey(s,id,visible){
 const button=s.buttons.find(b=>b.id===id&&!isCustom(id));
 if(!button)throw Error('当前平台不支持该按键');
 if(!visible){button.hidden=true;return;}
 if(!button.hidden)return;
 // The old place might have been taken while the key was removed.
 const position=findFreePosition(s,{...button,kind:'button'});
 Object.assign(button,position);
 delete button.hidden;
}

export function pausePosition(s,bounds,size,showFPS){
 const frame={kind:'button',width:size,height:size,
  x:bounds.x+bounds.width-size-6,y:bounds.y+size+12};
 const fps=showFPS?[{x:bounds.x+bounds.width-size*2,y:bounds.y,width:size*2,height:size}]:[];
 const touch=screens(s).filter(r=>r.touch);
 for(const avoid of [fps.concat(touch),fps]){
  try{return {...frame,...findFreePosition(s,frame,{bounds,avoid})};}
  catch{/* Try a less restrictive position on a crowded layout. */}
 }
 // Even a completely covered board must still have a reachable exit.
 return {...frame,x:bounds.x,y:bounds.y};
}
