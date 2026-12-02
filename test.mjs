import assert from 'node:assert/strict';
import {DEFAULT,clone,rects,expanded,hit,inputsAt,held,validState,applySizes,applyOpacity,CUSTOM_IDS,MENU_IDS,conflicts,arrangeRows} from './dist/layout.mjs';
import {snapPosition,alignControls,arrangeEight,placeAddedControls,objectFor} from './dist/editor.mjs';
import {keyMask} from './dist/emulator.mjs';
const s=clone(DEFAULT);
assert.equal(s.version,4);assert.equal(rects(s).filter(r=>r.kind==='face'||r.kind==='custom').length,8);
assert.deepEqual(validState(s),s);
s.circleSize=76;s.menuSize={width:94,height:40};s.shoulderSize={width:180,height:50};applySizes(s);
assert.ok(rects(s).filter(r=>r.kind==='face'||r.kind==='custom').every(r=>r.width===76&&r.height===76));
assert.ok(s.buttons.filter(b=>MENU_IDS.includes(b.id)).every(b=>b.width===94&&b.height===40));
assert.ok(s.buttons.filter(b=>['l','r'].includes(b.id)).every(b=>b.width===180&&b.height===50));
applyOpacity(s,35);assert.ok(rects(s).every(r=>r.opacity===35));assert.deepEqual(validState(s),s);
const custom=s.buttons.find(b=>b.id==='custom3');custom.inputs=['x','y','l'];custom.label='X + Y + L';custom.customLabel='双打';assert.deepEqual(validState(s),s);
const invalid=clone(s);invalid.buttons.find(b=>b.id==='custom3').inputs=['menu'];assert.throws(()=>validState(invalid));invalid.buttons.find(b=>b.id==='custom3').inputs=['a','a'];assert.throws(()=>validState(invalid));
const p=id=>{const r=rects(s).find(r=>r.id===id);return{x:r.x+r.width/2,y:r.y+r.height/2};};
assert.deepEqual([...held(s,[p('custom3')])].sort(),['l','x','y']);assert.equal(keyMask(held(s,[p('custom3')])),(1<<8)|(1<<9)|(1<<10));
// Isolate shared-input release from layout overlap.
const one={kind:'custom',inputs:['l','r','a']},two={kind:'custom',inputs:['l','r','b']};assert.deepEqual(inputsAt(one,{}),['l','r','a']);assert.deepEqual(inputsAt(two,{}),['l','r','b']);
const stick=rects(s)[0],cx=stick.x+stick.width/2,cy=stick.y+stick.height/2,R=expanded(stick).width/2;
assert.notEqual(hit(s,{x:cx-R+1,y:cy-R+1})?.id,'dpad');assert.deepEqual(inputsAt(stick,{x:cx,y:cy}),[]);assert.deepEqual(inputsAt(stick,{x:cx+45,y:cy-45}),['right','up']);assert.equal(hit(s,{...p('custom3'),stick:true}),null);
const legacy=clone(DEFAULT);legacy.version=2;delete legacy.circleSize;delete legacy.menuSize;delete legacy.shoulderSize;delete legacy.editor;legacy.buttons=legacy.buttons.filter(b=>!['custom3','custom4'].includes(b.id));legacy.buttons.find(b=>b.id==='comboA').width=170;legacy.buttons.find(b=>b.id==='comboB').width=187;
const migrated=placeAddedControls(validState(legacy));assert.equal(migrated.buttons.length,10);assert.equal(migrated.buttons.find(b=>b.id==='comboA').x,legacy.buttons.find(b=>b.id==='comboA').x);assert.deepEqual(migrated.buttons.find(b=>b.id==='comboA').inputs,['l','r','a']);assert.ok(!conflicts(migrated).some(pair=>pair.includes('custom3')||pair.includes('custom4')),'new controls avoid existing hit targets');
const editing=clone(DEFAULT);editing.editor.snap=false;assert.deepEqual(snapPosition(editing,'a',301,123),{x:301,y:123,guides:[]});editing.editor.snap=true;const gridOnly=clone(editing);for(const r of rects(gridOnly))objectFor(gridOnly,r.id).x=0;const snapped=snapPosition(gridOnly,'a',400,123);assert.equal(snapped.x%8,0);
objectFor(editing,'a').x=300;objectFor(editing,'b').x=400;const guided=snapPosition(editing,'y',301,300);assert.equal(guided.x,300);assert.ok(guided.guides.some(g=>g.axis==='x'));
alignControls(editing,['a','b','x'],'horizontal');assert.equal(objectFor(editing,'a').y,objectFor(editing,'b').y);
objectFor(editing,'a').x=100;objectFor(editing,'b').x=250;objectFor(editing,'x').x=400;alignControls(editing,['a','b','x'],'space-x');assert.equal(objectFor(editing,'b').x,250);
assert.throws(()=>alignControls(editing,['a'],'horizontal'));assert.throws(()=>alignControls(editing,['a','b'],'space-x'));
arrangeEight(editing);const circles=rects(editing).filter(r=>r.kind==='face'||r.kind==='custom');assert.equal(new Set(circles.map(r=>r.y)).size,2);assert.ok(circles.every(r=>r.x>=0&&r.x+r.width<=874&&r.y+r.height<=402));assert.deepEqual(validState(editing),editing);
console.log('PASS layout v3: shared-size circles, editable combinations, shared opacity, legacy migration and placement, circular joystick, snapping/guides, alignment/spacing and round trips');

const v3=clone(DEFAULT);v3.version=3;assert.equal(validState(v3).version,4);
const removed=clone(DEFAULT);removed.faces=[];removed.buttons=removed.buttons.filter(b=>!CUSTOM_IDS.includes(b.id));assert.deepEqual(validState(removed),removed);arrangeRows(removed);arrangeEight(removed);

const colors=clone(DEFAULT);colors.faces[0].color='blue';colors.buttons.find(b=>b.id==='comboA').color='dark';assert.deepEqual(validState(colors),colors);colors.faces[0].color='red';assert.throws(()=>validState(colors));
