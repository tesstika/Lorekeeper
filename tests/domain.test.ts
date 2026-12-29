import {dice, percentile, parseRoll} from '../src/domain/dice'
import {dieFaces} from '../src/motion/diceGeometry'
import {roll,rollStream} from '../server/dice'
import {groupPrompt,type Seat,type GroupMessage} from '../src/domain/groupPrompt'
import {describe,it,expect} from 'vitest'
import {ollamaModel,routerModel,overrideModel,modes,thinkingWire,resolveInstalledOllamaTag,efforts} from '../src/domain/capabilities'
import {estimate,prompt,personaBlock,characterTokens,normalizeSystemPlacement,normalizeTrailingAssistants} from '../src/domain/context'
import {identity,modelKey} from '../src/domain/state'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {isTheme,themeIds,themeCatalog} from '../src/domain/themes'
import {seed,starter} from '../server/seed'
import {payload} from '../server/providers'
import {consume,ThinkSplit} from '../server/stream'
import {labels,messageCount,modelCount,defaultPersonaLabel} from '../src/i18n'
import {parseOllamaReference} from '../src/domain/ollamaRef'

it('locks group identity, preserves speaker roles, and accounts for cast, lore and thinking tokens',()=>{
 const s=seed(),card=s.characters[0],chat={...s.chats[0],mode:'budget' as const,budget:512}
 const base={title:'Guide',pronouns:'she/her',appearance:'ink',avatar:''}
 const members:Seat[]=[
 {...base,id:'a',kind:'ai',role:'ai',name:card.name,note:'Hide the key'},
 {...base,id:'b',kind:'human',role:'host',name:'Mira',description:'Navigator',speechStyle:'Plain speech',notes:'A brass coin'},
 {...base,id:'c',kind:'ai',role:'ai',name:'Kael Thorn'}]
 card.original={data:{character_book:{entries:[{keys:['chart'],content:'Lost city'}]}}}
 const messages:GroupMessage[]=members.map(p=>({memberId:p.id,id:p.id,senderName:p.name,senderKind:p.kind,
 senderAvatar:'',text:'chart',thought:'private',model:'',reasoningHidden:false,createdAt:0}))
 const room={scenario:'Cross the bridge',members,messages}
 const plan=groupPrompt(s,chat,starter,room,members[0],card)
 const body=plan.messages[0].content
 for(const part of ['Cross the bridge','Active scene cast','she/her','ink','Description: Navigator','Speech: Plain speech','Notes: A brass coin','Hide the key','Lost city',
 'You are exclusively Seren Vale','Never speak or act for other participants (Mira, Kael Thorn)',card.speechStyle!])expect(body).toContain(part)
 expect(plan.messages.slice(1).map(m=>[m.role,m.content])).toEqual([
 ['assistant','[Seren Vale]: chart'],['user','[Mira]: chart'],['user','[Kael Thorn]: chart']])
 expect(plan.reserve).toBe(2560)
 expect(plan.system+plan.history+plan.reserve+plan.available).toBe(plan.window)
 const tight=groupPrompt(s,chat,{...starter,contextLength:plan.system+plan.reserve+plan.history-1},room,members[0],card)
 expect(tight.dropped).toBe(1)
 expect(groupPrompt(s,chat,{...starter,contextLength:100},room,members[0],card).overflow).toBe(true)
})
it.each([
 ['https://ollama.com/library/qwen3:8b/tags?test#hash','qwen3:8b'],
 ['ollama.com/library/llama3.2/blobs/123','llama3.2'],
 ['https://ollama.com/huihui_ai/qwen3-abliterated:8b','huihui_ai/qwen3-abliterated:8b'],
 ['https://huggingface.co/mofosyne/TinyLLama-v0-5M-F16-llamafile','hf.co/mofosyne/TinyLLama-v0-5M-F16-llamafile'],
 ['huggingface.co/bartowski/Qwen_Qwen3-8B-GGUF/tree/main','hf.co/bartowski/Qwen_Qwen3-8B-GGUF'],
 ['https://huggingface.co/unsloth/Qwen3-8B-GGUF/blob/main/Qwen3-8B-Q4_K_M.gguf','hf.co/unsloth/Qwen3-8B-GGUF:Q4_K_M'],
 ['hf.co/u/r/resolve/dev/sub/model.iq4_xs.GGUF?download=true','hf.co/u/r:IQ4_XS'],
 ['hf.co/u/r/blob/main/model.gguf','hf.co/u/r'],
 ['ollama run llama3.2','llama3.2'],
 ['  ollama pull "qwen3:8b"  ','qwen3:8b'],
 ['qwen3:8b','qwen3:8b'],
 ['hf.co/user/repo:Q4_K_M','hf.co/user/repo:Q4_K_M']
])('resolves %s for Ollama',(input,tag)=>expect(parseOllamaReference(input)).toBe(tag))
it.each(['Q5_K_M','Q8_0','Q6_K','F16','BF16'])('recognizes %s in GGUF files',quant=>{
 expect(parseOllamaReference('hf.co/u/r/blob/main/model-'+quant.toLowerCase()+'-00001-of-00002.gguf')).toBe('hf.co/u/r:'+quant)
})
it('formats chronicle message counts',()=>{
 expect(messageCount(1,'en')).toBe('1 message')
 expect(messageCount(2,'en')).toBe('2 messages')
 expect(messageCount(1,'ru')).toBe('Сообщений: 1')
})
describe('OpenRouter',()=>{
 it.each(['reasoning','include_reasoning'])('reads %s and stricter limits',parameter=>{
 const m=routerModel({id:'m',supported_parameters:[parameter],context_length:8192,top_provider:{context_length:4096,max_completion_tokens:222}})
 expect(m).toMatchObject({contextLength:4096,supportsThinking:true,maxCompletion:222,thinkingLevels:efforts})
 expect(thinkingWire(m,'budget',320)).toEqual({reasoning:{max_tokens:320}})
 expect(thinkingWire(m,'off',0)).toEqual({reasoning:{enabled:false}})
 expect(thinkingWire(m,'auto',0)).toEqual({})
 })
 it.each(efforts)('sends %s',mode=>expect(thinkingWire(starter,mode,0)).toEqual({reasoning:{effort:mode}}))
 it('never infers from name',()=>expect(thinkingWire(routerModel({id:'thinking-deepseek-r1'}),'high',0)).toEqual({}))
})
describe('Ollama',()=>{
 it('reads architecture and binary capability',()=>{
 const m=ollamaModel('q',{model_info:{'general.architecture':'a','b.context_length':5,'a.context_length':8192},parameters:'top_k 40\nnum_ctx 4096',capabilities:['vision','tools','completion','thinking'],thinking:{values:[false,true],default:false}})
 expect(m).toMatchObject({contextLength:8192,defaultContext:4096,supportsVision:true,defaultThinking:false,thinkingControl:'binary'})
 expect(modes(m)).toEqual(['auto','off','on'])
 expect(thinkingWire(m,'on',0)).toEqual({think:true})
 expect(thinkingWire(m,'off',0)).toEqual({think:false})
 expect(thinkingWire(m,'auto',0)).toEqual({})
 expect(overrideModel(m,{contextLength:9000}).contextLength).toBe(8192)
 })
 it('respects exact tier list and native options',()=>{
 const m=ollamaModel('o',{parameters:{num_ctx:4096},thinking:{values:['low','medium','high','max']}})
 const s=seed(),c=s.chats[0];c.mode='max';c.context=60000
 expect(modes(m)).toEqual(['auto','low','medium','high','max'])
 expect(thinkingWire(m,'off',0)).toEqual({})
 expect(payload(m,prompt(s,c,m),[])).toMatchObject({think:'max',options:{num_ctx:4096}})
 expect(ollamaModel('unknown',{}).contextLength).toBeGreaterThan(0)
 })
 it('moves trailing system and preserves final assistant',()=>{
 const msgs=['system','assistant','assistant','system'].map((role,i)=>({role,content:String(i)}))
 expect(normalizeTrailingAssistants(normalizeSystemPlacement(msgs))).toEqual([{role:'system',content:'0\n\n3'},msgs[2]])
 expect(resolveInstalledOllamaTag('a',['ab:2','a:Q4_K_M'])).toBe('a:Q4_K_M')
 expect(resolveInstalledOllamaTag('q:latest',['q'])).toBe('q')
 })
})
describe('UnoRouter',()=>{
 it('prefers reported values, then slug metadata and registry',()=>{
 const m=routerModel({id:'Claude-Sonnet-4.5:free'},'UnoRouter',[starter])
 expect(m).toMatchObject({contextLength:200000,supportsVision:true,supportsThinking:true})
 const r=routerModel({id:'foo/gpt-4o'},'UnoRouter')
 expect(r).toMatchObject({contextLength:128000,supportsVision:true,supportsThinking:false})
 expect(overrideModel(r,{contextLength:4000,supportsVision:false,supportsThinking:true})).toMatchObject({source:'override',contextLength:4000,supportsVision:false,supportsThinking:true})
 expect(routerModel({id:'gpt-4o',architecture:{input_modalities:['text']},max_context_length:1024,supported_parameters:['reasoning']},'UnoRouter')).toMatchObject({contextLength:1024,supportsVision:false,supportsThinking:true})
 })
})
describe('streaming',()=>{
 it('keeps all tag splits out of prose',()=>{
 const raw='hello<think>secret</think>world<think>unfinished'
 for(let i=0;i<raw.length;i++){
 const out:Record<string,string>={delta:'',thought_delta:''}
 const s=new ThinkSplit((k,d)=>out[k]+=d)
 s.push(raw.slice(0,i));s.push(raw.slice(i));s.push('',true)
 expect(out).toEqual({delta:'helloworld',thought_delta:'secretunfinished'})
 }
 })
 it('handles fragmented SSE, UTF-8, detail and reasoning fields',async()=>{
 const deltas=[{reasoning:'a'},{reasoning_content:'b'},{reasoning_details:[{text:'c'},{summary:'d'}]},{content:'<th'},{content:'ink>私</think>Я'}]
 const bytes=new TextEncoder().encode(deltas.map(delta=>'data: '+JSON.stringify({choices:[{delta}]})+'\r\n\r\n').join('')+'data: [DONE]\n')
 const out:Record<string,string>={delta:'',thought_delta:''}
 await consume(new Response(new ReadableStream({start(c){for(const b of bytes)c.enqueue(Uint8Array.of(b));c.close()}})),(k,d)=>out[k]+=d)
 expect(out).toEqual({delta:'Я',thought_delta:'abcd私'})
 })
 it('parses native NDJSON and final token counts',async()=>{
 const events:any[]=[]
 await consume(new Response('{"message":{"thinking":"why","content":"hello"}}\n{"prompt_eval_count":17,"done":true}'),(k,v)=>events.push([k,v]))
 expect(events).toEqual([['thought_delta','why'],['delta','hello'],['usage',{promptTokens:17}]])
 })
})
describe('context',()=>{
 it('weights scripts',()=>{
 expect(estimate('a'.repeat(38))).toBeCloseTo(10,0)
 expect(estimate('я'.repeat(19))).toBeCloseTo(10,0)
 expect(estimate('文'.repeat(12))).toBeCloseTo(10,0)
 })
 it('accounts for lore, trailing instructions, reserve, usage calibration and truncation',()=>{
 const s=seed(),c=s.chats[0]
 s.characters[0].original={data:{character_book:{entries:[{keys:['chart'],content:'map lore'}]}}}
 s.characters[0].post_history_instructions='Keep going.'
 c.mode='budget';c.budget=400;c.context=4096
 c.calibration={ratio:1.2,model:modelKey(c),promptTokens:220}
 c.messages.unshift({id:'long',role:'user',text:'古'.repeat(5000)})
 const p=prompt(s,c,starter)
 expect(p.reserve).toBe(2448);expect(p.dropped).toBe(1)
 expect(p.system+p.history+p.reserve+p.available).toBe(p.window)
 expect(p.messages[0].content).toContain('map lore')
 expect(p.messages.at(-1)?.content).toBe('Keep going.')
 expect(p.system+p.history).toBeGreaterThan(p.raw)
 })
 it('explicit no persona wins',()=>{
 const s=seed(),c=s.chats[0]
 expect(identity(s,c)?.id).toBe(s.defaultPersona)
 c.personaNone=true;expect(identity(s,c)).toBeUndefined()
 expect(prompt(s,c,starter).messages[0].content).not.toContain('wandering cartographer')
 })
 it('formats rich persona fields into prompt and builds Default (<Name>) label',()=>{
 const s=seed(),c=s.chats[0]
 const block=personaBlock(s.personas[0])
 expect(block).toContain('Wandering Cartographer (she/her)')
 expect(block).toContain('Appearance:')
 expect(block).toContain('Backstory:')
 expect(block).toContain('Notes:')
 s.template='{{user}} -> {{personaDescription}}'
 expect(prompt(s,c,starter).messages[0].content).toContain('cracked astrolabe')
 expect(defaultPersonaLabel(s.personas,s.defaultPersona,k=>labels.en[k])).toBe('Mira (default)')
 expect(defaultPersonaLabel(s.personas,s.defaultPersona,k=>labels.ru[k])).toBe('Mira (по умолч.)')
 expect(defaultPersonaLabel(s.personas,'',k=>labels.en[k])).toBe('None (default)')
 expect(defaultPersonaLabel(s.personas,'',k=>labels.ru[k])).toBe('Нет (по умолч.)')
 expect(characterTokens(s.characters[0])).toBeGreaterThan(20)
 expect(themeIds).toHaveLength(5)
 expect(isTheme('grimoire')).toBe(true)
 expect(isTheme('light')).toBe(false)
 })
})
it('EN and RU keys are identical and populated',()=>{
 expect(Object.keys(labels.en)).toEqual(Object.keys(labels.ru))
 for(const lang of Object.values(labels))for(const value of Object.values(lang))expect(value.trim().length).toBeGreaterThan(0)
 expect(modelCount(0,'en')).toBe('0 models')
 expect(modelCount(1,'en')).toBe('1 model')
 expect(modelCount(5,'en')).toBe('5 models')
 expect(modelCount(0,'ru')).toBe('0 моделей')
 expect(modelCount(1,'ru')).toBe('1 модель')
 expect(modelCount(2,'ru')).toBe('2 модели')
 expect(modelCount(5,'ru')).toBe('5 моделей')
 expect(modelCount(11,'ru')).toBe('11 моделей')
 expect(modelCount(21,'ru')).toBe('21 модель')
})

it.each(themeIds)('applies %s before the app loads with matching browser chrome',id=>{
 const root={dataset:{},style:{}}
 const meta:Record<string,string>={}
 const document={documentElement:root,querySelector:()=>({setAttribute:(k:string,v:string)=>{meta[k]=v}})}
 const localStorage={getItem:(key:string)=>key==='lorekeeper:theme'?id:null}
 runInNewContext(readFileSync('public/theme.js','utf8'),{localStorage,document})
 const background=themeCatalog[id].swatches[0]
 expect(root).toEqual({dataset:{theme:id},style:{background}})
 expect(meta.content).toBe(background)
})

it.each(dice)('rolls %s within bounds and orients each numbered face upright',die=>{
 for(const modifier of [-20,0,20]){
  const r=roll({die,label:'Luck',modifier})
  expect(r.value).toBeGreaterThanOrEqual(1)
  expect(r.value).toBeLessThanOrEqual(Number(die.slice(1)))
  expect(r.total).toBe(r.value+modifier)
 }
 for(const side of die==='d100'?[0,1]:[0]){
  const faces=dieFaces(die,side)
  expect(faces.length).toBe(die==='d100'?10:Number(die.slice(1)))
  expect(new Set(faces.map(f=>f.label)).size).toBe(faces.length)
  for(const {normal,up,corners,landing} of faces){
    expect(normal.applyQuaternion(landing).z).toBeCloseTo(1,6)
    expect(up.applyQuaternion(landing).y).toBeCloseTo(1,6)
    const depths=corners.map(c=>c.point.clone().applyQuaternion(landing).z)
    expect(Math.max(...depths)-Math.min(...depths)).toBeLessThan(.00001)
  }
 }
})
it('decomposes every percentile including double zero',()=>{
 for(let value=1;value<=100;value++){
   const [tens,ones]=percentile(value)
   expect(tens).toMatch(/^\d0$/)
   expect(ones).toMatch(/^\d$/)
   expect(Number(tens)+Number(ones)||100).toBe(value)
 }
 expect(percentile(100)).toEqual(['00','0'])
})
it('filters split tags before streaming and only rolls public valid requests',()=>{
 expect(parseRoll('[[roll:d100+5 | Perception]]')).toEqual({die:'d100',modifier:5,label:'Perception'})
 for(const tag of ['[[roll:d3]]','[[roll:d4-21]]','[[roll:d8+21]]'])expect(parseRoll(tag)).toBeUndefined()
 const events:[string,unknown][]=[]
 const stream=rollStream((type,data)=>events.push([type,data]))
 for(const c of 'Look [here]. [[roll:d20-2 | Удача]] Done.[[roll:d0]]')stream.emit('delta',c)
 stream.emit('thought_delta','[[roll:d6]]')
 stream.finish()
 expect(events.filter(([k])=>k==='roll')).toEqual([['roll',expect.objectContaining({die:'d20',modifier:-2,label:'Удача'})]])
 expect(events.filter(([k])=>k==='delta').map(([,v])=>v).join('')).toBe('Look [here].  Done.')
})

it('excludes remote participants, histories, images and lore triggers even with a mixed group snapshot',()=>{
 const s=seed(),card=s.characters[0],chat=s.chats[0]
 const actor:Seat={id:'a',kind:'ai',role:'ai',roomId:'a',name:card.name,avatar:'',appearance:'',title:'',pronouns:''}
 const rooms=['a','b'].map((id,i)=>({
  id,lobbyId:'l',isDefault:i===0,dormant:false,createdAt:0,updatedAt:0,messageCount:1,
  name:i?'Kitchen':'Hall',description:i?'Hidden oven':'Tall pillars'
 }))
 const members:Seat[]=[actor,{...actor,id:'b',kind:'human',role:'guest',roomId:'b',name:'Remote guest'}]
 const messages:GroupMessage[]=members.map((p,i)=>({
  id:p.id,memberId:p.id,roomId:p.roomId,senderName:p.name,senderKind:p.kind,senderAvatar:'',createdAt:i,
  text:i?'marmalade':'marble',images:i?['private.webp']:[],model:'',thought:'',reasoningHidden:false
 }))
 card.original={data:{character_book:{entries:[{keys:['marmalade'],content:'Lost recipe'}]}}}
 const plan=groupPrompt(s,chat,starter,{scenario:'Dinner',rooms,members,messages},actor,card)
 const body=JSON.stringify(plan.messages)
 for(const visible of ['Dinner','Kitchen','Hall','Tall pillars','marble'])expect(body).toContain(visible)
 expect(body).not.toMatch(/Remote guest|Hidden oven|marmalade|private.webp|Lost recipe/)
})
