import {useEffect,useRef,useState} from 'react'
import {Plus,Download,Upload,Trash2,Feather,Pencil,Star,ImagePlus,X} from 'lucide-react'
import {createId,type Character} from '../domain/state'
import {useStudio} from '../studio'
import {api,request} from '../api'
import {Choice,Icon,Modal,Confirm,Portrait} from './Controls'
import {tilt} from '../motion/choreography'
export function PickCharacter(){
 const {t,s,newChat,navigate}=useStudio()
 return <Modal title={t('chooseCharacter')}>{s.characters.map(p=><button key={p.id} className="pick" onClick={()=>newChat(p.id)}><Portrait person={p}/>{p.name}</button>)}<button className="link" onClick={()=>navigate('characters')}><Plus/>{t('characters')}</button></Modal>
}
function Editor({initial,persona}:{initial:Character;persona:boolean}){
 const {t,update,error,show}=useStudio()
 const [draft,set]=useState(initial)
 const file=useRef<HTMLInputElement>(null)
 const fields=persona?['description'] as const:['description','personality','behavior','scenario','mes_example','first_mes','system_prompt','post_history_instructions'] as const
 const greetings=draft.alternate_greetings??[]
 const patch=(changes:Partial<Character>)=>set(x=>({...x,...changes}))
 function save(){
 update(d=>{
 const list=persona?d.personas:d.characters
 const i=list.findIndex(p=>p.id===draft.id)
 if(i===-1)list.push(draft);else list[i]=draft
 })
 show(null)
 }
 return <Modal title={initial.name||t('create')}><div className="inline"><Portrait person={draft}/><input ref={file} type="file" accept="image/*" hidden onChange={async e=>{try{if(e.target.files?.[0])patch({avatar:await api('upload',e.target.files[0])})}catch(e){error(e)}}}/><button onClick={()=>file.current?.click()}><ImagePlus/>{t('portrait')}</button></div>
 <label>{t('name')}<input value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
 {fields.map(k=><label key={k}>{t(k)}<textarea rows={3} value={draft[k]??''} onChange={e=>patch({[k]:e.target.value})}/></label>)}
 {!persona&&<><h3>{t('alternate_greetings')}</h3>{greetings.map((g,i)=><div className="inline" key={i}><textarea value={g} onChange={e=>patch({alternate_greetings:greetings.map((x,j)=>i===j?e.target.value:x)})}/><Icon title={t('remove')} onClick={()=>patch({alternate_greetings:greetings.filter((_,j)=>i!==j)})}><X/></Icon></div>)}<button onClick={()=>patch({alternate_greetings:[...greetings,'']})}><Plus/>{t('add')}</button></>}
 <footer><button className="primary" disabled={!draft.name.trim()} onClick={save}>{t('save')}</button></footer></Modal>
}
function Export({character}:{character:Character}){
 const {t,error,show}=useStudio()
 const [v,set]=useState('')
 async function download(format:string){
 try{
 const blob=await (await request('export',{character,format,v:+v})).blob()
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=character.name+'.'+format;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),1000);show(null)
 }catch(e){error(e)}
 }
 return <Modal title={t('export')}><Choice label="CharaCard" value={v} options={[[ '',t('original')],['1','V1'],['2','V2'],['3','V3']]} onChange={set}/><footer>{['json','png'].map(f=><button key={f} onClick={()=>download(f)}><Download/>{f.toUpperCase()}</button>)}</footer></Modal>
}
function Card({p,persona}:{p:Character;persona:boolean}){
 const {t,s,update,show,newChat}=useStudio()
 const ref=useRef<HTMLDivElement>(null)
 useEffect(()=>tilt(ref.current!),[])
 const favorite=s.defaultPersona===p.id
 return <div className="card"><div className="cover" ref={ref}><img alt={p.name} src={p.avatar||'/mark.svg'}/></div>
 <div className="details"><h2>{p.name}</h2><p>{p.description}</p></div>
 <footer>{persona?<button className={favorite?'link':''} onClick={()=>update(d=>{d.defaultPersona=favorite?'':p.id})}><Star fill={favorite?'currentColor':'none'}/>{t('default')}</button>:<button className="link" onClick={()=>newChat(p.id)}><Feather/>{t('newChat')}</button>}
 <Icon title={t('edit')} onClick={()=>show(<Editor initial={p} persona={persona}/>)}><Pencil/></Icon>
 {!persona&&<Icon title={t('export')} onClick={()=>show(<Export character={p}/>)}><Download/></Icon>}
 <Icon title={t('remove')} onClick={()=>show(<Confirm detail={persona?undefined:'cascade'} action={()=>update(d=>{
 if(persona){d.personas=d.personas.filter(x=>x.id!==p.id);if(favorite)d.defaultPersona='';for(const c of d.chats)if(c.persona===p.id)c.persona=''}
 else{d.characters=d.characters.filter(x=>x.id!==p.id);d.chats=d.chats.filter(c=>c.character!==p.id)}
 })}/>)}><Trash2/></Icon></footer></div>
}
export function CodexActions(){
 const {t,view,error,show}=useStudio()
 const persona=view==='personas',file=useRef<HTMLInputElement>(null)
 return <div className="toolbar">
 {!persona&&<><input type="file" hidden ref={file} accept=".png,.json" onChange={async e=>{
 const f=e.target.files?.[0];e.target.value=''
 if(f)try{show(<Editor initial={await api('card',f)} persona={false}/>)}catch(e){error(e)}
 }}/><button onClick={()=>file.current?.click()}><Upload/>{t('import')}</button></>}
 <button className="primary" onClick={()=>show(<Editor initial={{id:createId(),name:'',description:''}} persona={persona}/>)}><Plus/>{t('create')}</button></div>
}
export function Codex(){
 const {s,view}=useStudio()
 const persona=view==='personas'
 return <div className="cards">{(persona?s.personas:s.characters).map(p=><Card p={p} key={p.id} persona={persona}/>)}</div>
}
