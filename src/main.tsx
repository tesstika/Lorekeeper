import {createRoot} from 'react-dom/client'
import {useState,useLayoutEffect,useRef,useEffect} from 'react'
import {Plus,BookOpen,Users,ContactRound,Settings2,PanelLeft,PanelLeftClose,Search,Archive,ArchiveRestore,Trash2,Pencil,Globe,Flame,Ellipsis} from 'lucide-react'
import {useController,useStudio,Studio,type View} from './studio'
import {load} from './api'
import {SanctumCanvas} from './components/SanctumCanvas'
import {Nocturne} from './components/Nocturne'
import {Inspector} from './components/Inspector'
import {Reading} from './components/Reading'
import {Codex,CodexActions,PickCharacter} from './components/Codex'
import {Settings,Language} from './components/Settings'
import {Icon,Mark,Modal,Portrait,Confirm} from './components/Controls'
import {archiveSweep,disintegrate,reveal} from './motion/choreography'
import type {Chat} from './domain/state'
import './styles.css'
const views={chronicles:BookOpen,characters:Users,personas:ContactRound,settings:Settings2}
function Manage({chat}:{chat:Chat}){
 const {t,update,show}=useStudio()
 const [title,set]=useState(chat.title)
 function rename(){update(d=>Object.assign(d.chats.find(q=>q.id===chat.id)!,{title}));show(null)}
 async function toggleArchive(){
 show(null)
 const el=document.querySelector<HTMLElement>(`[data-chat="${chat.id}"]`)
 await archiveSweep(el)
 update(d=>{const q=d.chats.find(x=>x.id===chat.id);if(q)q.archived=!q.archived})
 }
 async function removeChat(){
 const el=document.querySelector<HTMLElement>(`[data-chat="${chat.id}"]`)
 await disintegrate(el)
 update(d=>{d.chats=d.chats.filter(c=>c.id!==chat.id)})
 }
 return <Modal title={t('chronicles')} footer={<>
 <Icon title={t('remove')} onClick={()=>show(<Confirm action={()=>{void removeChat()}}/>)}><Trash2/></Icon>
 <button type="button" onClick={()=>void toggleArchive()}>{chat.archived?<ArchiveRestore/>:<Archive/>}{t(chat.archived?'restore':'archive')}</button>
 <button type="button" className="primary" disabled={!title.trim()} onClick={rename}><Pencil/>{t('rename')}</button>
 </>}><label>{t('title')}<input value={title} onChange={e=>set(e.target.value)}/></label></Modal>
}
function Rail(){
 const {s,c,view,t,navigate,setLeft,show,update,pending}=useStudio()
 const [query,filter]=useState(''),[status,choose]=useState('all')
 const list=s.chats.filter(q=>(q.title+' '+s.characters.find(a=>a.id===q.character)?.name).toLowerCase().includes(query.toLowerCase())&&(status==='all'||!!q.archived===(status==='archived')))
 return <aside className="rail"><header><Mark className="brandMark"/><h1>Lorekeeper</h1><Icon title={t('navigation')} onClick={()=>setLeft(false)}><PanelLeftClose/></Icon></header>
 <nav>{(Object.keys(views) as View[]).map(k=>{const Symbol=views[k];return <button key={k} data-nav={k} className={view===k?'selected':''} onClick={()=>navigate(k)}><Symbol/>{t(k)}</button>})}</nav>
 <div className="library"><button className="primary" data-action="new-chronicle" onClick={()=>show(<PickCharacter/>)}><Plus/>{t('newChat')}</button>
 <div className="search"><Search/><input placeholder={t('search')} aria-label={t('search')} value={query} onChange={e=>filter(e.target.value)}/></div>
 <div className="tabs">{(['all','active','archived'] as const).map(k=><button key={k} aria-pressed={status===k} onClick={()=>choose(k)}>{t(k)}</button>)}</div></div>
 <div className="entries">{list.map(q=>{
 const person=s.characters.find(p=>p.id===q.character)
 return <div key={q.id} data-chat={q.id} className={'entry '+(q.id===c?.id?'selected':'')}><button onClick={()=>{update(d=>{d.current=q.id});navigate('chronicles')}}><Portrait person={person}/><span><b>{q.title}</b><small>{pending?.chat===q.id?t('running'):person?.name}</small></span></button><Icon title={t('more')} onClick={()=>show(<Manage chat={q}/>)}><Ellipsis/></Icon></div>
 })}{!list.length&&<p>{t('empty')}</p>}</div>
 <Nocturne phase={pending?.phase||'idle'} active={s.ambience!=='still'&&s.intensity>0}/>
 <div className="foot"><Globe/><Language compact/><button onClick={()=>navigate('settings')}><Flame/>{t(s.ambience)}</button></div></aside>
}
function Layout(){
 const {s,theme,c,t,view,left,setLeft,right,setRight,pending,modal,notice,show}=useStudio()
 const reading=view==='chronicles'&&!!c
 const ref=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>reveal(ref.current),[view])
 useEffect(()=>{
 function dismiss(e:KeyboardEvent){
 if(e.key==='Escape'&&!modal&&!document.querySelector('[data-choice-portal]')){
 if(innerWidth<1000)setLeft(false)
 if(innerWidth<1200)setRight(false)
 }
 }
 document.addEventListener('keydown',dismiss);return ()=>document.removeEventListener('keydown',dismiss)
 },[modal])
 return <><SanctumCanvas ambience={s.ambience} intensity={s.intensity} phase={pending?.phase||'idle'} theme={theme}/>
 <div className={'studio '+(left?'left ':'')+(reading&&right?'right':'')}>
 <div className="side start" inert={!left}><Rail/></div>
 <div className="center" ref={ref}>{reading?<Reading/>:<main className="page"><header>{!left&&<Icon title={t('navigation')} onClick={()=>setLeft(true)}><PanelLeft/></Icon>}<h1>{t(view==='characters'?'codex':view)}</h1>{(view==='characters'||view==='personas')&&<CodexActions/>}</header>
 <div className="pageBody" key={view}>{view==='chronicles'?<button className="primary" onClick={()=>show(<PickCharacter/>)}><Plus/>{t('newChat')}</button>:view==='settings'?<Settings/>:<Codex/>}</div></main>}</div>
 <div className="side end" inert={!reading||!right}>{reading&&<Inspector/>}</div>
 <div className="shade" onClick={e=>{if(document.querySelector('[data-choice-portal]')||(e.target instanceof Element&&e.target.closest('[data-choice-portal]')))return;if(innerWidth<1000)setLeft(false);if(innerWidth<1200)setRight(false)}}/>
 </div>{modal}{notice&&<div role="status" className="toast">{notice}</div>}</>
}
function App({initial}:{initial:Awaited<ReturnType<typeof load>>}){
 return <Studio.Provider value={useController(initial)}><Layout/></Studio.Provider>
}
const root=createRoot(document.getElementById('root')!)
load().then(initial=>root.render(<App initial={initial}/>)).catch(()=>root.render(<p role="alert">Lorekeeper · {navigator.language.startsWith('ru')?'Ошибка подключения':'Connection failed'}</p>))
