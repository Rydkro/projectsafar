import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {randomBytes,randomInt} from 'node:crypto'
const html=readFileSync(new URL('../../app/dist/index.html',import.meta.url))
const {instance:{exports:w}}=await WebAssembly.instantiate(readFileSync(new URL('../../app/web/rydkro_core.wasm',import.meta.url)))
const users=['customer','rider','auto','cab','new','second','admin']
const sessions=new Map()
const codes=new Map()
const id=()=>randomBytes(24).toString('hex')
createServer(async(req,res)=>{
function send(obj,status=200){
res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'})
res.end(JSON.stringify(obj))
}
try{
if(!['127.0.0.1:8787','localhost:8787'].includes(req.headers.host)||req.headers.origin&&!['http://127.0.0.1:8787','http://localhost:8787'].includes(req.headers.origin))return send({error:"Local demo only"},403)
if(req.method==='GET'&&req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html)}
if(req.url.startsWith('/trip/'))return res.end('The live trip page needs the demo with MySQL.')
if(req.url==='/api/status')return send({demo:true,temporary:true})
if(req.method!=='POST'||!req.headers['content-type']?.includes('application/json'))return send({error:'Missing route'},404)
let raw=''
for await(const chunk of req){raw+=chunk;if(raw.length>65536)throw Error()}
const data=JSON.parse(raw)
const time=Math.floor(Date.now()/1000)
if(req.url==='/api/session'){
const uid=data.id
if(!users.includes(uid))throw Error()
if(data.mode==='test-send'&&uid!=='admin'){
const code=String(randomInt(100000,1000000))
codes.set(uid,{code,until:time+300,attempts:0})
return send({test_code:code})
}
if(data.mode==='test-verify'){
let entry=codes.get(uid)
if(!entry||entry.until<=time||entry.attempts++>=5||entry.code!==data.code)return send({error:'Invalid or expired code'},401)
codes.delete(uid)
}else if(data.mode!=='demo')throw Error()
const token=id()
sessions.set(token,uid)
return send({token})
}
const token=req.headers.authorization?.replace(/^Bearer /,'')
const who=sessions.get(token)
if(!who)return send({error:'Sign in again'},401)
if(data.op==='logout'){sessions.delete(token);return send({})}
if(req.url!=='/api/action'||data.op==='reset')throw Error()
const bytes=Buffer.from(JSON.stringify({...data,who,time,nonce:id(),secret:String(randomInt(1000,10000))}))
const ptr=w.reserve(bytes.length)
new Uint8Array(w.memory.buffer,ptr,bytes.length).set(bytes)
const pos=w.run()
const reply=JSON.parse(Buffer.from(w.memory.buffer,pos,w.size()).toString())
send(reply,reply.error?400:200)
}catch{send({error:'Invalid test request'},400)}
}).listen(8787,'127.0.0.1',()=>console.log('Rydkro temporary demo on http://127.0.0.1:8787. Leave this window open.'))
