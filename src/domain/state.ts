import type {Mode,Provider,Override,Model} from './capabilities.ts'
import type {Theme} from './themes.ts'
export const createId=()=> Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
export interface Person {
 id:string;name:string;description:string;avatar?:string
 title?:string;pronouns?:string;appearance?:string;personality?:string;speechStyle?:string;backstory?:string;notes?:string
}
export interface Character extends Person {
 tagline?:string;tags?:string[];behavior?:string;likes?:string;dislikes?:string
 scenario?:string;mes_example?:string;first_mes?:string;alternate_greetings?:string[]
 system_prompt?:string;post_history_instructions?:string;original?:Record<string,any>
}
export interface Version {text:string;thought?:string;seconds?:number;reasoningHidden?:boolean}
export interface Turn extends Version {id:string;role:'assistant'|'user'|'system';images?:string[];variants?:Version[];index?:number}
export interface Sampling {temperature:number;maxTokens:number;topP:number;topK:number;frequency:number;presence:number;repeat:number;stop:string}
export interface Preset extends Sampling {id:string;name:string}
export const defaults:Sampling={temperature:0.85,maxTokens:2048,topP:.95,topK:40,frequency:0,presence:0,repeat:1.05,stop:''}
export interface Chat {id:string;character:string;title:string;archived?:boolean;persona?:string;personaNone?:boolean;provider:Provider;model:string;preset?:string;context?:number;temperature?:number;maxTokens?:number;mode?:Mode;budget?:number;stepped?:boolean;messages:Turn[];calibration?:{model:string;ratio:number;promptTokens:number}}
export const ambience=['embers','constellation','nebula','still'] as const
export interface State {allowGuestSolo?:boolean;characters:Character[]; personas:Person[];presets:Preset[];chats:Chat[];current:string;defaultPersona:string;language:'en'|'ru';theme?:Theme;ambience:typeof ambience[number];intensity:number;scale:number;ctrl:boolean;mode:Mode;helper:string;caption:boolean;captionPrompt:string;template:string;overrides:Record<string,Override>}
export type Catalog=Record<Provider,Model[]>
export const identity=(s:State,c:Chat)=>c.personaNone?undefined:s.personas.find(p=>p.id===(c.persona||s.defaultPersona))
export const modelKey=(c:Chat)=>c.provider+'/'+c.model
export const version=(t:Turn):Version=>t.variants?.[t.index??0]??t
