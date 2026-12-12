import assert from 'node:assert/strict';
import {
 DEFAULT, W, H, assignable, applySizes, arrangeRows, conflicts, defaultLayout,
 deltaMapping, held, hit, inputsAt, isCircle, isShoulder, keyLabel, normalizeGeometry,
 rects, screenRatio, screens, playLayout, validState, stickAxes, dualScreen, swapScreens, setBottomHidden,
} from '../dist/layout.mjs';
import {geometry, hitForEdit, snapPosition, moveToCircle, setTopKey, pausePosition} from '../dist/editor.mjs';
import {SYSTEMS,inputMap} from '../dist/systems.mjs';

const platforms={
 gba:[160/240,'l r a b select start'],
 gb:[144/160,'a b select start'],
 gbc:[144/160,'a b select start'],
 nes:[3/4,'a b select start'],
 snes:[3/4,'l r a b x y select start'],
 md:[3/4,'a b c x y z mode start'],
 psx:[3/4,'l r l2 r2 a b x y select start'],
 switch:[9/16,'l r l2 r2 l3 r3 a b x y select start'],
 psp:[272/480,'l r a b x y select start'],
 ps2:[3/4,'l r l2 r2 l3 r3 a b x y select start'],
 '3ds':[240/400,'l r l2 r2 a b x y select start'],
};
const middle=r=>({x:r.x+r.width/2,y:r.y+r.height/2});
const control=(s,id)=>rects(s).find(r=>r.id===id);
const nds=defaultLayout('nds');
assert.deepEqual(new Set(Object.keys(SYSTEMS)),new Set(['nds',...Object.keys(platforms)]));
assert.deepEqual(nds,DEFAULT);
assert.equal(dualScreen(nds),true);
assert.deepEqual(swapScreens(swapScreens(nds)),DEFAULT);
assert.throws(()=>validState({...nds,directionSource:'analog'}));
assert.equal(screens(nds).filter(sc=>sc.touch).length,1);
assert.equal(deltaMapping(nds).screens.length,2);
assert.throws(()=>validState({...nds,system:'unknown'}));

for(const [system,[ratio,keys]] of Object.entries(platforms)){
 const s=defaultLayout(system);
 assert.equal(s.system,system);
 assert.deepEqual(validState({layout:s}),s);
 assert.deepEqual(new Set(assignable(s)),new Set(keys.split(' ')));
 assert.deepEqual(conflicts(s),[],system);
 assert.equal(screenRatio(s),ratio);
 assert.equal(dualScreen(s),system==='3ds');
 assert.equal(screens(s).length,dualScreen(s)?2:1);
 const [main]=screens(s);
 assert.equal(main.touch,false);
 assert.equal(main.height,main.width*ratio);
 assert.equal(geometry(s,'main').height,main.height);
 assert.equal(hitForEdit(s,middle(main),'main').id,'main');
 if(dualScreen(s))assert.deepEqual(control(s,'swap').inputs,['reverseScreens']);
 else assert.equal(control(s,'swap'),undefined);
 assert.equal(deltaMapping(s),undefined);
 for(const id of assignable(s)){
  const target=control(s,id);
  assert.ok(Number.isInteger(inputMap(system)[id]),system+' '+id);
  assert.deepEqual([...held(s,[middle(target)])],[id]);
  assert.equal(target.label,keyLabel(s,id));
 }
 // Face buttons are editable and removable even when a platform has six.
 s.faces[0].inputs=assignable(s).slice(0,2);
 Object.assign(s.faces[0],{color:'lime',customLabel:'组合',holdToggle:true});
 const edited=validState(s);
 assert.deepEqual(validState(edited),edited);
 const target=control(edited,s.faces[0].id);
 assert.equal(target.holdToggle,true);
 assert.equal(target.label,'组合');
 assert.deepEqual([...held(edited,[middle(target)])],s.faces[0].inputs);
 assert.deepEqual(validState({...s,faces:[]}).faces,[]);
 if(!dualScreen(s))assert.throws(()=>validState({...s,swapped:true}));
 assert.throws(()=>validState({...s,version:3}));
 assert.throws(()=>validState({...s,buttons:[...s.buttons,control(nds,'swap')]}));
 assert.throws(()=>validState({...s,faces:[{...s.faces[0],inputs:['menu']}]}));
 // Dragging a single screen uses its own ratio for both hit testing and clamping.
 s.editor.snap=false;
 s.screens.main.width=173;
 const position=snapPosition(s,'main',W,H);
 assert.ok(position.y+geometry(s,'main').height<=H);
 Object.assign(s.screens.main,{width:W,x:W,y:H});
 normalizeGeometry(s);
 const [clamped]=screens(s);
 assert.ok(clamped.x>=0&&clamped.y>=0&&clamped.x+clamped.width<=W&&clamped.y+clamped.height<=H);
}
const gba=defaultLayout('gba');
assert.deepEqual([...held(gba,[middle(control(gba,'comboA'))])],['l','r','a']);
assert.deepEqual([...held(gba,[middle(control(gba,'comboB'))])],['l','r','b']);
assert.throws(()=>validState({...gba,faces:[{...gba.faces[0],inputs:['x']}]}));
gba.stickMode='floating';
const finger={stick:true,stickOrigin:{x:210,y:150},x:600,y:150};
assert.deepEqual(inputsAt(hit(gba,finger),finger),['right']);
assert.deepEqual([...held(gba,[finger,middle(control(gba,'a'))])],['right','a']);
const psx=defaultLayout('psx');
assert.deepEqual(['a','b','x','y','l','r','l2','r2'].map(id=>keyLabel(psx,id)),['○','×','△','□','L1','R1','L2','R2']);
psx.shoulderSize={width:90,height:42};
applySizes(psx);
assert.equal(rects(psx).filter(r=>isShoulder(r.id)&&r.height===42&&r.width===90).length,4);
psx.faces[0].inputs=['r2','b'];
assert.equal(control(validState(psx),psx.faces[0].id).label,'R2+×');
const md=defaultLayout('md');
assert.equal(rects(md).filter(r=>isCircle(r.id)).length,6);
arrangeRows(md);
assert.deepEqual(conflicts(md),[]);
assert.deepEqual(validState(md),md);

for(const system of ['psp','ps2','3ds']){
 const layout=defaultLayout(system);
 assert.equal(layout.directionSource,'both');
 assert.throws(()=>validState({...layout,directionSource:'bad'}));
 const r=control(layout,'dpad'),center=middle(r);
 const right={x:center.x+r.width*.3,y:center.y};
 assert.deepEqual(stickAxes(r,center),{x:0,y:0});
 assert.deepEqual(stickAxes(r,{x:center.x+4,y:center.y-5}),{x:0,y:0});
 assert.ok(Math.abs(stickAxes(r,right).x-.5)<1e-10);
 assert.equal(stickAxes(r,right).y,0);
 assert.deepEqual(inputsAt(r,right),['right']);
 const analog=validState({...layout,directionSource:'analog',stickMode:'floating'});
 const pointer={stick:true,stickOrigin:center,x:center.x+500,y:center.y-500};
 assert.deepEqual(inputsAt(hit(analog,pointer),pointer),[]);
 const {x,y}=stickAxes(hit(analog,pointer),pointer);
 assert.ok(x>0&&y<0&&Math.abs(Math.hypot(x,y)-1)<1e-10);
 assert.deepEqual([...held(analog,[pointer,middle(control(layout,'a'))])],['a']);
 const digital=validState({...layout,directionSource:'digital'});
 assert.deepEqual(stickAxes(hit(digital,right),right),{x:0,y:0});
 assert.deepEqual(inputsAt(hit(digital,right),right),['right']);
 const fixed={...pointer,stickOrigin:undefined};
 assert.deepEqual(stickAxes(hit(layout,fixed),fixed),{x:0,y:0});
}
const psp=defaultLayout('psp'),ps2=defaultLayout('ps2');
assert.deepEqual(['a','b','x','y','l','r'].map(id=>keyLabel(psp,id)),['○','×','△','□','L','R']);
assert.deepEqual(['l','r','l2','r2','l3','r3'].map(id=>keyLabel(ps2,id)),['L1','R1','L2','R2','L3','R3']);
ps2.faces[0].inputs=['l3','r2'];
assert.equal(control(validState(ps2),ps2.faces[0].id).label,'L3+R2');
assert.throws(()=>validState({...psp,faces:ps2.faces}));

const ds3=defaultLayout('3ds');
assert.deepEqual(['l2','r2'].map(id=>keyLabel(ds3,id)),['ZL','ZR']);
const [top,lower]=screens(ds3);
assert.equal(lower.height/lower.width,240/320);
assert.equal(hit(ds3,middle(lower)).touch,true);
assert.equal(geometry(ds3,'mini').height,lower.height);
assert.equal(screens(setBottomHidden(ds3,true)).length,1);
swapScreens(ds3);
assert.deepEqual(validState(ds3),ds3);
assert.deepEqual(conflicts(ds3),[]);
const [large,small]=screens(ds3);
assert.deepEqual([middle(large),middle(small)],[middle(top),middle(lower)]);
assert.equal(large.height/large.width,240/320);
assert.equal(small.height/small.width,240/400);
assert.equal(hit(ds3,middle(large)).touch,true);
assert.equal(geometry(ds3,'mini').height,small.height);
assert.deepEqual(screens(setBottomHidden(ds3,true)),[small]);
assert.deepEqual(swapScreens(ds3),defaultLayout('3ds'));
console.log('PASS platform layouts: controls, combinations, one and two screens, aspect ratios, analog stick and editing');

// The shell can extend to the glass. Visible controls and screens cannot.
const island={x:62,y:0,width:750,height:381};
for(const id of Object.keys(SYSTEMS)){
 const source=defaultLayout(id);
 for(const box of [island,{x:0,y:2,width:812,height:379},{x:54,y:0,width:766,height:379}]){
  const fitted=playLayout(source,box);
  for(const r of [...screens(fitted),...rects(fitted)]){
   assert.ok(r.x>=box.x-1e-6&&r.x+r.width<=box.x+box.width+1e-6,id+' '+r.id+' horizontal');
   assert.ok(r.y>=box.y-1e-6&&r.y+r.height<=box.y+box.height+1e-6,id+' '+r.id+' vertical');
   if(r.kind)assert.equal(hit(fitted,middle(r)).id,r.id);
  }
  const [main,mini]=screens(fitted);
  assert.ok(main.height>=375,id+' should use the available height');
  if(mini){
   assert.ok(mini.x+mini.width<=main.x);
   assert.equal(hit(fitted,middle(mini)).touch,true);
   const swapped=playLayout(swapScreens(defaultLayout(id)),box);
   assert.equal(hit(swapped,middle(screens(swapped)[0])).touch,true);
  }
 }
 assert.deepEqual(source,defaultLayout(id));
}
const racing=defaultLayout();
racing.screens={main:{x:174,y:12,width:500},mini:{x:19,y:11,width:139}};
const fit=playLayout(racing,island);
assert.equal(screens(fit)[0].height,375);
for(const id of ['dpad','a','comboB'])assert.deepEqual(control(fit,id),control(racing,id));
assert.deepEqual(racing.screens.main,{x:174,y:12,width:500});
racing.screens.main={x:174,y:0,width:536};
assert.equal(screens(playLayout(racing,island))[0].height,381);
assert.equal(screens(playLayout(racing,{x:0,y:0,width:W,height:H}))[0].height,402);
console.log('PASS gameplay fit: screen height, safe controls, dual display touch, unchanged profiles');

// Removed stock keys retain their coordinates but contribute no hit target.
// Removing a shoulder must not disable combinations or the physical input.
for(const system of Object.keys(SYSTEMS)){
 const s=defaultLayout(system),top=rects(s).filter(r=>r.kind==='button');
 for(const b of top)setTopKey(s,b.id,false);
 const restored=validState(JSON.parse(JSON.stringify(s)));
 assert.equal(rects(restored).some(r=>r.kind==='button'),false);
 const playing=playLayout(restored,island);
 assert.equal(rects(playing).some(r=>r.kind==='button'),false);
 const pause=pausePosition(playing,island,44,true);
 assert.ok(pause.x>=island.x&&pause.x+pause.width<=island.x+island.width);
 assert.ok(!hit(playing,middle(pause))?.kind);
 for(const b of top)setTopKey(restored,b.id,true);
 assert.deepEqual(restored,defaultLayout(system));
}
const shoulders=defaultLayout();
const l=moveToCircle(shoulders,'l'),r=moveToCircle(shoulders,'r');
assert.equal(deltaMapping(shoulders).items.length,deltaMapping(DEFAULT).items.length);
const left=middle(control(shoulders,l)),right=middle(control(shoulders,r));
assert.ok(left.y>H/2&&right.y>H/2&&left.x<right.x);
assert.deepEqual([...held(shoulders,[left,right])],['l','r']);
assert.deepEqual([...held(shoulders,[middle(control(shoulders,'comboA'))])],['l','r','a']);
assert.deepEqual(validState(shoulders),shoulders);
setTopKey(shoulders,'l',true);
assert.equal(moveToCircle(shoulders,'l'),l,'reuse the existing single L without adding a duplicate');
const badHidden=defaultLayout();
badHidden.buttons.find(b=>b.id==='l').hidden='no';
assert.throws(()=>validState(badHidden));
assert.throws(()=>moveToCircle(shoulders,'swap'));
const crowded=defaultLayout();
for(let i=5;i<=32;i++)crowded.buttons.push({...control(crowded,'comboA'),id:'custom'+i});
assert.throws(()=>moveToCircle(crowded,'l'));
assert.ok(control(crowded,'l'));
console.log('PASS top keys: restore per platform, pause fallback, combinations, duplicate and capacity checks');
