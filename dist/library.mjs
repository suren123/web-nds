import {dbEntries, dbGet, dbMutate, dbPut, legacyRomIdentity, romIdentity} from './storage.mjs?v=0.0.1-pwa20';
import {validState} from './layout.mjs?v=0.0.1-pwa20';

export const GAME_ID = /^sha256-[a-f0-9]{64}-\d+$/;
export const DEFAULT_LAYOUT_KEY = 'layout:default';
const SNAPSHOT_FORMAT = 'desmume-wasm-dst12-v1';
export const snapshotKey = id => 'snapshot:' + id;
const MIGRATION_KEY = 'migration:library:v1';
const gameKey = id => 'game:' + id;
const romKey = id => 'rom:' + id;
const layoutKey = id => 'layout:' + id;
const legacyOwnerKey = id => 'legacy-save-owner:' + id;

// The NDS banner stores a 32×32 icon as sixteen tiled 4bpp blocks with a
// BGR555 palette. A missing or malformed icon is fine for an otherwise valid ROM.
export async function decodeBannerIcon(file) {
 const header = await file.slice(0, 0x70).arrayBuffer();
 if (header.byteLength < 0x70) return null;
 const offset = new DataView(header).getUint32(0x68, true);
 const length = 0x240;
 if (offset < 0x200 || offset + length > file.size) return null;
 const banner = await file.slice(offset, offset + length).arrayBuffer();
 const view = new DataView(banner);
 const version = view.getUint16(0, true);
 if (![1, 2, 3, 0x103].includes(version)) return null;
 const packed = new Uint8Array(banner, 0x20, 0x200);
 const palette = Array.from({length: 16}, (_, i) => view.getUint16(0x220 + i * 2, true));
 const rgba = new Uint8ClampedArray(32 * 32 * 4);
 for (let y = 0; y < 32; y++) {
  for (let x = 0; x < 32; x++) {
   const tile = (y >> 3) * 4 + (x >> 3);
   const value = packed[tile * 32 + (y & 7) * 4 + ((x & 7) >> 1)];
   const index = (value >> ((x & 1) * 4)) & 15;
   if (!index) continue;
   const color = palette[index];
   const target = (y * 32 + x) * 4;
   rgba[target] = Math.round((color & 31) * 255 / 31);
   rgba[target + 1] = Math.round(((color >> 5) & 31) * 255 / 31);
   rgba[target + 2] = Math.round(((color >> 10) & 31) * 255 / 31);
   rgba[target + 3] = 255;
  }
 }
 return rgba;
}

async function describeGame(file, onProgress) {
 const id = await romIdentity(file, onProgress);
 const [legacyId, icon] = await Promise.all([legacyRomIdentity(file), decodeBannerIcon(file)]);
 return {
  id, name: file.name, size: file.size, lastModified: file.lastModified,
  legacyId, icon, hasROM: true, addedAt: new Date().toISOString(), lastPlayed: null,
 };
}

export async function importGame(file, defaultLayout, onProgress) {
 const game = await describeGame(file, onProgress);
 const metadataKey = gameKey(game.id);
 const profileKey = layoutKey(game.id);
 return dbMutate([metadataKey, profileKey, DEFAULT_LAYOUT_KEY], records => {
  const previous = records.get(metadataKey);
  if (previous?.hasROM) return {result: previous};
  const metadata = previous ? {...previous, hasROM: true} : game;
  const puts = [[metadataKey, metadata], [romKey(game.id), file.slice()]];
  if (!records.get(profileKey)) {
   puts.push([profileKey, validState(records.get(DEFAULT_LAYOUT_KEY) || defaultLayout)]);
  }
  return {puts, result: metadata};
 });
}

export async function migrateLibrary(defaultLayout, onProgress) {
 const seed = validState(defaultLayout);
 const [migration, recent] = await Promise.all([dbGet(MIGRATION_KEY), dbGet('recent')]);
 if (migration || !recent?.file) {
  await dbMutate([DEFAULT_LAYOUT_KEY], records => ({
   puts: records.get(DEFAULT_LAYOUT_KEY) ? [] : [[DEFAULT_LAYOUT_KEY, seed]],
  }));
  return;
 }

 // Some IndexedDB implementations return an old File as a Blob.
 const file = new File([recent.file], recent.name || recent.file.name || '游戏.nds', {
  lastModified: recent.file.lastModified || 0,
 });
 const game = await describeGame(file, onProgress);
 game.lastPlayed = game.addedAt;
 const metadataKey = gameKey(game.id);
 const profileKey = layoutKey(game.id);
 const ownerKey = legacyOwnerKey(game.legacyId);
 return dbMutate([MIGRATION_KEY, DEFAULT_LAYOUT_KEY, metadataKey, profileKey, ownerKey], records => {
  if (records.get(MIGRATION_KEY)) return {};
  const puts = [[MIGRATION_KEY, {id: game.id, name: file.name, size: file.size, lastModified: file.lastModified}]];
  if (!records.get(DEFAULT_LAYOUT_KEY)) puts.push([DEFAULT_LAYOUT_KEY, seed]);
  if (!records.get(metadataKey)) puts.push([metadataKey, game], [romKey(game.id), file.slice()]);
  if (!records.get(profileKey)) puts.push([profileKey, seed]);
  if (!records.get(ownerKey)) puts.push([ownerKey, game.id]);
  // Keep the legacy key so an older cached tab can still open its offline game.
  return {puts, result: records.get(metadataKey) || game};
 });
}

export async function listGames() {
 const records = await dbEntries('game:');
 return records.map(([, game]) => game).sort((a, b) =>
  (b.lastPlayed || '').localeCompare(a.lastPlayed || '') ||
  b.addedAt.localeCompare(a.addedAt) || a.name.localeCompare(b.name));
}

export function getGame(id) {
 return dbGet(gameKey(id));
}

export function putGameRenderScale(id, renderScale) {
 if (![1, 1.5, 2].includes(renderScale)) throw Error('画面分辨率无效');
 const key = gameKey(id);
 return dbMutate([key], records => {
  const game = records.get(key);
  if (!game) throw Error('找不到这款游戏');
  const updated = {...game, renderScale};
  return {puts: [[key, updated]], result: updated};
 });
}

export async function getGameFile(id) {
 const [game, blob] = await Promise.all([getGame(id), dbGet(romKey(id))]);
 if (!game?.hasROM || !blob) return undefined;
 return new File([blob], game.name, {lastModified: game.lastModified || 0});
}

export function removeGameROM(id) {
 const key = gameKey(id);
 return dbMutate([key, MIGRATION_KEY, 'recent'], records => {
  const game = records.get(key);
  if (!game?.hasROM) return {};
  const deletes = [romKey(id)];
  const migration = records.get(MIGRATION_KEY);
  const recent = records.get('recent');
  if (migration?.id === id && recent?.name === migration.name && recent.file?.size === migration.size &&
      (recent.file.lastModified || 0) === migration.lastModified) {
   deletes.push('recent');
  }
  return {puts: [[key, {...game, hasROM: false}]], deletes};
 });
}

export function markPlayed(id) {
 const key = gameKey(id);
 return dbMutate([key], records => {
  const game = records.get(key);
  if (!game) return {};
  const metadata = {...game, lastPlayed: new Date().toISOString()};
  return {puts: [[key, metadata]], result: metadata};
 });
}

export function getGameLayout(id) {
 return dbGet(layoutKey(id));
}

export function putGameLayout(id, layout) {
 if (!GAME_ID.test(id)) throw Error('游戏布局标识无效');
 return dbPut(layoutKey(id), validState(layout));
}

export function getDefaultLayout() {
 return dbGet(DEFAULT_LAYOUT_KEY);
}

export function putDefaultLayout(layout) {
 return dbPut(DEFAULT_LAYOUT_KEY, validState(layout));
}

export async function getGameSnapshot(id) {
 const record = await dbGet(snapshotKey(id));
 if (record?.format !== SNAPSHOT_FORMAT || !(record.bytes instanceof Uint8Array) ||
     record.bytes.length < 32 || record.bytes.length > 32 * 1024 * 1024) return undefined;
 return record.bytes;
}

export function putGameSnapshot(id, bytes) {
 return dbPut(snapshotKey(id), {format: SNAPSHOT_FORMAT, bytes});
}

export async function getGameSave(id) {
 const saveKey = 'save:' + id;
 const current = await dbGet(saveKey);
 if (current) return current;
 const game = await getGame(id);
 if (!game?.legacyId) return undefined;
 const oldKey = 'save:' + game.legacyId;
 const oldMetaKey = 'save-meta:' + game.legacyId;
 const ownerKey = legacyOwnerKey(game.legacyId);
 return dbMutate([saveKey, oldKey, oldMetaKey, ownerKey], records => {
  if (records.get(saveKey)) return {result: records.get(saveKey)};
  // Same-header patches can share the old hash. Once a full ROM ID is known,
  // avoid importing the same ambiguous old save into another variant.
  const owner = records.get(ownerKey);
  if (owner && owner !== id) return {};
  const save = records.get(oldKey);
  if (!save?.length) return {};
  const metadata = records.get(oldMetaKey);
  return {
   puts: [[ownerKey, id], [saveKey, save], ['save-meta:' + id, {
    name: game.name, migratedFrom: game.legacyId, updatedAt: metadata?.updatedAt || null,
   }]],
   result: save,
  };
 });
}
