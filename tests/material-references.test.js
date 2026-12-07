import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'

const memory=new Map()
globalThis.localStorage={
 getItem:key=>memory.get(key)||null,
 setItem:(key,v)=>memory.set(key,v),
 removeItem:key=>memory.delete(key)
}
globalThis.location={origin:'https://parc-labs.github.io',pathname:'/Base/',search:'?preview=1',hash:'#explore'}
const db=await import('../src/store.js')

test('material links are deterministic and contain no signed storage URL',()=>{
 db.resetDemo()
 const source='00000000-0000-4000-8000-000000000101'
 const material='00000000-0000-4000-8000-000000000202'
 const url=db.materialPageUrl(source,material)
 assert.equal(url,'https://parc-labs.github.io/Base/#space/'+source+'/material/'+material)
 assert.doesNotMatch(url,/token|sign|storage/)
 assert.throws(()=>db.materialPageUrl('../../private',material))
 assert.throws(()=>db.materialPageUrl(source,'invalid'))
})
test('a public material can be referenced into a second Space without copying media',async()=>{
 db.resetDemo()
 const source=(await db.listSpaces('explore'))[0]
 const sourceSpace=await db.getSpace(source.id)
 const original=sourceSpace.materials[0]
 const destination=await db.createSpace({title:'Independent field notes',summary:'',visibility:'private'})
 const result=await db.referenceMaterial(source.id,original.id,destination.id,'Why this matters')
 assert.equal(result.type,'link')
 assert.equal(result.title,original.title)
 assert.equal(result.url,db.materialPageUrl(source.id,original.id))
 assert.match(result.body,/Why this matters/)
 assert.match(result.body,/Referenced from/)
 assert.match(result.body,new RegExp(source.title))
 assert.equal(result.storage_path,undefined)
 const [afterSource,afterDestination]=await Promise.all([db.getSpace(source.id),db.getSpace(destination.id)])
 assert.equal(afterSource.materials.length,sourceSpace.materials.length)
 assert.equal(afterDestination.materials.length,1)
 assert.equal(afterDestination.visibility,'private')
 assert.equal(afterDestination.materials[0].url,result.url)
})
test('private source, invalid material, self reference and long notes fail without data changes',async()=>{
 db.resetDemo()
 const publicSpace=(await db.listSpaces('explore'))[0]
 const publicMaterial=(await db.getSpace(publicSpace.id)).materials[0]
 const hidden=await db.createSpace({title:'Unpublished',summary:'',visibility:'private'})
 const hiddenMaterial=await db.addMaterial(hidden.id,{type:'note',title:'Private finding',body:'Not publishable',url:null})
 const target=await db.createSpace({title:'Target',summary:'',visibility:'private'})
 const attempts=[
  ()=>db.referenceMaterial(hidden.id,hiddenMaterial.id,target.id),
  ()=>db.referenceMaterial(publicSpace.id,publicMaterial.id,publicSpace.id),
  ()=>db.referenceMaterial(publicSpace.id,'11111111-1111-4111-8111-111111111111',target.id),
  ()=>db.referenceMaterial(publicSpace.id,publicMaterial.id,target.id,'x'.repeat(1001)),
  ()=>db.referenceMaterial(publicSpace.id,publicMaterial.id,'not-a-uuid')
 ]
 for(const run of attempts)await assert.rejects(run)
 assert.equal((await db.getSpace(target.id)).materials.length,0)
})
test('live source privacy and destination editing are checked before inserting',()=>{
 const code=`
 const sourceId='11111111-1111-4111-8111-111111111111'
 const destinationId='22222222-2222-4222-8222-222222222222'
 const materialId='33333333-3333-4333-8333-333333333333'
 const userId='44444444-4444-4444-8444-444444444444'
 const session={access_token:'valid',refresh_token:'refresh',expires_at:Math.floor(Date.now()/1000)+3600}
 const data=new Map([['base_v1_session',JSON.stringify(session)]])
 globalThis.localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}
 globalThis.location={origin:'https://parc-labs.github.io',pathname:'/Base/',search:'',hash:'#mine'}
 let privateSource=false,deniedDestination=false
 let posts=0,body=null
 globalThis.fetch=async(url,options={})=>{
  const u=new URL(url),p=u.pathname+u.search
  let response=null
  if(u.pathname==='/auth/v1/user')response={id:userId,email:'editor@example.com'}
  else if(u.pathname==='/rest/v1/memberships')response=[{status:'active'}]
  else if(u.pathname==='/rest/v1/spaces'){
   if(p.includes(sourceId))response=[{id:sourceId,title:'Published methods',summary:'',author_name:'Lab',owner_id:'someone-else',visibility:privateSource?'private':'public'}]
   else response=[{id:destinationId,title:'My analysis',summary:'',owner_id:deniedDestination?'another-person':userId,visibility:'private'}]
  }else if(u.pathname==='/rest/v1/materials'){
   if(options.method==='POST'){posts++;body=JSON.parse(options.body);response=[{id:'55555555-5555-4555-8555-555555555555',...body}]}
   else if(p.includes(sourceId))response=[{id:materialId,space_id:sourceId,type:'note',title:'Sample result',body:'Text',url:null,position:1}]
   else response=[]
  }else if(u.pathname==='/rest/v1/space_collaborators')response=[]
  else throw Error('Unexpected API call: '+p)
  return {ok:true,status:200,text:async()=>JSON.stringify(response)}
 }
 const db=await import('./src/store.js')
 await db.init()
 const result=await db.referenceMaterial(sourceId,materialId,destinationId,'Independent interpretation')
 if(result.type!=='link'||posts!==1||body.space_id!==destinationId||body.url!==db.materialPageUrl(sourceId,materialId)||body.title!=='Sample result')
  throw Error('Reference did not use existing validated link material')
 if(body.storage_path||body.owner_id||body.type!=='link')throw Error('Reference copied privileged fields')
 privateSource=true
 try{await db.referenceMaterial(sourceId,materialId,destinationId);throw Error('Private source was referenced')}
 catch(err){if(err.message==='Private source was referenced')throw err}
 if(posts!==1)throw Error('Private source created a material')
 privateSource=false
 deniedDestination=true
 try{await db.referenceMaterial(sourceId,materialId,destinationId);throw Error('Uneditable target received reference')}
 catch(err){if(err.message==='Uneditable target received reference')throw err}
 if(posts!==1)throw Error('Denied destination created a material')
 `
 const r=spawnSync(process.execPath,['--input-type=module','--eval',code],{
  cwd:process.cwd(),encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}
 })
 assert.equal(r.status,0,r.stderr)
})
