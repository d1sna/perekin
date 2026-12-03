const {homedir} = require('node:os')
const {basename,extname,join} = require('node:path')
const {randomBytes} = require('node:crypto')
const {mkdir,statfs,mkdtemp,open} = require('node:fs/promises')
const {linkSync,rmSync} = require('node:fs')
const downloads = join(homedir(),'Downloads')
const {readFileSync} = require('node:fs')
const {execFile} = require('node:child_process')
const startWindow = 5*60*1000 // An unused receive link closes after five minutes.
let session
const partials=new Set()
function json(res,state) {
  return res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(state))
}
// The page for the other device is one file; the mode and its data travel as attributes of <html>.
function sendPage(res,code,mode,data={}) {
  const attrs=Object.entries(data).map(([key,value])=>' data-'+key+'="'+encodeURIComponent(value).replace(/'/g,'%27')+'"').join('')
  const html=readFileSync(join(__dirname,'receive.html'),'utf8').replace('data-mode="upload"','data-mode="'+mode+'"'+attrs)
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
  return res.writeHead(code,{'Content-Type':'text/html; charset=utf-8'}).end(html)
}
function snapshot() {
  const s=session
  if(!s)return {phase:'off'}
  const waiting=s.phase==='waiting'
  return {phase:s.phase, name:s.name, bytes:s.bytes, size:s.size,
    url:waiting?s.url:undefined, svg:waiting?s.svg:undefined,
    expiresIn:waiting?Math.max(0,Math.ceil((s.expires-Date.now())/1000)):undefined}
}
function start(res,origin,qrSvg) {
  if(session && ['waiting','saving'].includes(session.phase))return res.writeHead(409).end()
  const route='/r/'+randomBytes(32).toString('base64url')
  const s={route,phase:'waiting',url:origin+route,svg:qrSvg(origin+route),expires:Date.now()+startWindow}
  s.timer=setTimeout(()=>{if(s.phase==='waiting')s.phase='expired'},startWindow)
  s.timer.unref()
  session=s
  return json(res,snapshot())
}
function cancel(res) {
  if(session){
    clearTimeout(session.timer)
    if(session.phase==='saving')session.req.destroy()
    session.phase='cancelled'
    session=null
  }
  return res.writeHead(204).end()
}
function reveal(res) {
  const s=session
  if(!s || s.phase!=='done')return res.writeHead(409).end()
  execFile('/usr/bin/open',['-R',join(downloads,s.name)],()=>{})
  return res.writeHead(204).end()
}
function safeName(raw) {
  let name=basename(decodeURIComponent(raw || '').replaceAll('\\','/')).normalize('NFC')
    .replace(/[\x00-\x1f\x7f:\u202a-\u202e\u2066-\u2069]/g,'_').replace(/^[. ]+|[. ]+$/g,'')
  // Leave room for a collision suffix within the filesystem component limit.
  let result=''
  for(const c of name){if(Buffer.byteLength(result+c)>210)break;result+=c}
  return result || 'File'
}
function publish(source,name) {
  const ext=extname(name), stem=name.slice(0,name.length-ext.length)
  for(let i=0;;i++){
    const candidate=i ? stem+' ('+i+')'+ext : name
    try {linkSync(source,join(downloads,candidate));return candidate}
    catch(e){if(e.code!=='EEXIST')throw e}
  }
}
function clean(dir) {
  if(!dir)return
  rmSync(dir,{recursive:true,force:true})
  partials.delete(dir)
}
process.on('exit',()=>{for(const dir of partials)clean(dir)})
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>process.exit(0))
async function remote(req,res,origin) {
  const s=session
  if(!s || req.url!==s.route || s.phase!=='waiting')
    return req.method==='GET' ? sendPage(res,404,'gone') : res.writeHead(404).end()
  if('http://'+req.headers.host!==origin)return res.writeHead(403).end()
  if(req.method==='GET')return sendPage(res,200,'upload')
  if(req.method!=='POST' || req.headers.origin!==origin || !req.headers['x-file-name'])return res.writeHead(403).end()
  const len=req.headers['content-length']
  if(!/^\d+$/.test(len || ''))return res.writeHead(411).end()
  const name=safeName(req.headers['x-file-name'])
  // Claim the single-use session before the first asynchronous operation.
  s.phase='saving';s.name=name;s.size=len;s.bytes=0;s.req=req
  clearTimeout(s.timer)
  req.setTimeout(120000,()=>req.destroy())
  let dir,handle
  try {
    await mkdir(downloads,{recursive:true})
    const disk=await statfs(downloads,{bigint:true})
    if(disk.bavail*disk.bsize < BigInt(len))throw Object.assign(Error(),{code:'ENOSPC'})
    if(session!==s)throw Error()
    dir=await mkdtemp(join(downloads,'.anydrop-incoming-'))
    partials.add(dir)
    const path=join(dir,'partial')
    handle=await open(path,'wx',0o600)
    async function* chunks(){
      for await(const chunk of req){
        if(session!==s)throw Error()
        yield chunk
        s.bytes+=chunk.length
      }
    }
    await handle.writeFile(chunks())
    if(BigInt(s.bytes)!==BigInt(len))throw Error()
    await handle.sync()
    await handle.close();handle=null
    if(session!==s || res.destroyed)throw Error()
    s.name=publish(path,name)
    s.phase='done'
    return json(res,{name:s.name})
  }catch(e){
    if(session===s)s.phase=e.code==='ENOSPC'?'space':'failed'
    if(!res.destroyed)res.writeHead(e.code==='ENOSPC'?507:400).end()
  }finally{
    req.setTimeout(0)
    s.req=null
    try{await handle?.close()}finally{clean(dir)}
  }
}
module.exports={snapshot,sendPage,start,cancel,reveal,remote}
