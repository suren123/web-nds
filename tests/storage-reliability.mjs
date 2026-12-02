import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {indexedDB} from 'fake-indexeddb';
import {SHA256,hashFile} from '../dist/sha256.mjs';
import {dbGet,dbPutMany,dbEntries,romIdentity,legacyRomIdentity} from '../dist/storage.mjs';
globalThis.indexedDB=indexedDB;
for(const length of [0,1,55,56,63,64,65,1024,1048590]){const bytes=randomBytes(length),h=new SHA256();for(let n=0;n<length;n+=17)h.update(bytes.subarray(n,n+17));assert.equal(h.hex(),createHash('sha256').update(bytes).digest('hex'));}
globalThis.Worker=class{constructor(){this.dead=false;}postMessage({file}){hashFile(file).then(hash=>this.onmessage({data:{hash}}));}terminate(){this.dead=true;}};
const bytes=new Uint8Array(1024),view=new DataView(bytes.buffer);view.setUint32(0x20,512,true);view.setUint32(0x2c,4,true);view.setUint32(0x30,516,true);view.setUint32(0x3c,4,true);const first=new File([bytes],'test.nds');bytes[900]=99;const second=new File([bytes],'patched.nds');assert.equal(await legacyRomIdentity(first),await legacyRomIdentity(second));assert.notEqual(await romIdentity(first),await romIdentity(second));
await dbPutMany([['save:one',new Uint8Array([1,2])],['save-meta:one',{name:'test.nds'}]]);assert.deepEqual(await dbGet('save:one'),new Uint8Array([1,2]));assert.equal((await dbEntries('save:')).length,1);assert.equal((await dbEntries('save-meta:'))[0][1].name,'test.nds');
console.log('PASS storage: incremental SHA-256 vectors, same-header ROM isolation and atomic save metadata');
