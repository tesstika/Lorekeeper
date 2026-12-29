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
 const send=(path:string,data?:unknown,method='POST')=>fetch(url+path,{method,headers:{'X-Lorekeeper':'1','Content-Type':'application/json'},body:JSON.stringify(data)})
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
 const snapshot=await (await fetch(url+'state')).json() as {state:State,revision:number}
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
