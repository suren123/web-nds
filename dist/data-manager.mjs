import {dbEntries, dbGet} from './storage.mjs?v=0.0.1-pwa16';
import {DEFAULT_LAYOUT_KEY, GAME_ID} from './library.mjs?v=0.0.1-pwa16';
const LIMIT=67108864;
export function encodeSave(bytes){let text='';for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(text);}
export function decodeBackup(raw,validateLayout){
 if(raw?.app!=='Web NDS backup'||![1,2].includes(raw.version)||!Array.isArray(raw.saves)||raw.saves.length>1000)throw Error('不是有效的本机备份文件');
 const layout=validateLayout(raw.layout),entries=[],seen=new Set();let total=0;
 for(const record of raw.saves){if(typeof record.id!=='string'||!/^save:(?:sha256-)?[a-f0-9]{64}-\d+$/.test(record.id)||seen.has(record.id)||typeof record.data!=='string'||record.data.length>22369624||!/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(record.data))throw Error('备份中的存档数据无效');seen.add(record.id);const bytes=Uint8Array.from(atob(record.data),c=>c.charCodeAt(0));total+=bytes.length;if(bytes.length<1||bytes.length>16777216||total>LIMIT)throw Error('存档备份过大');entries.push([record.id,bytes],['save-meta:'+record.id.slice(5),{name:typeof record.name==='string'?record.name.slice(0,255):'未命名游戏',updatedAt:record.updatedAt||null}]);}
 entries.push([DEFAULT_LAYOUT_KEY, layout]);
 if(raw.version===2){
  if(!Array.isArray(raw.profiles)||raw.profiles.length>1000)throw Error('备份中的游戏布局数据无效');
  const ids = new Set();
  for(const profile of raw.profiles){
   if(typeof profile?.id!=='string'||!GAME_ID.test(profile.id)||ids.has(profile.id))throw Error('备份中的游戏布局标识无效或重复');
   ids.add(profile.id);
   entries.push(['layout:'+profile.id, validateLayout(profile.layout)]);
  }
 }
 return {layout,entries};
}
export function installDataManager({$,getLayout,applyLayout,validateLayout,readCurrent,download,notify,canImport=()=>true,getRecovery=()=>null}){
 const size=n=>(n/1048576).toFixed(1)+' MB';
 async function refresh(){try{
  const [items,estimate,persistent]=await Promise.all([dbEntries('save:'),navigator.storage?.estimate?.(),navigator.storage?.persisted?.()]);
  $('#storageStatus').textContent=(estimate?'本机站点占用 '+size(estimate.usage||0)+' / 可用配额 '+size(estimate.quota||0)+'。 ':'')+(persistent===true?'持久存储已获准。':persistent===false?'尚未获得持久存储保护，请定期导出。':'浏览器未提供持久存储状态。');
  const list=$('#saveList');list.replaceChildren();
  for(const [key,bytes] of items){const meta=await dbGet('save-meta:'+key.slice(5)),row=document.createElement('div'),label=document.createElement('span'),button=document.createElement('button');row.className='row';label.textContent=(meta?.name||'未命名存档 '+key.slice(5,17))+' · '+size(bytes.length);button.textContent='导出 .dsv';button.onclick=()=>download(bytes,(meta?.name||'NDS-save').replace(/\.nds$/i,'')+'.dsv');row.append(label,button);list.append(row);}
  if(!items.length){const label=document.createElement('p');label.textContent='尚无本地存档';list.append(label);}
  $('#recoveryLayout').hidden=!getRecovery();
 }catch(e){$('#storageStatus').textContent='无法读取本机数据：'+e.message;}}
 $('#refreshData').onclick=refresh;
 $('#persistData').onclick=async()=>{try{if(!navigator.storage?.persist){notify('当前浏览器未提供此功能，请导出备份');return;}await navigator.storage.persist();await refresh();}catch{notify('未能申请持久存储，请导出备份');}};
 $('#exportAll').onclick=async()=>{try{
  const current=await readCurrent(),items=await dbEntries('save:'),map=new Map(items);if(current?.bytes?.length)map.set('save:'+current.id,current.bytes);
  const saves=[];let total=0;for(const [key,bytes]of map){total+=bytes.length;if(total>LIMIT)throw Error('存档较多，请分别导出');const meta=await dbGet('save-meta:'+key.slice(5));saves.push({id:key,name:current?.id===key.slice(5)?current.name:meta?.name,updatedAt:meta?.updatedAt,data:encodeSave(bytes)});}
  const layouts = await dbEntries('layout:');
  const profiles = layouts
   .map(([key, layout]) => ({id: key.slice(7), layout}))
   .filter(profile => GAME_ID.test(profile.id));
  if(saves.length>1000||profiles.length>1000)throw Error('本机数据过多，请分别导出');
  const text=JSON.stringify({app:'Web NDS backup',version:2,savedAt:new Date().toISOString(),layout:await getLayout(),profiles,saves});
  const bytes = new TextEncoder().encode(text);
  if(bytes.length>96000000)throw Error('备份文件过大，请分别导出');
  download(bytes,'Web-NDS-backup.json','application/json');notify('已导出全部存档和布局，备份不含 ROM');
 }catch(e){notify(e.message||'备份失败');}};
 $('#importAll').onclick=()=>$('#backupFile').click();
 $('#backupFile').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;try{if(!canImport())throw Error('请等待游戏载入完成');if(file.size>96000000)throw Error('备份文件太大');const result=decodeBackup(JSON.parse(await file.text()),validateLayout);if(!canImport())throw Error('请等待当前操作完成');if(!confirm('将导入备份中的布局和存档，同名存档会被替换。当前游戏将停止，之后请重新载入。继续吗？'))return;await applyLayout(result.layout,result.entries);await refresh();notify('备份已导入，请重新载入游戏');}catch(err){notify(err.message||'导入失败');}};
 $('#recoveryLayout').onclick=()=>{const raw=getRecovery();if(raw)download(new TextEncoder().encode(raw),'Web-NDS-layout-recovery.json','application/json');};
 return {refresh};
}
