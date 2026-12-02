import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {buildPortableSpace,serializePortableSpace,parsePortableSpace,MAX_PORTABLE_BYTES} from '../src/portable.js'

const example={
 id:'original-space',
 title:'Coastal instrumentation',
 summary:'A reproducible independent study.',
 cover_url:null,
 materials:[
  {type:'note',title:'Observation',body:'Measure twice.',url:null},
  {type:'link',title:'Reference',body:null,url:'https://example.org/research'},
  {type:'image',title:'Diagram',body:'External illustration',url:'assets/study-1.svg'}
 ]
}
test('Space interchange v1 round-trips text, links, media references and ordered materials',()=>{
 const json=serializePortableSpace(example)
 const obj=parsePortableSpace(json)
 assert.equal(obj.format,'org.base.space')
 assert.equal(obj.version,1)
 assert.equal(obj.space.title,example.title)
 assert.equal(obj.materials[0].body,'Measure twice.')
 assert.equal(obj.materials[1].type,'link')
 assert.equal(obj.materials[2].url,'https://parc-labs.github.io/Base/assets/study-1.svg')
 assert.equal(obj.origin.space_id,'original-space')
 assert.ok(obj.exported_at.includes('T'))
 assert.ok(!json.includes('owner_id'))
 assert.ok(!json.includes('access_token'))
})
test('untrusted documents cannot set permissions or import private media',()=>{
 const base=buildPortableSpace(example)
 for(const mutation of [
  d=>{d.version=2},
  d=>{d.format='another.network'},
  d=>{d.materials[0].type='file'},
  d=>{d.materials[0].storage_path='secret.pdf'},
  d=>{d.materials[0].title=''},
  d=>{d.materials[0].body=''},
  d=>{d.materials[1].url='javascript:alert(1)'},
  d=>{d.materials[1].url='http://insecure.example/'},
  d=>{d.materials[1].url='https://user:pass@example.org/'},
  d=>{d.materials[1].url=null},
  d=>{d.space.title='x'},
  d=>{d.space.cover_url='file:///etc/passwd'},
  d=>{d.materials=new Array(201).fill(base.materials[0])}
 ]){
  const altered=structuredClone(base);mutation(altered)
  assert.throws(()=>parsePortableSpace(JSON.stringify(altered)))
 }
 assert.throws(()=>serializePortableSpace({...example,materials:[{type:'file',title:'PDF',storage_path:'private/f.pdf'}]}),/Native images and PDFs/)
})
test('invalid and excessive JSON cannot exhaust the browser',()=>{
 assert.throws(()=>parsePortableSpace('{"invalid"'),/Invalid JSON/)
 assert.throws(()=>parsePortableSpace(' '.repeat(MAX_PORTABLE_BYTES+1)),/1.5 MB/)
 assert.throws(()=>parsePortableSpace('[]'),/Unsupported Base Space/)
})
test('preview import makes a private independent copy with all materials',async()=>{
 const old=globalThis.localStorage,locationBackup=globalThis.location
 const data=new Map()
 globalThis.localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
 globalThis.location={origin:'https://parc-labs.github.io',pathname:'/Base/',search:'?preview=1',hash:'#mine'}
 try{
  const db=await import('../src/store.js')
  db.resetDemo()
  const doc=serializePortableSpace(example)
  const newId=await db.importPortableSpace(doc)
  const imported=await db.getSpace(newId)
  assert.equal(imported.visibility,'private')
  assert.equal(imported.owner_id,db.me().user.id)
  assert.deepEqual(imported.materials.map(m=>m.title),example.materials.map(m=>m.title))
  const exported=await db.exportPortableSpace(newId)
  assert.equal(parsePortableSpace(exported).space.title,example.title)
  assert.ok(data.get('base_v1_demo_20261028'))
  assert.notEqual(newId,example.id)
  const before=(await db.listSpaces('mine')).length
  await assert.rejects(()=>db.importPortableSpace(JSON.stringify({...JSON.parse(doc),version:22})))
  assert.equal((await db.listSpaces('mine')).length,before)
 }finally{
  globalThis.localStorage=old
  globalThis.location=locationBackup
 }
})
test('live import uses an authenticated RPC, not a sequence of non-atomic inserts',()=>{
 const source=`
  const session={access_token:'test-jwt',refresh_token:'refresh',expires_at:Math.floor(Date.now()/1000)+3600}
  globalThis.localStorage={getItem:k=>k==='base_v1_session'?JSON.stringify(session):null,setItem(){},removeItem(){}}
  globalThis.location={origin:'https://parc-labs.github.io',pathname:'/Base/',search:'',hash:'#mine'}
  const calls=[]
  globalThis.fetch=async(url,options={})=>{
   calls.push({url,options})
   if(url.endsWith('/auth/v1/user'))return {ok:true,status:200,text:async()=>JSON.stringify({id:'11111111-1111-4111-8111-111111111111',email:'member@example.org'})}
   if(url.includes('/rest/v1/memberships'))return {ok:true,status:200,text:async()=>JSON.stringify([{status:'active'}])}
   if(url.endsWith('/rest/v1/rpc/base_import_space'))return {ok:true,status:200,text:async()=>JSON.stringify('22222222-2222-4222-8222-222222222222')}
   throw Error('Unexpected endpoint '+url)
  }
  const db=await import('./src/store.js')
  await db.init()
  const doc={format:'org.base.space',version:1,space:{title:'Migration specimen',summary:'',cover_url:null},materials:[{type:'note',title:'Text',body:'observed',url:null}]}
  const imported=await db.importPortableSpace(JSON.stringify(doc))
  if(imported!=='22222222-2222-4222-8222-222222222222')throw Error('Missing imported Space')
  const call=calls.find(x=>x.url.endsWith('base_import_space'))
  if(!call||call.options.headers.Authorization!=='Bearer test-jwt')throw Error('Missing authenticated RPC')
  if(JSON.parse(call.options.body).p_document.space.title!=='Migration specimen')throw Error('Wrong document')
  if(calls.some(x=>x.options.method==='POST'&&x.url.includes('/rest/v1/materials')))throw Error('Partial material inserts')
 `
 const r=spawnSync(process.execPath,['--input-type=module','--eval',source],{
  cwd:process.cwd(),encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}
 })
 assert.equal(r.status,0,r.stderr)
})
