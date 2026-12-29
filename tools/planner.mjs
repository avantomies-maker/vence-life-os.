// Node 22+, curl. Secret on stdin only. Times are local to Helsinki.
// Read: node tools/planner.mjs '{"date":"2026-12-29","from":480,"to":1320,"min":60}'
// Inbox: {"date":""}. Group g: 0 Inbox, 1 Health, 2 Family, 3 Home, 4 Business.
// Preview: {"action":"add","name":"Уборка","date":"2026-12-29","m":960,"len":60,"g":3}
// Move: {"action":"move","id":"UUID","date":"2026-12-30","m":600}
// Commit with commit:true and revision from preview. One writer at a time.
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createHash,createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
const device='c6b46988-322d-412a-bb25-691682d54031'
function check(ok,msg){if(!ok)throw Error(msg)}
export function plan(records,q){
 const date=q.date
 check(date===''||typeof date==='string'&&/^\d{4}-\d\d-\d\d$/.test(date)&&!isNaN(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date,'Invalid date')
 const rev=createHash('sha256').update(JSON.stringify(Object.entries(records).sort(([a],[b])=>a<b?-1:a>b?1:0))).digest('hex')
 const entries=Object.entries(records).filter(([,r])=>r.task)
 const day=entries.map(([,r])=>r.task).filter(t=>t.d===date).sort((a,b)=>(a.m??1500)-(b.m??1500))
 const busy=day.filter(t=>t.m!=null)
 const {from=480,to=1320,min=15}=q
 check([from,to,min].every(Number.isInteger)&&from>=0&&from<to&&to<=1440&&min>0,'Invalid range')
 const free=[]
 let cursor=from
 if(date)for(const t of [...busy,{m:to,len:0}]){
  if(Math.min(to,t.m)-cursor>=min)free.push([cursor,Math.min(to,t.m)])
  cursor=Math.max(cursor,t.m+t.len)
 }
 if(!q.action||q.action==='read')return {date,revision:rev,day,free}
 check(['move','add'].includes(q.action),'Unknown action')
 const old=q.action==='move'?entries.find(([,r])=>r.task.id===q.id):null
 if(q.action==='move')check(old&&!old[1].task.done,'Missing or completed task')
 const t=old?{...old[1].task}:{id:randomUUID(),name:q.name?.trim(),g:q.g??0,h:q.h??-1,len:60,done:false}
 check(typeof t.name==='string'&&t.name.length>0&&t.name.length<=500,'Invalid title')
 check(Number.isInteger(t.g)&&t.g>=0&&t.g<=4&&Number.isInteger(t.h)&&t.h>=-1&&t.h<=3,'Invalid group/habit')
 t.d=date
 t.m=date?(Object.hasOwn(q,'m')?q.m:t.m??null):null
 t.len=q.len??t.len
 check((date||q.m==null)&&Number.isInteger(t.len)&&t.len>=15&&t.len<=1440&&(t.m===null||Number.isInteger(t.m)&&t.m>=0&&t.m+t.len<=1440),'Invalid time')
 if(!old)check(!day.some(x=>x.name.trim().toLowerCase()===t.name.toLowerCase()&&x.m===t.m),'Duplicate')
 const conflicts=busy.filter(x=>x.id!==t.id&&t.m!==null&&t.m<x.m+x.len&&x.m<t.m+t.len)
 if(!q.commit)return {preview:t,revision:rev,conflicts}
 check(q.commit===true&&q.revision===rev,'Schedule changed; preview again')
 check(!conflicts.length||q.allowOverlap===true,'Overlap')
 const id=old?.[0]??'t:'+t.id
 const time=Math.max(Date.now(),(records[id]?.time||0)+1)
 return {id,record:{task:t,time,by:device}}
}
export async function run(key,q,exchange){
 check(/^[0-9a-f]{64}$/.test(key),'Invalid key')
 const aes=createHash('sha256').update('Planner v1 '+key).digest()
 async function read(){
  const records=Object.create(null),own=Object.create(null)
  const {snapshots}=await exchange({device,key})
  for(const [by,payload] of snapshots){
   const b=Buffer.from(payload.split(':')[1],'base64')
   const dec=createDecipheriv('aes-256-gcm',aes,b.subarray(0,12))
   dec.setAAD(Buffer.from(by));dec.setAuthTag(b.subarray(-16))
   const raw=Buffer.concat([dec.update(b.subarray(12,-16)),dec.final()])
   for(const [id,r] of Object.entries(JSON.parse(payload.startsWith('g:')?gunzipSync(raw):raw))){
    for(const map of by===device?[records,own]:[records]){
     const prev=map[id]
     if(!prev||r.time>prev.time||r.time===prev.time&&r.by>prev.by)map[id]=r
    }
   }
  }
  return {records,own}
 }
 const {records,own}=await read()
 const result=plan(records,q)
 if(!result.record)return result
 own[result.id]=result.record
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',aes,iv)
 c.setAAD(Buffer.from(device))
 const text='g:'+Buffer.concat([iv,c.update(gzipSync(JSON.stringify(own))),c.final(),c.getAuthTag()]).toString('base64')
 check(text.length<=170000,'Storage limit')
 await exchange({key,device,text})
 const saved=(await read()).records[result.id]
 check(JSON.stringify(saved)===JSON.stringify(result.record),'Unverified. Read before retrying.')
 return {saved:saved.task}
}
function api(body){
 const res=spawnSync('curl',['-fsS','--max-time','25','-H','Content-Type: application/json','--data-binary','@-','https://vence-life-os.pages.dev/api/planner'],{input:JSON.stringify(body),maxBuffer:20000000})
 check(res.status===0,'Network or authorization failed. Read before retrying.')
 return JSON.parse(res.stdout)
}
if(import.meta.main){
 try{console.log(JSON.stringify(await run(readFileSync(0,'utf8').trim(),JSON.parse(process.argv[2]),api)))}
 catch(e){console.error(e.message);process.exitCode=1}
}
