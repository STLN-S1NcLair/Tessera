const {chromium}=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),{pathToFileURL}=require("node:url");
(async()=>{
 const browser=await chromium.launch({executablePath:[process.env.CHROMIUM_PATH,chromium.executablePath(),path.join(process.env["ProgramFiles(x86)"]||"C:\Program Files (x86)","Microsoft","Edge","Application","msedge.exe")].filter(Boolean).find(p=>fs.existsSync(p)),headless:true,args:["--no-sandbox"]});
 const page=await browser.newPage({locale:"ja-JP",viewport:{width:1440,height:1000}}),errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.resolve("dist/index.html")).href);await page.waitForSelector("#ramp .color-tile");
 const fixture=await page.evaluate(async()=>{
  const T=Tessera;const groups=[T.groupFromColors("Composite",["#005500","#00AA00"]),T.groupFromColors("Source Wood",["#885522","#AA7744"]),T.groupFromColors("New Wood",["#440000","#FF0000"]),T.groupFromColors("New Cloth",["#000055","#0055FF"])];
  const c=document.createElement("canvas");c.width=6;c.height=1;const ctx=c.getContext("2d");["#112233","#223344","#885522","#AA7744","#445566"].forEach((h,i)=>{ctx.fillStyle=h;ctx.fillRect(i,0,1,1)});
  const project={format:"Tessera",version:1,groups,activeId:groups[0].id,source:{name:"fixture",width:6,height:1,png:c.toDataURL("image/png")}};
  await T.loadProject(project);return groups.map(g=>g.id);
 });
 const card=page.locator('.preview-card[data-preview="'+fixture[0]+'"]'),hexes=async()=>card.locator("canvas").evaluate(c=>{const data=c.getContext("2d").getImageData(0,0,6,1).data;return Array.from({length:6},(_,i)=>Array.from(data.slice(i*4,i*4+4)))});
 const expected=[[0,0,85,255],[0,85,255,255],[68,0,0,255],[255,0,0,255],[68,85,102,255],[0,0,0,0]];
 await card.locator(".partial-settings").click();await page.click("#partialAdd");
 for(const h of ["#112233","#223344"])await page.locator('[data-rule-index="0"] [aria-label="元色 '+h+'"]').click();
 await page.locator('select[aria-label="置換先 1"]').selectOption(fixture[3]);
 await page.click("#partialAdd");await page.locator('select[aria-label="置換元方式 2"]').selectOption("palette");
 await page.locator('select[aria-label="置換元 2"]').selectOption(fixture[1]);
 // Actual pointer dragging of a material onto an assignment field.
 const row=page.locator('.group-row[data-group-id="'+fixture[2]+'"]'),dest=page.locator('select[aria-label="置換先 2"]');await row.scrollIntoViewIfNeeded();
 const a=await row.boundingBox(),b=await dest.boundingBox();await page.mouse.move(a.x+Math.min(80,a.width/2),a.y+a.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:15});assert(await dest.evaluate(e=>e.classList.contains("partial-drop-target")));await page.mouse.up();
 await page.waitForFunction(id=>document.querySelector('select[aria-label="置換先 2"]').value===id,fixture[2]);
 await page.waitForTimeout(150);assert.deepEqual(await hexes(),expected);
 // Overlap is first-match, and never cascades into a second rule.
 await page.click("#partialAdd");await page.locator('[data-rule-index="2"] [aria-label="元色 #112233"]').click();await page.waitForTimeout(120);assert.match(await page.locator("#partialSummary").textContent(),/重複/);assert.deepEqual(await hexes(),expected);
 await page.locator('[aria-label="置換ルールを削除 3"]').click();await page.click("#partialClose");
 const [png]=await Promise.all([page.waitForEvent("download"),card.locator('button[aria-label$="PNG出力"]').click()]);
 const bytes=fs.readFileSync(await png.path()).toString("base64");const pixels=await page.evaluate(async b=>{const img=new Image();img.src="data:image/png;base64,"+b;await img.decode();const c=document.createElement("canvas");c.width=6;c.height=1;const ctx=c.getContext("2d");ctx.drawImage(img,0,0);const d=ctx.getImageData(0,0,6,1).data;return Array.from({length:6},(_,i)=>Array.from(d.slice(i*4,i*4+4)))},bytes);assert.deepEqual(pixels,expected);
 // Project export/import retains both rules and exact output.
 const [project]=await Promise.all([page.waitForEvent("download"),page.click("#saveProject")]);const saved=JSON.parse(fs.readFileSync(await project.path(),"utf8"));assert.equal(saved.groups.find(g=>g.id===fixture[0]).partialRules.length,2);
 await page.evaluate(o=>Tessera.loadProject(o),saved);await page.waitForTimeout(150);assert.deepEqual(await hexes(),expected);
 // A deleted target does not recolor its pixels via a fallback.
 await page.locator('.group-row[data-group-id="'+fixture[2]+'"]').click();await page.click("#removeGroup");await page.locator('.group-row[data-group-id="'+fixture[0]+'"]').click();await page.waitForTimeout(150);
 assert.deepEqual((await hexes()).slice(2,4),[[136,85,34,255],[170,119,68,255]]);
 assert.deepEqual(errors,[]);await browser.close();console.log("PASS: partial rules, exact source hues, palette drag/drop, overlap, alpha, PNG, project restore, missing target");
})().catch(e=>{console.error(e);process.exit(1)});