const net = require('node:net')
const {spawn} = require('node:child_process')
const port = 43127
const url = 'http://127.0.0.1:' + port
const probe = net.createServer()
probe.once('error', async error => {
  if (error.code !== 'EADDRINUSE') throw error
  try {
    const r = await fetch(url+'/dev/version', {signal:AbortSignal.timeout(1200),redirect:'error'})
    if (r.ok && /^[a-f0-9]{24}-[a-f0-9]{64}$/.test(await r.text())) {
      console.log('Dev is already running. Open on the Mac: '+url+'/')
      return
    }
  } catch {}
  console.error('Port '+port+' is used by another service. Check the listener: lsof -nP -iTCP:'+port+' -sTCP:LISTEN')
  process.exitCode = 1
})
probe.listen(port,'127.0.0.1',()=>probe.close(()=>{
  const child = spawn(process.execPath,['--watch','mobile-server.cjs','--dev'],{cwd:__dirname,stdio:'inherit',env:{...process.env,DEV_PORT:String(port)}})
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>child.kill(signal))
  child.once('exit',code=>{process.exitCode=code ?? 0})
}))
