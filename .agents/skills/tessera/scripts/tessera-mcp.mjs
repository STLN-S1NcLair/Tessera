#!/usr/bin/env node
import {createInterface} from "node:readline";
import {operation} from "./transport.mjs";
import {tools,validate} from "./schema.mjs";
const versions=["2026-07-28","2025-11-25","2025-06-18","2025-03-26","2024-11-05"],serverInfo={name:"tessera-editor",version:"1.0.0"},capabilities={tools:{}};
const pending=new Map(),write=message=>process.stdout.write(JSON.stringify(message)+"\n");
const response=(id,result)=>write({jsonrpc:"2.0",id,result}),error=(id,code,message,data)=>write({jsonrpc:"2.0",id,error:{code,message,...(data?{data}:{})}});
const info={"io.modelcontextprotocol/serverInfo":serverInfo},instructions="Enable AI ON in Tessera. Read get_state before edits; use the returned expectedRevision, refresh on conflict, and export files only when requested.";
const rl=createInterface({input:process.stdin,terminal:false,crlfDelay:Infinity});
rl.on("line",async line=>{
 if(Buffer.byteLength(line)>32*1024*1024){error(null,-32600,"Request too large");return}
 let req;try{req=JSON.parse(line)}catch{error(null,-32700,"Parse error");return}
 if(!req||req.jsonrpc!=="2.0"||typeof req.method!=="string"){error(req?.id??null,-32600,"Invalid request");return}
 if(!Object.hasOwn(req,"id")){if(req.method==="notifications/cancelled")pending.get(req.params?.requestId)?.abort();return}
 const id=req.id,params=req.params||{},modern=params._meta?.["io.modelcontextprotocol/protocolVersion"]==="2026-07-28";
 const requested=params._meta?.["io.modelcontextprotocol/protocolVersion"];
 if(requested&&!versions.includes(requested)){error(id,-32022,"Unsupported protocol version",{supported:versions,requested});return}
 const meta=modern?{resultType:"complete",_meta:info}:{};
 try{
  if(req.method==="initialize"){const v=params.protocolVersion;response(id,{protocolVersion:versions.slice(1).includes(v)?v:"2025-11-25",capabilities,serverInfo,instructions});return}
  if(req.method==="server/discover"){response(id,{resultType:"complete",supportedVersions:versions,capabilities,_meta:info,instructions,ttlMs:300000,cacheScope:"private"});return}
  if(req.method==="ping"){response(id,modern?{_meta:info}:{});return}
  if(req.method==="tools/list"){response(id,{...meta,tools,...(modern?{ttlMs:300000,cacheScope:"private"}:{})});return}
  if(req.method==="tools/call"){
   if(pending.has(id)){error(id,-32600,"Duplicate request ID");return}
   const controller=new AbortController();pending.set(id,controller);
   try{
    const data=await operation(params.name,validate(params.name,params.arguments||{}),controller.signal);
    if(controller.signal.aborted)return;
    if(params.name==="get_preview"){
      const {png,...detail}=data;const imageData=png.split(",")[1];if(imageData.length>2*1024*1024)throw Error("Preview too large for inline display; use export_preview");response(id,{...meta,content:[{type:"text",text:JSON.stringify(detail)},{type:"image",mimeType:"image/png",data:imageData}],structuredContent:detail,isError:false});
    }else{response(id,{...meta,content:[{type:"text",text:JSON.stringify(data)}],structuredContent:data,isError:false})}
   }catch(e){if(!controller.signal.aborted)response(id,{...meta,content:[{type:"text",text:e.message||String(e)}],isError:true})}finally{pending.delete(id)}return
  }
  error(id,-32601,"Method not found");
 }catch(e){error(id,-32603,e.message||String(e))}
});
rl.on("close",()=>{for(const c of pending.values())c.abort()});
