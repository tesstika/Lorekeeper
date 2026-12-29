import {createContext,useContext,useRef,useState,useEffect,type ReactNode} from 'react'
import {labels,type T,type Key} from './i18n'
import {load,persist,stream} from './api'
import {modelKey,version,createId,type Chat,type State,type Version} from './domain/state'
import {overrideModel,routerModel,ollamaModel,type Model} from './domain/capabilities'
import {prompt} from './domain/context'
import type {Phase} from './components/SanctumCanvas'
type Snapshot=Awaited<ReturnType<typeof load>>
export type View='chronicles'|'characters'|'personas'|'settings'
type Pending={chat:string;regenerate?:string;phase:Phase;reply:Version}
export function useController(initial:Snapshot){
 const [snapshot,setSnapshot]=useState(initial)
 const {state:s,catalog}=snapshot
 const latest=useRef(s)
 const [notice,setNotice]=useState('')
 const [view,setView]=useState<View>('chronicles')
 const [left,setLeft]=useState(innerWidth>=1000)
 const [right,setRight]=useState(innerWidth>=1200)
 const [modal,show]=useState<ReactNode>(null)
 const [pending,setPending]=useState<Pending>()
 const controller=useRef<AbortController|null>(null)
 const t:T=k=>labels[s.language][k]??k
 function error(e:unknown){if(e instanceof Error&&e.name==='AbortError')return;setNotice(t(e instanceof Error&&Object.hasOwn(labels.en,e.message)?e.message as Key:'providerError'))}
 function update(change:(state:State)=>void){
 const draft=structuredClone(latest.current)
 change(draft)
 latest.current=draft
 setSnapshot(x=>({...x,state:draft}))
 persist(draft).catch(error)
 }
 useEffect(()=>{
 document.documentElement.lang=s.language
 document.documentElement.style.setProperty('--scale',String(s.scale/100))
 },[s.language,s.scale])
 useEffect(()=>{const timer=setTimeout(()=>setNotice(''),4500);return ()=>clearTimeout(timer)},[notice])
 useEffect(()=>{
 function resize(){setLeft(innerWidth>=1000);setRight(innerWidth>=1200)}
 window.addEventListener('resize',resize)
 return ()=>window.removeEventListener('resize',resize)
 },[])
 function navigate(view:View){
 setView(view);if(innerWidth<1000)setLeft(false)
 if(innerWidth<1200)setRight(false)
 show(null)
 }
 const c=s.chats.find(q=>q.id===s.current)??s.chats[0]
 const char=s.characters.find(x=>x.id===c?.character)
 const model:Model=c?overrideModel(catalog[c.provider].find(q=>q.id===c.model)??(c.provider==='Ollama'?ollamaModel(c.model,{}):routerModel({id:c.model},c.provider,catalog.OpenRouter)),s.overrides[modelKey(c)]):routerModel({id:''})
 function patch(change:Partial<Chat>){update(d=>Object.assign(d.chats.find(x=>x.id===c.id)!,change))}
 function newChat(id:string){
 const character=s.characters.find(x=>x.id===id)!
 const greetings=[character.first_mes,...character.alternate_greetings??[]].filter(Boolean).map(text=>({text:text!}))
 const chat:Chat={id:createId(),character:id,title:character.name,provider:c?.provider??'OpenRouter',model:c?.model??catalog.OpenRouter[0]?.id??'',preset:c?.preset??s.presets[0]?.id,messages:greetings.length?[{id:createId(),role:'assistant',...greetings[0],variants:greetings}]:[]}
 update(d=>{d.current=chat.id;d.chats.unshift(chat)})
 navigate('chronicles')
 }
 async function send(text:string,images:string[],regenerate?:string){
 if(controller.current||!c)return
 if(!c.model){setNotice(t('chooseModel'));return}
 const ac=new AbortController();controller.current=ac
 const start=performance.now()
 if(!regenerate)update(d=>d.chats.find(q=>q.id===c.id)!.messages.push({id:createId(),role:'user',text,images}))
 const chat=latest.current.chats.find(q=>q.id===c.id)!
 const plan=prompt(latest.current,{...chat,messages:regenerate?chat.messages.slice(0,chat.messages.findIndex(x=>x.id===regenerate)):chat.messages},model)
 let phase:Phase='thinking',reply:Version={text:''},promptTokens=0
 const display=()=>setPending({chat:c.id,regenerate,phase,reply:{...reply}})
 display()
 try{
 await stream('generate',{chat:c.id,regenerate},(event,data)=>{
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
 if(reply.text||reply.thought)update(d=>{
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
 return {s,t,c,char,model,update,patch,snapshot,setSnapshot,view,navigate,left,setLeft,right,setRight,modal,show,notice,setNotice,error,newChat,send,pending,stop:()=>controller.current?.abort()}
}
type Controller=ReturnType<typeof useController>
export const Studio=createContext<Controller>(null!)
export const useStudio=()=>useContext(Studio)
