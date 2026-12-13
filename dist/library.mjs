import {isPSPSave} from './psp-save.mjs?v=0.0.1-pwa28';
import {isThreeSave} from './three-assets.mjs?v=0.0.1-pwa28';
import {validatePlaySave} from './play-engine.mjs?v=0.0.1-pwa28';
import {dbEntries, dbGet, dbMutate, dbPut, legacyRomIdentity, romIdentity} from './storage.mjs?v=0.0.1-pwa28';
import {defaultLayout, validState} from './layout.mjs?v=0.0.1-pwa28';
import {SYSTEMS} from './systems.mjs?v=0.0.1-pwa28';

const extraSystems = Object.keys(SYSTEMS).filter(system => system !== 'nds').join('|');
export const GAME_ID = new RegExp('^(?:(' + extraSystems + ')-)?sha256-[a-f0-9]{64}-[0-9]+$');
export function systemForId(id) {
 // The legacy header-hash save IDs and full NDS IDs both lack a prefix.
 return GAME_ID.exec(id)?.[1] || 'nds';
}
export const DEFAULT_LAYOUT_KEY = 'layout:default';
export function defaultLayoutKey(system = 'nds') {
 if (!Object.hasOwn(SYSTEMS, system)) throw Error('主机平台无效');
 return system === 'nds' ? DEFAULT_LAYOUT_KEY : DEFAULT_LAYOUT_KEY + ':' + system;
}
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
 const system = systemForId(id);
 const [legacyId, icon] = system === 'nds'
  ? await Promise.all([legacyRomIdentity(file), decodeBannerIcon(file)])
  : [null, null];
 return {
  id, system, name: file.name, size: file.size, lastModified: file.lastModified,
  legacyId, icon, hasROM: true, addedAt: new Date().toISOString(), lastPlayed: null,
 };
}

export async function importGame(file, template, onProgress) {
 const game = await describeGame(file, onProgress);
 const metadataKey = gameKey(game.id);
 const profileKey = layoutKey(game.id);
 const defaultKey = defaultLayoutKey(game.system);
 return dbMutate([metadataKey, profileKey, defaultKey], records => {
  const previous = records.get(metadataKey);
  if (previous?.hasROM) return {result: previous};
  const metadata = previous ? {...previous, hasROM: true} : game;
  const puts = [[metadataKey, metadata], [romKey(game.id), file.slice()]];
  if (!records.get(profileKey)) {
   const fallback = (template?.system || 'nds') === game.system ? template : null;
   const layout = records.get(defaultKey) || fallback || defaultLayout(game.system);
   puts.push([profileKey, validateProfile(game.id, layout)]);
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

function updateGameOptions(id, options) {
 const key = gameKey(id);
 return dbMutate([key], records => {
  const game = records.get(key);
  if (!game) throw Error('找不到这款游戏');
  const updated = {...game, ...options};
  return {puts: [[key, updated]], result: updated};
 });
}

export function putGameRenderScale(id, renderScale) {
 if (![1, 1.5, 2].includes(renderScale)) throw Error('画面分辨率无效');
 if (systemForId(id) !== 'nds') throw Error('仅 NDS 支持渲染分辨率设置');
 return updateGameOptions(id, {renderScale});
}

export function putPS2Mode(id, ps2Mode) {
 if (systemForId(id) !== 'ps2' || !['standard', 'mobile', 'ee75', 'gs', 'gs75', 'ios'].includes(ps2Mode)) {
  throw Error('PS2 运行模式无效');
 }
 return updateGameOptions(id, {ps2Mode});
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

function validateProfile(id, layout) {
 if (!GAME_ID.test(id)) throw Error('游戏布局标识无效');
 const profile = validState(layout);
 if (systemForId(id) !== (profile.system || 'nds')) throw Error('按键布局与游戏平台不匹配');
 return profile;
}

export function putGameLayout(id, layout) {
 return dbPut(layoutKey(id), validateProfile(id, layout));
}

export async function getDefaultLayout(system = 'nds') {
 const template = await dbGet(defaultLayoutKey(system));
 return template || (system === 'nds' ? undefined : defaultLayout(system));
}

export function putDefaultLayout(layout) {
 const profile = validState(layout);
 return dbPut(defaultLayoutKey(profile.system), profile);
}

const snapshotFormat = id => SYSTEMS[systemForId(id)].snapshotFormat;

function validSnapshot(id, bytes) {
 return GAME_ID.test(id) && bytes instanceof Uint8Array &&
  bytes.length >= 32 && bytes.length <= (SYSTEMS[systemForId(id)].maxSnapshot || 32 * 1024 * 1024);
}

export async function getGameSnapshot(id) {
 const record = await dbGet(snapshotKey(id));
 if (!record?.format || record.format !== snapshotFormat(id) || !validSnapshot(id, record.bytes)) return undefined;
 if (record.gameId !== id && !(record.gameId === undefined && systemForId(id) === 'nds')) return undefined;
 return record.bytes;
}

export function snapshotEntry(id, bytes) {
 const format = snapshotFormat(id);
 if (!format || !validSnapshot(id, bytes)) throw Error('快照格式或尺寸无效');
 return [snapshotKey(id), {gameId: id, format, bytes}];
}

export function putGameSnapshot(id, bytes) {
 return dbPut(...snapshotEntry(id, bytes));
}

export function saveFilename(id, name) {
 const system = SYSTEMS[systemForId(id)];
 return (name || system.name + '-save').replace(/\.[^.]+$/, '') + system.saveExt;
}

// User-selected save files need format checks before replacing a working save.
// Older NDS backups also contain opaque, footerless battery data, accepted only
// by the legacy restore path in data-manager.
export function validateSave(id, bytes) {
 if (!GAME_ID.test(id) || !(bytes instanceof Uint8Array) || !bytes.length || bytes.length > (SYSTEMS[systemForId(id)].maxSave || 16777216)) return false;
 switch (systemForId(id)) {
  case 'nds': {
   if (bytes.length <= 40) return false;
   const footer = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 40, 40);
   const written = footer.getUint32(0, true), padded = footer.getUint32(4, true);
   return new TextDecoder().decode(bytes.subarray(-16)) === '|-DESMUME SAVE-|' &&
    footer.getUint32(20, true) === 0 && written > 0 && written <= padded && padded <= bytes.length - 40;
  }
  case 'psp': return isPSPSave(bytes);
  case 'ps2': return validatePlaySave(bytes);
  case '3ds': return isThreeSave(bytes);
  case 'switch': return false;
  case 'psx': return bytes.length === 128 * 1024; // One raw PS1 memory card.
  case 'gba': return [512, 8192, 32768, 65536, 131072].includes(bytes.length);
  // Other libretro save RAM sizes depend on the cartridge mapper.
  default: return true;
 }
}

export async function getGameSave(id) {
 const saveKey = 'save:' + id;
 const current = await dbGet(saveKey);
 if (current) return current;
 if (systemForId(id) !== 'nds') return undefined;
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
