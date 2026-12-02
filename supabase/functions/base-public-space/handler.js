// Public, read-only Base Space Interchange endpoint.
// Uses ONLY the public project key and the anonymous PostgREST RLS context.
// A private Space returns the same 404 as an unknown identifier.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_MATERIALS=200
const MAX_OUTPUT_BYTES=1_500_000

function jsonResponse(status,data,{cache=false}={}){
 return new Response(JSON.stringify(data),{status,headers:{
  'Content-Type':'application/json; charset=utf-8',
  'X-Content-Type-Options':'nosniff',
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Methods':'GET, OPTIONS',
  'Cache-Control':cache?'public, max-age=60, stale-while-revalidate=300':'no-store'
 }})
}
export function createPublicSpaceHandler({
 baseUrl,publicKey,fetchImpl=fetch,
 instanceUrl='https://parc-labs.github.io/Base/'
}={}){
 const origin=baseUrl?baseUrl.replace(/\/$/,''):''
 const headers=publicKey?{apikey:publicKey,...(publicKey.startsWith('eyJ')?
  {Authorization:'Bearer '+publicKey}:{})}:{}
 async function rows(table,parameters){
  const url=new URL(origin+'/rest/v1/'+table)
  for(const [key,value] of Object.entries(parameters))url.searchParams.set(key,value)
  const reply=await fetchImpl(url.toString(),{
   headers,signal:AbortSignal.timeout(8000)
  })
  if(!reply.ok)throw new Error('Upstream query failed')
  const data=await reply.json()
  if(!Array.isArray(data))throw new Error('Unexpected upstream response')
  return data
 }
 return async request=>{
  if(request.method==='OPTIONS')return jsonResponse(200,{ok:true})
  if(request.method!=='GET')return jsonResponse(405,{error:'Method not allowed.'})
  if(!baseUrl||!publicKey)return jsonResponse(503,{error:'Public Space access is temporarily unavailable.'})
  let id
  try{id=new URL(request.url).searchParams.get('id')}catch{}
  if(!id||!UUID.test(id))return jsonResponse(400,{error:'A valid Space ID is required.'})
  try{
   // Query public visibility server-side as well as relying on Space RLS.
   const spaces=await rows('spaces',{
    select:'id,title,summary,cover_url,updated_at',
    id:'eq.'+id,visibility:'eq.public',limit:'1'
   })
   if(!spaces.length)return jsonResponse(404,{error:'Space not found.'})
   const space=spaces[0]
   const materials=await rows('materials',{
    select:'type,title,url,body,storage_path',
    space_id:'eq.'+id,order:'position.asc',limit:String(MAX_MATERIALS+1)
   })
   if(materials.length>MAX_MATERIALS)
    return jsonResponse(413,{error:'Space is too large for Interchange v1.'})
   if(materials.some(m=>m.type==='file'||m.storage_path))
    return jsonResponse(409,{error:'This Space contains native files and requires a future asset bundle format.'})
   const portable={
    format:'org.base.space',version:1,
    exported_at:new Date().toISOString(),
    origin:{instance:instanceUrl,space_id:space.id},
    space:{title:space.title,summary:space.summary||'',cover_url:space.cover_url||null},
    materials:materials.map(m=>({
     type:m.type,title:m.title,url:m.url||null,body:m.body||null
    }))
   }
   if(new TextEncoder().encode(JSON.stringify(portable)).length>MAX_OUTPUT_BYTES)
    return jsonResponse(413,{error:'Space is too large for Interchange v1.'})
   return jsonResponse(200,portable,{cache:true})
  }catch{
   // Never forward database or internal diagnostic details to public callers.
   return jsonResponse(503,{error:'Unable to retrieve this Space right now.'})
  }
 }
}
