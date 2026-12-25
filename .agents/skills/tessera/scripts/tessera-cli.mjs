#!/usr/bin/env node
import {operation} from "./transport.mjs";
import {tools,validate} from "./schema.mjs";
import fs from "node:fs/promises";
const [name,...rest]=process.argv.slice(2);
try{
 if(!name||name==="--help"||name==="help"||name==="tools"){console.log(JSON.stringify({usage:"node tessera-cli.mjs <operation> [JSON | --stdin]",tools},null,2));}
 else{
  let input;if(rest[0]==="--stdin"){if(rest.length!==1)throw Error("Use only --stdin");const chunks=[];let size=0;for await(const chunk of process.stdin){size+=chunk.length;if(size>32*1024*1024)throw Error("Input too large");chunks.push(chunk)}input=Buffer.concat(chunks).toString("utf8")}else{if(rest.length>1)throw Error("Use one JSON argument or --stdin");input=rest[0]||"{}"}
  const args=validate(name,JSON.parse(input));const result=await operation(name,args);console.log(JSON.stringify(result,null,2));
 }
}catch(e){console.error(JSON.stringify({error:e.message||String(e)}));process.exitCode=1}
