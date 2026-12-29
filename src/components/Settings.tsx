import {PullMeter,useMoondream,type PullProgress} from './Moondream'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {RefreshCw,KeyRound,Download,SlidersHorizontal,Brain,Image,BookOpen,Monitor,Plus,Pencil,Trash2,Palette,Copy,Share2} from 'lucide-react'
import {useStudio} from '../studio'
import {api,flush,stream} from '../api'
import {ambience,createId,defaults,type Preset,type State} from '../domain/state'
import {themeCatalog,themeIds} from '../domain/themes'
import {efforts,providers,type Provider,type Mode,type Override} from '../domain/capabilities'
import {Choice,Range,Icon,Modal,Confirm} from './Controls'
import {modelOptions} from './Inspector'
import {modelCount,type Key} from '../i18n'
import {parseOllamaReference} from '../domain/ollamaRef'
const curated=['hf.co/BeaverAI/Rocinante-XL-16B-v1b-GGUF:Q4_K_M','hf.co/jwhisenhunt/Cydonia-24B-v4.3-absolute-heresy-Q4_K_M-GGUF','hf.co/Bluerosesbutterfly/Huihui-Mistral-Small-3.2-24B-Instruct-2506-abliterated-llamacppfixed.i1-Q4_K_M','qwen3:8b','moondream']
function ProviderPanel({p}:{p:Provider}){
 const {t,s,snapshot,setSnapshot,error,setNotice,localStatus,localIssue,applyLocal}=useStudio()
 const [key,setKey]=useState(''),[busy,setBusy]=useState(false),[tag,setTag]=useState(''),[progress,report]=useState('')
 const local=p==='Ollama',configured=snapshot.keys.includes(p)
 const [pulling,setPulling]=useState('')
 const [pullState,setPullState]=useState<PullProgress|null>(null)
 const [pullError,setPullError]=useState('')
 const pullAbort=useRef<AbortController|null>(null)
 useLayoutEffect(()=>()=>pullAbort.current?.abort(),[])
 const resolved=parseOllamaReference(tag)
 async function save(value:string){
 try{
 await api('key',{p,key:value})
 setSnapshot(x=>({...x,keys:[...x.keys.filter(v=>v!==p),...value?[p]:[]]}))
 setKey('');setNotice(t('saved'))
 }catch(e){error(e)}
 }
 async function refresh(pull=false){
 setBusy(true);setPullError('');report(t('loading'))
 const ac=pull?new AbortController():undefined
 if(ac){
 pullAbort.current=ac
 setPullState({status:t('loading'),percent:0,completed:0,total:0})
 }
 function apply(data:any){
 if(local)applyLocal(data.catalog.Ollama,data.version)
 else setSnapshot(x=>({...x,catalog:{...data.catalog,Ollama:x.catalog.Ollama}}))
 }
 try{
 if(pull)await stream('pull',{tag},(event,data)=>{
 if(ac?.signal.aborted)return
 if(event==='status')setPulling(data.tag)
 if(event==='progress')setPullState({status:data.status||t('loading'),percent:data.percent??0,completed:data.completed??0,total:data.total??0})
 if(event==='catalog')apply(data)
 },ac!.signal)
 else apply(await api('refresh',{p}))
 if(!ac?.signal.aborted)report(t('connected'))
 }catch(e){
 if(!ac?.signal.aborted){
 const msg=error(e)
 if(pull)setPullError(msg)
 }
 report('')
 }finally{
 if(pullAbort.current===ac)pullAbort.current=null
 setBusy(false);setPulling('');setPullState(null)
 }
 }
 return <div className="provider" id={local?'ollama':undefined}><div className="inline"><h3>{p}</h3><small className={local||configured?'status ok':'status'}>{local?t('keyless')+(snapshot.version?' · v'+snapshot.version:''):configured?t('configured'):t('notSet')}</small></div>
 {!local?<div className="inline"><input aria-label={p+' '+t('key')} autoComplete="new-password" type="password" placeholder={t('key')} value={key} onChange={e=>setKey(e.target.value)}/><button disabled={!key.trim()} onClick={()=>save(key)}>{t('save')}</button>{configured&&<Icon title={t('remove')} onClick={()=>save('')}><Trash2/></Icon>}</div>:<>
 {localStatus==='offline'&&<p className="warning">{localIssue||t('ollamaOffline')}</p>}
 <Choice label={t('curatedModels')} options={curated} value={curated.includes(tag)?tag:''} onChange={v=>{setTag(v);setPullError('')}}/>
 <div className="inline pullRow">
 <input aria-label={t('tag')} value={tag} placeholder={t('tag')} onChange={e=>{setTag(e.target.value);setPullError('')}}/>
 <button disabled={busy||!resolved} onClick={()=>refresh(true)}><Download/>{t('pull')}</button>
 </div>
 {(pulling||resolved&&resolved!==tag)&&<small className="pullPreview" role="status">
 {t(pulling?'pulling':'willPull')} <bdi>{pulling||resolved}</bdi>
 </small>}
 {pullState&&<PullMeter label={pulling||resolved||tag} progress={pullState} onCancel={()=>pullAbort.current?.abort()}/>}
 {pullError&&!pullState&&<p className="captionError" role="alert">{pullError}</p>}</>}
 <div className="inline"><button className="link" disabled={busy} onClick={()=>refresh()}><RefreshCw/>{t('refresh')}</button><small>{progress||modelCount(snapshot.catalog[p].length,s.language)}</small></div></div>
}
function Overrides(){
 const {t,s,c,snapshot,update}=useStudio()
 const [p,provider]=useState<Provider>(c?.provider??'UnoRouter'),[id,model]=useState(c?.model??'')
 const key=p+'/'+id,o=s.overrides[key]??{},list=snapshot.catalog[p]
 function save(v:Override){update(d=>{d.overrides[key]={...o,...v}})}
 return <><h3 className="subhead">{t('overrides')}</h3>
 <Choice label={t('provider')} options={[...providers]} value={p} onChange={v=>{provider(v as Provider);model(snapshot.catalog[v as Provider][0]?.id??'')}}/>
 <Choice label={t('model')} options={modelOptions(list,t)} search value={id} onChange={model}/>
 {id&&<div className="override"><label>{t('context')}<input type="number" min={1} placeholder={String(list.find(m=>m.id===id)?.contextLength??'')} value={o.contextLength??''} onChange={e=>save({contextLength:Math.max(0,+e.target.value)||undefined})}/></label>
 {(['supportsThinking','supportsVision'] as const).map(k=><Choice key={k} label={t(k==='supportsThinking'?'thinking':'vision')} value={String(o[k]??'')} options={[[ '',t('inherit')],['true',t('on')],['false',t('off')]]} onChange={v=>save({[k]:v?v==='true':undefined})}/>)}
 <button className="link" onClick={()=>update(d=>{delete d.overrides[key]})}>{t('reset')}</button></div>}
 {Object.keys(s.overrides).map(k=><button className="pick" key={k} onClick={()=>{provider(k.split('/')[0] as Provider);model(k.slice(k.indexOf('/')+1))}}>{k} · {s.overrides[k].contextLength}</button>)}</>
}
function PresetForm({initial}:{initial:Preset}){
 const {t,show,update}=useStudio()
 const [p,set]=useState(initial)
 return <Modal title={t('preset')} footer={<><button type="button" onClick={()=>show(null)}>{t('cancel')}</button><button type="button" className="primary" disabled={!p.name.trim()||p.maxTokens<1} onClick={()=>{update(d=>{const i=d.presets.findIndex(x=>x.id===p.id);if(i<0)d.presets.push(p);else d.presets[i]=p});show(null)}}>{t('save')}</button></>}>
 <label>{t('name')}<input value={p.name} onChange={e=>set({...p,name:e.target.value})}/></label>
 {(['temperature','maxTokens','topP','topK','frequency','presence','repeat'] as const).map(k=><label key={k}>{t(k)}<input type="number" value={p[k]} step={k==='topK'||k==='maxTokens'?1:.01} onChange={e=>set({...p,[k]:+e.target.value})}/></label>)}
 <label>{t('stops')}<textarea value={p.stop} onChange={e=>set({...p,stop:e.target.value})}/></label>
 </Modal>
}
export function Language({compact=false}){
 const {t,s,update}=useStudio()
 return <Choice compact={compact} label={t('language')} value={s.language} options={ [['en','English'],['ru','Русский']] } onChange={v=>update(d=>{d.language=v as State['language']})}/>
}
function Sharing(){
 const {s,t,update,setNotice,error}=useStudio()
 const [info,set]=useState<{link:string;lan:boolean}>()
 useEffect(()=>{api('sharing').then(set).catch(error)},[])
 async function copy(){
 if(!info)return
 try{await navigator.clipboard.writeText(info.link)}catch{
 const el=document.createElement('textarea')
 el.value=info.link;document.body.append(el);el.select()
 const ok=document.execCommand('copy');el.remove()
 if(!ok){window.prompt(t('ownerLan'),info.link);return}
 }
 setNotice(t('copied'))
 }
 return <section className="section sharing"><h2><Share2/>{t('sharing')}</h2>
 <button className="captionSwitch" role="switch" aria-checked={s.allowGuestSolo!==false} onClick={()=>update(d=>{d.allowGuestSolo=d.allowGuestSolo===false})}><i/>{t('guestAccess')}</button>
 <p>{t('sharingHint')}</p>
 {info&&<><button className="ownerCopy" onClick={copy}><Copy/>{t('ownerLan')}</button>
 <small>{info.link.split('#')[0]}#owner=••••</small><p>{t(info.lan?'personalLink':'lanHint')}</p></>}
 </section>
}
export function Settings(){
 const {t,s,theme,snapshot,update,show,error,setNotice,settingsTarget,localStatus}=useStudio()
 const helpers=snapshot.catalog.Ollama.filter(m=>m.supportsThinking).map(m=>m.id)
 useEffect(()=>{if(settingsTarget)document.getElementById(settingsTarget)?.scrollIntoView({block:'center'})},[settingsTarget])
 const {installed,download,progress,pullError,cancel}=useMoondream()
 const patch=(changes:Partial<State>)=>update(d=>Object.assign(d,changes))
 const options:Mode[]=['auto','off','on',...efforts,'budget']
 async function importOld(){
 try{await flush();const count=await api('import/lorekeeper-old',{});show(<Modal title={t('importOld')} footer={<button className="primary" onClick={()=>location.reload()}>{t('ready')}</button>}><p>{t('imported')} · {count}</p></Modal>)}catch(e){error(e)}
 }
 return <div className="settings"><div>
 <section className="section"><h2><Monitor/>{t('display')}</h2>
 <Language/>
 <div className="field"><span><Palette className="miniIcon"/>{t('theme')}</span>
 <div className="themeGrid" role="radiogroup" aria-label={t('theme')}>
 {themeIds.map(id=>{
 const meta=themeCatalog[id],active=theme===id
 return <button key={id} type="button" role="radio" aria-checked={active} data-theme-pick={id} className={'themeSwatch'+(active?' active':'')} onClick={()=>patch({theme:id})}>
 <span className="swatchDots">{meta.swatches.map((hex,i)=><i key={i} style={{background:hex}}/>)}</span>
 <span className="swatchName">{t(('theme_'+id) as Key)}</span>
 {id==='obsidian'&&<small className="pill">{t('baseTheme')}</small>}
 </button>
 })}
 </div></div>
 <Choice label={t('ambience')} value={s.ambience} options={ambience.map(v=>[v,t(v)])} onChange={v=>patch({ambience:v as State['ambience']})}/>
 <Range label={t('intensity')} max={100} value={s.intensity} display={s.intensity+'%'} onChange={intensity=>patch({intensity})}/>
 <Range label={t('scale')} min={80} max={140} step={5} value={s.scale} display={s.scale+'%'} onChange={scale=>patch({scale})}/>
 <Choice label={t('shortcut')} value={s.ctrl?'Ctrl + Enter':'Enter'} options={['Enter','Ctrl + Enter']} onChange={v=>patch({ctrl:v!=='Enter'})}/></section>
 <section className="section"><h2><Brain/>{t('thinkingSettings')}</h2>
 <Choice label={t('mode')} value={s.mode} options={options.map(v=>[v,t(v)])} onChange={v=>patch({mode:v as Mode})}/>
 <div id="helper">{helpers.length?<Choice label={t('helper')} value={s.helper} options={helpers} onChange={helper=>patch({helper})}/>:
 <div className="field">{t('helper')}<div className="localHint">{t(localStatus==='offline'?'ollamaOffline':localStatus==='loading'?'loading':'noHelper')}
 <div><button type="button" className="link" onClick={()=>document.getElementById('ollama')?.scrollIntoView({block:'center'})}>{t('openOllama')}</button></div></div></div>}</div>
 <Overrides/></section>
 <section className="section captionSection" id="captions"><h2><Image/>{t('caption')}</h2>
 <div className={'captionCard'+(s.caption?' active':'')}>
 <div className="captionRow">
 <button type="button" role="switch" aria-checked={s.caption} className="captionSwitch" onClick={()=>patch({caption:!s.caption})}>
 <i aria-hidden="true"/>
 <span className="captionMeta">
 <strong>Moondream2</strong>
 <small className={'captionBadge'+(installed?' ok':'')}>{t(installed?'installed':'notInstalled')}</small>
 </span>
 </button>
 {!installed&&!progress&&<button type="button" className="captionAction" data-action="moondream" onClick={()=>void download(()=>setNotice(t('installed')))}><Download/>{t('downloadMoondream')}</button>}
 </div>
 {progress&&<div className="captionFooter"><PullMeter label="Moondream2" progress={progress} onCancel={cancel}/></div>}
 {pullError&&!progress&&<p className="captionError" role="alert">{pullError}</p>}
 </div>
 <label>{t('captionPrompt')}<textarea rows={3} value={s.captionPrompt} onChange={e=>patch({captionPrompt:e.target.value})}/></label></section></div>
 <div><section className="section"><h2><KeyRound/>{t('providers')}</h2>{providers.map(p=><ProviderPanel p={p} key={p}/>)}</section>
 <section className="section"><h2><SlidersHorizontal/>{t('presets')}</h2>{s.presets.map(p=><div className="presetRow inline" key={p.id}><span>{p.name}</span><Icon title={t('edit')} onClick={()=>show(<PresetForm initial={p}/>)}><Pencil/></Icon><Icon title={t('remove')} onClick={()=>show(<Confirm action={()=>update(d=>{d.presets=d.presets.filter(x=>x.id!==p.id);d.chats.forEach(c=>{if(c.preset===p.id)c.preset=''})})}/>)}><Trash2/></Icon></div>)}
 <button className="link" onClick={()=>show(<PresetForm initial={{...defaults,id:createId(),name:''}}/>)}><Plus/>{t('create')}</button>
 <label>{t('template')}<textarea rows={9} value={s.template} onChange={e=>patch({template:e.target.value})}/></label></section>
 <Sharing/>
 <section className="section"><h2><BookOpen/>{t('local')}</h2><button onClick={importOld}><Download/>{t('importOld')}</button></section></div></div>
}
