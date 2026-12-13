import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PlayEngine,iosWebKit,playMode} from '../../dist/play-engine.mjs';

const iPhone='Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15';
const mac='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/27.2 Safari/605.1.15';
for(const [nav,enabled] of [
 [{userAgent:iPhone+' Mobile/15E148'},true],
 [{userAgent:iPhone+' CriOS/145.0 Mobile/15E148 Safari/604.1'},true],
 [{userAgent:'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15'},true],
 [{userAgent:mac,platform:'MacIntel',maxTouchPoints:5},true],
 [{userAgent:mac,platform:'MacIntel',maxTouchPoints:0},false],
 [{userAgent:iPhone+' Chrome/145.0'},false],
 [{userAgent:'Mozilla/5.0 (Android 15) AppleWebKit/537.36 Chrome/145.0 Mobile'},false],
 [{userAgent:'Mozilla/5.0 (iPhone) Gecko/20100101 Firefox/145.0'},false],
 [{},false],
]){
 assert.equal(iosWebKit(nav),enabled,nav.userAgent);
 assert.equal(playMode('ios',nav),enabled?'ios':'gs');
 assert.equal(playMode(undefined,nav),'standard');
 for(const mode of ['standard','mobile','ee75','gs','gs75'])assert.equal(playMode(mode,nav),mode);
}

const file = name => readFileSync(new URL('../../dist/' + name, import.meta.url));
const module = file('play-engine.mjs').toString();
const manifest = JSON.parse(file('assets-manifest.json'));
for(const build of ['play-mobile','play-gs','play-ios']){
 for (const name of ['Play.js', 'Play.wasm']) {
  const bytes = file(build + '/' + name);
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.ok(module.includes(`'${name}':[${bytes.length},'${digest}']`), 'Unexpected build: ' + build + '/' + name);
 }
 assert.ok(WebAssembly.validate(file(build + '/Play.wasm')));
}
assert.equal(manifest.assets.some(e => /^play(-(mobile|gs|ios))?\//.test(e.path)), false);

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
 // Report the optional iOS group counter, including the compilation fallback.
 for(const groups of [0,9,-1]){
  engine.module.getWebGroups=()=>groups;
  engine.resume();
  engine.presentFrame();
  time+=3000;
  engine.presentFrame();
  assert.equal(engine.rates.groups,groups);
  engine.pause();
 }
 // No extra per-frame WebAssembly imports. Compute per-frame work and
 // coverage from the same active window, even when native counters wrap.
 let prior=[0xffff0000,0xfffffff0,15,0xffffe000,0xffffa000,0xfffffff0],calls=0;
 engine.module.getWebMetric=i=>{calls++;return prior[i];};
 engine.module.getWebGroups=()=>8;
 engine.resume();
 engine.presentFrame();
 assert.equal(calls,6);
 for(let i=1;i<30;i++){
  time+=100;
  engine.presentFrame();
 }
 assert.equal(calls,6);
 prior=prior.map((n,i)=>(n+[2560000,160,40,150000,117000,100000][i])>>>0);
 time+=100;
 ticks+=160;
 engine.presentFrame();
 assert.equal(calls,12);
 assert.equal(engine.rates.workMs,16);
 assert.equal(engine.rates.overBudget,25);
 assert.equal(engine.rates.groupCoverage,78);
 assert.equal(engine.rates.idleFold,40);
 engine.pause();
 time+=5000;
 engine.resume();
 engine.presentFrame();
 time+=3000;
 engine.presentFrame();
 assert.equal(engine.rates.workMs,undefined);
 assert.equal(engine.rates.groupCoverage,undefined);
 assert.equal(engine.rates.idleFold,undefined);
 engine.pause();
 engine.previousIOS=true;
 calls=0;
 engine.resume();
 engine.presentFrame();
 time+=3000;
 prior=prior.map((n,i)=>(n+[900000,30,20,100,85,500][i])>>>0);
 engine.presentFrame();
 assert.equal(calls,10);
 assert.equal(engine.rates.groupCoverage,85);
 assert.equal(engine.rates.idleFold,undefined);
 engine.pause();
} finally {
 engine.stop();
 performance.now=original;
}
console.log('PASS PS2 mobile build integrity, on-demand loading and separate GS and display rates');
