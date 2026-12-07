import * as db from './store.js'
import {config} from './config.js'
import {mediaTitle} from './media.js'
import {MAX_PORTABLE_BYTES} from './portable.js'
import {escapeHtml as e,safeUrl,shortDate} from './utils.js'

const root=document.getElementById('app')
const appState={view:'grid',search:'',materialSearch:'',mobileNav:false,loading:false}
const wordmark='<span class="wordmark">BASE</span>'
const icon={arrow:'↗',fork:'⑂',add:'＋',close:'×',search:'⌕'}
const nav=[['explore','EXPLORE'],['mine','MY SPACES'],['about','ABOUT']]
let renderSequence=0
const route=()=>location.hash.replace(/^#/,'')||(db.isLive?'intro':'explore')
const uuidSource='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const spaceRoutePattern=new RegExp('^space/('+uuidSource+')(?:/material/('+uuidSource+'))?
function go(path){if(route()===path)render();else location.hash='#'+path;scrollTo({top:0,behavior:'instant'})}
function toast(message){const old=document.querySelector('.toast');old?.remove();const node=document.createElement('div');node.className='toast';node.role='status';node.textContent=message;document.body.append(node);setTimeout(()=>node.remove(),4500)}
function navHtml(current){return nav.map(([key,title])=>`<a class="nav-link ${current===key?'active':''}" href="#${key}">${title}</a>`).join('')}
function liveAccessHref(){
 const params=new URLSearchParams(location.search)
 params.delete('preview')
 return location.pathname+(params.toString()?'?'+params.toString():'')+'#early-access'
}
function previewHref(){
 const params=new URLSearchParams(location.search)
 params.set('preview','1')
 return location.pathname+'?'+params.toString()+'#explore'
}
function shell(main,current){
 const {user,demo}=db.me()
 const accessTarget=demo?liveAccessHref():'#early-access'
 const content=demo?main.replaceAll('href="#early-access"',`href="${accessTarget}"`):main
 return `<div class="frame"><header class="site-header"><a href="#intro" aria-label="Base home">${wordmark}</a><a class="header-access text-btn" href="${user?'#mine':accessTarget}">${user?'MY SPACES':'EARLY ACCESS'}</a></header><main class="page">${demo?`<div class="banner"><span>LOCAL PREVIEW · CHANGES STAY IN THIS BROWSER</span><a class="text-btn" href="${accessTarget}">EXIT PREVIEW / EARLY ACCESS ↗</a><button class="text-btn" data-action="reset-demo">RESET</button></div>`:''}${content}</main><footer class="site-footer" aria-label="Site navigation">${navHtml(current)}<a href="#apply">MEMBERSHIP</a><a href="${accessTarget}">EARLY ACCESS</a>${user?'<a href="#signin">ACCOUNT</a>':'<a href="#signin">SIGN IN</a>'}</footer></div>`
}
function introPage(){
 return shell(`<article class="intro-page">
  <p class="micro">BASE / FOUNDING ACCESS</p>
  <h1>An independent workspace for research and experimental practice.</h1>
  <div class="intro-copy">
   <p>Collect notes, images, PDFs and links in Spaces. Connect related work, collaborate and record versioned releases.</p>
   <p>The founding trial is open to a small group working on existing creative or research projects. Participation is free; feedback is part of the trial.</p>
   <div class="intro-actions"><a class="text-btn" href="#example">VIEW EXAMPLE SPACE ↗</a><a class="text-btn" href="${previewHref()}">TRY INTERACTIVE PREVIEW ↗</a><a class="text-btn" href="#early-access">REGISTER INTEREST ↗</a></div>
  </div>
 </article>`,'intro')
}
function examplePage(){
 const sample=[
  {type:'image',title:'Observation system',url:'assets/study-3.svg',body:'Illustrative sensing diagram.'},
  {type:'note',title:'Working observations',body:'Develop reproducible instrument designs with transparent calibrations and public records of uncertainty.'},
  {type:'note',title:'Research question',body:'How can field observations remain understandable across a changing team?'}
 ]
 return shell(`<section class="example-page">
  <div class="example-marker"><span class="micro">SAMPLE SPACE / ILLUSTRATIVE CONTENT</span><a class="text-btn" href="#early-access">REGISTER INTEREST ↗</a></div>
  <section class="space-hero"><h1 class="space-title">Marine Instruments</h1><p class="space-summary">A study of low-cost sensing, open ocean instrumentation and situated observation.</p><div class="space-meta"><span>EXAMPLE / NOT A PUBLISHED MEMBER PROJECT</span><span>3 MATERIALS</span></div></section>
  <div class="tabbar"><span class="micro">GRID</span><span class="micro">DOCUMENT</span><span class="micro">BUILD</span><span class="micro">OPERATE</span></div>
  <div class="materials">${sample.map(m=>materialHtml(m,'grid',false)).join('')}</div>
  <div class="example-end"><p>Members can connect Spaces, collaborate and save immutable releases. This is an illustrative, read-only example.</p><a class="text-btn" href="${previewHref()}">TRY INTERACTIVE PREVIEW ↗</a> <a class="text-btn" href="#early-access">REGISTER INTEREST ↗</a></div>
 </section>`,'example')
}
const card=s=>`<a class="space-card" href="#space/${e(s.id)}">${s.cover_url&&safeUrl(s.cover_url)?`<img class="card-cover" src="${e(safeUrl(s.cover_url))}" alt="" loading="lazy">`:''}<span class="card-name">${e(s.title)}</span></a>`
function displaySpaces(spaces){
 const withImages=spaces.some(s=>s.cover_url&&safeUrl(s.cover_url))
 return `<div id="cards">${spaces.length?`<div class="${withImages?'space-grid':'space-index'}">${spaces.map(card).join('')}</div>` :'<p class="minimal-empty">No published Spaces yet. <a href="#example">View an illustrative example ↗</a></p>'}</div>`
}
async function explore(){
 const spaces=await db.listSpaces('explore')
 const filtered=spaces.filter(s=>(s.title+' '+s.summary).toLowerCase().includes(appState.search.toLowerCase()))
 return shell(`<section class="collection-page"><div class="collection-head"><h1>EXPLORE</h1><span class="micro">${String(spaces.length).padStart(2,'0')}</span></div>${spaces.length>4?`<label class="collection-search"><span class="visually-hidden">Search Spaces</span><input id="space-search" type="search" value="${e(appState.search)}" placeholder="SEARCH" aria-label="Search public Spaces"></label>`:''}${displaySpaces(filtered)}</section>`,'explore')
}
async function mine(){
 const {member,user}=db.me()
 if(!user)return signInPage()
 if(!member)return shell('<section class="form-layout"><h1 class="screen-label">MEMBERSHIP PENDING</h1><p class="notice">Access requires approval. If you have been invited, refresh your membership status.</p><div class="form-actions"><button class="text-btn" data-action="check-membership">CHECK STATUS ↗</button><a class="text-btn" href="#apply">MEMBERSHIP ↗</a></div></section>','mine')
 const spaces=await db.listSpaces('mine')
 return shell(`<section class="collection-page"><div class="collection-head"><h1>MY SPACES</h1><div class="form-actions"><button class="text-btn" data-action="import-space">IMPORT JSON ↑</button><button class="text-btn" data-action="restore-backup">RESTORE BACKUP ↑</button><a href="#new" class="text-btn">+ NEW SPACE</a></div></div>${spaces.length?displaySpaces(spaces):'<div class="space-start"><p>No Spaces yet. Create a private Space for the project you are working on.</p><a class="text-btn" href="#new">+ NEW SPACE</a></div>'}</section>`,'mine')
}
function materialHtml(m,mode,edit=false,index=0,total=0,context={}){
 const searchText=[m.title,m.body,m.type,m.url].filter(Boolean).join(' ').toLowerCase()
 const hidden=appState.materialSearch&&!searchText.includes(appState.materialSearch)?' hidden':''
 const selected=!!m.id&&context.focusId===m.id
 const anchor=m.id?` id="material-${e(m.id)}" tabindex="-1"`:''
 const focusClass=selected?' material-focused':''
 const searchAttr=`${anchor} data-material-search="${e(searchText)}"${hidden}`
 const url=safeUrl(m.asset_url||m.url)
 const image=m.type==='image'&&url, file=m.type==='file'
 const body=m.body?`<p>${e(m.body)}</p>`:''
 const linkLabel=file?'PDF ↗':m.type==='image'?'VIEW ↗':'SOURCE ↗'
 const link=url?`<a class="source-link" href="${e(url)}" target="_blank" rel="noopener noreferrer">${linkLabel}</a>`:''
 const missing=file&&!url?'<p class="micro">FILE UNAVAILABLE</p>':''
 const editAction=edit?`<button class="text-btn small-link" data-action="edit-material" data-id="${e(m.id)}">EDIT</button>`:''
 const remove=edit?`<button class="text-btn small-link" data-action="remove-material" data-id="${e(m.id)}">REMOVE</button>`:''
 const canMove=edit&&total>1&&!appState.materialSearch
 const moveControls=canMove?`<span class="material-move-controls"><button class="text-btn small-link" data-action="move-material" data-id="${e(m.id)}" data-direction="up" aria-label="Move ${e(m.title)} up" ${index===0?'disabled':''}>UP ↑</button><button class="text-btn small-link" data-action="move-material" data-id="${e(m.id)}" data-direction="down" aria-label="Move ${e(m.title)} down" ${index===total-1?'disabled':''}>DOWN ↓</button></span>`:''
 const share=context.share&&m.id?`<button class="text-btn small-link" data-action="copy-material-link" data-id="${e(m.id)}">LINK</button>`:''
 const reference=context.reference&&m.id?`<button class="text-btn small-link" data-action="reference-material" data-id="${e(m.id)}">REFERENCE ↗</button>`:''
 const controls=edit||share||reference?`<div class="material-controls">${moveControls}${share}${reference}${editAction}${remove}</div>`:''
 if(mode==='doc')return `<article class="doc-item${focusClass}"${searchAttr}>${image?`<img src="${e(url)}" loading="lazy" alt="${e(m.title||'Image')}">`:''}<h3>${e(m.title||'Untitled')}</h3>${body}${link}${missing}${controls}</article>`
 return `<article class="material${focusClass}"${searchAttr}>${image?`<img src="${e(url)}" loading="lazy" alt="${e(m.title||'Image')}">`:''}<div class="material-copy"><h3>${e(m.title||'Untitled')}</h3>${body}${link}${missing}${controls}</div></article>`
}
function connectedSpacesHtml(links,editable){
 const outgoing=links.outgoing||[],incoming=links.incoming||[]
 if(!outgoing.length&&!incoming.length&&!editable)return ''
 const items=(list,canRemove)=>list.map(l=>`<div class="connected-item"><div><a href="#space/${e(l.related.id)}" class="connected-title">${e(l.related.title)} ↗</a>${l.note?`<p class="connected-note">${e(l.note)}</p>`:''}</div>${editable&&canRemove?`<button class="text-btn small-link" data-action="disconnect-space" data-id="${e(l.id)}">REMOVE</button>`:''}</div>`).join('')
 return `<section class="connected-spaces"><div class="section-head"><h2>CONNECTIONS</h2>${editable?'<button class="text-btn" data-action="connect-space">+ CONNECT</button>':''}</div>${outgoing.length?items(outgoing,true):''}${incoming.length?`<p class="micro connection-heading">REFERENCED BY</p>${items(incoming,false)}`:''}</section>`
}
function buildView(space,editable,context={}){
 return `<div class="system-view">${[['COMPONENTS','component'],['PROCEDURES','procedure']].map(([label,kind])=>{
  const items=space.materials.filter(m=>m.type===kind)
  return `<section class="system-group"><div class="section-head"><h3>${label}</h3>${editable?`<button class="text-btn" data-action="add-${kind}">+ ADD</button>`:''}</div>${items.map(m=>`<article class="system-entry${context.focusId===m.id?' material-focused':''}" id="material-${e(m.id)}" tabindex="-1"><h4>${e(m.title)}</h4><p>${e(m.body||'')}</p><div class="material-controls"><button class="text-btn small-link" data-action="copy-material-link" data-id="${e(m.id)}">LINK</button>${context.reference?`<button class="text-btn small-link" data-action="reference-material" data-id="${e(m.id)}">REFERENCE ↗</button>`:''}${editable?`<button class="text-btn small-link" data-action="edit-material" data-id="${e(m.id)}">EDIT</button><button class="text-btn small-link" data-action="remove-material" data-id="${e(m.id)}">REMOVE</button>`:''}</div></article>`).join('')}</section>`
 }).join('')}</div>`
}
function operationView(logs,releases,editable){
 const latest=releases[0]
 return `<div class="system-view"><div class="section-head"><h3>ACTIVITY</h3>${latest&&editable?'<button class="text-btn" data-action="record-activity">+ RECORD</button>':''}</div>${logs.map(log=>`<article class="system-entry"><p class="micro">${shortDate(log.created_at)}</p><h4>${e(log.title)}</h4>${log.details?`<p>${e(log.details)}</p>`:''}</article>`).join('')}${!latest&&editable?'<p class="micro">Create a release to record activity.</p>':''}</div>`
}
async function spacePage(spaceId,focusId=null){
 const s=await db.getSpace(spaceId)
 if(!s)return shell('<section class="form-layout"><h1 class="screen-label">SPACE UNAVAILABLE</h1><a href="#explore">EXPLORE ↗</a></section>','space')
 const {member,user}=db.me()
 const owner=!!member&&!!user&&s.owner_id===user.id,editable=!!member&&s.can_edit
 const context={focusId,share:true,reference:!!member&&s.visibility==='public'}
 const [connections,releases,collaborators]=await Promise.all([db.listSpaceConnections(s.id),db.listReleases(s.id),owner?db.listCollaborators(s.id):[]])
 const logs=appState.view==='operate'?await db.listOperationLogs(s.id):[]
 const matching=s.materials.filter(m=>[m.title,m.body,m.type,m.url].filter(Boolean).join(' ').toLowerCase().includes(appState.materialSearch))
 const materialView=`<div class="material-searchbar" ${s.materials.length>6?'':'hidden'}><label for="material-search" class="visually-hidden">Search materials</label><input id="material-search" type="search" placeholder="SEARCH MATERIAL" value="${e(appState.materialSearch)}" aria-label="Search material in this Space"><span class="micro" id="material-search-count">${matching.length} / ${s.materials.length}</span></div><div class="${appState.view==='grid'?'materials':'document-view'}" ${editable?'data-media-dropzone="true"':''}>${s.materials.length?s.materials.map((m,i)=>materialHtml(m,appState.view,editable,i,s.materials.length,context)).join(''):editable?'<div class="space-start"><p>Start with a note, source or file from your project.</p><div class="space-start-actions"><button class="text-btn" data-action="add-material" data-kind="note">+ NOTE</button><button class="text-btn" data-action="add-material" data-kind="link">+ LINK</button><button class="text-btn" data-action="upload-media">+ UPLOAD</button></div></div>':'<p class="micro">No materials in this Space yet.</p>'}</div><p class="micro material-no-results" id="material-no-results" ${!appState.materialSearch||matching.length?'hidden':''}>No matching material.</p>`
 const body=appState.view==='build'?buildView(s,editable,context):appState.view==='operate'?operationView(logs,releases,editable):materialView
 const hasSide=owner||releases.length>0
 const publicJsonUrl=db.isLive&&s.visibility==='public'&&!s.materials.some(m=>m.storage_path)?db.publicSpaceDocumentUrl(s.id):null
 return shell(`<section class="space-hero"><h1 class="space-title">${e(s.title)}</h1>${s.summary?`<p class="space-summary">${e(s.summary)}</p>`:''}<div class="space-meta"><span>${e(s.visibility.toUpperCase())}</span><span>${s.materials.length} MATERIAL${s.materials.length===1?'':'S'}</span>${s.parent_release_id?'<span>FORK</span>':''}</div></section><nav class="tabbar" aria-label="Space views"><button class="tab ${appState.view==='grid'?'active':''}" data-action="view" data-view="grid">GRID</button><button class="tab ${appState.view==='doc'?'active':''}" data-action="view" data-view="doc">DOCUMENT</button><button class="tab ${appState.view==='build'?'active':''}" data-action="view" data-view="build">BUILD</button><button class="tab ${appState.view==='operate'?'active':''}" data-action="view" data-view="operate">OPERATE</button><span class="spacer"></span>${editable?'<button class="text-btn" data-action="upload-media">+ UPLOAD</button><button class="text-btn" data-action="add-material">+ ADD</button>':''}${publicJsonUrl?`<a class="text-btn" href="${e(publicJsonUrl)}" target="_blank" rel="noopener noreferrer">OPEN JSON ↗</a>`:''}<button class="text-btn" data-action="export-space">EXPORT JSON ↓</button>${editable?'<button class="text-btn" data-action="backup-space">BACKUP ZIP ↓</button>':''}<button class="text-btn" data-action="copy-link">SHARE ↗</button></nav><div class="split ${hasSide?'':'split-full'}"><section>${body}${connectedSpacesHtml(connections,editable)}</section>${hasSide?`<aside class="aside"><div class="space-actions">${owner?'<button class="text-btn" data-action="edit-space">EDIT</button><button class="text-btn" data-action="invite">INVITE</button>':''}</div>${owner?`<div class="releases"><div class="section-head"><h3>COLLABORATORS</h3></div>${collaborators.length?collaborators.map(c=>`<div class="release-row"><span>${e(c.email)}</span><button class="text-btn small-link" data-action="revoke-collaborator" data-email="${e(c.email)}">REVOKE</button></div>`).join(''):'<p class="micro">No collaborators yet.</p>'}</div>`:''}${owner||releases.length?`<div class="releases"><div class="section-head"><h3>RELEASES</h3>${owner?'<button class="text-btn" data-action="release">+ RELEASE</button>':''}</div>${releases.map(r=>`<div class="release-row"><span>v${e(r.version)} · ${shortDate(r.created_at)}</span>${s.visibility==='public'&&member?`<button class="text-btn" data-action="fork" data-release="${e(r.id)}">FORK ↗</button>`:''}</div>`).join('')}</div>`:''}</aside>`:''}</div>`,'space')
}
function newPage(){
 const {member}=db.me()
 if(!member)return shell('<section class="form-layout"><h1 class="screen-label">MEMBERSHIP REQUIRED</h1><a href="#signin">SIGN IN ↗</a></section>','new')
 return shell(`<section class="form-layout"><h1 class="screen-label">NEW SPACE</h1><form data-form="new"><div class="field"><label for="title">TITLE</label><input id="title" name="title" placeholder="Untitled" minlength="2" maxlength="140" required></div><div class="field"><label for="summary">DESCRIPTION (OPTIONAL)</label><textarea id="summary" name="summary" maxlength="2000"></textarea></div><div class="field"><label for="visibility">VISIBILITY</label><select name="visibility" id="visibility"><option value="private">Private</option><option value="public">Public</option></select></div><div class="form-actions"><button class="btn" type="submit">CREATE ↗</button><a href="#mine" class="btn ghost">CANCEL</a></div><p class="notice" data-form-status role="status"></p></form></section>`,'new')
}
function aboutPage(){
 return shell('<article class="utility-document"><h1>ABOUT</h1><div class="utility-copy"><p>Base is an independent workspace for research and experimental practice.</p><p>Build connected Spaces from notes, images, PDFs and sources. Work with collaborators and release versions of a developing project.</p><p><a class="text-btn" href="#example">VIEW EXAMPLE SPACE ↗</a></p><p><a class="text-btn" href="#early-access">FOUNDING ACCESS ↗</a></p><p><a class="text-btn" href="protocol/manifest.json" target="_blank" rel="noopener noreferrer">SPACE INTERCHANGE SPECIFICATION ↗</a></p></div></article>','about')
}
function applyPage(){
 const email=config.applicationsEmail,valid=email&&!email.endsWith('example.org')
 return shell(`<article class="utility-document"><h1>MEMBERSHIP</h1><div class="utility-copy"><p>Founding access is by invitation.</p><p><a class="text-btn" href="#early-access">REGISTER INTEREST ↗</a></p>${valid?`<p><a class="text-btn" href="mailto:${e(email)}?subject=Base%20%E2%80%94%20Membership%20enquiry">ENQUIRE ↗</a></p>`:''}</div></article>`,'apply')
}
function earlyAccessPage(){
 return shell(`<article class="utility-document early-access-page"><h1>EARLY ACCESS</h1><div class="utility-copy"><p>Base is a workspace for collecting research and developing connected projects.</p><p>Founding access is for practitioners willing to test Base on a project in progress and share feedback. Participation is free; places are reviewed individually.</p><p><a class="text-btn" href="#example">VIEW EXAMPLE SPACE ↗</a></p><form data-form="early-access"><div class="field"><label for="early-email">EMAIL ADDRESS</label><input id="early-email" name="email" type="email" autocomplete="email" inputmode="email" required maxlength="254" placeholder="you@example.com"></div><div class="field"><label for="early-practice">PRACTICE (OPTIONAL)</label><select name="practice" id="early-practice"><option value="unspecified">—</option><option value="artist">Art</option><option value="designer">Design</option><option value="architect">Architecture</option><option value="researcher">Research</option><option value="technologist">Technology</option><option value="maker">Making</option><option value="student">Student</option><option value="enthusiast">Independent interest</option><option value="other">Other</option></select></div><div class="field"><label for="early-use">WHAT WOULD YOU USE BASE FOR? (OPTIONAL)</label><textarea id="early-use" name="intendedUse" maxlength="280" rows="2"></textarea></div><div class="form-trap" aria-hidden="true"><label>Website <input name="website" type="text" tabindex="-1" autocomplete="off"></label></div><label class="early-consent" for="early-consent"><input id="early-consent" name="consent" type="checkbox" required><span>I agree to receive Base early-access invitations and occasional product updates by email. I can withdraw at any time.</span></label><div class="form-actions"><button class="text-btn" type="submit">REGISTER INTEREST ↗</button></div><p class="notice" data-form-status role="status" aria-live="polite"></p></form><p class="early-small">No account is created. <a href="#privacy">PRIVACY ↗</a></p></div></article>`,'early-access')
}
function privacyPage(){
 return shell(`<article class="utility-document privacy-page"><h1>PRIVACY</h1><div class="utility-copy"><p>Base collects your email address, any optional practice and project information you provide, the registration source and your consent timestamp.</p><p>We use this information only to manage early-access interest, invitations and related Base updates. Registrations do not create user accounts. The information is held in our Supabase database and is not publicly accessible or sold to advertisers.</p><p>We retain registrations while early access is being organised and review records that are no longer needed. You can request access, correction or withdrawal below. We verify ownership of an address before disclosing or changing its registration.</p><form data-form="privacy-request"><div class="field"><label for="privacy-email">EMAIL ADDRESS</label><input id="privacy-email" name="email" type="email" autocomplete="email" inputmode="email" required maxlength="254"></div><div class="field"><label for="privacy-type">REQUEST</label><select name="requestType" id="privacy-type" required><option value="withdraw">Withdraw / delete registration</option><option value="access">Access my registration</option><option value="correct">Correct my registration</option></select></div><div class="form-trap" aria-hidden="true"><label>Website <input name="website" type="text" tabindex="-1" autocomplete="off"></label></div><div class="form-actions"><button class="text-btn" type="submit">SEND REQUEST ↗</button></div><p class="notice" data-form-status role="status" aria-live="polite"></p></form></div></article>`,'privacy')
}
function signInPage(){
 const {user,member,demo}=db.me()
 if(user)return shell(`<article class="utility-document"><h1>ACCOUNT</h1><div class="utility-copy"><p>${e(user.email||'Demo account')}</p><p class="micro">${member?'ACTIVE':'PENDING APPROVAL'}</p>${!member?'<p><button class="text-btn" data-action="check-membership">CHECK STATUS ↗</button></p>':''}<div class="form-actions">${member?'<a class="text-btn" href="#mine">MY SPACES ↗</a>':''}${!demo?'<button class="text-btn" data-action="signout">SIGN OUT</button>':'<button class="text-btn" data-action="reset-demo">RESET</button>'}</div></div></article>`,'signin')
 return shell(`<article class="utility-document"><h1>SIGN IN</h1><div class="utility-copy">${db.authErrorMessage()?`<p class="notice error" role="alert">${e(db.authErrorMessage())}</p>`:''}<form data-form="signin"><div class="field"><label for="signin-email">EMAIL</label><input id="signin-email" type="email" name="email" autocomplete="email" placeholder="Email address" required></div><button class="text-btn" type="submit">SEND LINK ↗</button><p class="notice" data-form-status role="status"></p></form></div></article>`,'signin')
}
async function render(){const path=route(),sequence=++renderSequence;try{let html;if(path==='intro')html=introPage();else if(path==='example')html=examplePage();else if(path.startsWith('space/')){const match=parseSpaceRoute(path);html=match?await spacePage(match.spaceId,match.materialId):shell('<section class="form-layout"><h1>SPACE UNAVAILABLE</h1></section>','space')}else if(path==='explore')html=await explore();else if(path==='mine')html=await mine();else if(path==='new')html=newPage();else if(path==='about')html=aboutPage();else if(path==='apply')html=applyPage();else if(path==='early-access')html=earlyAccessPage();else if(path==='privacy')html=privacyPage();else if(path==='signin')html=signInPage();else html=await explore();if(sequence===renderSequence&&route()===path){root.innerHTML=html;const focusId=parseSpaceRoute(path)?.materialId;if(focusId)document.getElementById('material-'+focusId)?.scrollIntoView?.({block:'center'});document.title=(path==='intro'?'Research workspace':path==='example'?'Example Space':path==='explore'?'Explore':path.startsWith('space/')?'Space':path==='mine'?'My Spaces':'Base')+' — Base'}}catch(err){if(sequence!==renderSequence||route()!==path)return;root.innerHTML=shell(`<div class="empty"><h3>Unable to load this page.</h3><p>${e(err.message)}</p><button class="btn ghost" data-action="retry">TRY AGAIN</button></div>`,'error')}}
const modal=(title,body)=>{document.querySelector('.dialog-backdrop')?.remove();const wrapper=document.createElement('div');wrapper.className='dialog-backdrop';wrapper.innerHTML=`<div class="dialog" role="dialog" aria-modal="true" aria-label="${e(title)}"><div class="dialog-header"><button class="text-btn" data-action="close-modal" aria-label="Close dialog">✕</button></div><h2>${e(title)}</h2>${body}</div>`;document.body.append(wrapper);wrapper.querySelector('input,textarea,select,button')?.focus()}
function modalForm(name,fields,action='SAVE'){modal(name,`<form data-form="${e(name.toLowerCase().replaceAll(' ','-'))}">${fields}<div class="form-actions"><button class="btn" type="submit">${e(action)} ↗</button><button class="btn ghost" data-action="close-modal" type="button">CANCEL</button></div><p class="notice" data-form-status role="status"></p></form>`)}
const field=(label,name,value='',opts='')=>`<div class="field"><label for="dialog-${e(name)}">${e(label)}</label><input id="dialog-${e(name)}" name="${e(name)}" value="${e(value||'')}" ${opts}></div>`
function currentId(){return parseSpaceRoute(route())?.spaceId||null}
function value(form,key){return form.elements.namedItem(key)?.value?.trim()||''}
async function perform(fn,form){const button=form?.querySelector('button[type="submit"]');const status=form?.querySelector('[data-form-status]');if(button)button.disabled=true;if(status){status.classList.remove('error');status.textContent='Working…'}try{const result=await fn();document.querySelector('.dialog-backdrop')?.remove();return result}catch(err){if(status){status.textContent=err.message;status.classList.add('error')}else toast(err.message);return null}finally{if(button)button.disabled=false}}
root.addEventListener('click',async ev=>{
 const target=ev.target.closest('[data-action]');if(!target)return;const action=target.dataset.action;
 const id=currentId();
 if(action==='menu'){appState.mobileNav=!appState.mobileNav;await render();return}
 if(action==='account'){go('signin');return}
 if(action==='retry'){render();return}
 if(action==='check-membership'){try{await db.init();await render();toast(db.me().member?'Access active.':'Membership still pending.')}catch(error){toast(error.message)}return}
 if(action==='reset-demo'){if(confirm('Clear all local preview changes and restore sample Spaces?')){db.resetDemo();go('explore');toast('Preview reset')}return}
 if(action==='signout'){await db.signOut();go('explore');return}
 if(action==='view'){appState.view=target.dataset.view;render();return}
 if(action==='copy-material-link'){
  if(!id)return
  try{
   const url=db.materialPageUrl(id,target.dataset.id)
   try{
    if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable')
    await navigator.clipboard.writeText(url)
    toast('Material link copied.')
   }catch{
    modal('Material link',`${field('LINK','source_link',url,'readonly')}<p class="micro">Select and copy this link. Private materials remain restricted to authorised members.</p>`)
    document.querySelector('#dialog-source_link')?.select?.()
   }
  }catch(error){toast(error.message)}
  return
 }
 if(action==='reference-material'){
  if(!id)return
  try{
   const available=(await db.listSpaces('mine')).filter(s=>s.id!==id)
   if(!available.length){toast('Create a Space in My Spaces before adding a reference.');return}
   const options=available.map(s=>`<option value="${e(s.id)}">${e(s.title)}</option>`).join('')
   modalForm('Reference material',`<p class="micro">REFERENCE TO PUBLIC SOURCE · THE ORIGINAL STAYS IN ITS SPACE</p><div class="field"><label for="reference-destination">DESTINATION SPACE</label><select name="destination" id="reference-destination" required>${options}</select></div><div class="field"><label for="reference-note">YOUR NOTE (OPTIONAL)</label><textarea name="note" id="reference-note" maxlength="1000"></textarea></div>`,'ADD REFERENCE')
   document.querySelector('form[data-form="reference-material"]').dataset.materialId=target.dataset.id
  }catch(error){toast(error.message)}
  return
 }
 if(action==='connect-space'){
  try{
   const available=await db.listLinkableSpaces(id)
   if(!available.length){toast('Create another Space to connect.');return}
   const options=available.map(s=>`<option value="${e(s.id)}">${e(s.title)} — ${e(s.visibility)}</option>`).join('')
   modalForm('Connect Space',`<div class="field"><label for="connected-target">Related Space</label><select name="target_space" id="connected-target" required>${options}</select></div><div class="field"><label for="connected-note">NOTE (OPTIONAL)</label><textarea id="connected-note" name="note" maxlength="500" placeholder=""></textarea></div><p class="micro"></p>`,'CONNECT')
  }catch(error){toast(error.message)}
  return
 }
 if(action==='disconnect-space'){
  if(!confirm('Remove this connection? The related Space will be unchanged.'))return
  try{await db.disconnectSpace(target.dataset.id);toast('Connection removed.');render()}catch(error){toast(error.message)}
  return
 }
 if(action==='import-space'){
  modalForm('Import Space',`<p class="micro">BASE SPACE JSON / V1 · IMPORTS AS A NEW PRIVATE SPACE</p><div class="field"><label for="base-import-file">SPACE JSON FILE</label><input id="base-import-file" name="file" type="file" accept=".json,application/json" required></div><p class="micro">Text, links and external images only. Use RESTORE BACKUP for native images and PDFs.</p>`,'IMPORT')
  return
 }
 if(action==='restore-backup'){
  modalForm('Restore backup',`<p class="micro">BASE WORKING-CONTENT ZIP · CREATES A NEW PRIVATE SPACE</p><div class="field"><label for="base-restore-file">BACKUP ZIP FILE</label><input id="base-restore-file" name="file" type="file" accept=".zip,application/zip" required></div><p class="micro">Includes original uploaded images and PDFs. Releases, collaborator permissions and activity logs are not restored.</p>`,'RESTORE')
  return
 }
 if(action==='backup-space'){
  if(!id)return
  target.disabled=true
  try{
   const blob=await db.exportSpaceBackup(id)
   const space=await db.getSpace(id)
   const filename='base-'+(space.title.toLowerCase().replace(/[^a-z0-9_-]+/g,'-').slice(0,55)||'space')+'.backup.zip'
   const objectUrl=URL.createObjectURL(blob)
   try{
    const link=document.createElement('a')
    link.href=objectUrl;link.download=filename
    document.body.append(link);link.click();link.remove()
   }finally{setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)}
   toast('Backup ZIP prepared, including uploaded media.')
  }catch(error){toast(error.message)}
  finally{target.disabled=false}
  return
 }
 if(action==='export-space'){
  if(!id)return
  target.disabled=true
  try{
   const json=await db.exportPortableSpace(id)
   const filename='base-'+(JSON.parse(json).space.title.toLowerCase().replace(/[^a-z0-9_-]+/g,'-').slice(0,55)||'space')+'.base.json'
   const objectUrl=URL.createObjectURL(new Blob([json],{type:'application/json;charset=utf-8'}))
   try{
    const link=document.createElement('a')
    link.href=objectUrl;link.download=filename
    document.body.append(link);link.click();link.remove()
   }finally{setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)}
   toast('Space JSON exported.')
  }catch(error){toast(error.message)}
  finally{target.disabled=false}
  return
 }
 if(action==='copy-link'){try{await navigator.clipboard.writeText(location.href);toast('Space link copied')}catch{toast('Select and copy the address from your browser.')}return}
 if(action==='revoke-collaborator'){
  if(!id)return
  const email=target.dataset.email
  if(!confirm('Revoke this collaborator’s access to this Space?'))return
  try{await db.revokeCollaborator(id,email);toast('Collaborator access revoked.');render()}catch(error){toast(error.message)}
  return
 }
 if(!id)return;
 if(action==='move-material'){
  target.disabled=true
  try{
   const changed=await db.moveMaterial(id,target.dataset.id,target.dataset.direction)
   if(changed){await render();toast('Material order updated.')}
  }catch(error){toast(error.message)}
  finally{target.disabled=false}
  return
 }
 if(action==='upload-media'){
  modalForm('Upload media',`<div class="field"><label for="base-media-file">Image or PDF</label><input id="base-media-file" name="file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf" required></div><p class="micro">JPG / PNG / WEBP / PDF · 5 MB MAX</p>${field('Title (optional)','title','','maxlength="180"')}<div class="field"><label for="media-notes">CAPTION (OPTIONAL)</label><textarea id="media-notes" name="body" maxlength="10000"></textarea></div>`,'UPLOAD');return
 }
 if(['add-material','add-component','add-procedure'].includes(action)){modalForm('Add material',`<div class="field"><label>Type</label><select name="type" id="material-type"><option value="note">Note / text</option><option value="link">Web link</option><option value="image">Image URL</option><option value="component">System component</option><option value="procedure">Procedure / protocol</option></select></div>${field('Title','title','', 'maxlength="180" required')}${field('SOURCE URL','url','', 'type="url" placeholder="https://"')}<div class="field"><label>TEXT</label><textarea name="body" maxlength="10000" placeholder=""></textarea></div>`,'ADD TO SPACE');if(action==='add-component'||action==='add-procedure')document.querySelector('#material-type').value=action.slice(4);if(['note','link','image'].includes(target.dataset.kind))document.querySelector('#material-type').value=target.dataset.kind;return}
 if(action==='edit-material'){
  try{
   const space=await db.getSpace(id)
   if(!space?.can_edit)throw new Error('This Space is not editable.')
   const material=space.materials.find(m=>m.id===target.dataset.id)
   if(!material)throw new Error('Material not found.')
   const native=!!material.storage_path||material.type==='file'
   const textMaterial=['note','component','procedure'].includes(material.type)
   const typeLabel=native?'UPLOADED FILE':material.type.toUpperCase()
   const sourceField=!native&&!textMaterial?field('SOURCE URL','url',material.url||'','required type="url" maxlength="2048"'):''
   const bodyLabel=native?'CAPTION (OPTIONAL)':textMaterial?'TEXT':'DESCRIPTION (OPTIONAL)'
   modalForm('Edit material',`<p class="micro">${e(typeLabel)} · SOURCE AND MEDIA TYPE REMAIN UNCHANGED</p>${field('TITLE','title',material.title,'required maxlength="180"')}${sourceField}<div class="field"><label for="material-edit-body">${bodyLabel}</label><textarea id="material-edit-body" name="body" maxlength="10000" ${textMaterial?'required':''}>${e(material.body||'')}</textarea></div>`,'SAVE')
   document.querySelector('form[data-form="edit-material"]').dataset.materialId=material.id
  }catch(error){toast(error.message)}
  return
 }
 if(action==='edit-space'){const s=await db.getSpace(id);modalForm('Edit space',`${field('Title','title',s.title,'required maxlength="140"')}<div class="field"><label>DESCRIPTION</label><textarea name="summary" maxlength="2000">${e(s.summary||'')}</textarea></div>${field('COVER URL','cover_url',s.cover_url||'','type="url" placeholder="https://"')}<div class="field"><label>VISIBILITY</label><select name="visibility"><option value="private" ${s.visibility==='private'?'selected':''}>Private</option><option value="public" ${s.visibility==='public'?'selected':''}>Public</option></select></div>`);return}
 if(action==='invite'){modalForm('Invite collaborator',`${field('MEMBER EMAIL','email','','required type="email"')}<p class="muted"></p>`,'INVITE');return}
 if(action==='record-activity'){const releases=await db.listReleases(id);if(!releases.length){toast('Create a release first.');return}modalForm('Record activity',`${field('TITLE','title','','required maxlength="180"')}<div class="field"><label for="activity-details">DETAILS</label><textarea id="activity-details" name="details" maxlength="5000" placeholder=""></textarea></div><p class="micro">THE RECORD WILL BE ATTACHED TO RELEASE v${e(releases[0].version)}.0</p>`,'RECORD ACTIVITY');return}
 if(action==='release'){if(!confirm('Create an immutable release of the current Space?'))return;try{await db.releaseSpace(id);toast('A new release was created.');render()}catch(err){toast(err.message)}return}
 if(action==='fork'){if(!confirm('Fork this release as a new private Space?'))return;try{const next=await db.forkRelease(target.dataset.release);go('space/'+next);toast('Fork created. This is now your independent Space.')}catch(err){toast(err.message)}return}
 if(action==='remove-material'){if(!confirm('Remove this material from this Space?'))return;try{await db.removeMaterial(target.dataset.id);toast('Material removed.');render()}catch(err){toast(err.message)}}
})
document.addEventListener('click',ev=>{if(ev.target.matches('.dialog-backdrop')||ev.target.closest('[data-action="close-modal"]'))document.querySelector('.dialog-backdrop')?.remove()})
root.addEventListener('input',ev=>{
 if(ev.target.id==='material-search'){
  const query=ev.target.value.trim().toLowerCase()
  appState.materialSearch=query
  const cards=[...root.querySelectorAll('[data-material-search]')]
  let matching=0
  cards.forEach(card=>{card.hidden=!card.dataset.materialSearch.includes(query);if(!card.hidden)matching++})
  root.querySelectorAll('[data-action="move-material"]').forEach(button=>{button.hidden=!!query})
  const counter=root.querySelector('#material-search-count')
  if(counter)counter.textContent=matching+' / '+cards.length
  const empty=root.querySelector('#material-no-results')
  if(empty)empty.hidden=!query||matching!==0
 }
 if(ev.target.id==='space-search'){
  appState.search=ev.target.value
  db.listSpaces('explore').then(spaces=>{
   const el=root.querySelector('#cards')
   if(el)el.outerHTML=displaySpaces(spaces.filter(s=>(s.title+' '+s.summary).toLowerCase().includes(appState.search.toLowerCase())))
  }).catch(()=>{})
 }
})
document.addEventListener('submit',async ev=>{const form=ev.target.closest('[data-form]');if(!form)return;ev.preventDefault();const kind=form.dataset.form;const id=currentId();let done=null;
 if(kind==='new'){done=await perform(()=>db.createSpace({title:value(form,'title'),summary:value(form,'summary'),visibility:value(form,'visibility')}),form);if(done)go('space/'+done.id)}
 if(kind==='restore-backup'){
  done=await perform(async()=>{
   const file=form.elements.namedItem('file')?.files?.[0]
   return db.importSpaceBackup(file)
  },form)
  if(done){go('space/'+done);toast('Backup restored as an independent private Space.')}
 }
 if(kind==='import-space'){
  done=await perform(async()=>{
   const file=form.elements.namedItem('file')?.files?.[0]
   if(!file)throw new Error('Select a Base Space JSON file.')
   if(file.size>MAX_PORTABLE_BYTES)throw new Error('The Space file exceeds the 1.5 MB import limit.')
   const contents=await file.text()
   return db.importPortableSpace(contents)
  },form)
  if(done){go('space/'+done);toast('Space imported as a private copy.')}
 }

 if(kind==='add-material'){const type=value(form,'type');const url=value(form,'url');if(['link','image'].includes(type)&&!url){const status=form.querySelector('[data-form-status]');status.textContent='Enter a URL.';status.classList.add('error');return}if(['note','component','procedure'].includes(type)&&!value(form,'body')){const status=form.querySelector('[data-form-status]');status.textContent='Enter text.';status.classList.add('error');return}done=await perform(()=>db.addMaterial(id,{type,title:value(form,'title'),url:['note','component','procedure'].includes(type)?null:url,body:value(form,'body')||null}),form);if(done){toast('Material added');render()}}
 if(kind==='reference-material'){
  const destination=value(form,'destination')
  done=await perform(()=>db.referenceMaterial(id,form.dataset.materialId,destination,value(form,'note')),form)
  if(done){go('space/'+destination);toast('Source reference added.')}
 }
 if(kind==='connect-space'){
   done=await perform(()=>db.connectSpace(id,value(form,'target_space'),value(form,'note')),form)
   if(done){toast('Spaces connected.');render()}
  }
  if(kind==='upload-media'){
   const file=form.elements.namedItem('file')?.files?.[0]
   done=await perform(async()=>{
    if(!file)throw new Error('Choose an image or PDF.')
    return db.addUploadedMaterial(id,file,{title:value(form,'title')||mediaTitle(file.name),body:value(form,'body')})
   },form)
   if(done){toast('Media uploaded.');render()}
  }
  if(kind==='edit-material'){
  done=await perform(()=>db.updateMaterial(id,form.dataset.materialId,{
   title:value(form,'title'),url:value(form,'url'),body:value(form,'body')
  }),form)
  if(done){toast('Material saved.');render()}
 }
 if(kind==='edit-space'){done=await perform(()=>db.updateSpace(id,{title:value(form,'title'),summary:value(form,'summary'),cover_url:value(form,'cover_url')||null,visibility:value(form,'visibility')}),form);if(done)render()}
 if(kind==='invite-collaborator'){done=await perform(()=>db.inviteCollaborator(id,value(form,'email')),form);if(done)toast(done.message)}
 if(kind==='record-activity'){const releases=await db.listReleases(id);done=await perform(()=>db.addOperationLog(id,releases[0]?.id,{title:value(form,'title'),details:value(form,'details')}),form);if(done){toast('Operational activity recorded');render()}}
 if(kind==='early-access'){
  const status=form.querySelector('[data-form-status]')
  if(value(form,'website')){status.textContent='Interest registered.';return}
  done=await perform(()=>db.registerEarlyAccess({
   email:value(form,'email'),
   practice:value(form,'practice'),
   intendedUse:value(form,'intendedUse'),
   source:(new URLSearchParams(location.search||'').get('ref')||'direct'),
   consent:form.elements.namedItem('consent')?.checked===true
  }),form)
  if(done){
   form.reset()
   status.textContent='Interest registered. We will contact you when access is available.'
  }
 }
 if(kind==='privacy-request'){
  const status=form.querySelector('[data-form-status]')
  if(value(form,'website')){status.textContent='Request received.';return}
  done=await perform(()=>db.requestEarlyAccessPrivacy({
   email:value(form,'email'),
   requestType:value(form,'requestType')
  }),form)
  if(done){form.reset();status.textContent='Request received. We will verify it by email.'}
 }
 if(kind==='signin'){done=await perform(async()=>{await db.signIn(value(form,'email'));return true},form);if(done)toast('Check your inbox for a sign-in link. Open it in this browser.')}
})
root.addEventListener('dragover',ev=>{
 if(ev.dataTransfer?.types?.includes('Files')&&ev.target.closest('[data-media-dropzone]')){
  ev.preventDefault()
  ev.dataTransfer.dropEffect='copy'
 }
})
root.addEventListener('drop',async ev=>{
 const target=ev.target.closest('[data-media-dropzone]')
 if(!target)return
 ev.preventDefault()
 const file=ev.dataTransfer?.files?.[0],spaceId=currentId()
 if(!file||!spaceId)return
 target.classList.add('uploading')
 try{
  await db.addUploadedMaterial(spaceId,file,{title:mediaTitle(file.name)})
  toast('Media uploaded.')
  render()
 }catch(error){toast(error.message)}
 finally{target.classList.remove('uploading')}
})
window.addEventListener('hashchange',()=>{appState.search='';appState.materialSearch='';appState.mobileNav=false;if(parseSpaceRoute(route())?.materialId)appState.view='grid';render()})
window.addEventListener('base-auth-changed',async()=>{await db.init();render()})
window.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelector('.dialog-backdrop')?.remove()})
await db.init();await render()
,'i')
const parseSpaceRoute=path=>{
 const match=spaceRoutePattern.exec(path)
 return match?{spaceId:match[1],materialId:match[2]||null}:null
}
function go(path){if(route()===path)render();else location.hash='#'+path;scrollTo({top:0,behavior:'instant'})}
function toast(message){const old=document.querySelector('.toast');old?.remove();const node=document.createElement('div');node.className='toast';node.role='status';node.textContent=message;document.body.append(node);setTimeout(()=>node.remove(),4500)}
function navHtml(current){return nav.map(([key,title])=>`<a class="nav-link ${current===key?'active':''}" href="#${key}">${title}</a>`).join('')}
function liveAccessHref(){
 const params=new URLSearchParams(location.search)
 params.delete('preview')
 return location.pathname+(params.toString()?'?'+params.toString():'')+'#early-access'
}
function previewHref(){
 const params=new URLSearchParams(location.search)
 params.set('preview','1')
 return location.pathname+'?'+params.toString()+'#explore'
}
function shell(main,current){
 const {user,demo}=db.me()
 const accessTarget=demo?liveAccessHref():'#early-access'
 const content=demo?main.replaceAll('href="#early-access"',`href="${accessTarget}"`):main
 return `<div class="frame"><header class="site-header"><a href="#intro" aria-label="Base home">${wordmark}</a><a class="header-access text-btn" href="${user?'#mine':accessTarget}">${user?'MY SPACES':'EARLY ACCESS'}</a></header><main class="page">${demo?`<div class="banner"><span>LOCAL PREVIEW · CHANGES STAY IN THIS BROWSER</span><a class="text-btn" href="${accessTarget}">EXIT PREVIEW / EARLY ACCESS ↗</a><button class="text-btn" data-action="reset-demo">RESET</button></div>`:''}${content}</main><footer class="site-footer" aria-label="Site navigation">${navHtml(current)}<a href="#apply">MEMBERSHIP</a><a href="${accessTarget}">EARLY ACCESS</a>${user?'<a href="#signin">ACCOUNT</a>':'<a href="#signin">SIGN IN</a>'}</footer></div>`
}
function introPage(){
 return shell(`<article class="intro-page">
  <p class="micro">BASE / FOUNDING ACCESS</p>
  <h1>An independent workspace for research and experimental practice.</h1>
  <div class="intro-copy">
   <p>Collect notes, images, PDFs and links in Spaces. Connect related work, collaborate and record versioned releases.</p>
   <p>The founding trial is open to a small group working on existing creative or research projects. Participation is free; feedback is part of the trial.</p>
   <div class="intro-actions"><a class="text-btn" href="#example">VIEW EXAMPLE SPACE ↗</a><a class="text-btn" href="${previewHref()}">TRY INTERACTIVE PREVIEW ↗</a><a class="text-btn" href="#early-access">REGISTER INTEREST ↗</a></div>
  </div>
 </article>`,'intro')
}
function examplePage(){
 const sample=[
  {type:'image',title:'Observation system',url:'assets/study-3.svg',body:'Illustrative sensing diagram.'},
  {type:'note',title:'Working observations',body:'Develop reproducible instrument designs with transparent calibrations and public records of uncertainty.'},
  {type:'note',title:'Research question',body:'How can field observations remain understandable across a changing team?'}
 ]
 return shell(`<section class="example-page">
  <div class="example-marker"><span class="micro">SAMPLE SPACE / ILLUSTRATIVE CONTENT</span><a class="text-btn" href="#early-access">REGISTER INTEREST ↗</a></div>
  <section class="space-hero"><h1 class="space-title">Marine Instruments</h1><p class="space-summary">A study of low-cost sensing, open ocean instrumentation and situated observation.</p><div class="space-meta"><span>EXAMPLE / NOT A PUBLISHED MEMBER PROJECT</span><span>3 MATERIALS</span></div></section>
  <div class="tabbar"><span class="micro">GRID</span><span class="micro">DOCUMENT</span><span class="micro">BUILD</span><span class="micro">OPERATE</span></div>
  <div class="materials">${sample.map(m=>materialHtml(m,'grid',false)).join('')}</div>
  <div class="example-end"><p>Members can connect Spaces, collaborate and save immutable releases. This is an illustrative, read-only example.</p><a class="text-btn" href="${previewHref()}">TRY INTERACTIVE PREVIEW ↗</a> <a class="text-btn" href="#early-access">REGISTER INTEREST ↗</a></div>
 </section>`,'example')
}
const card=s=>`<a class="space-card" href="#space/${e(s.id)}">${s.cover_url&&safeUrl(s.cover_url)?`<img class="card-cover" src="${e(safeUrl(s.cover_url))}" alt="" loading="lazy">`:''}<span class="card-name">${e(s.title)}</span></a>`
function displaySpaces(spaces){
 const withImages=spaces.some(s=>s.cover_url&&safeUrl(s.cover_url))
 return `<div id="cards">${spaces.length?`<div class="${withImages?'space-grid':'space-index'}">${spaces.map(card).join('')}</div>` :'<p class="minimal-empty">No published Spaces yet. <a href="#example">View an illustrative example ↗</a></p>'}</div>`
}
async function explore(){
 const spaces=await db.listSpaces('explore')
 const filtered=spaces.filter(s=>(s.title+' '+s.summary).toLowerCase().includes(appState.search.toLowerCase()))
 return shell(`<section class="collection-page"><div class="collection-head"><h1>EXPLORE</h1><span class="micro">${String(spaces.length).padStart(2,'0')}</span></div>${spaces.length>4?`<label class="collection-search"><span class="visually-hidden">Search Spaces</span><input id="space-search" type="search" value="${e(appState.search)}" placeholder="SEARCH" aria-label="Search public Spaces"></label>`:''}${displaySpaces(filtered)}</section>`,'explore')
}
async function mine(){
 const {member,user}=db.me()
 if(!user)return signInPage()
 if(!member)return shell('<section class="form-layout"><h1 class="screen-label">MEMBERSHIP PENDING</h1><p class="notice">Access requires approval. If you have been invited, refresh your membership status.</p><div class="form-actions"><button class="text-btn" data-action="check-membership">CHECK STATUS ↗</button><a class="text-btn" href="#apply">MEMBERSHIP ↗</a></div></section>','mine')
 const spaces=await db.listSpaces('mine')
 return shell(`<section class="collection-page"><div class="collection-head"><h1>MY SPACES</h1><div class="form-actions"><button class="text-btn" data-action="import-space">IMPORT JSON ↑</button><button class="text-btn" data-action="restore-backup">RESTORE BACKUP ↑</button><a href="#new" class="text-btn">+ NEW SPACE</a></div></div>${spaces.length?displaySpaces(spaces):'<div class="space-start"><p>No Spaces yet. Create a private Space for the project you are working on.</p><a class="text-btn" href="#new">+ NEW SPACE</a></div>'}</section>`,'mine')
}
function materialHtml(m,mode,edit=false,index=0,total=0){
 const searchText=[m.title,m.body,m.type,m.url].filter(Boolean).join(' ').toLowerCase()
 const hidden=appState.materialSearch&&!searchText.includes(appState.materialSearch)?' hidden':''
 const searchAttr=` data-material-search="${e(searchText)}"${hidden}`
 const url=safeUrl(m.asset_url||m.url)
 const image=m.type==='image'&&url, file=m.type==='file'
 const body=m.body?`<p>${e(m.body)}</p>`:''
 const linkLabel=file?'PDF ↗':m.type==='image'?'VIEW ↗':'SOURCE ↗'
 const link=url?`<a class="source-link" href="${e(url)}" target="_blank" rel="noopener noreferrer">${linkLabel}</a>`:''
 const missing=file&&!url?'<p class="micro">FILE UNAVAILABLE</p>':''
 const editAction=edit?`<button class="text-btn small-link" data-action="edit-material" data-id="${e(m.id)}">EDIT</button>`:''
 const remove=edit?`<button class="text-btn small-link" data-action="remove-material" data-id="${e(m.id)}">REMOVE</button>`:''
 const canMove=edit&&total>1&&!appState.materialSearch
 const moveControls=canMove?`<span class="material-move-controls"><button class="text-btn small-link" data-action="move-material" data-id="${e(m.id)}" data-direction="up" aria-label="Move ${e(m.title)} up" ${index===0?'disabled':''}>UP ↑</button><button class="text-btn small-link" data-action="move-material" data-id="${e(m.id)}" data-direction="down" aria-label="Move ${e(m.title)} down" ${index===total-1?'disabled':''}>DOWN ↓</button></span>`:''
 const controls=edit?`<div class="material-controls">${moveControls}${editAction}${remove}</div>`:''
 if(mode==='doc')return `<article class="doc-item"${searchAttr}>${image?`<img src="${e(url)}" loading="lazy" alt="${e(m.title||'Image')}">`:''}<h3>${e(m.title||'Untitled')}</h3>${body}${link}${missing}${controls}</article>`
 return `<article class="material"${searchAttr}>${image?`<img src="${e(url)}" loading="lazy" alt="${e(m.title||'Image')}">`:''}<div class="material-copy"><h3>${e(m.title||'Untitled')}</h3>${body}${link}${missing}${controls}</div></article>`
}
function connectedSpacesHtml(links,editable){
 const outgoing=links.outgoing||[],incoming=links.incoming||[]
 if(!outgoing.length&&!incoming.length&&!editable)return ''
 const items=(list,canRemove)=>list.map(l=>`<div class="connected-item"><div><a href="#space/${e(l.related.id)}" class="connected-title">${e(l.related.title)} ↗</a>${l.note?`<p class="connected-note">${e(l.note)}</p>`:''}</div>${editable&&canRemove?`<button class="text-btn small-link" data-action="disconnect-space" data-id="${e(l.id)}">REMOVE</button>`:''}</div>`).join('')
 return `<section class="connected-spaces"><div class="section-head"><h2>CONNECTIONS</h2>${editable?'<button class="text-btn" data-action="connect-space">+ CONNECT</button>':''}</div>${outgoing.length?items(outgoing,true):''}${incoming.length?`<p class="micro connection-heading">REFERENCED BY</p>${items(incoming,false)}`:''}</section>`
}
function buildView(space,editable){
 return `<div class="system-view">${[['COMPONENTS','component'],['PROCEDURES','procedure']].map(([label,kind])=>{
  const items=space.materials.filter(m=>m.type===kind)
  return `<section class="system-group"><div class="section-head"><h3>${label}</h3>${editable?`<button class="text-btn" data-action="add-${kind}">+ ADD</button>`:''}</div>${items.map(m=>`<article class="system-entry"><h4>${e(m.title)}</h4><p>${e(m.body||'')}</p>${editable?`<div class="material-controls"><button class="text-btn small-link" data-action="edit-material" data-id="${e(m.id)}">EDIT</button><button class="text-btn small-link" data-action="remove-material" data-id="${e(m.id)}">REMOVE</button></div>`:''}</article>`).join('')}</section>`
 }).join('')}</div>`
}
function operationView(logs,releases,editable){
 const latest=releases[0]
 return `<div class="system-view"><div class="section-head"><h3>ACTIVITY</h3>${latest&&editable?'<button class="text-btn" data-action="record-activity">+ RECORD</button>':''}</div>${logs.map(log=>`<article class="system-entry"><p class="micro">${shortDate(log.created_at)}</p><h4>${e(log.title)}</h4>${log.details?`<p>${e(log.details)}</p>`:''}</article>`).join('')}${!latest&&editable?'<p class="micro">Create a release to record activity.</p>':''}</div>`
}
async function spacePage(spaceId){
 const s=await db.getSpace(spaceId)
 if(!s)return shell('<section class="form-layout"><h1 class="screen-label">SPACE UNAVAILABLE</h1><a href="#explore">EXPLORE ↗</a></section>','space')
 const {member,user}=db.me()
 const owner=!!member&&!!user&&s.owner_id===user.id,editable=!!member&&s.can_edit
 const [connections,releases,collaborators]=await Promise.all([db.listSpaceConnections(s.id),db.listReleases(s.id),owner?db.listCollaborators(s.id):[]])
 const logs=appState.view==='operate'?await db.listOperationLogs(s.id):[]
 const matching=s.materials.filter(m=>[m.title,m.body,m.type,m.url].filter(Boolean).join(' ').toLowerCase().includes(appState.materialSearch))
 const materialView=`<div class="material-searchbar" ${s.materials.length>6?'':'hidden'}><label for="material-search" class="visually-hidden">Search materials</label><input id="material-search" type="search" placeholder="SEARCH MATERIAL" value="${e(appState.materialSearch)}" aria-label="Search material in this Space"><span class="micro" id="material-search-count">${matching.length} / ${s.materials.length}</span></div><div class="${appState.view==='grid'?'materials':'document-view'}" ${editable?'data-media-dropzone="true"':''}>${s.materials.length?s.materials.map((m,i)=>materialHtml(m,appState.view,editable,i,s.materials.length)).join(''):editable?'<div class="space-start"><p>Start with a note, source or file from your project.</p><div class="space-start-actions"><button class="text-btn" data-action="add-material" data-kind="note">+ NOTE</button><button class="text-btn" data-action="add-material" data-kind="link">+ LINK</button><button class="text-btn" data-action="upload-media">+ UPLOAD</button></div></div>':'<p class="micro">No materials in this Space yet.</p>'}</div><p class="micro material-no-results" id="material-no-results" ${!appState.materialSearch||matching.length?'hidden':''}>No matching material.</p>`
 const body=appState.view==='build'?buildView(s,editable):appState.view==='operate'?operationView(logs,releases,editable):materialView
 const hasSide=owner||releases.length>0
 const publicJsonUrl=db.isLive&&s.visibility==='public'&&!s.materials.some(m=>m.storage_path)?db.publicSpaceDocumentUrl(s.id):null
 return shell(`<section class="space-hero"><h1 class="space-title">${e(s.title)}</h1>${s.summary?`<p class="space-summary">${e(s.summary)}</p>`:''}<div class="space-meta"><span>${e(s.visibility.toUpperCase())}</span><span>${s.materials.length} MATERIAL${s.materials.length===1?'':'S'}</span>${s.parent_release_id?'<span>FORK</span>':''}</div></section><nav class="tabbar" aria-label="Space views"><button class="tab ${appState.view==='grid'?'active':''}" data-action="view" data-view="grid">GRID</button><button class="tab ${appState.view==='doc'?'active':''}" data-action="view" data-view="doc">DOCUMENT</button><button class="tab ${appState.view==='build'?'active':''}" data-action="view" data-view="build">BUILD</button><button class="tab ${appState.view==='operate'?'active':''}" data-action="view" data-view="operate">OPERATE</button><span class="spacer"></span>${editable?'<button class="text-btn" data-action="upload-media">+ UPLOAD</button><button class="text-btn" data-action="add-material">+ ADD</button>':''}${publicJsonUrl?`<a class="text-btn" href="${e(publicJsonUrl)}" target="_blank" rel="noopener noreferrer">OPEN JSON ↗</a>`:''}<button class="text-btn" data-action="export-space">EXPORT JSON ↓</button>${editable?'<button class="text-btn" data-action="backup-space">BACKUP ZIP ↓</button>':''}<button class="text-btn" data-action="copy-link">SHARE ↗</button></nav><div class="split ${hasSide?'':'split-full'}"><section>${body}${connectedSpacesHtml(connections,editable)}</section>${hasSide?`<aside class="aside"><div class="space-actions">${owner?'<button class="text-btn" data-action="edit-space">EDIT</button><button class="text-btn" data-action="invite">INVITE</button>':''}</div>${owner?`<div class="releases"><div class="section-head"><h3>COLLABORATORS</h3></div>${collaborators.length?collaborators.map(c=>`<div class="release-row"><span>${e(c.email)}</span><button class="text-btn small-link" data-action="revoke-collaborator" data-email="${e(c.email)}">REVOKE</button></div>`).join(''):'<p class="micro">No collaborators yet.</p>'}</div>`:''}${owner||releases.length?`<div class="releases"><div class="section-head"><h3>RELEASES</h3>${owner?'<button class="text-btn" data-action="release">+ RELEASE</button>':''}</div>${releases.map(r=>`<div class="release-row"><span>v${e(r.version)} · ${shortDate(r.created_at)}</span>${s.visibility==='public'&&member?`<button class="text-btn" data-action="fork" data-release="${e(r.id)}">FORK ↗</button>`:''}</div>`).join('')}</div>`:''}</aside>`:''}</div>`,'space')
}
function newPage(){
 const {member}=db.me()
 if(!member)return shell('<section class="form-layout"><h1 class="screen-label">MEMBERSHIP REQUIRED</h1><a href="#signin">SIGN IN ↗</a></section>','new')
 return shell(`<section class="form-layout"><h1 class="screen-label">NEW SPACE</h1><form data-form="new"><div class="field"><label for="title">TITLE</label><input id="title" name="title" placeholder="Untitled" minlength="2" maxlength="140" required></div><div class="field"><label for="summary">DESCRIPTION (OPTIONAL)</label><textarea id="summary" name="summary" maxlength="2000"></textarea></div><div class="field"><label for="visibility">VISIBILITY</label><select name="visibility" id="visibility"><option value="private">Private</option><option value="public">Public</option></select></div><div class="form-actions"><button class="btn" type="submit">CREATE ↗</button><a href="#mine" class="btn ghost">CANCEL</a></div><p class="notice" data-form-status role="status"></p></form></section>`,'new')
}
function aboutPage(){
 return shell('<article class="utility-document"><h1>ABOUT</h1><div class="utility-copy"><p>Base is an independent workspace for research and experimental practice.</p><p>Build connected Spaces from notes, images, PDFs and sources. Work with collaborators and release versions of a developing project.</p><p><a class="text-btn" href="#example">VIEW EXAMPLE SPACE ↗</a></p><p><a class="text-btn" href="#early-access">FOUNDING ACCESS ↗</a></p><p><a class="text-btn" href="protocol/manifest.json" target="_blank" rel="noopener noreferrer">SPACE INTERCHANGE SPECIFICATION ↗</a></p></div></article>','about')
}
function applyPage(){
 const email=config.applicationsEmail,valid=email&&!email.endsWith('example.org')
 return shell(`<article class="utility-document"><h1>MEMBERSHIP</h1><div class="utility-copy"><p>Founding access is by invitation.</p><p><a class="text-btn" href="#early-access">REGISTER INTEREST ↗</a></p>${valid?`<p><a class="text-btn" href="mailto:${e(email)}?subject=Base%20%E2%80%94%20Membership%20enquiry">ENQUIRE ↗</a></p>`:''}</div></article>`,'apply')
}
function earlyAccessPage(){
 return shell(`<article class="utility-document early-access-page"><h1>EARLY ACCESS</h1><div class="utility-copy"><p>Base is a workspace for collecting research and developing connected projects.</p><p>Founding access is for practitioners willing to test Base on a project in progress and share feedback. Participation is free; places are reviewed individually.</p><p><a class="text-btn" href="#example">VIEW EXAMPLE SPACE ↗</a></p><form data-form="early-access"><div class="field"><label for="early-email">EMAIL ADDRESS</label><input id="early-email" name="email" type="email" autocomplete="email" inputmode="email" required maxlength="254" placeholder="you@example.com"></div><div class="field"><label for="early-practice">PRACTICE (OPTIONAL)</label><select name="practice" id="early-practice"><option value="unspecified">—</option><option value="artist">Art</option><option value="designer">Design</option><option value="architect">Architecture</option><option value="researcher">Research</option><option value="technologist">Technology</option><option value="maker">Making</option><option value="student">Student</option><option value="enthusiast">Independent interest</option><option value="other">Other</option></select></div><div class="field"><label for="early-use">WHAT WOULD YOU USE BASE FOR? (OPTIONAL)</label><textarea id="early-use" name="intendedUse" maxlength="280" rows="2"></textarea></div><div class="form-trap" aria-hidden="true"><label>Website <input name="website" type="text" tabindex="-1" autocomplete="off"></label></div><label class="early-consent" for="early-consent"><input id="early-consent" name="consent" type="checkbox" required><span>I agree to receive Base early-access invitations and occasional product updates by email. I can withdraw at any time.</span></label><div class="form-actions"><button class="text-btn" type="submit">REGISTER INTEREST ↗</button></div><p class="notice" data-form-status role="status" aria-live="polite"></p></form><p class="early-small">No account is created. <a href="#privacy">PRIVACY ↗</a></p></div></article>`,'early-access')
}
function privacyPage(){
 return shell(`<article class="utility-document privacy-page"><h1>PRIVACY</h1><div class="utility-copy"><p>Base collects your email address, any optional practice and project information you provide, the registration source and your consent timestamp.</p><p>We use this information only to manage early-access interest, invitations and related Base updates. Registrations do not create user accounts. The information is held in our Supabase database and is not publicly accessible or sold to advertisers.</p><p>We retain registrations while early access is being organised and review records that are no longer needed. You can request access, correction or withdrawal below. We verify ownership of an address before disclosing or changing its registration.</p><form data-form="privacy-request"><div class="field"><label for="privacy-email">EMAIL ADDRESS</label><input id="privacy-email" name="email" type="email" autocomplete="email" inputmode="email" required maxlength="254"></div><div class="field"><label for="privacy-type">REQUEST</label><select name="requestType" id="privacy-type" required><option value="withdraw">Withdraw / delete registration</option><option value="access">Access my registration</option><option value="correct">Correct my registration</option></select></div><div class="form-trap" aria-hidden="true"><label>Website <input name="website" type="text" tabindex="-1" autocomplete="off"></label></div><div class="form-actions"><button class="text-btn" type="submit">SEND REQUEST ↗</button></div><p class="notice" data-form-status role="status" aria-live="polite"></p></form></div></article>`,'privacy')
}
function signInPage(){
 const {user,member,demo}=db.me()
 if(user)return shell(`<article class="utility-document"><h1>ACCOUNT</h1><div class="utility-copy"><p>${e(user.email||'Demo account')}</p><p class="micro">${member?'ACTIVE':'PENDING APPROVAL'}</p>${!member?'<p><button class="text-btn" data-action="check-membership">CHECK STATUS ↗</button></p>':''}<div class="form-actions">${member?'<a class="text-btn" href="#mine">MY SPACES ↗</a>':''}${!demo?'<button class="text-btn" data-action="signout">SIGN OUT</button>':'<button class="text-btn" data-action="reset-demo">RESET</button>'}</div></div></article>`,'signin')
 return shell(`<article class="utility-document"><h1>SIGN IN</h1><div class="utility-copy">${db.authErrorMessage()?`<p class="notice error" role="alert">${e(db.authErrorMessage())}</p>`:''}<form data-form="signin"><div class="field"><label for="signin-email">EMAIL</label><input id="signin-email" type="email" name="email" autocomplete="email" placeholder="Email address" required></div><button class="text-btn" type="submit">SEND LINK ↗</button><p class="notice" data-form-status role="status"></p></form></div></article>`,'signin')
}
async function render(){const path=route(),sequence=++renderSequence;try{let html;if(path==='intro')html=introPage();else if(path==='example')html=examplePage();else if(path.startsWith('space/'))html=await spacePage(path.slice(6));else if(path==='explore')html=await explore();else if(path==='mine')html=await mine();else if(path==='new')html=newPage();else if(path==='about')html=aboutPage();else if(path==='apply')html=applyPage();else if(path==='early-access')html=earlyAccessPage();else if(path==='privacy')html=privacyPage();else if(path==='signin')html=signInPage();else html=await explore();if(sequence===renderSequence&&route()===path){root.innerHTML=html;document.title=(path==='intro'?'Research workspace':path==='example'?'Example Space':path==='explore'?'Explore':path.startsWith('space/')?'Space':path==='mine'?'My Spaces':'Base')+' — Base'}}catch(err){if(sequence!==renderSequence||route()!==path)return;root.innerHTML=shell(`<div class="empty"><h3>Unable to load this page.</h3><p>${e(err.message)}</p><button class="btn ghost" data-action="retry">TRY AGAIN</button></div>`,'error')}}
const modal=(title,body)=>{document.querySelector('.dialog-backdrop')?.remove();const wrapper=document.createElement('div');wrapper.className='dialog-backdrop';wrapper.innerHTML=`<div class="dialog" role="dialog" aria-modal="true" aria-label="${e(title)}"><div class="dialog-header"><button class="text-btn" data-action="close-modal" aria-label="Close dialog">✕</button></div><h2>${e(title)}</h2>${body}</div>`;document.body.append(wrapper);wrapper.querySelector('input,textarea,select,button')?.focus()}
function modalForm(name,fields,action='SAVE'){modal(name,`<form data-form="${e(name.toLowerCase().replaceAll(' ','-'))}">${fields}<div class="form-actions"><button class="btn" type="submit">${e(action)} ↗</button><button class="btn ghost" data-action="close-modal" type="button">CANCEL</button></div><p class="notice" data-form-status role="status"></p></form>`)}
const field=(label,name,value='',opts='')=>`<div class="field"><label for="dialog-${e(name)}">${e(label)}</label><input id="dialog-${e(name)}" name="${e(name)}" value="${e(value||'')}" ${opts}></div>`
function currentId(){return route().startsWith('space/')?route().slice(6):null}
function value(form,key){return form.elements.namedItem(key)?.value?.trim()||''}
async function perform(fn,form){const button=form?.querySelector('button[type="submit"]');const status=form?.querySelector('[data-form-status]');if(button)button.disabled=true;if(status){status.classList.remove('error');status.textContent='Working…'}try{const result=await fn();document.querySelector('.dialog-backdrop')?.remove();return result}catch(err){if(status){status.textContent=err.message;status.classList.add('error')}else toast(err.message);return null}finally{if(button)button.disabled=false}}
root.addEventListener('click',async ev=>{
 const target=ev.target.closest('[data-action]');if(!target)return;const action=target.dataset.action;
 const id=currentId();
 if(action==='menu'){appState.mobileNav=!appState.mobileNav;await render();return}
 if(action==='account'){go('signin');return}
 if(action==='retry'){render();return}
 if(action==='check-membership'){try{await db.init();await render();toast(db.me().member?'Access active.':'Membership still pending.')}catch(error){toast(error.message)}return}
 if(action==='reset-demo'){if(confirm('Clear all local preview changes and restore sample Spaces?')){db.resetDemo();go('explore');toast('Preview reset')}return}
 if(action==='signout'){await db.signOut();go('explore');return}
 if(action==='view'){appState.view=target.dataset.view;render();return}
 if(action==='connect-space'){
  try{
   const available=await db.listLinkableSpaces(id)
   if(!available.length){toast('Create another Space to connect.');return}
   const options=available.map(s=>`<option value="${e(s.id)}">${e(s.title)} — ${e(s.visibility)}</option>`).join('')
   modalForm('Connect Space',`<div class="field"><label for="connected-target">Related Space</label><select name="target_space" id="connected-target" required>${options}</select></div><div class="field"><label for="connected-note">NOTE (OPTIONAL)</label><textarea id="connected-note" name="note" maxlength="500" placeholder=""></textarea></div><p class="micro"></p>`,'CONNECT')
  }catch(error){toast(error.message)}
  return
 }
 if(action==='disconnect-space'){
  if(!confirm('Remove this connection? The related Space will be unchanged.'))return
  try{await db.disconnectSpace(target.dataset.id);toast('Connection removed.');render()}catch(error){toast(error.message)}
  return
 }
 if(action==='import-space'){
  modalForm('Import Space',`<p class="micro">BASE SPACE JSON / V1 · IMPORTS AS A NEW PRIVATE SPACE</p><div class="field"><label for="base-import-file">SPACE JSON FILE</label><input id="base-import-file" name="file" type="file" accept=".json,application/json" required></div><p class="micro">Text, links and external images only. Native uploaded files require a future archive format.</p>`,'IMPORT')
  return
 }
 if(action==='restore-backup'){
  modalForm('Restore backup',`<p class="micro">BASE WORKING-CONTENT ZIP · CREATES A NEW PRIVATE SPACE</p><div class="field"><label for="base-restore-file">BACKUP ZIP FILE</label><input id="base-restore-file" name="file" type="file" accept=".zip,application/zip" required></div><p class="micro">Includes original uploaded images and PDFs. Releases, collaborator permissions and activity logs are not restored.</p>`,'RESTORE')
  return
 }
 if(action==='backup-space'){
  if(!id)return
  target.disabled=true
  try{
   const blob=await db.exportSpaceBackup(id)
   const space=await db.getSpace(id)
   const filename='base-'+(space.title.toLowerCase().replace(/[^a-z0-9_-]+/g,'-').slice(0,55)||'space')+'.backup.zip'
   const objectUrl=URL.createObjectURL(blob)
   try{
    const link=document.createElement('a')
    link.href=objectUrl;link.download=filename
    document.body.append(link);link.click();link.remove()
   }finally{setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)}
   toast('Backup ZIP prepared, including uploaded media.')
  }catch(error){toast(error.message)}
  finally{target.disabled=false}
  return
 }
 if(action==='export-space'){
  if(!id)return
  target.disabled=true
  try{
   const json=await db.exportPortableSpace(id)
   const filename='base-'+(JSON.parse(json).space.title.toLowerCase().replace(/[^a-z0-9_-]+/g,'-').slice(0,55)||'space')+'.base.json'
   const objectUrl=URL.createObjectURL(new Blob([json],{type:'application/json;charset=utf-8'}))
   try{
    const link=document.createElement('a')
    link.href=objectUrl;link.download=filename
    document.body.append(link);link.click();link.remove()
   }finally{setTimeout(()=>URL.revokeObjectURL(objectUrl),1000)}
   toast('Space JSON exported.')
  }catch(error){toast(error.message)}
  finally{target.disabled=false}
  return
 }
 if(action==='copy-link'){try{await navigator.clipboard.writeText(location.href);toast('Space link copied')}catch{toast('Select and copy the address from your browser.')}return}
 if(action==='revoke-collaborator'){
  if(!id)return
  const email=target.dataset.email
  if(!confirm('Revoke this collaborator’s access to this Space?'))return
  try{await db.revokeCollaborator(id,email);toast('Collaborator access revoked.');render()}catch(error){toast(error.message)}
  return
 }
 if(!id)return;
 if(action==='move-material'){
  target.disabled=true
  try{
   const changed=await db.moveMaterial(id,target.dataset.id,target.dataset.direction)
   if(changed){await render();toast('Material order updated.')}
  }catch(error){toast(error.message)}
  finally{target.disabled=false}
  return
 }
 if(action==='upload-media'){
  modalForm('Upload media',`<div class="field"><label for="base-media-file">Image or PDF</label><input id="base-media-file" name="file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf,.pdf" required></div><p class="micro">JPG / PNG / WEBP / PDF · 5 MB MAX</p>${field('Title (optional)','title','','maxlength="180"')}<div class="field"><label for="media-notes">CAPTION (OPTIONAL)</label><textarea id="media-notes" name="body" maxlength="10000"></textarea></div>`,'UPLOAD');return
 }
 if(['add-material','add-component','add-procedure'].includes(action)){modalForm('Add material',`<div class="field"><label>Type</label><select name="type" id="material-type"><option value="note">Note / text</option><option value="link">Web link</option><option value="image">Image URL</option><option value="component">System component</option><option value="procedure">Procedure / protocol</option></select></div>${field('Title','title','', 'maxlength="180" required')}${field('SOURCE URL','url','', 'type="url" placeholder="https://"')}<div class="field"><label>TEXT</label><textarea name="body" maxlength="10000" placeholder=""></textarea></div>`,'ADD TO SPACE');if(action==='add-component'||action==='add-procedure')document.querySelector('#material-type').value=action.slice(4);if(['note','link','image'].includes(target.dataset.kind))document.querySelector('#material-type').value=target.dataset.kind;return}
 if(action==='edit-material'){
  try{
   const space=await db.getSpace(id)
   if(!space?.can_edit)throw new Error('This Space is not editable.')
   const material=space.materials.find(m=>m.id===target.dataset.id)
   if(!material)throw new Error('Material not found.')
   const native=!!material.storage_path||material.type==='file'
   const textMaterial=['note','component','procedure'].includes(material.type)
   const typeLabel=native?'UPLOADED FILE':material.type.toUpperCase()
   const sourceField=!native&&!textMaterial?field('SOURCE URL','url',material.url||'','required type="url" maxlength="2048"'):''
   const bodyLabel=native?'CAPTION (OPTIONAL)':textMaterial?'TEXT':'DESCRIPTION (OPTIONAL)'
   modalForm('Edit material',`<p class="micro">${e(typeLabel)} · SOURCE AND MEDIA TYPE REMAIN UNCHANGED</p>${field('TITLE','title',material.title,'required maxlength="180"')}${sourceField}<div class="field"><label for="material-edit-body">${bodyLabel}</label><textarea id="material-edit-body" name="body" maxlength="10000" ${textMaterial?'required':''}>${e(material.body||'')}</textarea></div>`,'SAVE')
   document.querySelector('form[data-form="edit-material"]').dataset.materialId=material.id
  }catch(error){toast(error.message)}
  return
 }
 if(action==='edit-space'){const s=await db.getSpace(id);modalForm('Edit space',`${field('Title','title',s.title,'required maxlength="140"')}<div class="field"><label>DESCRIPTION</label><textarea name="summary" maxlength="2000">${e(s.summary||'')}</textarea></div>${field('COVER URL','cover_url',s.cover_url||'','type="url" placeholder="https://"')}<div class="field"><label>VISIBILITY</label><select name="visibility"><option value="private" ${s.visibility==='private'?'selected':''}>Private</option><option value="public" ${s.visibility==='public'?'selected':''}>Public</option></select></div>`);return}
 if(action==='invite'){modalForm('Invite collaborator',`${field('MEMBER EMAIL','email','','required type="email"')}<p class="muted"></p>`,'INVITE');return}
 if(action==='record-activity'){const releases=await db.listReleases(id);if(!releases.length){toast('Create a release first.');return}modalForm('Record activity',`${field('TITLE','title','','required maxlength="180"')}<div class="field"><label for="activity-details">DETAILS</label><textarea id="activity-details" name="details" maxlength="5000" placeholder=""></textarea></div><p class="micro">THE RECORD WILL BE ATTACHED TO RELEASE v${e(releases[0].version)}.0</p>`,'RECORD ACTIVITY');return}
 if(action==='release'){if(!confirm('Create an immutable release of the current Space?'))return;try{await db.releaseSpace(id);toast('A new release was created.');render()}catch(err){toast(err.message)}return}
 if(action==='fork'){if(!confirm('Fork this release as a new private Space?'))return;try{const next=await db.forkRelease(target.dataset.release);go('space/'+next);toast('Fork created. This is now your independent Space.')}catch(err){toast(err.message)}return}
 if(action==='remove-material'){if(!confirm('Remove this material from this Space?'))return;try{await db.removeMaterial(target.dataset.id);toast('Material removed.');render()}catch(err){toast(err.message)}}
})
document.addEventListener('click',ev=>{if(ev.target.matches('.dialog-backdrop')||ev.target.closest('[data-action="close-modal"]'))document.querySelector('.dialog-backdrop')?.remove()})
root.addEventListener('input',ev=>{
 if(ev.target.id==='material-search'){
  const query=ev.target.value.trim().toLowerCase()
  appState.materialSearch=query
  const cards=[...root.querySelectorAll('[data-material-search]')]
  let matching=0
  cards.forEach(card=>{card.hidden=!card.dataset.materialSearch.includes(query);if(!card.hidden)matching++})
  root.querySelectorAll('[data-action="move-material"]').forEach(button=>{button.hidden=!!query})
  const counter=root.querySelector('#material-search-count')
  if(counter)counter.textContent=matching+' / '+cards.length
  const empty=root.querySelector('#material-no-results')
  if(empty)empty.hidden=!query||matching!==0
 }
 if(ev.target.id==='space-search'){
  appState.search=ev.target.value
  db.listSpaces('explore').then(spaces=>{
   const el=root.querySelector('#cards')
   if(el)el.outerHTML=displaySpaces(spaces.filter(s=>(s.title+' '+s.summary).toLowerCase().includes(appState.search.toLowerCase())))
  }).catch(()=>{})
 }
})
document.addEventListener('submit',async ev=>{const form=ev.target.closest('[data-form]');if(!form)return;ev.preventDefault();const kind=form.dataset.form;const id=currentId();let done=null;
 if(kind==='new'){done=await perform(()=>db.createSpace({title:value(form,'title'),summary:value(form,'summary'),visibility:value(form,'visibility')}),form);if(done)go('space/'+done.id)}
 if(kind==='restore-backup'){
  done=await perform(async()=>{
   const file=form.elements.namedItem('file')?.files?.[0]
   return db.importSpaceBackup(file)
  },form)
  if(done){go('space/'+done);toast('Backup restored as an independent private Space.')}
 }
 if(kind==='import-space'){
  done=await perform(async()=>{
   const file=form.elements.namedItem('file')?.files?.[0]
   if(!file)throw new Error('Select a Base Space JSON file.')
   if(file.size>MAX_PORTABLE_BYTES)throw new Error('The Space file exceeds the 1.5 MB import limit.')
   const contents=await file.text()
   return db.importPortableSpace(contents)
  },form)
  if(done){go('space/'+done);toast('Space imported as a private copy.')}
 }

 if(kind==='add-material'){const type=value(form,'type');const url=value(form,'url');if(['link','image'].includes(type)&&!url){const status=form.querySelector('[data-form-status]');status.textContent='Enter a URL.';status.classList.add('error');return}if(['note','component','procedure'].includes(type)&&!value(form,'body')){const status=form.querySelector('[data-form-status]');status.textContent='Enter text.';status.classList.add('error');return}done=await perform(()=>db.addMaterial(id,{type,title:value(form,'title'),url:['note','component','procedure'].includes(type)?null:url,body:value(form,'body')||null}),form);if(done){toast('Material added');render()}}
 if(kind==='connect-space'){
   done=await perform(()=>db.connectSpace(id,value(form,'target_space'),value(form,'note')),form)
   if(done){toast('Spaces connected.');render()}
  }
  if(kind==='upload-media'){
   const file=form.elements.namedItem('file')?.files?.[0]
   done=await perform(async()=>{
    if(!file)throw new Error('Choose an image or PDF.')
    return db.addUploadedMaterial(id,file,{title:value(form,'title')||mediaTitle(file.name),body:value(form,'body')})
   },form)
   if(done){toast('Media uploaded.');render()}
  }
  if(kind==='edit-material'){
  done=await perform(()=>db.updateMaterial(id,form.dataset.materialId,{
   title:value(form,'title'),url:value(form,'url'),body:value(form,'body')
  }),form)
  if(done){toast('Material saved.');render()}
 }
 if(kind==='edit-space'){done=await perform(()=>db.updateSpace(id,{title:value(form,'title'),summary:value(form,'summary'),cover_url:value(form,'cover_url')||null,visibility:value(form,'visibility')}),form);if(done)render()}
 if(kind==='invite-collaborator'){done=await perform(()=>db.inviteCollaborator(id,value(form,'email')),form);if(done)toast(done.message)}
 if(kind==='record-activity'){const releases=await db.listReleases(id);done=await perform(()=>db.addOperationLog(id,releases[0]?.id,{title:value(form,'title'),details:value(form,'details')}),form);if(done){toast('Operational activity recorded');render()}}
 if(kind==='early-access'){
  const status=form.querySelector('[data-form-status]')
  if(value(form,'website')){status.textContent='Interest registered.';return}
  done=await perform(()=>db.registerEarlyAccess({
   email:value(form,'email'),
   practice:value(form,'practice'),
   intendedUse:value(form,'intendedUse'),
   source:(new URLSearchParams(location.search||'').get('ref')||'direct'),
   consent:form.elements.namedItem('consent')?.checked===true
  }),form)
  if(done){
   form.reset()
   status.textContent='Interest registered. We will contact you when access is available.'
  }
 }
 if(kind==='privacy-request'){
  const status=form.querySelector('[data-form-status]')
  if(value(form,'website')){status.textContent='Request received.';return}
  done=await perform(()=>db.requestEarlyAccessPrivacy({
   email:value(form,'email'),
   requestType:value(form,'requestType')
  }),form)
  if(done){form.reset();status.textContent='Request received. We will verify it by email.'}
 }
 if(kind==='signin'){done=await perform(async()=>{await db.signIn(value(form,'email'));return true},form);if(done)toast('Check your inbox for a sign-in link. Open it in this browser.')}
})
root.addEventListener('dragover',ev=>{
 if(ev.dataTransfer?.types?.includes('Files')&&ev.target.closest('[data-media-dropzone]')){
  ev.preventDefault()
  ev.dataTransfer.dropEffect='copy'
 }
})
root.addEventListener('drop',async ev=>{
 const target=ev.target.closest('[data-media-dropzone]')
 if(!target)return
 ev.preventDefault()
 const file=ev.dataTransfer?.files?.[0],spaceId=currentId()
 if(!file||!spaceId)return
 target.classList.add('uploading')
 try{
  await db.addUploadedMaterial(spaceId,file,{title:mediaTitle(file.name)})
  toast('Media uploaded.')
  render()
 }catch(error){toast(error.message)}
 finally{target.classList.remove('uploading')}
})
window.addEventListener('hashchange',()=>{appState.search='';appState.materialSearch='';appState.mobileNav=false;render()})
window.addEventListener('base-auth-changed',async()=>{await db.init();render()})
window.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelector('.dialog-backdrop')?.remove()})
await db.init();await render()
