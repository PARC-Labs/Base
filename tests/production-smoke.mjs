import assert from 'node:assert/strict'

// Read-only monitoring: no real addresses, registrations, or privileged keys.
const site='https://parc-labs.github.io/Base/'
const edge='https://niotfttsjntivmpizrnc.supabase.co/functions/v1/base-public-form'
async function get(url,{retries=0}={}){
 let status
 for(let attempt=0;attempt<=retries;attempt++){
  // Pages may briefly serve a cached 404 immediately after a new deployment.
  const suffix=attempt?(url.includes('?')?'&':'?')+'check='+Date.now():''
  const response=await fetch(url+suffix,{
   signal:AbortSignal.timeout(15_000),
   cache:'no-store',headers:{'cache-control':'no-cache'}
  })
  status=response.status
  if(response.ok)return response.text()
  if(attempt<retries)await new Promise(resolve=>setTimeout(resolve,1500))
 }
 assert.equal(status,200,url+' returned HTTP '+status)
}
const html=await get(site)
assert.match(html,/<div id="app"/,'Base HTML entrypoint missing')
const js=await get(site+'src/store.js')
assert.match(js,/\/functions\/v1\/base-public-form/,'Published client is not using the guarded endpoint')
const response=await fetch(edge,{
 method:'POST',headers:{origin:'https://parc-labs.github.io','content-type':'application/json'},
 body:JSON.stringify({kind:'signup',email:'invalid-email',consent:true}),
 signal:AbortSignal.timeout(15_000)
})
assert.equal(response.status,400,'Edge endpoint did not reject malformed submission; HTTP '+response.status)
assert.equal(response.headers.get('access-control-allow-origin'),'https://parc-labs.github.io')
console.log('Base site, deployed client and public Edge validation are healthy.')


const manifest=JSON.parse(await get(site+'protocol/manifest.json',{retries:5}))
assert.equal(manifest.format,'org.base.space')
assert.equal(manifest.version,1)
assert.equal(manifest.capabilities.public_read,true)
const readApi='https://niotfttsjntivmpizrnc.supabase.co/functions/v1/base-public-space'
for(const [query,expected] of [['?id=invalid',400],['?id=00000000-0000-4000-8000-000000000001',404]]){
 const result=await fetch(readApi+query,{signal:AbortSignal.timeout(15_000)})
 assert.equal(result.status,expected,'Public Space endpoint returned HTTP '+result.status)
 assert.equal(result.headers.get('access-control-allow-origin'),'*')
}
console.log('Base protocol manifest and public read endpoint are healthy.')
