import assert from 'node:assert/strict';
import {ThreeEngine,isThreeSave} from '../../dist/three-engine.mjs';
import {packThreeSave,unpackThreeSave} from '../../dist/three-assets.mjs';

const entries=new Map([
 ['sdmc/3ds/游戏/file.dat',Uint8Array.of(3,4)],
 ['nand/data/a/config',Uint8Array.of(5)],
 ['sdmc/extra',new Uint8Array()]
]);
const good=packThreeSave(entries);
assert(isThreeSave(good));
assert.deepEqual(unpackThreeSave(good),entries);
assert.equal(isThreeSave(good.slice(0,-1)),false);
assert.equal(isThreeSave(new Uint8Array([...good,0])),false);
assert.equal(isThreeSave(new Uint8Array(9)),false);
for(const path of ['sdmc/../game','/nand/path','sdmc//file','sdmc/\\file','sdmc/a\0b','nand/constructor','other/save']){
 assert.throws(()=>packThreeSave(new Map([[path,Uint8Array.of(1)]])));
}
const traversing=good.slice();
traversing.set(new TextEncoder().encode('sdmc/../'),14);
assert.equal(isThreeSave(traversing),false);
const nested=packThreeSave(new Map([['nand/a',Uint8Array.of(1)],['nand/a/file',Uint8Array.of(2)]]));
assert.equal(isThreeSave(nested),false);

// Browsers without shared memory can still load all platform modules and get
// an actionable startup error before any request for the 3DS core is made.
globalThis.document={createElement:()=>({getContext:()=>({})})};
const engine=new ThreeEngine({});
await assert.rejects(engine.load({},null,{}),/跨源隔离/);
assert.equal(engine.loaded,false);
assert.equal(engine.worker,null);
console.log('3DS save validation and isolation guard OK');
