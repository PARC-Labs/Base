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

test('preview attributes the exact saved release only while its Space is public',async()=>{
 db.resetDemo()
 const space=await db.createSpace({title:'Saved <study> & notes',visibility:'public'})
 await db.addMaterial(space.id,{type:'note',title:'Observation',body:'Saved text'})
 const release=await db.releaseSpace(space.id)
 const fork=await db.getSpace(await db.forkRelease(release.id))
 assert.equal(fork.parent_release_id,release.id)
 assert.equal(fork.title,'Saved <study> & notes — fork')
 await db.updateSpace(space.id,{title:'Working title'})
 await db.releaseSpace(space.id)
 const read=()=>db.getForkSource(fork.parent_release_id)
 const before=[...memory]
 assert.deepEqual(await read(),{
  id:release.id,space_id:space.id,version:1,title:'Saved <study> & notes'
 })
 assert.deepEqual([...memory],before)
 assert.equal(await db.getForkSource(space.id),null)
 await db.updateSpace(space.id,{visibility:'private'})
 assert.ok(await db.getRelease(space.id,release.id))
 assert.equal(await read(),null)
 assert.equal((await db.getSpace(fork.id)).materials[0].body,'Saved text')
 await db.updateSpace(space.id,{visibility:'public'})
 assert.ok(await read())
 release.snapshot.title='   '
 assert.equal(await read(),null)
 release.snapshot.title='Saved'
 release.version=0
 assert.equal(await read(),null)
 release.version=1
 release.space_id=crypto.randomUUID()
 assert.equal(await read(),null)
})

test('live provenance uses one public metadata read and fails closed',()=>{
 const script=`
 import assert from 'node:assert/strict'
 globalThis.location={origin:'https://example.org',pathname:'/',search:'',hash:''}
 const db=await import('./src/store.js')
 assert.equal(db.isLive,true)
 const s='11111111-1111-4111-8111-111111111111',r='22222222-2222-4222-8222-222222222222'
 const source={id:s,visibility:'public'}
 const row={id:r,space_id:s,version:3,title:'Saved',source}
 const calls=[]
 let rows=[row],status=200
 globalThis.fetch=async(input,options)=>{
  calls.push({url:new URL(input),method:options.method})
  if(!status)throw Error('Network unavailable')
  return {ok:status===200,status,text:async()=>JSON.stringify(rows)}
 }
 for(const bad of [null,undefined,'',false,[r],{},r+'&select=*',r+'%26or=(id.neq.x)',r+'/other'])
  assert.equal(await db.getForkSource(bad),null)
 assert.equal(calls.length,0)
 const read=()=>db.getForkSource(r)
 assert.deepEqual(await read(),{id:r,space_id:s,version:3,title:'Saved'})
 assert.equal(calls.length,1)
 const {url,method}=calls[0]
 assert.equal(method,'GET')
 assert.equal(url.pathname,'/rest/v1/releases')
 assert.deepEqual([...url.searchParams],[
  ['select','id,space_id,version,title:snapshot->title,source:spaces!releases_space_id_fkey!inner(id,visibility)'],
  ['id','eq.'+r],['source.visibility','eq.public'],['limit','1']
 ])
 for(rows of [null,{},[],[null],[row,row],[{...row,id:s}],[{...row,space_id:r}],
  [{...row,space_id:'bad',source:{...source,id:'bad'}}],
  ...[null,[],[source],{id:r,visibility:'public'},{id:s},{...source,visibility:'private'}].map(source=>[{...row,source}]),
  ...[null,{},['Saved'],'','   ','x'.repeat(141)].map(title=>[{...row,title}]),
  ...[null,0,-1,1.5,'3',2147483648].map(version=>[{...row,version}])])
  assert.equal(await read(),null)
 rows={message:'Private backend detail'}
 for(status of [401,403,404,500,0])assert.equal(await read(),null)
 assert.ok(calls.every(c=>c.method==='GET'&&c.url.href===url.href))
 `
 const result=spawnSync(process.execPath,['--input-type=module','--eval',script],{
  encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}
 })
 assert.equal(result.status,0,result.stderr)
})
