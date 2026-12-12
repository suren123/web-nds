import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {indexedDB, IDBKeyRange} from 'fake-indexeddb';
import {defaultLayout, applyOpacity, validState} from '../dist/layout.mjs';
import {dbGet, dbPut, romIdentity, legacyRomIdentity} from '../dist/storage.mjs';
import {
 GAME_ID, defaultLayoutKey, getDefaultLayout, getGameFile, getGameLayout, getGameSave, getGameSnapshot,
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
