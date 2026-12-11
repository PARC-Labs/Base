import test from 'node:test'
import assert from 'node:assert/strict'

const memory=new Map()
const handlers=new Map()
const rootHandlers=new Map()
const appended=[]
const root={innerHTML:'',addEventListener:(name,fn)=>rootHandlers.set(name,fn)}
globalThis.localStorage={
 getItem:key=>memory.get(key)||null,
 setItem:(key,value)=>memory.set(key,value),
 removeItem:key=>memory.delete(key)
}
globalThis.location={origin:'https://parc-labs.github.io',pathname:'/Base/',search:'',hash:'#explore'}
globalThis.window={addEventListener:(event,fn)=>handlers.set(event,fn)}
globalThis.document={
 title:'',
 getElementById:()=>root,
 addEventListener(){},
 querySelector:()=>null,
 createElement:()=>({innerHTML:'',className:'',querySelector:()=>null}),
 body:{append:node=>appended.push(node)}
}
globalThis.scrollTo=()=>{}
await import('../src/app.js')
const db=await import('../src/store.js')

test('Connected Space action opens the modal instead of referencing an uninitialised id',async()=>{
 const spaces=await db.listSpaces('explore')
 assert.ok(spaces.length>=2)
 location.hash='#space/'+spaces[0].id
 handlers.get('hashchange')()
 await new Promise(resolve=>setImmediate(resolve))
 assert.match(root.innerHTML,/CONNECTIONS/)
 const target={dataset:{action:'connect-space'}}
 await rootHandlers.get('click')({target:{closest:selector=>selector==='[data-action]'?target:null}})
 assert.ok(appended.length>0,'a dialog should be appended')
 assert.match(appended.at(-1).innerHTML,/Related Space/)
 assert.match(appended.at(-1).innerHTML,/<select name="target_space"/)
})


test('Material permalinks focus the exact item and explain deletion without losing the Space link',async()=>{
 const space=await db.createSpace({title:'Permalink regression',summary:'',visibility:'public'})
 const material=await db.addMaterial(space.id,{type:'note',title:'Linked observation',body:'Original'})
 const remaining=await db.addMaterial(space.id,{type:'note',title:'Remaining observation',body:'Other'})
 const visit=async hash=>{
  location.hash=hash
  handlers.get('hashchange')()
  await new Promise(resolve=>setImmediate(resolve))
  return root.innerHTML
 }
 const spaceHash='#space/'+space.id
 const permalink=spaceHash+'/material/'+material.id
 const valid=await visit(permalink)
 assert.ok(valid.includes('class="material material-focused" id="material-'+material.id+'"'))
 assert.ok(!valid.includes('class="material material-focused" id="material-'+remaining.id+'"'))
 assert.doesNotMatch(valid,/Material unavailable/)
 await db.removeMaterial(material.id)
 const dead=await visit(permalink)
 assert.match(dead,/Material unavailable/)
 assert.ok(dead.includes('href="'+spaceHash+'">Open Space'))
 assert.doesNotMatch(dead,/Remaining observation/)
 const recovered=await visit(spaceHash)
 assert.match(recovered,/Remaining observation/)
 assert.doesNotMatch(recovered,/Material unavailable|Linked observation/)
})

test('Unavailable Space links use the same access screen regardless of material ID',async()=>{
 const spaceId='11111111-1111-4111-8111-111111111111'
 const visit=async hash=>{
  location.hash=hash
  handlers.get('hashchange')()
  await new Promise(resolve=>setImmediate(resolve))
  return root.innerHTML
 }
 const spaceHash='#space/'+spaceId
 const base=await visit(spaceHash)
 assert.match(base,/SPACE UNAVAILABLE/)
 for(const item of ['22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333']){
  const page=await visit(spaceHash+'/material/'+item)
  assert.equal(page,base)
  assert.doesNotMatch(page,/Material unavailable|Open Space/)
 }
})
