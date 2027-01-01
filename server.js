import http from 'node:http'
import crypto from 'node:crypto'
import {readFileSync} from 'node:fs'
const env=process.env
// No account variables needed. The password is made from LOLAN_ADMIN_KEY (same after every restart)
// and shown in the private Render logs. Without that key, a new random one is made at each start.
const derive=label=>env.LOLAN_ADMIN_KEY?crypto.createHmac('sha256',env.LOLAN_ADMIN_KEY).update(label).digest('base64url'):crypto.randomBytes(32).toString('base64url')
const SECRET=derive('session')
const ADMINS=[{email:'venolab@gmail.com',password:derive('login').slice(0,20),apps:['*']}]
console.log(`Dashboard login: ${ADMINS[0].email}  password: ${ADMINS[0].password}`)
const page=readFileSync(new URL('./index.html',import.meta.url))
const SITES={vidroom:'https://vidroom-cinema.netlify.app',lolan:'https://v3nolab.github.io/lolan-test',streamnet:'https://streamnt.netlify.app'}
const EXTRA=JSON.parse(env.EXTRA_APPS||'[]');for(const a of EXTRA) SITES[a.id]=a.url
const sent=[], log=[], fails=new Map()
const record=(who,what)=>{const e={at:new Date().toISOString(),who,what};log.unshift(e);log.length=Math.min(log.length,500);console.log(JSON.stringify(e))}
const hash=s=>crypto.createHash('sha256').update(String(s)).digest()
const sign=s=>crypto.createHmac('sha256',SECRET).update(s).digest('base64url')
const token=email=>{const p=Buffer.from(JSON.stringify({email,exp:Date.now()+36e5})).toString('base64url');return p+'.'+sign(p)}
function who(req){
 const [p,s]=(req.headers.authorization||'').replace('Bearer ','').split('.')
 if(!p||!s||!crypto.timingSafeEqual(hash(s),hash(sign(p)))) return null
 const {email,exp}=JSON.parse(Buffer.from(p,'base64url'))
 return exp>Date.now()?ADMINS.find(a=>a.email===email):null
}
const can=(a,id)=>a.apps.includes('*')||a.apps.includes(id)
const conf=id=>{const url=env[id.toUpperCase().replaceAll('-','_')+'_API_URL'],key=env[id.toUpperCase().replaceAll('-','_')+'_ADMIN_KEY'];return url&&key?{url:url.replace(/\/$/,''),key}:null}
async function call(id,path,method='GET',body){
 const c=conf(id)
 const r=await fetch(c.url+'/veno'+path,{method,body:body&&JSON.stringify(body),headers:{'x-veno-key':c.key,'content-type':'application/json'},signal:AbortSignal.timeout(60000)})
 if(r.status===404&&path==='/reports') return []
 if(!r.ok) throw new Error(`${id} returned ${r.status}`)
 return r.json()
}
const reachable=url=>fetch(url,{signal:AbortSignal.timeout(8000)}).then(r=>r.ok,()=>false)
const send=(res,code,body)=>{res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(body))}
const read=async req=>{let raw='';for await(const c of req){raw+=c;if(raw.length>5000) throw new Error('Body too large')}return JSON.parse(raw)}
// Files that make the dashboard installable
const PWA={
 '/manifest.webmanifest':['application/manifest+json',"{\"name\": \"Veno Dashboard\", \"short_name\": \"Veno\", \"id\": \"/\", \"start_url\": \"/\", \"scope\": \"/\", \"display\": \"standalone\", \"background_color\": \"#0b0b10\", \"theme_color\": \"#0b0b10\", \"icons\": [{\"src\": \"/icon-192.png\", \"sizes\": \"192x192\", \"type\": \"image/png\", \"purpose\": \"any\"}, {\"src\": \"/icon-512.png\", \"sizes\": \"512x512\", \"type\": \"image/png\", \"purpose\": \"any\"}, {\"src\": \"/icon-512.png\", \"sizes\": \"512x512\", \"type\": \"image/png\", \"purpose\": \"maskable\"}]}"],
 '/sw.js':['text/javascript',"self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(clients.claim()));self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>new Response('You are offline.',{headers:{'content-type':'text/plain'}})))})"],
 '/icon-192.png':['image/png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAMAAABlApw1AAAAYFBMVEWVYv+TYf+SYP6RYP+PXvuLXPeLXPaLXPSKXPWKW/SJW/OJW/KIW/J4UNRNNYctIEwaFSwNDBQNDBMMDBMMDBIMCxELCxELCxALCw8KCw8ICgsGCAcEBwQEBgMDBgIBBQATpDt0AAAFHUlEQVR42u2cbXObMBCEbRcaCKYYbGyDY/L//2WFJ5M0qW/Ry52bziyfE8Gj00qrRWZ1+s+vFQEIQAACEIAABCAAAQhAAAIQgAAEIAABCEAAAhCAAAQgAAEIQAACEIAABCAAAQhAAAIQ4PsB7DtwHUNvfESt7S0AhhdwXYdAguNwRe0N+gBD26CrHYMIjuNCc4M6wHGsV9kP4cpWv17bEID29RdqrfbvDm+AbmqyqhSubVa3Q+///P2wr7Ot1FqVNVOnr4HDpd48/xSu53XAPW+9sZbb2tSXg4GI26lZKd30tL/WAGDVTK0BQH8+1lkh3TXPdxfvMdSPuyqXmiqy+njuLdaBWXiVBFCFyFivpSAA12/bDPSbt4z7oa1BQ9vd2JsA4I6bZdx6q0lWQGABggBgCQJkjOaz0AKEmTlYgjJrLl4zaX/Z5blWAcIA3K2fxNmjWnveGnVDkT8FzGbhdtrde10lFh9K2LsXIgG6l2ZTgur7yBhKuNw0L50hANSfk/F4SG4iZEGPAIAlcDJe7j4o4fAChG8pBziAlx0dlHBWD6HPEwqALF2RL8sYSjjMxsUB9OcTKMHyJI4k7ApwOvfGAKlDAEk4eBGLAoB+YlGE3aXJSi0XEZkLoRIsyhithFEFiABwJRD9RJGXsBNR+WYXEV6AmGSum0AJcC+2+F+n7vQIALcUiRtCJ+M92NccRlHCRV4F2rj4bLSbanEglyieQBKu1nVMAeIAgJ94XtfXfYyEI1xEfDoNJvN5JEhSRBKOsHEJAMhPABkjCce4iHgAFBGBeAJJOCwMSn7BgRyNGE846WRleqahAoA8pTia3fohSbgIDIeTAeBwFlLGWcLS8uG5G1UE6MdWnFAEGQMP5WxcO/YPBYh5HHkvF2fj0gBQRHR3QIDVLzwMUgA4dfKqejeeABKew6Du9HAA4GvupIxIwt6hpCoA8hN38jWgmWgXkQgA1qV7m0NZwl5xkgEALMFXGQMJpxUgBQBYur/iCSDhaBuXDIAioi/uHkg4KgzSAUDC/BJPoL9MWMRSAcAG5XPKeHsxXyiGQUoAaIv4qWPnF/Ol1hsNTQA8tD/iCfnFvE8ebAgAJ5ePeAK8mPdK5A0BQET0RzwhSzg2DFIDABHRRzwBJBwbBikCyCvsu4yBhGPDID0A4Cfe97myhBNdhAoAOLr0ljICCQcekzIB6M/iAH/rXyBhN9We+38M4J5PLMEtngAJjCtA2iKmAgBSupuMZQnHp3GqAHiItMNeVHmqjdMCABGRGyPXUXoxnxIGqQKAEszxhBjh6RRAAwBERG67OwoKSQqDdAFAROR6Wdp2JoVBygDzARRxb1xL0UWuUgCdH0CAfCLDq9w3AQAR0ZNJGKQNgA+GmxZACQAeDDcIg9QB4CkigzBIHQAfiTVbxBQB4Cki/TBIHwCeItAPgwwA0AsM/TDIAABFRPphkAUAPBhuYuOUAfxVoKkATQB4Klk5DDIB8PUTei5CG8CzBLoF0P098eDhJ2IOeD8KAP60If1kkD0A/q2fZhhkNYQ8LJ2ijTMAQKeIVMMgK4DlEqgXQBkAHQxPOOD9OIAlS6dq40wA5IhINQyyA1j44bquizABmP2E+O2AStdFmADMJZA+uJCt9AugD+AmIvl7F9pTkAWAI5ikD45M+s9v8XWbXv7oi/7z8/tCBCAAAQhAAAIQgAAEIAABCEAAAhCAAAQgAAEIQAACEIAABCAAAQhAAAIQgAAEIID/9Rv+m8fyzum9CgAAAABJRU5ErkJggg==','base64')],
 '/icon-512.png':['image/png',Buffer.from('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
wDUEYBZIb5bCjyvUwDqCDBcHlwmBS4mALNCfLcCUCMFLiYAs0J8lwKwKFQASgkwzP3gEneBSwowTB5cKAUuJ8AgeXChFLicAMwK8S+HAR6fOwUIWwL6XhmTfiVMaQGYFeJfpMB5F4PXF4BZIf7FMVCtAlBMgL6PhEodA1UUoO+VMQVWwhQXoN8RgTLDAHUF6HeFePLF4CchQK95cLEUuKQAfebB1VLgmgL0uEI8+2Lw0xCgvxXi6ReDn4YA/eXB5VLgogL0tUL8stoxUFUB+hoRqDQMUFuAfvLggilwVQH6yYMLpsBlBegjD66YApcVoI8RgVrDAOUF4FeIV1gMfjoC8CvESywGPyEB8COhisdAlQWgV4jXWAx+SgLAIwKzUcUUuLIA7MqYSithTuURgObBRVPg0gKQeXDVFLi0AGQJqFwA6gqwzYMvLhEuvtUtAHUF2ObBo4sJwMWoaApcXIBufXcDcbfuFCAfj6vlHcJy9fikACkNe
EGo/PsvLcBTB/GkAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIACiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKIAogCiAKID3xD+UO6MJK6LEbAAAAAElFTkSuQmCC','base64')]
}
async function handle(req,res){
 const u=new URL(req.url,'http://x'), path=u.pathname
 if(PWA[path]){res.writeHead(200,{'content-type':PWA[path][0],'cache-control':'no-cache'});return res.end(PWA[path][1])}
 if(!path.startsWith('/api/')){res.writeHead(200,{'content-type':'text/html; charset=utf-8','x-frame-options':'DENY'});return res.end(page)}
 if(path==='/api/login'&&req.method==='POST'){
  const {email,password}=await read(req)
  const f=fails.get(email)
  if(f&&f.n>=5&&Date.now()-f.t<9e5) return send(res,429,{error:'Too many attempts. Wait 15 minutes.'})
  const a=ADMINS.find(a=>a.email===email)
  if(!a||!crypto.timingSafeEqual(hash(password),hash(a.password))){
   if(a) fails.set(email,{n:f&&Date.now()-f.t<9e5?f.n+1:1,t:Date.now()})
   return send(res,401,{error:'Wrong email or password.'})
  }
  fails.delete(email);record(email,'Signed in');return send(res,200,{token:token(email)})
 }
 const me=who(req)
 if(!me) return send(res,401,{error:'Sign in required.'})
 const mine=Object.keys(SITES).filter(id=>can(me,id))
 if(path==='/api/me') return send(res,200,{email:me.email,apps:me.apps,extra:EXTRA})
 if(path==='/api/logs') return send(res,200,me.apps.includes('*')?log:log.filter(e=>e.who===me.email))
 if(path==='/api/admins') return me.apps.includes('*')?send(res,200,ADMINS.map(a=>({email:a.email,apps:a.apps.join(', ')}))):send(res,403,{error:'Super administrators only.'})
 if(path==='/api/reports'){
  const ids=mine.filter(id=>conf(id)&&(!u.searchParams.get('app')||u.searchParams.get('app')===id))
  if(!ids.length) return send(res,503,{error:'No application is connected for this view yet.'})
  return send(res,200,(await Promise.all(ids.map(async id=>(await call(id,'/reports')).map(x=>({...x,app:id}))))).flat())
 }
 if(path==='/api/notifications'){
  if(req.method!=='POST') return send(res,200,sent.filter(n=>mine.includes(n.app)))
  const {app,title,message,userIds}=await read(req)
  if(!mine.includes(app)||!title||!message) return send(res,400,{error:'Choose an application and write a title and message.'})
  if(!conf(app)) return send(res,503,{error:'Application not connected.'})
  await call(app,'/notifications','POST',{title,message,userIds})
  sent.unshift({at:new Date().toISOString(),app,title,to:userIds?.length?userIds.join(', '):'Everyone'});record(me.email,`Sent "${title}" to ${app}`)
  return send(res,200,{ok:true})
 }
 const d=path.match(/^\/api\/apps\/([\w-]+)\/data\/([a-z-]+)$/)
 if(d){
  if(!mine.includes(d[1])) return send(res,403,{error:'You cannot view this application.'})
  if(!conf(d[1])) return send(res,503,{error:'Application not connected.'})
  return send(res,200,await call(d[1],'/data/'+d[2]))
 }
 const rr=path.match(/^\/api\/apps\/([\w-]+)\/reports\/([^/]+)\/resolve$/)
 if(rr&&req.method==='POST'){
  if(!mine.includes(rr[1])||!conf(rr[1])) return send(res,403,{error:'Not allowed.'})
  await call(rr[1],`/reports/${rr[2]}/resolve`,'POST');record(me.email,`Resolved a report in ${rr[1]}`);return send(res,200,{ok:true})
 }
 if(path==='/api/stats') return send(res,200,await Promise.all(mine.map(async id=>{
  const online=await reachable(SITES[id])
  const s=conf(id)?await call(id,'/stats').catch(()=>({})):{}
  return {id,online,connected:!!conf(id),users:s.users??null,active:s.active??null,activity:s.activity??null,checkedAt:new Date().toISOString()}
 })))
 if(path==='/api/users'){
  const ids=mine.filter(id=>conf(id)&&(!u.searchParams.get('app')||u.searchParams.get('app')===id))
  if(!ids.length) return send(res,503,{error:'No application is connected for this view yet.'})
  const lists=await Promise.all(ids.map(async id=>(await call(id,'/users?q='+encodeURIComponent(u.searchParams.get('q')||''))).map(x=>({...x,app:id}))))
  return send(res,200,lists.flat())
 }
 const m=path.match(/^\/api\/apps\/([\w-]+)\/users\/([^/]+)\/(suspend|restore)$/)
 if(m&&req.method==='POST'){
  const [,id,user,action]=m
  if(!mine.includes(id)) return send(res,403,{error:'You cannot manage this application.'})
  if(!conf(id)) return send(res,503,{error:'Application not connected.'})
  await call(id,`/users/${user}/${action}`,'POST')
  record(me.email,`${action} user ${decodeURIComponent(user)} in ${id}`)
  return send(res,200,{ok:true})
 }
 send(res,404,{error:'Not found'})
}
http.createServer((q,r)=>handle(q,r).catch(e=>{console.error(e.message);send(r,502,{error:'The request failed. Check the server logs.'})})).listen(env.PORT||3000)
