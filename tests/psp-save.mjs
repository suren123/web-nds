import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,readdirSync,lstatSync,readFileSync,writeFileSync,symlinkSync,existsSync,constants} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {packPSPSave,restorePSPSave,isPSPSave} from '../dist/psp-save.mjs';

const temp=mkdtempSync(join(tmpdir(),'psp-save-'));
const root='/home/web_user/.config/ppsspp/PSP/SAVEDATA';
const fs={
 lstat:path=>lstatSync(temp+path),readdir:path=>readdirSync(temp+path),
 readFile:path=>readFileSync(temp+path),writeFile:(path,data)=>writeFileSync(temp+path,data),
 mkdir:path=>mkdirSync(temp+path),
 isDir:mode=>(mode&constants.S_IFMT)===constants.S_IFDIR,
 isFile:mode=>(mode&constants.S_IFMT)===constants.S_IFREG,
};
try{
 assert.equal(packPSPSave(fs).length,0);
 mkdirSync(temp+root+'/AA/save1',{recursive:true});
 assert.equal(packPSPSave(fs).length,0);
 fs.writeFile(root+'/AA/save1/保存.bin',new Uint8Array([0xff,0,0x7f,0x80]));
 fs.writeFile(root+'/A0.BIN','123456789');
 fs.writeFile(root+'/B0.BIN','');
 const zip=packPSPSave(fs);
 assert.ok(isPSPSave(zip));
 assert.deepEqual(packPSPSave(fs),zip);
 const framed=new Uint8Array(zip.length+10);
 framed.set(zip,3);
 assert.ok(isPSPSave(framed.subarray(3,-7)));
 const bytes=new DataView(zip.buffer),end=zip.length-22-'PSP/SAVEDATA'.length;
 const central=bytes.getUint32(end+16,true);
 assert.equal(bytes.getUint32(14,true),0xcbf43926); // Standard CRC32 check value
 assert.equal(bytes.getUint16(8,true),0); // ZIP_STORED
 restorePSPSave(fs,zip,'/alt/SAVEDATA');
 assert.deepEqual(packPSPSave(fs,'/alt/SAVEDATA'),zip);
 assert.deepEqual(fs.readFile('/alt/SAVEDATA/AA/save1/保存.bin'),Buffer.from([0xff,0,0x7f,0x80]));
 restorePSPSave(fs,zip);
 assert.deepEqual(packPSPSave(fs),zip);
 // Validation must finish before creating any part of the destination tree.
 function reject(bad){
  assert.equal(isPSPSave(bad),false);
  assert.throws(()=>restorePSPSave(fs,bad,'/test/SAVEDATA'));
  assert.equal(existsSync(temp+'/test'),false);
 }
 for(const invalid of [null,zip.buffer,new Uint8Array(),new Uint8Array(16*1024*1024+1),zip.slice(1),zip.slice(0,-1)])reject(invalid);
 for(const offset of [0,8,14,18,26,28,30,36,central,central+6,central+32,central+38,central+42,central+46,end,end+4,end+8,end+12,end+16,end+20,zip.length-1]){
  const bad=zip.slice();
  bad[offset]^=1;
  reject(bad);
 }
 for(const name of ['../abc','/abcde','a/bcde','C:FILE','a\\bcde','a\0bcde','b0.bin','B0.BIN','a.....']){
  const bad=zip.slice(),nameBytes=new TextEncoder().encode(name);
  assert.equal(nameBytes.length,6);
  bad.set(nameBytes,30);
  bad.set(nameBytes,central+46);
  reject(bad);
 }
 for(const changes of [[6,1],[8,8],[28,1]]){
  const bad=zip.slice(),[index,n]=changes;
  bad[index]=bad[central+2+index]=n;
  reject(bad); // encrypted, compressed or extra data even when both headers agree
 }
 fs.mkdir('/outside');
 symlinkSync(temp+'/outside',temp+'/link');
 assert.throws(()=>restorePSPSave(fs,zip,'/link/SAVEDATA'));
 assert.throws(()=>packPSPSave(fs,'/link/SAVEDATA'));
 fs.mkdir('/unsafe');
 symlinkSync(temp+'/outside',temp+'/unsafe/AA');
 assert.throws(()=>restorePSPSave(fs,zip,'/unsafe'));
 assert.equal(existsSync(temp+'/unsafe/A0.BIN'),false);
 assert.deepEqual(fs.readdir('/outside'),[]);
 assert.throws(()=>packPSPSave(fs,'/unsafe'));
 const oversized={...fs,lstat:path=>path.endsWith('A0.BIN')?{mode:constants.S_IFREG,size:16*1024*1024}:fs.lstat(path)};
 assert.throws(()=>packPSPSave(oversized),/16 MiB/);
 console.log('PASS PSP saves: deterministic stored ZIP, CRC32, nested folders, UTF-8, size and path checks');
}finally{
 rmSync(temp,{recursive:true,force:true});
}
