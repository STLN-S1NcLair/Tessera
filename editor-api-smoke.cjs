const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),fsp=require("node:fs/promises"),path=require("node:path"),os=require("node:os"),{execFile,spawn}=require("node:child_process"),{promisify}=require("node:util"),{pathToFileURL}=require("node:url"),readline=require("node:readline");
const exec=promisify(execFile);
(async()=>{
 const temp=await fsp.mkdtemp(path.join(os.tmpdir(),"tessera-ai-smoke-")),base=path.join(temp,"net.st1n.tessera","editor-api"),env={...process.env,LOCALAPPDATA:temp};let session=null,child=null;
 const scripts=path.resolve(".agents/skills/tessera/scripts"),cli=path.join(scripts,"tessera-cli.mjs");
 const browser=await chromium.launch({executablePath:[process.env.CHROMIUM_PATH,chromium.executablePath(),path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe")].filter(Boolean).find(p=>fs.existsSync(p)),headless:true,args:["--no-sandbox"]});
 const p=await browser.newPage({locale:"ja-JP",viewport:{width:1440,height:1000}});
 const errors=[];p.on("pageerror",e=>errors.push(e.message));
 async function heartbeat(){const file=path.join(base,"session.json"),tmp=file+".tmp";await fsp.writeFile(tmp,JSON.stringify({protocol:1,session,pid:123,updatedAt:Date.now()}));await fsp.rename(tmp,file)}
 await p.exposeFunction("testNative",async(cmd,args={})=>{
  switch(cmd){
  case "editor_startup_requested":return false;
  case "editor_start":session=args.session;await fsp.mkdir(path.join(base,session),{recursive:true});await heartbeat();return;
  case "editor_poll":if(args.session!==session)throw Error("inactive");await heartbeat();{const dir=path.join(base,session),files=await fsp.readdir(dir),file=files.find(f=>/^request-[a-f0-9-]+\.json$/.test(f));if(!file)return null;const raw=await fsp.readFile(path.join(dir,file),"utf8");await fsp.unlink(path.join(dir,file));return [file.slice(8,-5),raw]}
  case "editor_respond":{const file=path.join(base,session,"response-"+args.id+".json");await fsp.writeFile(file+".tmp",args.response);await fsp.rename(file+".tmp",file);return}
  case "editor_stop":session=null;await fsp.unlink(path.join(base,"session.json")).catch(()=>{});return;
  case "list_bridge_clients":return [];
  case "publish_palette_sync":return "fixture";
  default:throw Error("unexpected native call: "+cmd);
  }
 });
 await p.addInitScript(()=>{window.__TAURI_INTERNALS__={invoke:(...a)=>window.testNative(...a)}});
 await p.goto(pathToFileURL(path.resolve("dist/index.html")).href);await p.waitForFunction(()=>document.querySelectorAll("#previews canvas").length===5);
 const call=async(op,args={})=>JSON.parse((await exec(process.execPath,[cli,op,JSON.stringify(args)],{env,maxBuffer:32*1024*1024})).stdout);
 assert.equal((await call("status")).connected,false);
 await p.click("#editorApi");await p.waitForFunction(()=>document.querySelector("#editorApi").textContent==="AI ON");
 let initial=await call("get_state");assert.equal(initial.palettes.length,4);assert.equal(initial.palettes[0].name,"Deep Sky");
 const variant=await call("create_variant",{expectedRevision:initial.revision,paletteId:initial.activeId,name:"AI sample",patch:{count:5,outlineCount:2}});
 assert.equal(variant.palette.parentId,initial.activeId);await p.waitForFunction(id=>Tessera.getState().activeId===id,variant.palette.id);
 assert.equal(await p.locator("#count").inputValue(),"5");assert.equal(await p.locator("#outlineCount").inputValue(),"2");
 await assert.rejects(call("edit_palette",{expectedRevision:initial.revision,paletteId:variant.palette.id,patch:{count:8}}),/Revision conflict/);
 const edit=await call("edit_palette",{expectedRevision:variant.revision,paletteId:variant.palette.id,patch:{nodes:[{l:.18,c:.03,h:28},{l:.5,c:.12,h:40},{l:.8,c:.09,h:70}],count:6}});
 await p.waitForFunction(()=>document.querySelector("#count").value==="6");assert.equal(edit.palette.nodes.length,3);
 let undo=await call("undo",{expectedRevision:edit.revision});await p.waitForFunction(()=>document.querySelector("#count").value==="5");
 let redo=await call("redo",{expectedRevision:undo.revision});await p.waitForFunction(()=>document.querySelector("#count").value==="6");
 // Human editing changes the revision before any AI mutation can be accepted.
 await p.fill("#count","7");await p.locator("#count").press("Tab");await p.locator(".settings-pane .pane-head h2").click();await p.waitForFunction(()=>Tessera.getState().groups.find(g=>g.id===Tessera.getState().activeId).samples.length===7);
 await assert.rejects(call("edit_palette",{expectedRevision:redo.revision,paletteId:variant.palette.id,patch:{count:4}}),/Revision conflict/);
 const current=await call("get_state");assert.equal(current.palettes.find(g=>g.id===variant.palette.id).samples.length,7);
 const exported=path.join(temp,"preview.png");await call("export_preview",{path:exported,paletteId:variant.palette.id});assert.equal((await fsp.readFile(exported)).subarray(1,4).toString(),"PNG");await assert.rejects(call("export_preview",{path:exported}),/EEXIST/);
 const json=path.join(temp,"project.json");await call("export_project",{path:json});assert(JSON.parse(await fsp.readFile(json,"utf8")).groups.some(g=>g.name==="AI sample"));
 const sourceFile=exported;const imported=await call("import_texture",{expectedRevision:current.revision,path:sourceFile});assert.equal(imported.source.width,16);
 child=spawn(process.execPath,[path.join(scripts,"tessera-mcp.mjs")],{env,stdio:["pipe","pipe","pipe"]});const reader=readline.createInterface({input:child.stdout});let seq=0;const resolvers=new Map();
 reader.on("line",l=>{const msg=JSON.parse(l);resolvers.get(msg.id)?.(msg)});
 async function rpc(method,params={}){const id=++seq;const promise=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("MCP timed out")),25000);resolvers.set(id,m=>{clearTimeout(timer);resolvers.delete(id);resolve(m)})});child.stdin.write(JSON.stringify({jsonrpc:"2.0",id,method,params})+"\n");return await promise}
 const legacy=await rpc("initialize",{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"fixture",version:"1"}});assert.equal(legacy.result.protocolVersion,"2025-11-25");assert((await rpc("tools/list")).result.tools.some(t=>t.name==="edit_palette"));
 const meta={_meta:{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientInfo":{name:"fixture",version:"1"},"io.modelcontextprotocol/clientCapabilities":{}}};
 assert((await rpc("server/discover",meta)).result.supportedVersions.includes("2026-07-28"));assert.equal((await rpc("tools/list",meta)).result.resultType,"complete");
 const mcpState=(await rpc("tools/call",{...meta,name:"get_state",arguments:{}})).result.structuredContent;assert.equal(mcpState.revision,imported.revision);
 const mcpEdit=await rpc("tools/call",{name:"edit_palette",arguments:{expectedRevision:mcpState.revision,paletteId:variant.palette.id,patch:{name:"MCP renamed"}}});assert.equal(mcpEdit.result.structuredContent.palette.name,"MCP renamed");await p.waitForFunction(()=>document.querySelector(".group-row.active .group-name-text").textContent==="MCP renamed");
 await p.click("#editorApi");await p.waitForFunction(()=>document.querySelector("#editorApi").textContent==="AI OFF");assert.equal((await call("status")).connected,false);await assert.rejects(call("get_state"),/unavailable/);assert.deepEqual(errors,[]);
 console.log("PASS: actual CLI + stdio MCP against live Tessera UI, edit and undo/redo, human revision conflict, exported PNG/JSON, source import and opt-out");
 await browser.close();child.stdin.end();child=null;
})().catch(e=>{console.error(e);process.exit(1)});
