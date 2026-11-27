// Count fresh emulator frames actually copied into the visible canvas by rAF.
// A worker can produce 60 frames while the browser displays fewer of them.
export class FrameMeter {
 constructor(){this.reset();}
 reset(){this.lastSequence=0;this.lastFrameTime=null;this.frames=[];this.stalls=[];this.startedAt=null;}
 sample(sequence,now,running){
  if(!running){this.reset();return {fps:null,stalls:0};}
  if(this.startedAt===null)this.startedAt=now;
  if(sequence&&sequence!==this.lastSequence){
   if(this.lastFrameTime!==null&&now-this.lastFrameTime>30)this.stalls.push(now);
   this.frames.push(now);this.lastFrameTime=now;this.lastSequence=sequence;
  }
  this.frames=this.frames.filter(t=>now-t<1000);
  this.stalls=this.stalls.filter(t=>now-t<1000);
  return {fps:now-this.startedAt<1000?null:this.frames.length,stalls:this.stalls.length};
 }
}
