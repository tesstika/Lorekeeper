import {DiceButton,DiceStage,RollCards} from './Dice'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ChevronDown,ChevronLeft,ChevronRight,Copy,Edit3,RefreshCw,Trash2,ImagePlus,SendHorizontal,Square,Brain,Eye,PanelRight,PanelLeft,FileText,X,Sparkles,Download} from 'lucide-react'
import {Prose} from './Prose'
import {useStudio} from '../studio'
import {api} from '../api'
import {hasMoondream,useMoondream} from './Moondream'
import {estimate} from '../domain/context'
import {createId,identity,version,type Version,type Turn} from '../domain/state'
import {Icon,Modal,Confirm,Portrait} from './Controls'
import {abbreviated,Preview,ModeSelect} from './Inspector'
import {entrance,trace,fold} from '../motion/choreography'
function Veil({value,live}:{value:Version;live:boolean}){
 const {t}=useStudio()
 const [open,toggle]=useState(live),[elapsed,tick]=useState(0)
 const path=useRef<SVGPathElement>(null),body=useRef<HTMLDivElement>(null)
 useLayoutEffect(()=>fold(body.current!,open),[open])
 useEffect(()=>trace(path.current!),[open])
 useEffect(()=>{
 if(!live)return
 const start=Date.now(),timer=setInterval(()=>tick(Math.floor((Date.now()-start)/1000)),500)
 return ()=>clearInterval(timer)
 },[live])
 return <div className="veil"><button aria-expanded={open} onClick={()=>toggle(!open)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path ref={path} d="M12 1 21 12 12 23 3 12Z M12 5 15 12 12 19 9 12Z M1 12H23"/></svg>{live?t('thinking'):t('veil')}<small>{value.seconds??elapsed}{t('seconds')}</small><ChevronDown/></button><div ref={body} aria-hidden={!open}><p>{value.thought||'…'}</p></div></div>
}
function Speaker({turn}:{turn:Turn}){
 const {t,s,c,char}=useStudio()
 const user=turn.role==='user'
 const person=user?identity(s,c):char
 return <div className="speaker"><Portrait person={person}/><div>
 <span className="sideCaption">{t(user?'you':'speaker')}</span>
 <h2>{person?.name||t('you')}</h2></div></div>
}
function Edit({turn}:{turn:Turn}){
 const {t,show,editMessage,pending}=useStudio()
 const [text,set]=useState(version(turn).text)
 const isUser=turn.role==='user'
 return <Modal className="editTurn" title={t('editTurn')} footer={<>
 <button type="button" className="ghost" onClick={()=>show(null)}>{t('cancel')}</button>
 <button type="button" className={isUser?'':'primary'} disabled={!!pending} onClick={()=>{show(null);void editMessage(turn.id,text,false)}}>{t('save')}</button>
 {isUser&&<button type="button" className="primary" disabled={!!pending} onClick={()=>{show(null);void editMessage(turn.id,text,true)}}><RefreshCw/>{t('saveAndRegen')}</button>}
 </>}>
 <div className="editHead"><Speaker turn={turn}/><small>{Array.from(text).length} {t('charCount')} · ≈ {estimate(text)} {t('tokens')}</small></div>
 <textarea aria-label={t('editTurn')} autoFocus value={text} rows={7} onChange={e=>set(e.target.value)}/>
 {isUser&&<p className="editHint">{t('regenWarning')}</p>}
 </Modal>
}
function MoondreamConsent({text,onContinue}:{text:string;onContinue:(withImages:boolean)=>void}){
 const {t,show}=useStudio()
 const {download,meter,cancel}=useMoondream()
 return <Modal title={t('moondreamMissingTitle')} footer={meter?<button type="button" onClick={cancel}>{t('cancel')}</button>:<>
 <button type="button" onClick={()=>show(null)}>{t('cancel')}</button>
 {text.trim()&&<button type="button" onClick={()=>{show(null);onContinue(false)}}>{t('sendWithoutCaption')}</button>}
 <button type="button" className="primary" onClick={()=>void download(()=>{show(null);onContinue(true)})}><Download/>{t('downloadMoondreamNow')}</button>
 </>}>
 <p>{t('moondreamMissingBody')}</p>
 {meter}
 </Modal>
}
function Images({images,remove}:{images?:string[];remove?:(i:number)=>void}){
 const {t,show}=useStudio()
 return images?.length?<div className="images">{images.map((url,i)=><div key={i}><button onClick={()=>show(<Modal title={t('image')}><img className="full" src={url}/></Modal>)}><img alt={t('image')} src={url}/></button>{remove&&<Icon title={t('remove')} onClick={()=>remove(i)}><X/></Icon>}</div>)}</div>:null
}
function Message({turn,live=false}:{turn:Turn;live?:boolean}){
 const {t,s,c,char,patch,show,send,pending,setNotice,error}=useStudio()
 const person=turn.role==='user'?identity(s,c):char
 const v=version(turn),index=turn.index??0,n=turn.variants?.length??1
 const ref=useRef<HTMLElement>(null)
 useLayoutEffect(()=>entrance(ref.current),[])
 function select(i:number){patch({messages:c.messages.map(m=>m.id===turn.id?{...m,index:(i+n)%n}:m)})}
 async function copy(){
 try{
 if(navigator.clipboard)await navigator.clipboard.writeText(v.text)
 else{const tmp=document.createElement('textarea');tmp.value=v.text;document.body.append(tmp);tmp.select();document.execCommand('copy');tmp.remove()}
 setNotice(t('copied'))
 }catch(e){error(e)}
 }
 return <article className={turn.role+(live?' live':'')} ref={ref}>
 <Portrait person={person}/><div className="body">
 <div className="byline"><b>{turn.role==='system'?t('system'):person?.name||t('you')}</b>{turn.role==='user'?<small>{t('you')}</small>:<Sparkles className="spark"/>}
 {!live&&<div className="actions">
 <Icon title={t('copy')} onClick={copy}><Copy/></Icon>
 <Icon data-action="edit-message" disabled={!!pending} title={t('edit')} onClick={()=>show(<Edit turn={turn}/>)}><Edit3/></Icon>
 {turn.role==='assistant'&&<Icon disabled={!!pending} title={t('regenerate')} onClick={()=>send('',[],turn.id)}><RefreshCw/></Icon>}
 <Icon data-action="delete-message" disabled={!!pending} title={t('remove')} onClick={()=>show(<Confirm title="deleteTurn" cta="deleteTurn" detail="messageWarning" action={()=>patch({messages:c.messages.filter(x=>x.id!==turn.id)})}>
 <div className="erasePreview"><Speaker turn={turn}/><div className="quoteExcerpt"><Prose text={v.text||t('image')}/></div></div>
 </Confirm>)}><Trash2/></Icon>
 </div>}</div>
 {v.reasoningHidden?<small className="reasoningHint" role="status">{t('reasoningHidden')}</small>:
 (v.thought||live&&!v.text)&&<Veil value={v} live={live&&!v.text}/>}
 <Prose text={v.text}/>{!live&&<RollCards rolls={v.rolls} t={t}/>}<Images images={turn.images}/>
 {n>1&&<div className="variants"><Icon title={t('previous')} onClick={()=>select(index-1)}><ChevronLeft/></Icon>{index+1} / {n}<Icon title={t('next')} onClick={()=>select(index+1)}><ChevronRight/></Icon></div>}
 </div></article>
}
function Composer(){
 const {t,s,c,model,snapshot,show,send,stop,pending,error,update}=useStudio()
 const [text,set]=useState(''),[images,setImages]=useState<string[]>([]),[loading,wait]=useState(false)
 const input=useRef<HTMLInputElement>(null),area=useRef<HTMLTextAreaElement>(null)
 useLayoutEffect(()=>{const el=area.current!;el.style.height='auto';el.style.height=Math.min(el.scrollHeight,160)+'px'},[text])
 function dispatch(msgText:string,msgImages:string[]){
 void send(msgText,msgImages);set('');setImages([])
 }
 function submit(){
 if((!text.trim()&&!images.length)||pending||loading||!c.model)return
 const installed=hasMoondream(snapshot.catalog)
 if(images.length&&!model.supportsVision&&s.caption&&!installed){
 const snapText=text,snapImages=[...images]
 show(<MoondreamConsent text={snapText} onContinue={withImages=>dispatch(snapText,withImages?snapImages:[])}/>)
 return
 }
 dispatch(text,images)
 }
 async function upload(files:File[]){
 wait(true)
 try{for(const file of files){const url=await api('upload',file);setImages(arr=>[...arr,url])}}catch(e){error(e)}finally{wait(false)}
 }
 return <div className="ground"><div className="composer">
 <Images images={images} remove={i=>setImages(images.filter((_,j)=>i!==j))}/>
 <textarea ref={area} rows={1} placeholder={t('write')} value={text} onChange={e=>set(e.target.value)} onPaste={e=>{if(e.clipboardData.files.length)void upload([...e.clipboardData.files])}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!e.shiftKey&&(!s.ctrl||e.ctrlKey||e.metaKey)){e.preventDefault();submit()}}}/>
 <div className="tools"><input type="file" accept="image/*" hidden multiple ref={input} onChange={e=>{void upload([...e.target.files??[]]);e.target.value=''}}/>
 <Icon title={t('attach')} onClick={()=>input.current?.click()}><ImagePlus/></Icon>
 <DiceButton t={t} disabled={!!pending} report={error} commit={roll=>update(d=>d.chats.find(q=>q.id===c.id)?.messages.push({role:'user',text:'',id:createId(),rolls:[roll]}))}/>
 <div className="quick">{model.supportsThinking&&<Brain/>}<ModeSelect compact/></div>
 <kbd className="hint">{loading?t('loading'):(s.ctrl?'Ctrl + Enter':'Enter')+' ↵'}</kbd>
 <button className="primary" disabled={!pending&&(!model.id||loading||(!text.trim()&&!images.length))} onClick={pending?stop:submit}>{pending?<><Square/>{t('stop')}</>:<>{t('send')}<SendHorizontal/></>}</button></div>
 </div></div>
}
export function Reading(){
 const {c,t,char,model,show,pending,left,setLeft,right,setRight}=useStudio()
 const scroll=useRef<HTMLDivElement>(null),timeline=useRef<HTMLDivElement>(null),pinned=useRef(true),dims=useRef({h:0,sh:0})
 const active=pending?.chat===c.id?pending:null
 useLayoutEffect(()=>{pinned.current=true},[c.id])
 useLayoutEffect(()=>{
 const el=scroll.current!
 if(pinned.current)el.scrollTop=el.scrollHeight
 dims.current={h:el.clientHeight,sh:el.scrollHeight}
 },[c.id,c.messages.length,active?.reply.text,active?.reply.thought])
 useEffect(()=>{
 const el=scroll.current!,inner=timeline.current!
 const sync=()=>{
 if(pinned.current)el.scrollTop=el.scrollHeight
 dims.current={h:el.clientHeight,sh:el.scrollHeight}
 }
 const ro=new ResizeObserver(sync)
 ro.observe(el);ro.observe(inner)
 void document.fonts?.ready.then(sync)
 return ()=>ro.disconnect()
 },[c.id])
 return <main className="reading"><DiceStage scene={c.id} rolls={c.messages.flatMap(m=>version(m).rolls??[])} t={t}><header>
 {!left&&<Icon title={t('navigation')} onClick={()=>setLeft(true)}><PanelLeft/></Icon>}
 <Portrait person={char}/><div className="headline"><h2>{char?.name}</h2><div className="metadata"><span>{model.id.split('/').pop()||t('select')}</span><small>{abbreviated(model.contextLength)}</small>{model.supportsThinking&&<small><Brain/>{t('thinking')}</small>}{model.supportsVision&&<small><Eye/>{t('vision')}</small>}</div></div>
 <Icon data-action="preview" title={t('preview')} onClick={()=>show(<Preview/>)}><FileText/></Icon>
 {!right&&<Icon data-action="inspector" title={t('inspector')} onClick={()=>setRight(true)}><PanelRight/></Icon>}
 </header>
 <div className="scroll" ref={scroll} onScroll={e=>{
 const el=e.currentTarget
 if(el.clientHeight===dims.current.h&&el.scrollHeight===dims.current.sh)pinned.current=el.scrollHeight-el.scrollTop-el.clientHeight<60
 else{dims.current={h:el.clientHeight,sh:el.scrollHeight};if(pinned.current)el.scrollTop=el.scrollHeight}
 }}>
 <div className="timeline" ref={timeline}><div className="chapter"><span>✦</span>{c.title}<span>✦</span></div>
 {c.messages.map(m=>active?.regenerate===m.id?<Message key="regen" live turn={{...active.reply,id:'pending',role:'assistant'}}/>:<Message key={m.id} turn={m}/>)}
 {active&&!active.regenerate&&<Message live turn={{...active.reply,id:'pending',role:'assistant'}}/>}
 </div></div><Composer key={c.id}/></DiceStage></main>
}
