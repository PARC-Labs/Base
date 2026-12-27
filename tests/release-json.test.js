import test from 'node:test'
import assert from 'node:assert/strict'
import {MAX_PORTABLE_BYTES,parsePortableSpace} from '../src/portable.js'
import {serializeRelease,ReleaseSizeError} from '../src/release-json.js'

const id='11111111-1111-4111-8111-111111111111'
const space_id='22222222-2222-4222-8222-222222222222'
const created_at='2026-03-12T10:20:30.123456+00:00'
function saved(materials=[]){
 return {id,space_id,version:3,created_at,
  snapshot:{title:'Saved study',summary:'Résumé',materials}}
}

test('readable release has deterministic UTF-8 bytes and an explicit projection',()=>{
 const input=saved([
  {type:'procedure',title:'Second',body:'Saved text',position:2,id:'hidden',url:'https://example.org/'},
  {type:'link',title:'First',body:null,url:'https://example.org/article?q=1',position:1,owner_id:'hidden'},
  {type:'image',title:'External',url:'https://example.org/image.png',metadata:{private:'hidden'}}
 ])
 input.author_name='hidden'
 input.snapshot.author_name='hidden'
 input.snapshot.cover_url='https://example.org/hidden'
 input.snapshot.collaborators=['hidden']
 const json=serializeRelease(input)
 const reordered={snapshot:input.snapshot,created_at,version:3,space_id,id}
 assert.deepEqual(Buffer.from(json),Buffer.from(serializeRelease(reordered)))
 assert.ok(json.endsWith('\n'))
 assert.doesNotMatch(json,/hidden"|author_name|cover_url|owner_id|position|metadata|snapshot|exported_at/)
 const doc=JSON.parse(json)
 assert.deepEqual(Object.keys(doc),['format','format_version','limitations','release'])
 assert.equal(doc.format,'org.base.release.readable')
 assert.equal(doc.format_version,1)
 assert.match(doc.limitations,/not a complete backup or an importable Space document/)
 assert.match(doc.limitations,/no licence.*does not prove provenance/)
 assert.deepEqual(doc.release,{id,space_id,version:3,created_at,title:'Saved study',summary:'Résumé',materials:[
  {type:'procedure',title:'Second',body:'Saved text',url:null},
  {type:'link',title:'First',body:null,url:'https://example.org/article?q=1'},
  {type:'image',title:'External',body:null,url:'https://example.org/image.png'}
 ]})
 assert.throws(()=>parsePortableSpace(json),/Unsupported Base Space format/)
})

test('timestamps are preserved exactly and impossible or ambiguous dates fail closed',()=>{
 for(const stamp of ['2024-02-29T23:59:59Z','2026-01-01T00:00:00.000Z',created_at,'2026-01-01T00:00:00-05:30']){
  assert.equal(JSON.parse(serializeRelease({...saved(),created_at:stamp})).release.created_at,stamp)
 }
 for(const stamp of [null,undefined,0,{},'','today','2026-01-01','2026-01-01T00:00:00',
  '2025-02-29T00:00:00Z','2026-04-31T00:00:00+03:00','2026-01-01T24:00:00Z',
  '2026-01-01T00:00:00+25:00','2026-01-01T00:00:00Z extra']){
  assert.throws(()=>serializeRelease({...saved(),created_at:stamp}),/metadata/)
 }
})

test('invalid identifiers, versions and malformed saved content cannot be serialized',()=>{
 for(const patch of [{id:'../bad'},{space_id:[space_id]},{version:0},{version:1.5},{version:'3'},
  {version:2147483648},{snapshot:null},{snapshot:{title:'',summary:'',materials:[]}},
  {snapshot:{title:'Saved',summary:{},materials:[]}}]){
  assert.throws(()=>serializeRelease({...saved(),...patch}))
 }
 for(const m of [null,{type:'unknown',title:'Bad'},{type:'note',title:'Bad',body:{}},{type:'link',title:42}]){
  assert.throws(()=>serializeRelease(saved([m])))
 }
})

test('native media, credentials, storage locations and signed sources yield null URLs',()=>{
 const unsafe=['javascript:alert(1)','data:text/plain,secret','http://example.org/secret','assets/study-1.svg',
  'https://user:secret@example.org/','https://example.org/storage/v1/object/sign/secret',
  'https://example.org/%62ase-media/secret','https://example.org/%2573torage/v1/secret',
  `https://example.org/${space_id}/${id}.webp`,'https://example.org/?%74oken=secret',
  'https://example.org/#access_token=secret','https://example.org/?X-Amz-Signature=secret',
  'https://example.org/?X-Goog-Credential=secret','https://example.org/?sig=secret',
  'https://example.org/?api_key=secret','https://example.org/?redirect=%3Frefresh_token%3Dsecret',
  'https://example.org/secret%','https://example.org/\\secret']
 const materials=unsafe.map(url=>({type:'link',title:'Source',url}))
 materials.push({type:'file',title:'PDF',body:'Caption',url:'https://example.org/secret.pdf'},
  {type:'image',title:'Upload',storage_path:'secret.webp',url:'https://example.org/secret.webp'},
  {type:'image',title:'Native',asset_url:'https://example.org/secret',attachment:{path:'secret'}})
 const json=serializeRelease(saved(materials))
 const result=JSON.parse(json).release.materials
 assert.equal(result.length,materials.length)
 assert.ok(result.every(m=>m.url===null))
 assert.deepEqual(result.at(-3),{type:'file',title:'PDF',body:'Caption',url:null})
 assert.doesNotMatch(json,/secret|storage_path|asset_url|attachment|javascript:/)
})

test('reading a release filters attachment URLs before export drops private fields',async t=>{
 const marker='https://example.org/upload.webp'
 const row=saved([
  {type:'image',title:'Asset',url:marker,asset_url:'private'},
  {type:'image',title:'Attachment',url:marker,attachment:{path:'private'}},
  {type:'link',title:'Storage',url:marker,storage_path:'private'},
  {type:'image',title:'External',url:'https://example.org/visible.webp'}
 ])
 const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
 t.after(()=>{
  if(previous)Object.defineProperty(globalThis,'localStorage',previous)
  else delete globalThis.localStorage
 })
 const data={spaces:[{id:space_id,visibility:'public'}],releases:[row]}
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>JSON.stringify(data)}})
 const {getRelease,isLive}=await import('../src/store.js?preview-release-test')
 assert.equal(isLive,false)
 const release=await getRelease(space_id,id)
 const expected=[null,null,null,'https://example.org/visible.webp']
 assert.deepEqual(release.snapshot.materials.map(m=>m.url),expected)
 const json=serializeRelease(release)
 assert.deepEqual(JSON.parse(json).release.materials.map(m=>m.url),expected)
 assert.doesNotMatch(json,/private|upload\.webp|asset_url|storage_path|"attachment"/)
})

test('the exact pretty-printed UTF-8 byte limit includes escaping and trailing newline',()=>{
 const input=saved([{type:'note',title:'Text',body:'é\n"'}])
 const remaining=MAX_PORTABLE_BYTES-Buffer.byteLength(serializeRelease(input))
 input.snapshot.materials[0].body+='a'.repeat(remaining)
 assert.equal(Buffer.byteLength(serializeRelease(input)),MAX_PORTABLE_BYTES)
 input.snapshot.materials[0].body+='é'
 assert.throws(()=>serializeRelease(input),ReleaseSizeError)
})
