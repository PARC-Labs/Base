// Base Space Interchange v1 — independent of Supabase, accounts and hosting.
// Importers receive *data*, never authorization, ownership, visibility or signed media URLs.
export const SPACE_FORMAT='org.base.space'
export const SPACE_VERSION=1
export const MAX_PORTABLE_BYTES=1_500_000
export const MAX_PORTABLE_MATERIALS=200

const TYPES=new Set(['note','link','image','component','procedure'])
const TEXT_TYPES=new Set(['note','component','procedure'])
const bytes=value=>new TextEncoder().encode(value).length
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
const string=(value,label,max,min=0)=>{
 if(typeof value!=='string'||value.length<min||value.length>max)
  throw new Error(label+' must contain '+min+'–'+max+' characters.')
 return value
}
function httpsUrl(value,label,base){
 if(value==null||value==='')return null
 const raw=string(value,label,2048,1)
 if(/\s/.test(raw))throw new Error(label+' cannot contain whitespace.')
 let parsed
 try{parsed=base?new URL(raw,base):new URL(raw)}catch{throw new Error(label+' must be an HTTPS URL.')}
 if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.href.length>2048)
  throw new Error(label+' must be a valid HTTPS URL without credentials.')
 return parsed.href
}
function normalizeMaterial(material,{base=null}={}){
 if(!object(material))throw new Error('Each material must be an object.')
 if(material.storage_path||material.asset_url||material.type==='file'||material.attachment)
  throw new Error('Native images and PDFs are not supported by the JSON interchange. Export a Space without uploaded files; attachments are never silently omitted.')
 if(!TYPES.has(material.type))throw new Error('Unsupported material type.')
 const title=string(material.title,'Material title',180,1)
 const url=httpsUrl(material.url,'Material URL',base)
 const body=material.body==null?null:string(material.body,'Material body',10000)
 if(TEXT_TYPES.has(material.type)){
  if(url!==null||!body?.trim())throw new Error('Text materials require body text and cannot contain a source URL.')
 }else if(!url)throw new Error('Link and external image materials require an HTTPS URL.')
 return {type:material.type,title,url,body}
}
function normalizeDocument(doc,{base=null}={}){
 if(!object(doc)||doc.format!==SPACE_FORMAT||doc.version!==SPACE_VERSION)
  throw new Error('Unsupported Base Space format or version (expected org.base.space v1).')
 if(!object(doc.space)||!Array.isArray(doc.materials))
  throw new Error('Invalid Space document structure.')
 if(doc.materials.length>MAX_PORTABLE_MATERIALS)
  throw new Error('A Space document can contain at most '+MAX_PORTABLE_MATERIALS+' materials.')
 const title=string(doc.space.title,'Space title',140,2)
 if(!title.trim()||title.trim().length<2)throw new Error('Space title is too short.')
 const summary=string(doc.space.summary??'','Space summary',2000)
 const cover_url=httpsUrl(doc.space.cover_url,'Space cover',base)
 const materials=doc.materials.map(m=>normalizeMaterial(m,{base}))
 let origin=null
 if(doc.origin!=null){
  if(!object(doc.origin))throw new Error('Invalid provenance metadata.')
  origin={
   instance:httpsUrl(doc.origin.instance,'Origin instance'),
   space_id:string(doc.origin.space_id,'Original Space identifier',128,1)
  }
 }
 const exported_at=doc.exported_at==null?null:string(doc.exported_at,'Export timestamp',64,1)
 const normalized={format:SPACE_FORMAT,version:SPACE_VERSION,exported_at,origin,
  space:{title,summary,cover_url},materials}
 if(bytes(JSON.stringify(normalized))>MAX_PORTABLE_BYTES)
  throw new Error('Space JSON exceeds the 1.5 MB interchange limit.')
 return normalized
}
// Caller must first load the Space through normal read permissions. The
// interchange includes no collaborators, identities, private storage paths,
// signed URLs or database tokens. Source provenance is descriptive, not proof.
export function buildPortableSpace(space,{instance='https://parc-labs.github.io/Base/'}={}){
 if(!object(space)||!Array.isArray(space.materials))throw new Error('Space data is unavailable.')
 const doc={
  format:SPACE_FORMAT,version:SPACE_VERSION,exported_at:new Date().toISOString(),
  origin:{instance,space_id:String(space.id||'unknown')},
  space:{title:space.title,summary:space.summary||'',cover_url:space.cover_url||null},
  materials:space.materials
 }
 return normalizeDocument(doc,{base:instance})
}
export function parsePortableSpace(source){
 if(typeof source!=='string')throw new Error('Expected a Base JSON document.')
 if(bytes(source)>MAX_PORTABLE_BYTES)throw new Error('Space JSON exceeds the 1.5 MB interchange limit.')
 let input
 try{input=JSON.parse(source)}catch{throw new Error('Invalid JSON document.')}
 return normalizeDocument(input)
}
export function serializePortableSpace(space,options){
 return JSON.stringify(buildPortableSpace(space,options),null,2)+'\n'
}
