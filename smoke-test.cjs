const {chromium}=require('playwright');
const assert=require('node:assert/strict');const path=require('node:path');const fs=require('node:fs');const os=require('node:os');const {pathToFileURL}=require('node:url');
(async()=>{
 const candidates=[process.env.CHROMIUM_PATH,chromium.executablePath(),...(process.platform==='win32'?[path.join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Microsoft','Edge','Application','msedge.exe'),path.join(process.env.PROGRAMFILES||'C:\\Program Files','Google','Chrome','Application','chrome.exe'),path.join(process.env.LOCALAPPDATA||'','Google','Chrome','Application','chrome.exe')]:['/usr/bin/google-chrome','/usr/bin/chromium'])].filter(Boolean);const executablePath=candidates.find(p=>fs.existsSync(p));if(!executablePath)throw Error('Chromium browser unavailable; set CHROMIUM_PATH');const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
 const page=await context.newPage();let errors=[];page.on('pageerror',e=>errors.push(e.message));
 const url=pathToFileURL(path.join(__dirname,'index.html')).href;await page.goto(url);await page.waitForSelector('#ramp .color-tile');await page.waitForTimeout(250);
 assert.equal(await page.title(),'Tessera | Palette Studio');assert.equal(await page.locator('#blend').inputValue(),'OKLCH');assert.equal(await page.locator('#ramp .color-tile').count(),7);
 assert.equal(await page.locator('#groups .group-row').count(),4);assert.equal(await page.locator('#previews canvas').count(),2);
 const initial=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex));console.log('Initial:',initial.join(' '));
 // Direct OKLCH color-picking mode (LC plane plus hue bar).
 const startHex=await page.locator('#baseHex').inputValue();
 await page.selectOption('#pickTarget','base');await page.waitForTimeout(100);
 const pg=await page.locator('#lcGraph').boundingBox();
 await page.mouse.click(pg.x+45+(.04/.4)*(pg.width-61),pg.y+12+.48*(pg.height-44));await page.waitForTimeout(100);
 assert.notEqual(await page.locator('#baseHex').inputValue(),startHex);
 await page.selectOption('#pickTarget','edit');await page.waitForTimeout(100);

 await page.screenshot({path:path.join(os.tmpdir(),'tessera-prototype-screenshot.png'),fullPage:true});
 // Verify conversion and gamut handling independently.
 const math=await page.evaluate(()=>{
   const t=Tessera,roundtrip=['#000000','#FFFFFF','#FF0000','#00FF00','#0000FF','#3A292D','#50485F','#AB28CD'].map(s=>t.mapGamut(t.hexLch(s)).hex===s);
   const raw=t.mapGamut({l:.65,c:.4,h:240});return {roundtrip,raw,delta:t.deltaH(350,10)};
 });assert(math.roundtrip.every(Boolean));assert(math.raw.mapped&&math.raw.c<.4);assert.equal(math.delta,20);
 // Named-row creation, rename, duplicate, delete.
 await page.click('#addGroup');await page.fill('#groupName','Test ramp');await page.locator('#groupName').press('Tab');await page.waitForTimeout(100);
 assert.equal(await page.locator('#groups .group-row').count(),5);assert.equal(await page.locator('.group-row.active .group-name').textContent(),'Test ramp');
 await page.click('#duplicateGroup');await page.waitForTimeout(100);assert.equal(await page.locator('#groups .group-row').count(),6);
 await page.click('#removeGroup');await page.waitForTimeout(100);assert.equal(await page.locator('#groups .group-row').count(),5);
 await page.fill('#count','9');await page.locator('#count').press('Tab');await page.waitForTimeout(100);assert.equal(await page.locator('#ramp .color-tile').count(),9);
 // Modes and blend spaces.
 await page.click('[data-mode="anchors"]');await page.fill('#shadowHex','#21253A');await page.locator('#shadowHex').press('Tab');await page.fill('#lightHex','#D6B4C8');await page.locator('#lightHex').press('Tab');await page.selectOption('#hueMode','none');
 const variants={};for(let blend of ['OKLCH','RGB','HSV']){await page.selectOption('#blend',blend);await page.waitForTimeout(75);variants[blend]=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex).join(','))}
 assert.equal(new Set(Object.values(variants)).size,3);console.log('Blend modes differ:',Object.keys(variants));
 await page.click('[data-mode="curve"]');await page.waitForTimeout(100);
 let before=await page.evaluate(()=>Tessera.getState().groups.find(g=>g.id===Tessera.getState().activeId).nodes.length);
 await page.click('#addControl');await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>Tessera.getState().groups.find(g=>g.id===Tessera.getState().activeId).nodes.length),before+1);
 await page.click('#removeControl');await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>Tessera.getState().groups.find(g=>g.id===Tessera.getState().activeId).nodes.length),before);
 // Pointer editing: select a control with modifier and move it; then drag a sample along curve.
 const target=await page.evaluate(()=>{let o=Tessera.getState(),g=o.groups.find(g=>g.id===o.activeId),p=g.nodes[1];return {l:p.l,c:p.c,before:p.c}});
 let graph=await page.locator('#lcGraph').boundingBox();
 const pos=(p)=>({x:graph.x+45+p.c/.4*(graph.width-61),y:graph.y+12+(1-p.l)*(graph.height-44)});
 const pt=pos(target);await page.keyboard.down('Shift');await page.mouse.move(pt.x,pt.y);await page.mouse.down();await page.mouse.move(pt.x+40,pt.y-15,{steps:5});await page.mouse.up();await page.keyboard.up('Shift');await page.waitForTimeout(120);
 let st=await page.evaluate(()=>Tessera.getState());let group=st.groups.find(g=>g.id===st.activeId);assert(Math.abs(group.nodes[1].c-target.before)>.005,'control drag changed C');
 let mid=st.colors[3];let mp=pos(mid.raw);await page.mouse.move(mp.x,mp.y);await page.mouse.down();await page.mouse.move(mp.x-15,mp.y+20,{steps:5});await page.mouse.up();await page.waitForTimeout(120);
 st=await page.evaluate(()=>Tessera.getState());assert(Math.abs(st.colors[3].t-mid.t)>.001,'sample drag changed t');
 // H bar pointer plus auto modes.
 await page.selectOption('#hueMode','lightness');await page.fill('#shadowShift','-75');await page.locator('#shadowShift').press('Tab');await page.fill('#highlightShift','60');await page.locator('#highlightShift').press('Tab');await page.waitForTimeout(120);
 const lH=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.raw.h));await page.selectOption('#hueMode','distance');await page.waitForTimeout(120);
 const aH=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.raw.h));assert(aH.some((h,i)=>Math.abs(h-lH[i])>0.001),'raw hues differ even when 8-bit sRGB rounds to the same values');assert.equal(await page.locator('#hueMode').inputValue(),'distance');
 const hueBox=await page.locator('#hueBar').boundingBox();await page.mouse.move(hueBox.x+hueBox.width*.25,hueBox.y+12);await page.mouse.down();await page.mouse.move(hueBox.x+hueBox.width*.4,hueBox.y+12);await page.mouse.up();await page.waitForTimeout(100);assert(await page.evaluate(()=>Tessera.getState().colors.some(c=>c.manual)));await page.click('#clearHue');await page.waitForTimeout(75);assert(!(await page.evaluate(()=>Tessera.getState().colors.some(c=>c.manual))));
 // Extraction/recolor exact dimensions and alpha (including transparent and semitransparent pixels).
 const imageMath=await page.evaluate(()=>{const t=Tessera,data=new ImageData(new Uint8ClampedArray([0,0,0,0,12,20,30,128,210,230,240,255]),3,1),sp=t.extractColors(data,7),map=t.indexMap(data,sp),dst=t.recolor(data,['#112233','#AACCEE'],sp,map);return {sp,alpha:[dst.data[3],dst.data[7],dst.data[11]],size:[dst.width,dst.height],rgb:[...dst.data.slice(4,7),...dst.data.slice(8,11)]}});
 assert.equal(imageMath.sp.length,2);assert.deepEqual(imageMath.alpha,[0,128,255]);assert.deepEqual(imageMath.size,[3,1]);assert.deepEqual(imageMath.rgb,[17,34,51,170,204,238]);
 // Actual image import: create local PNG via browser, then use file input.
 const pngBase64=await page.evaluate(()=>{let c=document.createElement('canvas');c.width=3;c.height=2;let x=c.getContext('2d');x.putImageData(new ImageData(new Uint8ClampedArray([20,30,40,255,100,30,20,128,0,0,0,0,40,50,60,255,80,90,100,255,180,190,200,255]),3,2),0,0);return c.toDataURL().split(',')[1]});
 const fixture=path.join(os.tmpdir(),'tessera-smoke-source.png');fs.writeFileSync(fixture,Buffer.from(pngBase64,'base64'));
 await page.locator('#imageInput').setInputFiles(fixture);await page.waitForTimeout(250);assert.match(await page.locator('#imageInfo').textContent(),/3×2/);
 const imported=await page.evaluate(()=>Array.from(document.querySelector('[data-preview="source"] canvas').getContext('2d').getImageData(0,0,3,2).data));assert.deepEqual(imported.filter((v,i)=>i%4===3),[255,128,0,255,255,255]);
 await page.click('#extractPalette');await page.waitForTimeout(100);await page.click('#extractToGroup');await page.waitForTimeout(100);assert.match(await page.locator('.group-row.active .group-name').textContent(),/tessera-smoke-source/);
 await page.click('#saveCandidate');await page.waitForTimeout(200);assert.equal(await page.locator('#previews canvas').count(),3);
 await page.click('#saveL');await page.click('#saveArc');await page.waitForTimeout(200);assert.equal(await page.locator('#previews canvas').count(),5);
 await page.fill('#adjustC','140');await page.click('#adjustCandidate');await page.waitForTimeout(150);assert.equal(await page.locator('#previews canvas').count(),6);
 await page.click('#applyAdjust');await page.waitForTimeout(100);
 // Exports through real browser download.
 const [gpl]=await Promise.all([page.waitForEvent('download'),page.click('#exportAll')]);const gplPath=await gpl.path();assert(fs.readFileSync(gplPath,'utf8').startsWith('GIMP Palette'));
 const [out]=await Promise.all([page.waitForEvent('download'),page.click('#exportLive')]);let file=fs.readFileSync(await out.path());assert.equal(file.readUInt32BE(16),3);assert.equal(file.readUInt32BE(20),2);
 const [project]=await Promise.all([page.waitForEvent('download'),page.click('#saveProject')]);const saved=JSON.parse(fs.readFileSync(await project.path(),'utf8'));assert.equal(saved.format,'Tessera');assert.equal(saved.source.width,3);assert.equal(saved.candidates.length,4);
 await page.click('#clearCandidates');await page.waitForTimeout(150);assert.equal(await page.locator('#previews canvas').count(),2);
 await page.locator('#projectInput').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});await page.waitForTimeout(350);
 assert.equal(await page.locator('#previews canvas').count(),6);assert.equal(await page.evaluate(()=>Tessera.getState().groups.length),saved.groups.length);
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS: real browser interactions, LC/sample/H drags, blend modes, L/arc hue, image import+alpha, extraction/remap and candidate PNG, GPL+JSON exports, project import; no page errors');
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
