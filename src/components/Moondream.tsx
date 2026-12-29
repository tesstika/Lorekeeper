import {useLayoutEffect,useRef,useState} from 'react'
import {stream} from '../api'
import {useStudio} from '../studio'
import type {Catalog} from '../domain/state'

export type PullProgress={status:string;percent:number;completed:number;total:number}

export function hasMoondream(catalog:Catalog){
 return catalog.Ollama.some(m=>m.id.split(':')[0]==='moondream')
}

export function formatBytes(bytes:number){
 if(bytes<=0)return '0 B'
 const units=['B','KB','MB','GB','TB']
 const i=Math.min(units.length-1,Math.floor(Math.log(bytes)/Math.log(1024)))
 const val=bytes/1024**i
 return (i>=3?val.toFixed(1):i>=2?val.toFixed(val>=100?0:1):Math.round(val))+' '+units[i]
}

export function PullMeter({label,progress,onCancel}:{label:string;progress:PullProgress;onCancel?:()=>void}){
 const {t}=useStudio()
 const indeterminate=progress.percent<100&&(progress.total<=0||progress.completed<=0)
 const stat=progress.total>0
  ?`${formatBytes(progress.completed)} / ${formatBytes(progress.total)} · ${progress.percent}%`
  :progress.percent>=100?'100%':''
 return <div className="pullProgress">
  <div className="pullHead">
   <span className="pullStage">{progress.status||t('loading')}</span>
   {stat&&<small className="pullStat">{stat}</small>}
   {onCancel&&<button type="button" className="pullCancel" onClick={onCancel}>{t('cancel')}</button>}
  </div>
  <div className="progressTrack" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}>
   <div className={'progressFill'+(indeterminate?' indeterminate':'')} style={indeterminate?undefined:{width:progress.percent+'%'}}/>
  </div>
 </div>
}

export function useMoondream(){
 const {t,snapshot,applyLocal,error}=useStudio()
 const active=useRef<AbortController|null>(null)
 const [progress,setProgress]=useState<PullProgress|null>(null)
 const [pullError,setPullError]=useState('')
 useLayoutEffect(()=>()=>active.current?.abort(),[])
 async function download(onInstalled:()=>void){
  if(active.current)return
  const ac=new AbortController()
  active.current=ac
  setPullError('')
  setProgress({status:t('loading'),percent:0,completed:0,total:0})
  let installed=false,done=false
  try{
   await stream('pull',{tag:'moondream'},(event,data)=>{
    if(ac.signal.aborted)return
    if(event==='progress')setProgress({
     status:data.status||t('loading'),
     percent:data.percent??0,
     completed:data.completed??0,
     total:data.total??0
    })
    if(event==='catalog'&&hasMoondream(data.catalog)){
     installed=true
     applyLocal(data.catalog.Ollama,data.version)
    }
    if(event==='done')done=true
   },ac.signal)
   if(ac.signal.aborted)return
   if(!installed||!done)throw Error('providerError')
   onInstalled()
  }catch(e){
   if(!ac.signal.aborted)setPullError(error(e))
  }finally{active.current=null;setProgress(null)}
 }
 const meter=progress&&<PullMeter label="Moondream2" progress={progress}/>
 return {installed:hasMoondream(snapshot.catalog),download,progress,meter,pullError,cancel:()=>active.current?.abort()}
}
