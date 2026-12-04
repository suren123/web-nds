import assert from 'node:assert/strict';
import {DEFAULT,clone,validState,applySizes,normalizeGeometry,rects,expanded,overlap,hit} from '../dist/layout.mjs';
import {findFreePosition,hitForEdit} from '../dist/editor.mjs';

// Resize around a control's center as the app does. A key at the canvas edge
// must stay reloadable; recovering old negative coordinates must keep all input
// assignments, names, colors and opacity instead of resetting the whole layout.
const edge=clone(DEFAULT),a=edge.faces.find(b=>b.id==='a');
a.x=0;a.y=0;a.inputs=['l','a'];a.customLabel='快攻';a.color='lime';
const delta=96-edge.circleSize;for(const f of edge.faces){f.x-=delta/2;f.y-=delta/2;}
edge.circleSize=96;applySizes(edge);
edge.dpad.x=-20;edge.dpad.y=-12;edge.buttons.find(b=>b.id==='comboA').x=-8;
const recovery=validState(clone(edge));
assert.equal(recovery.faces.find(b=>b.id==='a').x,0);
assert.equal(recovery.faces.find(b=>b.id==='a').y,0);
assert.deepEqual(recovery.faces.find(b=>b.id==='a').inputs,['l','a']);
assert.equal(recovery.faces.find(b=>b.id==='a').customLabel,'快攻');
assert.equal(recovery.faces.find(b=>b.id==='a').color,'lime');
assert.equal(recovery.controlsOpacity,edge.controlsOpacity);
assert.equal(recovery.dpad.x,0);assert.equal(recovery.dpad.y,0);
assert.equal(recovery.buttons.find(b=>b.id==='comboA').x,0);
assert.deepEqual(validState(clone(recovery)),recovery);
assert.ok(a.x<0,'validation does not overwrite the original backup');

const far=clone(DEFAULT);far.dpad.x=874;far.dpad.y=402;far.screens.main.x=874;far.screens.main.y=402;
normalizeGeometry(far);
assert.equal(far.dpad.x,874-far.dpad.size);assert.equal(far.dpad.y,402-far.dpad.size);
assert.equal(far.dpad.padding,DEFAULT.dpad.padding);
assert.equal(far.screens.main.x,874-far.screens.main.width);
assert.equal(far.screens.main.y,402-far.screens.main.width*.75);
const legacy=clone(DEFAULT);legacy.version=3;legacy.dpad.x=-10;
assert.equal(validState(legacy).dpad.x,0);
const oldProfile=clone(DEFAULT);delete oldProfile.stickMode;
assert.equal(validState(oldProfile).stickMode,'fixed');
assert.deepEqual(validState({...DEFAULT,stickMode:'floating'}),{...DEFAULT,stickMode:'floating'});
assert.throws(()=>validState({...DEFAULT,stickMode:'unknown'}));
const invalid=clone(DEFAULT);invalid.dpad.x=NaN;assert.throws(()=>validState(invalid));
invalid.dpad.x=-1e9;assert.throws(()=>validState(invalid));

// Repeated additions search for actual non-overlapping touch targets, while
// leaving all old controls untouched and allowing overlays on the game screens.
const additions=clone(DEFAULT),original=clone(additions);
for(let i=5;i<=7;i++){
 const button={id:'custom'+i,label:'A',customLabel:'',inputs:['a'],width:63,height:63,padding:4,opacity:35,kind:'custom'};
 Object.assign(button,findFreePosition(additions,button));
 assert.ok(rects(additions).every(r=>!overlap(expanded(button),expanded(r))));
 delete button.kind;additions.buttons.push(button);
}
assert.deepEqual(additions.buttons.slice(0,original.buttons.length),original.buttons);
assert.deepEqual(validState(additions),additions);
assert.throws(()=>findFreePosition(additions,{width:900,height:500,padding:4}));

// The selected overlapping key has edit priority only. Normal gameplay still
// uses its original nearest-target ordering and never gains hidden hit regions.
const stacked=clone(DEFAULT),combo=stacked.buttons.find(b=>b.id==='comboA');
stacked.buttons.push({...clone(combo),id:'custom5'});
const point={x:combo.x+combo.width/2,y:combo.y+combo.height/2};
assert.equal(hit(stacked,point).id,'comboA');
assert.equal(hitForEdit(stacked,point,'custom5').id,'custom5');
assert.equal(hitForEdit(stacked,point,'missing').id,'comboA');
console.log('PASS layout reliability: resize recovery, geometry clamping, legacy settings, free key placement and edit-only overlap selection');
