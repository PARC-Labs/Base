import test from 'node:test'
import assert from 'node:assert/strict'
import {
 BACKUP_FORMAT,BACKUP_VERSION,MAX_BACKUP_BYTES,makeZip,readZip,
 parseBackup,validateManifest,sha256,looksLikeMedia
} from '../src/archive.js'

const enc=new TextEncoder()
const media=enc.encode('RIFF\x00\x00\x00\x00WEBPtesting')
const pdf=enc.encode('%PDF-1.4\n1 0 obj\nendobj\n')
const space={title:'Field materials',summary:'Private research',cover_url:null}

async function fixture(){
 const files=[media,pdf]
 const materials=[]
 for(let i=0;i<files.length;i++){
  const mime=i===0?'image/webp':'application/pdf'
  const path='media/'+String(i+1).padStart(4,'0')+(i===0?'.webp':'.pdf')
  materials.push({type:i===0?'image':'file',title:'Original '+i,body:'Note '+i,url:null,
   attachment:{path,mime,bytes:files[i].length,sha256:await sha256(files[i])}})
 }
 materials.push({type:'note',title:'Research note',body:'Test content',url:null,attachment:null})
 const manifest={format:BACKUP_FORMAT,version:BACKUP_VERSION,space,materials}
 const archive=makeZip([{name:'manifest.json',bytes:enc.encode(JSON.stringify(manifest))},
  ...files.map((bytes,i)=>({name:materials[i].attachment.path,bytes}))])
 return {archive,manifest}
}
test('backup ZIP restores original WebP and PDF bytes with exact order',async()=>{
 assert.ok(looksLikeMedia(media,'image/webp'))
 assert.ok(looksLikeMedia(pdf,'application/pdf'))
 const {archive}=await fixture()
 const bytes=new Uint8Array(await archive.arrayBuffer())
 assert.equal(archive.type,'application/zip')
 const {manifest,entries}=await parseBackup(bytes)
 assert.equal(manifest.materials.length,3)
 assert.deepEqual(manifest.materials.map(m=>m.title),['Original 0','Original 1','Research note'])
 assert.deepEqual(entries.get('media/0001.webp'),media)
 assert.deepEqual(entries.get('media/0002.pdf'),pdf)
 assert.ok(entries.has('manifest.json'))
})
test('corrupt or truncated archives never look like successful backups',async()=>{
 const {archive}=await fixture()
 const original=new Uint8Array(await archive.arrayBuffer())
 for(const mutation of [
  buf=>{buf[60]^=1},
  buf=>{buf[buf.length-7]^=1},
  buf=>{buf[0]=0},
  buf=>{buf[buf.length-22]=0}
 ]){
  const corrupted=original.slice()
  mutation(corrupted)
  await assert.rejects(()=>parseBackup(corrupted))
 }
 await assert.rejects(()=>parseBackup(original.slice(0,-1)))
 await assert.rejects(()=>parseBackup(new Uint8Array(2)))
})
test('bad manifests cannot claim missing, renamed, oversize, or external attachments',async()=>{
 const {manifest}=await fixture()
 const bad=[
  {...manifest,space:{...space,title:'x'}},
  {...manifest,materials:[{...manifest.materials[0],attachment:{...manifest.materials[0].attachment,path:'../evil.webp'}}]},
  {...manifest,materials:[{...manifest.materials[0],attachment:{...manifest.materials[0].attachment,bytes:999999999}}]},
  {...manifest,materials:[{...manifest.materials[0],attachment:{...manifest.materials[0].attachment,sha256:'a'.repeat(63)}}]},
  {...manifest,materials:[{type:'file',title:'PDF',url:'https://example.org',body:null}]},
  {...manifest,materials:[{type:'note',title:'Text',body:null,url:null}]},
  {...manifest,materials:[{type:'link',title:'Link',body:null,url:'javascript:alert(1)'}]},
  {...manifest,materials:[{type:'link',title:'Link',body:null,url:'https://x:y@example.com/'}]},
  {...manifest,materials:[{type:'note',title:'Leaked',body:'text',storage_path:'some/secret'}]}
 ]
 for(const attempt of bad)assert.throws(()=>validateManifest(attempt))
})
test('ZIP reader rejects duplicate file names, unsupported compression and unreferenced assets',async()=>{
 const raw=enc.encode('{}')
 assert.throws(()=>makeZip([{name:'../manifest.json',bytes:raw}]))
 assert.throws(()=>makeZip([{name:'manifest.json',bytes:raw},{name:'manifest.json',bytes:raw}]))
 const extra=makeZip([{name:'manifest.json',bytes:raw},{name:'media/9999.webp',bytes:media}])
 const extraBytes=new Uint8Array(await extra.arrayBuffer())
 await assert.rejects(()=>parseBackup(extraBytes))
 const {archive}=await fixture()
 const rawZip=new Uint8Array(await archive.arrayBuffer())
 // ZIP local header compression method lives at offset 8.
 rawZip[8]=8
 await assert.rejects(()=>parseBackup(rawZip))
 assert.throws(()=>readZip(new Uint8Array(21)))
})
