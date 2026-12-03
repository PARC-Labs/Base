import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'

const values=new Map()
globalThis.localStorage={
 getItem:key=>values.get(key)||null,
 setItem:(key,value)=>values.set(key,value),
 removeItem:key=>values.delete(key)
}
globalThis.location={origin:'https://parc-labs.github.io',pathname:'/Base/',search:'?preview=1',hash:'#mine'}
const db=await import('../src/store.js')

test('existing notes can be revised, preserving identity and order',async()=>{
 db.resetDemo()
 const space=await db.createSpace({title:'Field journal',summary:'',visibility:'private'})
 const initial=await db.addMaterial(space.id,{type:'note',title:'First observation',body:'Working hypothesis',url:null})
 const revised=await db.updateMaterial(space.id,initial.id,{title:'Revised observation',body:'Reproducible method',url:''})
 assert.equal(revised.id,initial.id)
 assert.equal(revised.position,initial.position)
 assert.equal(revised.type,'note')
 const loaded=await db.getSpace(space.id)
 assert.equal(loaded.materials.length,1)
 assert.equal(loaded.materials[0].title,'Revised observation')
 assert.equal(loaded.materials[0].body,'Reproducible method')
 const index=await db.listSpaces('mine')
 assert.ok(index.some(s=>s.id===space.id))
})
test('invalid, cross-Space and privileged-field updates are rejected without changing a note',async()=>{
 db.resetDemo()
 const a=await db.createSpace({title:'Study A',visibility:'private',summary:''})
 const b=await db.createSpace({title:'Study B',visibility:'private',summary:''})
 const note=await db.addMaterial(a.id,{type:'note',title:'Observation',body:'Unchanged',url:null})
 const attempts=[
  ()=>db.updateMaterial(b.id,note.id,{title:'Wrong Space',body:'Wrong',url:''}),
  ()=>db.updateMaterial(a.id,note.id,{title:'',body:'New',url:''}),
  ()=>db.updateMaterial(a.id,note.id,{title:'Too much',body:'x'.repeat(10001),url:''}),
  ()=>db.updateMaterial(a.id,note.id,{title:'Empty',body:'   ',url:''}),
  ()=>db.updateMaterial(a.id,note.id,{title:'Forged',body:'New',owner_id:'attacker'}),
  ()=>db.updateMaterial(a.id,note.id,{title:'Forged',body:'New',storage_path:'other/file'}),
  ()=>db.updateMaterial(a.id,note.id,{title:'Forged',body:'New',space_id:b.id}),
  ()=>db.updateMaterial(a.id,note.id,{title:'Forged',body:'New',type:'link'})
 ]
 for(const run of attempts)await assert.rejects(run)
 const reloaded=await db.getSpace(a.id)
 assert.equal(reloaded.materials[0].title,'Observation')
 assert.equal(reloaded.materials[0].body,'Unchanged')
})
test('external URL editing requires HTTPS and does not overwrite native objects',async()=>{
 db.resetDemo()
 const space=await db.createSpace({title:'Reference study',visibility:'private',summary:''})
 const link=await db.addMaterial(space.id,{type:'link',title:'Source',url:'https://example.org/',body:null})
 for(const url of ['javascript:alert(1)','http://example.org/','ftp://example.org/','https://person:password@example.org/','invalid'])
  await assert.rejects(()=>db.updateMaterial(space.id,link.id,{title:'New source',url,body:''}))
 const changed=await db.updateMaterial(space.id,link.id,{title:'New source',url:'https://example.org/new',body:'Commentary'})
 assert.equal(changed.url,'https://example.org/new')
 assert.equal(changed.body,'Commentary')
 const native=await db.addMaterial(space.id,{
  type:'image',title:'Uploaded diagram',url:null,body:null,storage_path:space.id+'/image.webp'
 })
 await assert.rejects(()=>db.updateMaterial(space.id,native.id,{
  title:'Uploaded diagram',url:'https://example.org/replace',body:'caption'
 }))
 const caption=await db.updateMaterial(space.id,native.id,{
  title:'Instrument test',body:'Revision without reupload',url:''
 })
 assert.equal(caption.storage_path,native.storage_path)
 assert.equal(caption.url,null)
 assert.equal(caption.body,'Revision without reupload')
})
test('live updates are scoped to both material ID and Space ID and authenticated',()=>{
 const code=`
  const session={access_token:'jwt',refresh_token:'refresh',expires_at:Math.floor(Date.now()/1000)+3600}
  globalThis.localStorage={getItem:k=>k==='base_v1_session'?JSON.stringify(session):null,setItem(){},removeItem(){}}
  globalThis.location={origin:'https://parc-labs.github.io',pathname:'/Base/',search:'',hash:'#mine'}
  const spaceId='11111111-1111-4111-8111-111111111111'
  const materialId='22222222-2222-4222-8222-222222222222'
  const paths=[],updates=[]
  globalThis.fetch=async(url,options={})=>{
   const path=new URL(url).pathname+new URL(url).search;paths.push(path)
   let payload
   if(path.startsWith('/auth/v1/user'))payload={id:'33333333-3333-4333-8333-333333333333',email:'editor@example.org'}
   else if(path.includes('/rest/v1/memberships'))payload=[{status:'active'}]
   else if(path.includes('/rest/v1/materials')&&options.method==='PATCH'){
    updates.push({path,options})
    payload=path.includes('space_id=eq.'+spaceId)?[{id:materialId,space_id:spaceId,type:'note',title:'Updated',url:null,body:'Edited'}]:[]
   }else if(path.includes('/rest/v1/materials'))payload=[{id:materialId,space_id:spaceId,type:'note',title:'Original',body:'Original',url:null,storage_path:null}]
   else throw Error('Unexpected route '+path)
   return {ok:true,status:200,text:async()=>JSON.stringify(payload)}
  }
  const db=await import('./src/store.js')
  await db.init()
  const m=await db.updateMaterial(spaceId,materialId,{title:'Updated',body:'Edited',url:''})
  if(m.title!=='Updated'||updates.length!==1)throw Error('Edit failed')
  const update=updates[0]
  if(!update.path.includes('id=eq.'+materialId)||!update.path.includes('space_id=eq.'+spaceId))
   throw Error('Missing combined ownership scope')
  if(update.options.method!=='PATCH'||update.options.headers.Authorization!=='Bearer jwt')
   throw Error('Missing verified authenticated update')
  if(update.options.headers.Prefer!=='return=representation')throw Error('Missing update confirmation')
  const patch=JSON.parse(update.options.body)
  if(Object.keys(patch).sort().join(',')!=='body,title,url'||patch.body!=='Edited')
   throw Error('Update included forbidden fields')
 `
 const r=spawnSync(process.execPath,['--input-type=module','--eval',code],{
  cwd:process.cwd(),encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}
 })
 assert.equal(r.status,0,r.stderr)
})
