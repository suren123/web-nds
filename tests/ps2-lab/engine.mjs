import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PlayEngine} from '../../dist/play-engine.mjs';

const file = name => readFileSync(new URL('../../dist/' + name, import.meta.url));
const module = file('play-engine.mjs').toString();
const manifest = JSON.parse(file('assets-manifest.json'));
for(const build of ['play-mobile','play-gs']){
 for (const name of ['Play.js', 'Play.wasm']) {
  const bytes = file(build + '/' + name);
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.ok(module.includes(`'${name}':[${bytes.length},'${digest}']`), 'Unexpected build: ' + build + '/' + name);
 }
 assert.ok(WebAssembly.validate(file(build + '/Play.wasm')));
}
assert.equal(manifest.assets.some(e => /^play(-(mobile|gs))?\//.test(e.path)), false);

// At 30 browser callbacks per second and two GS ticks per callback, report
// separate rates. No sampling, stale average or time accumulation while paused.
const engine = new PlayEngine({});
let time=0, ticks=5, reads=0;
engine.module={getFrames:()=>{reads++;return ticks;}};
engine.sound=()=>{};
engine.loaded=true;
const original=performance.now;
performance.now=()=>time;
try {
 engine.resume();
 for(let i=0;i<=90;i++){
  time=i*1000/30;
  ticks+=2;
  engine.presentFrame();
 }
 assert.deepEqual(engine.rates,{core:60,visible:30});
 engine.pause();
 time+=8000;
 engine.presentFrame();
 assert.equal(reads,91);
 engine.resume();
 assert.equal(engine.rates,null);
 engine.presentFrame();
 assert.equal(engine.rates,null);
 engine.pause();
 const pauses=[];
 // The new build observes delivered frames independently of GS ticks.
 // Start near the uint32 rollover to catch a wrapped microsecond counter.
 let wait=0xffff0000,draws=0xfffff000;
 engine.useGS=true;
 engine.output={};
 Object.assign(engine.module,{
  setWebPaused:paused=>pauses.push(paused),
  getGsWaitMicros:()=>wait,
  getDrawCalls:()=>draws
 });
 engine.resume();
 engine.presentFrame();
 for(let i=1;i<=180;i++){
  time=11000+i*1000/60;
  ticks++;
  wait=(wait+2500)>>>0;
  draws=(draws+129)>>>0;
  if(i%2===0)engine.framesReceived++;
  engine.presentFrame();
 }
 assert.deepEqual(engine.rates,{core:60,visible:30,worker:true,wait:15,draws:129});
 engine.pause();
 assert.deepEqual(pauses,[false,true]);
} finally {
 engine.stop();
 performance.now=original;
}
console.log('PASS PS2 mobile build integrity, on-demand loading and separate GS and display rates');
