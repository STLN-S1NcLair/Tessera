const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{pathToFileURL}=require("node:url");
(async()=>{
 const browser=await chromium.launch({executablePath:[process.env.CHROMIUM_PATH,chromium.executablePath(),path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe")].filter(Boolean).find(p=>fs.existsSync(p)),headless:true,args:["--no-sandbox"]});
 const p=await browser.newPage({locale:"ja-JP",viewport:{width:1440,height:1000}});
 const errors=[],exports=[];p.on("pageerror",e=>errors.push(e.message));
 await p.exposeFunction("testExport",async(cmd,args={})=>{
  if(cmd==="save_generated_file"){exports.push(args);return exports.length===1?null:"C:/fixture/"+args.filename}
  if(cmd==="editor_startup_requested")return false;
  if(cmd==="list_bridge_clients")return [];
  if(cmd==="publish_palette_sync")return "fixture";
  throw Error("Unexpected native command "+cmd);
 });
 await p.addInitScript(()=>{window.__TAURI_INTERNALS__={invoke:(...a)=>window.testExport(...a)}});
 await p.goto(pathToFileURL(path.resolve("dist/index.html")).href);await p.waitForFunction(()=>document.querySelectorAll("#previews canvas").length===5);
 const state=()=>p.evaluate(()=>Tessera.getState()),before=await state();
 // Cancel and successful exports both use the native dialog command, not browser downloads.
 await p.click("#exportLive");await p.waitForTimeout(150);assert.equal(exports.length,1);assert.match(exports[0].filename,/\.png$/);assert.deepEqual(exports[0].data.slice(0,8),[137,80,78,71,13,10,26,10]);
 await p.click("#exportAll");await p.waitForTimeout(150);assert.equal(exports.length,2);assert.match(exports[1].filename,/\.gpl$/);assert.match(Buffer.from(exports[1].data).toString("utf8"),/^GIMP Palette/);
 // Extract from the current source via its context menu; the result does not replace the source.
 await p.locator('.preview-card[data-preview="source"] canvas').click({button:"right"});await p.click("#extractFromSource");await p.locator("#extractDialog").waitFor({state:"visible"});assert.equal(await p.locator("#sourcePalette button").count(),7);await p.click("#extractToGroup");await p.waitForFunction(n=>Tessera.getState().groups.length===n,before.groups.length+1);const extracted=await state();
 assert.deepEqual(extracted.sourcePalette,before.sourcePalette);
 await p.click("#extractMaterial");await p.locator("#extractDialog").waitFor({state:"visible"});await p.click("#extractClose");
 // A selected palette shade can be changed using the actual frame-css picker.
 const old=extracted.colors.map(c=>c.hex),idx=3,desired="#765E56";
 await p.locator("#ramp .color-tile").nth(idx).click({button:"right"});
 await p.click("#selectedFill");await p.locator("dialog.color-picker").waitFor({state:"visible"});
 await p.locator("dialog.color-picker select").selectOption("HEX");await p.locator("dialog.color-picker .color-fields input").fill(desired);
 await p.locator("dialog.color-picker .color-ok").click();
 await p.waitForFunction(hex=>Tessera.getState().colors.some(c=>c.hex===hex),desired);
 let after=await state();assert.equal(after.colors.length,old.length);for(const h of old.filter((_,i)=>i!==idx))assert(after.colors.some(c=>c.hex===h),h+" should remain");
 const ordered=after.groups.find(g=>g.id===after.activeId);assert(ordered.nodes.every((n,i)=>i===0||n.l>=ordered.nodes[i-1].l));
 // Hue shift is independent of uniform hue offset and has zero net shift at curve midpoint.
 const hue=await p.evaluate(()=>{const T=Tessera,g=T.groupFromColors("fixture",["#30233D","#735F78","#B0A1AD"]),m=T.adjustGroup(g,{h:0,hueShift:40,l:0,c:100,contrast:100,tone:"offset"}).group;return g.nodes.map((n,i)=>T.deltaH(n.h,m.nodes[i].h))});
 assert(Math.abs(hue[0]+20)<.001&&Math.abs(hue[1])<.001&&Math.abs(hue[2]-20)<.001);
 await p.keyboard.press("Escape");
 await p.click("#sampleMenuButton");await p.click("#openAdjust");await p.locator("#adjustMenu").waitFor({state:"visible"});
 await p.locator("#adjustHueShift").fill("50");await p.locator("#adjustHueShift").press("Tab");
 await p.waitForFunction(old=>Tessera.getState().colors.some((c,i)=>c.hex!==old[i]),after.colors.map(c=>c.hex));
 await p.click("#cancelAdjust");await p.waitForFunction(old=>Tessera.getState().colors.every((c,i)=>c.hex===old[i]),after.colors.map(c=>c.hex));
 await p.locator("#ramp .color-tile").nth(2).focus();await p.keyboard.press("Delete");await p.waitForFunction(n=>Tessera.getState().colors.length===n,old.length-1);
 await p.locator(".group-row.active").focus();await p.keyboard.press("Delete");await p.waitForFunction(n=>Tessera.getState().groups.length===n,before.groups.length);
 assert.deepEqual(errors,[]);await browser.close();console.log("PASS: native export request+cancel, both extraction entries, real frame-css adopted colour picker, curve preservation, hue shift and Delete");
})().catch(e=>{console.error(e);process.exit(1)});
