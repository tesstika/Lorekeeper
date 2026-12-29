import {useEffect,useRef} from 'react'
import {createTimeline,engine} from 'animejs'

import {reduced,finishMotion} from '../motion/choreography'
import type {State} from '../domain/state'
import type {Theme} from '../domain/themes'
export type Phase='idle'|'thinking'|'streaming'
export function SanctumCanvas({ambience,intensity,phase,theme='obsidian'}:{ambience:State['ambience'];intensity:number;phase:Phase;theme?:Theme}){
 const ref=useRef<HTMLCanvasElement>(null)
 const react=useRef<(p:Phase)=>void>(()=>{})
 const recolor=useRef(()=>{})
 const strength=useRef(intensity);strength.current=intensity
 const enabled=ambience!=='still'&&intensity>0
 const current=useRef(phase);current.current=phase
 useEffect(()=>{
 const canvas=ref.current!
 let generation=0,clean=()=>{}
 async function boot(){
 const run=++generation
 clean();clean=()=>{}
 react.current=()=>{};recolor.current=()=>{}
 const still=reduced.matches||!enabled
 document.documentElement.dataset.motion=still?'off':'on'
 canvas.hidden=still
 if(still){finishMotion();return}
 const T=await import('../motion/scene')
 if(run!==generation||reduced.matches)return
 const gl=canvas.getContext('webgl2',{alpha:true,antialias:false})
 if(!gl){
 canvas.hidden=true
 let frame=0
 const tick=(time:number)=>{engine.update(time);frame=requestAnimationFrame(tick)}
 frame=requestAnimationFrame(tick)
 clean=()=>cancelAnimationFrame(frame)
 return
 }
 const renderer=new T.WebGLRenderer({canvas,context:gl,alpha:true})
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(54,1,.1,100)
 camera.position.z=6
 const resize=()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(innerWidth,innerHeight,false)}
 resize();window.addEventListener('resize',resize)
 const points=new Float32Array(360*3)
 for(let i=0;i<points.length;i+=3){points[i]=(Math.random()-.5)*17;points[i+1]=(Math.random()-.5)*10;points[i+2]=Math.random()*5-3}
 const geometry=new T.BufferGeometry()
 const attr=new T.BufferAttribute(points,3);geometry.setAttribute('position',attr)
 const material=new T.PointsMaterial({size:.019,transparent:true,opacity:.46,depthWrite:false,blending:T.AdditiveBlending})
 const dust=new T.Points(geometry,material)
 scene.add(dust)
 const lines=new T.LineBasicMaterial({transparent:true,opacity:.11})
 const paths=new T.BufferGeometry()
 if(ambience==='constellation'){
 const vertices:number[]=[]
 for(let i=0;i<points.length;i+=3)for(let j=i+3;j<points.length;j+=3)
 if(Math.hypot(points[i]-points[j],points[i+1]-points[j+1],points[i+2]-points[j+2])<.9)vertices.push(...points.slice(i,i+3),...points.slice(j,j+3))
 paths.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
 dust.add(new T.LineSegments(paths,lines))
 }
 const texture=document.createElement('canvas');texture.width=texture.height=128
 const ctx=texture.getContext('2d')!,gradient=ctx.createRadialGradient(64,64,0,64,64,64)
 gradient.addColorStop(0,'white');gradient.addColorStop(.28,'rgba(255,255,255,.72)');gradient.addColorStop(.72,'rgba(255,255,255,.14)');gradient.addColorStop(1,'rgba(255,255,255,0)');ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128)
 const map=new T.CanvasTexture(texture)
 const glows=[0,1].map(i=>{
 const mat=new T.SpriteMaterial({map,transparent:true,opacity:.05,blending:T.AdditiveBlending})
 const light=new T.Sprite(mat);light.position.set(i?3:-3,i?-2:2,0);light.scale.setScalar(ambience==='nebula'?10:6);scene.add(light);return mat
 })
 // Recolor the existing materials in place so changing themes preserves the sky and its clock.
 recolor.current=()=>{
 const style=getComputedStyle(canvas)
 const primary=style.getPropertyValue('--accent').trim(),secondary=style.getPropertyValue('--secondary').trim()
 const color=ambience==='embers'?secondary:primary
 material.color.set(color);lines.color.set(color)
 glows[0].color.set(style.getPropertyValue('--edge').trim());glows[1].color.set(secondary)
 }
 recolor.current()
 const pace={speed:1}
 let timeline:ReturnType<typeof createTimeline>|undefined
 react.current=p=>{
 timeline?.cancel()
 timeline=createTimeline({defaults:{duration:900,ease:'inOut(2)'}})
 .add(glows[0],{opacity:p==='thinking'?.32:ambience==='nebula'?.16:.052},0)
 .add(glows[1],{opacity:p==='streaming'?.24:.035},0)
 .add(pace,{speed:p==='thinking'?4:1},0)
 .add(material,{opacity:p==='thinking'?.82:.48},0)
 }
 react.current(current.current)
 let last=performance.now(),frames=0
 canvas.dataset.renderer='three';canvas.dataset.adapter=String(T.threeAdapter.detect?.(material))
 renderer.setAnimationLoop(time=>{
 engine.update(time)
 const dt=Math.max(0,Math.min(time-last,70))*.001*strength.current/100*pace.speed;last=time
 dust.rotation.z+=dt*.009
 if(ambience==='embers'){for(let i=1;i<points.length;i+=3){points[i]+=dt*(.04+i%5*.03);if(points[i]>5)points[i]=-5};attr.needsUpdate=true}
 scene.children[2].scale.setScalar((ambience==='nebula'?10:6)+(current.current==='streaming'?.65*Math.sin(time*.002):0))
 renderer.render(scene,camera)
 canvas.dataset.frames=String(++frames)
 })
 clean=()=>{renderer.setAnimationLoop(null);timeline?.cancel();window.removeEventListener('resize',resize);[geometry,material,lines,paths,map,...glows].forEach(x=>x.dispose());renderer.dispose()}
 }
 void boot();reduced.addEventListener('change',boot)
 return ()=>{generation++;reduced.removeEventListener('change',boot);clean()}
 },[ambience,enabled])
 useEffect(()=>recolor.current(),[theme])
 useEffect(()=>react.current(phase),[phase])
 return <canvas aria-hidden ref={ref} id="sky"/>
}
