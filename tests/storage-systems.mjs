import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {indexedDB, IDBKeyRange} from 'fake-indexeddb';
import {moveToCircle} from '../dist/editor.mjs';
import {defaultLayout, applyOpacity, validState} from '../dist/layout.mjs';
import {dbGet, dbPut, romIdentity, legacyRomIdentity} from '../dist/storage.mjs';
import {
 GAME_ID, getGame, putPS2Mode, defaultLayoutKey, getDefaultLayout, getGameFile, getGameLayout, getGameSave, getGameSnapshot,
 importGame, listGames, putDefaultLayout, putGameLayout, putGameSnapshot, removeGameROM,
 saveFilename, snapshotKey, systemForId, validateSave,
} from '../dist/library.mjs';
import {createBackup, decodeBackup, encodeSave} from '../dist/data-manager.mjs';
import {SYSTEMS} from '../dist/systems.mjs';

Object.assign(globalThis, {indexedDB, IDBKeyRange});
globalThis.Worker = class {
 postMessage({file}) {
  file.arrayBuffer().then(bytes => this.onmessage({
   data: {hash: createHash('sha256').update(Buffer.from(bytes)).digest('hex')},
  }));
 }
 terminate() {}
};

const nds = applyOpacity(defaultLayout(), 48);
await putDefaultLayout(nds);
assert.equal((await createBackup(nds)).version, 2);
const gba = applyOpacity(defaultLayout('gba'), 72);
await putDefaultLayout(gba);
assert.deepEqual(await getDefaultLayout(), nds);
assert.deepEqual(await getDefaultLayout('gba'), gba);
assert.deepEqual(await getDefaultLayout('gb'), defaultLayout('gb'));

const payload = new Uint8Array(8192);
const file = ext => new File([payload], 'Round.One.' + ext);
const left = await importGame(file('GBA'), nds);
const right = await importGame(file('gb'), nds);
assert.equal(left.system, 'gba');
assert.equal(left.icon, null);
assert.equal(left.legacyId, null);
assert.ok(GAME_ID.test(left.id));
assert.equal(systemForId(right.id), 'gb');
assert.notEqual(left.id, right.id);
assert.equal((await importGame(file('gba'), nds)).id, left.id);
assert.equal((await listGames()).length, 2);
assert.deepEqual(await getGameLayout(left.id), gba);
assert.deepEqual(await getGameLayout(right.id), defaultLayout('gb'));
assert.throws(() => putGameLayout(right.id, gba));
const custom = applyOpacity(defaultLayout('gba'), 88);
moveToCircle(custom, 'r');
await putGameLayout(left.id, custom);
await dbPut('save:' + await legacyRomIdentity(file('gb')), new Uint8Array([0x11]));
assert.equal(await getGameSave(right.id), undefined, 'Never claim an old NDS save from another platform');
const save = new Uint8Array(32768).fill(0x33);
assert.equal(validateSave(left.id, save), true);
assert.equal(validateSave(left.id, new Uint8Array(67)), false);
await dbPut('save:' + left.id, save);
assert.equal(saveFilename(left.id, left.name), 'Round.One.sav');
assert.deepEqual(await getGameSave(left.id), save);
const snapshot = new Uint8Array(500).fill(0x22);
await putGameSnapshot(left.id, snapshot);
assert.deepEqual(await getGameSnapshot(left.id), snapshot);
assert.throws(() => putGameSnapshot(left.id, new Uint8Array(2)));
const record = await dbGet(snapshotKey(left.id));
assert.equal(record.format, SYSTEMS.gba.snapshotFormat);
await dbPut(snapshotKey(left.id), {...record, format: 'old-version'});
assert.equal(await getGameSnapshot(left.id), undefined);
await dbPut(snapshotKey(left.id), {...record, gameId: right.id});
assert.equal(await getGameSnapshot(left.id), undefined);
const ndsId = left.id.slice('gba-'.length);
await dbPut(snapshotKey(ndsId), {format:'desmume-wasm-dst12-v1', bytes:snapshot});
assert.deepEqual(await getGameSnapshot(ndsId), snapshot, 'pwa21 snapshots remain readable');

await removeGameROM(left.id);
assert.equal(await getGameFile(left.id), undefined);
assert.equal((await importGame(file('gba'), nds)).id, left.id);
assert.deepEqual(await getGameLayout(left.id), custom);
assert.deepEqual(await getGameSave(left.id), save);
for (const [ext, magic] of Object.entries({nes:'NES\x1a', exe:'PS-X EXE', chd:'MComprHD', pbp:'\0PBP'})) {
 await assert.rejects(romIdentity(file(ext)));
 const body=payload.slice();
 if(ext==='pbp'){
  await assert.rejects(romIdentity(new File([magic,body], 'psp.pbp')));
  new DataView(body.buffer).setUint32(32,40,true);
  body.set(new TextEncoder().encode('PSISOIMG00'),36);
 }
 const id = await romIdentity(new File([magic, body], 'test.' + ext));
 assert.equal(systemForId(id), ext === 'nes' ? 'nes' : 'psx');
 if (ext === 'exe') {
  assert.equal(validateSave(id, new Uint8Array(131072)), true);
  assert.equal(validateSave(id, new Uint8Array(12)), false);
  assert.equal(saveFilename(id, 'test.exe'), 'test' + SYSTEMS.psx.saveExt);
 }
}
for (const ext of ['bin', 'zip', 'nds', 'xyz']) await assert.rejects(romIdentity(file(ext)));
await assert.rejects(romIdentity({name:'huge.gba', size:SYSTEMS.gba.maxBytes + 1}));

const bundle = JSON.parse(JSON.stringify(await createBackup(nds, {id:left.id, name:left.name, bytes:save})));
assert.equal(bundle.version, 3);
const restored = new Map(decodeBackup(bundle, validState).entries);
assert.deepEqual(restored.get(defaultLayoutKey()), nds);
assert.deepEqual(restored.get(defaultLayoutKey('gba')), gba);
assert.deepEqual(restored.get('layout:' + left.id), custom);
assert.deepEqual(restored.get('layout:' + right.id), defaultLayout('gb'));
assert.deepEqual(restored.get('save:' + left.id), save);
assert.equal(restored.get('save-meta:' + left.id).name, left.name);
assert.equal(restored.has('rom:' + left.id), false);
assert.equal(restored.has(snapshotKey(left.id)), false);
for (const changes of [
 {defaults:{gb:gba}},
 {layout:gba},
 {profiles:[{id:left.id,layout:nds}]},
 {saves:[{id:'save:' + left.id, data:encodeSave(save), system:'gb'}]},
 {saves:[{id:'save:' + left.id, data:encodeSave(new Uint8Array(11))}]},
]) assert.throws(() => decodeBackup({...bundle,...changes}, validState));
console.log('PASS systems: ROM identity, signatures, platform profiles, save formats, snapshot compatibility and mixed backups');

// Shared containers must be resolved before picking a save and controller domain.
const {identifyGame}=await import('../dist/storage.mjs');
const encode=text=>new TextEncoder().encode(text);
const content=(bytes,ext)=>new File([bytes],'local.'+ext);
const disc=payload.slice();
disc.set(encode('\0PBP'));
const header=new DataView(disc.buffer);
header.setUint32(32,60,true);
header.setUint32(36,512,true);
disc.set(encode('\x7fELF'),60);
assert.equal(await identifyGame(content(disc,'PBP')),'psp');
disc.set(encode('PSISOIMG'),512);
assert.equal(await identifyGame(content(disc,'pbp')),'psx');
disc.set(encode('PSTITLEIMG'),512);
await assert.rejects(identifyGame(content(disc,'pbp')));
for(const [ext,magic,pos,system] of [
 ['cso','CISO',0,'psp'],['3ds','NCSD',256,'3ds'],['3dsx','3DSX',0,'3ds'],
 ['cci','NCSD',256,'3ds'],['app','NCCH',256,'3ds'],['cxi','NCCH',256,'3ds'],['nro','NRO0',16,'switch']
]){
 const bytes=payload.slice();
 await assert.rejects(identifyGame(content(bytes,ext)));
 bytes.set(encode(magic),pos);
 assert.equal(await identifyGame(content(bytes,ext)),system);
}
const program=payload.slice();
program.set(encode('\x7fELF\x01\x01'));
const elf=new DataView(program.buffer);
elf.setUint16(18,8,true);
elf.setUint16(16,2,true);
for(const [entry,system] of [[0x08804000,'psp'],[0x00100000,'ps2']]){
 elf.setUint32(24,entry,true);
 assert.equal(await identifyGame(content(program,'elf')),system);
 const id=await romIdentity(content(program,'elf'));
 assert.equal(systemForId(id),system);
 assert.throws(()=>putGameSnapshot(id,snapshot));
 assert.equal(validateSave(id,payload),false);
}
const sector=2048,iso=new Uint8Array(21*sector),index=new DataView(iso.buffer);
iso.set(encode('\x01CD001\x01'),16*sector);
index.setUint32(16*sector+158,18,true);
index.setUint32(16*sector+166,sector,true);
const root=18*sector;
iso[root]=44;
index.setUint32(root+2,20,true);
index.setUint32(root+10,sector,true);
iso[root+25]=2;
iso[root+32]=8;
iso.set(encode('PSP_GAME'),root+33);
assert.equal(await identifyGame(content(iso,'iso')),'psp');
iso[root+25]=0;
iso[root+32]=10;
iso.set(encode('SYSTEM.CNF'),root+33);
await assert.rejects(identifyGame(content(iso,'iso')));
iso.set(encode('BOOT2 = cdrom0:\\TEST.ELF;1'),20*sector);
assert.equal(await identifyGame(content(iso,'iso')),'ps2');
const ps2 = await importGame(content(iso,'iso'),nds);
assert.throws(()=>putPS2Mode(left.id,'mobile'));
assert.throws(()=>putPS2Mode(ps2.id,'invalid'));
await putPS2Mode(ps2.id,'mobile');
assert.equal((await getGame(ps2.id)).ps2Mode,'mobile');
const otherPS2 = await importGame(content(program,'elf'),nds);
assert.equal((await getGame(otherPS2.id)).ps2Mode,undefined);
await removeGameROM(ps2.id);
assert.equal((await importGame(content(iso,'iso'),nds)).ps2Mode,'mobile');
for(const mode of ['gs','gs75','ios']){
 await putPS2Mode(ps2.id,mode);
 assert.equal((await getGame(ps2.id)).ps2Mode,mode);
 assert.equal((await getGame(otherPS2.id)).ps2Mode,undefined);
}
await putPS2Mode(ps2.id,'standard');
assert.equal((await getGame(ps2.id)).ps2Mode,'standard');
index.setUint32(16*sector+166,0xffffffff,true);
await assert.rejects(identifyGame(content(iso,'iso')));
console.log('PASS ISO, PBP and ELF platform routing, 3DS and NRO signatures, modern save isolation');
