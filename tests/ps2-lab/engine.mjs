import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PlayEngine} from '../../dist/play-engine.mjs';

const file = name => readFileSync(new URL('../../dist/' + name, import.meta.url));
const module = file('play-engine.mjs').toString();
const manifest = JSON.parse(file('assets-manifest.json'));
for (const name of ['Play.js', 'Play.wasm']) {
 const bytes = file('play-mobile/' + name);
 const digest = createHash('sha256').update(bytes).digest('hex');
 assert.ok(module.includes(`'${name}':[${bytes.length},'${digest}']`), 'Unexpected mobile build: ' + name);
}
assert.equal(manifest.assets.some(e => /^play(-mobile)?\//.test(e.path)), false);
assert.ok(WebAssembly.validate(file('play-mobile/Play.wasm')));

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
} finally {
 engine.stop();
 performance.now=original;
}
console.log('PASS PS2 mobile build integrity, on-demand loading and separate GS and display rates');
