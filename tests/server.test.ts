import {describe,it,expect,afterEach,vi} from 'vitest'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import sharp from 'sharp'
import {card,embedCard,readCard} from '../server/cards'
import {Storage,open,seal} from '../server/storage'
import {appFor} from '../server/main'
import {ollamaModel} from '../src/domain/capabilities'
import {generate,refresh} from '../server/providers'
import {labels} from '../src/i18n'
import type {State} from '../src/domain/state'
const cleanup:(()=>void)[]=[]
afterEach(()=>{vi.unstubAllGlobals();while(cleanup.length)cleanup.pop()!()})
function store(){
 const dir=mkdtempSync(join(tmpdir(),'lk-test-'))
 const db=new Storage(dir)
 cleanup.push(()=>{db.db.close();rmSync(dir,{recursive:true,force:true})})
 return db
}
async function boot(){
 const db=store(),server=appFor(db).listen(0,'127.0.0.1')
 await once(server,'listening')
 cleanup.push(()=>{server.closeAllConnections();server.close()})
 const url='http://127.0.0.1:'+(server.address() as {port:number}).port+'/api/'
 const send=(path:string,data?:unknown,method='POST')=>fetch(url+path,{method,headers:{cookie:'lk_owner='+db.ownerSession(),'X-Lorekeeper':'1','Content-Type':'application/json'},body:JSON.stringify(data)})
 return {db,send,url}
}
describe('CharaCard',()=>{
 it.each([1,2,3])('retains arbitrary fields, lore, metadata and unicode for v%i',async v=>{
 const data={name:'Мира',description:'星',extensions:{nested:{items:[1,2]}},alternate_greetings:['a','b'],character_book:{entries:[{keys:['a'],content:'c'}]}}
 const raw=v===1?data:{spec:'chara_card_v'+v,spec_version:v+'.0',data,unknown:'other'}
 const c=readCard(Buffer.from(JSON.stringify(raw)))
 expect(card(c)).toEqual(raw)
 const png=await sharp({create:{width:10,height:10,channels:3,background:'black'}}).png().toBuffer()
 const embedded=embedCard(png,card(c))
 expect(embedded.includes(Buffer.from('chara\0'))).toBe(true)
 expect(card(readCard(embedded))).toEqual(raw)
 c.description='new';expect(readCard(embedCard(embedded,card(c))).description).toBe('new')
 })
 it('rejects invalid PNG',()=>expect(()=>readCard(Buffer.from('89504e470d0a1a0a','hex'))).toThrow())
})
it('authenticates sealed keys, randomizes IVs and detects tampering',()=>{
 const key=randomBytes(32),a=seal(key,'secret')
 expect(open(key,a)).toBe('secret');expect(a).not.toEqual(seal(key,'secret'))
 const buf=Buffer.from(a,'base64');buf[14]^=1
 expect(()=>open(key,buf.toString('base64'))).toThrow()
})
it('does not re-seed after deletion and restart',()=>{
 const db=store()
 const {state,revision}=db.snapshot()
 state.chats=[];state.characters=[];state.personas=[]
 db.save(state,revision)
 const other=new Storage(join(db.media,'..'))
 expect(other.snapshot().state.chats).toEqual([]);other.db.close()
})
it('protects mutations, checks revisions and never returns plaintext keys',async()=>{
 const {db,url,send}=await boot()
 expect((await fetch(url+'key',{method:'POST'})).status).toBe(403)
 expect((await send('key',{p:'OpenRouter',key:'test-secret'})).ok).toBe(true)
 const snapshot=await (await send('state',undefined,'GET')).json() as {state:State,revision:number}
 expect(JSON.stringify(snapshot)).not.toContain('test-secret')
 expect(db.get('key/OpenRouter')).not.toContain('test-secret')
 snapshot.state.language='ru'
 expect((await send('state',snapshot,'PUT')).ok).toBe(true)
 expect((await send('state',snapshot,'PUT')).status).toBe(409)
 expect(db.snapshot().state.language).toBe('ru')
})
it('locks concurrent SSE requests, streams distinct channels and releases the slot',async()=>{
 const {db,send}=await boot()
 db.setKey('OpenRouter','test-key')
 const original=globalThis.fetch
 let release!:()=>void
 const gate=new Promise<void>(r=>{release=r})
 const requests:any[]=[]
 vi.stubGlobal('fetch',async(input:string,init:RequestInit)=>{
 if(!input.startsWith('https://openrouter.ai/'))return original(input,init)
 requests.push(JSON.parse(init.body as string))
 await gate
 return new Response('data: {"choices":[{"delta":{"reasoning":"a","content":"<think>b</think>story"}}]}\n\ndata: [DONE]\n')
 })
 const data={chat:'atlas',revision:0}
 const first=await send('generate',data)
 expect((await send('generate',data)).status).toBe(409)
 release()
 const output=await first.text()
 expect(output).toContain('event: thought_delta')
 expect(output).toContain('"data":"story"')
 expect(output).not.toContain('<think>')
 expect(requests).toHaveLength(1)
 expect((await send('generate',data)).status).toBe(200)
})
it('probes each installed tag and posts the correct native request only once for a thinker',async()=>{
 const db=store(),{state:s}=db.snapshot(),c=s.chats[0]
 c.provider='Ollama';c.model='model';c.mode='high';c.stepped=true;s.helper='model:latest'
 const calls:{url:string,body:any}[]=[]
 vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
 const body=init.body?JSON.parse(init.body as string):undefined
 calls.push({url,body})
 if(url.endsWith('/tags'))return Response.json({models:[{name:'model:latest'},{name:'other'}]})
 if(url.endsWith('/version'))return Response.json({version:'1'})
 if(url.endsWith('/show'))return Response.json({thinking:{values:['low','high']},model_info:{'llama.context_length':4096}})
 return new Response('{"message":{"thinking":"plan","content":"reply"}}\n')
 })
 await refresh('Ollama',db)
 const events:any[]=[]
 await generate(db,s,c,new AbortController().signal,(k,v)=>events.push([k,v]))
 expect(calls.filter(q=>q.url.endsWith('/show'))).toHaveLength(2)
 expect(calls.filter(q=>q.url.endsWith('/chat'))).toHaveLength(1)
 expect(calls.at(-1)?.body).toMatchObject({model:'model:latest',think:'high',options:{num_ctx:4096}})
 expect(events).toEqual([['thought_delta','plan'],['delta','reply']])
})
it('unloads local helper after a non-thinking first pass',async()=>{
 const db=store(),{state:s}=db.snapshot(),c=s.chats[0]
 c.provider='Ollama';c.model='writer';c.stepped=true;s.helper='mind'
 db.put('Ollama',[ollamaModel('writer',{}),ollamaModel('mind',{capabilities:['thinking']})])
 const calls:any[]=[]
 vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
 calls.push(JSON.parse(init.body as string));return new Response('{"message":{"content":"draft"}}\n')
 })
 await generate(db,s,c,new AbortController().signal,()=>{})
 expect(calls[0]).toMatchObject({keep_alive:0,model:'mind',think:true})
 expect(calls[1].messages[0].content).toContain('draft')
 expect(calls[1].think).toBeUndefined()
})
it('edits only the active assistant variant and requires owner credentials for thoughts',async()=>{
 const {db,url,send}=await boot()
 const {state,revision}=db.snapshot()
 const turn=state.chats[0].messages[2]
 turn.variants=[{text:'First',thought:'Keep'},{text:'Second',thought:'Revise'}]
 turn.index=1
 db.save(state,revision)
 const path='chats/atlas/messages/'+turn.id
 const unauthenticated=await fetch(url+path,{method:'PATCH',headers:{'X-Lorekeeper':'1','Content-Type':'application/json'},body:JSON.stringify({thought:'Denied'})})
 expect(unauthenticated.status).toBe(403)
 expect((await send('chats/atlas/messages/b',{thought:'Denied'},'PATCH')).status).toBe(400)
 expect((await send(path,{thought:'New plan'},'PATCH')).ok).toBe(true)
 expect(db.snapshot().state.chats[0].messages[2].variants).toEqual([{text:'First',thought:'Keep'},{text:'Second',thought:'New plan'}])
 expect((await send(path,{text:'Edited',thought:'Combined'},'PATCH')).ok).toBe(true)
 const stored=db.snapshot().state.chats[0].messages[2]
 expect(stored.variants?.[1]).toEqual({text:'Edited',thought:'Combined'})
 expect(stored.thought).toEqual(turn.thought)
})
it('patches message text, truncates trailing turns for Save & regenerate, and persists dark themes',async()=>{
 const {db,url,send}=await boot()
 const init=await (await send('state',undefined,'GET')).json() as {state:State,revision:number}
 expect(init.state.chats[0].messages).toHaveLength(3)
 // In-place edit on user message (id='b')
 const editRes=await send('chats/atlas/messages/b',{text:'Updated chart question.',revision:init.revision},'PATCH')
 expect(editRes.ok).toBe(true)
 const edited=await editRes.json() as {revision:number;messages:any[]}
 expect(edited.messages).toHaveLength(3)
 expect(edited.messages[1].text).toBe('Updated chart question.')
 // Save & regenerate (truncateAfter: true) removes subsequent assistant turn ('c')
 const truncRes=await send('chats/atlas/messages/b',{text:'Show me the drowned stars.',truncateAfter:true,revision:edited.revision},'PATCH')
 expect(truncRes.ok).toBe(true)
 const truncated=await truncRes.json() as {revision:number;messages:any[]}
 expect(truncated.messages).toHaveLength(2)
 expect(truncated.messages[1].text).toBe('Show me the drowned stars.')
 // Persist dark theme + rich persona fields
 const latest=await (await send('state',undefined,'GET')).json() as {state:State,revision:number}
 latest.state.theme='grimoire'
 latest.state.personas[0].notes='New secret note.'
 expect((await send('state',latest,'PUT')).ok).toBe(true)
 const reloaded=db.snapshot().state
 expect(reloaded.theme).toBe('grimoire')
 expect(reloaded.personas[0].notes).toBe('New secret note.')
 expect(reloaded.chats[0].messages).toHaveLength(2)
})

it('streams multi-layer pull progress, aggregates bytes, dedupes frames and finishes only after success',async()=>{
 const {send,url:local}=await boot()
 const original=globalThis.fetch
 vi.stubGlobal('fetch',async(url:string,init:RequestInit)=>{
 if(url.startsWith(local))return original(url,init)
 if(url.endsWith('/pull')){
 expect(JSON.parse(init.body as string)).toEqual({model:'moondream',stream:true})
 return new Response([
  '{"status":"pulling manifest"}',
  '{"status":"pulling layer1","digest":"sha256:aaa","total":1000}',
  '{"status":"pulling layer1","digest":"sha256:aaa","total":1000}',
  '{"status":"pulling layer1","digest":"sha256:aaa","total":1000,"completed":500}',
  '{"status":"pulling layer2","digest":"sha256:bbb","total":1000,"completed":500}',
  '{"status":"pulling layer1","digest":"sha256:aaa","total":1000,"completed":1000}',
  '{"status":"verifying sha256 digest"}',
  '{"status":"success"}'
 ].join('\n')+'\n')
 }
 if(url.endsWith('/tags'))return Response.json({models:[{name:'moondream:latest'}]})
 return Response.json({version:'1'})
 })
 const res=await send('pull',{tag:'moondream'})
 expect(res.headers.get('content-type')).toContain('text/event-stream')
 expect(res.headers.get('cache-control')).toContain('no-transform')
 const body=await res.text()
 const progress=body.split('\n').filter(l=>l.startsWith('data: ')).map(l=>JSON.parse(l.slice(6))).filter(e=>e.event==='progress').map(e=>e.data)
 expect(progress).toEqual([
  {status:'pulling manifest',percent:0,completed:0,total:0},
  {status:'pulling layer1',percent:0,completed:0,total:1000},
  {status:'pulling layer1',percent:50,completed:500,total:1000},
  {status:'pulling layer2',percent:50,completed:1000,total:2000},
  {status:'pulling layer1',percent:75,completed:1500,total:2000},
  {status:'verifying sha256 digest',percent:75,completed:1500,total:2000},
  {status:'success',percent:100,completed:2000,total:2000}
 ])
 expect(body).toContain('"id":"moondream:latest"')
 expect(body).toContain('event: done')
})
it('surfaces Ollama manifest errors immediately, strips signed URL queries and releases the pull slot',async()=>{
 const {send,url}=await boot()
 const original=globalThis.fetch
 let attempt=0
 const longSigned='Get "https://us.aws.cdn.hf.co/xet-bridge-us/blob?Policy='+'A'.repeat(900)+'&Signature=secret": redirect target not allowed: us.aws.cdn.hf.co resolves to non-public 198.18.0.181'
 vi.stubGlobal('fetch',async(input:string,init:RequestInit)=>{
 if(input.startsWith(url))return original(input,init)
 attempt++
 if(attempt===1)return new Response('{"status":"pulling manifest"}\n{"error":"pull model manifest: file does not exist"}\n')
 return new Response(JSON.stringify({error:longSigned})+'\n')
 })
 const first=await (await send('pull',{tag:'moondream2'})).text()
 expect(first).toContain('Ollama · pull model manifest: file does not exist')
 expect(first).not.toMatch(/event: (catalog|done)/)
 const second=await (await send('pull',{tag:'hf.co/owner/repo:Q4_K_M'})).text()
 expect(second).toContain('redirect target not allowed: us.aws.cdn.hf.co resolves to non-public 198.18.0.181')
 expect(second).not.toContain('Policy=')
 expect(second).not.toContain('Signature=secret')
})
it.each(['offline','error','truncated'])('rejects %s Ollama pulls without reporting installation',async(mode)=>{
 const {send,url}=await boot()
 const original=globalThis.fetch
 vi.stubGlobal('fetch',async(input:string,init:RequestInit)=>{
 if(input.startsWith(url))return original(input,init)
 if(mode==='offline')throw new TypeError('connection refused')
 return new Response(mode==='error'?'{"error":"missing"}':'{"status":"downloading"}')
 })
 const body=await (await send('pull',{tag:'moondream'})).text()
 expect(body).toContain(mode==='offline'?'ollamaOffline':mode==='error'?'Ollama · missing':'providerError')
 expect(body).not.toMatch(/event: (catalog|done)/)
})

async function hfPull(tag:string,files?:string[]){
 const {send,url}=await boot()
 const original=globalThis.fetch
 const lookups:string[]=[],models:string[]=[]
 vi.stubGlobal('fetch',async(input:string,init:RequestInit)=>{
 if(input.startsWith(url))return original(input,init)
 if(input.startsWith('https://huggingface.co/')){
 lookups.push(input)
 if(!files)throw Error('offline')
 return Response.json({siblings:files.map(rfilename=>({rfilename}))})
 }
 if(input.endsWith('/pull')){
 models.push(JSON.parse(init.body as string).model)
 return new Response('{"status":"success"}\n')
 }
 return Response.json({version:'1',models:[]})
 })
 const body=await (await send('pull',{tag})).text()
 return {body,lookups,models}
}
it.each([
 {files:['a-Q6_K.gguf','b-Q5_K_M.gguf','sub/c-q4_k_m.GGUF'],quant:'Q4_K_M'},
 {files:['mmproj-Q4_K_M.gguf','a-Q8_0.gguf','b-Q6_K.gguf'],quant:'Q6_K'},
 {files:['a-BF16.gguf','b-Q3_K_L.gguf'],quant:'BF16'}
])('selects and announces $quant before pull progress',async({files,quant})=>{
 const {body,lookups,models}=await hfPull('https://huggingface.co/owner/repo/tree/main',files)
 expect(lookups).toEqual(['https://huggingface.co/api/models/owner/repo'])
 expect(models).toEqual(['hf.co/owner/repo:'+quant])
 expect(body.startsWith('event: status\ndata: '+JSON.stringify({event:'status',data:{tag:models[0]}}))).toBe(true)
 expect(body).toContain('event: done')
})
it('fails before contacting Ollama when the repository has no GGUF model',async()=>{
 const repo='mofosyne/TinyLLama-v0-5M-F16-llamafile'
 const {body,lookups,models}=await hfPull('hf.co/'+repo,['model.llamafile','weights.safetensors'])
 expect(lookups).toEqual(['https://huggingface.co/api/models/'+repo])
 expect(models).toEqual([])
 expect(body).toContain('"event":"error","data":"ggufRequired"')
 expect(body).not.toContain('event: done')
 for(const lang of Object.values(labels))expect(lang.ggufRequired).toMatch(/\.gguf.*-GGUF/)
})
it('skips metadata for explicit quantizations',async()=>{
 const explicit=await hfPull('ollama run hf.co/user/repo:Q5_K_M')
 expect(explicit.lookups).toEqual([])
 expect(explicit.models).toEqual(['hf.co/user/repo:Q5_K_M'])
})
it('passes the normalized repository to Ollama if metadata is unavailable',async()=>{
 const offline=await hfPull('hf.co/user/repo')
 expect(offline.lookups).toHaveLength(1)
 expect(offline.models).toEqual(['hf.co/user/repo'])
})

async function glm(){
 const {db,url,send}=await boot()
 const {state,revision}=db.snapshot()
 const id='z-ai/glm-5.3-flash'
 Object.assign(state.chats[0],{model:id,mode:'off'})
 db.save(state,revision)
 db.put('OpenRouter',[{...db.catalog().OpenRouter[0],id}])
 db.setKey('OpenRouter','test-secret')
 const requests:any[]=[]
 const original=globalThis.fetch
 return {requests,run:async(answer:(n:number)=>Response)=>{
 vi.stubGlobal('fetch',async(input:string,init:RequestInit)=>{
 if(input.startsWith(url))return original(input,init)
 requests.push(JSON.parse(init.body as string))
 return answer(requests.length)
 })
 return (await send('generate',{chat:'atlas',revision:revision+1})).text()
 }}
}
it.each([0,1,2,3])('retries %i rejected OpenRouter reasoning parameters in order',async(rejections)=>{
 const {requests,run}=await glm()
 const output=await run(n=>n<=rejections?
 Response.json({error:{message:'Provider error',metadata:{raw:'{"error":{"message":"Reasoning is mandatory"}}'}}},{status:n===1?400:422}):
 new Response('data: {"choices":[{"delta":{"reasoning":"private","content":"story"}}]}\n\n'))
 expect(requests.map(r=>r.reasoning)).toEqual([{enabled:false},{effort:'minimal',exclude:true},{exclude:true},undefined].slice(0,rejections+1))
 if(rejections===3)expect(requests[3]).not.toHaveProperty('reasoning')
 expect(output.match(/"kind":"notice","code":"reasoning_forced_hidden"/g)??[]).toHaveLength(rejections?1:0)
 if(rejections)expect(output.indexOf('event: meta')).toBeLessThan(output.indexOf('event: delta'))
 expect(requests.every(r=>r.model==='z-ai/glm-5.3-flash')).toBe(true)
 expect(output).toContain('story')
 expect(output).not.toContain('private')
})
it.each([400,401,429])('surfaces OpenRouter HTTP %i with detail and no credential or retry',async status=>{
 const {requests,run}=await glm()
 const output=await run(()=>Response.json({error:{message:'Bad request',metadata:{raw:'check quota test-secret'}}},{status}))
 expect(requests).toHaveLength(1)
 expect(output).toContain('OpenRouter HTTP '+status)
 expect(output).toContain('check quota')
 expect(output).toContain('Bad request')
 expect(output).not.toContain('test-secret')
})
it('never retries a reasoning rejection after streaming starts',async()=>{
 const {requests,run}=await glm()
 const output=await run(()=>new Response('data: {"choices":[{"delta":{"content":"story"}}]}\n\ndata: {"error":{"code":400,"message":"reasoning rejected"}}\n'))
 expect(requests).toHaveLength(1)
 expect(output).toContain('story')
 expect(output).toContain('event: error')
 expect(output).not.toContain('reasoning_forced_hidden')
})
it('stops after four rejections and reports the final error',async()=>{
 const {requests,run}=await glm()
 const output=await run(n=>Response.json({error:{message:'unsupported effort '+n}},{status:422}))
 expect(requests).toHaveLength(4)
 expect(output).toContain('unsupported effort 4')
 expect(output).not.toContain('reasoning_forced_hidden')
})
it('exposes local models even if Ollama version lookup fails',async()=>{
 const {url,db,send}=await boot()
 const original=globalThis.fetch
 vi.stubGlobal('fetch',async(input:string,init:RequestInit)=>{
 if(input.startsWith(url))return original(input,init)
 if(input.endsWith('/tags'))return Response.json({models:[{name:'writer:latest'}]})
 if(input.endsWith('/version'))return new Response('',{status:404})
 return Response.json({capabilities:['thinking']})
 })
 const response=await send('providers/ollama/models',undefined,'GET')
 expect(await response.json()).toMatchObject({models:[{id:'writer:latest',supportsThinking:true}]})
 expect(db.catalog().Ollama[0].id).toBe('writer:latest')
})

it('rolls solo and guest dice on the server and rejects invalid modifiers or dice',async()=>{
 const {send,url}=await boot()
 for(const body of [{die:'d100',modifier:21},{die:'d7'},{die:'d20',modifier:1.5}])expect((await send('dice/roll',body)).status).toBe(400)
 const response=await fetch(url+'dice/roll',{method:'POST',headers:{'X-Lorekeeper':'1','Content-Type':'application/json'},body:JSON.stringify({die:'d6',value:100,modifier:-3})})
 const result=await response.json()
 expect(result.value).toBeLessThanOrEqual(6)
 expect(result.total).toBe(result.value-3)
})
it('converts an upstream check to a verified solo stream event without leaking syntax',async()=>{
 const {send,db}=await boot()
 db.setKey('OpenRouter','test-key')
 const original=globalThis.fetch
 vi.stubGlobal('fetch',async(input:string,init:RequestInit)=>{
  if(!input.startsWith('https://openrouter.ai/'))return original(input,init)
  expect(String(init.body)).toContain('Never invent the result')
  return new Response('data: {"choices":[{"delta":{"content":"Reach. [[roll:d100+5 | Perception]]"}}]}\n\n')
 })
 const data=await (await send('generate',{chat:'atlas',revision:0})).text()
 expect(data).toContain('"event":"roll"')
 expect(data).toContain('"modifier":5')
 expect(data).not.toContain('[[roll')
})
