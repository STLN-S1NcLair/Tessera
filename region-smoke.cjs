const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path"),os=require("node:os"),{pathToFileURL}=require("node:url");
(async()=>{
 const browser=await chromium.launch({executablePath:[process.env.CHROMIUM_PATH,chromium.executablePath(),path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe")].filter(Boolean).find(p=>require("node:fs").existsSync(p)),headless:true,args:["--no-sandbox"]});
 const page=await browser.newPage({locale:"ja-JP",viewport:{width:1440,height:1000}});const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.join(__dirname,"dist","index.html")).href);
 await page.waitForSelector("#ramp .color-tile");
 await page.evaluate(()=>{
   const c=document.createElement("canvas");c.width=c.height=16;const ctx=c.getContext("2d");ctx.fillStyle="#344556";ctx.fillRect(0,0,16,16);
   const bytes=Array.from(atob(c.toDataURL("image/png").split(",")[1]),c=>c.charCodeAt(0));
   let ack="",regions=[{id:"a",name:"Region A",mask:[[0,0,2],[1,0,2],[4,4,2]],paletteId:"",layers:["one"],first:1,last:1,pixels:6,roles:{"1122867":0},unknown:{"104840":3}},{id:"b",name:"Region B",mask:[[8,8,3]],paletteId:"",layers:["one"],first:1,last:1,pixels:3,roles:{},unknown:{}}];
   const layers=[{id:"one",name:"Base",editable:true},{id:"two",name:"Detail",editable:true}];
   window.liveWrites=[];
   window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
     if(cmd==="publish_palette_sync"){window.liveWrites.push(JSON.parse(args.snapshot));return "fixture"}
     if(cmd==="read_bridge_sheet")return bytes;
     if(cmd==="list_bridge_clients"){
       const p=window.liveWrites.at(-1),q=p.control,a=q.action;
       if(a&&a.token!==ack){ack=a.token;const r=regions.find(r=>r.id===a.id);
        if(a.type==="configure")Object.assign(r,Object.fromEntries(Object.entries(a).filter(([k])=>["paletteId","name","layers","first","last"].includes(k))));
        if(a.type==="resolve")delete r.unknown[a.color];
        if(a.type==="split")regions.push({...r,id:"c",name:"Split",mask:[[4,4,2]]});
       }
       return [JSON.stringify({format:"TesseraBridgeClient",version:1,id:"fixture",session:p.session,timestamp:Math.floor(Date.now()/1000),docToken:"1",ready:true,regionTool:true,name:"Fixture",layer:"Base",width:16,height:16,phase:q.clientId?(q.mode==="commit"?"stopped":q.mode==="apply"?"applied":"preview"):"idle",ack:q.revision,regionAck:ack,regions,layers,frameCount:3,imageReady:!!q.clientId,imageVersion:1})];
     }
   }};
 });
 await page.evaluate(()=>window.openLegacyManagedSync());await page.waitForFunction(()=>document.getElementById("sheetClient").value==="fixture");await page.click("#sheetConnect");
 await page.waitForFunction(()=>document.querySelectorAll(".sheet-region-row").length===2);
 const palettes=await page.evaluate(()=>Tessera.getState().groups.map(g=>g.id));
 let a=page.locator(".sheet-region-row").nth(0),b=page.locator(".sheet-region-row").nth(1);
 await a.locator("select").first().selectOption(palettes[0]);await page.waitForFunction(id=>document.querySelector(".sheet-region-row select").value===id,palettes[0]);
 await page.waitForTimeout(650);await b.locator("select").first().selectOption(palettes[1]);await page.waitForTimeout(650);
 await page.click("#sheetApply");await page.waitForFunction(()=>window.liveWrites.some(p=>p.control.mode==="apply"));
 await a.locator("summary").click();await a.locator("select[multiple]").selectOption(["one","two"]);await a.locator('input[type="number"]').last().fill("3");await a.locator("button[title='対象レイヤーとフレームを反映']").click();
 await page.waitForFunction(()=>window.liveWrites.some(p=>p.control.action?.last===3&&p.control.action?.layers?.length===2));await page.waitForTimeout(650);
 await a.locator("button[title='パレットに追加']").click();
 await page.waitForFunction(()=>window.liveWrites.some(p=>p.catalog.palettes.some(v=>v.colors.includes("#019988"))&&p.control.action?.type==="resolve"));await page.waitForTimeout(650);
 assert.equal(await a.locator(".region-unknown small").count(),0);
 await page.screenshot({path:path.join(os.tmpdir(),"tessera-region-ui-review.png")});
 await page.click("#sheetConnect");await page.waitForFunction(()=>document.querySelectorAll(".sheet-region-row").length===0);
 assert.deepEqual(errors,[]);console.log("PASS: actual Tessera UI, native regions, palette assign, multiple layers/frames, pin and resolve, disconnect");await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
