import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'

const memory=new Map()
globalThis.localStorage={
 getItem:key=>memory.get(key)||null,
 setItem:(key,value)=>memory.set(key,value),
 removeItem:key=>memory.delete(key)
}
globalThis.location={
 origin:'https://parc-labs.github.io',pathname:'/Base/',search:'?preview=1',hash:'#mine'
}
const db=await import('../src/store.js')

test('moving notes changes order but not material identity or other Spaces',async()=>{
 db.resetDemo()
 const space=await db.createSpace({title:'Sequence study',summary:'',visibility:'public'})
 const other=await db.createSpace({title:'Independent study',summary:'',visibility:'private'})
 const untouched=await db.addMaterial(other.id,{type:'note',title:'Unrelated',body:'Untouched',url:null})
 const first=await db.addMaterial(space.id,{type:'note',title:'A',body:'A',url:null})
 const second=await db.addMaterial(space.id,{type:'note',title:'B',body:'B',url:null})
 const third=await db.addMaterial(space.id,{type:'note',title:'C',body:'C',url:null})
 assert.equal(await db.moveMaterial(space.id,second.id,'up'),true)
 let list=(await db.getSpace(space.id)).materials
 assert.deepEqual(list.map(m=>m.id),[second.id,first.id,third.id])
 assert.equal(await db.moveMaterial(space.id,second.id,'up'),false)
 assert.equal(await db.moveMaterial(space.id,third.id,'down'),false)
 assert.equal(await db.moveMaterial(space.id,first.id,'down'),true)
 list=(await db.getSpace(space.id)).materials
 assert.deepEqual(list.map(m=>m.id),[second.id,third.id,first.id])
 assert.deepEqual(list.map(m=>m.position),[1,2,3])
 assert.equal((await db.getSpace(other.id)).materials[0].id,untouched.id)
})

test('invalid directions, missing material and cross-Space IDs do not modify order',async()=>{
 db.resetDemo()
 const space=await db.createSpace({title:'Owner study',summary:'',visibility:'private'})
 const other=await db.createSpace({title:'Other study',summary:'',visibility:'private'})
 const item=await db.addMaterial(space.id,{type:'note',title:'First',body:'First',url:null})
 const outside=await db.addMaterial(other.id,{type:'note',title:'Outside',body:'Outside',url:null})
 for(const direction of ['left','','UP',null])await assert.rejects(
  ()=>db.moveMaterial(space.id,item.id,direction))
 await assert.rejects(()=>db.moveMaterial(space.id,outside.id,'up'))
 await assert.rejects(()=>db.moveMaterial('00000000-0000-4000-8000-000000009999',item.id,'up'))
 assert.equal((await db.getSpace(space.id)).materials[0].id,item.id)
})

test('release, fork and portable export preserve order; later moves cannot rewrite releases',async()=>{
 db.resetDemo()
 const space=await db.createSpace({title:'Published sequence',summary:'',visibility:'public'})
 const a=await db.addMaterial(space.id,{type:'note',title:'Initial',body:'A',url:null})
 const b=await db.addMaterial(space.id,{type:'note',title:'Moved to front',body:'B',url:null})
 await db.moveMaterial(space.id,b.id,'up')
 const publication=await db.releaseSpace(space.id)
 assert.deepEqual(publication.snapshot.materials.map(m=>m.title),['Moved to front','Initial'])
 const exported=JSON.parse(await db.exportPortableSpace(space.id))
 assert.deepEqual(exported.materials.map(m=>m.title),['Moved to front','Initial'])
 const forkId=await db.forkRelease(publication.id)
 assert.deepEqual((await db.getSpace(forkId)).materials.map(m=>m.title),['Moved to front','Initial'])
 await db.moveMaterial(space.id,a.id,'up')
 assert.deepEqual(publication.snapshot.materials.map(m=>m.title),['Moved to front','Initial'])
 assert.deepEqual((await db.getSpace(space.id)).materials.map(m=>m.title),['Initial','Moved to front'])
})

test('live operation authenticates and delegates ordering to the single RPC',()=>{
 const code=`
 const session={access_token:'verified-token',refresh_token:'refresh',expires_at:Math.floor(Date.now()/1000)+3600}
 globalThis.localStorage={getItem:key=>key==='base_v1_session'?JSON.stringify(session):null,setItem(){},removeItem(){}}
 globalThis.location={origin:'https://parc-labs.github.io',pathname:'/Base/',search:'',hash:'#mine'}
 const space='11111111-1111-4111-8111-111111111111'
 const material='22222222-2222-4222-8222-222222222222'
 const calls=[]
 globalThis.fetch=async(url,options={})=>{
  const path=new URL(url).pathname
  calls.push({path,options})
  let response
  if(path==='/auth/v1/user')response={id:'33333333-3333-4333-8333-333333333333',email:'member@example.org'}
  else if(path==='/rest/v1/memberships')response=[{status:'active'}]
  else if(path==='/rest/v1/rpc/base_move_material')response=true
  else throw Error('Unexpected API route '+path)
  return {ok:true,status:200,text:async()=>JSON.stringify(response)}
 }
 const db=await import('./src/store.js')
 await db.init()
 if(await db.moveMaterial(space,material,'down')!==true)throw Error('Expected a successful reorder')
 const reorder=calls.filter(x=>x.path==='/rest/v1/rpc/base_move_material')
 if(reorder.length!==1)throw Error('Reorder sent multiple database requests')
 if(reorder[0].options.headers.Authorization!=='Bearer verified-token')throw Error('Missing authenticated token')
 if(reorder[0].options.method!=='POST')throw Error('Wrong HTTP method')
 const body=JSON.parse(reorder[0].options.body)
 if(body.target_space_id!==space||body.target_material_id!==material||body.move_direction!=='down')
  throw Error('RPC parameters changed unexpectedly')
 `
 const r=spawnSync(process.execPath,['--input-type=module','--eval',code],{
  cwd:process.cwd(),encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}
 })
 assert.equal(r.status,0,r.stderr)
})

test('migration enforces authenticated editing and performs a two-row swap',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/20261206_base_material_order.sql',import.meta.url),'utf8')
 assert.match(sql,/alter table public\.materials alter column position set generated by default/)
 assert.match(sql,/revoke insert,update on public\.materials from authenticated/)
 assert.match(sql,/grant insert\(space_id,type,title,url,body,storage_path\)/)
 assert.match(sql,/update\(title,url,body\) on public\.materials to authenticated/)
 assert.match(sql,/security definer set search_path=''/)
 assert.match(sql,/private\.can_edit_space\(target_space_id,actor\)/)
 assert.match(sql,/where id=target_space_id for update/)
 assert.match(sql,/where space_id=target_space_id[\s\S]*for update/)
 assert.match(sql,/where space_id=target_space_id and id in \(target_material_id,adjacent_id\)/)
 assert.match(sql,/revoke all on function private\.base_move_material_internal/)
 assert.match(sql,/grant execute on function private\.base_move_material_internal/)
})
