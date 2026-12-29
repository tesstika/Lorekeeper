import {DatabaseSync} from 'node:sqlite'
import {copyFileSync,mkdtempSync,existsSync,readFileSync,rmSync,realpathSync} from 'node:fs'
import {join,resolve,sep} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {Storage} from './storage.ts'
import {providers} from '../src/domain/capabilities.ts'
import {defaults,type Turn} from '../src/domain/state.ts'
type Row=Record<string,any>
const parse=(s:string,fallback:any)=>{try{return JSON.parse(s)??fallback}catch{return fallback}}
export async function importOld(db:Storage,dir=process.env.LOREKEEPER_OLD||'D:/Programming/Lorekeeper-old/data'){
 const source=realpathSync(dir),temp=mkdtempSync(join(tmpdir(),'lorekeeper-'))
 let old:DatabaseSync|undefined
 try{
 // Never let SQLite create a WAL or shared memory file in the source.
 for(const file of ['lorekeeper.db','lorekeeper.db-wal'])if(existsSync(join(source,file)))copyFileSync(join(source,file),join(temp,file))
 old=new DatabaseSync(join(temp,'lorekeeper.db'),{readOnly:true})
 const read=(table:string,suffix='')=>old!.prepare('SELECT * FROM '+table+suffix).all() as Row[]
 const {state:s,revision}=db.snapshot()
 async function media(path:string){
 if(!path)return
 try{
 const file=realpathSync(resolve(source,path.replace(/^\/media\//,'media/')))
 if(file.startsWith(realpathSync(join(source,'media'))+sep))return await db.upload(readFileSync(file))
 }catch{return}
 }
 const id=(v:string)=>v?'old-'+v:''
 let count=0
 for(const a of read('characters')){
 if(s.characters.some(c=>c.id===id(a.id)))continue
 s.characters.push({id:id(a.id),avatar:await media(a.avatar_path),name:a.name,description:a.description,personality:a.personality,behavior:[a.behavior,a.communication_style,a.likes,a.dislikes,a.backstory].filter(Boolean).join('\n'),scenario:a.scenario,mes_example:a.example_dialogue,first_mes:a.first_message,alternate_greetings:parse(a.alternate_greetings,[]),system_prompt:a.system_extras,post_history_instructions:a.jailbreak,original:{spec:'chara_card_v2',spec_version:'2.0',data:{creator_notes:a.creator_notes,extensions:parse(a.extensions,{}),tags:parse(a.tags,[])}}});count++
 }
 for(const p of read('personas')){
 if(s.personas.some(x=>x.id===id(p.id)))continue
 s.personas.push({id:id(p.id),name:p.name,description:p.description,avatar:await media(p.avatar_path)})
 if(p.is_default)s.defaultPersona=id(p.id)
 count++
 }
 for(const p of read('presets')){
 if(s.presets.some(x=>x.id===id(p.id)))continue
 s.presets.push({...defaults,id:id(p.id),name:p.name,temperature:p.temperature,maxTokens:p.max_tokens,topP:p.top_p,topK:p.top_k??40,frequency:p.frequency_penalty,presence:p.presence_penalty,repeat:p.repetition_penalty??1,stop:parse(p.stop_sequences,[]).join('\n')});count++
 }
 const attachments=read('attachments'),all=read('messages',' ORDER BY seq, variant_index')
 for(const c of read('chats')){
 if(s.chats.some(x=>x.id===id(c.id)))continue
 const messages:Turn[]=[]
 const groups=new Map<string,Turn>()
 for(const m of all.filter(m=>m.chat_id===c.id)){
 const images:string[]=[]
 for(const file of attachments.filter(a=>a.message_id===m.id)){const src=await media(file.file_path);if(src)images.push(src)}
 const value={text:m.text,thought:m.thought}
 const existing=groups.get(m.group_id)
 if(existing){if(m.is_active)existing.index=existing.variants!.length;existing.variants!.push(value);continue}
 const turn:Turn={id:id(m.id),role:m.role,...value,images}
 if(m.group_id){turn.variants=[value];groups.set(m.group_id,turn)}
 messages.push(turn)
 }
 s.chats.push({id:id(c.id),title:c.title,archived:c.status==='archived',character:id(c.character_id),persona:id(c.persona_id),personaNone:!!c.persona_none,preset:id(c.preset_id),provider:providers.find(p=>p.toLowerCase()===c.provider_id?.toLowerCase())??'OpenRouter',model:c.model_id||'',context:c.context_budget_tokens??undefined,messages});count++
 }
 if(!db.save(s,revision))throw Error('conflict')
 return count
 }finally{old?.close();rmSync(temp,{recursive:true,force:true})}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const db=new Storage()
 try{console.log('Imported',await importOld(db))}finally{db.db.close()}
}
