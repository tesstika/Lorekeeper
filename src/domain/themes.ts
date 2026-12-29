export const themeIds=['obsidian','grimoire','moss','velvet','abyssal'] as const
export type Theme=typeof themeIds[number]
export interface ThemeMeta {
 id:Theme
 swatches:[string,string,string]
}
export const themeCatalog:Record<Theme,ThemeMeta>={
 obsidian:{id:'obsidian',swatches:['#151219','#e3c3ff','#e5c890']},
 grimoire:{id:'grimoire',swatches:['#14110f','#e5c17b','#c98852']},
 moss:{id:'moss',swatches:['#0f1513','#8ee3b8','#dec78e']},
 velvet:{id:'velvet',swatches:['#161013','#ff9eb8','#e5be8a']},
 abyssal:{id:'abyssal',swatches:['#0d141a','#9bdfee','#e6d5ad']}
}
export const isTheme=(v:unknown):v is Theme=>typeof v==='string'&&(themeIds as readonly string[]).includes(v)
