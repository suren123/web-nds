// A missing platform identifies an existing Web NDS game. Keep its save keys
// and snapshot format independent of changes to the downloadable cores.
function retro(name, core, extensions, sizeMiB, saveExt='.srm') {
 return {name,core,extensions,saveExt,maxBytes:sizeMiB*1048576,snapshotFormat:'emulatorjs-4.2.3-'+core+'-v1'};
}

export const SYSTEMS={
 nds:{name:'NDS',core:'desmume',extensions:['nds'],saveExt:'.dsv',snapshotFormat:'desmume-wasm-dst12-v1',maxBytes:512*1048576},
 gba:retro('GBA','mgba',['gba'],64,'.sav'),
 gb:retro('GB','gambatte',['gb'],16,'.sav'),
 gbc:retro('GBC','gambatte',['gbc'],16,'.sav'),
 nes:retro('FC','fceumm',['nes'],16),
 snes:retro('SFC','snes9x',['sfc','smc'],32),
 md:retro('MD','genesis_plus_gx',['md','gen','smd'],32),
 psx:retro('PS1','pcsx_rearmed',['chd','pbp','exe'],800)
};
export const systemOf=game=>game?.system??'nds';
export const fileExtension=name=>/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
export function detectSystem(name){
 const ext=fileExtension(name);
 return Object.keys(SYSTEMS).find(id=>SYSTEMS[id].extensions.includes(ext))??null;
}
export const gameFileTypes=Object.values(SYSTEMS).flatMap(s=>s.extensions.map(ext=>'.'+ext)).join(',');

// Libretro RetroPad indices. Mega Drive uses the six-button pad order.
const retroPad={b:0,y:1,select:2,start:3,up:4,down:5,left:6,right:7,a:8,x:9,l:10,r:11,l2:12,r2:13};
const megaDrive={up:4,down:5,left:6,right:7,start:3,mode:2,a:1,b:0,c:8,x:10,y:9,z:11};
export function inputMap(system){return system==='md'?megaDrive:retroPad;}
