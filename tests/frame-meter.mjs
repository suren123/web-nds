import assert from 'node:assert/strict';
import {FrameMeter} from '../dist/frame-meter.mjs';
const meter=new FrameMeter();
let sequence=0,measurement;
// Worker can generate 60/s while rAF receives only every other frame.
for(let tick=0;tick<=120;tick++){
 if(tick%2===0)sequence++;
 measurement=meter.sample(sequence,tick*1000/120,true);
}
assert.ok(measurement.fps>=55&&measurement.fps<=60);
const slow=new FrameMeter();sequence=0;
for(let tick=0;tick<=120;tick++){
 if(tick%2===0)sequence++;
 if(tick%4===0)measurement=slow.sample(sequence,tick*1000/120,true);
}
assert.ok(measurement.fps>=27&&measurement.fps<=31);
assert.ok(measurement.stalls>0);
assert.equal(slow.sample(sequence,2500,true).fps,0);
assert.equal(slow.sample(sequence,2600,false).fps,null);
console.log('PASS frame meter: fresh canvas frames, worker-only frames, stalls, stale frames and pause');
