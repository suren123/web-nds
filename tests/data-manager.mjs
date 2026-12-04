import assert from 'node:assert/strict';
import {DEFAULT,clone,validState} from '../dist/layout.mjs';
import {decodeBackup,encodeSave} from '../dist/data-manager.mjs';
const bytes=new Uint8Array(20000).map((_,i)=>i%256),id='save:sha256-'+'a'.repeat(64)+'-1024';
const bundle={app:'Web NDS backup',version:1,layout:clone(DEFAULT),saves:[{id,name:'test.nds',data:encodeSave(bytes)}]};
const result=decodeBackup(JSON.parse(JSON.stringify(bundle)),validState);assert.deepEqual(result.layout,DEFAULT);assert.deepEqual(result.entries[0],[id,bytes]);assert.equal(result.entries[1][1].name,'test.nds');
const duplicate=structuredClone(bundle);duplicate.saves.push(duplicate.saves[0]);assert.throws(()=>decodeBackup(duplicate,validState));
for(const data of ['!BAD','A=AA','AA']){const bad=structuredClone(bundle);bad.saves[0].data=data;assert.throws(()=>decodeBackup(bad,validState));}
const bad=structuredClone(bundle);bad.saves[0].id='recent';assert.throws(()=>decodeBackup(bad,validState));

const gameId=id.slice(5);
const profile=clone(DEFAULT);
profile.dpad.x=130;
const versionTwo={...bundle,version:2,profiles:[{id:gameId,layout:profile}]};
const restored=decodeBackup(JSON.parse(JSON.stringify(versionTwo)),validState);
assert.deepEqual(restored.entries.find(([key])=>key==='layout:default')?.[1],DEFAULT);
assert.deepEqual(restored.entries.find(([key])=>key==='layout:'+gameId)?.[1],profile);
assert.equal(result.entries.some(([key])=>key==='layout:'+gameId),false);
assert.throws(()=>decodeBackup({...versionTwo,profiles:[versionTwo.profiles[0],versionTwo.profiles[0]]},validState));
assert.throws(()=>decodeBackup({...versionTwo,profiles:[{id:'default',layout:DEFAULT}]},validState));
assert.throws(()=>decodeBackup({...versionTwo,profiles:[{id:gameId,layout:{}}]},validState));
console.log('PASS backup: v1 compatibility, v2 layout/save round trip, invalid payloads and duplicate IDs rejected before writing');
