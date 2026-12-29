import {onRequest as planner} from "./planner.js";
const reply=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function onRequest({request,env}){
 if(request.method!=="POST")return reply({},405);
 if(!request.headers.get("content-type")?.includes("application/json"))return reply({},415);
 try{
 const {key}=await request.json();
 const res=await planner({env,request:new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({key,device:"00000000-0000-0000-0000-000000000000"})})});
 if(!res.ok)return res;
 const enc=new TextEncoder();
 const aes=await crypto.subtle.importKey("raw",await crypto.subtle.digest("SHA-256",enc.encode("Planner v1 "+key)),"AES-GCM",false,["decrypt"]);
 const records=new Map();
 const {snapshots}=await res.json();
 for(const [id,payload] of snapshots){
 const b=Uint8Array.from(atob(payload.split(":")[1]),c=>c.charCodeAt(0));
 let plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:b.slice(0,12),additionalData:enc.encode(id)},aes,b.slice(12));
 if(payload.startsWith("g:"))plain=await new Response(new Response(plain).body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
 for(const [name,r] of Object.entries(JSON.parse(new TextDecoder().decode(plain)))){
 const old=records.get(name);
 if(!old||r.time>old.time||(r.time===old.time&&r.by>old.by))records.set(name,r);
 }
 }
 const date=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Helsinki",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 const tasks=Array.from(records.values(),r=>r.task).filter(t=>t?.d===date).sort((a,b)=>(a.m??1500)-(b.m??1500)).map(({name,m,g,done})=>({name,m,g,done}));
 return reply({date,tasks,connected:!!snapshots.length});
 }catch{return reply({},503)}
}