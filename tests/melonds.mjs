import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import factory from '../dist/core/melonds/melon.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'webnds-melon-'));
try{
 const file=path.join(dir,'test.nds');execFileSync('python3',['tests/melon-test-rom.py',file]);
 const rom=fs.readFileSync(file),core=await factory({print:()=>{},printErr:()=>{}});
 assert.equal(core._boot(),1);core.HEAPU8.set(rom,core._romBuffer());assert.equal(core._load(rom.length),1);
 for(let n=0;n<8;n++)core._frame(0xFFF,0,0,0);
 const first=core.HEAPU8.slice(core._video(),core._video()+256*384*4);
 // Synthetic ROM paints the main screen red and reads keys into the first VRAM word.
 assert.ok(first[8]>200&&first[9]<10&&first[10]<10);assert.equal(first[11],255);
 core._frame(0xFFE,1,100,80);const second=core.HEAPU8.slice(core._video(),core._video()+16);assert.notDeepEqual(second.slice(0,4),first.slice(0,4));
 const count=core._pullAudio();assert.ok(count>0&&count<=4096);assert.ok(core._audioPtr()>0);
 core._flushSave();
 // Retail-style test header exercises raw SRAM import without commercial ROM/BIOS.
 const retail=Buffer.from(rom);retail.write('TEST',12);const start=retail.readUInt32LE(0x20),len=retail.readUInt32LE(0x2c);retail.copy(retail,0x8000,start,start+len);retail.writeUInt32LE(0x8000,0x20);
 const other=await factory({print:()=>{},printErr:()=>{}});const saved=new Uint8Array(8192).fill(0x5a);other.FS.writeFile('/game.sav',saved);other._boot();other.HEAPU8.set(retail,other._romBuffer());assert.equal(other._load(retail.length),1);other._frame(0xFFF,0,0,0);other._flushSave();assert.deepEqual(other.FS.readFile('/game.sav'),saved);
 console.log('PASS real melonDS WASM: FreeBIOS boot, framebuffer colors, input, touchscreen, audio and raw save import');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
