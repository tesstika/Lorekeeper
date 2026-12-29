export const themeIds=['obsidian','grimoire','moss','velvet','abyssal'] as const
export type Theme=typeof themeIds[number]
export interface ThemeMeta {
 id:Theme
 swatches:[string,string,string]
 dust:number; altDust:number; glowA:number; glowB:number
 voidHex:string
}
export const themeCatalog:Record<Theme,ThemeMeta>={
 obsidian:{id:'obsidian',swatches:['#151219','#e3c3ff','#d4c4af'],dust:0xffbd73,altDust:0xcfafff,glowA:0xb066ff,glowB:0xff963f,voidHex:'#151219'},
 grimoire:{id:'grimoire',swatches:['#14110f','#e5c17b','#c7a8ff'],dust:0xf2cf88,altDust:0xc7a8ff,glowA:0xd9a84e,glowB:0x9b7be0,voidHex:'#14110f'},
 moss:{id:'moss',swatches:['#0f1513','#8ee3b8','#d6d2c4'],dust:0x8ee3b8,altDust:0xdec78e,glowA:0x3fb885,glowB:0xc2aa6e,voidHex:'#0f1513'},
 velvet:{id:'velvet',swatches:['#161013','#ff9eb8','#dfd0c3'],dust:0xff9eb8,altDust:0xe5be8a,glowA:0xd95b80,glowB:0xd49a5c,voidHex:'#161013'},
 abyssal:{id:'abyssal',swatches:['#101218','#9bc9ff','#d4d8e8'],dust:0x9bc9ff,altDust:0xd5b4ff,glowA:0x4b8ef5,glowB:0x9b7be0,voidHex:'#101218'}
}
export const isTheme=(v:unknown):v is Theme=>typeof v==='string'&&(themeIds as readonly string[]).includes(v)
