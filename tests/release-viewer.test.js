import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'

const memory=new Map()
globalThis.localStorage={
 getItem:key=>memory.get(key)??null,
 setItem:(key,value)=>memory.set(key,value),
 removeItem:key=>memory.delete(key)
}
globalThis.location={origin:'https://example.org',pathname:'/',search:'?preview=1',hash:''}
const db=await import('../src/store.js')

test('release reads preserve saved content, order and current preview access',async()=>{
 db.resetDemo()
 const space=await db.createSpace({title:'Original',summary:'Saved summary',visibility:'public'})
 const other=await db.createSpace({title:'Other',visibility:'private'})
 const a=await db.addMaterial(space.id,{type:'note',title:'A',body:'Original A'})
 const b=await db.addMaterial(space.id,{type:'procedure',title:'B',body:'Original B'})
 await db.moveMaterial(space.id,b.id,'up')
 const release=await db.releaseSpace(space.id)
 await db.updateSpace(space.id,{title:'Working',summary:'Changed'})
 await db.updateMaterial(space.id,a.id,{title:'Revised',body:'New text'})
 await db.moveMaterial(space.id,a.id,'up')
 const before=[...memory]
 const read=()=>db.getRelease(space.id,release.id)
 const result=await read()
 assert.equal(result.snapshot.title,'Original')
 assert.equal(result.snapshot.summary,'Saved summary')
 assert.deepEqual(result.snapshot.materials.map(m=>[m.title,m.body]),[['B','Original B'],['A','Original A']])
 result.snapshot.materials[0].title='Changed by caller'
 assert.equal((await read()).snapshot.materials[0].title,'B')
 assert.equal(await db.getRelease(other.id,release.id),null)
 assert.equal(await db.getRelease(space.id,other.id),null)
 assert.deepEqual([...memory],before)
 await db.updateSpace(space.id,{visibility:'private'})
 assert.ok(await read())
 await db.updateSpace(space.id,{owner_id:other.id})
 assert.equal(await read(),null)
 await db.updateSpace(space.id,{visibility:'public'})
 assert.ok(await read())
})

test('release projection drops native locations, credentials and unsafe sources',async()=>{
 db.resetDemo()
 const space=await db.createSpace({title:'Sources',visibility:'public'})
 const r=await db.releaseSpace(space.id)
 r.snapshot.materials=[
  {type:'file',title:'PDF',storage_path:'secret.pdf',asset_url:'https://example.org/?token=secret'},
  {type:'image',title:'Upload',storage_path:'secret.webp',url:'https://example.org/secret.webp'},
  {type:'image',title:'Missing',url:null},
  {type:'link',title:'Script',url:'javascript:alert(1)'},
  {type:'image',title:'Signed',url:'https://example.org/storage/v1/object/sign/base-media/secret?token=x'},
  {type:'link',title:'Credentials',url:'https://secret@example.org/'},
  {type:'link',title:'Source',url:'https://example.org/article?q=1'}
 ]
 const result=await db.getRelease(space.id,r.id)
 assert.deepEqual(result.snapshot.materials.map(m=>m.url),[null,null,null,null,null,null,'https://example.org/article?q=1'])
 assert.doesNotMatch(JSON.stringify(result),/secret|storage_path|asset_url|javascript:/)
 r.snapshot.materials=null
 assert.equal(await db.getRelease(space.id,r.id),null)
})

test('live detail uses both equality filters, rejects injection and respects RLS denial',()=>{
 const script=`
 import assert from 'node:assert/strict'
 globalThis.location={origin:'https://example.org',pathname:'/',search:'',hash:''}
 const db=await import('./src/store.js')
 assert.equal(db.isLive,true)
 const s='11111111-1111-4111-8111-111111111111',r='22222222-2222-4222-8222-222222222222'
 const row={id:r,space_id:s,version:1,created_at:'2026-01-01',snapshot:{title:'Saved',summary:'',materials:[]}}
 const calls=[]
 let rows=[row],status=200
 globalThis.fetch=async(url,options)=>{
  calls.push({url:new URL(url),method:options.method})
  return {ok:status===200,status,text:async()=>JSON.stringify(rows)}
 }
 for(const bad of [s+'&or=(id.neq.x)',s+'%26select=*',null,[s]]){
  assert.equal(await db.getRelease(bad,r),null)
  assert.equal(await db.getRelease(s,bad),null)
 }
 assert.equal(calls.length,0)
 await db.listReleases(s)
 assert.equal(calls[0].url.searchParams.get('select'),'id,space_id,version,created_at')
 assert.equal((await db.getRelease(s,r)).snapshot.title,'Saved')
 const {url,method}=calls[1]
 assert.equal(method,'GET')
 assert.equal(url.pathname,'/rest/v1/releases')
 assert.equal(url.searchParams.get('space_id'),'eq.'+s)
 assert.equal(url.searchParams.get('id'),'eq.'+r)
 assert.equal(url.searchParams.get('limit'),'1')
 assert.ok(url.searchParams.get('select').split(',').includes('snapshot'))
 assert.equal(calls.length,2)
 for(rows of [[],[{...row,id:s}],[{...row,space_id:r}]])assert.equal(await db.getRelease(s,r),null)
 status=403
 rows={message:'private backend detail'}
 assert.equal(await db.getRelease(s,r),null)
 `
 const result=spawnSync(process.execPath,['--input-type=module','--eval',script],{
  encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}
 })
 assert.equal(result.status,0,result.stderr)
})
