import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,existsSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import net from 'node:net'

// Real Chrome/Chromium smoke test. No npm/browser-test dependencies required.
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function freePort(){
 const server=net.createServer()
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
 const port=server.address().port
 await new Promise(resolve=>server.close(resolve))
 return port
}
async function waitFor(fn,description,ms=20_000){
 const start=Date.now(),errors=[]
 while(Date.now()-start<ms){
  try{const result=await fn();if(result)return result}catch(error){errors.push(error.message)}
  await sleep(90)
 }
 throw new Error('Timed out waiting for '+description+(errors.length?' (last error: '+errors.at(-1)+')':''))
}
function chromeBinary(){
 for(const bin of [process.env.CHROME_BIN,'google-chrome','chromium','chromium-browser']){
  if(bin&&spawnSync('which',[bin],{stdio:'ignore'}).status===0)return bin
 }
 throw new Error('Chromium / Google Chrome is required for browser smoke tests')
}
class CDP {
 constructor(socket){
  this.socket=socket;this.lastId=0;this.pending=new Map();this.exceptions=[]
  socket.addEventListener('message',event=>{
   let msg
   try{msg=JSON.parse(event.data)}catch{return}
   if(msg.id){
    const waiter=this.pending.get(msg.id)
    if(!waiter)return
    this.pending.delete(msg.id)
    if(msg.error)waiter.reject(new Error(JSON.stringify(msg.error)))
    else waiter.resolve(msg.result)
   }else if(msg.method==='Runtime.exceptionThrown'){
    const details=msg.params?.exceptionDetails
    this.exceptions.push(details?.exception?.description||details?.text||'Browser exception')
   }
  })
 }
 call(method,params={}){
  const id=++this.lastId
  return new Promise((resolve,reject)=>{
   this.pending.set(id,{resolve,reject})
   this.socket.send(JSON.stringify({id,method,params}))
  })
 }
 async eval(expression){
  const answer=await this.call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true})
  if(answer.exceptionDetails)throw new Error('Browser evaluate: '+(answer.exceptionDetails.exception?.description||answer.exceptionDetails.text))
  return answer.result?.value
 }
 async until(expression,description){
  const start=Date.now()
  let state
  while(Date.now()-start<20_000){
   if(this.exceptions.length)throw Error(description+': '+this.exceptions.at(-1))
   state=await this.eval(`({
    ready:!!(${expression}),url:location.href,
    error:document.querySelector('.empty')?.innerText,
    unexpected:window.__unexpected,
    text:document.body?.innerText.slice(0,500)
   })`)
   if(state.error||state.unexpected?.length)throw Error(description+': '+JSON.stringify(state))
   if(state.ready)return true
   await sleep(90)
  }
  throw Error('Timed out waiting for '+description+' '+JSON.stringify(state))
 }
}
const port=await freePort()
const dir=mkdtempSync(join(tmpdir(),'base-browser-smoke-'))
const server=spawn('python3',['-m','http.server',String(port),'--bind','127.0.0.1'],{cwd:process.cwd(),stdio:'ignore'})
let chrome,socket
try{
 await waitFor(async()=>{const r=await fetch(`http://127.0.0.1:${port}/index.html`).catch(()=>null);return r?.ok},'static HTTP server')
 chrome=spawn(chromeBinary(),[
  '--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu',
  '--disable-background-networking','--disable-quic','--disable-component-update',
  '--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=127.0.0.1',
  '--remote-allow-origins=*','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'
 ],{stdio:'ignore'})
 await waitFor(()=>existsSync(join(dir,'DevToolsActivePort')),'Chrome debugging port')
 const debugPort=Number(readFileSync(join(dir,'DevToolsActivePort'),'utf8').split('\n')[0])
 const target=await waitFor(async()=>{
  const targets=await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
  return targets.find(x=>x.type==='page')
 },'Chrome page target')
 socket=new WebSocket(target.webSocketDebuggerUrl)
 await new Promise((resolve,reject)=>{
  socket.addEventListener('open',resolve,{once:true})
  socket.addEventListener('error',reject,{once:true})
 })
 const cdp=new CDP(socket)
 await cdp.call('Page.enable')
 await cdp.call('Runtime.enable')
 await cdp.call('Page.navigate',{url:`http://127.0.0.1:${port}/?preview=1#explore`})
 await cdp.until(`document.querySelector('.space-card')?.textContent?.length > 0`,'preview collection')
 assert.match(await cdp.eval('document.body.textContent'),/LOCAL PREVIEW/)
 console.log('PASS: preview loads in Chromium')

 const searchInput=`document.querySelector('#space-search')`
 const searchCount=`document.querySelector('#space-search-count').textContent`
 const cardTitles=`Array.from(document.querySelectorAll('#cards .card-name'),el=>el.textContent)`
 const typeQueries=queries=>cdp.eval(`(()=>{
  const input=${searchInput}
  input.focus()
  return ${JSON.stringify(queries)}.map(value=>{
   input.value=value
   input.dispatchEvent(new Event('input',{bubbles:true}))
   return [${searchCount},${cardTitles}]
  })
 })()`)
 assert.equal(await cdp.eval(`${searchInput}.getAttribute('aria-label')`),'Search public Spaces')
 assert.equal(await cdp.eval(`!!document.querySelector('[role="status"][aria-live="polite"] #space-search-count')`),true)
 assert.equal(await cdp.eval(searchCount),'04')
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:360,height:760,deviceScaleFactor:1,mobile:true})
 assert.equal(await cdp.eval(`(()=>{
  const rect=${searchInput}.getBoundingClientRect()
  return rect.width>0&&rect.left>=0&&rect.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth
 })()`),true)
 assert.deepEqual(await typeQueries(['Marine','  CERAMIC  ','impossible-query']),[
  ['1 / 4',['Marine Instruments']],['1 / 4',['Material Ecologies']],['0 / 4',[]]
 ])
 assert.equal(await cdp.eval(`document.querySelector('#cards').textContent`),'No matching Spaces.')
 assert.equal(await cdp.eval(`document.documentElement.scrollWidth<=innerWidth`),true)
 await key('Escape',27)
 assert.equal(await cdp.eval(`document.activeElement===${searchInput}&&${searchInput}.value===''`),true)
 assert.equal(await cdp.eval(searchCount),'04')
 assert.equal((await cdp.eval(cardTitles)).length,4)
 await cdp.call('Emulation.clearDeviceMetricsOverride')
 await typeQueries(['ocean'])
 await cdp.eval(`window.__oldSearch=${searchInput};document.querySelector('.site-footer a[href="#mine"]').click()`)
 await cdp.until(`document.querySelector('.collection-head h1')?.textContent==='MY SPACES'`,'Mine after filtering')
 await cdp.eval(`window.__oldSearch.value='missing';window.__oldSearch.dispatchEvent(new Event('input',{bubbles:true}))`)
 assert.equal((await cdp.eval(cardTitles)).length,4)
 assert.equal(await cdp.eval(searchInput),null)
 await cdp.eval(`document.querySelector('.site-footer a[href="#explore"]').click()`)
 await cdp.until(`${searchInput}?.value===''`,'unfiltered Explore on return')
 assert.equal((await cdp.eval(cardTitles)).length,4)
 console.log('PASS: small Explore collection, synchronous search, mobile, Escape and Mine isolation')

 await cdp.eval(`location.hash='#new'`)
 await cdp.until(`!!document.querySelector('form[data-form="new"]')`,'new Space form')
 await cdp.eval(`(()=>{
  const form=document.querySelector('form[data-form="new"]')
  form.elements.namedItem('title').value='Chromium integration study'
  form.elements.namedItem('summary').value='Temporary integration test research'
  form.elements.namedItem('visibility').value='public'
  form.requestSubmit()
 })()`)
 await cdp.until(`location.hash.startsWith('#space/') && document.querySelector('.space-title')?.textContent==='Chromium integration study'`,'created Space')
 console.log('PASS: create a Space')
 await cdp.until(`document.querySelector('[data-kind="note"]')?.textContent?.includes('NOTE')`,'empty Space first-use actions')
 console.log('PASS: empty Space offers immediate note, link and upload actions')

 await cdp.eval(`document.querySelector('[data-kind="note"]').click()`)
 await cdp.until(`!!document.querySelector('form[data-form="add-material"]')`,'new material modal')
 await cdp.eval(`(()=>{
  const form=document.querySelector('form[data-form="add-material"]')
  form.elements.namedItem('type').value='note'
  form.elements.namedItem('title').value='Browser-tested observation'
  form.elements.namedItem('body').value='Observation stored in the local preview.'
  form.requestSubmit()
 })()`)
 await cdp.until(`document.querySelector('.material h3')?.textContent==='Browser-tested observation'`,'created material')
 console.log('PASS: add and display note')

 await cdp.eval(`document.querySelector('.material [data-action="edit-material"]').click()`)
 await cdp.until(`!!document.querySelector('form[data-form="edit-material"]')`,'Edit material dialog')
 await cdp.eval(`(()=>{
  const form=document.querySelector('form[data-form="edit-material"]')
  if(form.elements.namedItem('title').value!=='Browser-tested observation')throw Error('Missing original title')
  if(form.elements.namedItem('body').value!=='Observation stored in the local preview.')throw Error('Missing original text')
  form.elements.namedItem('body').value='Observation edited and persisted without a replacement object.'
  form.requestSubmit()
 })()`)
 await cdp.until(`document.querySelector('.material p')?.textContent?.includes('edited and persisted')`,'edited note')
 console.log('PASS: edit note in place and persist body text')

 await cdp.eval(`document.querySelector('[data-action="add-material"]').click()`)
 await cdp.until(`!!document.querySelector('form[data-form="add-material"]')`,'second material dialog')
 await cdp.eval(`(()=>{
  const form=document.querySelector('form[data-form="add-material"]')
  form.elements.namedItem('type').value='note'
  form.elements.namedItem('title').value='Second observation'
  form.elements.namedItem('body').value='Should become first.'
  form.requestSubmit()
 })()`)
 await cdp.until(`document.querySelectorAll('.material').length===2`,'two materials')
 await cdp.eval(`document.querySelectorAll('.material')[1].querySelector('[data-action="move-material"][data-direction="up"]').click()`)
 await cdp.until(`document.querySelector('.material h3')?.textContent==='Second observation'`,'reordered materials in Grid')
 await cdp.eval(`document.querySelector('[data-action="view"][data-view="doc"]').click()`)
 await cdp.until(`document.querySelector('.doc-item h3')?.textContent==='Second observation'`,'same order in Document')
 console.log('PASS: material reorder is preserved across Grid and Document')

 // Individual materials can be linked and referenced without copying the
 // underlying source. New links deep-load their exact material, not the top.
 const permalink=await cdp.eval(`(async()=>{
  const db=await import('./src/store.js')
  window.__sourceSpace=location.hash
  window.__sourceMaterial=document.querySelector('.doc-item').id.slice(9)
  window.__sourceLink=db.materialPageUrl(location.hash.slice(7),window.__sourceMaterial)
  return window.__sourceLink
 })()`)
 assert.match(permalink,/\/material\/[0-9a-f-]{36}$/)
 await cdp.eval(`location.hash='#new'`)
 await cdp.until(`!!document.querySelector('form[data-form="new"]')`,'destination Space form')
 await cdp.eval(`(()=>{
  const form=document.querySelector('form[data-form="new"]')
  form.elements.namedItem('title').value='Independent reference study'
  form.elements.namedItem('visibility').value='private'
  form.requestSubmit()
 })()`)
 await cdp.until(`document.querySelector('.space-title')?.textContent==='Independent reference study'`,'destination Space created')
 await cdp.eval(`window.__destinationSpace=location.hash.slice(7);location.hash=window.__sourceLink.split('#')[1]?'#'+window.__sourceLink.split('#')[1]:'#invalid'`)
 await cdp.until(`document.querySelector('.material-focused h3')?.textContent==='Second observation'`,'linked material highlighted')
 await cdp.eval(`document.querySelector('.material-focused [data-action="reference-material"]').click()`)
 await cdp.until(`!!document.querySelector('form[data-form="reference-material"]')`,'reference picker')
 await cdp.eval(`(()=>{
  const form=document.querySelector('form[data-form="reference-material"]')
  form.elements.namedItem('destination').value=window.__destinationSpace
  form.elements.namedItem('note').value='Independent interpretation of the observation.'
  form.requestSubmit()
 })()`)
 await cdp.until(`location.hash==='#space/'+window.__destinationSpace &&
   document.querySelector('.material h3')?.textContent==='Second observation'`,'reference saved in destination')
 const referenceChecked=await cdp.eval(`(()=>{
  const link=document.querySelector('.material .source-link')
  const text=document.querySelector('.material p')?.textContent
  return link?.href===window.__sourceLink&&text?.includes('Independent interpretation')&&
   text.includes('Referenced from Chromium integration study')&&
   !document.querySelector('[data-action="reference-material"]')
 })()`)
 assert.equal(referenceChecked,true,'Private destination should contain source attribution, link and no public reference action')
 console.log('PASS: public material permalink and cross-Space reference with attribution and no copying')
 await cdp.eval(`location.hash=window.__sourceSpace`)
 await cdp.until(`document.querySelector('.space-title')?.textContent==='Chromium integration study'`,'return to original source')

 await cdp.eval(`document.querySelector('[data-action="connect-space"]').click()`)
 await cdp.until(`!!document.querySelector('form[data-form="connect-space"]')`,'connected Space modal')
 await cdp.eval(`(()=>{
  const form=document.querySelector('form[data-form="connect-space"]')
  form.elements.namedItem('note').value='Browser smoke connection'
  form.requestSubmit()
 })()`)
 await cdp.until(`document.querySelector('.connected-item')?.textContent?.includes('Browser smoke connection')`,'connected Space')
 console.log('PASS: connect Spaces')

 await cdp.eval(`window.confirm=()=>true;document.querySelector('[data-action="release"]').click()`)
 await cdp.until(`!!document.querySelector('[data-action="fork"]')`,'created release')
 assert.equal(await cdp.eval(`!!document.querySelector('.compare-link')`),false)
 assert.equal(await cdp.eval(`!!document.querySelector('[data-action="download-release"]')`),false)
 console.log('PASS: create immutable release')
 await cdp.eval(`(async()=>{
  const db=await import('./src/store.js')
  const id=location.hash.slice(7)
  window.__releaseHash=document.querySelector('.release-row a').hash
  await db.updateSpace(id,{title:'Working revision',summary:'New summary'})
  await db.updateMaterial(id,window.__sourceMaterial,{title:'Working note',body:'New working body'})
  await db.moveMaterial(id,window.__sourceMaterial,'down')
  document.querySelector('.release-row a').click()
 })()`)
 await cdp.until(`document.querySelector('.release-view .space-title')?.textContent==='Chromium integration study'`,'saved release title')
 assert.equal(await cdp.eval(`document.querySelector('.release-view .space-summary').textContent`),'Temporary integration test research')
 assert.deepEqual(await cdp.eval(`Array.from(document.querySelectorAll('.release-view .doc-item'),item=>[
  item.querySelector('h3').textContent,item.querySelector('p').textContent
 ])`),[
  ['Second observation','Should become first.'],
  ['Browser-tested observation','Observation edited and persisted without a replacement object.']
 ])
 assert.deepEqual(await cdp.eval(`Array.from(document.querySelectorAll('button,form,[data-action],[data-media-dropzone],[contenteditable]'),
  el=>[el.tagName,el.dataset.action,el.textContent,el.matches('[data-media-dropzone],[contenteditable]')])`),
  [['BUTTON','download-release','DOWNLOAD RELEASE JSON',false]])
 assert.match(await cdp.eval(`document.querySelector('#release-download-note').textContent`),
  /Readable release data; uploaded media and hidden fields are not included.*not a complete backup or an importable Space document/)
 assert.doesNotMatch(await cdp.eval('document.body.textContent'),/Working revision|New working body|New summary/)
 const [savedSpaceId,savedReleaseId,savedTimestamp]=await cdp.eval(`(async()=>{
  const db=await import('./src/store.js')
  const spaceId=window.__sourceSpace.slice(7),releaseId=window.__releaseHash.split('/').pop()
  return [spaceId,releaseId,(await db.getRelease(spaceId,releaseId)).created_at]
 })()`)
 const downloadReleaseBytes=async()=>{
  const downloadPath=mkdtempSync(join(dir,'release-download-'))
  await cdp.call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath})
  await cdp.eval(`document.querySelector('.site-header a[href^="#space/"]').focus()`)
  await key('Tab',9)
  assert.equal(await cdp.eval(`document.activeElement.matches('button[data-action="download-release"]')`),true)
  await key('Enter',13)
  const file=join(downloadPath,'base-release-'+savedReleaseId+'-v1.json')
  return waitFor(()=>{
   if(!existsSync(file))return false
   const bytes=readFileSync(file)
   JSON.parse(bytes.toString('utf8'))
   return bytes
  },'completed release JSON download')
 }
 const releaseBytes=await downloadReleaseBytes()
 assert.deepEqual(await downloadReleaseBytes(),releaseBytes)
 const readable=JSON.parse(releaseBytes.toString('utf8'))
 assert.equal(readable.format,'org.base.release.readable')
 assert.deepEqual(readable.release,{
  id:savedReleaseId,space_id:savedSpaceId,version:1,created_at:savedTimestamp,
  title:'Chromium integration study',summary:'Temporary integration test research',materials:[
   {type:'note',title:'Second observation',body:'Should become first.',url:null},
   {type:'note',title:'Browser-tested observation',body:'Observation edited and persisted without a replacement object.',url:null}
  ]
 })
 assert.doesNotMatch(releaseBytes.toString('utf8'),/Working revision|New working body|New summary|author_name|storage_path|asset_url|snapshot/)
 console.log('PASS: keyboard downloads identical saved release JSON bytes after live edits')
 await cdp.eval(`document.querySelector('.site-header a[href^="#space/"]').click()`)
 await cdp.until(`document.querySelector('.space-title')?.textContent==='Working revision'&&
  document.querySelector('.material h3')?.textContent==='Browser-tested observation'`,'back to changed live Space')
 for(const hash of [
  `window.__sourceSpace+'/release/'+crypto.randomUUID()`,
  `'#space/'+window.__destinationSpace+'/release/'+window.__releaseHash.split('/').pop()`,
  `window.__releaseHash+'&select=*'`
 ]){
  await cdp.eval(`location.hash=${hash}`)
  await cdp.until(`document.querySelector('.release-view h1')?.textContent==='RELEASE UNAVAILABLE'`,'unavailable release')
  assert.equal(await cdp.eval(`document.querySelectorAll('.doc-item,[data-action]').length`),0)
  await cdp.eval(`location.hash=window.__sourceSpace`)
  await cdp.until(`!!document.querySelector('[data-action="fork"]')`,'return to Space releases')
 }
 const pdf='https://example.org/storage/v1/object/sign/base-media/private/path.pdf?token=a%2Fb&download=1'
 await cdp.eval(`(async()=>{
  const db=await import('./src/store.js')
  if(db.isLive)throw Error('Material fixture requires local preview')
  const space=await db.createSpace({title:'Material URL checks',visibility:'private'})
  for(const material of [
   {type:'note',title:'Text only',body:'No source',url:null},
   {type:'link',title:'Missing'},
   {type:'link',title:'Empty',url:''},
   {type:'link',title:'Unsafe',url:'javascript:alert(1)'},
   {type:'image',title:'Blank image',url:'  '},
   {type:'image',title:'Unsafe image',url:'data:text/html,test'},
   {type:'file',title:'Missing PDF',asset_url:null,url:null},
   {type:'link',title:'Reference',url:'https://www.are.na/'},
   {type:'image',title:'Study',url:'assets/study-1.svg'},
   {type:'file',title:'Available PDF',url:null,asset_url:${JSON.stringify(pdf)}}
  ])await db.addMaterial(space.id,material)
  location.hash='#space/'+space.id
 })()`)
 await cdp.until(`document.querySelector('.space-title')?.textContent==='Material URL checks'`,'local material fixture')
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:360,height:760,deviceScaleFactor:1,mobile:true})
 for(const [view,selector] of [['grid','.material'],['doc','.doc-item']]){
  await cdp.eval(`document.querySelector('[data-view="${view}"]').focus()`)
  await key('Enter',13)
  await cdp.until(`document.querySelectorAll('${selector}').length===10`,view+' material rows')
  assert.deepEqual(await cdp.eval(`Array.from(document.querySelectorAll('${selector} .source-link'),a=>[
   a.closest('article').querySelector('h3').textContent,a.textContent,a.href
  ])`),[
   ['Reference','SOURCE ↗','https://www.are.na/'],
   ['Study','VIEW ↗',`http://127.0.0.1:${port}/assets/study-1.svg`],
   ['Available PDF','PDF ↗',pdf]
  ])
  assert.deepEqual(await cdp.eval(`Array.from(document.querySelectorAll('${selector} p.micro'),p=>[
   p.closest('article').querySelector('h3').textContent,p.textContent
  ])`),[['Missing PDF','FILE UNAVAILABLE']])
  assert.deepEqual(await cdp.eval(`Array.from(document.querySelectorAll('${selector} img'),img=>img.alt)`),['Study'])
  await cdp.eval(`document.querySelector('${selector} img').scrollIntoView()`)
  await cdp.until(`document.querySelector('${selector} img').naturalWidth>0`,view+' bundled image loaded')
 }
 await cdp.eval(`document.querySelector('[data-view="grid"]').click()`)
 await cdp.until(`document.querySelectorAll('.material').length===10`,'restore Grid')
 await cdp.call('Emulation.clearDeviceMetricsOverride')
 console.log('PASS: Grid and Document show only usable material links and images')
 await cdp.eval(`(async()=>{
  const db=await import('./src/store.js')
  const space=await db.createSpace({title:'Media study',visibility:'private'})
  await db.addMaterial(space.id,{type:'image',title:'<img src=x onerror=alert(1)>',url:null,storage_path:'private/path.webp'})
  await db.addMaterial(space.id,{type:'file',title:'Native PDF',url:null,storage_path:'private/path.pdf'})
  await db.addMaterial(space.id,{type:'link',title:'Unsafe',url:'javascript:alert(1)'})
  await db.addMaterial(space.id,{type:'image',title:'Signed',url:'https://example.org/storage/v1/object/sign/base-media/private/path.webp?token=secret'})
  const release=await db.releaseSpace(space.id)
  location.hash='#space/'+space.id+'/release/'+release.id
 })()`)
 await cdp.until(`document.querySelector('.release-view .space-title')?.textContent==='Media study'`,'media release')
 assert.equal(await cdp.eval(`document.querySelectorAll('.release-view img,.release-view a').length`),0)
 assert.equal(await cdp.eval(`document.querySelector('.doc-item h3').textContent`),'<img src=x onerror=alert(1)>')
 assert.equal(await cdp.eval(`document.querySelectorAll('.doc-item p.micro').length`),3)
 assert.doesNotMatch(await cdp.eval(`document.querySelector('.release-view').innerHTML`),/private\/path|token=|javascript:/)
 await cdp.eval(`location.hash=window.__sourceSpace`)
 await cdp.until(`!!document.querySelector('[data-action="fork"]')`,'original release fork action')
 console.log('PASS: read-only release, saved order, scoped navigation and safe media')
 await cdp.eval(`document.querySelector('[data-action="release"]').click()`)
 await cdp.until(`!!document.querySelector('.compare-link')`,'compare link after second release')
 await cdp.eval(`(async()=>{
  const db=await import('./src/store.js'),id=location.hash.slice(7)
  await db.updateSpace(id,{title:'Unsaved revision',summary:'Live only'})
  await db.updateMaterial(id,window.__sourceMaterial,{title:'Live note',body:'Live text'})
  await db.moveMaterial(id,window.__sourceMaterial,'up')
  window.__comparison=document.querySelector('.compare-link').hash
  document.querySelector('.compare-link').click()
 })()`)
 await cdp.until(`document.querySelectorAll('.comparison-column').length===2`,'two saved releases')
 assert.equal(await cdp.eval(`!!document.querySelector('[data-action="download-release"]')`),false)
 assert.deepEqual(await cdp.eval(`Array.from(document.querySelectorAll('.comparison-column'),column=>[
  column.querySelector('h2').textContent,column.querySelector('.space-summary').textContent,
  Array.from(column.querySelectorAll('li h3'),h=>h.textContent)
 ])`),[
  ['Chromium integration study','Temporary integration test research',['Second observation','Browser-tested observation']],
  ['Working revision','New summary',['Browser-tested observation','Working note']]
 ])
 assert.doesNotMatch(await cdp.eval(`document.querySelector('.release-view').innerHTML`),/Unsaved revision|Live only|Live note|Live text|<img|storage_path|token=/)
 const geometry=`(()=>{
  const [a,b]=Array.from(document.querySelectorAll('.comparison-column'),el=>el.getBoundingClientRect())
  return [a.right<=b.left,a.bottom<=b.top,document.documentElement.scrollWidth<=innerWidth]
 })()`
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:1100,height:800,deviceScaleFactor:1,mobile:false})
 assert.deepEqual(await cdp.eval(geometry),[true,false,true])
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:360,height:760,deviceScaleFactor:1,mobile:true})
 assert.deepEqual(await cdp.eval(geometry),[false,true,true])
 await cdp.call('Emulation.clearDeviceMetricsOverride')
 async function key(key,windowsVirtualKeyCode){
  const params={key,code:key,windowsVirtualKeyCode}
  await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',...params,...(key==='Enter'?{text:'\r'}:{})})
  await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',...params})
 }
 await cdp.eval(`document.querySelector('#compare-first').focus()`)
 await key('Home',36)
 assert.equal(await cdp.eval(`document.querySelector('.comparison-picker').checkValidity()`),false)
 await key('Tab',9)
 assert.equal(await cdp.eval(`document.activeElement.id`),'compare-second')
 await key('End',35)
 assert.equal(await cdp.eval(`document.querySelector('.comparison-picker').checkValidity()`),true)
 await key('Tab',9)
 assert.equal(await cdp.eval(`document.activeElement.matches('.comparison-picker button[type="submit"]')`),true)
 await key('Enter',13)
 await cdp.until(`document.querySelector('.comparison-column h2')?.textContent==='Working revision'`,'keyboard swap of release versions')
 for(const hash of [
  `window.__comparison.replace(/[^/]+$/,crypto.randomUUID())`,
  `window.__comparison.replace(window.__sourceSpace,'#space/'+window.__destinationSpace)`,
  `window.__comparison.replace(/[^/]+$/,window.__releaseHash.split('/').pop())`,
  `window.__comparison+'&select=*'`
 ]){
  await cdp.eval(`location.hash=${hash}`)
  await cdp.until(`document.querySelector('.release-view h1')?.textContent==='RELEASE UNAVAILABLE'`,'unavailable comparison')
  assert.doesNotMatch(await cdp.eval(`document.querySelector('.release-view').innerHTML`),/Chromium integration study|Working revision|<select|<article/)
  await cdp.eval(`location.hash=window.__comparison`)
  await cdp.until(`!!document.querySelector('.comparison')`,'comparison deep link')
 }
 await cdp.eval(`document.querySelector('.site-header a[href^="#space/"]').click()`)
 await cdp.until(`document.querySelector('.space-title')?.textContent==='Unsaved revision'`,'back from comparison')
 console.log('PASS: saved release comparison, keyboard selection, scoped routes and mobile layout')
 await cdp.eval(`document.querySelector('[data-release="'+window.__releaseHash.split('/').pop()+'"]').click()`)
 await cdp.until(`document.querySelector('.space-title')?.textContent?.includes('— fork')`,'forked Space')
 assert.match(await cdp.eval('document.body.textContent'),/PRIVATE/)
 console.log('PASS: fork into private Space')

 await cdp.eval(`(async()=>{
  const db=await import('./src/store.js')
  window.__provenanceFork=location.hash
  await db.updateSpace(window.__sourceSpace.slice(7),{title:'Changed after forking'})
  location.hash=window.__sourceSpace
 })()`)
 await cdp.until(`document.querySelector('.space-title')?.textContent==='Changed after forking'`,'renamed source')
 assert.equal(await cdp.eval(`!!document.querySelector('.fork-source')`),false)
 await cdp.eval(`location.hash=window.__provenanceFork`)
 await cdp.until(`document.querySelector('.space-meta a.fork-source')?.hash===window.__releaseHash`,'exact fork source route')
 assert.equal(await cdp.eval(`document.querySelector('.fork-source').textContent`),'Forked from Chromium integration study · v1')
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:360,height:760,deviceScaleFactor:1,mobile:true})
 assert.equal(await cdp.eval(`document.documentElement.scrollWidth<=innerWidth`),true)
 await cdp.eval(`document.querySelector('[data-action="reset-demo"]').focus()`)
 const provenanceKey=async(key,windowsVirtualKeyCode)=>{
  const params={key,code:key,windowsVirtualKeyCode}
  await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',...params,...(key==='Enter'?{text:'\r'}:{})})
  await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',...params})
 }
 await provenanceKey('Tab',9)
 assert.equal(await cdp.eval(`document.activeElement.matches('a.fork-source')`),true)
 await provenanceKey('Enter',13)
 await cdp.until(`location.hash===window.__releaseHash&&
  document.querySelector('.release-view .space-title')?.textContent==='Chromium integration study'&&
  document.querySelector('.release-view .eyebrow')?.textContent.startsWith('RELEASE v1 ·')`,'keyboard opens saved fork release')
 await cdp.eval(`(async()=>{
  const db=await import('./src/store.js')
  await db.updateSpace(window.__sourceSpace.slice(7),{visibility:'private'})
  location.hash=window.__provenanceFork
 })()`)
 await cdp.until(`document.querySelector('.space-meta .fork-source')?.textContent==='SOURCE UNAVAILABLE'`,'unpublished fork source')
 assert.equal(await cdp.eval(`document.querySelector('.fork-source').outerHTML`),'<span class="fork-source">SOURCE UNAVAILABLE</span>')
 assert.equal(await cdp.eval(`document.querySelector('.space-meta').innerHTML.includes(window.__sourceSpace.slice(7))||
  document.querySelector('.space-meta').innerHTML.includes(window.__releaseHash.split('/').pop())`),false)
 assert.equal(await cdp.eval(`document.querySelector('.material h3')?.textContent`),'Second observation')
 assert.equal(await cdp.eval(`document.documentElement.scrollWidth<=innerWidth`),true)
 await cdp.call('Emulation.clearDeviceMetricsOverride')
 console.log('PASS: fork provenance opens the saved release and hides unpublished sources')

 // Export through the same store method that the UI's EXPORT JSON action uses,
 // then import that file through the actual new Space file-picker form.
 const exportValidated=await cdp.eval(`(async()=>{
  const db=await import('./src/store.js')
  window.__baseOriginalForkHash=location.hash
  window.__basePortableJson=await db.exportPortableSpace(location.hash.slice(7))
  const exported=JSON.parse(window.__basePortableJson)
  return exported.format==='org.base.space'&&exported.version===1&&
   exported.materials.length===2&&
   exported.materials[0].title==='Second observation'&&
   exported.materials[1].title==='Browser-tested observation'
 })()`)
 assert.equal(exportValidated,true,'Export did not serialize the complete portable Space')
 console.log('PASS: export complete Space as v1 interchange')

 await cdp.eval(`location.hash='#mine'`)
 await cdp.until(`!!document.querySelector('[data-action="import-space"]')`,'Import Space entrypoint')
 await cdp.eval(`document.querySelector('[data-action="import-space"]').click()`)
 await cdp.until(`!!document.querySelector('form[data-form="import-space"]')`,'Import Space file chooser')
 await cdp.eval(`(()=>{
  const form=document.querySelector('form[data-form="import-space"]')
  const file=new File([window.__basePortableJson],'research.base.json',{type:'application/json'})
  const transfer=new DataTransfer()
  transfer.items.add(file)
  form.elements.namedItem('file').files=transfer.files
  form.requestSubmit()
 })()`)
 await cdp.until(`location.hash.startsWith('#space/') &&
   location.hash!==window.__baseOriginalForkHash &&
   document.querySelector('.space-title')?.textContent?.includes('— fork')`,'independent imported Space')
 assert.match(await cdp.eval('document.body.textContent'),/PRIVATE/)
 assert.match(await cdp.eval('document.body.textContent'),/Browser-tested observation/)
 console.log('PASS: import a new private Space from JSON through browser form')

 // A different working-content backup includes the current material order and
 // restores via the real ZIP file-picker UI to a fresh private Space.
 const backupValidated=await cdp.eval(`(async()=>{
  const db=await import('./src/store.js')
  const archives=await import('./src/archive.js')
  window.__baseArchiveSource=location.hash
  window.__baseArchiveBlob=await db.exportSpaceBackup(location.hash.slice(7))
  const loaded=await archives.parseBackup(new Uint8Array(await window.__baseArchiveBlob.arrayBuffer()))
  return loaded.manifest.format==='org.base.space.backup'&&
   loaded.manifest.materials.length===2&&window.__baseArchiveBlob.type==='application/zip'
 })()`)
 assert.equal(backupValidated,true,'Full ZIP backup could not be generated')

 await cdp.eval(`location.hash='#mine'`)
 await cdp.until(`!!document.querySelector('[data-action="restore-backup"]')`,'Backup restore entrypoint')
 await cdp.eval(`document.querySelector('[data-action="restore-backup"]').click()`)
 await cdp.until(`!!document.querySelector('form[data-form="restore-backup"]')`,'Backup file chooser')
 await cdp.eval(`(()=>{
  const form=document.querySelector('form[data-form="restore-backup"]')
  const file=new File([window.__baseArchiveBlob],'study.backup.zip',{type:'application/zip'})
  const transfer=new DataTransfer()
  transfer.items.add(file)
  form.elements.namedItem('file').files=transfer.files
  form.requestSubmit()
 })()`)
 await cdp.until(`location.hash.startsWith('#space/')&&
   location.hash!==window.__baseArchiveSource&&
   document.querySelector('.doc-item h3, .material h3')?.textContent==='Second observation'`,'ZIP restored independent Space')
 assert.match(await cdp.eval('document.body.textContent'),/PRIVATE/)
 console.log('PASS: ZIP backup restored as a new private Space through browser form')

 // Install the mock before the live document imports the real store.
 const exploreScript=await cdp.call('Page.addScriptToEvaluateOnNewDocument',{source:`
  localStorage.removeItem('base_v1_session')
  window.__requests=[]
  window.__rows=[{id:crypto.randomUUID(),title:'Field notes',summary:'Tidal observations',visibility:'public'}]
  window.fetch=async url=>{
   const request=new URL(url,location.href)
   window.__requests.push(request.pathname+request.search)
   if(request.pathname!=='/rest/v1/spaces'||request.searchParams.get('visibility')!=='eq.public'){
    throw Error('Unexpected request '+request.pathname)
   }
   const body=JSON.stringify(window.__rows)
   if(window.__holdNext){
    window.__holdNext=false
    await new Promise(resolve=>{window.__resume=resolve})
   }
   return new Response(body,{headers:{'Content-Type':'application/json'}})
  }
 `})
 await cdp.call('Page.navigate',{url:`http://127.0.0.1:${port}/#explore`})
 await cdp.until(`window.__requests?.length===1&&document.querySelector('.card-name')?.textContent==='Field notes'`,'mocked live public directory')
 await cdp.call('Page.removeScriptToEvaluateOnNewDocument',exploreScript)
 assert.equal(await cdp.eval(`import('./src/store.js').then(db=>db.isLive)`),true)
 assert.equal(await cdp.eval(searchCount),'01')
 assert.deepEqual(await typeQueries(['t','ti','TIDAL','absent','field']),[
  ['1 / 1',['Field notes']],['1 / 1',['Field notes']],['1 / 1',['Field notes']],
  ['0 / 1',[]],['1 / 1',['Field notes']]
 ])
 await key('Escape',27)
 assert.equal(await cdp.eval(searchCount),'01')
 assert.equal(await cdp.eval('window.__requests.length'),1,'input and Escape must not fetch Spaces')

 await cdp.eval(`location.hash='#about'`)
 await cdp.until(`document.querySelector('h1')?.textContent==='ABOUT'`,'leave live Explore')
 await cdp.eval(`window.__rows[0].title='Updated directory';location.hash='#explore'`)
 await cdp.until(`document.querySelector('.card-name')?.textContent==='Updated directory'`,'fresh public list on return')
 assert.equal(await cdp.eval('window.__requests.length'),2)
 assert.deepEqual(await typeQueries(['updated']),[['1 / 1',['Updated directory']]])

 // An older auth render must never replace the newer list or its search binding.
 await cdp.eval(`window.__holdNext=true;window.dispatchEvent(new Event('base-auth-changed'))`)
 await cdp.until(`typeof window.__resume==='function'`,'pending public list')
 await cdp.eval(`window.__rows=[];window.dispatchEvent(new Event('base-auth-changed'))`)
 await cdp.until(`document.querySelector('#cards .minimal-empty')?.textContent.includes('No published Spaces yet.')`,'empty directory with retained query')
 assert.equal(await cdp.eval(`${searchInput}.value`),'updated')
 await cdp.eval(`window.__resume();new Promise(resolve=>setTimeout(resolve,0))`)
 assert.deepEqual(await cdp.eval(cardTitles),[])
 assert.equal(await cdp.eval(searchCount),'0 / 0')
 await cdp.eval(`${searchInput}.focus()`)
 await key('Escape',27)
 assert.equal(await cdp.eval(`${searchInput}.value`),'')
 assert.equal(await cdp.eval(searchCount),'00')
 assert.equal(await cdp.eval(`document.querySelector('#cards a')?.hash`),'#example')
 assert.equal(await cdp.eval('window.__requests.length'),4)
 await cdp.eval(`location.hash='#mine'`)
 await cdp.until(`!!document.querySelector('form[data-form="signin"]')`,'anonymous Mine remains sign-in')
 await cdp.eval(`location.hash='#explore'`)
 await cdp.until(`document.querySelector('#cards a')?.hash==='#example'`,'truly empty Explore')
 assert.equal(await cdp.eval(searchInput),null)
 assert.equal(await cdp.eval(searchCount),'00')
 assert.equal(await cdp.eval('window.__requests.length'),5)
 console.log('PASS: live public REST count, fresh returns, stale auth responses and empty Explore')

 // Both tabs install the mock before loading live modules. Never forward a request.
 for(const allowed of [true,false]){
  const space=crypto.randomUUID(),material=crypto.randomUUID(),member=crypto.randomUUID()
  const hash='#space/'+space+'/material/'+material
  const base=`http://127.0.0.1:${port}/`
  const source=`(()=>{
   const space=${JSON.stringify(space)},material=${JSON.stringify(material)}
   const member=${JSON.stringify(member)},allowed=${allowed}
   window.__unexpected=[]
   window.__calls=[]
   window.fetch=async(url,opts={})=>{
    const {pathname:path,searchParams:q}=new URL(url,location.href)
    const auth=opts.headers?.Authorization==='Bearer smoke-token'
    const reply=data=>new Response(JSON.stringify(data))
    window.__calls.push([url,opts.body||''])
    if(path==='/auth/v1/otp'&&opts.method==='POST'&&!auth&&
       JSON.parse(opts.body).email==='guest@example.test'){
     window.__redirect=q.get('redirect_to')
     return reply({})
    }
    if(path==='/rest/v1/spaces'&&q.get('id')==='eq.'+space){
     window.__checked=auth
     return reply(auth&&allowed?[{id:space,owner_id:'different-owner',visibility:'private',title:'Restricted study'}]:[])
    }
    if(auth){
     if(path==='/auth/v1/user')return reply({id:member,email:'guest@example.test'})
     if(path==='/rest/v1/memberships')return reply([{status:'active'}])
     if(allowed&&path==='/rest/v1/materials'&&q.get('space_id')==='eq.'+space)
      return reply([{id:material,space_id:space,type:'note',title:'Restricted observation'}])
     if(allowed&&path==='/rest/v1/space_collaborators'&&q.get('user_id')==='eq.'+member)
      return reply([{user_id:member}])
     if(allowed&&['/rest/v1/space_links','/rest/v1/releases'].includes(path))return reply([])
    }
    window.__unexpected.push(path)
    throw Error('Unexpected request '+path)
   }
  })()`
  await cdp.eval(`localStorage.removeItem('base_v1_session')`)
  const preload=await cdp.call('Page.addScriptToEvaluateOnNewDocument',{source})
  await cdp.call('Page.navigate',{url:base+'?guest='+crypto.randomUUID()+hash})
  await cdp.until(`window.__checked===false&&!!document.querySelector('main [data-action="space-signin"]')`,'guest recovery action')
  await cdp.call('Page.removeScriptToEvaluateOnNewDocument',preload)
  assert.doesNotMatch(await cdp.eval('document.body.innerText'),/Restricted|PRIVATE/)
  await cdp.eval(`document.querySelector('main [data-action="space-signin"]').click()`)
  await cdp.until(`location.hash==='#signin'&&!!document.querySelector('#signin-email')`,'existing sign-in form')
  await cdp.eval(`(()=>{const input=document.querySelector('#signin-email');input.value='Guest@example.test';input.form.requestSubmit()})()`)
  await cdp.until(`window.__redirect&&document.querySelector('.toast')?.textContent.includes('inbox')`,'mock OTP delivery')
  const redirect=new URL(await cdp.eval('window.__redirect'))
  assert.equal(redirect.origin+redirect.pathname,base)
  assert.equal(redirect.hash,'')
  assert.deepEqual([...redirect.searchParams.keys()],['signin_nonce'])
  assert.match(redirect.searchParams.get('signin_nonce'),/^[a-f0-9-]{36}$/)
  const otp=await cdp.eval(`window.__calls.filter(([url])=>url.includes('/auth/v1/otp'))`)
  assert.equal(otp.length,1)
  assert.doesNotMatch(decodeURIComponent(JSON.stringify(otp)),new RegExp(space+'|'+material))
  const tab=await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`,{method:'PUT'})).json()
  const ws=new WebSocket(tab.webSocketDebuggerUrl)
  try{
   await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject})
   const callback=new CDP(ws)
   await callback.call('Page.enable')
   await callback.call('Runtime.enable')
   await callback.call('Page.addScriptToEvaluateOnNewDocument',{source})
   await callback.call('Page.navigate',{url:redirect.href+'#access_token=smoke-token&refresh_token=smoke-refresh&expires_in=3600'})
   await callback.until(`window.__checked===true&&!!document.querySelector('main h1')`,'authenticated Space lookup')
   assert.equal(await callback.eval('location.href'),base+hash)
   assert.equal(await callback.eval(`localStorage.getItem('base_v1_signin_return')`),null)
   if(allowed){
    assert.equal(await callback.eval(`document.querySelector('.material-focused h3')?.textContent`),'Restricted observation')
    assert.equal(await callback.eval(`!!document.querySelector('[data-action="edit-material"]')`),true)
   }else{
    assert.equal(await callback.eval(`document.querySelector('main h1').textContent`),'SPACE UNAVAILABLE')
    assert.doesNotMatch(await callback.eval('document.querySelector("main").innerText'),/Restricted|PRIVATE|SIGN IN/)
   }
   assert.deepEqual(callback.exceptions,[])
  }finally{ws.close();await fetch(`http://127.0.0.1:${debugPort}/json/close/${tab.id}`)}
 }
 console.log('PASS: mocked cross-tab email return, collaborator focus and generic denial')

 await cdp.call('Emulation.setDeviceMetricsOverride',{width:360,height:760,deviceScaleFactor:1,mobile:true})
 const ownerUrl=`http://127.0.0.1:${port}/?owner=${crypto.randomUUID()}#mine`
 const ownerScript=await cdp.call('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
  if(location.href!==${JSON.stringify(ownerUrl)})return
  const owner={id:crypto.randomUUID(),email:'owner@example.test'}
  const spaces=['private','public'].map(visibility=>({
   id:crypto.randomUUID(),owner_id:owner.id,title:visibility+' study',visibility,updated_at:new Date().toISOString()
  }))
  localStorage.setItem('base_v1_session',JSON.stringify({access_token:'mock-owner',refresh_token:'mock-refresh',
   expires_at:Math.floor(Date.now()/1000)+3600}))
  window.confirm=()=>true
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
   if(window.__deny)throw Error('Denied')
   window.__copied=text
  }}})
  let rows=[],failList=false
  window.__unexpected=[]
  window.fetch=async(url,opts={})=>{
   const {pathname:path,searchParams:q}=new URL(url,location.href)
   const reply=(data,status=200)=>new Response(JSON.stringify(data),{status})
   const body=JSON.parse(opts.body||'{}')
   if(opts.headers?.Authorization==='Bearer mock-owner'){
    if(path==='/auth/v1/user')return reply(owner)
    if(path==='/rest/v1/memberships')return reply([{status:'active'}])
    if(path==='/rest/v1/spaces')return reply(spaces.filter(s=>q.get('id')==='eq.'+s.id||q.get('owner_id')==='eq.'+owner.id))
    if(['/rest/v1/space_collaborators','/rest/v1/materials','/rest/v1/space_links','/rest/v1/releases'].includes(path))return reply([])
    if(opts.method==='POST'&&body.target_space_id===spaces[0].id){
     const email=body.invitee_email
     if(path==='/rest/v1/rpc/base_list_collaborators'){
      if(failList){failList=false;return reply({message:'List unavailable'},503)}
      return reply(rows)
     }
     if(path==='/rest/v1/rpc/invite_space_collaborator'){
      if(email==='unknown@example.test')return reply({message:'Member unavailable'},400)
      rows.push({email,member_id:crypto.randomUUID()})
      failList=email==='second@example.test'
      return reply(null)
     }
     if(path==='/rest/v1/rpc/base_revoke_collaborator'){
      const count=rows.length
      rows=rows.filter(row=>row.email!==email)
      return reply(rows.length<count)
     }
    }
    if(path==='/rest/v1/rpc/base_list_collaborators'&&body.target_space_id===spaces[1].id)return reply([])
   }
   window.__unexpected.push(opts.method+' '+path+'?'+q)
   throw Error('Unexpected request '+path)
  }
 })()`})
 const navigation=await cdp.call('Page.navigate',{url:ownerUrl})
 assert.ok(navigation.loaderId,navigation.errorText||'Expected a fresh owner document')
 await cdp.until(`location.href===${JSON.stringify(ownerUrl)}&&document.readyState==='complete'`,'owner document')
 await cdp.call('Page.removeScriptToEvaluateOnNewDocument',ownerScript)
 assert.equal(await cdp.eval(`JSON.parse(localStorage.getItem('base_v1_session'))?.access_token`),'mock-owner')
 assert.equal(await cdp.eval(`typeof window.__requests`),'undefined','Explore preload leaked into owner document')
 assert.deepEqual(await cdp.eval(`window.__unexpected`),[],'Owner fetch mock missing or unexpected requests')
 const fits=async()=>assert.equal(await cdp.eval('innerWidth===360&&document.documentElement.scrollWidth<=innerWidth'),true)
 const openStudy=async visibility=>{
  await cdp.until(`location.hash==='#mine'&&!!document.querySelector('main h1')&&
   !document.querySelector('.space-hero')`,'mock owner Mine')
  assert.equal(await cdp.eval(`document.querySelector('main h1').textContent`),'MY SPACES')
  assert.deepEqual(await cdp.eval(`${cardTitles}.sort()`),['private study','public study'])
  await cdp.eval(`Array.from(document.querySelectorAll('.space-card')).find(a=>a.textContent==='${visibility} study').click()`)
  await cdp.until(`document.querySelector('.space-title')?.textContent==='${visibility} study'`,'open '+visibility+' Space')
  await fits()
 }
 const clickAction=action=>cdp.eval(`document.querySelector('[data-action="${action}"]').click()`)
 const invite=async email=>{
  await clickAction('invite')
  await cdp.eval(`(()=>{const input=document.querySelector('#dialog-email');input.value=${JSON.stringify(email)};input.form.requestSubmit()})()`)
 }
 const notice=`document.querySelector('.toast')?.textContent`
 await openStudy('private')
 await invite('member@example.test')
 await cdp.until(`!document.querySelector('.dialog')&&document.querySelector('.release-row span')?.textContent==='member@example.test'&&${notice}?.includes('Collaborator added')`,'visible invitation refresh')
 await fits()
 await invite('unknown@example.test')
 await cdp.until(`document.querySelector('.dialog .notice.error')?.textContent.includes('Invitation failed. Member unavailable')`,'invitation rejected')
 await fits()
 await cdp.eval(`document.querySelector('.dialog-header [data-action="close-modal"]').click()`)
 await invite('second@example.test')
 await cdp.until(`${notice}?.includes('Collaborator added, but the list could not refresh')&&!document.querySelector('.dialog')`,'successful invitation with failed refresh')
 assert.equal(await cdp.eval(`document.querySelector('.release-row span').textContent`),'member@example.test')
 await fits()
 await clickAction('revoke-collaborator')
 await cdp.until(`document.querySelector('.release-row span')?.textContent==='second@example.test'&&document.querySelectorAll('[data-action="revoke-collaborator"]').length===1`,'revoked member removed')
 await clickAction('copy-link')
 await cdp.until(`window.__copied===location.href&&${notice}?.includes('does not grant access')`,'private link warning')
 await fits()
 await cdp.eval(`window.__deny=true;window.__copied=null`)
 await clickAction('copy-link')
 await cdp.until(`!window.__copied&&${notice}?.startsWith('Could not copy.')`,'clipboard rejection')
 await fits()
 await cdp.eval(`window.__deny=false;document.querySelector('.header-access').click()`)
 await openStudy('public')
 await clickAction('copy-link')
 await cdp.until(`window.__copied===location.href&&${notice}==='Space link copied.'`,'public link copied')
 await fits()
 assert.deepEqual(await cdp.eval('window.__unexpected'),[])
 await cdp.call('Emulation.clearDeviceMetricsOverride')
 console.log('PASS: live owner invitations, refresh failure, revocation and mobile sharing')

 assert.deepEqual(cdp.exceptions,[], 'Uncaught JavaScript browser exceptions: '+cdp.exceptions.join('; '))
 console.log('PASS: no uncaught browser JavaScript exceptions')
}finally{
 socket?.close()
 chrome?.kill('SIGKILL')
 server.kill('SIGKILL')
 rmSync(dir,{recursive:true,force:true})
}
