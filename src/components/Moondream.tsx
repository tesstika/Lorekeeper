import {useLayoutEffect,useRef,useState} from 'react'
import {stream} from '../api'
import {useStudio} from '../studio'
import type {Catalog} from '../domain/state'

export function hasMoondream(catalog:Catalog){
 return catalog.Ollama.some(m=>m.id.split(':')[0]==='moondream')
}

export function useMoondream(){
 const {t,snapshot,setSnapshot,error}=useStudio()
 const active=useRef<AbortController|null>(null)
 const [progress,setProgress]=useState<{status:string;percent:number}|null>(null)
 useLayoutEffect(()=>()=>active.current?.abort(),[])
 async function download(onInstalled:()=>void){
 if(active.current)return
 const ac=new AbortController()
 active.current=ac
 setProgress({status:t('loading'),percent:0})
 let installed=false,done=false
 try{
 await stream('pull',{tag:'moondream'},(event,data)=>{
 if(ac.signal.aborted)return
 if(event==='progress')setProgress({status:data.status||t('loading'),percent:data.percent??0})
 if(event==='catalog'&&hasMoondream(data.catalog)){
 installed=true
 setSnapshot(x=>({...x,catalog:data.catalog,version:data.version||x.version}))
 }
 if(event==='done')done=true
 },ac.signal)
 if(ac.signal.aborted)return
 if(!installed||!done)throw Error('providerError')
 onInstalled()
 }catch(e){if(!ac.signal.aborted)error(e)}
 finally{active.current=null;setProgress(null)}
 }
 const meter=progress&&<div className="pullProgress">
 <div className="progressTrack" role="progressbar" aria-label="Moondream2" aria-valuenow={progress.percent}><div className="progressFill" style={{width:progress.percent+'%'}}/></div>
 <small>{progress.status} · {progress.percent}%</small>
 </div>
 return {installed:hasMoondream(snapshot.catalog),download,meter,cancel:()=>active.current?.abort()}
}
