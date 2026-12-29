import {chromium} from 'playwright'
import {firefox} from 'camoufox-driver'
import {globSync,mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {Storage} from '../build/server/storage.js'
import {appFor} from '../build/server/main.js'

const out=resolve('tmp/v2-verify')
mkdirSync(out,{recursive:true})
const camou=process.env.CAMOUFOX_PATH||globSync('**/camoufox.exe',{cwd:join(process.env.LOCALAPPDATA||'.','camoufox'),withFileTypes:true}).map(f=>join(f.parentPath,f.name))[0]
const stats=[],errors=[],external=[]
const sizes=[[1440,900],[768,1024],[390,844]]
const bundles=globSync('dist/assets/*.{js,css}').map(file=>{const bytes=readFileSync(file);return {file,bytes:bytes.length,gzip:gzipSync(bytes).length}})
for(const name of ['chromium','camoufox']){
 if(process.env.ENGINE&&name!==process.env.ENGINE)continue
 if(name==='camoufox')assert(camou,'Set CAMOUFOX_PATH to the Camoufox executable')
 const dir=mkdtempSync(join(tmpdir(),'lorekeeper-v2-'))
 const db=new Storage(dir),server=appFor(db).listen(0,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port
 let browser
 try{
 browser=name==='chromium'?await chromium.launch({args:['--enable-unsafe-swiftshader','--enable-precise-memory-info']}):await firefox.launch({env:{...process.env,CAMOU_CONFIG_1:JSON.stringify({allowMainWorld:true})},executablePath:camou,firefoxUserPrefs:{'webgl.disabled':false}})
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
 await page.goto(url)
 await page.waitForFunction(()=>Number(document.querySelector('canvas')?.dataset.frames)>4)
 const click=selector=>page.locator(selector).first().click()
 const wait=ms=>page.waitForTimeout(ms)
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
 selects:document.querySelectorAll('select').length,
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
 assert.equal(info.overflow,0);assert.deepEqual(info.elements,[]);assert.equal(info.selects,0);assert(info.radius<=3)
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
 if(width===1440)await shot('chat-desktop-1440-'+lang)
 if(width===390&&lang==='en')await shot('chat-mobile-390')
 await click('.veil button');await wait(320)
 assert(await page.locator('.veil>div').evaluate(el=>el.clientHeight>0))
 await click('.veil button')
 await click('[data-action="preview"]')
 await page.waitForSelector('[role=dialog] .preview')
 await page.keyboard.press('Escape')
 if(width<1200){await click('[data-action="inspector"]');await wait(370)}
 assert.equal(await page.locator('.legend').count(),4)
 const personaText=await page.locator('.inspector [role=combobox]').nth(2).innerText()
 assert.match(personaText,lang==='en'?/Default \(Mira\)/:/По умолчанию \(Mira\)/)
 const offBtn=page.locator('.inspector .segments [data-mode="off"]')
 const autoBtn=page.locator('.inspector .segments [data-mode="auto"]')
 await offBtn.click()
 assert.equal(await offBtn.getAttribute('aria-pressed'),'true')
 await autoBtn.click()
 assert.equal(await autoBtn.getAttribute('aria-pressed'),'true')
 if(width===390&&lang==='en'){
 // Verify mobile model search portal stays opaque and does not close Inspector
 const modelCombo=page.locator('.inspector [role=combobox]').nth(1)
 await modelCombo.click();await wait(200)
 assert.equal(await page.locator('[data-choice-portal="true"]').count(),1)
 const searchBg=await page.locator('.optionsSearch').evaluate(el=>getComputedStyle(el).backgroundColor)
 assert(!searchBg.includes('rgba(0, 0, 0, 0)')&&searchBg!=='transparent')
 await page.locator('.optionsSearch input').fill('claude')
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
 // Capture Magical New Chronicle Ritual modal
 await click('[data-action="new-chronicle"]')
 await page.waitForSelector('.ritualModal')
 await checkLayout()
 await shot('new-chronicle-ritual-1440')
 await page.keyboard.press('Escape')
 await wait(200)
 }
 if(width<1200){await click('.inspector header button');await wait(350)}
 if(width===390&&lang==='en'){
 // Verify mobile rail landscape never overlaps chronicle entries
 await click('main header button:first-child');await wait(380)
 const noOverlap=await page.evaluate(()=>{
 const entries=document.querySelector('.entries').getBoundingClientRect()
 const nocturne=document.querySelector('.nocturne').getBoundingClientRect()
 return nocturne.top>=entries.bottom-1
 })
 assert.equal(noOverlap,true)
 await page.keyboard.press('Escape');await wait(250)
 }
 await nav('characters');await page.waitForSelector('.card')
 await checkLayout()
 if(width===1440&&lang==='en'){
 await shot('characters-desktop-1440')
 // Open Character Studio and verify Save is fully visible (never clipped)
 await click('.card [data-action="edit"]')
 await page.waitForSelector('.charStudio')
 await checkLayout()
 const saveBox=await page.locator('.charStudio .modalFoot .primary').boundingBox()
 assert(saveBox&&saveBox.y+saveBox.height<=900,'Character Studio Save button clipped!')
 await shot('character-studio-1440')
 await page.keyboard.press('Escape');await wait(200)
 // Open Personas and capture Rich Persona Editor
 await nav('personas');await page.waitForSelector('.card')
 await click('.card [data-action="edit"]')
 await page.waitForSelector('.personaStudio')
 await checkLayout()
 const pSave=await page.locator('.personaStudio .modalFoot .primary').boundingBox()
 assert(pSave&&pSave.y+pSave.height<=900,'Persona Editor Save button clipped!')
 await shot('persona-editor-1440')
 await page.keyboard.press('Escape');await wait(200)
 }
 await nav('settings');await page.waitForSelector('.settings');await checkLayout()
 if(width===1440&&lang==='en'){
 await shot('settings-desktop-1440')
 // Switch to Gilded Grimoire dark palette, verify persistence & capture showcase, then restore obsidian
 await click('[data-theme-pick="grimoire"]')
 await page.waitForSelector('html[data-theme="grimoire"]')
 assert.equal(await page.evaluate(()=>localStorage.getItem('lorekeeper:theme')),'grimoire')
 await nav('chronicles')
 await shot('theme-grimoire-1440')
 await nav('settings')
 await click('[data-theme-pick="obsidian"]')
 await page.waitForSelector('html[data-theme="obsidian"]')
 }
 if(width===390){
 await page.locator('.pageBody').evaluate(e=>e.scrollTop=e.scrollHeight)
 assert(await page.locator('.pageBody').evaluate(e=>e.scrollTop>0))
 }
 await nav('chronicles')
 }
 }
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.reload()
 await page.waitForSelector('article')
 await wait(500)
 await click('.veil button');await wait(350)
 const reduced=await page.evaluate(()=>({frames:window.frameRequests,rendered:Number(document.querySelector('canvas').dataset.frames||0),animations:document.getAnimations().length,reduce:matchMedia('(prefers-reduced-motion: reduce)').matches}))
 console.log(name,reduced)
 assert.deepEqual(reduced,{frames:0,rendered:0,animations:0,reduce:true})
 stats.push({name,reduced})
 if(name==='chromium'){
 const high=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3})
 await high.goto(url);await high.waitForFunction(()=>Number(document.querySelector('canvas')?.dataset.frames)>2)
 assert.equal(await high.evaluate(()=>document.querySelector('canvas').width/innerWidth),2)
 await high.close()
 }
 }finally{
 await browser?.close()
 server.closeAllConnections();server.close();db.db.close()
 rmSync(dir,{recursive:true,force:true})
 writeFileSync(join(out,'metrics.json'),JSON.stringify({stats,errors,external,bundles},null,2))
 if(errors.length||external.length)console.error(errors,external)
 }
}
assert.deepEqual(errors,[]);assert.deepEqual(external,[])
console.table(stats.map(({name,width,lang,fps,heapMiB})=>({name,width,lang,fps,heapMiB})))
