const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path"),os=require("node:os"),{pathToFileURL}=require("node:url");
(async()=>{
 const browser=await chromium.launch({executablePath:[process.env.CHROMIUM_PATH,chromium.executablePath(),path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe")].filter(Boolean).find(p=>require("node:fs").existsSync(p)),headless:true,args:["--no-sandbox"]});
 const page=await browser.newPage({locale:"ja-JP",viewport:{width:1440,height:1000}});const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.join(__dirname,"dist","index.html")).href);
 await page.waitForSelector("#ramp .color-tile");assert.equal(await page.locator("#modes button,#countSlider,#outlineCountSlider").count(),0);assert.equal(await page.locator("#outlineCount").inputValue(),"0");assert(await page.evaluate(()=>{const ids=["blend","count","baseColor","outlineCount"];const y=ids.map(id=>document.getElementById(id).getBoundingClientRect().top);return Math.max(...y)-Math.min(...y)<12}));
 await page.evaluate(()=>{
  const c=document.createElement("canvas");c.width=c.height=16;const ctx=c.getContext("2d");ctx.fillStyle="#112233";ctx.fillRect(0,0,5,16);ctx.fillStyle="#445566";ctx.fillRect(5,0,6,16);ctx.fillStyle="#778899";ctx.fillRect(11,0,5,16);
  const bytes=Array.from(atob(c.toDataURL("image/png").split(",")[1]),c=>c.charCodeAt(0));let imports=[],ack="",num=0;
  window.importWrites=[];
  window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
   if(cmd==="publish_palette_sync"){window.importWrites.push(JSON.parse(args.snapshot));return "fixture"}
   if(cmd==="read_bridge_import")return bytes;
   if(cmd==="list_bridge_clients"){
    const p=window.importWrites.at(-1),q=p.control,a=q.action;
    if(a&&a.token!==ack){ack=a.token;const r=imports[0];if(a.type==="capture")imports.push({id:String(++num),layer:"Fixture",frame:1,width:16,height:16,colors:["#112233","#445566","#778899"],paletteId:"",manual:{},previewReady:true});
      if(a.type==="assign")r.paletteId=a.paletteId;if(a.type==="revert")imports=[];
    }
    if(q.mode==="commit")imports=[];
    return [JSON.stringify({format:"TesseraBridgeClient",version:1,importTool:true,session:p.session,id:"fixture",docToken:"1",timestamp:Math.floor(Date.now()/1000),ready:true,selectionReady:true,name:"Fixture",layer:"Layer",frame:1,phase:q.mode==="commit"?"stopped":"preview",ack:q.revision,imports,importAck:ack})];
   }
  }};
 });
 const palettes=await page.evaluate(()=>Tessera.getState().groups.map(g=>g.id));
 await page.click("#compareTargetButton");await page.locator('input[data-compare-target="'+palettes[2]+'"]').check();await page.keyboard.press("Escape");await page.click("#liveSync");await page.waitForFunction(id=>window.importWrites.some(x=>x.control.action?.type==="assign"&&x.control.action.paletteId==="__tessera_selection:"+id),palettes[0]);
 await page.waitForFunction(()=>document.querySelector("#selectionStatus").textContent==="同期中");
 assert.equal(await page.locator("#selectionTarget").textContent(),"Deep Sky");assert.equal(await page.locator("#liveSync").textContent(),"LIVE OFF");
 const captureTokens=await page.evaluate(()=>new Set(window.importWrites.filter(x=>x.control.action?.type==="capture").map(x=>x.control.action.token)).size);assert.equal(captureTokens,1);
 const forest=page.locator('.preview-card[data-preview="'+palettes[2]+'"] .preview-viewport');await forest.click();await page.waitForFunction(id=>window.importWrites.some(x=>x.control.action?.type==="assign"&&x.control.action.paletteId==="__tessera_selection:"+id),palettes[2]);
 await page.waitForFunction(()=>document.querySelector("#selectionTarget").textContent==="Forest");
 await page.fill("#outlineCount","2");await page.locator("#outlineCount").press("Tab");await page.waitForTimeout(500);
 assert(await page.evaluate(()=>{const ids=["blend","count","baseColor","outlineCount","outlineColor","outlineHex","resetOutline"];const y=ids.map(id=>{const r=document.getElementById(id).getBoundingClientRect();return r.top+r.height/2});return Math.max(...y)-Math.min(...y)<3}));
 assert(await page.evaluate(()=>{const head=document.querySelector(".settings-pane .pane-head");return ["copyRamp","saveCandidate"].every(id=>head.contains(document.getElementById(id)))}));

 const beforeOutline=await page.evaluate(()=>{const p=window.importWrites.at(-1).catalog.palettes.find(p=>p.id.startsWith("__tessera_selection:")&&p.name==="Forest");return p?.colors[0]});
 await page.locator(".preview-card[data-preview=source] .source-outline-swatch").first().click();
 await page.waitForFunction(()=>{const p=window.importWrites.at(-1).catalog.palettes.find(p=>p.name==="Forest");const g=Tessera.getState().groups.find(g=>g.name==="Forest");return p?.colors[0]===Tessera.outlineColors(g)[1]});
 assert.notEqual(beforeOutline,await page.evaluate(()=>Tessera.outlineColors(Tessera.getState().groups.find(g=>g.name==="Forest"))[1]));
 await page.fill("#outlineCount","0");await page.locator("#outlineCount").press("Tab");await page.waitForFunction(()=>window.importWrites.at(-1).catalog.palettes.find(p=>p.name==="Forest")?.colors[0]==="#112233");
 await page.locator(".preview-card[data-preview=source] .source-outline-swatch").first().click();await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 // During drag, compare canvas remains the SAME element and updates before mouseup.
 assert.equal(await page.evaluate(()=>Tessera.getState().groups.find(g=>g.id===Tessera.getState().activeId).mode),"curve");
 let p=await page.evaluate(()=>{const graph=document.getElementById("lcGraph"),r=graph.getBoundingClientRect(),m=geom(r.width,r.height).point(lastComputed.nodes[1]);const canvas=document.querySelector(".current-preview canvas");window.originalLiveCanvas=canvas;window.oldRGB=Array.from(canvas.getContext("2d").getImageData(8,0,1,1).data);return {x:r.left+m.x,y:r.top+m.y}});
 await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(p.x-25,p.y-20,{steps:6});
 // Test no delay: next animation frame must already show an updated palette.
 await page.evaluate(()=>new Promise(requestAnimationFrame));
 const stable=await page.evaluate(()=>document.querySelector(".current-preview canvas")===window.originalLiveCanvas);
 assert.equal(stable,true,"Preview canvas was replaced during drag");
 const rgbChanged=await page.evaluate(()=>JSON.stringify(Array.from(window.originalLiveCanvas.getContext("2d").getImageData(8,0,1,1).data))!==JSON.stringify(window.oldRGB));
 assert.equal(rgbChanged,true,"Preview did not update before mouseup");
 await page.mouse.up();
 assert.equal(await page.locator("#selectionStatus").textContent(),"同期中");
 await page.screenshot({path:path.join(os.tmpdir(),"tessera-docked-live-ui.png")});
 // Multiple exact partial replacement rules share the same live mapping and visible pixels.
 await page.locator('.preview-card[data-preview="'+palettes[2]+'"] .partial-settings').click();
 await page.click("#partialAdd");await page.locator('[data-rule-index="0"] [aria-label="元色 #112233"]').click();
 await page.locator('select[aria-label="置換先 1"]').selectOption(palettes[0]);
 await page.click("#partialAdd");await page.locator('[data-rule-index="1"] [aria-label="元色 #778899"]').click();
 await page.locator('select[aria-label="置換先 2"]').selectOption(palettes[1]);
 await page.click("#partialClose");
 await page.waitForFunction(ids=>{
  const st=Tessera.getState(),p=window.importWrites.at(-1).catalog.palettes.find(p=>p.id==="__tessera_selection:"+ids[2]);
  const target1=Tessera.computeRamp(st.groups.find(g=>g.id===ids[0])).colors,target2=Tessera.computeRamp(st.groups.find(g=>g.id===ids[1])).colors;
  return p?.colors[0]===target1[Math.round((target1.length-1)/2)].hex&&p.colors[1]==="#445566"&&p.colors[2]===target2[Math.round((target2.length-1)/2)].hex;
 },palettes);
 const partialMatch=await page.evaluate(id=>{
  const c=document.querySelector('.preview-card[data-preview="'+id+'"] canvas'),ctx=c.getContext("2d"),p=window.importWrites.at(-1).catalog.palettes.find(p=>p.id==="__tessera_selection:"+id);
  const hex=x=>"#"+Array.from(ctx.getImageData(x,0,1,1).data.slice(0,3),v=>v.toString(16).padStart(2,"0")).join("").toUpperCase();
  return [hex(0),hex(8),hex(15)].every((h,i)=>h===p.colors[i]);
 },palettes[2]);assert(partialMatch,"Partial preview and LIVE palette must match exactly");
 await page.click("#selectionRevert");await page.waitForFunction(()=>window.importWrites.some(x=>x.control.action?.type==="revert"));await page.waitForFunction(()=>document.querySelector("#liveSync").textContent==="LIVE ON");
 // No second capture until the next explicit ON.
 assert.equal(await page.evaluate(()=>new Set(window.importWrites.filter(x=>x.control.action?.type==="capture").map(x=>x.control.action.token)).size),1);
 assert.deepEqual(errors,[]);console.log("PASS: docked LIVE one-click capture, auto-assigned selected comparison, palette switch, stable drag canvas and revert/stop");await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
