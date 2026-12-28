const page="4448cebe-31fb-8130-8324-d4492b560cbe";
const digest="4837b68a68fb2c160ec853abcbbb00bd59e186d2c7dd744d2019487fe0144100";
const encoder=new TextEncoder();
const marker="Encrypted inbox storage · LIFE OS";
const respond=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function notion(env,path,body){
 const res=await fetch("https://api.notion.com/v1/blocks/"+path,{
 method:body?"PATCH":"GET",
 headers:{Authorization:"Bearer "+env.NOTION_TOKEN,"Notion-Version":"2022-06-28","Content-Type":"application/json"},
 body:body?JSON.stringify(body):undefined});
 if(!res.ok)throw Error("Notion "+res.status);
 return res.json()
}
export async function onRequest({request,env}){
 if(request.method!=="POST")return respond({error:"POST only"},405);
 if(!request.headers.get("content-type")?.includes("application/json"))return respond({},415);
 let body;
 try{body=await request.json()}catch{return respond({},400)}
 const {key,text}=body||{};
 if(typeof key!=="string"||!/^[a-f0-9]{64}$/.test(key))return respond({},403);
 const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(key)));
 if(Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("")!==digest)return respond({},403);
 if(text!==undefined&&(typeof text!=="string"||text.length>16000||text.split("\n").length>500))return respond({error:"Invalid text"},400);
 try{
 const list=await notion(env,page+"/children?page_size=10");
 const block=list.results.find(b=>b.paragraph?.rich_text?.[0]?.plain_text?.startsWith(marker));
 if(!block)return respond({error:"Storage unavailable"},503);
 const raw=block.paragraph.rich_text.map(t=>t.plain_text).join("").slice(marker.length).trim();
 const aes=await crypto.subtle.importKey("raw",Uint8Array.from(key.match(/../g),s=>parseInt(s,16)),"AES-GCM",false,["encrypt","decrypt"]);
 let current={text:"",updated:null};
 if(raw){
 const bytes=Uint8Array.from(atob(raw),s=>s.charCodeAt(0));
 current=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12)},aes,bytes.slice(12))));
 }
 if(text===undefined)return respond(current);
 if(current.text!==text||!current.updated){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const encrypted=await crypto.subtle.encrypt({name:"AES-GCM",iv},aes,encoder.encode(JSON.stringify({text,updated:new Date().toISOString()})));
 const value=marker+"\n"+btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)));
 await notion(env,block.id,{paragraph:{rich_text:value.match(/[\s\S]{1,1800}/g).map(content=>({type:"text",text:{content}}))}});
 }
 return respond({ok:true});
 }catch(e){return respond({error:/^Notion \d+$/.test(e.message)?e.message:"Sync unavailable"},503)}
}
