const page="4448cebe-31fb-8130-8324-d4492b560cbe";
const digest="4837b68a68fb2c160ec853abcbbb00bd59e186d2c7dd744d2019487fe0144100";
const encoder=new TextEncoder();
const marker="Planner v1 ";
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
 const {device}=body;
 if(typeof device!=="string"||!/^[-a-f0-9]{36}$/.test(device))return respond({},400);
 if(text!==undefined&&(typeof text!=="string"||text.length>170000||!/^g?[.:][A-Za-z0-9+/]+=*$/.test(text)))return respond({},400);
 try{
 const list=await notion(env,page+"/children?page_size=100");
 if(list.has_more)throw Error();
 const snapshots=[];
 let own;
 for(const block of list.results){
   const value=block.paragraph?.rich_text?.map(t=>t.plain_text).join("");
   if(!value?.startsWith(marker))continue;
   const [id,payload]=value.slice(marker.length).split("\n");
   snapshots.push([id,payload]);
   if(id===device)own=block.id;
 }
 if(text!==undefined){
   const value=marker+device+"\n"+text;
   const paragraph={rich_text:value.match(/[\s\S]{1,1800}/g).map(content=>({type:"text",text:{content}}))};
   if(own)await notion(env,own,{paragraph});
   else await notion(env,page+"/children",{children:[{object:"block",type:"paragraph",paragraph}]});
 }
 return respond({snapshots});
 }catch{return respond({},503)}
}
