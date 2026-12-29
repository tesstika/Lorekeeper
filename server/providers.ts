import {rollStream} from './dice.ts'
import {ollamaModel,routerModel,thinkingWire,resolveInstalledOllamaTag,overrideModel,type Model,type Provider} from '../src/domain/capabilities.ts'
import {normalizeSystemPlacement,prompt,type Message} from '../src/domain/context.ts'
import {modelKey,type State,type Chat,type Catalog} from '../src/domain/state.ts'
import {ggufQuant,parseOllamaReference} from '../src/domain/ollamaRef.ts'
import {frames,consume,type Emit} from './stream.ts'
import {UpstreamError} from './upstream.ts'
import type {Storage} from './storage.ts'
const base={OpenRouter:'https://openrouter.ai/api/v1',UnoRouter:'https://api.unorouter.com/v1',Ollama:(process.env.OLLAMA_BASE_URL||'http://127.0.0.1:11434').replace(/\/$/,'')+'/api'}
async function request(p:Provider,path:string,key:string,signal:AbortSignal,body?:object){
 const response=await fetch(base[p]+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...key?{Authorization:'Bearer '+key}:{}},signal,body:body?JSON.stringify(body):undefined,redirect:'error'}).catch(()=>{
 if(signal.aborted&&signal.reason?.name!=='TimeoutError')signal.throwIfAborted()
 if(p==='Ollama')throw Error('ollamaOffline')
 throw new UpstreamError(p,0,signal.aborted?'Request timed out':'Cannot reach provider')
 })
 if(!response.ok){
 const text=await response.text()
 let body:unknown=text||response.statusText
 try{body=JSON.parse(text)}catch{/* Plain-text upstream error. */}
 throw new UpstreamError(p,response.status,body,key)
 }
 return response
}
async function probe(p:Provider,path:string,key='',body?:object,signal?:AbortSignal){
 const timeout=AbortSignal.timeout(15000)
 const r=await request(p,path,key,signal?AbortSignal.any([timeout,signal]):timeout,body)
 return await r.json() as any
}
export async function refresh(p:Provider,db:Storage,signal?:AbortSignal){
 const catalog=db.catalog()
 let version=''
 if(p==='Ollama'){
 const [tags,status]=await Promise.all([probe(p,'/tags','',undefined,signal),probe(p,'/version','',undefined,signal).catch(()=>({version:''}))])
 version=status.version
 const models:Model[]=[]
 for(const {name} of tags.models){
 const show=await probe(p,'/show','',{model:name},signal).catch(()=>({}))
 signal?.throwIfAborted()
 models.push(ollamaModel(name,show))
 }
 db.put(p,models)
 db.put('version',version)
 }else{
 const result=await probe(p,'/models',db.key(p))
 const raw=result.data??result.models??result
 if(!Array.isArray(raw))throw Error('providerError')
 const rows=raw.map(r=>typeof r==='string'?{id:r}:r).filter(r=>r.id)
 if(p==='UnoRouter')db.put('unoRaw',rows)
 db.put(p,rows.map(r=>routerModel(r,p,catalog.OpenRouter)))
 if(p==='OpenRouter'){
 const cached=db.get('unoRaw')
 if(cached)db.put('UnoRouter',cached.map((r:any)=>routerModel(r,'UnoRouter',db.get(p))))
 }
 }
 return {catalog:db.catalog(),version}
}
const preferredQuants=['Q4_K_M','Q5_K_M','Q6_K','Q8_0','Q4_K_S','IQ4_XS','F16']
async function resolvePullTag(input:string,signal:AbortSignal){
 const tag=parseOllamaReference(input)
 if(!tag)throw Error('invalid')
 const repo=tag.match(/^hf\.co\/([\w-][\w.-]*\/[\w-][\w.-]*)$/)?.[1]
 if(!repo)return tag
 let siblings:unknown
 try{
 const response=await fetch('https://huggingface.co/api/models/'+repo,{
 signal:AbortSignal.any([signal,AbortSignal.timeout(8000)]),redirect:'error'
 })
 if(!response.ok)return tag
 siblings=(await response.json()).siblings
 }catch{
 signal.throwIfAborted()
 return tag
 }
 if(!Array.isArray(siblings)||siblings.some(file=>typeof file?.rfilename!=='string'))return tag
 const files:string[]=siblings.map(file=>file.rfilename).filter(file=>/\.gguf$/i.test(file)&&!/mmproj/i.test(file))
 if(!files.length)throw Error('ggufRequired')
 const quants=files.map(ggufQuant)
 const quant=preferredQuants.find(q=>quants.includes(q))??quants[0]
 return quant?tag+':'+quant:tag
}
export async function pull(input:string,signal:AbortSignal,emit:Emit,db:Storage){
 const tag=await resolvePullTag(input,signal)
 emit('status',{tag})
 const res=await request('Ollama','/pull','',signal,{model:tag,stream:true})
 const layers=new Map<string,{total:number;completed:number}>()
 let success=false,percent=0,last=''
 for await(const f of frames(res)){
 if(f.error)throw new UpstreamError('Ollama',0,f.error)
 const status=typeof f.status==='string'?f.status:''
 success=status==='success'
 if(Number.isFinite(f.total)&&f.total>0){
 const key=typeof f.digest==='string'?f.digest:''
 const prev=layers.get(key)
 const completed=Number.isFinite(f.completed)?Math.min(f.total,Math.max(0,f.completed)):(prev?.completed??0)
 layers.set(key,{total:f.total,completed})
 }
 let total=0,completed=0
 for(const layer of layers.values()){total+=layer.total;completed+=layer.completed}
 if(success){percent=100;if(total>0)completed=total}
 else if(total>0)percent=Math.min(100,Math.max(0,Math.round(completed*100/total)))
 const sig=`${status}|${percent}|${completed}|${total}`
 if(sig!==last){
 last=sig
 emit('progress',{status,percent,completed,total})
 }
 }
 if(!success)throw Error('providerError')
 emit('catalog',await refresh('Ollama',db,signal))
}
export function lookup(c:Chat,catalog:Catalog,s:State){
 const rows=catalog[c.provider]
 const id=c.provider==='Ollama'?resolveInstalledOllamaTag(c.model,rows.map(m=>m.id)):c.model
 const m=rows.find(m=>m.id===id)??(c.provider==='Ollama'?ollamaModel(id,{}):routerModel({id},c.provider,catalog.OpenRouter))
 return overrideModel(m,s.overrides[modelKey(c)])
}
export function payload(m:Model,plan:ReturnType<typeof prompt>,messages:any[]){
 const {sample:a,mode,budget,window}=plan
 const common={model:m.id,messages,stream:true,...thinkingWire(m,mode,budget)}
 const sampling={temperature:a.temperature,top_p:a.topP,...a.minP!==undefined&&(m.provider==='Ollama'||m.supportedParameters.includes('min_p'))?{min_p:a.minP}:{},...a.stop?{stop:a.stop.split('\n').filter(Boolean)}:{}}
 if(m.provider==='Ollama')return {...common,options:{...sampling,num_ctx:window,num_predict:a.maxTokens,top_k:a.topK,repeat_penalty:a.repeat,frequency_penalty:a.frequency,presence_penalty:a.presence}}
 return {...common,...sampling,max_tokens:a.maxTokens,frequency_penalty:a.frequency,presence_penalty:a.presence,...m.supportedParameters.includes('top_k')?{top_k:a.topK}:{},...m.supportedParameters.includes('repetition_penalty')?{repetition_penalty:a.repeat}:{},stream_options:{include_usage:true}}
}
type ImageReader=(file:string)=>Buffer
async function withImages(db:Storage,s:State,m:Model,msg:Message,signal:AbortSignal,read?:ImageReader){
 if(!msg.images?.length)return {role:msg.role,content:msg.content}
 const images=msg.images.map(img=>(read?read(img):db.image(img)).toString('base64'))
 if(m.supportsVision)return m.provider==='Ollama'?{...msg,images}:{role:msg.role,content:[{type:'text',text:msg.content},...images.map(data=>({type:'image_url',image_url:{url:'data:image/'+(read?'webp':'png')+';base64,'+data}}))]}
 if(!s.caption)throw Error('noVision')
 const captions=[]
 for(const [i,img] of images.entries()){
 const key='caption/'+msg.images[i]+'/'+s.captionPrompt
 let caption=read?undefined:db.get(key)
 if(!caption){
 const r=await request('Ollama','/chat','',signal,{model:'moondream',stream:false,options:{num_ctx:Math.min(2048,db.catalog().Ollama.find(x=>x.id.split(':')[0]==='moondream')?.contextLength??2048)},messages:[{role:'user',content:s.captionPrompt,images:[img]}]})
 caption=((await r.json()) as any).message.content
 if(!read)db.put(key,caption)
 }
 captions.push(caption)
 }
 return {role:msg.role,content:[msg.content,...captions].join('\n')}
}
export async function generate(db:Storage,s:State,c:Chat,signal:AbortSignal,sink:Emit,build=prompt,read?:ImageReader){
 const stream=rollStream(sink),emit=stream.emit
 let catalog=db.catalog()
 if(c.provider==='Ollama'&&!catalog.Ollama.some(m=>m.id===resolveInstalledOllamaTag(c.model,catalog.Ollama.map(x=>x.id))))catalog=(await refresh('Ollama',db,signal)).catalog
 const m=lookup(c,catalog,s),local=m.provider==='Ollama',key=local?'':db.key(m.provider)
 if(!local&&!key)throw Error('needKey')
 const plan=build(s,c,m)
 if(plan.overflow)throw Error('overflow')
 let msgs=plan.messages
 if(!m.supportsThinking&&c.stepped){
 const helper=catalog.Ollama.find(a=>a.id===s.helper&&a.supportsThinking)
 if(!helper)throw Error('needHelper')
 const thoughts=normalizeSystemPlacement([...msgs.map(({role,content})=>({role,content})),{role:'system',content:'Write a concise scene plan with continuity notes. Do not write dialogue.'}])
 while(thoughts.at(-1)?.role==='assistant')thoughts.pop()
 const answer=await request('Ollama','/chat','',signal,{model:helper.id,keep_alive:0,stream:true,messages:thoughts,options:{num_ctx:Math.min(helper.contextLength,plan.window),num_predict:512},...thinkingWire(helper,helper.thinkingLevels.includes('on')?'on':helper.thinkingLevels.includes('medium')?'medium':'auto',0)})
 let notes=''
 await consume(answer,(type,text)=>{if(type==='delta'){notes+=text;emit('thought_delta',text)}else if(type==='thought_delta')emit(type,text)})
 msgs=[{...msgs[0],content:msgs[0].content+'\n'+notes},...msgs.slice(1)]
 }
 const messages=await Promise.all(msgs.map(msg=>withImages(db,s,m,msg,signal,read)))
 const body=payload(m,plan,messages)
 const timeout=local?signal:AbortSignal.any([signal,AbortSignal.timeout(600000)])
 const off=m.provider==='OpenRouter'&&plan.mode==='off'
 const attempts:object[]=[body]
 if(off&&'reasoning' in body)attempts.push(
 {...body,reasoning:{effort:'minimal',exclude:true}},
 {...body,reasoning:{exclude:true}},
 {...body,reasoning:undefined}
 )
 for(const attempt of attempts){
 let res:Response
 try{
 res=await request(m.provider,local?'/chat':'/chat/completions',key,timeout,attempt)
 }catch(e){
 // Retry only before a stream starts. Never duplicate a partial completion.
 if(attempt!==attempts.at(-1)&&e instanceof UpstreamError&&[400,422].includes(e.status)&&/reasoning|effort|thinking/i.test(e.message))continue
 throw e
 }
 if(attempt!==body)emit('meta',{kind:'notice',code:'reasoning_forced_hidden'})
 await consume(res,(kind,value)=>{if(!off||kind!=='thought_delta')emit(kind,value)},m.provider,key)
 stream.finish()
 return
 }
}
