import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {indexedDB} from 'fake-indexeddb';
import {DEFAULT, applyOpacity, clone} from '../dist/layout.mjs';
import {dbGet, dbPut, legacyRomIdentity} from '../dist/storage.mjs';
import {
 decodeBannerIcon, getDefaultLayout, getGameFile, getGameLayout, getGameSave, importGame,
 listGames, markPlayed, migrateLibrary, putDefaultLayout, putGameLayout, removeGameROM,
} from '../dist/library.mjs';

globalThis.indexedDB = indexedDB;
globalThis.Worker = class {
 postMessage({file}) {
  file.arrayBuffer().then(bytes => {
   this.onmessage({data: {hash: createHash('sha256').update(Buffer.from(bytes)).digest('hex')}});
  });
 }
 terminate() {}
};

function makeROM(name, signature) {
 const bytes = new Uint8Array(0x500);
 const view = new DataView(bytes.buffer);
 view.setUint32(0x20, 0x440, true);
 view.setUint32(0x2c, 4, true);
 view.setUint32(0x30, 0x444, true);
 view.setUint32(0x3c, 4, true);
 view.setUint32(0x68, 0x200, true);
 view.setUint16(0x200, 1, true);
 bytes[0x220] = 0x21;
 view.setUint16(0x422, 0x001f, true);
 view.setUint16(0x424, 0x03e0, true);
 bytes[0x4ff] = signature;
 return new File([bytes], name, {lastModified: 2000});
}

const original = makeROM('same-name.nds', 1);
const other = makeROM('same-name.nds', 2);
const icon = await decodeBannerIcon(original);
assert.equal(icon.length, 32 * 32 * 4);
assert.deepEqual([...icon.slice(0, 12)], [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0]);
assert.equal(await decodeBannerIcon(new Blob([new Uint8Array(0x200)])), null);

const originalDefault = applyOpacity(clone(DEFAULT), 42);
await dbPut('recent', {name: original.name, file: original});
const legacyId = await legacyRomIdentity(original);
await dbPut('save:' + legacyId, new Uint8Array([1, 2, 3]));
await Promise.all([migrateLibrary(originalDefault), migrateLibrary(originalDefault)]);
const [migrated] = await listGames();
assert.ok(migrated.hasROM);
assert.ok(migrated.lastPlayed);
assert.equal(migrated.name, original.name);
assert.equal((await listGames()).length, 1);
assert.deepEqual(await getDefaultLayout(), originalDefault);
assert.deepEqual(await getGameLayout(migrated.id), originalDefault);
assert.deepEqual(await getGameSave(migrated.id), new Uint8Array([1, 2, 3]));
assert.deepEqual(await dbGet('save:' + legacyId), new Uint8Array([1, 2, 3]));
assert.deepEqual(await dbGet('save:' + migrated.id), new Uint8Array([1, 2, 3]));
assert.ok((await dbGet('recent')).file);

const newDefault = applyOpacity(clone(DEFAULT), 64);
await putDefaultLayout(newDefault);
const [duplicate, sameGame] = await Promise.all([importGame(other, originalDefault), importGame(other, originalDefault)]);
assert.equal(duplicate.id, sameGame.id);
assert.notEqual(duplicate.id, migrated.id);
assert.equal((await listGames()).length, 2);
assert.deepEqual(await getGameLayout(duplicate.id), newDefault);
assert.deepEqual(await getGameLayout(migrated.id), originalDefault);
assert.equal(await getGameSave(duplicate.id), undefined);
const restored = await getGameFile(duplicate.id);
assert.equal(restored.name, other.name);
assert.deepEqual(await restored.arrayBuffer(), await other.arrayBuffer());

await putGameLayout(migrated.id, newDefault);
await removeGameROM(migrated.id);
assert.equal(await getGameFile(migrated.id), undefined);
assert.equal(await dbGet('recent'), undefined);
assert.deepEqual(await getGameSave(migrated.id), new Uint8Array([1, 2, 3]));
assert.deepEqual(await getGameLayout(migrated.id), newDefault);
await migrateLibrary(originalDefault);
assert.equal(await getGameFile(migrated.id), undefined);
assert.equal((await importGame(original, originalDefault)).id, migrated.id);
assert.deepEqual(await getGameLayout(migrated.id), newDefault);
await markPlayed(migrated.id);
assert.equal((await listGames())[0].id, migrated.id);
console.log('PASS library: atomic legacy migration, offline banner, ROM dedup and isolation, per-game defaults, remove and relink');
