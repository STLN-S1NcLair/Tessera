const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),{pathToFileURL}=require("node:url");
(async()=>{
 const exe=[process.env.CHROMIUM_PATH,chromium.executablePath(),path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe")].filter(Boolean).find(p=>fs.existsSync(p));
 if(!exe)throw Error("No Chromium available");
 const browser=await chromium.launch({executablePath:exe,headless:true,args:["--no-sandbox"]});
 try{
 const context=await browser.newContext({locale:"ja-JP",viewport:{width:1440,height:900},acceptDownloads:true}),page=await context.newPage(),errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.join(process.env.TESSERA_TEST_DIST||path.join(__dirname,"dist"),"index.html")).href);
 await page.waitForFunction(()=>window.TesseraTextureGenerator?.instance&&document.querySelectorAll("#previews canvas").length===5);
 const snap=()=>page.evaluate(()=>TesseraTextureGenerator.instance.getState());
 await page.click("#tg-open");await page.waitForSelector("#textureGenerator[open]");
 assert.equal(await page.locator("#tg-candidates .tg-candidate").count(),4);assert.equal((await snap()).refCount,1);
 const initial=await snap();assert(initial.tiles.every(t=>t.engine==="learned"));assert.deepEqual(await page.locator("#tg-engine option").evaluateAll(els=>els.map(e=>e.value)),["learned","exemplar"]);assert.deepEqual(await page.locator("#tg-learnedStyle option").evaluateAll(els=>els.map(e=>e.value)),["auto","long","connected","motifs","grammar"]);assert(await page.locator("#tg-candidates button").evaluateAll(els=>els.every(e=>{const r=e.getBoundingClientRect(),c=e.querySelector("canvas").getBoundingClientRect(),s=e.querySelector("span").getBoundingClientRect();return c.top>=r.top&&c.bottom<=r.bottom&&s.bottom<=r.bottom&&Math.abs(c.width-c.height)<1})), "candidate cards contain square canvases and labels");
 const capture=()=>page.locator("#tg-detail").evaluate(c=>Array.from(c.getContext("2d").getImageData(0,0,c.width,c.height).data));
 const before=await capture(),ids=await page.locator("#tg-palette option").evaluateAll(els=>els.map(e=>e.value)),next=ids.find(id=>id!==initial.paletteId);
 await page.selectOption("#tg-palette",next);assert.deepEqual((await snap()).tiles,initial.tiles,"palette switch preserves geometry");assert.notDeepEqual(await capture(),before);
 const learned=await snap();assert(learned.mask.every(v=>v===0));await page.fill("#tg-count","1");await page.locator("#tg-count").dispatchEvent("change");await page.selectOption("#tg-learnedStyle","grammar");assert.equal((await snap()).options.learnedStyle,"grammar");
 await page.selectOption("#tg-engine","exemplar");assert.equal((await snap()).options.material,"wood");assert(await page.locator("#tg-wood").isVisible());assert.equal((await snap()).options.patternStrength,.29);await page.fill("#tg-count","8");await page.locator("#tg-count").dispatchEvent("change");
 const wood=await snap();
 await page.selectOption("#tg-flow","v");assert.notDeepEqual((await snap()).tiles,wood.tiles);assert.equal((await snap()).options.flow,"v");
 await page.selectOption("#tg-flow","auto");const coherent=await snap();
 await page.locator("#tg-cluster").focus();await page.keyboard.press("Home");await page.waitForTimeout(180);assert.equal((await snap()).options.cluster,0);assert.notDeepEqual((await snap()).tiles,coherent.tiles);
 await page.keyboard.press("End");await page.waitForTimeout(180);assert.equal((await snap()).options.cluster,1);
 await page.selectOption("#tg-mode","mixed");await page.click("#tg-preview-mixed");assert.equal(await page.locator("#tg-preview").evaluate(c=>c.width),48);
 await page.selectOption("#tg-rotation","90");assert.notDeepEqual((await snap()).tiles,wood.tiles);
 await page.click("#tg-mask-clear");assert((await snap()).mask.every(v=>v===0));
 const bounds=await page.locator("#tg-mask").boundingBox();await page.mouse.click(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await page.waitForTimeout(180);assert((await snap()).mask.some(Boolean));
 const fixture=await page.evaluate(()=>{const c=document.createElement("canvas");c.width=c.height=16;let ctx=c.getContext("2d");for(let y=0;y<16;y++)for(let x=0;x<16;x++){ctx.fillStyle=(x+y)%5?"#505050":"#D0D0D0";ctx.fillRect(x,y,1,1)}return c.toDataURL("image/png").split(",")[1]});
 await page.locator("#tg-files").setInputFiles({name:"second.png",mimeType:"image/png",buffer:Buffer.from(fixture,"base64")});await page.waitForFunction(()=>TesseraTextureGenerator.instance.getState().refCount===2);
 await page.locator("#tg-candidates button").nth(3).click();assert.equal((await snap()).selected,3);
 await page.screenshot({path:path.join(os.tmpdir(),"tessera-texture-generator-review.png")});
 const downloaded=page.waitForEvent("download");await page.click("#tg-export");const d=await downloaded;assert(d.suggestedFilename().endsWith(".png"));const p=await d.path();assert.equal(fs.readFileSync(p).subarray(1,4).toString(),"PNG");
 const sheetDownload=page.waitForEvent("download");await page.click("#tg-export-sheet");const sheet=await sheetDownload;assert(sheet.suggestedFilename().endsWith("_set.png"));const sheetBytes=fs.readFileSync(await sheet.path());assert.equal(sheetBytes.readUInt32BE(16),64);assert.equal(sheetBytes.readUInt32BE(20),32);
 const selected=await capture();await page.click("#tg-adopt");await page.waitForSelector("#textureGenerator[open]",{state:"hidden"});
 const data=await page.evaluate(()=>Array.from(source.data.data));assert.deepEqual(data,selected);assert.deepEqual(errors,[]);
 console.log("PASS: real texture-generator dialog, reference import, palette geometry preserved, wood/stone, shared edges mode, rotation, editable mask, tiled preview, PNG and comparison source");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
