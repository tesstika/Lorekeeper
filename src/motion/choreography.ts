import {animate,createTimeline,stagger,createAnimatable,engine} from 'animejs'
import {createDrawable} from 'animejs/svg'
export const reduced=matchMedia('(prefers-reduced-motion: reduce)')
engine.useDefaultMainLoop=false
export function motion(){return !reduced.matches&&document.documentElement.dataset.motion!=='off'}
export function reveal(root:Element|null){
 if(!root||!motion())return
 const targets=root.querySelectorAll('.card,.entry,.section')
 const tl=createTimeline().add(root,{opacity:[.55,1],duration:220})
 if(targets.length)tl.add(targets,{opacity:[0,1],y:[8,0],delay:stagger(45),duration:380,ease:'out(3)'},0)
 return ()=>{tl.revert()}
}
export function entrance(el:HTMLElement|null){
 if(!el||!motion())return
 const tl=createTimeline().add(el,{opacity:[.35,1],y:[6,0],duration:360,ease:'out(3)'})
 const seal=el.querySelector('.seal')
 if(seal)tl.add(seal,{opacity:[0,1],duration:320},200)
 return ()=>{tl.revert()}
}
export function trace(path:SVGPathElement){
 if(!motion())return
 const a=animate(createDrawable(path),{draw:['0 0','0 1'],duration:950,ease:'inOut(2)'})
 return ()=>{a.revert()}
}
export function fold(el:HTMLDivElement,open:boolean){
 const height=open?el.scrollHeight:0
 if(!motion()){el.style.height=height+'px';return}
 const a=animate(el,{height,duration:260,ease:'out(3)',onComplete:()=>{if(open)el.style.height='auto'}})
 return ()=>{a.cancel()}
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
 return ()=>{a.revert();el.removeEventListener('pointermove',move);el.removeEventListener('pointerleave',leave)}
}
