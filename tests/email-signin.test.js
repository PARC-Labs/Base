import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'

test('email returns are scoped to one verified callback and canonical internal routes',()=>{
 const source=`
 import assert from 'node:assert/strict'
 import {webcrypto} from 'node:crypto'
 if(!globalThis.crypto)globalThis.crypto=webcrypto
 const base='https://example.test/Base/'
 const space='space/'+crypto.randomUUID(),material=space+'/material/'+crypto.randomUUID()
 const key='base_v1_signin_return',storage=new Map()
 globalThis.localStorage={
  getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)
 }
 globalThis.history={replaceState:(_,title,url)=>{globalThis.location=new URL(url,location)}}
 let redirect,mode
 globalThis.fetch=async(url,opts)=>{
  if(url.includes('/auth/v1/otp?')){
   redirect=new URL(url).searchParams.get('redirect_to')
   assert.equal(JSON.parse(opts.body).email,'guest@example.test')
   assert.ok(!decodeURIComponent(url).includes(space))
   return new Response('{}',{status:mode==='send-error'?400:200})
  }
  if(url.endsWith('/auth/v1/user')){
   assert.equal(opts.headers.Authorization,'Bearer fresh')
   return Response.json({id:'verified',email:mode==='wrong'?'other@example.test':'Guest@Example.test'},
    {status:mode==='rejected'?401:200})
  }
  assert.ok(url.includes('/rest/v1/memberships?'))
  return Response.json([{status:'active'}])
 }
 for(mode of ['space','material','wrong','expired','future','tampered','error','rejected','missing','duplicate','ordinary','send-error']){
  storage.clear()
  globalThis.location=new URL(base+'#signin')
  const db=await import('./src/store.js?return='+mode)
  const path=mode==='space'?space:material
  const send=()=>db.signIn(' Guest@Example.test ',path)
  if(mode==='send-error'){await assert.rejects(send());assert.ok(!storage.has(key));continue}
  await send()
  const callback=new URL(redirect)
  assert.equal(callback.origin+callback.pathname,base)
  assert.equal(callback.hash,'')
  assert.deepEqual([...callback.searchParams.keys()],['signin_nonce'])
  const entry=JSON.parse(storage.get(key))
  assert.equal(entry.nonce,callback.searchParams.get('signin_nonce'))
  assert.doesNotMatch(storage.get(key),/guest|example/i)
  if(mode==='expired')entry.created-=3600000
  if(mode==='future')entry.created+=3600000
  if(mode==='tampered')entry.path='//evil.test/'+space
  storage.set(key,JSON.stringify(entry))
  if(mode==='duplicate')callback.searchParams.append('signin_nonce',entry.nonce)
  if(mode==='ordinary'){await db.signIn('guest@example.test');assert.equal(redirect,base)}
  callback.hash=mode==='error'?'error=expired':mode==='missing'?'access_token=fresh':'access_token=fresh&refresh_token=refresh'
  globalThis.location=new URL(callback)
  await db.init()
  assert.equal(location.href,base+'#'+(['space','material'].includes(mode)?path:'signin'))
  assert.ok(!storage.has(key))
  globalThis.location=new URL(redirect+'#access_token=fresh&refresh_token=refresh')
  await db.init()
  assert.equal(location.href,base+'#signin')
 }
 `
 const result=spawnSync(process.execPath,['--input-type=module','--eval',source],{encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}})
 assert.equal(result.status,0,result.stderr)
})

test('live email-link sign-in creates only a pending identity unless preapproved',()=>{
 const source = [
  "globalThis.location={origin:'https://parc-labs.github.io',pathname:'/Base/',hash:''};",
  "let request;",
  "globalThis.fetch=async(url,options)=>{request={url,options};return {ok:true,text:async()=>JSON.stringify({})}};",
  "const db=await import('./src/store.js');",
  "await db.signIn('  Researcher@Example.COM  ');",
  "const body=JSON.parse(request.options.body);",
  "if(body.email!=='researcher@example.com'||body.create_user!==true)throw Error('Invalid sign in payload');",
  "if(new URL(request.url).searchParams.get('redirect_to')!=='https://parc-labs.github.io/Base/')throw Error('Invalid redirect URL');",
  "if(!request.options.headers.apikey)throw Error('Missing public key');",
  "if(request.options.headers.Authorization)throw Error('Incorrect publishable key in Bearer header');"
 ].join('\n')
 const result=spawnSync(process.execPath,['--input-type=module','--eval',source],{cwd:process.cwd(),encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}})
 assert.equal(result.status,0,result.stderr)
})

test('expired-link messages do not swallow an auth error silently',()=>{
 const source=[
  "globalThis.location={origin:'https://parc-labs.github.io',pathname:'/Base/',hash:'#error=access_denied&error_description=Link%20expired'};",
  "globalThis.history={replaceState:(...args)=>{globalThis.location.hash='#signin'}};",
  "globalThis.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};",
  "const db=await import('./src/store.js');",
  "await db.init();",
  "if(db.authErrorMessage()!=='Link expired')throw Error('Lost error message');",
  "if(globalThis.location.hash!=='#signin')throw Error('Missing recovery route');"
 ].join('\n')
 const result=spawnSync(process.execPath,['--input-type=module','--eval',source],{cwd:process.cwd(),encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}})
 assert.equal(result.status,0,result.stderr)
})

test('incomplete email callbacks recover without replacing a stored session',()=>{
 const source=[
  "import assert from 'node:assert/strict';",
  "const generic='Email sign-in link is invalid or expired. Please request another one.';",
  "const stored=JSON.stringify({access_token:'old',refresh_token:'stored'});",
  "globalThis.localStorage={getItem:()=>stored,setItem:()=>assert.fail('Unexpected session write'),removeItem:()=>assert.fail('Unexpected session removal')};",
  "globalThis.fetch=async(url,options)=>{assert.equal(options.headers.Authorization,'Bearer old');return {ok:true,text:async()=>JSON.stringify(url.endsWith('/auth/v1/user')?{id:'existing'}:[{status:'active'}])}};",
  "for(const [hash,expected] of [",
  " ['#access_token=partial',generic],",
  " ['#refresh_token=partial',generic],",
  " ['#access_token=&refresh_token=partial',generic],",
  " ['#access_token=partial&refresh_token=',generic],",
  " ['#access_token=&refresh_token=',generic],",
  " ['#access_token=%20%09&refresh_token=new',generic],",
  " ['#access_token=new&refresh_token=+++',generic],",
  " ['#access_token=new&refresh_token=new&expires_at=1',generic],",
  " ['#access_token=new&refresh_token=new&expires_in=0',generic],",
  " ['#access_token=new&refresh_token=new&expires_in=-1',generic],",
  " ['#error=access_denied&error_description=Link%20expired&access_token=new&refresh_token=new','Link expired']",
  "]){",
  " globalThis.location={pathname:'/Base/',search:'?from=email',hash};",
  " const routes=[];globalThis.history={replaceState:(_,title,url)=>routes.push(url)};",
  " const db=await import('./src/store.js?case='+encodeURIComponent(hash));",
  " await db.init();assert.deepEqual(routes,['/Base/?from=email#signin']);",
  " assert.equal(db.authErrorMessage(),expected);assert.equal(db.me().user?.id,'existing');",
  "}"
 ].join('\n')
 const result=spawnSync(process.execPath,['--input-type=module','--eval',source],{cwd:process.cwd(),encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}})
 assert.equal(result.status,0,result.stderr)
})

test('complete callbacks validate before replacing a stored session',()=>{
 const source=`
 import assert from 'node:assert/strict'
 for(const mode of ['rejected','empty','valid','signed-out']){
  const old=JSON.stringify({access_token:'old',refresh_token:'stored'})
  let stored=mode==='empty'?null:old
  const events=[]
  globalThis.location={pathname:'/Base/',search:'?from=email',hash:'#access_token=new&refresh_token=fresh&expires_in=3600'}
  globalThis.history={replaceState:(_,title,url)=>events.push(url)}
  globalThis.localStorage={
   getItem:()=>{events.push('read');return stored},
   setItem:(_,value)=>{events.push('write');stored=value},
   removeItem:()=>{events.push('remove');stored=null}
  }
  globalThis.fetch=async(url,options)=>{
   const token=options.headers.Authorization
   const lookup=url.endsWith('/auth/v1/user')
   events.push((lookup?'user ':'membership ')+token)
   if(mode==='signed-out')stored=null
   const rejected=token==='Bearer new'&&(mode==='rejected'||mode==='empty')
   return {ok:!rejected,status:rejected?401:200,text:async()=>JSON.stringify(rejected?{message:'Invalid JWT'}:lookup?{id:token}:[{status:'active'}])}
  }
  const db=await import('./src/store.js?callback='+mode)
  await db.init()
  assert.equal(events[0],'/Base/?from=email#signin')
  const expected=['user Bearer new']
  if(mode==='valid')expected.push('write','membership Bearer new')
  if(mode==='rejected')expected.push('user Bearer old','membership Bearer old')
  assert.deepEqual(events.slice(1).filter(event=>event!=='read'),expected)
  if(mode==='valid')assert.equal(JSON.parse(stored).refresh_token,'fresh')
  else assert.equal(stored,mode==='rejected'?old:null)
  assert.equal(db.me().user?.id,mode==='valid'?'Bearer new':mode==='rejected'?'Bearer old':undefined)
  if(mode==='rejected'||mode==='empty')assert.match(db.authErrorMessage(),/request another/i)
  if(mode==='valid')assert.equal(db.authErrorMessage(),'')
 }
 `
 const result=spawnSync(process.execPath,['--input-type=module','--eval',source],{cwd:process.cwd(),encoding:'utf8',env:{...process.env,BASE_PREVIEW_TEST:'0'}})
 assert.equal(result.status,0,result.stderr)
})
