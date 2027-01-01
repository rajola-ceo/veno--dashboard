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
async function handle(req,res){
 const u=new URL(req.url,'http://x'), path=u.pathname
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
