const http = require('node:http')
const {networkInterfaces} = require('node:os')
const {randomBytes} = require('node:crypto')
const {readFileSync} = require('node:fs')
const QRCode = require('../vendor/QRCode')
const level = require('../vendor/QRCode/QRErrorCorrectLevel')
const pagePath = require('node:path').join(__dirname, 'index.html')
const dev = process.argv.includes('--dev')
// PORT pins the control page to a fixed address (the Mac app relies on it); without it a free port is picked.
const uiPort = Number(dev ? process.env.DEV_PORT || 43133 : process.env.PORT || 0)
if (!Number.isInteger(uiPort) || uiPort < 0 || uiPort > 65535 || (dev && !uiPort))
  throw Error((dev ? 'DEV_PORT' : 'PORT') + ' must be an integer between 1 and 65535.')
const page = dev ? null : readFileSync(pagePath)
const instance = randomBytes(12).toString('hex')
function revision(html) {
  return instance + '-' + require('node:crypto').createHash('sha256').update(html).digest('hex')
}
function devPage() {
  const html = readFileSync(pagePath, 'utf8')
  const script = `<script id="dev-reload">
    async function checkVersion() {
      try {
        const response = await fetch('/dev/version', {cache:'no-store'})
        if (document.getElementById('prepare')?.hidden && response.ok && await response.text() !== '${revision(html)}') {
          location.reload()
          return
        }
      } catch { /* Retry once the server is back. */ }
      setTimeout(checkVersion, 1000)
    }
    setTimeout(checkVersion, 1000)
  </script>`
  return html.replace('</html>', script + '</html>')
}
const addresses = Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
  entries.filter(e => !e.internal && e.family === 'IPv4' &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(e.address))
    .map(e => ({name, ip:e.address})))
const ip = process.env.LAN_IP || addresses.find(a => /^en\d+$/.test(a.name))?.ip || addresses[0]?.ip
if (!addresses.some(a => a.ip === ip)) {
  console.error(process.env.LAN_IP
    ? 'LAN_IP=' + process.env.LAN_IP + ' is not a private IPv4 address of this Mac. Available: ' + (addresses.map(a=>a.name+' '+a.ip).join(', ') || 'none')
    : 'No local network found. Connect the Mac to Wi-Fi or to a phone hotspot and start again.')
  process.exit(1)
}
const {open} = require('node:fs/promises')
const {constants} = require('node:fs')
const {pipeline} = require('node:stream/promises')
const {basename, isAbsolute} = require('node:path')
const execFile = require('node:util').promisify(require('node:child_process').execFile)
let current, busy = false, generation = 0
const downloads = new Set()
function revoke() {
  generation++
  if (current?.temp) retire(current)
  current = null
  for (const response of downloads) response.destroy()
  downloads.clear()
}
function server(handler) {
  return http.createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    try { await handler(req,res) }
    catch { if (!res.headersSent) res.writeHead(400); res.end() }
  })
}
function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header)
  if (!match || (!match[1] && !match[2]) || !size) return null
  const last = size - 1n
  if (!match[1]) {
    const suffix = BigInt(match[2])
    return suffix ? {first:suffix >= size ? 0n : size-suffix,last} : null
  }
  const first = BigInt(match[1])
  const end = match[2] ? BigInt(match[2]) : last
  return first <= end && first <= last ? {first,last:end < last ? end : last} : null
}
const receive = require('./receive.cjs')
const push = require('./push.cjs')
const lanOrigin = () => 'http://'+ip+':'+lan.address().port
function createShare(fields) {
  const path = '/f/'+randomBytes(24).toString('base64url')
  const url = lanOrigin()+path
  const share = {path, url, svg:qrSvg(url+'/view'), opened:false, active:0, delivered:0, ...fields}
  resetProgress(share)
  return share
}
function shareState(share) {
  return {url:share.url, svg:share.svg, size:String(share.stat.size), name:basename(share.filename),
    opened:share.opened, active:share.active, delivered:share.delivered}
}
// Progress is tracked per part of the file, not per request: mobile browsers download with several
// parallel range requests and re-request parts, and each part of the file must count only once.
const PART = 256 * 1024
function resetProgress(share) {
  share.parts = new Uint8Array(Math.ceil(Number(share.stat.size) / PART))
  share.delivered = 0
}
function counted(share, offset) {
  const size = Number(share.stat.size)
  return async function* (source) {
    for await (const chunk of source) {
      yield chunk
      const last = Math.floor((offset + chunk.length - 1) / PART)
      for (let part = Math.floor(offset / PART); part <= last; part++) {
        if (share.parts[part]) continue
        share.parts[part] = 1
        share.delivered = Math.min(size, share.delivered + Math.min(PART, size - part * PART))
      }
      offset += chunk.length
    }
  }
}
const lan = server(async (req,res) => {
  if (req.url.startsWith('/r/')) return receive.remote(req,res,lanOrigin())
  const share = current
  if (share && req.method === 'GET' && (req.url === share.path+'/view' || req.url === share.path+'/view?auto')) {
    share.opened = true
    return receive.sendPage(res,200,'download',{name:basename(share.filename),size:String(share.stat.size)})
  }
  if (!share || req.url !== share.path || !['GET','HEAD'].includes(req.method))
    return req.method === 'GET' ? receive.sendPage(res,404,'gone') : res.writeHead(404).end()
  const handle = share.temp || await open(share.filename, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const stat = await handle.stat({bigint:true})
    if (current !== share || stat.dev !== share.stat.dev ||
        stat.ino !== share.stat.ino || stat.size !== share.stat.size || stat.mtimeNs !== share.stat.mtimeNs)
      return res.writeHead(410).end()
    const name = encodeURIComponent(basename(share.filename)).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))
    const etag = '"' + share.path.slice(3) + '"'
    const headers = {'Content-Type':'application/octet-stream', 'Content-Length':String(stat.size),
      'Content-Disposition':"attachment; filename*=UTF-8''"+name, 'Accept-Ranges':'bytes', 'ETag':etag}
    let range
    if (req.method === 'GET' && req.headers.range && (!req.headers['if-range'] || req.headers['if-range'] === etag)) {
      range = byteRange(req.headers.range, stat.size)
      if (!range) return res.writeHead(416, {'Content-Range':'bytes */'+stat.size,'Accept-Ranges':'bytes'}).end()
      headers['Content-Range'] = 'bytes '+range.first+'-'+range.last+'/'+stat.size
      headers['Content-Length'] = String(range.last-range.first+1n)
    }
    res.writeHead(range ? 206 : 200,headers)
    if (req.method === 'HEAD') return res.end()
    downloads.add(res)
    const options = range ? {start:Number(range.first),end:Number(range.last)} : {}
    // A download from the first byte with nothing else in flight is a fresh attempt.
    if (!share.active && !options.start) resetProgress(share)
    share.opened = true
    share.active++
    try {
      if (share.temp) {
        share.readers++
        try {
          await pipeline(readTemporary(handle, options.start || 0, options.end ?? Number(stat.size)-1), counted(share, options.start || 0), res)
        } finally {
          share.readers--
          if (share.retired) retire(share)
        }
      } else {
        await pipeline(handle.createReadStream(options), counted(share, options.start || 0), res)
      }
    } finally {
      share.active--
    }
  } finally {
    downloads.delete(res)
    if (!share.temp) await handle.close()
  }
})
function qrSvg(url) {
  const qr = new QRCode(-1, level.M)
  qr.addData(url)
  qr.make()
  const size = qr.getModuleCount()
  let path = ''
  for (let y=0;y<size;y++) for(let x=0;x<size;x++) if(qr.isDark(y,x)) path += 'M'+(x+4)+' '+(y+4)+'h1v1h-1z'
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(size+8)+' '+(size+8)+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+path+'"/></svg>'
}
// Positional reads let simultaneous Range requests share an anonymous disk file.
async function* readTemporary(handle, offset, end) {
  while (offset <= end) {
    const buffer = Buffer.allocUnsafe(Math.min(256 * 1024, end-offset+1))
    const {bytesRead} = await handle.read(buffer,0,buffer.length,offset)
    if (!bytesRead) throw Error('Unexpected end of file')
    offset += bytesRead
    yield buffer.subarray(0,bytesRead)
  }
}
function retire(share) {
  share.retired = true
  if (!share.readers && !share.closed) {
    share.closed = true
    share.temp.close().catch(console.error)
  }
}
const {statfs, unlink} = require('node:fs/promises')
const {tmpdir} = require('node:os')
const {join} = require('node:path')
let pending
function abandon(upload) {
  if (pending === upload) pending = null
  clearTimeout(upload.timer)
  upload.request?.destroy()
  if (upload.handle) upload.handle.close().catch(console.error)
}
async function drop(req,res) {
  if (req.url === '/drop/start') {
    if (busy || pending || current)
      return res.writeHead(409).end()
    const raw = req.headers['x-size']
    if (!/^\d+$/.test(raw || '')) return res.writeHead(400).end()
    const size = BigInt(raw)
    const name = basename(decodeURIComponent(req.headers['x-name'] || '')).replace(/[\x00-\x1f\x7f\\]/g,'_') || 'File'
    const upload = {size,name,key:randomBytes(24).toString('hex')}
    pending = upload
    try {
      const disk = await statfs(tmpdir(),{bigint:true})
      if (disk.bavail*disk.bsize < size) { abandon(upload); return res.writeHead(507).end() }
      upload.timer = setTimeout(()=>abandon(upload),60000)
      return res.end(upload.key)
    } catch (error) { abandon(upload); throw error }
  }
  const key = req.headers['x-upload-key']
  if (req.url === '/drop/abort' && current?.uploadKey && current.uploadKey === key) {
    revoke(); return res.writeHead(204).end()
  }
  const upload = pending
  if (!upload || key !== upload.key) return res.writeHead(403).end()
  if (req.url === '/drop/abort') { abandon(upload); return res.writeHead(204).end() }
  if (req.url !== '/drop/body' || upload.request || req.headers['content-length'] !== String(upload.size))
    return res.writeHead(400).end()
  upload.request = req
  clearTimeout(upload.timer)
  req.setTimeout(120000,()=>req.destroy())
  let handle
  try {
    const path = join(tmpdir(),'perekin-'+randomBytes(24).toString('hex'))
    handle = await open(path,'wx+',0o600)
    await unlink(path) // macOS frees the storage even if the process is killed.
    if (pending !== upload) return
    upload.handle = handle
    await handle.writeFile(req)
    const stat = await handle.stat({bigint:true})
    if (stat.size !== upload.size || pending !== upload || res.destroyed) return res.writeHead(400).end()
    const share = createShare({filename:upload.name,stat,temp:handle,readers:0,uploadKey:key})
    current = share
    handle = null
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(shareState(share)))
  } catch (error) {
    if (!res.destroyed) res.writeHead(error.code==='ENOSPC'?507:400).end()
  } finally {
    req.setTimeout(0)
    if (pending===upload) pending=null
    if (handle) await handle.close()
  }
}
let origin, lastPagePoll = 0
// The web version: devices open it to show up in the list, so the page offers its address and a QR code for it.
const siteUrl = 'https://d1sna.github.io/perekin/'
let site
// Devices on one network find each other in a public PeerJS room named after a hash of the network's
// public address, the same way the web version does. The page joins it; the server only works out the name.
let lobby = ''
async function findLobby() {
  let address = ''
  try {
    const found = /^ip=(.+)$/m.exec(await (await fetch('https://1.1.1.1/cdn-cgi/trace', {signal:AbortSignal.timeout(5000)})).text())
    if (found) address = found[1]
  } catch {}
  if (!address) try {
    address = (await (await fetch('https://api.ipify.org?format=json', {signal:AbortSignal.timeout(5000)})).json()).ip || ''
  } catch {}
  lobby = address ? 'perekin-lobby2-' + require('node:crypto').createHash('sha256').update('perekin nearby ' + address).digest('hex').slice(0, 24) : ''
}
findLobby()
setInterval(findLobby, 10 * 60 * 1000).unref()
const ui = server(async (req,res) => {
  // The page is bound to one origin; send localhost visitors to it instead of a blank 403.
  if (req.method === 'GET' && req.headers.host === 'localhost:'+ui.address().port)
    return res.writeHead(302,{Location:origin+req.url}).end()
  if ('http://'+req.headers.host !== origin) return res.writeHead(403).end()
  // Lets the Mac app see that the server is up and whether a page is currently showing it.
  if (req.method === 'GET' && req.url === '/alive')
    return res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({ui:Date.now()-lastPagePoll < 4000}))
  if (req.method === 'GET' && req.url === '/state') {
    if (req.headers['sec-fetch-site']) lastPagePoll = Date.now()
    site = site || {url:siteUrl, svg:qrSvg(siteUrl)}
    const state = {host:ip, lobby, site, push:push.snapshot(), share:current ? shareState(current) : null, receive:receive.snapshot()}
    return res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify(state))
  }
  if (dev && req.method === 'GET' && req.url === '/dev/version')
    return res.writeHead(200, {'Content-Type':'text/plain'}).end(revision(readFileSync(pagePath)))
  if(req.method==='GET' && req.url==='/') {
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' https://unpkg.com; img-src data:; connect-src 'self' https://0.peerjs.com wss://0.peerjs.com; frame-ancestors 'none'; base-uri 'none'")
    return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(dev ? devPage() : page)
  }
  if(req.method!=='POST' || req.headers.origin!==origin) return res.writeHead(403).end()
  if(req.url==='/receive/start') return receive.start(res,lanOrigin(),qrSvg)
  if(req.url==='/receive/cancel') return receive.cancel(res)
  if(req.url==='/receive/reveal') return receive.reveal(res)
  if(req.url.startsWith('/incoming/')) return receive.incoming(req,res)
  if(req.url.startsWith('/push/')) return push.handle(req,res,current ? current.url+'/view?auto' : '')
  if(req.url.startsWith('/drop/')) return drop(req,res)
  if(req.url==='/cancel') { revoke(); return res.writeHead(204).end() }
  if(req.url!=='/share') return res.writeHead(404).end()
  if(busy || pending) return res.writeHead(409).end()
  const selection = generation
  busy = true
  try {
    let filename
    if (req.headers['x-file-path']) {
      filename = decodeURIComponent(req.headers['x-file-path'])
    } else {
      const prompt = req.headers['x-lang'] === 'ru' ? 'Выберите файл для отправки' : 'Choose a file to send'
      // Activating first keeps the dialog from opening behind the browser window.
      const script = 'try\nactivate\nreturn POSIX path of (choose file with prompt "'+prompt+'")\non error number -128\nreturn ""\nend try'
      const {stdout} = await execFile('/usr/bin/osascript',['-e',script])
      filename = stdout.replace(/\n$/, '')
      if (!filename) return res.writeHead(204).end()
    }
    if (!isAbsolute(filename)) return res.writeHead(400).end()
    const handle = await open(filename, constants.O_RDONLY | constants.O_NONBLOCK)
    let stat
    try { stat = await handle.stat({bigint:true}) } finally { await handle.close() }
    if (!stat.isFile()) return res.writeHead(400).end()
    if (selection !== generation || res.destroyed) return res.writeHead(409).end()
    revoke()
    current = createShare({filename,stat})
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(shareState(current)))
  } finally { busy = false }
})
// Started by the Mac app: stop with it even if the app is killed and cannot stop the server itself.
if (process.env.EXIT_WITH_PARENT) {
  const parent = process.ppid
  setInterval(() => { if (process.ppid !== parent) process.exit(0) }, 2000).unref()
}
lan.requestTimeout = 0
ui.requestTimeout = 0 // Uploads use an inactivity timeout instead of a total duration limit.
lan.listen(0,ip,() => ui.listen(uiPort,'127.0.0.1',() => {
  origin = 'http://127.0.0.1:'+ui.address().port
  console.log('Open on the Mac: '+origin+'/')
  console.log('Network for the other device: '+ip+' (available addresses: '+addresses.map(a=>a.name+' '+a.ip).join(', ')+')')
}))
