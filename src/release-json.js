import {MAX_PORTABLE_BYTES} from './portable.js'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const types=new Set(['note','link','image','file','component','procedure'])
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
const title=value=>typeof value==='string'&&value.trim().length>0

// Require a saved instant with an explicit timezone. Date.parse alone accepts
// ambiguous dates and normalizes impossible days such as February 30.
function validTimestamp(value){
 if(typeof value!=='string')return false
 const match=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value)
 if(!match||!Number.isFinite(Date.parse(value)))return false
 const day=new Date(match[1]+'T00:00:00Z')
 return Number.isFinite(day.getTime())&&day.toISOString().slice(0,10)===match[1]
}

export function validReleaseMetadata(release){
 return record(release)&&[release.id,release.space_id].every(id=>typeof id==='string'&&uuid.test(id))&&
  Number.isSafeInteger(release.version)&&release.version>=1&&release.version<=2147483647&&
  validTimestamp(release.created_at)
}

function source(m){
 if(!['link','image'].includes(m.type)||m.storage_path||m.asset_url||m.attachment)return null
 const raw=m.url
 if(typeof raw!=='string'||raw.length>2048||!/^https:\/\//i.test(raw)||/[\s\\\u0000-\u001f\u007f]/.test(raw))return null
 try{
  const url=new URL(raw)
  if(url.username||url.password||url.href.length>2048)return null
  // Examine encoded separators and parameter names as well as literal ones.
  // Reject nested encodings instead of guessing how a destination decodes them.
  const decoded=decodeURIComponent(url.pathname+url.search+url.hash)
  if(/%[0-9a-f]{2}|[\\\u0000-\u001f\u007f]/i.test(decoded))return null
  if(/\/(?:storage\/v1|base-media|object\/sign)(?:[/?#]|$)/i.test(decoded))return null
  if(/\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:webp|pdf)(?:[?#]|$)/i.test(decoded))return null
  if(/(?:^|[?&#;/])[^?&#;/=]*(?:token|signature|credential|password|secret|api[-_]?key|authorization|session|signed|(?:^|[-_])key[-_]?pair[-_]?id)[^?&#;/=]*=/i.test(decoded))return null
  if(/[?&#;/](?:sig|key|auth|jwt|policy|x-amz-[^=&#]+|x-goog-[^=&#]+)=/i.test(decoded))return null
  if(/\/(?:token|signed|signature|access_token|refresh_token)\/|eyJ[\w-]+\.[\w-]+\.[\w-]+/i.test(decoded))return null
  return url.href
 }catch{return null}
}

export class ReleaseSizeError extends Error {}

export function serializeRelease(release){
 if(!validReleaseMetadata(release))throw new Error('Invalid release metadata.')
 const {id,space_id,version,created_at,snapshot}=release
 if(!record(snapshot)||!title(snapshot.title)||typeof snapshot.summary!=='string'||
    !Array.isArray(snapshot.materials))throw new Error('Invalid release content.')
 const materials=[]
 for(const m of snapshot.materials){
  if(!record(m)||!types.has(m.type)||!title(m.title)||
     (m.body!=null&&typeof m.body!=='string'))throw new Error('Invalid release material.')
  materials.push({type:m.type,title:m.title,body:m.body??null,url:source(m)})
 }
 const json=JSON.stringify({
  format:'org.base.release.readable',format_version:1,
  limitations:'Uploaded media and hidden fields are excluded. This is not a complete backup or an importable Space document. It grants no licence and does not prove provenance.',
  release:{id,space_id,version,created_at,title:snapshot.title,summary:snapshot.summary,materials}
 },null,2)+'\n'
 if(new TextEncoder().encode(json).length>MAX_PORTABLE_BYTES)throw new ReleaseSizeError('Release JSON exceeds 1.5 MB.')
 return json
}
