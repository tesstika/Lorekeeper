export const providers=['OpenRouter','UnoRouter','Ollama'] as const
export type Provider=typeof providers[number]
export const efforts=['minimal','low','medium','high','xhigh','max'] as const
export type Mode=typeof efforts[number]|'off'|'on'|'auto'|'budget'
export interface Model {
 id:string; provider:Provider; contextLength:number; source:Provider|'override'|'estimated'|'registry'
 supportsThinking:boolean; supportsVision:boolean; supportedParameters:string[]
 thinkingControl:'binary'|'tiered'|'effort_and_budget'|'none'
 thinkingLevels:Mode[]; defaultThinking?:string|boolean; defaultContext?:number; maxCompletion?:number
 architecture?:string; capabilities?:string[]; architecturalMax?:number
}
export type Override=Partial<Pick<Model,'contextLength'|'supportsThinking'|'supportsVision'>>
const registry:Record<string,[number,boolean,boolean]>={
 'claude-sonnet-4.5':[200000,true,true],'claude-sonnet-4-5':[200000,true,true],
 'gpt-5':[400000,true,true],'gpt-4o':[128000,false,true],
 'gemini-2.5-flash':[1048576,true,true],'gemini-2.5-pro':[1048576,true,true],
 'deepseek-r1':[163840,true,false],'deepseek-chat':[65536,false,false],
 'qwen3-32b':[40960,true,false],'llama-3.3-70b-instruct':[131072,false,false]
}
const slug=(s:string)=>s.toLowerCase().split('/').pop()!.split(':')[0].replaceAll('_','-')
const positive=(n:unknown)=>Number.isSafeInteger(Number(n))&&Number(n)>0?Number(n):undefined
type Raw=Record<string,any>
export function routerModel(raw:Raw,provider:Provider='OpenRouter',cached:Model[]=[]):Model{
 const id=raw.id,uno=provider==='UnoRouter', base=uno?cached.find(m=>slug(m.id)===slug(id)):undefined
 const info=uno?registry[slug(id)]:undefined
 const top=raw.top_provider??{},context=positive(raw.context_length)??positive(raw.max_context_length), limit=positive(top.context_length)
 const reported=context&&limit?Math.min(context,limit):limit??context
 const supportedParameters:string[]=raw.supported_parameters??base?.supportedParameters??[]
 const supportsThinking=uno&&raw.supported_parameters==null?(raw.supports_thinking??base?.supportsThinking??info?.[1]??false):
 supportedParameters.some(s=>s==='reasoning'||s==='include_reasoning')
 const arch=raw.architecture
 return {id,provider,supportedParameters,supportsThinking,architecture:arch?.modality??(typeof arch==='string'?arch:base?.architecture),
 supportsVision:raw.supports_vision??arch?.input_modalities?.includes('image')??(arch?(arch.modality??String(arch)).includes('image'):base?.supportsVision??info?.[2]??false),
 contextLength:reported??base?.contextLength??info?.[0]??8192,source:reported?provider:base?.source??(info?'registry':'estimated'),
 maxCompletion:positive(top.max_completion_tokens)??base?.maxCompletion,
 thinkingControl:supportsThinking?'effort_and_budget':'none',thinkingLevels:supportsThinking?[...efforts]:[]}
}
export function ollamaModel(id:string,raw:Raw):Model{
 const capabilities:string[]=raw.capabilities??[], info=raw.model_info??{}, architecture=info['general.architecture']
 const architecturalMax=positive(info[architecture+'.context_length']??Object.entries(info).find(([key])=>key.endsWith('.context_length'))?.[1])
 const defaultContext=positive(typeof raw.parameters==='string'?raw.parameters.match(/(?:^|\s)num_ctx\s+(\d+)/)?.[1]:raw.parameters?.num_ctx)
 const values=raw.thinking?.values??[], supportsThinking=capabilities.includes('thinking')||values.length>0
 const levels:Mode[]=values.filter((v:unknown)=>typeof v==='string'&&[...efforts,'off','on'].includes(v))
 if(values.includes(false)&&!levels.includes('off'))levels.unshift('off')
 if(values.includes(true)&&!levels.includes('on'))levels.push('on')
 const tiered=levels.some(v=>v!=='off'&&v!=='on')
 return {id,provider:'Ollama',capabilities,architecture,architecturalMax,defaultContext,supportedParameters:[],
 contextLength:architecturalMax??defaultContext??8192,source:architecturalMax||defaultContext?'Ollama':'estimated',
 supportsThinking,supportsVision:capabilities.includes('vision'),defaultThinking:raw.thinking?.default,
 thinkingControl:supportsThinking?tiered?'tiered':'binary':'none',
 thinkingLevels:supportsThinking?levels.length?levels:['off','on']:[]}
}
export function overrideModel(m:Model,o:Override={}):Model{
 const t=o.supportsThinking??m.supportsThinking
 const ctx=positive(o.contextLength)
 return {...m,supportsThinking:t,supportsVision:o.supportsVision??m.supportsVision,
 contextLength:ctx?Math.min(ctx,m.architecturalMax??ctx):m.contextLength,source:ctx?'override':m.source,
 thinkingControl:!t?'none':m.supportsThinking?m.thinkingControl:m.provider==='Ollama'?'binary':'effort_and_budget',
 thinkingLevels:!t?[]:m.supportsThinking?m.thinkingLevels:m.provider==='Ollama'?['off','on']:[...efforts]}
}
export function modes(m:Model):Mode[]{return !m.supportsThinking?['auto']:m.thinkingControl==='effort_and_budget'?['auto','off',...m.thinkingLevels,'budget']:['auto',...m.thinkingLevels]}
export function thinkingWire(m:Model,mode:Mode,budget:number){
 if(mode==='auto'||!modes(m).includes(mode))return {}
 if(m.provider==='Ollama')return {think:mode==='on'?true:mode==='off'?false:mode}
 return {reasoning:mode==='off'?{enabled:false}:mode==='budget'?{max_tokens:budget}:{effort:mode}}
}
export function resolveInstalledOllamaTag(tag:string,tags:string[]){
 return tags.find(t=>t===tag)??tags.find(t=>t.replace(/:latest$/,'')===tag.replace(/:latest$/,''))??tags.find(t=>t.startsWith(tag+':'))??tag
}
