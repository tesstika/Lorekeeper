import {useEffect} from 'react'
import {Brain,RefreshCw,SlidersHorizontal,Eye,Orbit,PanelRightClose} from 'lucide-react'
import {buildPrompt} from '../domain/context'
import {defaults,modelKey} from '../domain/state'
import {modes,providers,overrideModel,type Model,type Mode,type Provider} from '../domain/capabilities'
import {useStudio} from '../studio'
import {Choice,Icon,Range,Modal,type Option} from './Controls'
import {defaultPersonaLabel,type Key,type T} from '../i18n'
export const abbreviated=(n:number)=>n>=1000?Math.round(n/1000)+'k':String(n)
export const modelOptions=(models:Pick<Model,'id'|'contextLength'|'supportsThinking'|'supportsVision'>[],t:T):Option[]=>models.map(m=>[m.id,m.id,[abbreviated(m.contextLength),m.supportsThinking&&t('thinking'),m.supportsVision&&t('vision')].filter(Boolean).join(' · ')])
export const shortKeys:Partial<Record<Mode,Key>>={minimal:'shortMinimal',low:'shortLow',medium:'shortMedium',high:'shortHigh',xhigh:'shortXhigh',max:'shortMax'}
export function Preview(){
 const {s,c,model,t}=useStudio()
 const plan=buildPrompt(s,c,model)
 return <Modal title={t('what')}><p>{t('dropped')} · {plan.dropped}</p>{plan.messages.map((m,i)=><div key={i} className="preview"><b>{m.role==='system'?t('system'):m.role==='user'?t('you'):s.characters.find(a=>a.id===c.character)?.name}</b><pre>{m.content}</pre>{m.images?.map(img=><img key={img} className="avatar" src={img}/>)}</div>)}</Modal>
}
export function ModelPicker({provider,value,onChange}:{provider:Provider;value:string;onChange:(id:string)=>void}){
 const {snapshot,s,t,localStatus,localIssue,refreshLocal,navigate}=useStudio()
 const models=snapshot.catalog[provider].map(m=>overrideModel(m,s.overrides[provider+'/'+m.id]))
 const local=provider==='Ollama'
 useEffect(()=>{if(local)void refreshLocal()},[local])
 const first=models[0]?.id
 useEffect(()=>{
 if(local&&localStatus==='ready'&&!value&&first)onChange(first)
 },[local,localStatus,value,first])
 const missing=local&&!!value&&!models.some(m=>m.id===value)
 const issue=localStatus==='offline'?localIssue||t('ollamaOffline'):localStatus==='loading'?t('loading'):!first?t('localEmpty'):missing?t('localMissing'):''
 return <div className="modelPicker">
 {(!local||!!first)&&<Choice label={t('model')} stacked search options={modelOptions(models,t)} value={value} onChange={onChange}/>}
 {local&&issue&&<div className="localHint" role="status">{issue}
 {localStatus!=='loading'&&<div><button type="button" className="link" onClick={()=>navigate('settings','ollama')}>{t('openOllama')}</button>
 <Icon title={t('retry')} onClick={()=>void refreshLocal()}><RefreshCw/></Icon></div>}</div>}
 </div>
}
export function TwoPass({compact=false,active,toggle}:{compact?:boolean;active:boolean;toggle:()=>void}){
 const {t}=useStudio()
 return <button type="button" className={'twoPass'+(compact?' mini':'')} aria-pressed={active} onClick={toggle}>
 {compact?<Brain/>:<i aria-hidden="true"/>}
 <span>{t(compact?'twoPass':'stepped')}</span>
 {compact?<i aria-hidden="true"/>:<small>{t(active?'on':'off')}</small>}
 </button>
}
export function ModeSelect({compact=false}){
 const {c,s,t,model,patch}=useStudio()
 const list=modes(model)
 const mode=c.mode??s.mode
 return model.supportsThinking?<Choice label={t('mode')} compact={compact} options={list.map(v=>[v,t(v)])} value={list.includes(mode)?mode:'auto'} onChange={v=>patch({mode:v as Mode})}/>:<TwoPass compact active={!!c.stepped} toggle={()=>patch({stepped:!c.stepped})}/>
}
function ModeStrip(){
 const {c,s,t,model,patch,navigate}=useStudio()
 if(!model.supportsThinking)return <div className="unsupported">
 <TwoPass active={!!c.stepped} toggle={()=>patch({stepped:!c.stepped})}/>
 <button type="button" className="helperLink" onClick={()=>navigate('settings','helper')}><SlidersHorizontal/>{t('configureStepped')}</button>
 </div>
 const list=modes(model),mode=c.mode??s.mode,active=list.includes(mode)?mode:'auto'
 const rows=list.length>6?[list.slice(0,Math.ceil(list.length/2)),list.slice(Math.ceil(list.length/2))]:[list]
 return <div className="segments" role="group" aria-label={t('mode')}>{rows.map((row,i)=><div className="segmentRow" key={i}>{row.map(v=><button key={v} type="button" data-mode={v} aria-pressed={active===v} title={t(v)} onClick={()=>patch({mode:v})}>{t(shortKeys[v]??v)}</button>)}</div>)}</div>
}
export function Inspector(){
 const {s,c,model:m,t,patch,snapshot,show,setRight}=useStudio()
 const plan=buildPrompt(s,c,m),parts=['system','history','reserve','available'] as const
 const source=m.source==='Ollama'?'Ollama /api/show':m.source==='OpenRouter'||m.source==='UnoRouter'?m.source+' API':t(m.source)
 const sourceTip=m.source==='Ollama'?t('sourceOllama'):m.source==='OpenRouter'||m.source==='UnoRouter'?t('sourceApi'):m.source==='override'?t('sourceOverride'):m.source==='registry'?t('sourceRegistry'):t('sourceEstimated')
 const fmt=(n:number)=>n.toLocaleString(s.language)
 const sample=s.presets.find(x=>x.id===c.preset)??defaults
 const sizes=Array.from(new Set([2048,4096,8192,16384,32768,65536,131072,262144,m.contextLength,c.context||0])).filter(n=>n>0&&n<=m.contextLength).sort((a,b)=>a-b)
 return <aside className="inspector"><header><h2>{t('inspector')}</h2><Icon title={t('close')} onClick={()=>setRight(false)}><PanelRightClose/></Icon></header>
 <div className="inspectorBody">
 <section className="gauge"><div className="caption"><Orbit/>{t('context')}</div>
 <div className="usage"><strong>{fmt(plan.window-plan.available)}</strong> / {fmt(plan.window)} <small title={sourceTip}>{source}</small></div>
 <div className="bar">{parts.map(k=><div key={k} className={k} style={{width:100*plan[k]/plan.window+'%',minWidth:plan[k]?3:0}}/>)}</div>
 {parts.map(k=><div className="legend" key={k}><i className={k}/>{t(k)}<span>{fmt(plan[k])}</span></div>)}
 {!!plan.dropped&&<small>{t('dropped')} · {plan.dropped}</small>}
 {c.calibration?.model===modelKey(c)&&<small>{t('measured')} · {fmt(c.calibration.promptTokens)}</small>}
 {plan.overflow&&<p className="warning">{t('overflow')}</p>}
 <button className="link" onClick={()=>show(<Preview/>)}><Eye/>{t('what')}</button>
 </section>
 <section><div className="caption"><Brain/>{t('mode')}</div>
 <ModeStrip/>
 {plan.mode==='budget'&&<Range label={t('budget')} min={128} max={Math.max(128,Math.min(32768,plan.window-plan.sample.maxTokens))} step={128} value={plan.budget} display={fmt(plan.budget)} onChange={budget=>patch({budget})}/>}
 </section>
 <section><div className="caption"><SlidersHorizontal/>{t('configuration')}</div>
 <Choice label={t('provider')} value={c.provider} options={[...providers]} onChange={v=>patch({provider:v as Provider,model:snapshot.catalog[v as Provider][0]?.id??'',context:undefined,mode:undefined,stepped:false})}/>
 <ModelPicker provider={c.provider} value={c.model} onChange={model=>patch({model,context:undefined,mode:undefined,stepped:false})}/>
 <Choice stacked label={t('persona')} value={c.personaNone?'none':c.persona||''} options={[[ '',defaultPersonaLabel(s.personas,s.defaultPersona,t)],['none',t('none')],...s.personas.map(p=>[p.id,p.name] as Option)]} onChange={v=>patch({personaNone:v==='none',persona:v==='none'?'':v})}/>
 <Choice label={t('preset')} value={c.preset||''} options={[[ '',t('default')],...s.presets.map(p=>[p.id,p.name] as Option)]} onChange={preset=>patch({preset,maxTokens:undefined,temperature:undefined})}/>
 <Choice label={t('contextBudget')} value={String(c.context||'')} options={[[ '',t('auto')+' · '+fmt(m.contextLength)],...sizes.map(n=>[String(n),fmt(n)] as Option)]} onChange={v=>patch({context:+v||undefined})}/>
 <Range label={t('temperature')} max={2} step={.01} value={c.temperature??sample.temperature} display={(c.temperature??sample.temperature).toFixed(2)} onChange={temperature=>patch({temperature})}/>
 <Range label={t('maxTokens')} min={64} max={Math.min(plan.window,m.maxCompletion??32768)} step={64} value={plan.sample.maxTokens} display={fmt(plan.sample.maxTokens)} onChange={maxTokens=>patch({maxTokens})}/>
 </section></div></aside>
}
