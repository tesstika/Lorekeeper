import {useEffect,useLayoutEffect,useRef,useState,useId,type ReactNode,type ButtonHTMLAttributes} from 'react'
import {createPortal} from 'react-dom'
import {Check,ChevronDown,X,Search} from 'lucide-react'
import {useStudio} from '../studio'
import type {Person} from '../domain/state'
import type {Key} from '../i18n'
export function Icon({title,children,...rest}:ButtonHTMLAttributes<HTMLButtonElement>){
 return <button type="button" className="icon" title={title} aria-label={title} {...rest}>{children}</button>
}
export function Portrait({person}:{person?:Person}){
 return <img className="avatar" alt="" src={person?.avatar||'/mark.svg'}/>
}
export function Field({label,stacked=false,children}:{label:string;stacked?:boolean;children:ReactNode}){
 return <div className={'field'+(stacked?' stacked':'')}><span>{label}</span>{children}</div>
}
export function Range({label,value,min=0,max,step=1,display,onChange}:{label:string;value:number;min?:number;max:number;step?:number;display?:string;onChange:(v:number)=>void}){
 return <label className="range"><span>{label}<output>{display??value}</output></span><input aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={e=>onChange(+e.target.value)}/></label>
}
export type Option=string|[string,string,string?]
export function Choice({label,value,options,onChange,search=false,compact=false,stacked=false}:{label:string;value:string;options:Option[];onChange:(v:string)=>void;search?:boolean;compact?:boolean;stacked?:boolean}){
 const {t}=useStudio()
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
 const width=Math.min(innerWidth-20,Math.max(r.width,search?330:175))
 const up=innerHeight-r.bottom<250&&r.top>innerHeight-r.bottom
 Object.assign(el.style,{left:Math.max(10,Math.min(innerWidth-width-10,r.left))+'px',width:width+'px',top:up?'auto':r.bottom+5+'px',bottom:up?innerHeight-r.top+5+'px':'auto',maxHeight:Math.min(340,(up?r.top:innerHeight-r.bottom)-16)+'px'})
 }
 place()
 if(search)input.current?.focus({preventScroll:true})
 function outside(e:Event){if(!el.contains(e.target as Node)&&!trigger.contains(e.target as Node))close(false)}
 document.addEventListener('pointerdown',outside,true);window.addEventListener('resize',place);document.addEventListener('scroll',place,true)
 return ()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('resize',place);document.removeEventListener('scroll',place,true)}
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
 const popup=open&&createPortal(<div ref={menu} className="options" onKeyDown={key}>{search&&<div className="search"><Search/><input ref={input} aria-label={t('find')} value={query} placeholder={t('find')} onChange={e=>{filter(e.target.value);setIndex(0)}}/></div>}<div id={id} role="listbox" aria-label={label}>
 {items.map(([v,name,tag],i)=><div key={v} id={id+i} role="option" aria-selected={value===v} className={index===i?'hot':''} onPointerDown={e=>e.preventDefault()} onClick={()=>choose(i)}><span>{name}{tag&&<small>{tag}</small>}</span>{value===v&&<Check/>}</div>)}
 {!items.length&&<p>{t('noMatches')}</p>}</div></div>,document.body)
 return <>{compact?control:<Field label={label} stacked={stacked}>{control}</Field>}{popup}</>
}
export function Modal({title,children}:{title:string;children:ReactNode}){
 const {t,show}=useStudio()
 const panel=useRef<HTMLDivElement>(null)
 useEffect(()=>{
 const prev=document.activeElement as HTMLElement
 panel.current?.focus({preventScroll:true})
 function keyboard(e:KeyboardEvent){
 if(document.querySelector('.options'))return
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
 return createPortal(<div className="scrim" onMouseDown={e=>{if(e.target===e.currentTarget)show(null)}}><div role="dialog" aria-modal aria-label={title} tabIndex={-1} ref={panel} className="modal"><header><h2>{title}</h2><Icon title={t('close')} onClick={()=>show(null)}><X/></Icon></header>{children}</div></div>,document.body)
}
export function Confirm({action,detail}:{action:()=>void;detail?:Key}){
 const {t,show}=useStudio()
 return <Modal title={t('confirm')}>{detail&&<p>{t(detail)}</p>}<footer><button onClick={()=>show(null)}>{t('cancel')}</button><button className="danger" onClick={()=>{action();show(null)}}>{t('remove')}</button></footer></Modal>
}
