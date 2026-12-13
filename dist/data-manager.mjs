import {dbEntries, dbGet} from './storage.mjs?v=0.0.1-pwa29';
import {DEFAULT_LAYOUT_KEY, GAME_ID, defaultLayoutKey, saveFilename, systemForId, validateSave} from './library.mjs?v=0.0.1-pwa29';
import {SYSTEMS} from './systems.mjs?v=0.0.1-pwa29';
const LIMIT=67108864;
export function encodeSave(bytes){let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(text);}
const legacySaveId = /^[a-f0-9]{64}-[0-9]+$/;

export function decodeBackup(raw, validateLayout) {
 if (raw?.app !== 'Web NDS backup' || ![1, 2, 3].includes(raw.version) ||
     !Array.isArray(raw.saves) || raw.saves.length > 1000) throw Error('不是有效的本机备份文件');
 const layout = validateLayout(raw.layout);
 if ((layout.system || 'nds') !== 'nds') throw Error('默认按键布局与游戏平台不匹配');
 const entries = [], seen = new Set();
 let total = 0;
 for (const record of raw.saves) {
  const id = typeof record?.id === 'string' && record.id.startsWith('save:') ? record.id.slice(5) : '';
  const data = record?.data;
  if ((!GAME_ID.test(id) && !legacySaveId.test(id)) || seen.has(id) ||
      typeof data !== 'string' || data.length > 4 * Math.ceil((SYSTEMS[systemForId(id)].maxSave || 16777216) / 3) || data.length % 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw Error('备份中的存档数据无效');
  seen.add(id);
  const system = systemForId(id);
  if (record.system !== undefined && record.system !== system) throw Error('存档与游戏平台不匹配');
  const binary = atob(data);
  total += binary.length;
  if (binary.length > (SYSTEMS[system].maxSave || 16777216) || total > LIMIT) throw Error('存档备份过大');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  // Historical NDS backups may contain raw battery data instead of a .dsv.
  if (system !== 'nds' && !validateSave(id, bytes)) throw Error('备份中的存档尺寸无效');
  const name = typeof record.name === 'string' ? record.name.slice(0, 255) : '未命名游戏';
  entries.push([record.id, bytes], ['save-meta:' + id, {name, system, updatedAt: record.updatedAt || null}]);
 }
 entries.push([DEFAULT_LAYOUT_KEY, layout]);
 if (raw.version >= 2) {
  if (!Array.isArray(raw.profiles) || raw.profiles.length > 1000) throw Error('备份中的游戏布局数据无效');
  const ids = new Set();
  for (const profile of raw.profiles) {
   if (typeof profile?.id !== 'string' || !GAME_ID.test(profile.id) || ids.has(profile.id)) throw Error('备份中的游戏布局标识无效或重复');
   ids.add(profile.id);
   const value = validateLayout(profile.layout);
   if ((value.system || 'nds') !== systemForId(profile.id)) throw Error('备份中的布局与游戏平台不匹配');
   entries.push(['layout:' + profile.id, value]);
  }
 }
 if (raw.version === 3) {
  if (!raw.defaults || typeof raw.defaults !== 'object' || Array.isArray(raw.defaults)) throw Error('平台默认布局无效');
  for (const [system, template] of Object.entries(raw.defaults)) {
   const value = validateLayout(template);
   if (system === 'nds' || system !== value.system) throw Error('平台默认布局与游戏平台不匹配');
   entries.push([defaultLayoutKey(system), value]);
  }
 }
 return {layout, entries};
}

export async function createBackup(layout, current) {
 const items = new Map(await dbEntries('save:'));
 if (current?.bytes?.length) items.set('save:' + current.id, current.bytes);
 const saves = [];
 let total = 0;
 for (const [key, bytes] of items) {
  total += bytes.length;
  if (total > LIMIT) throw Error('存档较多，请分别导出');
  const id = key.slice(5), meta = await dbGet('save-meta:' + id);
  saves.push({id: key, system: systemForId(id), name: current?.id === id ? current.name : meta?.name,
   updatedAt: meta?.updatedAt, data: encodeSave(bytes)});
 }
 const layouts = new Map(await dbEntries('layout:'));
 const profiles = [], defaults = {};
 for (const [key, value] of layouts) {
  const id = key.slice(7);
  if (GAME_ID.test(id)) profiles.push({id, layout: value});
 }
 for (const system of Object.keys(SYSTEMS)) {
  if (system !== 'nds' && layouts.has(defaultLayoutKey(system))) defaults[system] = layouts.get(defaultLayoutKey(system));
 }
 if (saves.length > 1000 || profiles.length > 1000) throw Error('本机数据过多，请分别导出');
 // NDS-only exports remain readable by the previous app.
 const multiple = Object.keys(defaults).length || profiles.some(p => p.layout.system) || saves.some(s => s.system !== 'nds');
 return {app: 'Web NDS backup', version: multiple ? 3 : 2, savedAt: new Date().toISOString(),
  layout, profiles, saves, ...(multiple ? {defaults} : {})};
}

export function installDataManager({$,getLayout,applyLayout,validateLayout,readCurrent,download,notify,canImport=()=>true,getRecovery=()=>null}){
 const size=n=>(n/1048576).toFixed(1)+' MB';
 async function refresh(){try{
  const [items,estimate,persistent]=await Promise.all([dbEntries('save:'),navigator.storage?.estimate?.(),navigator.storage?.persisted?.()]);
  $('#storageStatus').textContent=(estimate?'本机站点占用 '+size(estimate.usage||0)+' / 可用配额 '+size(estimate.quota||0)+'。 ':'')+(persistent===true?'持久存储已获准。':persistent===false?'尚未获得持久存储保护，请定期导出。':'浏览器未提供持久存储状态。');
  const list=$('#saveList');list.replaceChildren();
  for (const [key, bytes] of items) {
   const id = key.slice(5), meta = await dbGet('save-meta:' + id);
   const row = document.createElement('div'), label = document.createElement('span'), button = document.createElement('button');
   row.className = 'row';
   label.textContent = (meta?.name || '未命名存档 ' + id.slice(0, 12)) + ' · ' + size(bytes.length);
   button.textContent = '导出 ' + SYSTEMS[systemForId(id)].saveExt;
   button.onclick = () => download(bytes, saveFilename(id, meta?.name));
   row.append(label, button);
   list.append(row);
  }
  if(!items.length){const label=document.createElement('p');label.textContent='尚无本地存档';list.append(label);}
  $('#recoveryLayout').hidden=!getRecovery();
 }catch(e){$('#storageStatus').textContent='无法读取本机数据：'+e.message;}}
 $('#refreshData').onclick=refresh;
 $('#persistData').onclick=async()=>{try{if(!navigator.storage?.persist){notify('当前浏览器未提供此功能，请导出备份');return;}await navigator.storage.persist();await refresh();}catch{notify('未能申请持久存储，请导出备份');}};
 $('#exportAll').onclick=async()=>{try{
  const current = await readCurrent();
  const text = JSON.stringify(await createBackup(await getLayout(), current));
  const bytes = new TextEncoder().encode(text);
  if(bytes.length>96000000)throw Error('备份文件过大，请分别导出');
  download(bytes,'Web-Arcade-backup.json','application/json');notify('已导出全部存档和布局，备份不含 ROM');
 }catch(e){notify(e.message||'备份失败');}};
 $('#importAll').onclick=()=>$('#backupFile').click();
 $('#backupFile').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{if(!canImport())throw Error('请等待游戏载入完成');if(file.size>96000000)throw Error('备份文件太大');const result=decodeBackup(JSON.parse(await file.text()),validateLayout);if(!canImport())throw Error('请等待当前操作完成');if(!confirm('将导入备份中的布局和存档，同名存档会被替换。当前游戏将停止，之后请重新载入。继续吗？'))return;await applyLayout(result.layout,result.entries);await refresh();notify('备份已导入，请重新载入游戏');}catch(err){notify(err.message||'导入失败');}};
 $('#recoveryLayout').onclick=()=>{const raw=getRecovery();if(raw)download(new TextEncoder().encode(raw),'Web-Arcade-layout-recovery.json','application/json');};
 return {refresh};
}
