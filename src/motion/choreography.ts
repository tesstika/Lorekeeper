import {animate,createTimeline,stagger,createAnimatable,engine} from 'animejs'
import {createDrawable} from 'animejs/svg'
export const reduced=matchMedia('(prefers-reduced-motion: reduce)')
engine.useDefaultMainLoop=false
// Resolve user actions synchronously if the render loop stops mid-transition.
const pending=new Set<()=>void>()
export function finishMotion(){
 for(const finish of pending)finish()
 pending.clear()
}
function untilStopped(cleanup:()=>void){
 pending.add(cleanup)
 return ()=>{if(pending.delete(cleanup))cleanup()}
}
export function motion(){return !reduced.matches&&document.documentElement.dataset.motion!=='off'}
export function reveal(root:Element|null){
 if(!root||!motion())return
 const targets=root.querySelectorAll('.card,.entry,.section')
 const tl=createTimeline().add(root,{opacity:[.55,1],duration:220})
 if(targets.length)tl.add(targets,{opacity:[0,1],y:[8,0],delay:stagger(45),duration:380,ease:'out(3)'},0)
 return untilStopped(()=>{tl.revert()})
}
export function entrance(el:HTMLElement|null){
 if(!el||!motion())return
 const tl=createTimeline().add(el,{opacity:[.35,1],y:[6,0],duration:360,ease:'out(3)'})
 return untilStopped(()=>{tl.revert()})
}
export function trace(path:SVGPathElement){
 if(!motion())return
 const a=animate(createDrawable(path),{draw:['0 0','0 1'],duration:950,ease:'inOut(2)'})
 return untilStopped(()=>{a.revert()})
}
export function fold(el:HTMLDivElement,open:boolean){
 const height=open?el.scrollHeight:0
 if(!motion()){el.style.height=height+'px';return}
 const a=animate(el,{height,duration:260,ease:'out(3)',onComplete:()=>{if(open)el.style.height='auto'}})
 const finish=()=>{a.cancel();el.style.height=open?'auto':'0px'}
 return untilStopped(finish)
}
export function tilt(el:HTMLElement){
 if(!motion())return
 const a=createAnimatable(el,{rotateX:300,rotateY:300,ease:'out(3)'})
 const move=(e:PointerEvent)=>{
 const r=el.getBoundingClientRect()
 a.rotateX((.5-(e.clientY-r.top)/r.height)*6)
 a.rotateY(((e.clientX-r.left)/r.width-.5)*6)
 }
 const leave=()=>{a.rotateX(0);a.rotateY(0)}
 el.addEventListener('pointermove',move);el.addEventListener('pointerleave',leave)
 return untilStopped(()=>{a.revert();el.removeEventListener('pointermove',move);el.removeEventListener('pointerleave',leave)})
}
export function ritualEntrance(root:HTMLElement|null){
 if(!root||!motion())return
 const cards=root.querySelectorAll('.ritualCard')
 const crest=root.querySelectorAll<SVGGeometryElement>('.crestLine')
 const tl=createTimeline()
 if(crest.length)tl.add(createDrawable(crest),{draw:['0 0','0 1'],duration:780,delay:stagger(80),ease:'out(3)'},0)
 const iris=animate(root.querySelectorAll('.crestIris'),{scale:[.85,1.3],opacity:[.65,1],delay:700,duration:2600,alternate:true,loop:true,ease:'inOut(2)'})
 const stars=animate(root.querySelectorAll('.crestStar'),{scale:[.7,1.18],opacity:[.45,1],delay:stagger(1100,{start:680}),duration:2200,alternate:true,loop:true,ease:'inOut(2)'})
 const gleam=animate(root.querySelectorAll('.crestGleam'),{opacity:[0,.9,0],scaleX:[.55,.82],delay:860,duration:4400,alternate:true,loop:true,ease:'inOut(2)'})
 if(cards.length)tl.add(cards,{opacity:[0,1],y:[10,0],scale:[.97,1],delay:stagger(55),duration:360,ease:'out(3)'},60)
 return untilStopped(()=>{iris.revert();stars.revert();gleam.revert();tl.revert()})
}
export function spotlight(el:HTMLElement|null){
 if(!el||!motion())return
 const edge=getComputedStyle(el).getPropertyValue('--edge').trim()
 const a=animate(el,{boxShadow:['0 0 0 '+edge+'00','0 0 23px '+edge+'66','0 0 0 '+edge+'00'],duration:950})
 return untilStopped(()=>a.revert())
}
export function bloom(el:HTMLElement|null):Promise<void>{
 if(!el||!motion())return Promise.resolve()
 return new Promise(resolve=>{
 const finish=()=>{pending.delete(finish);a.revert();resolve()}
 const a=animate(el,{scale:[1,1.03,1],filter:['brightness(1)','brightness(1.32)','brightness(1)'],duration:280,ease:'out(3)',onComplete:finish})
 pending.add(finish)
 })
}
export function archiveSweep(el:HTMLElement|null):Promise<void>{
 if(!el||!motion())return Promise.resolve()
 const h=el.getBoundingClientRect().height
 el.style.overflow='hidden'
 el.style.height=h+'px'
 return new Promise(resolve=>{
 const finish=()=>{pending.delete(finish);tl.revert();el.style.overflow='';el.style.height='';resolve()}
 const tl=createTimeline({onComplete:finish})
 pending.add(finish)
 const edge=getComputedStyle(el).getPropertyValue('--edge').trim()
 tl.add(el,{x:[0,22],opacity:[1,.25],boxShadow:['inset 0 0 0 1px '+edge+'00','inset 0 0 0 1px '+edge+'b3'],duration:190,ease:'inOut(2)'})
 tl.add(el,{height:[h,0],opacity:[.25,0],paddingTop:0,paddingBottom:0,marginTop:0,marginBottom:0,duration:170,ease:'out(3)'})
 })
}
export function disintegrate(el:HTMLElement|null):Promise<void>{
 if(!el||!motion())return Promise.resolve()
 const rect=el.getBoundingClientRect()
 if(!rect.width||!rect.height)return Promise.resolve()
 const dpr=Math.min(devicePixelRatio,2)
 const canvas=document.createElement('canvas')
 canvas.width=Math.round(innerWidth*dpr);canvas.height=Math.round(innerHeight*dpr)
 Object.assign(canvas.style,{position:'fixed',inset:'0',width:innerWidth+'px',height:innerHeight+'px',pointerEvents:'none',zIndex:'95'})
 document.body.appendChild(canvas)
 const ctx=canvas.getContext('2d')!
 ctx.scale(dpr,dpr)
 const styles=getComputedStyle(document.documentElement)
 const palette=['--accent','--secondary','--dim','--border-strong'].map(key=>styles.getPropertyValue(key).trim())
 const particles=Array.from({length:115},()=>{
 const ember=Math.random()<.42
 return {
 x:rect.left+Math.random()*rect.width,
 y:rect.top+Math.random()*rect.height,
 vx:(Math.random()-.38)*34,
 vy:-18-Math.random()*46,
 curl:(Math.random()-.5)*2.8,
 size:ember?1.4+Math.random()*2.1:1.1+Math.random()*1.7,
 color:ember?palette[Math.random()<.55?0:1]:palette[Math.random()<.5?2:3],
 ember,
 delay:Math.random()*.22
 }
 })
 const h=rect.height
 el.style.overflow='hidden'
 el.style.height=h+'px'
 const state={t:0}
 return new Promise(resolve=>{
 const finish=()=>{pending.delete(finish);tl.revert();canvas.remove();el.style.overflow='';el.style.height='';resolve()}
 const tl=createTimeline({onComplete:finish})
 pending.add(finish)
 tl.add(el,{opacity:[1,0],scale:[1,.96],duration:260,ease:'in(2)'},0)
 tl.add(el,{height:[h,0],paddingTop:0,paddingBottom:0,marginTop:0,marginBottom:0,duration:280,ease:'out(3)'},210)
 tl.add(state,{t:[0,1],duration:650,ease:'linear',onUpdate:()=>{
 ctx.clearRect(0,0,innerWidth,innerHeight)
 for(const p of particles){
 const local=Math.max(0,(state.t-p.delay)/(1-p.delay))
 if(local<=0||local>=1)continue
 const alpha=(1-local)*(local<.15?local/.15:1)
 const px=p.x+p.vx*local+Math.sin(local*5.5+p.curl)*8
 const py=p.y+p.vy*local-local*local*14
 ctx.globalAlpha=alpha*(p.ember?.92:.7)
 ctx.fillStyle=p.color
 ctx.fillRect(px,py,p.size,p.size)
 }
 ctx.globalAlpha=1
 }},0)
 })
}
