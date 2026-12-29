import {useEffect,useLayoutEffect,useRef,useState,useId,type ReactNode,type ButtonHTMLAttributes} from 'react'
import {createPortal} from 'react-dom'
import {Check,ChevronDown,X,Search,Flame} from 'lucide-react'
import {useStudio} from '../studio'
import type {Person} from '../domain/state'
import type {Key} from '../i18n'
export function Icon({title,children,...rest}:ButtonHTMLAttributes<HTMLButtonElement>){
 return <button type="button" className="icon" title={title} aria-label={title} {...rest}>{children}</button>
}
export function Mark({className}:{className?:string}){
 return <svg className={className} aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="var(--accent)">
 <path d="M24 2 43 23 24 46 5 23Z M24 8 33 23 24 40 15 23Z M2 23h44"/>
 <path stroke="var(--secondary)" fill="var(--secondary)" d="M24 12q1 10 10 11-9 1-10 11-2-10-10-11 9-1 10-11"/>
 </svg>
}
export function Portrait({person}:{person?:Person}){
 return person?.avatar?<img className="avatar" alt="" src={person.avatar}/>:<Mark className="avatar"/>
}
export function Field({label,stacked=false,children}:{label:string;stacked?:boolean;children:ReactNode}){
 return <div className={'field'+(stacked?' stacked':'')}><span>{label}</span>{children}</div>
}
export function Range({label,value,min=0,max,step=1,display,onChange}:{label:string;value:number;min?:number;max:number;step?:number;display?:string;onChange:(v:number)=>void}){
 return <label className="range"><span>{label}<output>{display??value}</output></span><input aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={e=>onChange(+e.target.value)}/></label>
}
export type Option=string|[string,string,string?]
export function Choice({label,value,options,onChange,search=false,compact=false,stacked=false,translate}:{translate?:import('../i18n').T;label:string;value:string;options:Option[];onChange:(v:string)=>void;search?:boolean;compact?:boolean;stacked?:boolean}){
 const studio=useStudio()
 const t=translate??studio.t
 const [open,toggle]=useState(false),[query,filter]=useState(''),[index,setIndex]=useState(0)
 const anchor=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null)
 const id=useId()
 const all=options.map(x=>typeof x==='string'?[x,x]:x)
 const items=all.filter(x=>x[1]!.toLowerCase().includes(query.toLowerCase()))
 const close=(focus=true)=>{toggle(false);if(focus)anchor.current?.focus({preventScroll:true})}
 function start(){filter('');setIndex(Math.max(0,all.findIndex(x=>x[0]===value)));toggle(true)}
 function choose(i:number){if(items[i]){onChange(items[i][0]!);close()}}
 useLayoutEffect(()=>{
 if(!open)return
 const el=menu.current!,trigger=anchor.current!
 const place=()=>{
 const r=trigger.getBoundingClientRect()
 const vh=window.visualViewport?.height??innerHeight
 const vw=window.visualViewport?.width??innerWidth
 const width=Math.min(vw-20,Math.max(r.width,search?330:175))
 const up=vh-r.bottom<240&&r.top>vh-r.bottom
 Object.assign(el.style,{left:Math.max(10,Math.min(vw-width-10,r.left))+'px',width:width+'px',top:up?'auto':r.bottom+5+'px',bottom:up?innerHeight-r.top+5+'px':'auto',maxHeight:Math.min(340,Math.max(160,(up?r.top:vh-r.bottom)-16))+'px'})
 }
 place()
 if(search)input.current?.focus({preventScroll:true})
 function outside(e:Event){
 const target=e.target as Node|null
 if(target&&(el.contains(target)||trigger.contains(target)))return
 if(target instanceof Element&&target.closest('[data-choice-portal]'))return
 close(false)
 }
 document.addEventListener('pointerdown',outside,true);window.addEventListener('resize',place);window.visualViewport?.addEventListener('resize',place);document.addEventListener('scroll',place,true)
 return ()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('resize',place);window.visualViewport?.removeEventListener('resize',place);document.removeEventListener('scroll',place,true)}
 },[open,search])
 useLayoutEffect(()=>{if(open)document.getElementById(id+index)?.scrollIntoView({block:'nearest'})},[index,open])
 function key(e:React.KeyboardEvent){
 if(!open&&['Escape','Tab','Home','End'].includes(e.key))return
 if(e.key==='Tab'){close(false);return}
 if(!['ArrowDown','ArrowUp','Home','End','Enter','Escape',' '].includes(e.key)||search&&e.target===input.current&&e.key===' ')return
 e.preventDefault();e.stopPropagation()
 if(e.key==='Escape'){close();return}
 if(!open)return start()
 if(e.key==='Enter'||e.key===' ')choose(index)
 else setIndex(Math.max(0,Math.min(items.length-1,e.key==='Home'?0:e.key==='End'?items.length-1:index+(e.key==='ArrowDown'?1:-1))))
 }
 const control=<button ref={anchor} className={'choice'+(compact?' compact':'')} type="button" role="combobox" aria-label={label} aria-expanded={open} aria-controls={open?id:undefined} aria-activedescendant={open?id+index:undefined} onClick={()=>open?close():start()} onKeyDown={key}><span>{all.find(x=>x[0]===value)?.[1]||value||t('select')}</span><ChevronDown/></button>
 const popup=open&&createPortal(<div ref={menu} className="options" data-choice-portal="true" onPointerDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onKeyDown={key}>{search&&<div className="optionsSearch"><div className="search"><Search/><input ref={input} aria-label={t('find')} value={query} placeholder={t('find')} onChange={e=>{filter(e.target.value);setIndex(0)}}/></div></div>}<div id={id} role="listbox" aria-label={label}>
 {items.map(([v,name,tag],i)=><div key={v} id={id+i} role="option" aria-selected={value===v} className={index===i?'hot':''} onPointerDown={e=>e.preventDefault()} onClick={()=>choose(i)}><span>{name}{tag&&<small>{tag}</small>}</span>{value===v&&<Check/>}</div>)}
 {!items.length&&<p>{t('noMatches')}</p>}</div></div>,document.body)
 return <>{compact?control:<Field label={label} stacked={stacked}>{control}</Field>}{popup}</>
}
export function Modal({title,children,footer,className='',headerExtra,translate,dismiss}:{title:string;children:ReactNode;footer?:ReactNode;className?:string;headerExtra?:ReactNode;translate?:import('../i18n').T;dismiss?:()=>void}){
 const studio=useStudio()
 const t=translate??studio.t,show=dismiss??studio.show
 const panel=useRef<HTMLDivElement>(null)
 useEffect(()=>{
 const prev=document.activeElement as HTMLElement
 if(!panel.current?.contains(prev))panel.current?.focus({preventScroll:true})
 function keyboard(e:KeyboardEvent){
 if(document.querySelector('[data-choice-portal]'))return
 if(e.key==='Escape')show(null)
 if(e.key==='Tab'){
 const controls=panel.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input:not([type=hidden]),textarea')
 const first=controls[0],last=controls[controls.length-1]
 if(e.shiftKey&&(document.activeElement===first||document.activeElement===panel.current)){e.preventDefault();last?.focus()}
 else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}
 }
 }
 document.addEventListener('keydown',keyboard)
 return ()=>{document.removeEventListener('keydown',keyboard);prev?.focus({preventScroll:true})}
 },[])
 return createPortal(<div className="scrim" onMouseDown={e=>{if(e.target===e.currentTarget&&!(e.target instanceof Element&&e.target.closest('[data-choice-portal]')))show(null)}}><div role="dialog" aria-modal aria-label={title} tabIndex={-1} ref={panel} className={'modal'+(className?' '+className:'')}><header><h2>{title}</h2>{headerExtra}<Icon title={t('close')} onClick={()=>show(null)}><X/></Icon></header><div className="modalBody">{children}</div>{footer&&<footer className="modalFoot">{footer}</footer>}</div></div>,document.body)
}
export function Confirm({action,detail,children,cta='remove',title='confirm'}:{action:()=>void;detail?:Key;children?:ReactNode;cta?:Key;title?:Key}){
 const {t,show}=useStudio()
 return <Modal className="eraseModal" title={t(title)} footer={<><button onClick={()=>show(null)}>{t('cancel')}</button><button className="danger" onClick={()=>{action();show(null)}}><Flame/>{t(cta)}</button></>}>
 <div className="ashCrest" aria-hidden="true"><span><Flame/></span></div>
 {children}{detail&&<p className="eraseWarning">{t(detail)}</p>}</Modal>
}
