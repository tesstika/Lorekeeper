import {useEffect,useId,useRef} from 'react'
import {animate,stagger} from 'animejs'
import {createDrawable} from 'animejs/svg'
import {motion,reduced} from '../motion/choreography'
import type {Phase} from './SanctumCanvas'
const stars:Array<[number,number,number]>=[[134,46,1],[201,78,.9],[56,66,.88],[235,47,.8],[94,101,.78]]
const dots:Array<[number,number,number]>=[[18,58,1.1],[42,38,.9],[78,44,1.2],[112,30,.85],[166,35,1.1],[184,54,.9],[216,38,1.1],[252,70,.9],[64,90,.85],[176,94,.9],[228,100,.85]]
export function Nocturne({phase,active}:{phase:Phase;active:boolean}){
 const ref=useRef<SVGSVGElement>(null)
 const uid=useId().replace(/:/g,'')
 const skyId='sky-'+uid,slopeId='slope-'+uid,haloId='halo-'+uid,treeId='tree-'+uid
 useEffect(()=>{
 const svg=ref.current
 if(!svg||!active)return
 const cleanups:Array<()=>void>=[]
 const reset=()=>cleanups.splice(0).forEach(fn=>fn())
 function sync(){
 reset()
 if(!motion()||!svg)return
 const orbit=svg.querySelector('.orbit-ring')
 if(orbit){
 const a=animate(orbit,{rotate:'1turn',duration:72000,ease:'linear',loop:true})
 cleanups.push(()=>a.revert())
 }
 const starEls=svg.querySelectorAll('.star-diamond,.star-dot')
 if(starEls.length){
 const a=animate(starEls,{opacity:[.35,1],scale:[.82,1.12],delay:stagger(260),duration:2400,alternate:true,loop:true,ease:'inOut(2)'})
 cleanups.push(()=>a.revert())
 }
 const lines=svg.querySelectorAll<SVGPathElement>('.constellation-line')
 if(lines.length){
 const a=animate(createDrawable(lines),{draw:['0 0','0 1'],opacity:[.25,.85],delay:stagger(420),duration:4200,alternate:true,loop:true,ease:'inOut(2)'})
 cleanups.push(()=>a.revert())
 }
 const halo=svg.querySelector('.moon-halo')
 if(halo){
 const a=animate(halo,{opacity:phase==='idle'?[.36,.68]:[.55,.95],scale:phase==='idle'?[.96,1.06]:[.94,1.16],duration:phase==='idle'?4200:1500,alternate:true,loop:true,ease:'inOut(2)'})
 cleanups.push(()=>a.revert())
 }
 }
 sync()
 reduced.addEventListener('change',sync)
 return ()=>{reduced.removeEventListener('change',sync);reset()}
 },[phase,active])
 return <div className={'nocturne'+(phase!=='idle'?' reactive':'')} aria-hidden="true">
 <svg ref={ref} viewBox="0 14 268 180" preserveAspectRatio="xMidYMid meet">
 <defs>
 <radialGradient id={skyId}><stop stopColor="var(--edge)" stopOpacity=".38"/><stop offset="1" stopColor="var(--rail)" stopOpacity="0"/></radialGradient>
 <radialGradient id={haloId}><stop stopColor="var(--secondary)" stopOpacity=".46"/><stop offset=".55" stopColor="var(--edge)" stopOpacity=".18"/><stop offset="1" stopColor="var(--rail)" stopOpacity="0"/></radialGradient>
 <linearGradient id={slopeId} x2="0" y2="1"><stop stopColor="var(--hover)"/><stop offset="1" stopColor="var(--rail)"/></linearGradient>
 <path id={treeId} d="M0 0l-2 7 1-1-3 6 2-1-4 7 3-1-5 8 6-1v6h4v-6l6 1-5-8 3 1-4-7 2 1-3-6 1 1z" fill="var(--rail)"/>
 </defs>
 <ellipse cx="134" cy="116" rx="185" ry="118" fill={`url(#${skyId})`}/>
 <circle className="moon-halo" cx="134" cy="84" r="46" fill={`url(#${haloId})`}/>
 <g fill="none" stroke="var(--accent)" strokeWidth=".6" opacity=".52">
 <circle cx="134" cy="98" r="61" opacity=".45"/>
 <circle className="orbit-ring" cx="134" cy="98" r="55" strokeDasharray="1.5 3.5"/>
 <path d="M134 18v128M49 98h170" opacity=".28"/>
 <path className="constellation-line" d="M26 84l28-26 33 11 20-38"/>
 <path className="constellation-line" d="M171 50l31 19 34-30 19 23"/>
 </g>
 <path className="crescent" transform="translate(0 -5)" fill="var(--secondary)" d="M146 58a18 18 0 1 0 6 23 15 15 0 0 1-6-23"/>
 {dots.map(([cx,cy,r],i)=><circle key={i} className="star-dot" cx={cx} cy={cy} r={r} fill="var(--accent)" opacity=".6"/>)}
 {stars.map(([x,y,sc],i)=><g key={i} transform={`translate(${x} ${y}) scale(${sc})`}><path className="star-diamond" d="M0-5.5Q.55-.55 3.8 0Q.55.55 0 5.5Q-.55.55-3.8 0Q-.55-.55 0-5.5" fill="var(--accent)"/></g>)}
 <g className="mountains">
 <path fill={`url(#${slopeId})`} stroke="var(--line)" strokeWidth=".7" d="M-5 143 19 126 41 133 74 106 92 123 112 109 133 89 153 112 171 102 189 124 218 109 258 131 277 120v90H-5"/>
 <path fill="var(--panel)" opacity=".88" d="M133 89l-6 15 3 3-18 24 21-13 3 7 8-7 15 7-6-13zm-59 17 2 14-8 8 1 5-15 11 39-20zm97-4 4 17-11 12 25-7zm47 7-5 14 2 3-23 22 43-29z"/>
 <path fill="var(--void)" d="M0 123l28 6 41 21 17-4 32 12 23-9 17-2 39-14 10 5 61-19v92H0"/>
 <path fill="var(--rail)" d="M0 142l50 18 42 3 31 17 65-18 80-20v74H0"/>
 <g>{[[4,119],[13,127],[26,131],[42,138],[58,137],[73,145],[208,141],[229,130],[242,127],[254,131],[266,117]].map(([x,y],i)=><use key={i} href={`#${treeId}`} x={x} y={y}/>)}</g>
 </g>
 </svg>
 </div>
}
