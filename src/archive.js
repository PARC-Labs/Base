// Base working-content backup v1. ZIP "store" (no compression) is a normal,
// portable archive; no third-party scripts, credentials or signed URLs enter it.
// This format is separate from the text-only Space Interchange specification.
export const BACKUP_FORMAT='org.base.space.backup'
export const BACKUP_VERSION=1
export const MAX_BACKUP_BYTES=128*1024*1024
export const MAX_BACKUP_MANIFEST=1_500_000
export const MAX_BACKUP_MATERIALS=200
export const MAX_BACKUP_MEDIA=5*1024*1024
const utf8=new TextEncoder()
const decoder=new TextDecoder('utf-8',{fatal:true})
const TYPES=new Set(['note','link','image','file','component','procedure'])
const TEXT_TYPES=new Set(['note','component','procedure'])
const testUrl=(raw,label)=>{
 if(raw==null||raw==='')return null
 if(typeof raw!=='string'||raw.length>2048||raw.split('').some(c=>c.charCodeAt(0)<=32))
  throw new Error(label+' must be a valid HTTPS URL.')
 let url;try{url=new URL(raw)}catch{throw new Error(label+' must be a valid HTTPS URL.')}
 if(url.protocol!=='https:'||url.username||url.password)
  throw new Error(label+' must use HTTPS without credentials.')
 return url.href
}
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const validString=(x,max,label,min=0)=>{
 if(typeof x!=='string'||x.length<min||x.length>max)
  throw new Error(label+' has an invalid length.')
 return x
}
const mimeFor=name=>name.endsWith('.pdf')?'application/pdf':'image/webp'
const nameFor=(index,mime)=>'media/'+String(index+1).padStart(4,'0')+(mime==='application/pdf'?'.pdf':'.webp')
export function looksLikeMedia(bytes,mime){
 if(!(bytes instanceof Uint8Array)||bytes.length===0||bytes.length>MAX_BACKUP_MEDIA)return false
 if(mime==='application/pdf')return bytes.length>=5&&decoder.decode(bytes.subarray(0,5))==='%PDF-'
 if(mime==='image/webp')return bytes.length>=12&&decoder.decode(bytes.subarray(0,4))==='RIFF'&&decoder.decode(bytes.subarray(8,12))==='WEBP'
 return false
}
export async function sha256(bytes){
 if(!globalThis.crypto?.subtle)throw new Error('Secure browser hashing is unavailable.')
 const digest=await crypto.subtle.digest('SHA-256',bytes)
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
}
export function validateManifest(input){
 if(!isObject(input)||input.format!==BACKUP_FORMAT||input.version!==BACKUP_VERSION||
  !isObject(input.space)||!Array.isArray(input.materials))
  throw new Error('Not a supported Base backup.')
 const title=validString(input.space.title,140,'Space title',2)
 if(!title.trim()||title.trim().length<2)throw new Error('Invalid Space title.')
 const summary=validString(input.space.summary||'',2000,'Space description')
 const cover_url=testUrl(input.space.cover_url,'Space cover')
 if(input.materials.length>MAX_BACKUP_MATERIALS)
  throw new Error('Backup exceeds 200 materials.')
 const expectedNames=new Set()
 const materials=input.materials.map((m,i)=>{
  if(!isObject(m)||!TYPES.has(m.type))throw new Error('Unsupported material in backup.')
  const title=validString(m.title,180,'Material title',1)
  if(!title.trim())throw new Error('Empty material title.')
  const body=m.body==null?null:validString(m.body,10000,'Material text')
  if(m.storage_path||m.asset_url)throw new Error('Backup contains private storage metadata.')
  const hasAttachment=m.attachment!==undefined&&m.attachment!==null
  const url=testUrl(m.url,'Material source')
  if(hasAttachment){
   if(!['image','file'].includes(m.type)||url)
    throw new Error('An attachment has an invalid material type or URL.')
   const a=m.attachment
   if(!isObject(a)||a.mime!==mimeFor(String(a.path||''))||
    (a.mime!=='image/webp'&&a.mime!=='application/pdf')||
    (m.type==='file')!==(a.mime==='application/pdf')||
    a.path!==nameFor(i,a.mime)||
    !Number.isSafeInteger(a.bytes)||a.bytes<1||a.bytes>MAX_BACKUP_MEDIA||
    typeof a.sha256!=='string'||!/^[a-f0-9]{64}$/.test(a.sha256))
    throw new Error('Invalid attachment descriptor.')
   if(expectedNames.has(a.path))throw new Error('Duplicate attachment in backup.')
   expectedNames.add(a.path)
   return {type:m.type,title,body,url:null,attachment:{path:a.path,mime:a.mime,bytes:a.bytes,sha256:a.sha256}}
  }
  if(m.type==='file')throw new Error('A PDF is missing its attachment.')
  if(TEXT_TYPES.has(m.type)){
   if(url||!body?.trim())throw new Error('Text materials require text and no URL.')
  }else if(!url)throw new Error('External images and links require HTTPS.')
  return {type:m.type,title,body,url,attachment:null}
 })
 const normalized={format:BACKUP_FORMAT,version:BACKUP_VERSION,
  space:{title,summary,cover_url},materials}
 if(utf8.encode(JSON.stringify(normalized)).length>MAX_BACKUP_MANIFEST)
  throw new Error('Backup manifest exceeds 1.5 MB.')
 return normalized
}
export function archiveName(index,mime){return nameFor(index,mime)}
const crcTable=new Uint32Array(256)
for(let i=0;i<256;i++){
 let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1
 crcTable[i]=c>>>0
}
function crc32(bytes){
 let crc=0xffffffff
 for(const b of bytes)crc=crcTable[(crc^b)&255]^(crc>>>8)
 return (crc^0xffffffff)>>>0
}
function u16(d,o,v){d.setUint16(o,v,true)}
function u32(d,o,v){d.setUint32(o,v,true)}
function get16(d,o){return d.getUint16(o,true)}
function get32(d,o){return d.getUint32(o,true)}
function safeFilename(name){
 return typeof name==='string'&&
 (name==='manifest.json'||/^media\/[0-9]{4}\.(webp|pdf)$/.test(name))
}
export function makeZip(entries){
 if(!Array.isArray(entries)||entries.length===0||entries.length>MAX_BACKUP_MATERIALS+1)
  throw new Error('Invalid backup file count.')
 const parts=[],central=[],seen=new Set();let offset=0,centralBytes=0
 for(const entry of entries){
  const name=entry.name,data=entry.bytes
  if(!safeFilename(name)||seen.has(name)||!(data instanceof Uint8Array))
   throw new Error('Invalid or repeated backup file.')
  if(name!=='manifest.json'&&data.length>MAX_BACKUP_MEDIA)
   throw new Error('An uploaded file exceeds the backup limit.')
  if(name==='manifest.json'&&data.length>MAX_BACKUP_MANIFEST)
   throw new Error('Backup manifest exceeds its limit.')
  seen.add(name)
  const label=utf8.encode(name),crc=crc32(data)
  const local=new Uint8Array(30+label.length),l=new DataView(local.buffer)
  u32(l,0,0x04034b50);u16(l,4,20);u16(l,6,0);u16(l,8,0)
  u32(l,14,crc);u32(l,18,data.length);u32(l,22,data.length);u16(l,26,label.length)
  local.set(label,30)
  parts.push(local,data)
  const record=new Uint8Array(46+label.length),d=new DataView(record.buffer)
  u32(d,0,0x02014b50);u16(d,4,20);u16(d,6,20);u16(d,8,0);u16(d,10,0)
  u32(d,16,crc);u32(d,20,data.length);u32(d,24,data.length);u16(d,28,label.length)
  u32(d,42,offset);record.set(label,46)
  central.push(record);centralBytes+=record.length
  offset+=local.length+data.length
  if(offset+centralBytes+22>MAX_BACKUP_BYTES)throw new Error('Backup exceeds the 128 MB browser limit. No partial backup was produced.')
 }
 const end=new Uint8Array(22),d=new DataView(end.buffer)
 u32(d,0,0x06054b50);u16(d,8,entries.length);u16(d,10,entries.length)
 u32(d,12,centralBytes);u32(d,16,offset)
 return new Blob([...parts,...central,end],{type:'application/zip'})
}
export function readZip(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length>MAX_BACKUP_BYTES||bytes.length<22)
  throw new Error('Backup ZIP is too large or invalid.')
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
 const end=bytes.length-22
 if(get32(d,end)!==0x06054b50||get16(d,end+20)!==0||
  get16(d,end+4)!==0||get16(d,end+6)!==0)
  throw new Error('Unsupported ZIP structure.')
 const count=get16(d,end+10),start=get32(d,end+16),len=get32(d,end+12)
 if(count===0||count>MAX_BACKUP_MATERIALS+1||
  get16(d,end+8)!==count||start+len!==end)
  throw new Error('Invalid ZIP directory.')
 const entries=new Map()
 let cursor=start,localCursor=0
 for(let i=0;i<count;i++){
  if(cursor+46>end||get32(d,cursor)!==0x02014b50)throw new Error('Corrupt ZIP directory.')
  const flags=get16(d,cursor+8),method=get16(d,cursor+10),crc=get32(d,cursor+16)
  const compressed=get32(d,cursor+20),size=get32(d,cursor+24)
  const nameLen=get16(d,cursor+28),extra=get16(d,cursor+30),comment=get16(d,cursor+32)
  const localOffset=get32(d,cursor+42)
  if(flags||method||compressed!==size||extra||comment||!nameLen||
   cursor+46+nameLen>end||localOffset!==localCursor)
   throw new Error('Unsupported ZIP encoding or layout.')
  const name=decoder.decode(bytes.subarray(cursor+46,cursor+46+nameLen))
  if(!safeFilename(name)||entries.has(name))throw new Error('Unexpected ZIP file name.')
  if(localOffset+30+nameLen>start||get32(d,localOffset)!==0x04034b50||
   get16(d,localOffset+6)!==0||get16(d,localOffset+8)!==0||
   get32(d,localOffset+14)!==crc||get32(d,localOffset+18)!==size||
   get32(d,localOffset+22)!==size||get16(d,localOffset+26)!==nameLen||
   get16(d,localOffset+28)!==0||
   decoder.decode(bytes.subarray(localOffset+30,localOffset+30+nameLen))!==name)
   throw new Error('Invalid ZIP file header.')
  const fileStart=localOffset+30+nameLen
  const fileEnd=fileStart+size
  if(fileEnd>start||name==='manifest.json'&&size>MAX_BACKUP_MANIFEST||
   name!=='manifest.json'&&size>MAX_BACKUP_MEDIA)
   throw new Error('ZIP file length exceeds limits.')
  const data=bytes.subarray(fileStart,fileEnd)
  if(crc32(data)!==crc)throw new Error('Backup integrity check failed.')
  entries.set(name,data)
  localCursor=fileEnd
  cursor+=46+nameLen
 }
 if(cursor!==end||localCursor!==start||!entries.has('manifest.json'))
  throw new Error('Backup ZIP has unexpected data.')
 return entries
}
export async function parseBackup(bytes){
 const entries=readZip(bytes)
 let doc
 try{doc=validateManifest(JSON.parse(decoder.decode(entries.get('manifest.json'))))}
 catch(err){throw new Error('Invalid backup manifest: '+err.message)}
 const referenced=new Set(['manifest.json'])
 for(const material of doc.materials){
  if(!material.attachment)continue
  const {path,mime,bytes:size,sha256:expected}=material.attachment
  const data=entries.get(path)
  if(!data||data.length!==size||!looksLikeMedia(data,mime)||
    await sha256(data)!==expected)
   throw new Error('An uploaded image or PDF is missing, altered or invalid.')
  referenced.add(path)
 }
 if(entries.size!==referenced.size)throw new Error('Backup contains unreferenced files.')
 return {manifest:doc,entries}
}
