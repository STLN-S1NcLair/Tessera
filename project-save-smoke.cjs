const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path"),{pathToFileURL}=require("node:url");
(async()=>{
 const b=await chromium.launch({executablePath:[process.env.CHROMIUM_PATH,chromium.executablePath(),path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe")].filter(Boolean).find(p=>require("node:fs").existsSync(p)),headless:true,args:["--no-sandbox"]});
 try{
  const p=await b.newPage({locale:"ja-JP",viewport:{width:1440,height:1000}});const errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.goto(pathToFileURL(path.join(__dirname,"dist","index.html")).href);
  await p.waitForFunction(()=>document.querySelectorAll("#previews canvas").length===5);
  assert(await p.evaluate(()=>JSON.stringify(Tessera.getState().groups)===JSON.stringify(DEMO_PROJECT.groups)&&JSON.stringify(Tessera.getState().sourcePalette)===JSON.stringify(DEMO_PROJECT.source.palette)));
  const installMock=()=>p.evaluate(()=>{window.calls=[];window.nextSave=null;window.nextOpen=null;window.bound=null;window.pending=null;window.failWrite=false;
   window.__TAURI_INTERNALS__={invoke:async(cmd,args={})=>{
    window.calls.push({cmd,args});
    if(cmd==="save_project"){if(window.failWrite)throw Error("fixture write failure");if(args.forceDialog||!window.bound){if(!window.nextSave)return null;window.bound=window.nextSave;window.nextSave=null}return window.bound}
    if(cmd==="open_project_dialog"){window.pending=window.nextOpen;window.nextOpen=null;return window.pending}
    if(cmd==="accept_open_project"){if(!window.pending||window.pending[0]!==args.token)throw Error("invalid token");window.bound=window.pending[1];window.pending=null;return null}
    if(cmd==="clear_project_file"){window.bound=null;window.pending=null;return null}
    throw Error("Unexpected "+cmd)
   }}});
  await installMock();
  const saves=()=>p.evaluate(()=>window.calls.filter(c=>c.cmd==="save_project").map(c=>c.args));
  const waitSave=n=>p.waitForFunction(n=>window.calls.filter(c=>c.cmd==="save_project").length===n&&!document.getElementById("saveProject").disabled,n);
  await p.keyboard.press("Control+s");await waitSave(1);assert.equal((await saves())[0].forceDialog,true);assert.equal((await saves())[0].previousPath,null);
  const first=JSON.parse((await saves())[0].snapshot);assert.equal(first.source.name,"mystwood_planks.png");assert.equal(first.groups[0].name,"Deep Sky");
  await p.evaluate(()=>{window.nextSave="C:\\test\\Custom Palette.json"});await p.keyboard.press("Control+s");await waitSave(2);assert.equal((await saves())[1].forceDialog,true);
  await p.locator(".group-row.active").press("F2");await p.fill(".group-rename-input","Edited material");await p.locator(".group-rename-input").press("Enter");await p.waitForFunction(()=>Tessera.getState().groups[0].name==="Edited material");
  await p.keyboard.press("Control+s");await waitSave(3);assert.equal((await saves())[2].forceDialog,false);assert.equal((await saves())[2].previousPath,"C:\\test\\Custom Palette.json");assert.equal(JSON.parse((await saves())[2].snapshot).groups[0].name,"Edited material");
  await p.keyboard.press("Control+Shift+s");await waitSave(4);assert.equal((await saves())[3].forceDialog,true);
  await p.keyboard.press("Control+s");await waitSave(5);assert.equal((await saves())[4].forceDialog,false);assert.equal((await saves())[4].previousPath,"C:\\test\\Custom Palette.json");
  await p.evaluate(()=>{window.nextSave="C:\\test\\Second.json"});await p.keyboard.press("Control+Shift+s");await waitSave(6);assert.equal((await saves())[5].forceDialog,true);
  await p.evaluate(()=>{window.nextOpen=["invalid","C:\\test\\invalid.json","{}"]});await p.keyboard.press("Control+o");await p.waitForFunction(()=>window.calls.some(c=>c.cmd==="open_project_dialog")&&!document.getElementById("openProject").disabled);assert.equal(await p.evaluate(()=>Tessera.getState().groups[0].name),"Edited material");assert.equal(await p.evaluate(()=>window.bound),"C:\\test\\Second.json");
  await p.evaluate(()=>{const d=JSON.parse(JSON.stringify(DEMO_PROJECT));d.groups[0].name="Opened project";window.nextOpen=["valid","C:\\test\\Opened.json",JSON.stringify(d)]});await p.keyboard.press("Control+o");await p.waitForFunction(()=>window.calls.some(c=>c.cmd==="accept_open_project")&&!document.getElementById("openProject").disabled);assert.equal(await p.evaluate(()=>Tessera.getState().groups[0].name),"Opened project");
  await p.keyboard.press("Control+s");await waitSave(7);assert.equal((await saves())[6].forceDialog,false);assert.equal((await saves())[6].previousPath,"C:\\test\\Opened.json");
  await p.keyboard.press("Control+w");await p.locator("#projectCloseDialog").waitFor();await p.evaluate(()=>{window.failWrite=true});await p.click("#saveProjectClose");await waitSave(8);assert(await p.locator("#projectCloseDialog").isVisible());assert.equal(await p.evaluate(()=>Tessera.getState().groups[0].name),"Opened project");
  await p.click("#cancelProjectClose");await p.locator("#projectCloseDialog").waitFor({state:"hidden"});
  await p.keyboard.press("Control+n");await p.locator("#projectCloseDialog").waitFor();assert.match(await p.locator("#projectCloseTitle").textContent(),/新規/);await p.click("#discardProjectClose");await p.locator("#projectCloseDialog").waitFor({state:"hidden"});await p.waitForFunction(()=>Tessera.getState().groups[0].name==="Deep Sky");assert.equal(await p.evaluate(()=>window.bound),null);
  await p.evaluate(()=>{window.failWrite=false});await p.keyboard.press("Control+s");await waitSave(9);assert.equal((await saves())[8].forceDialog,true);
  await p.keyboard.press("Control+w");await p.locator("#projectCloseDialog").waitFor();await p.click("#saveProjectClose");await waitSave(10);assert(await p.locator("#projectCloseDialog").isVisible());
  await p.evaluate(()=>{window.nextSave="C:\\test\\New.json"});await p.click("#saveProjectClose");await p.locator("#projectWelcome").waitFor();await p.locator("#projectCloseDialog").waitFor({state:"hidden"});
  await p.keyboard.press("Control+n");await p.waitForFunction(()=>document.querySelectorAll("#previews canvas").length===5);
  await p.locator(".group-row.active").press("F2");await p.fill(".group-rename-input","Saved locally");await p.locator(".group-rename-input").press("Enter");await p.waitForFunction(()=>Tessera.getState().groups[0].name==="Saved locally");
  await p.reload();await p.waitForFunction(()=>document.querySelectorAll("#previews canvas").length===5);assert.equal(await p.evaluate(()=>Tessera.getState().groups[0].name),"Saved locally");
  const openChooser=p.waitForEvent("filechooser");await p.keyboard.press("Control+o");await openChooser;
  await installMock();await p.keyboard.press("Control+s");await waitSave(1);assert.equal((await saves())[0].forceDialog,true);
  assert.deepEqual(errors,[]);console.log("PASS: first save, direct overwrite, save-as/cancel, native open binding, failed save keeps project, clear binding on new/close/restart");
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)});
