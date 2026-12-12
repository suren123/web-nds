import assert from 'node:assert/strict';
import {EJSEngine} from '../dist/ejs-engine.mjs';
import {inputMap} from '../dist/systems.mjs';

const saves=[], inputs=[], gain={gain:{value:1}};
let currentFrame=0;
const engine=new EJSEngine({onSave:(...args)=>saves.push(args)});
Object.assign(engine,{
 loaded:true, context:{system:'gba',saveId:'test'},map:inputMap('gba'),
 module:{AL:{currentCtx:{gain}}},
 audio:{
  state:'suspended',
  async suspend(){this.state='suspended';},
  async resume(){this.state='running';},
  async close(){this.state='closed';}
 },
 manager:{
  getFrameNum:()=>currentFrame,
  simulateInput:(player,button,value)=>inputs.push([player,button,value]),
  toggleMainLoop(){},
  getSaveFile:()=>new Uint8Array([42]),
  getState:()=>new Uint8Array(300)
 }
});
engine.setMuted(true);
engine.resume();
assert.equal(engine.audio.state,'running');
assert.equal(gain.gain.value,0);
engine.presentFrame();
await engine.pause({persist:true,captureState:true});
assert.equal(saves.length,0,'backgrounding before first frame must retain the existing snapshot');
assert.equal(engine.audio.state,'suspended');
engine.resume();
assert.equal(engine.audio.state,'running','a muted game still needs the OpenAL clock');
currentFrame=3;
engine.presentFrame();
engine.setInput(new Set(['l','r','a']));
engine.setInput(new Set(['l','r','b']));
await engine.pause({persist:true,captureState:true});
assert.deepEqual(inputs,[[0,10,1],[0,11,1],[0,8,1],[0,8,0],[0,0,1],[0,10,0],[0,11,0],[0,0,0]]);
assert.equal(saves.length,1);
assert.equal(saves[0][0][0],42);
assert.equal(saves[0][2].length,300);
engine.stop();
assert.equal(engine.audio,null);
assert.equal(engine.loaded,false);
console.log('PASS EJS lifecycle: muted audio clock, shared combos, early suspend and snapshot persistence');
