import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
const MAX=32*1024*1024;
const pngSig=Buffer.from([137,80,78,71,13,10,26,10]);
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const root=()=>path.join(process.platform==="win32"?(process.env.LOCALAPPDATA||path.join(os.homedir(),"AppData","Local")):process.platform==="darwin"?path.join(os.homedir(),"Library","Application Support"):(process.env.XDG_DATA_HOME||path.join(os.homedir(),".local","share")),"net.st1n.tessera","editor-api");
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function bounded(file,max=MAX){const s=await fs.lstat(file);if(!s.isFile()||s.size>max)throw Error("Invalid or oversized local file");const b=await fs.readFile(file);if(b.length>max)throw Error("File exceeds limit");return b}
async function marker(){
 const base=root(),r=await fs.lstat(base);if(!r.isDirectory()||r.isSymbolicLink())throw Error("Invalid editor directory");
 const raw=JSON.parse((await bounded(path.join(base,"session.json"),1024)).toString("utf8"));if(raw.protocol!==1||!uuid.test(raw.session)||typeof raw.updatedAt!=="number"||Date.now()-raw.updatedAt>5000||raw.updatedAt>Date.now()+5000)throw Error("No active Tessera editor session");
 const dir=path.join(base,raw.session),stat=await fs.lstat(dir);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error("Invalid session directory");return {...raw,dir};
}
export async function status(){try{const m=await marker();return {connected:true,protocol:m.protocol,pid:m.pid}}catch{return {connected:false,message:"Start Tessera and enable AI ON in the toolbar."}}}
async function remove(file){try{await fs.unlink(file)}catch(e){if(e.code!=="ENOENT")throw e}}
async function atomicRequest(file,text){const tmp=file+".tmp";try{await fs.writeFile(tmp,text,{encoding:"utf8",flag:"wx"});await fs.rename(tmp,file)}finally{await remove(tmp)}}
export async function request(operation,args={},signal){
 let m;try{m=await marker()}catch{throw Error("Tessera editor unavailable. Start Tessera and enable AI ON.")}
 if(signal?.aborted)throw Error("Request cancelled");
 const id=crypto.randomUUID(),rq=path.join(m.dir,"request-"+id+".json"),rp=path.join(m.dir,"response-"+id+".json"),expiresAt=Date.now()+20000;
 const message=JSON.stringify({protocol:1,session:m.session,id,expiresAt,operation,arguments:args});if(Buffer.byteLength(message)>MAX)throw Error("Request exceeds 32 MiB");
 await atomicRequest(rq,message);
 try{
  while(Date.now()<expiresAt&&!signal?.aborted){
   let data;
   try{data=await bounded(rp)}catch(e){if(e.code!=="ENOENT")throw e}
   if(data){
    const response=JSON.parse(data.toString("utf8"));if(response.protocol!==1||response.id!==id||response.session!==m.session)throw Error("Invalid editor response");
    if(!response.ok)throw Error(response.error||"Editor rejected request");return response.result;
   }
   await delay(100);
  }
  throw Error("Editor request expired or cancelled. Read get_state before retrying; the operation may already have completed.");
 }finally{await remove(rq);await remove(rp)}
}
function checkPath(v){if(typeof v!=="string"||!v.trim()||v.includes("\0"))throw Error("A file path is required");return path.resolve(v)}
async function explicitWrite(file,bytes,overwrite=false){
 const target=checkPath(file);if(!overwrite){await fs.writeFile(target,bytes,{flag:"wx"});return target}
 const tmp=path.join(path.dirname(target),".tessera-"+crypto.randomUUID()+".tmp");
 try{await fs.writeFile(tmp,bytes,{flag:"wx"});await fs.rename(tmp,target)}finally{await remove(tmp)}return target
}
export async function operation(name,args={},signal){
 if(!args||typeof args!=="object"||Array.isArray(args))throw Error("Arguments must be an object");
 if(name==="status")return status();
 if(name==="import_texture"){
  const p=checkPath(args.path),bytes=await bounded(p,16*1024*1024);if(!bytes.subarray(0,8).equals(pngSig))throw Error("Import expects a PNG file");
  return request(name,{expectedRevision:args.expectedRevision,name:args.name??path.basename(p),png:"data:image/png;base64,"+bytes.toString("base64")},signal)
 }
 if(name==="export_project"||name==="export_preview"){
  const file=checkPath(args.path);if(args.overwrite!==undefined&&typeof args.overwrite!=="boolean")throw Error("overwrite must be boolean");
  const result=await request(name==="export_project"?"get_project":"get_preview",args.paletteId?{paletteId:args.paletteId}:{},signal);
  const bytes=name==="export_project"?Buffer.from(JSON.stringify(result.project,null,2)+"\n"):Buffer.from(result.png.split(",")[1],"base64");
  const target=await explicitWrite(file,bytes,args.overwrite===true);return {path:target,bytes:bytes.length,revision:result.revision};
 }
 return request(name,args,signal);
}
