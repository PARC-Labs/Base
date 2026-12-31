import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'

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
