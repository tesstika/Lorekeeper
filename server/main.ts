import {roll,rollSpec} from './dice.ts'
import {guestRoutes} from './guest.ts'
import {networkInterfaces} from 'node:os'
import {randomBytes} from 'node:crypto'
import {ownerAccess} from './access.ts'
import {lobbyRoutes} from './lobbies.ts'
import express from 'express'
import {execFile} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import sharp from 'sharp'
import {z} from 'zod'
import {Storage} from './storage.ts'
import {UpstreamError} from './upstream.ts'
import {generate,pull,refresh} from './providers.ts'
import {providers} from '../src/domain/capabilities.ts'
import {version} from '../src/domain/state.ts'
import {themeIds} from '../src/domain/themes.ts'
import {readCard,card,embedCard} from './cards.ts'
import {importOld} from './import.ts'
import type {Emit} from './stream.ts'
const provider=z.enum(providers)
const person=z.looseObject({name:z.string(),id:z.string(),description:z.string(),avatar:z.string().regex(/^\/(media\/[a-f0-9]{32}\.png|[012]\.webp)$/).optional()})
const studio=z.looseObject({allowGuestSolo:z.boolean().optional(),characters:z.array(person),personas:z.array(person),chats:z.array(z.looseObject({id:z.string(),provider,model:z.string(),messages:z.array(z.looseObject({text:z.string(),role:z.enum(['user','assistant','system'])}))})),language:z.enum(['en','ru']),theme:z.enum(themeIds).optional(),presets:z.array(z.object({id:z.string()})),template:z.string()})
export function lanAddress(interfaces=networkInterfaces()){
 const candidates=Object.entries(interfaces).flatMap(([name,rows])=>{
 if(/tun|tap|vpn|virtual|hyper-v|vmware|docker|wsl|tailscale|zerotier|wireguard|loopback|utun/i.test(name))return []
 return (rows??[]).filter(x=>x.family==='IPv4'&&!x.internal).map(x=>x.address)
 })
 return candidates.find(ip=>ip.startsWith('192.168.'))??candidates.find(ip=>/^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip))??'127.0.0.1'
}
export function appFor(db:Storage,secret=randomBytes(32).toString('hex')){
 const app=express(), active=new Set<string>()
 app.disable('x-powered-by')
 app.use((req,res,next)=>{
 res.set('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
 res.set('X-Content-Type-Options','nosniff')
 if(req.method!=='GET'&&(req.headers.origin&&!['http://','https://'].some(p=>req.headers.origin===p+req.headers.host)||req.get('X-Lorekeeper')!=='1'))return res.sendStatus(403)
 next()
 })
 app.get('/lobby/:code',(_,res)=>res.sendFile('index.html',{root:'dist'}))
 app.use('/api',(_,res,next)=>{res.set('Cache-Control','no-store');next()})
 app.use('/api/guest',express.json({limit:'8mb'}),express.raw({type:'application/octet-stream',limit:'8mb'}))
 app.post('/api/lobbies/:code/upload',express.raw({type:'application/octet-stream',limit:'8mb'}))
 app.use('/api/lobbies',express.json({limit:'96kb'}))
 app.use(express.json({limit:'64mb'}),express.raw({type:'application/octet-stream',limit:'18mb'}))
 const owner=ownerAccess(app,db,secret)
 app.post('/api/dice/roll',(req,res)=>{
 if(!owner(req)&&db.snapshot().state.allowGuestSolo===false)return res.status(403).json({error:'invalid'})
 res.json(roll(rollSpec.parse(req.body)))
 })
 lobbyRoutes(app,db,owner)
 guestRoutes(app,db)
 app.use(['/api','/media'],(req,res,next)=>{
 if(!owner(req))return res.status(403).json({error:'invalid'})
 next()
 })
 app.get('/api/sharing',(req,res)=>res.json({link:'http://'+lanAddress()+':'+req.socket.localPort+'/#owner='+secret,lan:req.socket.localAddress!=='127.0.0.1'||process.argv.includes('--lan')}))
 app.post('/api/lobbies/cover',async(req,res)=>res.json({cover:await db.uploadCover(req.body)}))
 app.get('/api/state',(_,res)=>res.json({...db.snapshot(),catalog:db.catalog(),version:db.get('version'),keys:providers.filter(p=>db.get('key/'+p))}))
 app.put('/api/state',(req,res)=>{
 studio.parse(req.body.state)
 if(!db.save(req.body.state,req.body.revision))return res.status(409).json({error:'conflict'})
 res.json({revision:req.body.revision+1})
 })
 app.patch('/api/chats/:id/messages/:msgId',(req,res)=>{
 const {text,thought,truncateAfter,revision:expected}=z.object({text:z.string().optional(),thought:z.string().optional(),truncateAfter:z.boolean().optional(),revision:z.number().int().optional()}).parse(req.body)
 const slot='chat/'+req.params.id
 if(active.has(slot))return res.status(409).json({error:'busy'})
 const {state,revision}=db.snapshot()
 if(expected!==undefined&&expected!==revision)return res.status(409).json({error:'conflict'})
 const chat=state.chats.find(c=>c.id===req.params.id)
 if(!chat)return res.status(404).json({error:'invalid'})
 const idx=chat.messages.findIndex(m=>m.id===req.params.msgId)
 if(idx<0)return res.status(404).json({error:'invalid'})
 const turn=chat.messages[idx],activeVersion=version(turn)
 if(text===undefined&&thought===undefined)return res.status(400).json({error:'invalid'})
 if(thought!==undefined){
 if(turn.role!=='assistant'||activeVersion.thought===undefined)return res.status(400).json({error:'invalid'})
 activeVersion.thought=thought
 }
 if(text!==undefined)activeVersion.text=text
 if(truncateAfter)chat.messages=chat.messages.slice(0,idx+1)
 if(!db.save(state,revision))return res.status(409).json({error:'conflict'})
 res.json({revision:revision+1,messages:chat.messages})
 })
 app.post('/api/key',(req,res)=>{
 const {p,key}=req.body
 db.setKey(z.enum(['OpenRouter','UnoRouter']).parse(p),z.string().max(4096).parse(key).trim())
 res.json(true)
 })
 app.get('/api/providers/ollama/models',async(_,res)=>{
 res.set('Cache-Control','no-store')
 try{
 const {catalog,version}=await refresh('Ollama',db,AbortSignal.timeout(15000))
 res.json({models:catalog.Ollama,version})
 }catch(e){
 // A missing local daemon is a normal discovery result on cloud-only installations.
 res.json({unavailable:true,detail:e instanceof UpstreamError?e.message:undefined})
 }
 })
 app.post('/api/refresh',async(req,res)=>res.json(await refresh(provider.parse(req.body.p),db)))
 app.post('/api/upload',async(req,res)=>res.json(await db.upload(req.body)))
 app.post('/api/card',async(req,res)=>{
 const result=readCard(req.body)
 if(req.body[0]===137)result.avatar=await db.upload(req.body)
 res.json(result)
 })
 app.post('/api/export',async(req,res)=>{
 const {character,format,v}=req.body
 const raw=card(character,v)
 if(format==='json')return res.json(raw)
 const png=await (character.avatar?sharp(db.image(character.avatar)):sharp({create:{width:400,height:400,channels:3,background:'#221e26'}})).png().toBuffer()
 res.type('png').send(embedCard(png,raw))
 })
 app.post('/api/import/lorekeeper-old',async(_,res)=>res.json(await importOld(db)))
 app.post(['/api/pull','/api/generate'],async(req,res)=>{
 const {state,revision}=db.snapshot()
 const chat=state.chats.find(c=>c.id===req.body.chat)
 const pulling=req.path.endsWith('pull')
 if(!pulling&&(!chat||revision!==req.body.revision))return res.status(409).json({error:'conflict'})
 const tag=pulling?z.string().trim().min(1).max(512).parse(req.body.tag):''
 const slot=pulling?'pull':'chat/'+chat!.id
 if(active.has(slot))return res.status(409).json({error:pulling?'pullBusy':'busy'})
 active.add(slot)
 const ac=new AbortController()
 req.setTimeout(0);res.setTimeout(0)
 res.on('close',()=>{if(!res.writableEnded)ac.abort()})
 res.set({'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'}).flushHeaders()
 const emit:Emit=(event,data)=>{if(!res.destroyed)res.write('event: '+event+'\ndata: '+JSON.stringify({event,data})+'\n\n')}
 try{
 if(pulling)await pull(tag,ac.signal,emit,db)
 else{
 if(req.body.regenerate){
 const i=chat!.messages.findIndex(t=>t.id===req.body.regenerate)
 if(i<0)throw Error('invalid')
 chat!.messages=chat!.messages.slice(0,i)
 }
 await generate(db,state,chat!,ac.signal,emit)
 }
 emit('done',true)
 }catch(e){emit('error',errorCode(e))}
 finally{active.delete(slot);res.end()}
 })
 app.use('/media',express.static(db.media))
 app.use(express.static('dist'))
 app.use(((e,req,res,next)=>{res.status(400).json({error:errorCode(e)})}) as express.ErrorRequestHandler)
 return app
}
function errorCode(e:unknown){
 if(e instanceof UpstreamError)return {detail:e.message}
 const code=e instanceof Error?e.message:''
 return ['invalid','conflict','needKey','needHelper','overflow','noVision','ollamaOffline','ggufRequired'].includes(code)?code:code==='http 401'?'needKey':'providerError'
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const port=Number(process.env.PORT??3000),host=process.argv.includes('--lan')?'0.0.0.0':'127.0.0.1'
 const secret=randomBytes(32).toString('hex')
 const server=appFor(new Storage(),secret).listen(port,host,()=>{
 const address=server.address() as {port:number}
 const ownerHost=host==='0.0.0.0'?lanAddress():'127.0.0.1'
 const ownerUrl='http://'+ownerHost+':'+address.port+'/#owner='+secret
 console.log('Listening on http://'+host+':'+address.port)
 console.log('Private studio link (keep secret): '+ownerUrl)
 if(process.argv.includes('--open')&&process.platform==='win32')execFile('rundll32',['url.dll,FileProtocolHandler',ownerUrl])
 })
}
