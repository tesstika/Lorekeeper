import {rollInstruction,rollText} from './dice.ts'
import {defaults,identity,modelKey,version,type State,type Chat,type Person,type Character} from './state.ts'
import {modes,type Model} from './capabilities.ts'
export function estimate(text:string){
 let latin=0,cyrillic=0,cjk=0,other=0
 for(const c of text)/\p{Script=Cyrillic}/u.test(c)?cyrillic++:/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(c)?cjk++:c.codePointAt(0)!>65535?other+=2:latin++
 return Math.ceil(latin/3.8+cyrillic/1.9+cjk/1.2+other)
}
export function personaBlock(p?:Person){
 if(!p)return ''
 const head=[p.title,p.pronouns?'('+p.pronouns+')':''].filter(Boolean).join(' ')
 return [head,p.description,p.appearance&&'Appearance: '+p.appearance,p.personality&&'Personality: '+p.personality,p.speechStyle&&'Speech: '+p.speechStyle,p.backstory&&'Backstory: '+p.backstory,p.notes&&'Notes: '+p.notes].filter(Boolean).join('\n')
}
export function characterTokens(c:Character){
 return estimate([c.name,c.tagline,c.description,c.backstory,c.personality,c.behavior,c.speechStyle,c.likes,c.dislikes,c.scenario,c.first_mes,...(c.alternate_greetings??[]),c.mes_example,c.system_prompt,c.post_history_instructions].filter(Boolean).join('\n'))
}
export type Message={role:string;content:string;images?:string[]}
export function normalizeSystemPlacement(messages:Message[]){
 const system=messages.filter(m=>m.role==='system').map(m=>m.content).join('\n\n')
 return system?[{role:'system',content:system},...messages.filter(m=>m.role!=='system')]:messages
}
export function normalizeTrailingAssistants(messages:Message[]){
 let i=messages.length
 while(i&&messages[i-1].role==='assistant')i--
 return i<messages.length-1?[...messages.slice(0,i),messages.at(-1)!]:messages
}
export {buildPrompt as prompt}
export function buildPrompt(s:State,c:Chat,m:Model){
 const char=s.characters.find(a=>a.id===c.character)!,persona=identity(s,c)
 const pText=personaBlock(persona)
 const charDesc=[char.description,char.backstory&&'Backstory: '+char.backstory].filter(Boolean).join('\n')
 const charPsyche=[char.personality,char.speechStyle&&'Speech: '+char.speechStyle,char.likes&&'Likes: '+char.likes,char.dislikes&&'Dislikes: '+char.dislikes].filter(Boolean).join('\n')
 const data:Record<string,string>={char:char.name,user:persona?.name||'User',persona:pText,personaDescription:pText,scenario:char.scenario||'',description:charDesc,personality:charPsyche,behavior:char.behavior||'',examples:char.mes_example||''}
 const expand=(v:string)=>v.replace(/\{\{(\w+)\}\}/g,(tag,k)=>data[k]??tag)
 const recent=c.messages.slice(-8).map(t=>version(t).text).join('\n').toLowerCase()
 const entries=char.original?.data?.character_book?.entries??[]
 const lore=Array.isArray(entries)?entries.filter(e=>e.enabled!==false&&(e.constant||e.keys?.some((k:string)=>recent.includes(k.toLowerCase())))).map(e=>e.content):[]
 const first:Message={role:'system',content:expand([expand(s.template),char.system_prompt,...lore].filter(Boolean).join('\n\n'))}
 const tail:Message[]=char.post_history_instructions?[{role:'system',content:expand(char.post_history_instructions)}]:[]
 return planContext(s,c,m,first,tail,expand)
}
export function planContext(s:State,c:Chat,m:Model,first:Message,tail:Message[],expand:(v:string)=>string){
 first={...first,content:first.content+"\n\n"+rollInstruction}
 const sample={...defaults,...s.presets.find(p=>p.id===c.preset)}
 sample.temperature=c.temperature??sample.temperature
 sample.maxTokens=Math.min(c.maxTokens??sample.maxTokens,m.maxCompletion??Infinity)
 const window=Math.min(c.context||m.contextLength,m.contextLength)
 const wanted=c.mode??s.mode,mode=modes(m).includes(wanted)?wanted:'auto'
 const budget=mode==='budget'?c.budget??1024:0
 const reserve=sample.maxTokens+budget
 const ratio=c.calibration?.model===modelKey(c)?c.calibration.ratio:1
 const cost=(x:Message)=>4+estimate(x.content)+(x.images?.length??0)*768
 const systemRaw=[first,...tail].reduce((n,x)=>n+cost(x),3)
 const system=Math.ceil(systemRaw*ratio)
 const included:Message[]=[]
 let historyRaw=0
 for(const turn of c.messages.slice().reverse()){
 const msg={role:turn.role,content:[expand(version(turn).text),...(version(turn).rolls??[]).map(rollText)].filter(Boolean).join('\n'),images:turn.images}
 const next=historyRaw+cost(msg)
 if(system+Math.ceil(next*ratio)+reserve>window)break
 included.unshift(msg);historyRaw=next
 }
 const history=Math.ceil(historyRaw*ratio)
 const messages=[first,...included,...tail]
 return {messages:m.provider==='Ollama'?normalizeTrailingAssistants(normalizeSystemPlacement(messages)):messages,
 system,history,reserve,available:Math.max(0,window-system-history-reserve),window,dropped:c.messages.length-included.length,raw:systemRaw+historyRaw,
 overflow:system+reserve>window||(!included.length&&!!c.messages.length),sample,mode,budget}
}
