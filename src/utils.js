export function escapeHtml(value='') {return String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
export function safeUrl(value){
 if(typeof value!=='string')return null
 const input=value.trim()
 try{
  if(/^https?:\/\/[^\s/\\]/i.test(input))return new URL(input).href
  if(!/^(?:\.\/)?assets\/study-[1-4]\.svg$/.test(input))return null
  const url=new URL(input,typeof document!=='undefined'?document.baseURI:location.origin+'/')
  return ['http:','https:'].includes(url.protocol)?url.href:null
 }catch{return null}
}
export function shortDate(value){try{return new Date(value).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})}catch{return ''}}
export function initials(value){return String(value||'?').trim().split(/\s+/).slice(0,2).map(x=>x[0]?.toUpperCase()||'').join('')}
