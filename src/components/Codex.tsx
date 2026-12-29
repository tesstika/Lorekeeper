import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Plus,Download,Upload,Trash2,Feather,Pencil,Star,ImagePlus,X,Check,Sparkles} from 'lucide-react'
import {createId,type Character,type Person} from '../domain/state'
import {Prose} from './Prose'
import {characterTokens,estimate,personaBlock} from '../domain/context'
import {defaultPersonaLabel} from '../i18n'
import {useStudio} from '../studio'
import {api,request} from '../api'
import {Choice,Icon,Mark,Modal,Confirm,Portrait,type Option} from './Controls'
import {ModelPicker,TwoPass} from './Inspector'
import {modes,overrideModel,providers,type Mode,type Provider} from '../domain/capabilities'
import {bloom,ritualEntrance,tilt} from '../motion/choreography'
function openingNumber(index:number){
 const units=['','I','II','III','IV','V','VI','VII','VIII','IX']
 const tens=['','X','XX','XXX','XL','L','LX','LXX','LXXX','XC']
 return index<100?tens[Math.floor(index/10)]+units[index%10]:String(index)
}
export function RitualCrest(){return <div className="ritualCrest" aria-hidden="true">
 <svg viewBox="0 0 420 26" fill="none">
 <path className="crestLine" d="M8 13H172M248 13H412" stroke="var(--line)" strokeWidth="1"/>
 <path className="crestLine" d="M188 13L210 3L232 13L210 23Z" stroke="var(--secondary)" strokeWidth="1.1"/>
 <path className="crestGleam" d="M12 13H52M368 13H408" stroke="var(--secondary)" opacity="0"/>
 <circle className="crestIris" cx="210" cy="13" r="3"  fill="var(--accent)"/>
 {[177,243].map(x=><g key={x} transform={'translate('+x+' 13)'}><path className="crestStar" d="M0-5 1-1 5 0 1 1 0 5-1 1-5 0-1-1Z" fill="var(--secondary)"/></g>)}
 </svg>
 </div>}
export function PickCharacter(){
 const {t,s,c,snapshot,newChat,navigate,show}=useStudio()
 const [provider,setProvider]=useState<Provider>(c?.provider??'OpenRouter')
 const [model,setModel]=useState(c?.model??snapshot.catalog[provider][0]?.id??'')
 const [thinking,setThinking]=useState<Mode>(c?.mode??s.mode)
 const [stepped,setStepped]=useState(!!c?.stepped)
 const item=snapshot.catalog[provider].find(m=>m.id===model)
 const selectedModel=item&&overrideModel(item,s.overrides[provider+'/'+model])
 const available=selectedModel?modes(selectedModel):['auto']
 const mode=available.includes(thinking)?thinking:'auto'
 function chooseModel(id:string){setModel(id);setThinking(s.mode);setStepped(false)}
 const [selected,pick]=useState(s.characters[0]?.id??'')
 const [title,setTitle]=useState('')
 const [personaChoice,setPersonaChoice]=useState('')
 const [greetingIdx,setGreetingIdx]=useState(0)
 const root=useRef<HTMLDivElement>(null),cta=useRef<HTMLButtonElement>(null)
 const activeChar=s.characters.find(x=>x.id===selected)??s.characters[0]
 const greetings=activeChar?[activeChar.first_mes,...(activeChar.alternate_greetings??[])].filter((g):g is string=>Boolean(g)):[]
 useLayoutEffect(()=>ritualEntrance(root.current),[])
 const [starting,setStarting]=useState(false)
 const defLabel=defaultPersonaLabel(s.personas,s.defaultPersona,t)
 const personaOptions:Option[]=[['',defLabel],['none',t('none')],...s.personas.map(p=>[p.id,p.name+(p.title?' · '+p.title:'')] as Option)]
 async function begin(){
 if(!activeChar||starting)return
 setStarting(true)
 await bloom(cta.current)
 if(!cta.current)return
 newChat(activeChar.id,{title:title.trim()||undefined,persona:personaChoice==='none'?'':personaChoice,personaNone:personaChoice==='none',greetingIndex:greetingIdx,generation:{provider,model,mode,stepped:!selectedModel?.supportsThinking&&stepped}})
 }
 return <Modal className="ritualModal" title={t('forgeChronicle')} footer={<><button type="button" onClick={()=>show(null)}>{t('cancel')}</button><button ref={cta} type="button" className="primary ritualCta" disabled={!activeChar||starting} onClick={()=>void begin()}>{t('beginChronicle')}</button></>}>
 <div className="ritual" ref={root}>
 <RitualCrest/>
 {s.characters.length?<div className="ritualGrid">{s.characters.map(p=>{
 const isSel=p.id===activeChar?.id
 return <button type="button" key={p.id} className={'ritualCard'+(isSel?' active':'')} aria-pressed={isSel} onClick={()=>{pick(p.id);setGreetingIdx(0)}}>
 <div className="ritualCover">{p.avatar?<img alt={p.name} src={p.avatar}/>:<Mark/>}{isSel&&<span className="ritualCheck"><Check/></span>}</div>
 <div className="ritualMeta"><b>{p.name}</b><small>{p.tagline||p.description}</small></div>
 </button>
 })}</div>:<div className="emptyState"><p>{t('empty')}</p><button type="button" className="link" onClick={()=>navigate('characters')}><Plus/>{t('characters')}</button></div>}
 {greetings.length>0&&<div className="ritualGreetings">
 <span className="ritualLabel"><Sparkles/>{t('openingGreeting')}</span>
 {greetings.length>1&&<div className="greetingTabs">{greetings.map((_,i)=><button key={i} type="button" className={greetingIdx===i?'hot':''} aria-pressed={greetingIdx===i} onClick={()=>setGreetingIdx(i)}>{t('opening')} {openingNumber(i+1)}</button>)}</div>}
 <div className="greetingSnippet" key={activeChar.id+':'+greetingIdx}><Prose text={greetings[greetingIdx]}/></div>
 </div>}
 <div className="ritualFields">
 <label>{t('chronicleTitle')}<input value={title} placeholder={activeChar?.name||t('title')} onChange={e=>setTitle(e.target.value)}/></label>
 <Choice label={t('persona')} value={personaChoice} options={personaOptions} onChange={setPersonaChoice}/>
 </div>
 <div className="generationFields">
 <Choice label={t('provider')} value={provider} options={[...providers]} onChange={v=>{const p=v as Provider;setProvider(p);chooseModel(snapshot.catalog[p][0]?.id??'')}}/>
 <ModelPicker provider={provider} value={model} onChange={chooseModel}/>
 {selectedModel&&!selectedModel.supportsThinking?<div className="field">{t('mode')}<TwoPass active={stepped} toggle={()=>setStepped(!stepped)}/></div>:
 <Choice label={t('mode')} options={available.map(v=>[v,t(v as Mode)])} value={mode} onChange={v=>setThinking(v as Mode)}/>}
 </div>
 </div></Modal>
}
function Export({character}:{character:Character}){
 const {t,error,show}=useStudio()
 const [v,set]=useState('')
 async function download(format:string){
 try{
 const blob=await (await request('export',{character,format,v:+v})).blob()
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=character.name+'.'+format;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),1000);show(null)
 }catch(e){error(e)}
 }
 return <Modal title={t('export')} footer={<>{['json','png'].map(f=><button key={f} onClick={()=>download(f)}><Download/>{f.toUpperCase()}</button>)}</>}><Choice label="CharaCard" value={v} options={[[ '',t('original')],['1','V1'],['2','V2'],['3','V3']]} onChange={set}/></Modal>
}
type CharTab='identity'|'psyche'|'world'|'prompt'
function CharacterStudio({initial}:{initial:Character}){
 const {t,s,update,error,show}=useStudio()
 const [draft,set]=useState<Character>({...initial,tags:initial.tags??[],alternate_greetings:initial.alternate_greetings??[]})
 const [tab,setTab]=useState<CharTab>('identity')
 const [tagInput,setTagInput]=useState('')
 const portraitInput=useRef<HTMLInputElement>(null),cardInput=useRef<HTMLInputElement>(null)
 const patch=(changes:Partial<Character>)=>set(x=>({...x,...changes}))
 const greetings=draft.alternate_greetings??[]
 const tags=draft.tags??[]
 const tok=characterTokens(draft)
 function addTag(){
 const clean=tagInput.trim()
 if(!clean||tags.includes(clean)){setTagInput('');return}
 patch({tags:[...tags,clean]});setTagInput('')
 }
 function save(){
 update(d=>{
 const i=d.characters.findIndex(p=>p.id===draft.id)
 if(i===-1)d.characters.push(draft);else d.characters[i]=draft
 })
 show(null)
 }
 const tabs:Array<[CharTab,string]>=[['identity',t('tabIdentity')],['psyche',t('tabPsyche')],['world',t('tabWorld')],['prompt',t('tabPrompt')]]
 return <Modal className="studioModal charStudio" title={draft.name||t('characterStudio')} footer={<><span className="tokenBadge">{t('estimatedTokens')}: <strong>{tok.toLocaleString(s.language)}</strong></span><button type="button" onClick={()=>show(null)}>{t('cancel')}</button><button type="button" className="primary" disabled={!draft.name.trim()} onClick={save}>{t('save')}</button></>}>
 <div className="studioGrid">
 <div className="studioSide">
 <span className="sideCaption">{t('livePreview')}</span>
 <div className="card previewCard">
 <div className="cover">{draft.avatar?<img alt={draft.name||t('name')} src={draft.avatar}/>:<Mark/>}</div>
 <div className="details">
 <h2>{draft.name||t('name')}</h2>
 <p>{draft.tagline||draft.description||t('empty')}</p>
 {!!tags.length&&<div className="tagList">{tags.map(tg=><span className="tagChip" key={tg}>{tg}</span>)}</div>}
 </div>
 </div>
 <input ref={portraitInput} type="file" accept="image/*" hidden onChange={async e=>{try{if(e.target.files?.[0])patch({avatar:await api('upload',e.target.files[0])})}catch(e){error(e)}}}/>
 <button type="button" className="fullBtn" onClick={()=>portraitInput.current?.click()}><ImagePlus/>{t('portrait')}</button>
 <div className="tagEditor">
 <label>{t('tags')}<div className="inline"><input value={tagInput} placeholder={t('addTag')} onChange={e=>setTagInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();addTag()}}}/><button type="button" disabled={!tagInput.trim()} onClick={addTag}><Plus/></button></div></label>
 {!!tags.length&&<div className="tagList">{tags.map(tg=><span className="tagChip" key={tg}>{tg}<button type="button" aria-label={t('remove')} onClick={()=>patch({tags:tags.filter(x=>x!==tg)})}><X/></button></span>)}</div>}
 </div>
 <div className="cardIo">
 <input ref={cardInput} type="file" accept=".png,.json" hidden onChange={async e=>{
 const f=e.target.files?.[0];e.target.value=''
 if(f)try{const imported=await api('card',f);set({...imported,id:draft.id,tags:imported.tags??[],alternate_greetings:imported.alternate_greetings??[]})}catch(e){error(e)}
 }}/>
 <button type="button" onClick={()=>cardInput.current?.click()}><Upload/>{t('import')}</button>
 <button type="button" disabled={!draft.name.trim()} onClick={()=>show(<Export character={draft}/>)}><Download/>{t('export')}</button>
 </div>
 </div>
 <div className="studioMain">
 <div className="studioTabs" role="tablist">{tabs.map(([k,lbl])=><button key={k} type="button" role="tab" aria-selected={tab===k} onClick={()=>setTab(k)}>{lbl}</button>)}</div>
 <div className="studioPane" role="tabpanel">
 {tab==='identity'&&<>
 <label>{t('name')}<input placeholder={t('hintName')} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
 <label>{t('tagline')}<input placeholder={t('hintTagline')} value={draft.tagline??''} onChange={e=>patch({tagline:e.target.value})}/></label>
 <label>{t('description')}<textarea rows={4} placeholder={t('hintDescription')} value={draft.description} onChange={e=>patch({description:e.target.value})}/></label>
 <label>{t('backstory')}<textarea rows={5} placeholder={t('hintBackstory')} value={draft.backstory??''} onChange={e=>patch({backstory:e.target.value})}/></label>
 </>}
 {tab==='psyche'&&<>
 <label>{t('personality')}<textarea rows={3} placeholder={t('hintPersonality')} value={draft.personality??''} onChange={e=>patch({personality:e.target.value})}/></label>
 <label>{t('behavior')}<textarea rows={3} placeholder={t('hintBehavior')} value={draft.behavior??''} onChange={e=>patch({behavior:e.target.value})}/></label>
 <label>{t('speechStyle')}<textarea rows={3} placeholder={t('hintSpeech')} value={draft.speechStyle??''} onChange={e=>patch({speechStyle:e.target.value})}/></label>
 <div className="twoCol">
 <label>{t('likes')}<textarea rows={3} placeholder={t('hintLikes')} value={draft.likes??''} onChange={e=>patch({likes:e.target.value})}/></label>
 <label>{t('dislikes')}<textarea rows={3} placeholder={t('hintDislikes')} value={draft.dislikes??''} onChange={e=>patch({dislikes:e.target.value})}/></label>
 </div>
 </>}
 {tab==='world'&&<>
 <label>{t('scenario')}<textarea rows={3} placeholder={t('hintScenario')} value={draft.scenario??''} onChange={e=>patch({scenario:e.target.value})}/></label>
 <label>{t('first_mes')}<textarea rows={4} placeholder={t('hintGreeting')} value={draft.first_mes??''} onChange={e=>patch({first_mes:e.target.value})}/></label>
 <div className="altGreetings">
 <div className="inline"><h3>{t('alternate_greetings')}</h3><button type="button" onClick={()=>patch({alternate_greetings:[...greetings,'']})}><Plus/>{t('add')}</button></div>
 {greetings.map((g,i)=><div className="inline" key={i}><textarea rows={2} placeholder={t('hintAlternate')} value={g} onChange={e=>patch({alternate_greetings:greetings.map((x,j)=>i===j?e.target.value:x)})}/><Icon title={t('remove')} onClick={()=>patch({alternate_greetings:greetings.filter((_,j)=>i!==j)})}><X/></Icon></div>)}
 </div>
 <label>{t('mes_example')}<textarea rows={4} placeholder={t('hintExample')} value={draft.mes_example??''} onChange={e=>patch({mes_example:e.target.value})}/></label>
 </>}
 {tab==='prompt'&&<>
 <div className="tokenSummary"><span>{t('estimatedTokens')}</span><strong>{tok.toLocaleString(s.language)} {t('tokens')}</strong></div>
 <label>{t('system_prompt')}<textarea rows={5} placeholder={t('hintSystem')} value={draft.system_prompt??''} onChange={e=>patch({system_prompt:e.target.value})}/></label>
 <label>{t('post_history_instructions')}<textarea rows={5} placeholder={t('hintHistory')} value={draft.post_history_instructions??''} onChange={e=>patch({post_history_instructions:e.target.value})}/></label>
 </>}
 </div>
 </div>
 </div></Modal>
}
function PersonaEditor({initial}:{initial:Person}){
 const {t,s,update,error,show}=useStudio()
 const [draft,set]=useState<Person>(initial)
 const [isDef,setIsDef]=useState(s.defaultPersona===initial.id)
 const file=useRef<HTMLInputElement>(null)
 const excerpt=personaBlock(draft)
 const patch=(changes:Partial<Person>)=>set(x=>({...x,...changes}))
 function save(){
 update(d=>{
 const i=d.personas.findIndex(p=>p.id===draft.id)
 if(i===-1)d.personas.push(draft);else d.personas[i]=draft
 if(isDef)d.defaultPersona=draft.id
 else if(d.defaultPersona===draft.id)d.defaultPersona=''
 })
 show(null)
 }
 return <Modal className="studioModal personaStudio" title={draft.name||t('personaEditor')} footer={<><span className="tokenBadge">{t('personaTokens')}: <strong>{estimate(excerpt).toLocaleString(s.language)}</strong></span><button type="button" onClick={()=>show(null)}>{t('cancel')}</button><button type="button" className="primary" disabled={!draft.name.trim()} onClick={save}>{t('save')}</button></>}>
 <div className="studioGrid">
 <div className="studioSide">
 <span className="sideCaption">{t('personaPreview')}</span>
 <div className="personaPreview">
 <Portrait person={draft}/>
 <div><h3>{draft.name||t('name')}</h3>{draft.title&&<p className="epithet">{draft.title}</p>}{draft.pronouns&&<small className="pill">{draft.pronouns}</small>}</div>
 </div>
 <input ref={file} type="file" accept="image/*" hidden onChange={async e=>{try{if(e.target.files?.[0])patch({avatar:await api('upload',e.target.files[0])})}catch(e){error(e)}}}/>
 <button type="button" className="fullBtn" onClick={()=>file.current?.click()}><ImagePlus/>{t('portrait')}</button>
 <label>{t('name')}<input value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
 <label>{t('epithet')}<input value={draft.title??''} onChange={e=>patch({title:e.target.value})}/></label>
 <label>{t('pronouns')}<input value={draft.pronouns??''} onChange={e=>patch({pronouns:e.target.value})}/></label>
 <button type="button" className="twoPass defaultToggle" aria-pressed={isDef} onClick={()=>setIsDef(!isDef)}><i aria-hidden="true"/>{t('setAsDefault')}</button>
 <div className="promptExcerpt"><span className="sideCaption">{t('promptExcerpt')}</span><p>{excerpt||t('emptyExcerpt')}</p></div>
 </div>
 <div className="studioMain">
 <label>{t('description')}<textarea rows={3} value={draft.description} onChange={e=>patch({description:e.target.value})}/></label>
 <label>{t('appearance')}<textarea rows={3} value={draft.appearance??''} onChange={e=>patch({appearance:e.target.value})}/></label>
 <div className="twoCol">
 <label>{t('personality')}<textarea rows={3} value={draft.personality??''} onChange={e=>patch({personality:e.target.value})}/></label>
 <label>{t('speechStyle')}<textarea rows={3} value={draft.speechStyle??''} onChange={e=>patch({speechStyle:e.target.value})}/></label>
 </div>
 <label>{t('backstory')}<textarea rows={3} value={draft.backstory??''} onChange={e=>patch({backstory:e.target.value})}/></label>
 <label>{t('notes')}<textarea rows={3} value={draft.notes??''} onChange={e=>patch({notes:e.target.value})}/></label>
 </div>
 </div></Modal>
}
function Card({p,persona}:{p:Character;persona:boolean}){
 const {t,s,update,show,newChat}=useStudio()
 const ref=useRef<HTMLDivElement>(null)
 useEffect(()=>tilt(ref.current!),[])
 const favorite=s.defaultPersona===p.id
 const tags=persona?[]:p.tags??[]
 return <div className={persona?'card':'card characterCard'}><div className="cover" ref={ref}>{p.avatar?<img alt={p.name} src={p.avatar}/>:<Mark/>}</div>
 <div className="details">
 <div className="cardHead"><h2>{p.name}</h2>{persona&&p.pronouns&&<small className="pill">{p.pronouns}</small>}</div>
 {persona&&p.title&&<small className="cardSub">{p.title}</small>}
 <p>{(!persona&&p.tagline)||p.description}</p>
 {!!tags.length&&<div className="tagList">{tags.slice(0,4).map(tg=><span className="tagChip" key={tg}>{tg}</span>)}</div>}
 </div>
 <footer>{persona?<button className={favorite?'link':''} onClick={()=>update(d=>{d.defaultPersona=favorite?'':p.id})}><Star fill={favorite?'currentColor':'none'}/>{t('default')}</button>:<button className="link" onClick={()=>newChat(p.id)}><Feather/>{t('newChat')}</button>}
 <Icon data-action="edit" title={t('edit')} onClick={()=>show(persona?<PersonaEditor initial={p}/>:<CharacterStudio initial={p}/>)}><Pencil/></Icon>
 {!persona&&<Icon title={t('export')} onClick={()=>show(<Export character={p}/>)}><Download/></Icon>}
 <Icon title={t('remove')} onClick={()=>show(<Confirm detail={persona?undefined:'cascade'} action={()=>update(d=>{
 if(persona){d.personas=d.personas.filter(x=>x.id!==p.id);if(favorite)d.defaultPersona='';for(const c of d.chats)if(c.persona===p.id)c.persona=''}
 else{d.characters=d.characters.filter(x=>x.id!==p.id);d.chats=d.chats.filter(c=>c.character!==p.id)}
 })}/>)}><Trash2/></Icon></footer></div>
}
export function CodexActions(){
 const {t,view,error,show}=useStudio()
 const persona=view==='personas',file=useRef<HTMLInputElement>(null)
 return <div className="toolbar">
 {!persona&&<><input type="file" hidden ref={file} accept=".png,.json" onChange={async e=>{
 const f=e.target.files?.[0];e.target.value=''
 if(f)try{show(<CharacterStudio initial={await api('card',f)}/>)}catch(e){error(e)}
 }}/><button onClick={()=>file.current?.click()}><Upload/>{t('import')}</button></>}
 <button className="primary" data-action="create" onClick={()=>show(persona?<PersonaEditor initial={{id:createId(),name:'',description:''}}/>:<CharacterStudio initial={{id:createId(),name:'',description:''}}/>)}><Plus/>{t('create')}</button></div>
}
export function Codex(){
 const {s,view}=useStudio()
 const persona=view==='personas'
 return <div className="cards">{(persona?s.personas:s.characters).map(p=><Card p={p} key={p.id} persona={persona}/>)}</div>
}
