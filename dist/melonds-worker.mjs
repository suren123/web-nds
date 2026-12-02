import createCore from './core/melonds/melon.mjs';
let core,loaded=false,running=false,mask=0,touch=null,timer,next=0,frames=0,fpsStart=0,audioPos=0;
const keyOrder=['a','b','select','start','right','left','up','down','r','l','x','y'];
const oldOrder=['right','left','down','up','select','start','b','a','y','x','l','r'];
function save(id){core._flushSave();let bytes;try{bytes=core.FS.readFile('/game.sav');}catch{bytes=new Uint8Array();}postMessage({type:'save',id,bytes},[bytes.buffer]);}
function resample(count){const raw=new Int16Array(core.HEAPU8.buffer,core._audioPtr(),count*2),out=[];while(audioPos<count){const i=Math.floor(audioPos),f=audioPos-i,j=Math.min(count-1,i+1);out.push(raw[i*2]*(1-f)+raw[j*2]*f,raw[i*2+1]*(1-f)+raw[j*2+1]*f);audioPos+=32823.6328125/44100;}audioPos-=count;return new Int16Array(out);}
function loop(){
 if(!running)return;
 try{const now=performance.now();if(now<next){timer=setTimeout(loop,next-now);return;}if(now-next>100)next=now;
 core._frame(mask,touch?1:0,touch?.x||0,touch?.y||0);
 const p=core._video(),pixels=core.HEAPU8.slice(p,p+256*384*4),audio=resample(core._pullAudio());
 postMessage({type:'frame',pixels,audio},[pixels.buffer,audio.buffer]);
 if(++frames%120===0){const t=performance.now();postMessage({type:'fps',value:120000/(t-fpsStart)});fpsStart=t;save();}
 next+=1000/59.8261;timer=setTimeout(loop,Math.max(0,next-performance.now()));
 }catch(e){running=false;postMessage({type:'error',message:'melonDS 运行失败：'+e.message});}
}
onmessage=async({data:d})=>{
 try{
 if(d.type==='load'){
  if(d.file.size>128*1024*1024)throw Error('此实验版暂支持最大 128 MB 的 NDS 游戏');
  for(const name of ['bios7','bios9','firmware'])if(d.bios?.[name])core.FS.writeFile('/'+name+'.bin',d.bios[name]);
  if(d.save?.length)core.FS.writeFile('/game.sav',d.save);
  if(!core._boot())throw Error('初始化失败');
  const p=core._romBuffer();for(let n=0;n<d.file.size;n+=4194304)core.HEAPU8.set(new Uint8Array(await d.file.slice(n,n+4194304).arrayBuffer()),p+n);
  const header=new DataView(await d.file.slice(0,64).arrayBuffer()),arm9=header.getUint32(0x20,true);if(!d.bios?.bios7&&arm9>=0x4000&&arm9<0x8000){const secure=new DataView(await d.file.slice(arm9,arm9+4).arrayBuffer());if(secure.getUint32(0,true)!==0xE7FFDEFF)throw Error('此 ROM 的安全区可能已加密，开源替代 BIOS 无法读取，请使用未加密的个人转储或补充自己的 BIOS');}
  if(!core._load(d.file.size))throw Error('无法载入 ROM');loaded=true;postMessage({type:'loaded'});
 }else if(d.type==='input'){mask=0xFFF;oldOrder.forEach((key,i)=>{if(d.mask&(1<<i))mask&=~(1<<keyOrder.indexOf(key));});touch=d.touch;}
 else if(d.type==='resume'&&loaded&&!running){running=true;next=performance.now();fpsStart=next;frames=0;mask=0xFFF;audioPos=0;loop();}
 else if(d.type==='pause'){running=false;clearTimeout(timer);mask=0xFFF;touch=null;if(loaded)save(d.id);}
 else if(d.type==='save')save(d.id);
 }catch(e){postMessage({type:'error',message:e.message});}
};
try{core=await createCore({locateFile:p=>new URL('core/melonds/'+p,import.meta.url).href,print:()=>{},printErr:()=>{}});postMessage({type:'ready'});}catch(e){postMessage({type:'error',message:'melonDS 内核加载失败：'+e.message});}
