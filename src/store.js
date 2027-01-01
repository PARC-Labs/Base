import { config } from './config.js'
import {prepareMedia} from './media.js'
import {serializePortableSpace,parsePortableSpace} from './portable.js'
import {BACKUP_FORMAT,BACKUP_VERSION,MAX_BACKUP_BYTES,MAX_BACKUP_MEDIA,archiveName,looksLikeMedia,sha256,validateManifest,makeZip,parseBackup} from './archive.js'

const browserPreview = typeof location !== 'undefined' && new URLSearchParams(location.search).get('preview') === '1'
const live = Boolean(config.supabaseUrl && config.supabaseAnonKey) && !browserPreview && !(typeof process !== 'undefined' && process.env.BASE_PREVIEW_TEST === '1')
export const isLive = live
const DEMO_KEY = 'base_v1_demo_20261028'
const SESSION_KEY = 'base_v1_session'
const REQUEST_TIMEOUT_MS=20_000
const UPLOAD_TIMEOUT_MS=90_000
const MEDIA_LINK_TTL_SECONDS=600
const MEDIA_BUCKET = 'base-media'
const MEDIA_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webp|pdf)$/
const now = () => new Date().toISOString()
const id = () => {
 if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
 const bytes = new Uint8Array(16)
 crypto.getRandomValues(bytes)
 bytes[6] = (bytes[6] & 0x0f) | 0x40
 bytes[8] = (bytes[8] & 0x3f) | 0x80
 return [...bytes].map((n, i) => ([4,6,8,10].includes(i) ? '-' : '') + n.toString(16).padStart(2, '0')).join('')
}
const demoOwner = '00000000-0000-4000-8000-000000000001'
const samples = [
  { id:'00000000-0000-4000-8000-000000000101', title:'Temporary Structures',summary:'Lightweight architectures, temporary inhabitation and modular constructions.',cover_url:'assets/study-1.svg',author_name:'Studio Field',visibility:'public',owner_id:demoOwner,updated_at:now(),parent_release_id:null },
  { id:'00000000-0000-4000-8000-000000000102', title:'Material Ecologies',summary:'Living materials, ceramic processes and the ecology of making.',cover_url:'assets/study-2.svg',author_name:'L. Hart',visibility:'public',owner_id:demoOwner,updated_at:now(),parent_release_id:null },
  { id:'00000000-0000-4000-8000-000000000103', title:'Marine Instruments',summary:'Low-cost sensing, open ocean instrumentation and situated observation.',cover_url:'assets/study-3.svg',author_name:'Field Laboratory',visibility:'public',owner_id:demoOwner,updated_at:now(),parent_release_id:null },
  { id:'00000000-0000-4000-8000-000000000104', title:'Spatial Protocols',summary:'Processes, rules and interfaces for the organisation of shared environments.',cover_url:'assets/study-4.svg',author_name:'Applied Research',visibility:'public',owner_id:demoOwner,updated_at:now(),parent_release_id:null }
]
const demoMaterials = [
 {space_id:samples[0].id,type:'image',title:'Canopy geometry',url:'assets/study-1.svg',body:'Form, tension and temporary assembly.',position:1},
 {space_id:samples[0].id,type:'note',title:'Design premise',url:null,body:'A family of easily transported structures with few bespoke connections and minimal permanent foundations.',position:2},
 {space_id:samples[0].id,type:'link',title:'Research reference',url:'https://www.are.na/',body:'Shared sources on temporary structures and material culture.',position:3},
 {space_id:samples[1].id,type:'image',title:'Material study 01',url:'assets/study-2.svg',body:'Surface, repetition, form.',position:1},
 {space_id:samples[1].id,type:'note',title:'Working observations',url:null,body:'How might biological and geological time become legible through material transformation?',position:2},
 {space_id:samples[2].id,type:'image',title:'Observation system',url:'assets/study-3.svg',body:'Diagram of a marine sensing installation.',position:1},
 {space_id:samples[2].id,type:'note',title:'Open questions',url:null,body:'Develop reproducible instrument designs with transparent calibrations and public records of uncertainty.',position:2},
 {space_id:samples[3].id,type:'image',title:'Spatial form',url:'assets/study-4.svg',body:'Geometry and spatial organisation.',position:1}
]
function seed(){return {spaces:samples.map(s=>({...s})),materials:demoMaterials.map(x=>({...x,id:id(),created_at:now()})),releases:[],collaborators:[],operation_logs:[],space_links:[],user:{id:demoOwner,email:'founder@base.demo',name:'Founding participant'},member:true}}
let demo
function readDemo(){if(demo)return demo;try{demo=JSON.parse(localStorage.getItem(DEMO_KEY)||'null')}catch{};if(!demo){demo=seed();saveDemo()}demo.operation_logs ||= [];demo.space_links ||= [];return demo}
function saveDemo(){localStorage.setItem(DEMO_KEY,JSON.stringify(demo))}
let session=null, user=null, isMember=false, authIssue=''
function bearer(){return session?.access_token || (config.supabaseAnonKey.startsWith('eyJ')?config.supabaseAnonKey:null)}
async function request(path,{method='GET',body,prefer,skipRefresh=false,accessToken}={}){
 // Sessions can expire while the application is open. Refresh once for concurrent
 // calls rather than requiring users to reload or losing an in-progress operation.
 if(!skipRefresh&&session?.refresh_token&&session.expires_at&&session.expires_at<=Math.floor(Date.now()/1000)+60)await refresh()
 const send=async()=>{
  try{return await fetch(config.supabaseUrl.replace(/\/$/,'')+path,{
   method,
   headers:{apikey:config.supabaseAnonKey,...(accessToken||(!skipRefresh&&bearer())?{Authorization:`Bearer ${accessToken||bearer()}`} : {}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...(prefer?{Prefer:prefer}:{})},
   body:body===undefined?undefined:JSON.stringify(body),
   signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(REQUEST_TIMEOUT_MS):undefined
  })}catch(error){
   if(error?.name==='TimeoutError'||error?.name==='AbortError')throw new Error('The request timed out. Check your connection and try again.')
   throw error
  }
 }
 const tokenUsed=session?.access_token
 let r=await send()
 if(!skipRefresh&&r.status===401&&session?.refresh_token){
  // Another request may already have refreshed this token.
  const renewed=tokenUsed!==session.access_token||await refresh()
  if(renewed)r=await send()
 }
 const text=await r.text();let result
 try{result=text?JSON.parse(text):null}catch{result=text}
 if(!r.ok){
  const error=new Error(result?.message||result?.error_description||result?.hint||`Request failed (${r.status})`)
  error.code=result?.code
  error.status=r.status
  throw error
 }
 return result
}
const rest=(table,query='',opts={})=>request(`/rest/v1/${table}${query?`?${query}`:''}`,opts)
const rpc=(name,body={})=>request(`/rest/v1/rpc/${name}`,{method:'POST',body})
function readStoredSession(){
 try{
  const value=JSON.parse(localStorage.getItem(SESSION_KEY)||'null')
  return value?.access_token&&value?.refresh_token?value:null
 }catch{return null}
}
let refreshPromise=null
async function refresh(){
 if(!session?.refresh_token)return false
 if(refreshPromise)return refreshPromise
 const perform=async()=>{
  const token=session?.refresh_token
  if(!token)return false
  // Other tabs may rotate the refresh token first. Adopt that session rather
  // than retrying the stale token and accidentally logging every tab out.
  const current=readStoredSession()
  if(current&&current.refresh_token!==token){session=current;return true}
  try{
   const next=await request('/auth/v1/token?grant_type=refresh_token',{
    method:'POST',body:{refresh_token:token},skipRefresh:true
   })
   if(!next?.access_token||!next?.refresh_token)throw new Error('Invalid refresh response.')
   // A sign-out or a newer token won the race while this network request ran.
   const newest=readStoredSession()
   if(!session||!newest)return false
   if(newest.refresh_token!==token){session=newest;return true}
   session={...next,expires_at:Math.floor(Date.now()/1000)+Number(next.expires_in||3600)}
   localStorage.setItem(SESSION_KEY,JSON.stringify(session))
   return true
  }catch(error){
   const newer=readStoredSession()
   if(newer&&newer.refresh_token!==token){session=newer;return true}
   // A temporary network failure must not discard a potentially valid login.
   if((error.status===400||error.status===401)&&session?.refresh_token===token){
    session=null;user=null;isMember=false;localStorage.removeItem(SESSION_KEY)
   }
   return false
  }
 }
 refreshPromise=(async()=>{
  if(typeof navigator!=='undefined'&&navigator.locks?.request){
   return navigator.locks.request('base-session-refresh',{mode:'exclusive'},perform)
  }
  return perform()
 })()
 try{return await refreshPromise}finally{refreshPromise=null}
}
const RETURN_KEY='base_v1_signin_return'
const RETURN_TTL=15*60*1000
function validReturnPath(path){
 if(typeof path!=='string'||path!==path.toLowerCase())return false
 const parts=path.split('/')
 return parts[0]==='space'&&UUID.test(parts[1])&&
  (parts.length===2||(parts.length===4&&parts[2]==='material'&&UUID.test(parts[3])))
}
async function emailDigest(email,nonce){
 const bytes=new TextEncoder().encode(nonce+':'+email.trim().toLowerCase())
 return sha256(bytes)
}
async function takeReturn(nonces){
 const take=()=>{
  const raw=localStorage.getItem(RETURN_KEY)
  if(!raw)return null
  let entry
  try{entry=JSON.parse(raw)}catch{localStorage.removeItem(RETURN_KEY);return null}
  const age=Date.now()-entry?.created
  if(!Number.isSafeInteger(entry?.created)||age<0||age>=RETURN_TTL||
     !validReturnPath(entry.path)||typeof entry.nonce!=='string'||!UUID.test(entry.nonce)){
   localStorage.removeItem(RETURN_KEY)
   return null
  }
  if(!nonces.includes(entry.nonce))return null
  localStorage.removeItem(RETURN_KEY)
  return nonces.length===1?entry:null
 }
 try{
  return globalThis.navigator?.locks?.request
   ?await navigator.locks.request(RETURN_KEY,take):take()
 }catch{return null}
}
async function bootAuth(){
 if(!live){readDemo();return}
 const params=new URLSearchParams(location.hash.slice(1));
 const query=new URLSearchParams(location.search)
 const nonces=query.getAll('signin_nonce')
 const failed=params.has('error')||params.has('error_code')||params.has('error_description')
 const retry='Email sign-in link is invalid or expired. Please request another one.'
 let verified=null,pending=null,callbackToken=null
 if(failed||params.has('access_token')||params.has('refresh_token')||nonces.length){
  query.delete('signin_nonce')
  const search=nonces.length?(query.size?'?'+query:''):(location.search||'')
  history.replaceState(null,'',location.pathname+search+'#signin')
  if(nonces.length)pending=await takeReturn(nonces)
  const access_token=params.get('access_token')?.trim()
  const refresh_token=params.get('refresh_token')?.trim()
  const now=Math.floor(Date.now()/1000)
  const ttl=Number(params.get('expires_in')??3600)
  const expires_at=Number(params.get('expires_at')??(now+ttl))
  if(failed){
   authIssue=(params.get('error_description')?.trim()||params.get('error')?.trim()||retry).slice(0,500)
  }else if(!access_token||!refresh_token||!Number.isFinite(ttl)||ttl<=0||!Number.isFinite(expires_at)||expires_at<=now){
   authIssue=retry
  }else{
   const before=localStorage.getItem(SESSION_KEY)
   try{
    const candidate=await request('/auth/v1/user',{skipRefresh:true,accessToken:access_token})
    if(!candidate?.id||expires_at<=Math.floor(Date.now()/1000))authIssue=retry
    else if(localStorage.getItem(SESSION_KEY)===before){
     localStorage.setItem(SESSION_KEY,JSON.stringify({access_token,refresh_token,expires_at}))
     verified=candidate
     callbackToken=access_token
    }
   }catch{authIssue=retry}
  }
 }
 session=readStoredSession()
 if(session){
  if(session.expires_at && session.expires_at<Math.floor(Date.now()/1000)+100){verified=null;await refresh()}
  if(session){try{
   user=verified||await request('/auth/v1/user')
   const memberships=await rest('memberships',`select=status&user_id=eq.${encodeURIComponent(user.id)}&limit=1`)
   isMember=memberships?.[0]?.status==='active'
  }catch(error){
   user=null;isMember=false
   if(error.status===401||error.status===403){session=null;localStorage.removeItem(SESSION_KEY)}
   else authIssue||='Base could not reach the account service. Your session is preserved; try refreshing.'
  }}
 }
 if(pending&&verified?.email&&user===verified){
  try{
   const digest=await emailDigest(verified.email,pending.nonce)
   if(digest===pending.digest&&user===verified&&location.hash==='#signin'&&
      session?.access_token===callbackToken&&readStoredSession()?.access_token===callbackToken&&
      Date.now()-pending.created<RETURN_TTL)
    history.replaceState(null,'','#'+pending.path)
  }catch{}
 }
}
export async function init(){await bootAuth()}
// Sync logout across tabs; a stale tab must never continue to display a prior member session.
if(live&&typeof window!=='undefined'&&window.addEventListener){
 window.addEventListener('storage',event=>{
  if(event.key!==SESSION_KEY)return
  if(!event.newValue){session=null;user=null;isMember=false}
  else{
   // A refresh or login in another tab replaces our cached token, even when
   // this tab already has a session. Identity is revalidated before rendering.
   session=readStoredSession()
   user=null;isMember=false
  }
  if(typeof window.dispatchEvent==='function'&&typeof Event!=='undefined')window.dispatchEvent(new Event('base-auth-changed'))
 })
}
export function authErrorMessage(){return authIssue}
export function me(){if(!live){const d=readDemo();return {user:d.user,member:d.member,demo:true}}return {user,member:isMember,demo:false}}
// Public expression of interest. This does not create an Auth user or membership.
// Signups are insert-only; even signed-in users cannot retrieve email addresses.
const earlyAccessPractices=new Set([
 'unspecified','artist','designer','architect','researcher',
 'technologist','maker','student','enthusiast','other'
])
export async function registerEarlyAccess(values={}){
 if(!live)throw new Error('Early access registration is available on the live Base site.')
 const email=String(values.email||'').trim().toLowerCase()
 if(email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  throw new Error('Enter a valid email address.')
 if(values.consent!==true)throw new Error('Please consent to receive early-access updates.')
 const practice=String(values.practice||'unspecified')
 if(!earlyAccessPractices.has(practice))throw new Error('Choose a valid practice.')
 const intendedUse=String(values.intendedUse||'').trim()
 if(intendedUse.length>280)throw new Error('Your response must be 280 characters or fewer.')
 const rawSource=String(values.source||'direct').toLowerCase()
 const source=/^[a-z0-9_-]{1,40}$/.test(rawSource)?rawSource:'direct'
 await request('/functions/v1/base-public-form',{
  method:'POST',
  body:{kind:'signup',email,practice,intendedUse,source,consent:true}
 })
 return true
}
// Requests are write-only and reviewed manually; supplying an address alone
// does not authorise its deletion or disclosure to the requester.
export async function requestEarlyAccessPrivacy(values={}){
 if(!live)throw new Error('Privacy requests are available on the live Base site.')
 const email=String(values.email||'').trim().toLowerCase()
 if(email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  throw new Error('Enter a valid email address.')
 const kind=String(values.requestType||'')
 if(!['withdraw','access','correct'].includes(kind))throw new Error('Choose a request type.')
 await request('/functions/v1/base-public-form',{
  method:'POST',body:{kind:'privacy',email,requestType:kind}
 })
 return true
}
export async function signIn(email,returnPath=null){
 if(!live)return
 authIssue=''
 const normalized=String(email||'').trim().toLowerCase()
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))throw new Error('Enter a valid email address.')
 let redirect=location.origin+location.pathname,nonce=null
 try{
  localStorage.removeItem(RETURN_KEY)
  if(!user&&!readStoredSession()&&validReturnPath(returnPath)){
   const key=id()
   const digest=await emailDigest(normalized,key)
   localStorage.setItem(RETURN_KEY,JSON.stringify({nonce:key,path:returnPath,digest,created:Date.now()}))
   nonce=key
   redirect+='?signin_nonce='+key
  }
 }catch{}
 // Email signup creates an identity only. Only explicitly preapproved addresses
 // receive active membership through the private database trigger.
 try{
  return await request('/auth/v1/otp?redirect_to='+encodeURIComponent(redirect),{
   method:'POST',body:{email:normalized,create_user:true}
  })
 }catch(error){
  if(nonce)await takeReturn([nonce])
  throw error
 }
}
export async function signOut(){if(!live){demo=seed();saveDemo();return}try{await request('/auth/v1/logout',{method:'POST'})}catch{}session=null;user=null;isMember=false;localStorage.removeItem(SESSION_KEY)}
function ensureMember(){if(!me().member)throw new Error('Active membership is required.')}
export async function listSpaces(scope='explore'){
 if(!live){const d=readDemo();return d.spaces.filter(s=>scope==='mine'||s.visibility==='public').sort((a,b)=>b.updated_at.localeCompare(a.updated_at))}
 const fields='select=id,title,summary,cover_url,author_name,visibility,owner_id,parent_release_id,updated_at'
 if(scope!=='mine'){
  // Filter on the server: avoid downloading a mixed set and dropping private rows locally.
  return rest('spaces',`${fields}&visibility=eq.public&order=updated_at.desc&limit=200`)
 }
 if(!user)return []
 // Query owned and collaborated Spaces independently: a busy public directory must
 // not displace private Spaces from the first page of a global 200-row query.
 const collaborations=await rest('space_collaborators',`select=space_id&user_id=eq.${encodeURIComponent(user.id)}`)
 const ids=[...new Set(collaborations.map(c=>c.space_id))]
 const [owned,shared]=await Promise.all([
  rest('spaces',`${fields}&owner_id=eq.${encodeURIComponent(user.id)}&order=updated_at.desc&limit=200`),
  ids.length?rest('spaces',`${fields}&id=in.(${ids.map(encodeURIComponent).join(',')})&order=updated_at.desc&limit=200`):[]
 ])
 return [...new Map([...owned,...shared].map(s=>[s.id,s])).values()]
  .sort((a,b)=>b.updated_at.localeCompare(a.updated_at))
}
async function signedMediaUrl(path){
 if(!MEDIA_PATH.test(String(path||'')))return null
 const data=await request('/storage/v1/object/sign/'+MEDIA_BUCKET+'/'+path,{method:'POST',body:{expiresIn:MEDIA_LINK_TTL_SECONDS}})
 const link=data?.signedURL||data?.signedUrl
 if(!link)return null
 const base=config.supabaseUrl.replace(/\/$/,'')
 const full=link.startsWith('http')?new URL(link):
  new URL(base+(link.startsWith('/storage/v1/')?link:'/storage/v1/'+link.replace(/^\//,'')))
 if(full.origin!==new URL(base).origin)return null
 return full.href
}
// Linked Spaces are references rather than copies: a change to the target remains
// visible everywhere it is linked. Database RLS protects both ends of each link.
export async function listSpaceConnections(spaceId){
 if(!live){
  const data=readDemo(),byId=new Map(data.spaces.map(s=>[s.id,s]))
  const links=data.space_links.filter(l=>l.source_space_id===spaceId||l.target_space_id===spaceId)
  return {
   outgoing:links.filter(l=>l.source_space_id===spaceId).map(l=>({...l,related:byId.get(l.target_space_id)})).filter(l=>l.related),
   incoming:links.filter(l=>l.target_space_id===spaceId).map(l=>({...l,related:byId.get(l.source_space_id)})).filter(l=>l.related)
  }
 }
 const matches=await rest('space_links',
  `select=id,source_space_id,target_space_id,note,created_at&or=(source_space_id.eq.${encodeURIComponent(spaceId)},target_space_id.eq.${encodeURIComponent(spaceId)})&order=created_at.desc&limit=100`)
 if(!matches.length)return {outgoing:[],incoming:[]}
 const ids=[...new Set(matches.flatMap(l=>[l.source_space_id,l.target_space_id]))]
 const spaces=await rest('spaces',
  `select=id,title,summary,visibility,author_name&id=in.(${ids.map(encodeURIComponent).join(',')})`)
 const byId=new Map(spaces.map(s=>[s.id,s]))
 return {
  outgoing:matches.filter(l=>l.source_space_id===spaceId)
   .map(l=>({...l,related:byId.get(l.target_space_id)})).filter(l=>l.related),
  incoming:matches.filter(l=>l.target_space_id===spaceId)
   .map(l=>({...l,related:byId.get(l.source_space_id)})).filter(l=>l.related)
 }
}
export async function listLinkableSpaces(spaceId){
 if(!me().member)return []
 const [mine,publicSpaces]=await Promise.all([listSpaces('mine'),listSpaces('explore')])
 const spaces=new Map([...publicSpaces,...mine].map(s=>[s.id,s]))
 spaces.delete(spaceId)
 return [...spaces.values()].sort((a,b)=>a.title.localeCompare(b.title))
}
export async function connectSpace(sourceId,targetId,note=''){
 ensureMember()
 const description=String(note||'').trim()
 if(description.length>500)throw new Error('Connection note must be 500 characters or less.')
 if(sourceId===targetId)throw new Error('A Space cannot link to itself.')
 if(!live){
  const d=readDemo()
  if(!d.spaces.some(s=>s.id===sourceId)||!d.spaces.some(s=>s.id===targetId))
   throw new Error('Both Spaces must exist and be accessible.')
  if(d.space_links.some(l=>l.source_space_id===sourceId&&l.target_space_id===targetId))
   throw new Error('These Spaces are already connected.')
  const link={id:id(),source_space_id:sourceId,target_space_id:targetId,note:description,created_at:now()}
  d.space_links.push(link);saveDemo();return link
 }
 const rows=await rest('space_links','select=*',{
  method:'POST',prefer:'return=representation',
  body:{source_space_id:sourceId,target_space_id:targetId,note:description}
 })
 if(!rows?.length)throw new Error('Could not connect these Spaces.')
 return rows[0]
}
export async function disconnectSpace(linkId){
 ensureMember()
 if(!live){
  const d=readDemo()
  d.space_links=d.space_links.filter(l=>l.id!==linkId)
  saveDemo();return
 }
 await rest('space_links',`id=eq.${encodeURIComponent(linkId)}`,{method:'DELETE'})
}
export async function getSpace(spaceId){
 if(!live){const d=readDemo();const s=d.spaces.find(x=>x.id===spaceId);if(!s)return null;return {...s,materials:d.materials.filter(x=>x.space_id===spaceId).sort((a,b)=>a.position-b.position),can_edit:true}}
 const matches=await rest('spaces',`select=*&id=eq.${encodeURIComponent(spaceId)}&limit=1`)
 const s=matches[0];if(!s)return null
 const materials=await rest('materials',`select=*&space_id=eq.${encodeURIComponent(spaceId)}&order=position.asc`)
 const resolved=await Promise.all(materials.map(async m=>{
  if(!m.storage_path)return m
  try{return {...m,asset_url:await signedMediaUrl(m.storage_path)}}catch{return {...m,asset_url:null}}
 }))
 return {...s,materials:resolved,can_edit:!!user&&isMember&&(s.owner_id===user.id||await isCollaborator(spaceId))}
}
async function isCollaborator(spaceId){const rows=await rest('space_collaborators',`select=user_id&space_id=eq.${encodeURIComponent(spaceId)}&user_id=eq.${encodeURIComponent(user.id)}&limit=1`);return !!rows.length}
export async function createSpace(values){ensureMember();if(!live){const d=readDemo();const s={id:id(),owner_id:d.user.id,author_name:d.user.name,...values,cover_url:values.cover_url||null,updated_at:now(),parent_release_id:null};d.spaces.unshift(s);saveDemo();return s}
 const rows=await rest('spaces','select=*',{method:'POST',prefer:'return=representation',body:{owner_id:user.id,author_name:user.user_metadata?.name||user.email.split('@')[0],...values}});return rows[0]}
// Portable Space v1 exports only independently usable JSON materials. Native
// uploaded images/PDFs fail explicitly: we never silently drop their contents.
// Public interchange URL can be read by independent clients without the UI.
// The Edge endpoint uses anonymous PostgREST RLS and exposes only public Spaces.
export function publicSpaceDocumentUrl(spaceId){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(spaceId||'')))
  return null
 return config.supabaseUrl.replace(/\/$/,'')+'/functions/v1/base-public-space?id='+encodeURIComponent(spaceId)
}
export async function exportPortableSpace(spaceId){
 const space=await getSpace(spaceId)
 if(!space)throw new Error('Space is unavailable.')
 return serializePortableSpace(space)
}
// A complete transaction on the server; a new, private, caller-owned Space.
// Preview mode mirrors this behavior without touching Supabase.
export async function importPortableSpace(contents){
 ensureMember()
 const doc=parsePortableSpace(contents)
 if(!live){
  const d=readDemo()
  const newId=id()
  const space={id:newId,owner_id:d.user.id,author_name:d.user.name,
   title:doc.space.title,summary:doc.space.summary,cover_url:doc.space.cover_url,
   visibility:'private',updated_at:now(),parent_release_id:null}
  const materials=doc.materials.map((m,i)=>({
   ...m,id:id(),space_id:newId,position:i+1,created_at:now()
  }))
  d.spaces.unshift(space)
  d.materials.push(...materials)
  try{saveDemo()}catch(error){
   d.spaces=d.spaces.filter(s=>s.id!==newId)
   d.materials=d.materials.filter(m=>m.space_id!==newId)
   throw new Error('Could not save the imported Space in this browser.')
  }
  return newId
 }
 const imported=await rpc('base_import_space',{p_document:doc})
 if(typeof imported!=='string'||! /^[0-9a-f-]{36}$/.test(imported))
  throw new Error('The import did not return a valid Space identifier.')
 return imported
}
// A full working-content archive includes the original bytes of every
// uploaded WebP/PDF. A partial download never yields an apparently valid backup.
// Existing Space JSON export deliberately remains text-only/interoperable.
export async function exportSpaceBackup(spaceId){
 ensureMember()
 const space=await getSpace(spaceId)
 if(!space?.can_edit)throw new Error('Only Space editors can create a working-content backup.')
 const materialEntries=[],materials=[]
 for(let i=0;i<space.materials.length;i++){
  const m=space.materials[i]
  const basic={type:m.type,title:m.title,body:m.body||null,url:null}
  if(m.storage_path){
   if(!live||!MEDIA_PATH.test(m.storage_path)||!m.asset_url)
    throw new Error('An uploaded file is unavailable. No backup was produced.')
   const mime=m.storage_path.endsWith('.pdf')?'application/pdf':'image/webp'
   const path=archiveName(i,mime)
   const source=new URL(m.asset_url)
   if(source.origin!==new URL(config.supabaseUrl).origin)
    throw new Error('The media location is not trusted.')
   const response=await fetch(source.href,{
    signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(UPLOAD_TIMEOUT_MS):undefined
   })
   if(!response.ok||Number(response.headers?.get('content-length')||0)>MAX_BACKUP_MEDIA)
    throw new Error('Could not read an uploaded file for backup.')
   const bytes=new Uint8Array(await response.arrayBuffer())
   if(!looksLikeMedia(bytes,mime))throw new Error('An uploaded file is unreadable or exceeds 5 MB.')
   basic.attachment={path,mime,bytes:bytes.length,sha256:await sha256(bytes)}
   materialEntries.push({name:path,bytes})
  }else{
   if(m.type==='file')throw new Error('An uploaded PDF is missing its stored file.')
   if(m.url)basic.url=new URL(m.url,location.origin+location.pathname).href
  }
  materials.push(basic)
 }
 const cover_url=space.cover_url?new URL(space.cover_url,location.origin+location.pathname).href:null
 const manifest=validateManifest({
  format:BACKUP_FORMAT,version:BACKUP_VERSION,
  space:{title:space.title,summary:space.summary||'',cover_url},materials
 })
 const bytes=new TextEncoder().encode(JSON.stringify(manifest))
 const backup=makeZip([{name:'manifest.json',bytes},...materialEntries])
 if(backup.size>MAX_BACKUP_BYTES)throw new Error('Backup is too large. No partial file was saved.')
 return backup
}
// Restoration always creates an independent, private Space. Archive metadata
// cannot set identity, privileges, authorship, visibility or Storage paths.
export async function importSpaceBackup(file){
 ensureMember()
 if(!file||typeof file.arrayBuffer!=='function'||file.size>MAX_BACKUP_BYTES)
  throw new Error('Choose a Base backup ZIP no larger than 128 MB.')
 const {manifest,entries}=await parseBackup(new Uint8Array(await file.arrayBuffer()))
 if(!live&&manifest.materials.some(m=>m.attachment))
  throw new Error('Restoring native media requires the connected Base site, not preview.')
 let created=null
 const uploaded=[]
 try{
  created=await createSpace({...manifest.space,visibility:'private'})
  for(const m of manifest.materials){
   if(!m.attachment){
    await addMaterial(created.id,{type:m.type,title:m.title,body:m.body,url:m.url})
    continue
   }
   const {path:archivedPath,mime}=m.attachment
   const path=created.id+'/'+id()+(mime==='application/pdf'?'.pdf':'.webp')
   const bytes=entries.get(archivedPath)
   await uploadObject(path,new Blob([bytes],{type:mime}),mime)
   uploaded.push(path)
   await addMaterial(created.id,{
    type:m.type,title:m.title,body:m.body,url:null,storage_path:path
   })
  }
  return created.id
 }catch(error){
  if(!created)throw error
  // Native Storage objects may now be deleted only after their working
  // material records are removed, and never while a release references them.
  // Clear the newly created private Space first, then clean only its uploads.
  // If any step fails, keep the Space and report its ID for manual recovery.
  let cleaned=true
  try{
   if(live){
    await rest('materials',`space_id=eq.${encodeURIComponent(created.id)}`,{method:'DELETE'})
    const remaining=await rest('materials',
     `select=id&space_id=eq.${encodeURIComponent(created.id)}&limit=1`)
    if(remaining.length)cleaned=false
   }else{
    const d=readDemo()
    d.materials=d.materials.filter(m=>m.space_id!==created.id)
    saveDemo()
   }
  }catch{cleaned=false}
  if(cleaned){
   for(const path of uploaded.reverse()){
    try{await deleteObject(path)}catch{cleaned=false}
   }
  }
  if(cleaned){
   try{
    if(live){
     const rows=await rest('spaces',
      `id=eq.${encodeURIComponent(created.id)}&owner_id=eq.${encodeURIComponent(user.id)}&select=id`,
      {method:'DELETE',prefer:'return=representation'})
     if(rows.length!==1)cleaned=false
    }else{
     const d=readDemo()
     d.spaces=d.spaces.filter(s=>s.id!==created.id)
     saveDemo()
    }
   }catch{cleaned=false}
  }
  if(!cleaned)
   throw new Error('Backup restoration failed. A partial private Space may remain at #space/'+created.id+'. '+error.message)
  throw new Error('Backup restoration failed; the new Space was rolled back. '+error.message)
 }
}
// A permanent application URL identifies a *material*, never a short-lived
// Storage download. It deliberately contains no account credentials or
// signed file URLs. Private Spaces still require access when opened.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function materialPageUrl(spaceId,materialId){
 if(!UUID.test(String(spaceId||''))||!UUID.test(String(materialId||'')))
  throw new Error('Invalid Space or material identifier.')
 return new URL(location.pathname+'#space/'+spaceId+'/material/'+materialId,location.origin).href
}
// Referencing preserves a link to the public source, not a copied attachment
// or a false claim of immutable provenance. The destination remains independently
// owned; database RLS performs the final authorization on insertion.
export async function referenceMaterial(sourceId,materialId,destinationId,note=''){
 ensureMember()
 if(!UUID.test(String(sourceId||''))||!UUID.test(String(materialId||''))||
    !UUID.test(String(destinationId||'')))throw new Error('Invalid Space or material identifier.')
 if(sourceId===destinationId)throw new Error('Choose another Space for this reference.')
 const remark=String(note||'').trim()
 if(remark.length>1000)throw new Error('Reference note must be 1,000 characters or less.')
 const source=await getSpace(sourceId)
 if(!source||source.visibility!=='public')
  throw new Error('Only materials in public Spaces can be referenced.')
 const material=source.materials.find(m=>m.id===materialId)
 if(!material)throw new Error('The source material is no longer available.')
 const target=await getSpace(destinationId)
 if(!target?.can_edit)throw new Error('You cannot add references to the selected Space.')
 const attribution='Referenced from '+source.title+
  (source.author_name?' — '+source.author_name:'')+'.'
 const body=remark?remark+'\n\n'+attribution:attribution
 if(body.length>10000)throw new Error('Reference description is too long.')
 return addMaterial(destinationId,{
  type:'link',
  title:material.title.slice(0,180),
  url:materialPageUrl(sourceId,materialId),
  body
 })
}
export async function updateSpace(spaceId,values){ensureMember();if(!live){const d=readDemo();const s=d.spaces.find(x=>x.id===spaceId);Object.assign(s,values,{updated_at:now()});saveDemo();return s}
 const rows=await rest('spaces',`id=eq.${encodeURIComponent(spaceId)}&select=*`,{method:'PATCH',prefer:'return=representation',body:values});if(!rows?.length)throw new Error('Space not editable');return rows[0]}
export async function addMaterial(spaceId,values){ensureMember();if(!live){const d=readDemo();const m={...values,space_id:spaceId,id:id(),position:d.materials.filter(x=>x.space_id===spaceId).length+1,created_at:now()};d.materials.push(m);saveDemo();return m}
 const rows=await rest('materials','select=*',{method:'POST',prefer:'return=representation',body:{space_id:spaceId,...values}});return rows[0]}
// Only mutable content fields are accepted. Space, authorship, type, media
// ownership and position remain immutable in this operation. RLS makes the
// permission decision again for the actual UPDATE, including collaborators.
export async function updateMaterial(spaceId,materialId,values){
 ensureMember()
 if(!values||typeof values!=='object'||Array.isArray(values)
  ||Object.keys(values).some(k=>!['title','url','body'].includes(k)))
  throw new Error('Only material title, source URL and text can be edited.')
 const source=live
  ?(await rest('materials',
    `select=id,space_id,type,title,url,body,storage_path&id=eq.${encodeURIComponent(materialId)}&space_id=eq.${encodeURIComponent(spaceId)}&limit=1`))[0]
  :readDemo().materials.find(m=>m.id===materialId&&m.space_id===spaceId)
 if(!source)throw new Error('Material not found or access denied.')
 const title=String(values.title??'').trim()
 const body=String(values.body??'').trim()
 const url=String(values.url??'').trim()
 if(!title||title.length>180)throw new Error('Material title must be 1–180 characters.')
 if(body.length>10000)throw new Error('Material text must be 10,000 characters or fewer.')
 const isNative=Boolean(source.storage_path)||source.type==='file'
 const isText=['note','component','procedure'].includes(source.type)
 if(isNative){
  if(url)throw new Error('Uploaded media cannot be replaced by a URL.')
 }else if(isText){
  if(!body)throw new Error('A note or procedure must contain text.')
  if(url)throw new Error('Text materials cannot have a source URL.')
 }else if(['link','image'].includes(source.type)){
  if(!url)throw new Error('This material requires a source URL.')
  // Existing preview samples have relative image paths. They may retain
  // their original URL; all *new* external URLs must use HTTPS.
  if(!( !live&&url===source.url&&url.startsWith('assets/') )){
   let parsed
   try{parsed=new URL(url)}catch{throw new Error('Enter a valid HTTPS URL.')}
   if(parsed.protocol!=='https:'||parsed.username||parsed.password
    ||url.split('').some(c=>c.charCodeAt(0)<=32)||url.length>2048)
    throw new Error('Source URLs must use HTTPS without credentials.')
  }
 }else throw new Error('Unsupported material type.')
 const patch={title,body:body||null,...(!isNative?{url:isText?null:url}:{})}
 if(!live){
  const d=readDemo()
  Object.assign(source,patch)
  const parent=d.spaces.find(s=>s.id===spaceId)
  if(parent)parent.updated_at=now()
  saveDemo()
  return source
 }
 const rows=await rest('materials',
  `id=eq.${encodeURIComponent(materialId)}&space_id=eq.${encodeURIComponent(spaceId)}&select=id,space_id,type,title,url,body,storage_path`,
  {method:'PATCH',prefer:'return=representation',body:patch})
 if(rows.length!==1)throw new Error('Material not editable. It may have been removed or access revoked.')
 return rows[0]
}
// Reorder against the full Space, not a filtered material search.
 // The server performs the swap atomically and verifies current membership
 // and Space edit rights; preview mode mirrors the same operation locally.
export async function moveMaterial(spaceId,materialId,direction){
 ensureMember()
 if(direction!=='up'&&direction!=='down')throw new Error('Choose up or down.')
 if(!live){
  const d=readDemo()
  if(!d.spaces.some(s=>s.id===spaceId))throw new Error('Space unavailable.')
  const items=d.materials.filter(m=>m.space_id===spaceId)
   .sort((a,b)=>a.position-b.position||a.id.localeCompare(b.id))
  const index=items.findIndex(m=>m.id===materialId)
  if(index<0)throw new Error('Material unavailable in this Space.')
  const adjacent=index+(direction==='up'?-1:1)
  if(adjacent<0||adjacent>=items.length)return false
  const before=items.map(m=>[m,m.position])
  const parent=d.spaces.find(s=>s.id===spaceId)
  const previousUpdated=parent.updated_at
  ;[items[index],items[adjacent]]=[items[adjacent],items[index]]
  items.forEach((m,i)=>{m.position=i+1})
  parent.updated_at=now()
  try{saveDemo()}catch{
   before.forEach(([m,position])=>{m.position=position})
   parent.updated_at=previousUpdated
   throw new Error('Could not save the updated order in this browser.')
  }
  return true
 }
 const result=await rpc('base_move_material',{
  target_space_id:spaceId,target_material_id:materialId,move_direction:direction
 })
 if(typeof result!=='boolean')throw new Error('Could not verify material order.')
 return result
}
async function uploadObject(path,blob,mime){
 if(!session?.access_token)throw new Error('Sign in to upload files.')
 if(session.refresh_token&&session.expires_at<=Math.floor(Date.now()/1000)+60&&!await refresh())throw new Error('Could not refresh your session. Try again.')
 const response=await fetch(config.supabaseUrl.replace(/\/$/,'')+'/storage/v1/object/'+MEDIA_BUCKET+'/'+path,{
  method:'POST',
  headers:{apikey:config.supabaseAnonKey,Authorization:'Bearer '+session.access_token,
   'Content-Type':mime,'cache-control':'3600','x-upsert':'false'},
  body:blob,
  signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(UPLOAD_TIMEOUT_MS):undefined
 })
 const text=await response.text()
 let result;try{result=JSON.parse(text)}catch{result=null}
 if(!response.ok)throw new Error(result?.message||result?.error||'Media upload failed ('+response.status+').')
 return result
}
async function deleteObject(path){
 if(session?.refresh_token&&session.expires_at<=Math.floor(Date.now()/1000)+60)await refresh()
 if(!session?.access_token)throw new Error('Sign in to remove files.')
 const response=await fetch(config.supabaseUrl.replace(/\/$/,'')+'/storage/v1/object/'+MEDIA_BUCKET+'/'+path,{
  method:'DELETE',
  headers:{apikey:config.supabaseAnonKey,Authorization:'Bearer '+session.access_token}
 })
 if(!response.ok)throw new Error('Could not clean up failed upload.')
}
export async function addUploadedMaterial(spaceId,file,values={}){
 ensureMember()
 if(!live)throw new Error('Native file uploads require a connected Supabase project.')
 const space=await getSpace(spaceId)
 if(!space?.can_edit)throw new Error('You cannot upload to this Space.')
 const prepared=await prepareMedia(file)
 const path=spaceId+'/'+id()+'.'+prepared.extension
 await uploadObject(path,prepared.blob,prepared.mime)
 try{
  return await addMaterial(spaceId,{
   type:prepared.type,
   title:String(values.title||'').trim().slice(0,180)||'Untitled material',
   url:null,
   storage_path:path,
   body:String(values.body||'').trim()||null
  })
 }catch(error){
  try{await deleteObject(path)}catch{}
  throw error
 }
}
export async function removeMaterial(materialId){ensureMember();if(!live){const d=readDemo();d.materials=d.materials.filter(m=>m.id!==materialId);saveDemo();return}const deleted=await rest('materials',`id=eq.${encodeURIComponent(materialId)}&select=id`,{method:'DELETE',prefer:'return=representation'});if(!deleted?.length)throw new Error('Material no longer exists or you cannot remove it.')}
export async function listReleases(spaceId){if(!live)return readDemo().releases.filter(x=>x.space_id===spaceId).sort((a,b)=>b.version-a.version);return rest('releases',`select=id,space_id,version,created_at&space_id=eq.${encodeURIComponent(spaceId)}&order=version.desc`)}
function releaseSource(m){
 if(m.storage_path||m.asset_url||m.attachment||!['link','image'].includes(m.type)||typeof m.url!=='string')return null
 if(!live&&m.type==='image'&&/^assets\/study-[1-4]\.svg$/.test(m.url))return m.url
 if(!/^https:\/\//i.test(m.url)||/[\s\\\u0000-\u001f\u007f]/.test(m.url))return null
 try{
  const url=new URL(m.url)
  if(url.username||url.password)return null
  const decoded=decodeURIComponent(url.pathname+url.search+url.hash)
  if(/\/storage\/v1\/|\/base-media\/|[?&#](?:access_token|refresh_token|token|signature|x-amz-signature)=/i.test(decoded))return null
  return url.href
 }catch{return null}
}
export async function getForkSource(releaseId){
 if(typeof releaseId!=='string'||!UUID.test(releaseId))return null
 releaseId=releaseId.toLowerCase()
 try{
  let rows
  if(live){
   // Owners can read private releases under RLS. Attribution requires a public Space.
   rows=await rest('releases',
    `select=id,space_id,version,title:snapshot->title,source:spaces!releases_space_id_fkey!inner(id,visibility)&id=eq.${releaseId}&source.visibility=eq.public&limit=1`)
  }else{
   const d=readDemo()
   rows=d.releases.filter(r=>r.id===releaseId).map(r=>{
    const spaces=d.spaces.filter(s=>s.id===r.space_id)
    return {id:r.id,space_id:r.space_id,version:r.version,title:r.snapshot?.title,
     source:spaces.length===1?spaces[0]:null}
   })
  }
  if(!Array.isArray(rows)||rows.length!==1)return null
  const {id,space_id,version,title,source}=rows[0]
  if(id!==releaseId||typeof space_id!=='string'||!UUID.test(space_id)||
     source?.id!==space_id||source.visibility!=='public'||
     !Number.isSafeInteger(version)||version<1||version>2147483647||
     typeof title!=='string'||!title.trim()||[...title.trim()].length>140)return null
  return {id,space_id,version,title}
 }catch{return null}
}
export async function getRelease(spaceId,releaseId){
 if(![spaceId,releaseId].every(value=>typeof value==='string'&&UUID.test(value)))return null
 spaceId=spaceId.toLowerCase()
 releaseId=releaseId.toLowerCase()
 try{
  let row
  if(live){
   // releases_read checks current Space access for the requesting identity.
   const rows=await rest('releases',
    `select=id,space_id,version,created_at,snapshot&space_id=eq.${encodeURIComponent(spaceId)}&id=eq.${encodeURIComponent(releaseId)}&limit=1`)
   row=rows?.[0]
  }else{
   const d=readDemo(),space=d.spaces.find(s=>s.id===spaceId)
   if(!space)return null
   if(space.visibility!=='public'&&!(space.visibility==='private'&&d.member&&d.user?.id&&space.owner_id===d.user.id))return null
   row=d.releases.find(r=>r.id===releaseId&&r.space_id===spaceId)
  }
  if(row?.id!==releaseId||row.space_id!==spaceId)return null
  const s=row.snapshot
  if(typeof s?.title!=='string'||(s.summary!=null&&typeof s.summary!=='string')||
     !Array.isArray(s.materials)||!Number.isInteger(row.version)||row.version<1)return null
  const materials=[]
  for(const m of s.materials){
   if(!['note','link','image','file','component','procedure'].includes(m?.type)||
      typeof m.title!=='string'||(m.body!=null&&typeof m.body!=='string'))return null
   materials.push({type:m.type,title:m.title,body:m.body??null,url:releaseSource(m)})
  }
  return {id:releaseId,space_id:spaceId,version:row.version,created_at:row.created_at,
   snapshot:{title:s.title,summary:s.summary??'',materials}}
 }catch{return null}
}
export async function getReleaseComparison(spaceId,firstId,secondId){
 if(![spaceId,firstId,secondId].every(v=>typeof v==='string'&&UUID.test(v)))return null
 spaceId=spaceId.toLowerCase()
 const ids=[firstId.toLowerCase(),secondId.toLowerCase()]
 if(ids[0]===ids[1])return null
 try{
  const rows=await listReleases(spaceId)
  if(!Array.isArray(rows)||rows.length<2)return null
  const byId=new Map(),versions=new Set()
  for(const {id,space_id,version,created_at} of rows){
   if(space_id!==spaceId||typeof id!=='string'||!UUID.test(id)||byId.has(id.toLowerCase())||
      !Number.isSafeInteger(version)||version<1||versions.has(version)||
      typeof created_at!=='string'||!Number.isFinite(Date.parse(created_at)))return null
   byId.set(id.toLowerCase(),{id:id.toLowerCase(),version,created_at})
   versions.add(version)
  }
  if(!ids.every(id=>byId.has(id)))return null
  const pair=await Promise.all(ids.map(id=>getRelease(spaceId,id)))
  if(!pair.every((r,i)=>{
   const listed=byId.get(ids[i])
   return r&&r.version===listed.version&&r.created_at===listed.created_at
  }))return null
  return {releases:[...byId.values()],pair}
 }catch{return null}
}
export async function releaseSpace(spaceId){ensureMember();if(!live){const d=readDemo();const s=d.spaces.find(x=>x.id===spaceId);if(!s)throw new Error('Unknown Space');const previous=d.releases.filter(x=>x.space_id===spaceId);const release={id:id(),space_id:spaceId,version:previous.length+1,created_at:now(),snapshot:{title:s.title,summary:s.summary,cover_url:s.cover_url,author_name:s.author_name,materials:d.materials.filter(m=>m.space_id===spaceId).sort((a,b)=>a.position-b.position||a.id.localeCompare(b.id)).map(m=>({type:m.type,title:m.title,url:m.url,body:m.body}))}};d.releases.push(release);saveDemo();return release}
 return rpc('release_space',{target_space_id:spaceId})}
export async function forkRelease(releaseId){ensureMember();if(!live){const d=readDemo();const r=d.releases.find(x=>x.id===releaseId);if(!r)throw new Error('Release not found');const src=d.spaces.find(x=>x.id===r.space_id);if(src?.visibility!=='public')throw new Error('Only public releases can be forked');const s={id:id(),owner_id:d.user.id,author_name:d.user.name,title:r.snapshot.title+' — fork',summary:r.snapshot.summary,cover_url:r.snapshot.cover_url,visibility:'private',parent_release_id:releaseId,updated_at:now()};d.spaces.unshift(s);r.snapshot.materials.forEach((m,i)=>d.materials.push({id:id(),space_id:s.id,...m,position:i+1,created_at:now()}));saveDemo();return s.id}
 return rpc('fork_release',{target_release_id:releaseId})}
export async function inviteCollaborator(spaceId,email){ensureMember();if(!live){return {message:`Demo invitation noted for ${email}. Multi-user invitations require Supabase.`}}await rpc('invite_space_collaborator',{target_space_id:spaceId,invitee_email:email});return {message:'Collaborator added. They can now access the Space.'}}
export async function listCollaborators(spaceId){
 if(!me().member)return []
 if(!live)return []
 const rows=await rpc('base_list_collaborators',{target_space_id:spaceId})
 return Array.isArray(rows)?rows:[]
}
export async function revokeCollaborator(spaceId,email){
 ensureMember()
 if(!live)throw new Error('Multi-user collaboration requires Supabase.')
 const normalized=String(email||'').trim().toLowerCase()
 if(normalized.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized))
  throw new Error('Enter a valid collaborator email.')
 const removed=await rpc('base_revoke_collaborator',{target_space_id:spaceId,invitee_email:normalized})
 if(removed!==true)throw new Error('This member is not a collaborator on the Space.')
 return true
}
export async function listOperationLogs(spaceId){
 if(!live)return readDemo().operation_logs.filter(log=>log.space_id===spaceId).sort((a,b)=>b.created_at.localeCompare(a.created_at))
 return rest('operation_logs',`select=id,space_id,release_id,actor_id,title,details,created_at&space_id=eq.${encodeURIComponent(spaceId)}&order=created_at.desc&limit=100`)
}
export async function addOperationLog(spaceId, releaseId, values){
 ensureMember()
 const title=String(values.title||'').trim(),details=String(values.details||'').trim()
 if(title.length<2||title.length>180||details.length>5000)throw new Error('Enter a title (2–180 characters) and details of at most 5000 characters.')
 if(!releaseId)throw new Error('A released version is required to record operations.')
 if(!live){
  const d=readDemo(),s=d.spaces.find(s=>s.id===spaceId)
  if(!s || !d.releases.some(r=>r.id===releaseId&&r.space_id===spaceId))throw new Error('The release does not belong to this Space.')
  const log={id:id(),space_id:spaceId,release_id:releaseId,actor_id:d.user.id,title,details,created_at:now()}
  d.operation_logs.unshift(log);saveDemo();return log
 }
 const rows=await rest('operation_logs','select=*',{method:'POST',prefer:'return=representation',body:{space_id:spaceId,release_id:releaseId,actor_id:user.id,title,details}})
 return rows[0]
}
export function resetDemo(){demo=seed();saveDemo()}
