// Web Push from the Mac: devices that asked for it get a notification when this Mac wants to send them
// a file, even with the site closed. The Mac keeps its own VAPID key pair and the list of devices;
// messages are encrypted for each device as RFC 8291 describes and signed as RFC 8292 describes.
const {createECDH,createHmac,createCipheriv,randomBytes,generateKeyPairSync,createPrivateKey,sign} = require('node:crypto')
const {homedir} = require('node:os')
const {join} = require('node:path')
const {readFileSync,writeFileSync,mkdirSync} = require('node:fs')

const folder = join(homedir(),'Library','Application Support','Perekin')
const file = join(folder,'push.json')
const contact = 'https://github.com/d1sna/perekin' // Push services want a way to reach whoever sends.
const encode = data => Buffer.from(data).toString('base64url')
const decode = text => Buffer.from(String(text),'base64url')
const hmac = (key,data) => createHmac('sha256',key).update(data).digest()
// Requests go only to the push services of the browsers, never to an address a page made up.
const services = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/

let store
function load() {
  if (store) return store
  try { store = JSON.parse(readFileSync(file,'utf8')) } catch { store = {} }
  if (!Array.isArray(store.devices)) store.devices = []
  if (!store.key) {
    store.key = generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey.export({format:'jwk'})
    save()
  }
  return store
}
function save() {
  mkdirSync(folder,{recursive:true})
  writeFileSync(file,JSON.stringify(store),{mode:0o600})
}
// The public key in the form browsers take as applicationServerKey: an uncompressed P-256 point.
function publicKey() {
  const {x,y} = load().key
  return encode(Buffer.concat([Buffer.from([4]),decode(x),decode(y)]))
}
function validSubscription(subscription) {
  try {
    const url = new URL(subscription.endpoint)
    return url.protocol === 'https:' && services.test(url.hostname) &&
      decode(subscription.keys.p256dh).length === 65 && decode(subscription.keys.auth).length === 16
  } catch { return false }
}
const tidy = (value,limit) => String(value || '').replace(/[\x00-\x1f]/g,'').slice(0,limit)

// This Mac's own number, so that other devices can recognise it across restarts.
function self() {
  if (!/^[a-z0-9]{16}$/.test(load().self || '')) { store.self = randomBytes(8).toString('hex'); save() }
  return store.self
}
// The page gets the devices this Mac has exchanged files with; `push` tells whether a device can be notified.
function snapshot() {
  const {devices, known = []} = load()
  return {key:publicKey(), self:self(), devices:known.map(({device,name,kind}) =>
    ({device, name, kind, push:devices.some(entry => entry.device === device)}))}
}
// A browser that clears its storage comes back with a new number, so a device with the same name and kind
// replaces the older entry instead of piling up next to it.
const sameDevice = (a, b) => a.device === b.device || (!!a.name && a.name === b.name && a.kind === b.kind)
// A device enters the list of known ones only after a real exchange with it.
function used(entry) {
  if (!entry || !/^[a-z0-9]{16}$/.test(entry.device || '') || entry.device === self()) return false
  const fresh = {device:entry.device, name:tidy(entry.name,40), kind:entry.kind === 'phone' ? 'phone' : 'computer'}
  const known = (load().known || []).filter(item => !sameDevice(item, fresh))
  known.unshift(fresh)
  store.known = known.slice(0,30)
  save()
  return true
}
function remember(entry) {
  if (!entry || !/^[a-z0-9]{16}$/.test(entry.device || '') || !validSubscription(entry.subscription)) return false
  const fresh = {device:entry.device, name:tidy(entry.name,40), kind:entry.kind === 'phone' ? 'phone' : 'computer'}
  const devices = load().devices.filter(known => !sameDevice(known, fresh))
  devices.unshift({...fresh,
    subscription:{endpoint:entry.subscription.endpoint, keys:{p256dh:entry.subscription.keys.p256dh, auth:entry.subscription.keys.auth}}})
  store.devices = devices.slice(0,20)
  save()
  return true
}
function unsubscribe(device) {
  const before = load().devices.length
  store.devices = store.devices.filter(known => known.device !== device)
  if (store.devices.length !== before) save()
}
function forget(device) {
  const before = load().devices.length + (store.known || []).length
  store.devices = store.devices.filter(known => known.device !== device)
  store.known = (store.known || []).filter(known => known.device !== device)
  if (store.devices.length + store.known.length !== before) save()
}

// RFC 8291: the message key comes from a fresh key pair of ours and the device's key and secret.
// `fixed` replaces the random key and salt with given ones, which is how the RFC's example is checked.
function encrypt(subscription, payload, fixed) {
  const device = decode(subscription.keys.p256dh)
  const local = createECDH('prime256v1')
  if (fixed) local.setPrivateKey(fixed.key); else local.generateKeys()
  const ours = local.getPublicKey()
  const salt = fixed ? fixed.salt : randomBytes(16)
  const shared = local.computeSecret(device)
  const material = hmac(hmac(decode(subscription.keys.auth),shared),
    Buffer.concat([Buffer.from('WebPush: info\0'),device,ours,Buffer.from([1])]))
  const base = hmac(salt,material)
  const key = hmac(base,Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0,16)
  const nonce = hmac(base,Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0,12)
  const cipher = createCipheriv('aes-128-gcm',key,nonce)
  // 0x02 marks the last (here the only) record.
  const sealed = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload),Buffer.from([2])])),cipher.final(),cipher.getAuthTag()])
  const header = Buffer.alloc(21)
  salt.copy(header,0)
  header.writeUInt32BE(4096,16)
  header[20] = ours.length
  return Buffer.concat([header,ours,sealed])
}
// RFC 8292: a short-lived token signed with our key tells the push service who is sending.
function authorization(endpoint) {
  const part = value => encode(JSON.stringify(value))
  const unsigned = part({typ:'JWT',alg:'ES256'}) + '.' +
    part({aud:new URL(endpoint).origin, exp:Math.floor(Date.now()/1000) + 12*3600, sub:contact})
  const signature = sign('sha256',Buffer.from(unsigned),{key:createPrivateKey({key:load().key,format:'jwk'}),dsaEncoding:'ieee-p1363'})
  return 'vapid t=' + unsigned + '.' + encode(signature) + ', k=' + publicKey()
}
// Returns 204 when the push service took the message, 410 when the device is gone, 502 otherwise.
async function call(device, message) {
  const entry = load().devices.find(known => known.device === device)
  if (!entry) return 410
  try {
    const response = await fetch(entry.subscription.endpoint, {method:'POST', signal:AbortSignal.timeout(10000),
      headers:{Authorization:authorization(entry.subscription.endpoint), 'Content-Encoding':'aes128gcm',
        'Content-Type':'application/octet-stream', TTL:'900', Urgency:'high'},
      body:encrypt(entry.subscription,JSON.stringify(message))})
    // The subscription is gone; the device itself stays known and is simply waited for from now on.
    if (response.status === 404 || response.status === 410) { unsubscribe(device); return 410 }
    return response.ok ? 204 : 502
  } catch { return 502 }
}

const lastCall = new Map()
async function json(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 16*1024) throw Error('too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
// `link` is the download page of the file shared right now; with it a tap on the notification starts the download.
async function handle(req,res,link) {
  if (req.url === '/push/remember') return res.writeHead(remember(await json(req)) ? 204 : 400).end()
  const device = String(req.headers['x-device'] || '')
  if (req.url === '/push/forget') { forget(device); return res.writeHead(204).end() }
  if (req.url === '/push/used') return res.writeHead(used(await json(req)) ? 204 : 400).end()
  if (req.url === '/push/call') {
    const asked = await json(req)
    // A notification passed on for another device carries no link: the file is not on this Mac.
    if (asked.relay) link = ''
    // One device is not notified more often than every few seconds, whoever asks.
    if (Date.now() - (lastCall.get(device) || 0) < 4000) return res.writeHead(429).end()
    lastCall.set(device, Date.now())
    return res.writeHead(await call(device,{title:tidy(asked.title,80), body:tidy(asked.body,200), action:tidy(asked.action,24), url:link || ''})).end()
  }
  return res.writeHead(404).end()
}
module.exports = {snapshot,handle,encrypt,authorization,publicKey}
