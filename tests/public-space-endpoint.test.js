import test from 'node:test'
import assert from 'node:assert/strict'
import {createPublicSpaceHandler} from '../supabase/functions/base-public-space/handler.js'
import {parsePortableSpace} from '../src/portable.js'

const id='11111111-1111-4111-8111-111111111111'
const baseUrl='https://example.supabase.co'
function request(query='id='+id,method='GET'){
 return new Request('https://example.supabase.co/functions/v1/base-public-space?'+query,{method})
}
function ok(value){return new Response(JSON.stringify(value),{status:200,headers:{'content-type':'application/json'}})}
test('public Spaces are read through anon-only, visibility-filtered REST and produce valid interchange v1',async()=>{
 const calls=[]
 const handler=createPublicSpaceHandler({
  baseUrl,publicKey:'public-test-key',
  fetchImpl:async(url,opts)=>{
   calls.push({url:new URL(url),opts})
   if(url.includes('/rest/v1/spaces'))return ok([{id,title:'Independent study',summary:'Public research',cover_url:null}])
   if(url.includes('/rest/v1/materials'))return ok([
    {type:'note',title:'Field note',url:null,body:'Observed data',storage_path:null},
    {type:'link',title:'Documentation',url:'https://example.org/',body:null,storage_path:null}
   ])
   throw Error('Unexpected query')
  }
 })
 const r=await handler(request())
 assert.equal(r.status,200)
 assert.equal(r.headers.get('access-control-allow-origin'),'*')
 assert.match(r.headers.get('cache-control'),/max-age=60/)
 const portable=parsePortableSpace(await r.text())
 assert.equal(portable.origin.space_id,id)
 assert.equal(portable.space.title,'Independent study')
 assert.equal(portable.materials.length,2)
 assert.deepEqual(portable.materials.map(m=>m.title),['Field note','Documentation'])
 assert.equal(calls.length,2)
 assert.equal(calls[0].url.searchParams.get('visibility'),'eq.public')
 assert.equal(calls[0].url.searchParams.get('id'),'eq.'+id)
 assert.equal(calls[1].url.searchParams.get('space_id'),'eq.'+id)
 assert.equal(calls[1].url.searchParams.get('limit'),'201')
 assert.equal(calls[0].opts.headers.apikey,'public-test-key')
 assert.equal(calls[0].opts.headers.Authorization,undefined)
 assert.doesNotMatch(JSON.stringify(portable),/storage_path|bearer|access_token/)
})
test('unknown and private spaces are indistinguishable; invalid IDs never reach database',async()=>{
 let count=0
 const handler=createPublicSpaceHandler({baseUrl,publicKey:'public-test-key',
  fetchImpl:async()=>{count++;return ok([])}
 })
 assert.equal((await handler(request('id=bad'))).status,400)
 assert.equal((await handler(request('', 'POST'))).status,405)
 assert.equal(count,0)
 const r=await handler(request())
 assert.equal(r.status,404)
 assert.equal(count,1)
})
test('public native uploads and excessive collections are not silently exported',async()=>{
 let mode='native'
 const handler=createPublicSpaceHandler({baseUrl,publicKey:'public-key',
  fetchImpl:async(url)=>{
   if(url.includes('/rest/v1/spaces'))return ok([{id,title:'Archive',summary:'',cover_url:null}])
   if(mode==='native')return ok([{type:'file',title:'Private PDF',url:null,body:null,storage_path:id+'/test.pdf'}])
   return ok(Array.from({length:201},(_,i)=>({type:'note',title:String(i),url:null,body:'x',storage_path:null})))
  }
 })
 const x=await handler(request())
 assert.equal(x.status,409)
 assert.doesNotMatch(await x.text(),/test.pdf/)
 mode='large'
 assert.equal((await handler(request())).status,413)
})
test('public HTTP failures do not leak database diagnostics or private keys',async()=>{
 const handler=createPublicSpaceHandler({baseUrl,publicKey:'public-test-key',
  fetchImpl:async()=>{throw Error('secret cluster failure')}
 })
 const r=await handler(request())
 assert.equal(r.status,503)
 assert.doesNotMatch(await r.text(),/secret cluster|public-test-key/)
})
