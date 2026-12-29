import {verifyGroup,ambientTimers} from './verify-group.mjs'
import {chromium} from 'playwright'
import {firefox} from 'camoufox-driver'
import {globSync,mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {themeCatalog,themeIds} from '../build/src/domain/themes.js'
import {Storage} from '../build/server/storage.js'
import {appFor} from '../build/server/main.js'
import {labels} from '../src/i18n.ts'

const out=resolve('tmp/v2-verify')
mkdirSync(out,{recursive:true})
const camou=process.env.CAMOUFOX_PATH||globSync('**/camoufox.exe',{cwd:join(process.env.LOCALAPPDATA||'.','camoufox'),withFileTypes:true}).map(f=>join(f.parentPath,f.name))[0]
const stats=[],errors=[],external=[],checks=[]
assert.deepEqual(Object.keys(labels.en),Object.keys(labels.ru))
for(const lang of Object.values(labels))assert(Object.values(lang).every(value=>value.trim()))
console.log('EN/RU keys per locale',Object.keys(labels.en).length)
// A short Android viewport with browser bars visible. Drive the scroll surface with
// browser input, without assigning scrollTop or asking Playwright to reveal the target.
async function verifyDrawer(page,name,lastItem){
 const before=page.viewportSize()
 await page.setViewportSize({width:390,height:640})
 const body=page.locator('.right .inspectorBody')
 await body.waitFor()
 await page.waitForTimeout(420)
 const start=await body.evaluate(el=>{
 const box=el.getBoundingClientRect()
 const x=Math.round(box.left+14),y=Math.round(box.bottom-80)
 return {x,y,inside:el.contains(document.elementFromPoint(x,y)),top:el.scrollTop,overflow:getComputedStyle(el).overflowY,
 touch:getComputedStyle(el).touchAction,client:el.clientHeight,height:el.scrollHeight}
 })
 assert(start.inside&&start.overflow==='auto'&&start.touch==='pan-y',JSON.stringify(start))
 assert(start.height>start.client&&start.top===0,JSON.stringify(start))
 if(name==='chromium'){
 const cdp=await page.context().newCDPSession(page)
 try{
 const swipe=(type,dy)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:start.x,y:start.y-dy}]})
 await swipe('touchStart',0)
 for(let i=1;i<=10;i++){await swipe('touchMove',i*36);await page.waitForTimeout(18)}
 await swipe('touchEnd',360)
 }finally{await cdp.detach()}
 }else{
 await page.mouse.move(start.x,start.y)
 await page.mouse.wheel(0,start.height)
 }
 await page.waitForFunction(selector=>{
 const el=document.querySelector('.right .inspectorBody')
 const rect=el.querySelector(selector).getBoundingClientRect()
 return el.scrollTop>0&&rect.top>=el.getBoundingClientRect().top&&rect.bottom<=innerHeight&&el.scrollHeight-el.scrollTop-el.clientHeight<2
 },lastItem,{timeout:5000})
 const end=await body.evaluate((el,selector)=>({scrollTop:el.scrollTop,bottom:el.querySelector(selector).getBoundingClientRect().bottom}),lastItem)
 const result={name,lastItem,...start,...end}
 console.log(name,lastItem,start.height,start.client,end.scrollTop,end.bottom)
 checks.push(result)
 if(lastItem==='.providerList > div:last-child'&&name==='chromium'){
 await page.mouse.move(2,2)
 await page.screenshot({path:join(out,'lobby-guest-solo-mobile-drawer-390.png')})
 }
 await page.setViewportSize(before)
 return result
}
const sizes=[[1440,900],[768,1024],[390,844]]
const bundles=globSync('dist/assets/*.{js,css}').map(file=>{const bytes=readFileSync(file);return {file,bytes:bytes.length,gzip:gzipSync(bytes).length}})
for(const name of ['chromium','camoufox']){
 if(process.env.ENGINE&&name!==process.env.ENGINE)continue
 if(name==='camoufox')assert(camou,'Set CAMOUFOX_PATH to the Camoufox executable')
 const dir=mkdtempSync(join(tmpdir(),'lorekeeper-v2-'))
 const db=new Storage(dir),server=appFor(db,'test-owner').listen(0,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port
 let browser,localState='empty',probes=0
 const ollama=(process.env.OLLAMA_BASE_URL||'http://127.0.0.1:11434').replace(/\/$/,'')+'/api/'
 const realFetch=globalThis.fetch
 globalThis.fetch=async(input,init)=>{
 if(!input.startsWith(ollama))external.push(input)
 if(localState==='offline')throw Error('offline')
 if(input.endsWith('/tags')){
 probes++
 return Response.json({models:localState==='empty'?[]:[{name:'writer:latest'},{name:'qwen3:8b'}]})
 }
 if(input.endsWith('/version'))return Response.json({version:'test'})
 if(input.endsWith('/show'))return Response.json({model_info:{'llama.context_length':32768},capabilities:JSON.parse(init.body).model==='qwen3:8b'?['thinking']:[]})
 throw Error('Unexpected upstream request')
 }
 try{
 browser=name==='chromium'?await chromium.launch({args:['--enable-unsafe-swiftshader','--enable-precise-memory-info']}):await firefox.launch({env:{...process.env,CAMOU_CONFIG_1:JSON.stringify({allowMainWorld:true})},executablePath:camou,firefoxUserPrefs:{'webgl.disabled':false}})
 await verifyGroup(browser,name,out,verifyDrawer)
 if(process.env.GROUP_ONLY)continue
 const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'no-preference'})
 page.setDefaultTimeout(9000)
 page.on('pageerror',e=>errors.push(String(e)))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,240))})
 page.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==url)external.push(r.url())})
 await page.addInitScript(()=>{
 window.frameRequests=0
 const raf=window.requestAnimationFrame.bind(window)
 window.requestAnimationFrame=cb=>{window.frameRequests++;return raf(cb)}
 })
 await page.goto(url+'/#owner=test-owner')
 await page.waitForFunction(()=>Number(document.querySelector('canvas')?.dataset.frames)>4,undefined,{timeout:25000})
 const click=selector=>page.locator(selector).first().click()
 const wait=ms=>page.waitForTimeout(ms)
 async function choose(selector,label){
 await click(selector)
 await page.locator('.options [role=option]').filter({hasText:label}).first().click()
 }
 async function shot(file){
 if(name!=='chromium')return
 await page.evaluate(()=>document.fonts.ready)
 await wait(540)
 await page.screenshot({path:join(out,file+'.png')})
 }
 async function checkLayout(){
 const info=await page.evaluate(()=>({
 width:innerWidth,height:innerHeight,
 overflow:document.documentElement.scrollWidth-innerWidth,
 elements:[...document.querySelectorAll('.scroll,.pageBody,.composer,aside,main,.timeline')].filter(e=>e.scrollWidth-e.clientWidth>1).map(e=>e.className),
 selects:document.querySelectorAll('select').length,checkboxes:document.querySelectorAll('input[type=checkbox]').length,
 radius:Math.max(...Array.from(document.querySelectorAll('button'),b=>parseFloat(getComputedStyle(b).borderRadius))),
 anime:window.AnimeJS?.[0]?.version,manual:window.AnimeJS?.[0]?.engine.useDefaultMainLoop===false,
 adapter:document.querySelector('canvas').dataset.adapter,
 engine:document.querySelector('canvas').dataset.engine,
 dpr:document.querySelector('canvas').width/innerWidth
 }))
 if(!info.manual){
 const {version,manual}=JSON.parse(await page.evaluate('mw:JSON.stringify({version:window.AnimeJS?.[0]?.version,manual:window.AnimeJS?.[0]?.engine.useDefaultMainLoop===false})'))
 info.anime=version;info.manual=manual
 }
 assert.equal(info.overflow,0);assert.deepEqual(info.elements,[]);assert.equal(info.selects,0);assert.equal(info.checkboxes,0);assert(info.radius<=3)
 assert.equal(info.adapter,'true');assert.equal(info.manual,true);assert.match(info.anime,/5\.1\.0/);assert.match(info.engine,/three.js/);assert(info.dpr<=2)
 return info
 }
 async function nav(view){
 if(await page.locator('.studio:not(.left)').count())await click('main header button:first-child')
 await click('[data-nav="'+view+'"]')
 await wait(370)
 }
 async function language(lang){
 if(await page.locator('html').getAttribute('lang')===lang)return
 if(await page.locator('.studio:not(.left)').count())await click('main header button:first-child')
 await click('.foot [role=combobox]')
 await page.getByRole('option',{name:lang==='ru'?'Русский':'English'}).click()
 await page.waitForSelector('html[lang='+lang+']')
 if(await page.evaluate(()=>innerWidth<1000))await page.keyboard.press('Escape')
 await wait(390)
 }
 for(const [width,height] of sizes){
 await page.setViewportSize({width,height})
 if(width===390){
 const {state,revision}=db.snapshot()
 for(const [i,title] of ['Ashes of Winter','The Glass Harbor','A Knight in Exile','The Last Meridian'].entries()){
 state.chats.push({...state.chats[0],id:'drawer-'+i,title,character:i%2?'vesper':'rowan'})
 }
 db.save(state,revision)
 await page.reload()
 await page.waitForSelector('article')
 }
 await wait(450)
 for(const lang of ['en','ru']){
 console.log(name,width,lang)
 await language(lang)
 const info=await checkLayout()
 assert.equal(info.width,width);assert.equal(info.height,height)
 const fps=await page.evaluate(async()=>{
 const el=document.querySelector('canvas'),start=performance.now(),before=+el.dataset.frames
 await new Promise(r=>setTimeout(r,1100))
 return +((+el.dataset.frames-before)*1000/(performance.now()-start)).toFixed(1)
 })
 assert(fps>0)
 const heapMiB=await page.evaluate(()=>performance.memory?+(performance.memory.usedJSHeapSize/1048576).toFixed(1):null)
 stats.push({name,lang,...info,fps,heapMiB})
 await page.mouse.move(2,2)
 await wait(180)
 const actions=await page.locator('article .actions').first().evaluate(el=>({
 hover:matchMedia('(hover:hover) and (pointer:fine) and (min-width:901px)').matches,opacity:+getComputedStyle(el).opacity
 }))
 assert.equal(actions.opacity,actions.hover?0:1)
 if(width===1440)await shot('chat-desktop-1440-'+lang)
 if(width===390&&lang==='en')await shot('chat-mobile-390')
 await click('.veil button');await wait(320)
 assert(await page.locator('.veil>div').evaluate(el=>el.clientHeight>0))
 await click('.veil button')
 await click('[data-action="preview"]')
 await page.waitForSelector('[role=dialog] .preview')
 await page.keyboard.press('Escape')
 if(width<1200){await click('[data-action="inspector"]');await wait(370)}
 if(width===390&&lang==='en')await verifyDrawer(page,name,'section:last-child .range:last-child')
 assert.equal(await page.locator('.legend').count(),4)
 const persona=await page.locator('.inspector [role=combobox] span').nth(2).evaluate(el=>({
 text:el.textContent,scroll:el.scrollWidth,client:el.clientWidth,button:el.parentElement.clientWidth
 }))
 assert.equal(persona.text,lang==='en'?'Mira (default)':'Mira (по умолч.)')
 assert(persona.scroll<=persona.client&&persona.button>230)
 checks.push({name,width,lang,persona})
 const offBtn=page.locator('.inspector .segments [data-mode="off"]')
 const autoBtn=page.locator('.inspector .segments [data-mode="auto"]')
 await offBtn.click()
 assert.equal(await offBtn.getAttribute('aria-pressed'),'true')
 await autoBtn.click()
 assert.equal(await autoBtn.getAttribute('aria-pressed'),'true')
 if(width===390){
 // Verify mobile model search portal stays opaque and does not close Inspector
 const modelCombo=page.locator('.inspector [role=combobox]').nth(1)
 await modelCombo.click();await wait(200)
 assert.equal(await page.locator('[data-choice-portal="true"]').count(),1)
 const searchBg=await page.locator('.optionsSearch').evaluate(el=>getComputedStyle(el).backgroundColor)
 assert.match(searchBg,/^rgb\(/)
 await page.locator('.optionsSearch input').fill('claude')
 await page.setViewportSize({width,height:554})
 await wait(120)
 assert.equal(await page.locator('.optionsSearch input').inputValue(),'claude')
 await page.setViewportSize({width,height})
 assert.equal(await page.locator('.studio.right').count(),1)
 await page.keyboard.press('Escape')
 }
 if(width===1440&&lang==='en'){
 const quickCombo=page.locator('.quick [role=combobox]')
 await quickCombo.click();await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter')
 assert.equal(await quickCombo.innerText(),'Off')
 await quickCombo.click();await page.keyboard.press('Home');await page.keyboard.press('Enter')
 const search=page.locator('.inspector [role=combobox]').nth(1)
 for(let i=0;i<16;i++){
 await search.click();await page.locator('.options input').fill('claude')
 if(i%3===0)await page.keyboard.press('Escape')
 else if(i%3===1)await page.keyboard.press('Enter')
 else await click('.caption')
 assert.equal(await page.locator('.options').count(),0)
 }
 assert(probes>0)
 await page.locator('.assistant [data-action=edit-message]').last().click()
 await page.waitForSelector('.editThought textarea')
 assert.equal(await page.locator('.editTurn textarea').count(),2)
 const originalThought=await page.locator('.editThought textarea').inputValue()
 await page.locator('.editThought textarea').fill(originalThought+' Keep the lantern burning.')
 await click('.editTurn .primary')
 await page.locator('.veil').filter({hasText:'Keep the lantern burning.'}).waitFor()
 for(const action of ['edit','delete']){
 await click('.user [data-action="'+action+'-message"]')
 await page.waitForSelector('.modal')
 await checkLayout()
 await shot('modal-'+action+'-message-1440')
 if(action==='edit'){
 const count=await page.locator('.editHead small').innerText()
 await page.locator('.editTurn textarea').fill('Revised')
 assert.notEqual(await page.locator('.editHead small').innerText(),count)
 }
 await page.keyboard.press('Escape')
 }
 const provider='.inspector [aria-label="Provider"]'
 await choose(provider,'Ollama')
 await page.getByText(/No local Ollama models/).waitFor()
 localState='offline'
 await click('.localHint .icon')
 await page.getByText(/Cannot reach Ollama/).waitFor()
 await click('.localHint .link')
 await page.waitForSelector('#ollama')
 await wait(450)
 assert(await page.locator('#ollama').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
 await nav('chronicles')
 await page.getByText(/Cannot reach Ollama/).waitFor()
 localState='installed'
 await click('.localHint .icon')
 await page.waitForSelector('.inspector .modelPicker .choice')
 await page.locator('.inspector .modelPicker').getByText('writer:latest').waitFor()
 await click('.quick .twoPass')
 assert.equal(await page.locator('.inspector .twoPass').getAttribute('aria-pressed'),'true')
 await page.mouse.move(2,2)
 await shot('inspector-ollama-twopass-1440')
 await click('.inspector .twoPass')
 assert.equal(await page.locator('.quick .twoPass').getAttribute('aria-pressed'),'false')
 await click('.helperLink')
 await page.waitForSelector('#helper')
 await wait(450)
 assert(await page.locator('#helper').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
 await choose('#helper .choice','qwen3')
 await nav('chronicles')
 assert.equal(db.snapshot().state.helper,'qwen3:8b')
 assert.equal(db.snapshot().state.chats[0].model,'writer:latest')
 await choose(provider,'OpenRouter')
 // Capture Magical New Chronicle Ritual modal
 await click('[data-action="new-chronicle"]')
 await page.waitForSelector('.ritualModal')
 await checkLayout()
 const greeting=page.locator('.greetingSnippet')
 assert.doesNotMatch(await greeting.textContent(),/\*|> /)
 assert.equal(await greeting.locator('p em').count(),1)
 assert.equal(await greeting.locator('blockquote').count(),1)
 assert.deepEqual(await page.locator('.greetingTabs button').allTextContents(),['Opening I','Opening II'])
 assert.equal(await page.locator('.ritualGrid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').filter(v=>parseFloat(v)>0).length),2)
 await wait(1100)
 const iris=()=>page.locator('.crestIris').evaluate(el=>getComputedStyle(el).opacity)
 const opacity=await iris()
 await wait(280)
 assert.notEqual(await iris(),opacity)
 await shot('new-chronicle-ritual-1440')
 await click('.greetingTabs button:last-child')
 assert.match(await greeting.textContent(),/which star/)
 await click('.ritualCard:last-child')
 assert.match(await greeting.textContent(),/Snow melts/)
 assert.doesNotMatch(await greeting.textContent(),/\*|> /)
 await page.keyboard.press('Escape')
 await wait(200)
 }
 if(width<1200){await click('.inspector header button');await wait(350)}
 if(width===390){
 // Verify mobile rail landscape never overlaps chronicle entries
 await click('main header button:first-child');await wait(380)
 for(const viewport of [720,844]){
 await page.setViewportSize({width,height:viewport})
 await wait(280)
 const bounds=await page.evaluate(()=>{
 const box=selector=>{const {top,bottom}=document.querySelector(selector).getBoundingClientRect();return [top,bottom]}
 const nav=[...document.querySelectorAll('.rail nav button')].map(el=>el.getBoundingClientRect())
 return {entries:box('.entries'),third:box('.entry:nth-child(3)'),scene:box('.nocturne'),moon:box('.crescent'),
 footer:box('.foot'),navRows:[...new Set(nav.map(r=>r.top))],navLayout:[...new Set(nav.map(r=>r.top))].map(y=>nav.filter(r=>r.top===y).length)}
 })
 assert.equal(bounds.navRows.length,2)
 assert.deepEqual(bounds.navLayout,[2,3])
 assert(bounds.entries[1]-bounds.entries[0]>=180)
 assert(bounds.third[1]<=bounds.entries[1])
 assert.equal(bounds.scene[1]-bounds.scene[0],104)
 assert(bounds.entries[1]<=bounds.scene[0]&&bounds.scene[1]<=bounds.footer[0])
 assert(bounds.moon[0]>=bounds.scene[0]&&bounds.moon[1]<=bounds.scene[1])
 for(const key of ['entries','scene','moon','footer']){
 const [top,bottom]=bounds[key]
 assert(top>=0&&bottom>top&&bottom<=viewport)
 }
 checks.push({name,lang,viewport,bounds})
 if(lang==='en'&&viewport===720)await shot('mobile-sidebar-390')
 }
 await page.keyboard.press('Escape');await wait(250)
 }
 await nav('characters');await page.waitForSelector('.card')
 await checkLayout()
 if(width===1440&&lang==='en'){
 await shot('characters-desktop-1440')
 const tags=await page.locator('.characterCard .tagList').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().top))
 assert(Math.abs(tags[0]-tags[1])<1)
 // Open Character Studio and verify Save is fully visible (never clipped)
 await click('.card [data-action="edit"]')
 await page.waitForSelector('.charStudio')
 await checkLayout()
 const saveBox=await page.locator('.charStudio .modalFoot .primary').boundingBox()
 assert(saveBox&&saveBox.y+saveBox.height<=900,'Character Studio Save button clipped!')
 await shot('character-studio-1440')
 for(const tab of await page.locator('.studioTabs button').all()){
 await tab.click()
 assert(await page.locator('.studioPane textarea').evaluateAll(list=>list.length&&list.every(el=>el.placeholder&&getComputedStyle(el).resize==='none')))
 }
 await page.keyboard.press('Escape');await wait(200)
 // Open Personas and capture Rich Persona Editor
 await nav('personas');await page.waitForSelector('.card')
 await click('.card [data-action="edit"]')
 await page.waitForSelector('.personaStudio')
 await checkLayout()
 const pSave=await page.locator('.personaStudio .modalFoot .primary').boundingBox()
 assert(pSave&&pSave.y+pSave.height<=900,'Persona Editor Save button clipped!')
 await shot('persona-editor-1440')
 assert(await page.locator('.personaStudio .modalBody').evaluate(el=>el.scrollHeight<=el.clientHeight+1))
 const tokens=page.locator('.tokenBadge strong'),before=Number(await tokens.innerText())
 await page.locator('.personaStudio textarea').first().fill('An astronomer')
 assert(Number(await tokens.innerText())<before)
 assert.match(await page.locator('.promptExcerpt').textContent(),/An astronomer/)
 await page.keyboard.press('Escape');await wait(200)
 }
 await nav('settings');await page.waitForSelector('.settings');await checkLayout()
 // Verify Image captions architectural card: zero native checkboxes, zero textarea resize handles, balanced controls
 const captionsInfo=await page.evaluate(()=>{
  const sec=document.querySelector('#captions')
  const sw=sec.querySelector('[role=switch]')
  const ta=sec.querySelector('textarea')
  const btn=sec.querySelector('[data-action=moondream]')
  return {
   nativeChecks:sec.querySelectorAll('input[type=checkbox]').length,
   hasSwitch:!!sw,
   checked:sw?.getAttribute('aria-checked'),
   resize:getComputedStyle(ta).resize,
   btnHeight:btn?Math.round(btn.getBoundingClientRect().height):0,
   btnRadius:btn?parseFloat(getComputedStyle(btn).borderRadius):0
  }
 })
 assert.equal(captionsInfo.nativeChecks,0)
 assert.equal(captionsInfo.hasSwitch,true)
 assert.equal(captionsInfo.resize,'none')
 assert(captionsInfo.btnHeight<=38,'Caption download button too tall: '+captionsInfo.btnHeight)
 assert(captionsInfo.btnRadius<=3)
 await click('#captions [role=switch]')
 assert.equal(await page.locator('#captions [role=switch]').getAttribute('aria-checked'),captionsInfo.checked==='true'?'false':'true')
 await click('#captions [role=switch]')
 assert.equal(await page.locator('#captions [role=switch]').getAttribute('aria-checked'),captionsInfo.checked)
 const pullInput=page.locator('#ollama input')
 assert.equal(await pullInput.getAttribute('placeholder'),labels[lang].tag)
 await pullInput.fill('https://huggingface.co/unsloth/Qwen3-8B-GGUF/blob/main/Qwen3-8B-Q4_K_M.gguf')
 assert.equal(await page.locator('.pullPreview').innerText(),labels[lang].willPull+' hf.co/unsloth/Qwen3-8B-GGUF:Q4_K_M')
 await checkLayout()
 if(width===1440&&lang==='en')await shot('settings-resolved-1440')
 if(width===1440){
 await pullInput.fill('https://huggingface.co/owner/repo')
 const upstream=globalThis.fetch
 const pendingPull=Promise.withResolvers()
 const requests=[]
 try{
 globalThis.fetch=async(input,init)=>{
 if(input==='https://huggingface.co/api/models/owner/repo'){
 requests.push(input)
 return Response.json({siblings:[{rfilename:'model-Q4_K_M.gguf'}]})
 }
 if(input===ollama+'pull'){
 requests.push(JSON.parse(init.body).model)
 return pendingPull.promise
 }
 return upstream(input,init)
 }
 await click('.pullRow button')
 await page.getByText(labels[lang].pulling+' hf.co/owner/repo:Q4_K_M',{exact:true}).waitFor()
 assert.deepEqual(requests,['https://huggingface.co/api/models/owner/repo','hf.co/owner/repo:Q4_K_M'])
 }finally{
 pendingPull.resolve(new Response('{"status":"success"}\n'))
 globalThis.fetch=upstream
 }
 await page.waitForSelector('.pullRow button:enabled')
 }
 await pullInput.fill('qwen3:8b')
 assert.equal(await page.locator('.pullPreview').count(),0)
 await pullInput.fill('')
 await pullInput.blur()
 await page.locator('.pageBody').evaluate(e=>e.scrollTop=0)
 const grid=await page.locator('.themeSwatch').evaluateAll(nodes=>nodes.map(el=>{
 const {top,left,width}=el.getBoundingClientRect()
 return [Math.round(top),Math.round(left),Math.round(width)]
 }))
 assert.equal(grid.length,5)
 const [signature,a,b,c,d]=grid
 if(width>740){
 assert(signature[0]<a[0]&&a[0]===b[0]&&b[0]<c[0]&&c[0]===d[0])
 assert(a[1]===c[1]&&b[1]===d[1]&&a[1]===signature[1]&&Math.abs(signature[1]+signature[2]-d[1]-d[2])<=1)
 }else assert(grid.every(row=>row[2]===signature[2]))
 checks.at(-1).grid=grid
 if(width===1440&&lang==='en'){
 await shot('settings-desktop-1440')
 await page.locator('#captions').scrollIntoViewIfNeeded()
 await wait(200)
 await shot('settings-captions-1440')
 await click('.presetRow .icon')
 await page.waitForSelector('.settingsSampling')
 const sliders=page.locator('.settingsSampling input[type=range]')
 assert.equal(await sliders.count(),8)
 assert.equal(await sliders.nth(1).getAttribute('step'),'2048')
 assert.equal(await page.locator('.settingsSampling input[type=number]').count(),0)
 assert.equal(await page.locator('.settingsSampling textarea').evaluate(e=>getComputedStyle(e).resize),'none')
 await page.mouse.move(2,2)
 await shot('settings-preset-modal-1440')
 await sliders.nth(1).press('Home')
 await sliders.nth(1).press('ArrowRight')
 assert.equal(await page.locator('.settingsSampling output').nth(1).innerText(),'4096')
 await click('.settingsSampling .ghost')
 await page.locator('.pageBody').evaluate(e=>e.scrollTop=0)
 // Exercise all live palettes, including a burst of switches without remounting Three.
 const framesBefore=Number(await page.locator('#sky').getAttribute('data-frames'))
 await page.evaluate(ids=>{for(const id of ids)document.querySelector('[data-theme-pick="'+id+'"]').click()},[...themeIds,...themeIds])
 await wait(200)
 assert(Number(await page.locator('#sky').getAttribute('data-frames'))>framesBefore)
 for(const id of [...themeIds.slice(1),'obsidian']){
 await click('[data-theme-pick="'+id+'"]')
 await page.waitForSelector('html[data-theme="'+id+'"]')
 assert.equal(await page.evaluate(()=>localStorage.getItem('lorekeeper:theme')),id)
 await nav('chronicles')
 const palette=await page.evaluate(()=>{
 const style=(selector,prop)=>getComputedStyle(document.querySelector(selector))[prop]
 const colors=[...document.querySelectorAll('.brandMark,.brandMark *, .nocturne svg *')].flatMap(el=>{
 const css=getComputedStyle(el)
 return [css.fill,css.stroke,css.stopColor].filter(v=>v?.startsWith('rgb'))
 })
 return {tokens:['--void','--accent','--secondary'].map(k=>getComputedStyle(document.documentElement).getPropertyValue(k).trim()),
 quote:style('.prose blockquote','borderLeftColor'),brand:style('.brandMark','stroke'),gem:style('.brandMark path:last-child','fill'),
 star:style('.star-dot','fill'),orbit:style('.orbit-ring','stroke'),glow:style('.nocturne stop','stopColor'),
 system:style('.bar .system','backgroundColor'),legend:style('.legend .system','backgroundColor'),track:style('.bar .available','backgroundColor'),
 colors:[...new Set(colors)]}
 })
 const rgb=hex=>'rgb('+hex.slice(1).match(/../g).map(v=>parseInt(v,16)).join(', ')+')'
 const swatches=themeCatalog[id].swatches
 assert.deepEqual(palette.tokens,swatches)
 for(const key of ['brand','star','orbit','system','legend'])assert.equal(palette[key],rgb(swatches[1]))
 assert.equal(palette.gem,rgb(swatches[2]))
 assert.equal(palette.quote,palette.glow)
 if(id==='grimoire'){
 assert.equal(palette.quote,rgb('#c98852'))
 for(const hex of ['#e3c3ff','#c7a8ff','#d09fff','#504759','#39303f','#1d1a21','#100d14'])assert(!JSON.stringify(palette).includes(rgb(hex)))
 }
 checks.push({name,id,palette})
 if(id==='grimoire'||id==='moss')await shot('theme-'+id+'-1440')
 await nav('settings')
 }
 }
 if(width===390){
 await page.locator('.pageBody').evaluate(e=>e.scrollTop=e.scrollHeight)
 assert(await page.locator('.pageBody').evaluate(e=>e.scrollTop>0))
 }
 await nav('chronicles')
 }
 }
 // Exercise real UI transitions and local SSE with a disposable library and fake Ollama.
 await page.setViewportSize({width:1440,height:900})
 const fixture=db.snapshot()
 fixture.state.chats=fixture.state.chats.filter(c=>!c.id.startsWith('drawer-'))
 fixture.state.language='en'
 fixture.state.caption=true
 db.save(fixture.state,fixture.revision)
 db.put('OpenRouter',db.catalog().OpenRouter.map(m=>({...m,supportsVision:false})))
 await page.reload()
 await page.waitForSelector('article')
 await wait(1200)
 const timers=()=>ambientTimers(page,name)
 const baseline=await timers()
 assert.equal(baseline,4)
 for(let i=0;i<5;i++){
 await click('[data-action="new-chronicle"]')
 await page.keyboard.press('Escape')
 }
 await wait(300)
 assert.equal(await timers(),baseline)
 await click('[data-action="new-chronicle"]')
 await choose('.generationFields [aria-label="Provider"]','Ollama')
 await choose('.generationFields .modelPicker .choice','qwen3')
 await choose('.generationFields [aria-label="Thinking mode"]',/^On$/)
 await page.locator('.ritualFields input').fill('The Drowned Observatory')
 await click('.ritualCta')
 await page.waitForSelector('.entry:not([data-chat=atlas])')
 await wait(250)
 const created=db.snapshot().state.chats[0]
 assert.deepEqual([created.provider,created.model,created.mode,created.stepped],['Ollama','qwen3:8b','on',false])
 const manage='.entry:not([data-chat=atlas]) .icon'
 for(const archived of [true,false]){
 await click(manage)
 await click('.modalFoot button:nth-child(2)')
 await wait(520)
 assert.equal(!!db.snapshot().state.chats[0].archived,archived)
 }
 await click(manage)
 assert.equal(await page.locator('.chroniclePreview small').innerText(),'1 message · Active')
 await shot('modal-manage-chronicle-1440')
 await click('.modalFoot .icon')
 assert.equal(await page.locator('.chroniclePreview small').innerText(),'1 message · Active')
 await shot('modal-delete-chronicle-1440')
 await click('.modalFoot .danger')
 await page.waitForSelector('body>canvas',{state:'attached'})
 await page.waitForSelector('body>canvas',{state:'detached'})
 await page.waitForSelector('.entry:not([data-chat=atlas])',{state:'detached'})
 await wait(1100)
 assert.equal(await timers(),baseline)
 assert.equal(await page.locator('.scrim,body>canvas,.options').count(),0)
 const nativeFetch=globalThis.fetch
 let pulls=0,aborts=0,sends=0
 try{
 globalThis.fetch=async(input,init)=>{
 if(input.endsWith('/pull')){
 assert.deepEqual(JSON.parse(init.body),{model:'moondream',stream:true})
 pulls++
 if(pulls===1)throw Error('offline')
 if(pulls===2)return new Response('{"status":"pulling manifest"}\n{"error":"pull model manifest: file does not exist"}\n')
 if(pulls===5)return new Response('{"status":"success"}\n')
 return new Response(new ReadableStream({start(controller){
 const enc=new TextEncoder()
 controller.enqueue(enc.encode('{"status":"pulling manifest"}\n'))
 controller.enqueue(enc.encode('{"status":"pulling layer1","digest":"sha256:l1","total":52428800,"completed":20971520}\n'))
 controller.enqueue(enc.encode('{"status":"pulling layer2","digest":"sha256:l2","total":52428800,"completed":20971520}\n'))
 init.signal.addEventListener('abort',()=>{aborts++;controller.error(init.signal.reason)},{once:true})
 }}))
 }
 if(input.endsWith('/tags'))return Response.json({models:[{name:'moondream:latest'}]})
 if(input.endsWith('/version')||input.endsWith('/show'))return Response.json({version:'test'})
 throw Error('Unexpected provider request')
 }
 await page.route('**/api/generate',route=>{
 sends++
 return route.fulfill({contentType:'text/event-stream',body:'data: {"event":"meta","data":{"kind":"notice","code":"reasoning_forced_hidden"}}\n\ndata: {"event":"delta","data":"test reply"}\n\ndata: {"event":"done","data":true}\n\n'})
 })
 await nav('settings')
 await click('[data-action=moondream]')
 await page.waitForSelector('.toast')
 assert.match(await page.locator('.toast').innerText(),/Cannot reach Ollama/)
 await click('[data-action=moondream]')
 await page.waitForSelector('#captions .captionError')
 assert.match(await page.locator('#captions .captionError').innerText(),/pull model manifest: file does not exist/)
 assert.equal(await page.locator('[data-action=moondream]').count(),1)
 await click('[data-action=moondream]')
 await page.waitForSelector('[role=progressbar][aria-valuenow="40"]')
 assert.match(await page.locator('#captions .pullStat').innerText(),/40\.0 MB \/ 100 MB · 40%/)
 await page.getByRole('button',{name:'Cancel'}).click()
 await page.waitForSelector('[data-action=moondream]')
 await nav('chronicles')
 assert.equal(aborts,1)
 await page.locator('.composer input[type=file]').setInputFiles('public/0.webp')
 await page.waitForSelector('.composer .images img')
 await page.locator('.composer textarea').fill('Caption this')
 await click('.tools .primary')
 await page.waitForSelector('.modal')
 assert.equal(pulls,3)
 await click('.modalFoot .primary')
 await page.waitForSelector('[role=progressbar][aria-valuenow="40"]')
 await page.keyboard.press('Escape')
 await wait(350)
 assert.equal(aborts,2)
 assert.equal(sends,0)
 assert.equal(await page.locator('.composer textarea').inputValue(),'Caption this')
 await click('.tools .primary')
 await click('.modalFoot .primary')
 await page.getByText('test reply',{exact:true}).waitFor()
 assert.equal(await page.locator('.reasoningHint').innerText(),labels.en.reasoningHidden)
 assert.equal(sends,1)
 await wait(1200)
 assert.equal(await timers(),baseline)
 checks.push({name,baseline,timersAfter:await timers(),pulls,aborts,sends})
 }finally{globalThis.fetch=nativeFetch}
 await page.setViewportSize({width:390,height:844})
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.reload()
 await page.waitForSelector('article')
 await wait(500)
 await click('.veil button');await wait(350)
 await click('main header button:first-child')
 await click('[data-action="new-chronicle"]')
 await page.waitForSelector('.crestIris',{state:'attached'})
 const reduced=await page.evaluate(()=>({frames:window.frameRequests,rendered:Number(document.querySelector('canvas').dataset.frames||0),animations:document.getAnimations().length,reduce:matchMedia('(prefers-reduced-motion: reduce)').matches}))
 console.log(name,reduced)
 assert.deepEqual(reduced,{frames:0,rendered:0,animations:0,reduce:true})
 stats.push({name,reduced})
 if(name==='chromium'){
 const high=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3})
 await high.goto(url+'/#owner=test-owner');await high.waitForFunction(()=>Number(document.querySelector('canvas')?.dataset.frames)>2)
 assert.equal(await high.evaluate(()=>document.querySelector('canvas').width/innerWidth),2)
 await high.close()
 }
 }finally{
 globalThis.fetch=realFetch
 await browser?.close()
 server.closeAllConnections();server.close();db.db.close()
 rmSync(dir,{recursive:true,force:true})
 if(!process.env.GROUP_ONLY)writeFileSync(join(out,'metrics.json'),JSON.stringify({stats,checks,errors,external,bundles},null,2))
 if(errors.length||external.length)console.error(errors,external)
 }
}
assert.deepEqual(errors,[]);assert.deepEqual(external,[])
console.table(stats.map(({name,width,lang,fps,heapMiB})=>({name,width,lang,fps,heapMiB})))
