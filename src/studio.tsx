import {createContext,useContext,useRef,useState,useEffect,useLayoutEffect,type ReactNode} from 'react'
import {labels,type T,type Key} from './i18n'
import {api,ProviderError,load,patchMessage,persist,stream} from './api'
import {modelKey,version,createId,type Catalog,type Chat,type State,type Version} from './domain/state'
import {isTheme,themeCatalog,type Theme} from './domain/themes'
import {overrideModel,routerModel,ollamaModel,type Model} from './domain/capabilities'
import {buildPrompt} from './domain/context'
import type {Phase} from './components/SanctumCanvas'
type Snapshot=Awaited<ReturnType<typeof load>>
export type View='chronicles'|'characters'|'personas'|'settings'|'lobbies'
type Pending={chat:string;regenerate?:string;phase:Phase;reply:Version}
export interface NewChatOptions {title?:string;persona?:string;personaNone?:boolean;greetingIndex?:number;generation?:Pick<Chat,'provider'|'model'|'mode'|'stepped'>}
export function useController(initial:Snapshot,lobby?:string){
 const [snapshot,setSnapshot]=useState(initial)
 const {state:s,catalog}=snapshot
 const theme:Theme=isTheme(s.theme)?s.theme:'obsidian'
 const latest=useRef(s)
 const [localStatus,setLocalStatus]=useState<'loading'|'ready'|'offline'>('loading')
 const [localIssue,setLocalIssue]=useState('')
 const discovery=useRef<Promise<void>|null>(null)
 const [settingsTarget,setSettingsTarget]=useState<'ollama'|'helper'|undefined>()
 const [notice,setNotice]=useState('')
 const [initialLobby,setInitialLobby]=useState(lobby)
 const [view,setView]=useState<View>(lobby?'lobbies':'chronicles')
 const [left,setLeft]=useState(innerWidth>=1000)
 const [right,setRight]=useState(innerWidth>=1200)
 const [modal,show]=useState<ReactNode>(null)
 const [pending,setPending]=useState<Pending>()
 const controller=useRef<AbortController|null>(null)
 const t:T=k=>labels[s.language][k]??k
 function error(e:unknown){if(e instanceof Error&&e.name==='AbortError')return '';const msg=e instanceof ProviderError?e.message:t(e instanceof Error&&Object.hasOwn(labels.en,e.message)?e.message as Key:'providerError');setNotice(msg);return msg}
 function applyLocal(models:Catalog['Ollama'],version?:string){
 discovery.current=null
 setSnapshot(x=>({...x,catalog:{...x.catalog,Ollama:models},version}))
 setLocalStatus('ready');setLocalIssue('')
 }
 function refreshLocal(){
 if(discovery.current)return discovery.current
 setLocalStatus('loading')
 const job:Promise<void>=api('providers/ollama/models').then(data=>{
 if(data.unavailable)throw data.detail?new ProviderError(data.detail):Error('ollamaOffline')
 if(discovery.current===job)applyLocal(data.models,data.version)
 }).catch(e=>{
 if(discovery.current!==job)return
 discovery.current=null
 setLocalStatus('offline')
 setLocalIssue(e instanceof ProviderError?e.message:'')
 })
 discovery.current=job
 return job
 }
 useEffect(()=>{void refreshLocal()},[])
 function update(change:(state:State)=>void){
 const draft=structuredClone(latest.current)
 change(draft)
 latest.current=draft
 setSnapshot(x=>({...x,state:draft}))
 persist(draft).catch(error)
 }
 useLayoutEffect(()=>{
 document.documentElement.lang=s.language
 document.documentElement.style.setProperty('--scale',String(s.scale/100))
 document.documentElement.dataset.theme=theme
 document.documentElement.style.background=themeCatalog[theme].swatches[0]
 const meta=document.querySelector('meta[name=theme-color]')
 if(meta)meta.setAttribute('content',themeCatalog[theme].swatches[0])
 try{localStorage.setItem('lorekeeper:theme',theme)}catch{}
 },[s.language,s.scale,theme])
 useEffect(()=>{const timer=setTimeout(()=>setNotice(''),4500);return ()=>clearTimeout(timer)},[notice])
 useEffect(()=>{
 let prevW=innerWidth
 function resize(){
 const w=innerWidth
 if(w===prevW)return
 if((prevW<1000)!==(w<1000))setLeft(w>=1000)
 if((prevW<1200)!==(w<1200))setRight(w>=1200)
 prevW=w
 }
 window.addEventListener('resize',resize)
 return ()=>window.removeEventListener('resize',resize)
 },[])
 function navigate(view:View,target?:'ollama'|'helper'){
 setInitialLobby(undefined)
 setSettingsTarget(target)
 setView(view);if(innerWidth<1000)setLeft(false)
 if(innerWidth<1200)setRight(false)
 show(null)
 }
 const c=s.chats.find(q=>q.id===s.current)??s.chats[0]
 const char=s.characters.find(x=>x.id===c?.character)
 const model:Model=c?overrideModel(catalog[c.provider].find(q=>q.id===c.model)??(c.provider==='Ollama'?ollamaModel(c.model,{}):routerModel({id:c.model},c.provider,catalog.OpenRouter)),s.overrides[modelKey(c)]):routerModel({id:''})
 function patch(change:Partial<Chat>){update(d=>Object.assign(d.chats.find(x=>x.id===c.id)!,change))}
 function newChat(id:string,opts:NewChatOptions={}){
 const character=s.characters.find(x=>x.id===id)!
 const greetings=[character.first_mes,...character.alternate_greetings??[]].filter(Boolean).map(text=>({text:text!}))
 const gi=Math.min(Math.max(0,opts.greetingIndex??0),Math.max(0,greetings.length-1))
 const chat:Chat={id:createId(),character:id,title:opts.title?.trim()||character.name,persona:opts.personaNone?'':opts.persona,personaNone:opts.personaNone,provider:c?.provider??'OpenRouter',model:c?.model??catalog.OpenRouter[0]?.id??'',...opts.generation,preset:c?.preset??s.presets[0]?.id,messages:greetings.length?[{id:createId(),role:'assistant',...greetings[gi],variants:greetings,index:gi}]:[]}
 update(d=>{d.current=chat.id;d.chats.unshift(chat)})
 navigate('chronicles')
 }
 async function runGeneration(regenerate?:string){
 if(controller.current||!c)return
 if(!c.model){setNotice(t('chooseModel'));return}
 const ac=new AbortController();controller.current=ac
 const start=performance.now()
 const chat=latest.current.chats.find(x=>x.id===c.id)!
 const plan=buildPrompt(latest.current,{...chat,messages:regenerate?chat.messages.slice(0,chat.messages.findIndex(x=>x.id===regenerate)):chat.messages},model)
 let phase:Phase='thinking',reply:Version={text:''},promptTokens=0
 const display=()=>setPending({chat:c.id,regenerate,phase,reply:{...reply}})
 display()
 try{
 await stream('generate',{chat:c.id,regenerate},(event,data)=>{
 if(event==='meta'&&data.kind==='notice'&&data.code==='reasoning_forced_hidden')reply.reasoningHidden=true
 if(event==='roll')reply.rolls=[...reply.rolls??[],data]
 if(event==='thought_delta')reply.thought=(reply.thought??'')+data
 if(event==='delta'){
 if(!reply.text)reply.seconds=+((performance.now()-start)/1000).toFixed(1)
 phase='streaming';reply.text+=data
 }
 if(event==='usage')promptTokens=data.promptTokens
 display()
 },ac.signal)
 }catch(e){error(e)}
 finally{
 if(reply.text||reply.thought||reply.rolls?.length)update(d=>{
 const q=d.chats.find(x=>x.id===c.id)
 if(!q)return
 if(promptTokens)q.calibration={model:modelKey(c),promptTokens,ratio:Math.max(.25,Math.min(4,promptTokens/plan.raw))}
 const turn=q.messages.find(x=>x.id===regenerate)
 if(turn){
 const variants=turn.variants??[{...version(turn)}]
 variants.push(reply);turn.variants=variants;turn.index=variants.length-1
 }else q.messages.push({role:'assistant',id:createId(),...reply})
 })
 controller.current=null;setPending(undefined)
 }
 }
 async function send(text:string,images:string[],regenerate?:string){
 if(controller.current||!c)return
 if(!c.model){setNotice(t('chooseModel'));return}
 if(!regenerate)update(d=>d.chats.find(q=>q.id===c.id)!.messages.push({id:createId(),role:'user',text,images}))
 await runGeneration(regenerate)
 }
 async function editMessage(msgId:string,text:string,regenerateAfter=false,thought?:string){
 if(controller.current||!c)return
 try{
 const messages=await patchMessage(c.id,msgId,{text,thought,truncateAfter:regenerateAfter})
 const draft=structuredClone(latest.current)
 const q=draft.chats.find(x=>x.id===c.id)
 if(q)q.messages=messages
 latest.current=draft
 setSnapshot(x=>({...x,state:draft}))
 if(regenerateAfter)await runGeneration()
 }catch(e){error(e)}
 }
 return {s,theme,t,c,char,model,localStatus,localIssue,refreshLocal,applyLocal,settingsTarget,update,patch,snapshot,setSnapshot,view,initialLobby,navigate,left,setLeft,right,setRight,modal,show,notice,setNotice,error,newChat,send,editMessage,pending,stop:()=>controller.current?.abort()}
}
type Controller=ReturnType<typeof useController>
export const Studio=createContext<Controller>(null!)
export const useStudio=()=>useContext(Studio)
