import assert from 'node:assert/strict';
import {
 DEFAULT, W, H, assignable, applySizes, arrangeRows, conflicts, defaultLayout,
 deltaMapping, held, hit, inputsAt, isCircle, isShoulder, keyLabel, normalizeGeometry,
 rects, screenRatio, screens, validState,
} from '../dist/layout.mjs';
import {geometry, hitForEdit, snapPosition} from '../dist/editor.mjs';
import {SYSTEMS,inputMap} from '../dist/systems.mjs';

const platforms={
 gba:[160/240,'l r a b select start'],
 gb:[144/160,'a b select start'],
 gbc:[144/160,'a b select start'],
 nes:[3/4,'a b select start'],
 snes:[3/4,'l r a b x y select start'],
 md:[3/4,'a b c x y z mode start'],
 psx:[3/4,'l r l2 r2 a b x y select start'],
};
const middle=r=>({x:r.x+r.width/2,y:r.y+r.height/2});
const control=(s,id)=>rects(s).find(r=>r.id===id);
const nds=defaultLayout('nds');
assert.deepEqual(new Set(Object.keys(SYSTEMS)),new Set(['nds',...Object.keys(platforms)]));
assert.deepEqual(nds,DEFAULT);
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
 assert.equal(screens(s).length,1);
 const [main]=screens(s);
 assert.equal(main.touch,false);
 assert.equal(main.height,main.width*ratio);
 assert.equal(geometry(s,'main').height,main.height);
 assert.equal(hitForEdit(s,middle(main),'main').id,'main');
 assert.equal(control(s,'swap'),undefined);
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
 assert.throws(()=>validState({...s,swapped:true}));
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
console.log('PASS platform layouts: controls, labels, combinations, single screens, aspect ratios, joystick and editing');
