const {chromium}=require('playwright');
const assert=require('node:assert/strict');const path=require('node:path');const fs=require('node:fs');const os=require('node:os');const {pathToFileURL}=require('node:url');
(async()=>{
 const candidates=[process.env.CHROMIUM_PATH,chromium.executablePath(),...(process.platform==='win32'?[path.join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Microsoft','Edge','Application','msedge.exe'),path.join(process.env.PROGRAMFILES||'C:\\Program Files','Google','Chrome','Application','chrome.exe'),path.join(process.env.LOCALAPPDATA||'','Google','Chrome','Application','chrome.exe')]:['/usr/bin/google-chrome','/usr/bin/chromium'])].filter(Boolean);const executablePath=candidates.find(p=>fs.existsSync(p));if(!executablePath)throw Error('Chromium browser unavailable; set CHROMIUM_PATH');const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({locale:"ja-JP",viewport:{width:1440,height:1000},deviceScaleFactor:2,acceptDownloads:true});
 const page=await context.newPage();let errors=[];page.on('pageerror',e=>errors.push(e.message));
 const url=process.env.TESSERA_TEST_URL||pathToFileURL(path.join(__dirname,'dist','index.html')).href;await page.goto(url);await page.waitForSelector('#ramp .color-tile');await page.waitForTimeout(250);
 assert.equal(await page.title(),'Tessera | Palette Studio');assert.equal(await page.locator('html').getAttribute('lang'),'ja');
 await page.evaluate(()=>document.fonts.ready);assert(await page.evaluate(async()=>{const family=getComputedStyle(document.documentElement).fontFamily;const regular=await document.fonts.load('400 14px '+family,'日本語ABC');const bold=await document.fonts.load('700 14px '+family,'日本語ABC');return family.includes('UDEV Gothic 35NFLG')&&regular.length>0&&bold.length>0&&[...regular,...bold].every(f=>f.status==='loaded')}));
 assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.workspace')).backgroundColor),'rgba(0, 0, 0, 0)');assert.equal(await page.locator('#blend').inputValue(),'OKLCH');assert.equal(await page.locator('#ramp .color-tile').count(),7);
 assert.equal(await page.locator('#groups .group-row').count(),4);assert.equal(await page.locator('#previews canvas').count(),5);
 // The authored initial project is shown exactly, including comparison order and texture.
 assert.deepEqual(await page.evaluate(()=>Tessera.getState().groups.map(g=>g.name)),['Deep Sky','Berry','Forest','Sand']);
 assert(await page.evaluate(()=>JSON.stringify(Tessera.getState().groups)===JSON.stringify(DEMO_PROJECT.groups)&&JSON.stringify(Tessera.getState().sourcePalette)===JSON.stringify(DEMO_PROJECT.source.palette)&&JSON.stringify(Tessera.getState().fixedComparisonOrder)===JSON.stringify(DEMO_PROJECT.fixedComparisonOrder)));
 // Use deterministic legacy neutral fixtures for the remaining geometry/gesture regression.
 await page.evaluate(async()=>{const gs=[['Slate','#687F91'],['Warm Gray','#827A70'],['Forest','#668268'],['Sand','#AE9269']].map(([n,h])=>{const g=Tessera.makeRamp(n,h),p=Tessera.hexLch(h);g.shadow=Tessera.mapGamut({...p,l:clamp(p.l-g.darkWidth),c:p.c*.72}).hex;g.light=Tessera.mapGamut({...p,l:clamp(p.l+g.lightWidth),c:p.c*.82}).hex;g.nodes=pathNodes(g).map(n=>({...n}));g.mode='curve';return g});const palette=['#353535','#515151','#686868','#808080','#969696','#ACACAC','#C5C5C5'];const c=document.createElement('canvas');c.width=c.height=16;const ctx=c.getContext('2d');for(let y=0;y<16;y++)for(let x=0;x<16;x++){const row=y%4,cell=(x+((y>>2)%2)*4)%8,grain=(x*17+y*11+x*y*3)%13;const v=row===0||cell===0?0:row===1||cell===1?(grain<3?6:5):row===3||cell===7?1:grain<3?2:grain<6?4:3;ctx.fillStyle=palette[v];ctx.fillRect(x,y,1,1)}await Tessera.loadProject({format:'Tessera',version:1,groups:gs,activeId:gs[0].id,source:{name:'Brick sample',width:16,height:16,palette,png:c.toDataURL('image/png')}})});await page.waitForTimeout(250);assert.equal(await page.locator('#previews canvas').count(),2);
 // Shared picker opens, cancels and commits without native popup.
 const initialBase=await page.evaluate(()=>Tessera.getState().groups[0].base);
 const starterPalette=await page.evaluate(()=>Tessera.getState().sourcePalette);
 assert.equal(starterPalette.length,7);assert(starterPalette.every(h=>h.slice(1,3)===h.slice(3,5)&&h.slice(3,5)===h.slice(5,7)));
 const colorField=page.locator('#baseColor'),picker=page.locator('dialog.color-picker');
 const fieldBox=await colorField.boundingBox();assert.equal(fieldBox.height,32);assert.equal(fieldBox.width,68);
 assert(await colorField.evaluate(el=>getComputedStyle(el).backgroundImage.includes('palette.svg')));
 await colorField.click();await picker.waitFor({state:'visible'});
 assert(await picker.locator('.color-plane').isVisible());
 await picker.locator('select').selectOption('HEX');await picker.locator('.color-fields input').fill('#7294AF');
 await picker.locator('.color-cancel').click();await picker.waitFor({state:'detached'});
 assert.equal(await page.locator('#baseHex').inputValue(),initialBase);
 await colorField.click();await picker.waitFor({state:'visible'});
 await picker.locator('select').selectOption('HEX');await picker.locator('.color-fields input').fill('#7294AF');
 await picker.locator('.color-ok').click();await picker.waitFor({state:'detached'});await page.waitForTimeout(150);
 assert.equal(await page.locator('#baseHex').inputValue(),'#7294AF');
 assert.equal(await page.evaluate(()=>Tessera.getState().groups[0].base),'#7294AF');
 await page.click('#undoEdit');await page.waitForTimeout(150);
 assert.equal(await page.locator('#baseHex').inputValue(),initialBase);
 await colorField.click();await picker.waitFor({state:'visible'});await page.keyboard.press('Escape');await picker.waitFor({state:'detached'});
 await page.screenshot({path:path.join(os.tmpdir(),'tessera-color-field-review.png')});

 const chooseHueBasis=async mode=>{await page.click('#planeMenuButton');await page.selectOption('#hueMode',mode);await page.keyboard.press('Escape')};
 assert.equal(await page.locator('#shadowShift,#highlightShift,#saveL,#saveArc').count(),0);assert(!(await page.locator('#detailMenu').isVisible()));assert.equal(await page.locator('.settings-grid #selectedTitle').count(),0);
 // Real splitter operations: independent left/right heights and width, persistence, keyboard.
 const dims=()=>page.evaluate(()=>{const r=id=>document.getElementById(id).getBoundingClientRect();return {left:r('dockLeft').width,right:r('dockRight').width,graphW:r('lcGraph').width,graphH:r('lcGraph').height,leftTop:document.querySelector('.materials-pane').getBoundingClientRect().height,rightTop:document.querySelector('.compare-pane').getBoundingClientRect().height}});
 const drag=async(id,dx,dy)=>{const box=await page.locator('#'+id).boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+dx,box.y+box.height/2+dy,{steps:8});await page.mouse.up();await page.waitForTimeout(120)};
 const d0=await dims();await drag('splitColumns',80,0);const d1=await dims();assert(d1.left>d0.left+60);assert(d1.right<d0.right-60);assert(d1.graphW>d0.graphW+50);assert(Math.abs(d1.graphH-d0.graphH)<4);
 await drag('splitLeft',0,55);const d2=await dims();assert(d2.leftTop>d1.leftTop+40);assert(Math.abs(d2.rightTop-d1.rightTop)<2);assert(d2.graphH<d1.graphH-35);assert(Math.abs(d2.graphW-d1.graphW)<2);
 await drag('splitRight',0,-48);const d3=await dims();assert(d3.rightTop<d2.rightTop-35);assert(Math.abs(d3.leftTop-d2.leftTop)<2);
 await page.reload();await page.waitForSelector('#ramp .color-tile');await page.waitForTimeout(150);const restored=await dims();assert(Math.abs(restored.left-d3.left)<2);assert(Math.abs(restored.leftTop-d3.leftTop)<2);
 await page.locator('#splitColumns').focus();await page.keyboard.press('ArrowLeft');assert((await dims()).left<restored.left-8);
 for(const id of ['splitColumns','splitLeft','splitRight'])await page.locator('#'+id).dblclick();
 // Context menu opens on the actual graph and runs the same actions.
 await page.locator('#lcGraph').scrollIntoViewIfNeeded();await page.locator('#lcGraph').click({button:'right',position:{x:75,y:35}});assert(await page.locator('#planeMenu').isVisible());await page.keyboard.press('Escape');assert(!(await page.locator('#planeMenu').isVisible()));await page.locator('#sampleBar').click({button:'right',position:{x:75,y:17}});assert(await page.locator('#sampleMenu').isVisible());await page.click('#uniformSamples');assert(!(await page.locator('#sampleMenu').isVisible()));
 // Edit precise values via slider and numeric box, both synchronize and update generated colors.
 await page.fill("#count","32");await page.locator("#count").press("Tab");await page.waitForTimeout(100);assert.equal(await page.locator('#count').inputValue(),'32');assert.equal(await page.locator('#ramp .color-tile').count(),32);
 await page.fill('#count','7');await page.locator('#count').press('Tab');await page.waitForTimeout(100);assert.equal(await page.locator("#countSlider").count(),0);
 await page.click('#undoEdit');await page.waitForTimeout(100);assert.equal(await page.locator('#count').inputValue(),'32');await page.click('#redoEdit');await page.waitForTimeout(100);assert.equal(await page.locator('#count').inputValue(),'7');

 // Chroma viewport changes only display, not the palette. Fit is a common integer pixel scale.
 const rawBefore=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex).join());
 await page.click('#planeMenuButton');await page.selectOption('#chromaView','0.1');await page.keyboard.press('Escape');await page.waitForTimeout(150);assert.match(await page.locator('#graphHue').textContent(),/C≤0.10/);assert.equal(await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex).join()),rawBefore);
 await page.click('#planeMenuButton');await page.selectOption('#chromaView','fit');await page.keyboard.press('Escape');await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex).join()),rawBefore);
 await page.click('#planeMenuButton');await page.selectOption('#chromaView','0.4');await page.keyboard.press('Escape');await page.waitForTimeout(100);
 assert.equal(await page.locator('#zoom').inputValue(),'fit');const zs=await page.evaluate(()=>Array.from(document.querySelectorAll('.preview-viewport canvas'),c=>parseFloat(c.style.width)/c.width));assert(zs.length>=2&&zs.every(z=>Number.isInteger(z)&&z>=1&&z===zs[0]));
 assert.equal(Math.round((await page.locator('#hueBar').boundingBox()).height),25);assert(await page.evaluate(()=>{const r=document.getElementById('lcGraph').getBoundingClientRect();return r.width>61&&r.height>=150}));
 // HUE contains only control points; coincident points cycle independently from adopted samples.
 await chooseHueBasis('none');await page.waitForTimeout(100);
 await page.locator('#ramp .color-tile').nth(2).click();const sameBefore=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex).join());
 await page.locator('#hueBar').scrollIntoViewIfNeeded();const hb=await page.locator('#hueBar').boundingBox(),sharedH=await page.evaluate(()=>{let s=Tessera.getState(),g=s.groups.find(g=>g.id===s.activeId);return Tessera.computeRamp(g).nodes[1].h}),sharedX=hb.x+30+sharedH/360*(hb.width-60);
 await page.mouse.click(sharedX,hb.y+12);const firstSelection=await page.evaluate(()=>Tessera.getState().selectedControl);await page.mouse.click(sharedX,hb.y+12);await page.waitForTimeout(100);
 const nextSelection=await page.evaluate(()=>Tessera.getState().selectedControl);
 assert(firstSelection>=0&&nextSelection>=0&&firstSelection!==nextSelection);assert.equal(await page.evaluate(()=>Tessera.getState().selectedSample),2);assert.equal(await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex).join()),sameBefore);
 // Square colors stay equal-sized including 32 swatches and material preview.
 const squares=await page.evaluate(()=>[...document.querySelectorAll('.ramp-main .color-tile,.ramp-mini i')].map(e=>{const r=e.getBoundingClientRect();return [r.width,r.height]}));assert(squares.every(([w,h])=>w===h&&w>0));
 await chooseHueBasis('lightness');await page.waitForTimeout(100);
 const initial=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex));console.log('Initial:',initial.join(' '));
 // Plane is now direct-edit only; no picker mode. Verify native DPR.
 assert.equal(await page.locator('#pickTarget').count(),0);
 assert(await page.evaluate(()=>{const g=document.getElementById('lcGraph'),r=g.getBoundingClientRect();return Math.abs(g.width-r.width*devicePixelRatio)<=2&&Math.abs(g.height-r.height*devicePixelRatio)<=2}));

 await page.screenshot({path:path.join(os.tmpdir(),'tessera-prototype-screenshot.png'),fullPage:true});
 // Verify conversion and gamut handling independently.
 const math=await page.evaluate(()=>{
   const t=Tessera,roundtrip=['#000000','#FFFFFF','#FF0000','#00FF00','#0000FF','#3A292D','#50485F','#AB28CD'].map(s=>t.mapGamut(t.hexLch(s)).hex===s);
   const raw=t.mapGamut({l:.65,c:.4,h:240});return {roundtrip,raw,delta:t.deltaH(350,10)};
 });assert(math.roundtrip.every(Boolean));assert(math.raw.mapped&&math.raw.c<.4);assert.equal(math.delta,20);
 // Named-row creation, rename, duplicate, delete.
 await page.click('#addGroup');await page.locator('.group-rename-input').waitFor();await page.fill('.group-rename-input','Test ramp');await page.locator('.group-rename-input').press('Enter');await page.waitForTimeout(100);
 assert.equal(await page.locator('#groups .group-row').count(),5);assert.equal(await page.locator('.group-row.active .group-name').textContent(),'Test ramp');
 const renameName=page.locator('.group-row.active .group-name-text');const rowBeforeRename=await page.locator('.group-row.active').boundingBox();await renameName.click();await page.waitForTimeout(650);await renameName.click();await page.locator('.group-rename-input').waitFor();assert.equal((await page.locator('.group-row.active').boundingBox()).height,rowBeforeRename.height);await page.fill('.group-rename-input','Unwanted');await page.locator('.group-rename-input').press('Escape');await page.waitForTimeout(100);assert.equal(await renameName.textContent(),'Test ramp');
 await page.click('#duplicateGroup');await page.waitForTimeout(100);assert.equal(await page.locator('#groups .group-row').count(),6);
 await page.click('#removeGroup');await page.waitForTimeout(100);assert.equal(await page.locator('#groups .group-row').count(),5);
 await page.fill('#count','9');await page.locator('#count').press('Tab');await page.waitForTimeout(100);assert.equal(await page.locator('#ramp .color-tile').count(),9);
 // Curve-only editor with independent numeric settings.
 const getGroup=()=>page.evaluate(()=>{let st=Tessera.getState();return st.groups.find(g=>g.id===st.activeId)});
 assert.equal((await getGroup()).mode,"curve");assert.equal(await page.locator('#modes button').count(),0);
 await chooseHueBasis('none');await page.waitForTimeout(75);
 const graphBox=await page.locator('#lcGraph').boundingBox();
 const at=p=>({x:graphBox.x+45+p.l*(graphBox.width-61),y:graphBox.y+12+(1-p.c/.4)*(graphBox.height-44)});
 for(const i of [0,1,2]){
  const g=await getGroup(),q=at(g.nodes[i]);await page.mouse.move(q.x,q.y);await page.mouse.down();await page.mouse.move(q.x+8,q.y-8,{steps:4});await page.mouse.up();await page.waitForTimeout(100);const next=await getGroup();assert.notEqual(next.nodes[i].c,g.nodes[i].c);assert.equal(next.mode,"curve");
 }
 const hBox=await page.locator('#hueBar').boundingBox();
 for(const [i,offset] of [[0,-13],[2,18]]){
  const g=await getGroup(),pt=at(g.nodes[i]),x=hBox.x+30+g.nodes[i].h/360*(hBox.width-60);
  await page.mouse.click(pt.x,pt.y);await page.waitForTimeout(75);await page.keyboard.down('Shift');await page.mouse.move(x,hBox.y+12);await page.mouse.down();await page.mouse.move(x+offset,hBox.y+12,{steps:3});await page.mouse.up();await page.keyboard.up('Shift');await page.waitForTimeout(100);assert.notEqual((await getGroup()).nodes[i].h,g.nodes[i].h)
 }
 const variants={};for(let blend of ['OKLCH','RGB','HSV']){await page.selectOption('#blend',blend);await page.waitForTimeout(75);variants[blend]=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex).join(','))}
 assert.equal(new Set(Object.values(variants)).size,3);console.log('Blend modes differ:',Object.keys(variants));
 assert.equal((await getGroup()).mode,"curve");
 let before=await page.evaluate(()=>Tessera.getState().groups.find(g=>g.id===Tessera.getState().activeId).nodes.length);
 await page.locator('#lcGraph').scrollIntoViewIfNeeded();
 await page.locator('#lcGraph').dblclick({position:{x:70,y:30}});await page.waitForTimeout(100);
 assert.equal((await getGroup()).nodes.length,before,'off-curve does not insert');
 let gb=await page.locator('#lcGraph').boundingBox();
 const best=await page.evaluate(()=>{const s=Tessera.getState(),g=s.groups.find(g=>g.id===s.activeId),r=Tessera.computeRamp(g),b=document.getElementById("lcGraph").getBoundingClientRect(),dist=(x,y)=>Math.hypot((x.l-y.l)*(b.width-61),(x.c-y.c)/.4*(b.height-44));return r.measure.list.map(v=>({p:v.p,d:Math.min(...r.nodes.map(n=>dist(n,v.p)))})).sort((a,b)=>b.d-a.d)[0]});
 assert(best.d>14,'curve has a point separated from existing controls');const point=best.p;
 const cursor={x:45+point.l*(gb.width-61),y:12+(1-point.c/.4)*(gb.height-44)};
 await page.locator('#lcGraph').dblclick({position:cursor});await page.waitForTimeout(100);
 let added=await page.evaluate(()=>{const s=Tessera.getState(),g=s.groups.find(g=>g.id===s.activeId);return {n:g.nodes.length,node:g.nodes[s.selectedControl]}});
 assert.equal(added.n,before+1);assert(Math.abs(added.node.l-point.l)<.01&&Math.abs(added.node.c-point.c)<.01,'on-curve insertion projects to the curve');
 await page.locator('#lcGraph').dblclick({position:cursor});await page.waitForTimeout(100);assert.equal((await getGroup()).nodes.length,before+1,'existing point does not insert');
 await page.click('#planeMenuButton');await page.click('#removeControl');await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>Tessera.getState().groups.find(g=>g.id===Tessera.getState().activeId).nodes.length),before);
 // Right drag translates every control by one bounded offset, preserving samples, hues and undo.
 await page.selectOption('#blend','OKLCH');await page.waitForTimeout(100);
 const priorPan=await getGroup();const panX=gb.x+gb.width*.4,panY=gb.y+gb.height*.45;
 await page.mouse.move(panX,panY);await page.mouse.down({button:'right'});await page.mouse.move(panX+22,panY-15,{steps:6});await page.mouse.up({button:'right'});await page.waitForTimeout(100);
 const afterPan=await getGroup(),dl=afterPan.nodes[0].l-priorPan.nodes[0].l,dc=afterPan.nodes[0].c-priorPan.nodes[0].c;
 assert(dl>.005||dc>.005);assert(afterPan.nodes.every((n,i)=>Math.abs(n.l-priorPan.nodes[i].l-dl)<1e-8&&Math.abs(n.c-priorPan.nodes[i].c-dc)<1e-8&&n.h===priorPan.nodes[i].h));assert.deepEqual(afterPan.samples,priorPan.samples);
 assert(!(await page.locator('#planeMenu').isVisible()));
 await page.click('#undoEdit');await page.waitForTimeout(100);assert.deepEqual((await getGroup()).nodes,priorPan.nodes);
 await page.click('#redoEdit');await page.waitForTimeout(100);assert.deepEqual((await getGroup()).nodes,afterPan.nodes);
 // Pointer editing: select a control with modifier and move it; then drag a sample along curve.
 const target=await page.evaluate(()=>{let o=Tessera.getState(),g=o.groups.find(g=>g.id===o.activeId),p=g.nodes[1];return {l:p.l,c:p.c,before:p.c}});
 await page.locator('#lcGraph').scrollIntoViewIfNeeded();let graph=await page.locator('#lcGraph').boundingBox();
 const pos=(p)=>({x:graph.x+45+p.l*(graph.width-61),y:graph.y+12+(1-p.c/.4)*(graph.height-44)});
 const pt=pos(target);await page.keyboard.down('Shift');await page.mouse.move(pt.x,pt.y);await page.mouse.down();await page.mouse.move(pt.x+15,pt.y-40,{steps:5});await page.mouse.up();await page.keyboard.up('Shift');await page.waitForTimeout(120);
 let st=await page.evaluate(()=>Tessera.getState());let group=st.groups.find(g=>g.id===st.activeId);assert(Math.abs(group.nodes[1].c-target.before)>.005,'control drag changed C');
 const movedC=group.nodes[1].c;await page.click('#undoEdit');await page.waitForTimeout(100);assert(Math.abs((await getGroup()).nodes[1].c-target.before)<1e-6,'one drag is one undo');await page.click('#redoEdit');await page.waitForTimeout(100);assert(Math.abs((await getGroup()).nodes[1].c-movedC)<1e-6);st=await page.evaluate(()=>Tessera.getState());
 // Pointer on an isolated sample's former L-C position must not edit samples.
 let mid=st.colors[3];const planeSamples=JSON.stringify(group.samples);const planeNodes=JSON.stringify(group.nodes);
 const isolated=st.colors.find(c=>group.nodes.every(n=>Math.hypot(pos(n).x-pos(c.raw).x,pos(n).y-pos(c.raw).y)>14));
 if(isolated){const mp=pos(isolated.raw);await page.mouse.move(mp.x,mp.y);await page.mouse.down();await page.mouse.move(mp.x-15,mp.y+20,{steps:5});await page.mouse.up();await page.waitForTimeout(100);assert.equal(JSON.stringify((await getGroup()).samples),planeSamples);assert.equal(JSON.stringify((await getGroup()).nodes),planeNodes)}
 // Sample bar edits t only; exact chosen sample, inspector, square highlight and one-drag history stay in sync.
 await page.locator('#sampleBar').scrollIntoViewIfNeeded();const sb=await page.locator('#sampleBar').boundingBox();const px=t=>sb.x+10+t*(sb.width-20);
 const beforeSample=(await getGroup()).samples[3].t;const otherNodes=JSON.stringify((await getGroup()).nodes);
 await page.mouse.move(px(beforeSample),sb.y+26);await page.mouse.down();await page.mouse.move(px(beforeSample+.035),sb.y+26,{steps:5});await page.mouse.up();await page.waitForTimeout(120);
 let afterSample=(await getGroup()).samples[3].t;assert(afterSample>beforeSample+.01);assert.equal(JSON.stringify((await getGroup()).nodes),otherNodes);
 assert.equal(await page.evaluate(()=>Tessera.getState().selectedSample),3);assert.equal(await page.evaluate(()=>Tessera.getState().selectedControl),-1);
 assert.equal(await page.locator('#sampleT').inputValue(),(afterSample*100).toFixed(1));assert(await page.locator('#ramp .color-tile').nth(3).evaluate(e=>e.classList.contains('selected')));
 // Right click the adopted position itself; details are contextual, and editability is correct.
 await page.mouse.click(px(afterSample),sb.y+26,{button:'right'});assert(await page.locator('#detailMenu').isVisible());assert(!(await page.locator('#sampleMenu').isVisible()));assert.equal(await page.locator('#sampleT').evaluate(e=>e.readOnly),false);assert.equal(await page.locator('#sampleL').evaluate(e=>e.readOnly),true);assert.equal(await page.locator('#sampleC').evaluate(e=>e.readOnly),true);assert.equal(await page.locator('#sampleT').inputValue(),(afterSample*100).toFixed(1));
 const detailRows=()=>page.evaluate(()=>["sampleT","sampleL","sampleC","sampleH"].map(id=>{
   const field=document.getElementById(id),slider=document.getElementById(id+"Slider"),label=document.querySelector('label[for="'+id+'"]');
   const r=e=>e.getBoundingClientRect(),f=r(field),s=r(slider),l=r(label);
   return {id,aligned:Math.abs((f.top+f.height/2)-(s.top+s.height/2))<2&&Math.abs((l.top+l.height/2)-(s.top+s.height/2))<2&&l.right<=s.left&&s.right<=f.left,sliderWidth:s.width,disabled:slider.disabled,visible:s.width>0&&s.height>0,fieldReadonly:field.readOnly}
 }));
 const sampleRows=await detailRows();assert(sampleRows.every(r=>r.aligned&&r.visible&&Math.abs(r.sliderWidth-sampleRows[0].sliderWidth)<1));assert(sampleRows.every(r=>r.disabled===r.fieldReadonly));
 assert(await page.evaluate(()=>{const r=document.getElementById('detailMenu').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight}));
 await page.keyboard.press('Escape');assert(!(await page.locator('#detailMenu').isVisible()));
 await page.click('#undoEdit');await page.waitForTimeout(100);assert(Math.abs((await getGroup()).samples[3].t-beforeSample)<1e-6);
 await page.click('#redoEdit');await page.waitForTimeout(100);assert(Math.abs((await getGroup()).samples[3].t-afterSample)<1e-6);
 await page.locator('#sampleBar').focus();await page.keyboard.press('ArrowRight');await page.waitForTimeout(100);assert((await getGroup()).samples[3].t>afterSample);
 // Match a non-marker pixel of the continuous strip to the actual evaluated color.
 const strip=await page.evaluate(()=>{const el=document.getElementById('sampleBar'),w=Math.round(el.getBoundingClientRect().width),ctx=el.getContext('2d'),dpr=el.width/w,s=Tessera.getState(),g=s.groups.find(g=>g.id===s.activeId),r=Tessera.computeRamp(g),ww=w-20;
  const x=[.07,.19,.28,.44,.55,.7,.94].map(t=>Math.floor(t*ww)).find(x=>r.colors.every(c=>Math.abs(x-c.t*ww)>9));
  const rgb=Array.from(ctx.getImageData(Math.floor((10+x+.5)*dpr),Math.floor(11*dpr),1,1).data).slice(0,3);const expected=r.get((x+.5)/ww,0,null).rgb.map(v=>Math.round(v*255));return {rgb,expected}
 });assert(strip.rgb.every((v,i)=>Math.abs(v-strip.expected[i])<=4),'continuous bar uses evaluated colors');
 // H bar pointer plus auto modes.
 await chooseHueBasis('lightness');
 // Move one manual control hue (numeric inspector), then test basis differences.
 const gHue=await getGroup(),qHue=pos(gHue.nodes[1]);await page.mouse.click(qHue.x,qHue.y,{button:'right'});await page.waitForTimeout(80);assert(await page.locator('#detailMenu').isVisible());assert(!(await page.locator('#planeMenu').isVisible()));assert.equal(await page.locator('#sampleT').evaluate(e=>e.readOnly),true);assert.equal(await page.locator('#sampleL').evaluate(e=>e.readOnly),false);
 const controlRows=await detailRows();assert(controlRows.every(r=>r.aligned&&r.visible&&r.disabled===r.fieldReadonly));assert.equal(controlRows[0].disabled,true);assert(controlRows.slice(1).every(r=>!r.disabled));
 // Change a control C using the contextual slider; it stays open and is a single undoable drag.
 const beforeC=(await getGroup()).nodes[1].c,csBox=await page.locator('#sampleCSlider').boundingBox();
 await page.mouse.move(csBox.x+csBox.width*(beforeC/.4),csBox.y+csBox.height/2);await page.mouse.down();await page.mouse.move(csBox.x+csBox.width*.42,csBox.y+csBox.height/2,{steps:5});await page.mouse.up();await page.waitForTimeout(100);
 const afterC=(await getGroup()).nodes[1].c;assert(Math.abs(afterC-beforeC)>.003);assert(await page.locator('#detailMenu').isVisible());assert(Math.abs(Number(await page.locator('#sampleC').inputValue())-afterC)<.0002);assert(Math.abs(Number(await page.locator('#sampleCSlider').inputValue())-afterC)<.0011);
 await page.locator('#sampleCSlider').focus();await page.keyboard.press('Control+z');await page.waitForTimeout(100);assert(Math.abs((await getGroup()).nodes[1].c-beforeC)<1e-6);assert(await page.locator('#detailMenu').isVisible());
 await page.keyboard.press('Control+Shift+z');await page.waitForTimeout(100);assert(Math.abs((await getGroup()).nodes[1].c-afterC)<1e-6);assert(await page.locator('#detailMenu').isVisible());
 await page.fill('#sampleH','205');await page.locator('#sampleH').press('Tab');await page.waitForTimeout(100);assert.equal((await getGroup()).huePolicy,'manual');assert(await page.locator('#detailMenu').isVisible());await page.screenshot({path:path.join(os.tmpdir(),'tessera-detail-control-slider-review.png'),fullPage:true});await page.keyboard.press('Escape');

 const lH=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.raw.h));await chooseHueBasis('distance');await page.waitForTimeout(120);
 const aH=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.raw.h));assert(aH.some((h,i)=>Math.abs(h-lH[i])>0.001),'raw hues differ even when 8-bit sRGB rounds to the same values');assert.equal(await page.locator('#hueMode').inputValue(),'distance');
 // Hue drag edits the selected control hue, never a sample override. Legacy sample H remains available via the numeric inspector.
 await page.locator('#hueBar').scrollIntoViewIfNeeded();const hueBox=await page.locator('#hueBar').boundingBox();
 const beforeHue=await getGroup();const h0=beforeHue.nodes[1].h,hx=hueBox.x+30+h0/360*(hueBox.width-60);await page.mouse.click(hx,hueBox.y+12);await page.waitForTimeout(75);
 const chosen=await page.evaluate(()=>Tessera.getState().selectedControl);assert(chosen>=0);await page.mouse.click(hx,hueBox.y+12,{button:'right'});assert(await page.locator('#detailMenu').isVisible());assert.equal(await page.locator('#sampleT').evaluate(e=>e.readOnly),true);await page.keyboard.press('Escape');assert(!(await page.locator('#detailMenu').isVisible()));assert.equal(await page.locator('#hueLinkLabel,#controlLinks').count(),0);await page.mouse.move(hx,hueBox.y+12);await page.waitForTimeout(80);assert(await page.evaluate(()=>Tessera.getState().hoveredControl)>=0);await page.mouse.move(2,2);await page.waitForTimeout(80);assert.equal(await page.evaluate(()=>Tessera.getState().hoveredControl),-1);
 await page.locator('#lcGraph').scrollIntoViewIfNeeded();const actualGraph=await page.locator('#lcGraph').boundingBox();const pointHover=(await getGroup()).nodes[chosen];await page.mouse.move(actualGraph.x+45+pointHover.l*(actualGraph.width-61),actualGraph.y+12+(1-pointHover.c/.4)*(actualGraph.height-44));await page.waitForTimeout(80);assert.equal(await page.evaluate(()=>Tessera.getState().hoveredControl),chosen);await page.mouse.move(2,2);await page.locator('#hueBar').scrollIntoViewIfNeeded();
 const dragStart=await getGroup();await page.mouse.move(hx,hueBox.y+12);await page.mouse.down();await page.mouse.move(hx+(h0>340?-14:14),hueBox.y+12,{steps:4});await page.mouse.up();await page.waitForTimeout(100);
 const hueAfter=await getGroup();assert.notEqual(JSON.stringify(hueAfter.nodes),JSON.stringify(dragStart.nodes));assert.equal(JSON.stringify(hueAfter.samples),JSON.stringify(dragStart.samples));
 await page.locator('#ramp .color-tile').nth(2).click({button:'right'});assert(await page.locator('#detailMenu').isVisible());assert.equal(await page.locator('#sampleT').evaluate(e=>e.readOnly),false);await page.fill('#sampleH','123');await page.locator('#sampleH').press('Tab');await page.waitForTimeout(100);assert((await getGroup()).samples[2].h!==null);
 await page.click('#clearHue');await page.waitForTimeout(75);assert.equal((await getGroup()).samples[2].h,null);assert(await page.locator('#detailMenu').isVisible());await page.mouse.click(2,2);assert(!(await page.locator('#detailMenu').isVisible()));
 await page.locator('#ramp .color-tile').nth(2).focus();await page.keyboard.press('Shift+F10');assert(await page.locator('#detailMenu').isVisible());await page.keyboard.press('Escape');assert(!(await page.locator('#detailMenu').isVisible()));
 // Extraction/recolor exact dimensions and alpha (including transparent and semitransparent pixels).
 const imageMath=await page.evaluate(()=>{const t=Tessera,data=new ImageData(new Uint8ClampedArray([0,0,0,0,12,20,30,128,210,230,240,255]),3,1),sp=t.extractColors(data,7),map=t.indexMap(data,sp),dst=t.recolor(data,['#112233','#AACCEE'],sp,map);return {sp,alpha:[dst.data[3],dst.data[7],dst.data[11]],size:[dst.width,dst.height],rgb:[...dst.data.slice(4,7),...dst.data.slice(8,11)]}});
 assert.equal(imageMath.sp.length,2);assert.deepEqual(imageMath.alpha,[0,128,255]);assert.deepEqual(imageMath.size,[3,1]);assert.deepEqual(imageMath.rgb,[17,34,51,170,204,238]);
 // Actual image import: create local PNG via browser, then use file input.
 const pngBase64=await page.evaluate(()=>{let c=document.createElement('canvas');c.width=3;c.height=2;let x=c.getContext('2d');x.putImageData(new ImageData(new Uint8ClampedArray([20,30,40,255,100,30,20,128,0,0,0,0,40,50,60,255,80,90,100,255,180,190,200,255]),3,2),0,0);return c.toDataURL().split(',')[1]});
 const fixture=path.join(os.tmpdir(),'tessera-smoke-source.png');fs.writeFileSync(fixture,Buffer.from(pngBase64,'base64'));
 await page.locator('#imageInput').setInputFiles(fixture);await page.waitForTimeout(250);assert.match(await page.locator('#imageInfo').textContent(),/3×2/);
 const imported=await page.evaluate(()=>Array.from(document.querySelector('[data-preview="source"] canvas').getContext('2d').getImageData(0,0,3,2).data));assert.deepEqual(imported.filter((v,i)=>i%4===3),[255,128,0,255,255,255]);
 await page.click('#extractMaterial');await page.click('#extractPalette');await page.waitForTimeout(100);await page.click('#extractToGroup');await page.waitForTimeout(100);assert.match(await page.locator('.group-row.active .group-name').textContent(),/tessera-smoke-source/);
 await page.click('#saveCandidate');await page.waitForTimeout(200);assert.equal(await page.locator('#previews canvas').count(),3);
 await page.click('#saveCandidate');await page.click('#saveCandidate');await page.waitForTimeout(200);assert.equal(await page.locator('#previews canvas').count(),5);
 // Persistent hierarchy: exact snapshots, independent editing, immediate selection and family-only comparison.
 const parentSnap=await getGroup(),pid=parentSnap.id;
 const children=()=>page.evaluate(id=>Tessera.getState().groups.filter(g=>g.parentId===id),pid);
 const initialKids=await children();assert.equal(initialKids.length,3);
 const previewIds=()=>page.locator('#previews .preview-card').evaluateAll(cards=>cards.map(c=>c.dataset.cardKey));
 const initialOrder=await previewIds();assert.equal(initialOrder[0],'source');assert.equal(initialOrder[1],'palette:'+pid);
 // Real pointer reorder, including the original texture card; horizontal edge autoscroll.
 const sourceHead=page.locator('[data-preview="source"] .preview-card-head');await sourceHead.scrollIntoViewIfNeeded();
 const headBox=await sourceHead.boundingBox(),previewBox=await page.locator('#previews').boundingBox();
 await page.mouse.move(headBox.x+20,headBox.y+headBox.height/2);await page.mouse.down();
 await page.mouse.move(previewBox.x+previewBox.width-6,headBox.y+headBox.height/2,{steps:9});await page.waitForTimeout(700);
 assert(await page.locator('.preview-ghost').isVisible());assert.equal(await page.locator('#previews .preview-placeholder').count(),1);assert.equal((await previewIds()).at(-1),'source');
 assert.equal(await page.locator('.preview-ghost canvas').evaluate(c=>c.toDataURL()),await page.locator('[data-preview="source"] canvas').evaluate(c=>c.toDataURL()));
 await page.screenshot({path:path.join(os.tmpdir(),'tessera-drag-card-review.png'),fullPage:true});await page.mouse.up();await page.waitForTimeout(180);
 assert.equal((await previewIds()).at(-1),'source','source card can be moved to the end');
 await sourceHead.scrollIntoViewIfNeeded();await sourceHead.focus();await page.keyboard.press('Home');await page.waitForTimeout(150);assert.equal((await previewIds())[0],'source');await page.keyboard.press('ArrowRight');await page.waitForTimeout(150);assert.equal((await previewIds())[1],'source');
 const stableOrder=await previewIds();
 // A canceled direct-manipulation drag restores the original ordering.
 await sourceHead.scrollIntoViewIfNeeded();const cancelHead=await sourceHead.boundingBox();await page.mouse.move(cancelHead.x+20,cancelHead.y+cancelHead.height/2);await page.mouse.down();await page.mouse.move(previewBox.x+previewBox.width-6,cancelHead.y+cancelHead.height/2,{steps:8});await page.waitForTimeout(150);assert(await page.locator('.preview-ghost').isVisible());await page.keyboard.press('Escape');await page.mouse.up();await page.waitForTimeout(150);assert.deepEqual(await previewIds(),stableOrder);assert.equal(await page.locator('.preview-ghost').count(),0);


 const firstKid=initialKids[0],childRow=id=>page.locator('#groups .group-row[data-group-id="'+id+'"]');
 const comparable=g=>{const {id,name,parentId,...rest}=g;return rest};
 assert.deepEqual(comparable(firstKid),comparable(parentSnap));assert.equal(await page.locator('#groups .variant-row').count(),3);
 await childRow(firstKid.id).click();await page.locator('[data-current="true"][data-preview="'+firstKid.id+'"]').waitFor();assert.equal((await getGroup()).id,firstKid.id);assert.equal(await page.locator('#previews canvas').count(),5); assert.deepEqual(await previewIds(),stableOrder);assert.equal(await page.locator('[data-current="true"]').getAttribute('data-preview'),firstKid.id);
 await page.locator('.group-row.active').press('F2');await page.fill('.group-rename-input','My alternate');await page.locator('.group-rename-input').press('Enter');await page.fill('#count','6');await page.locator('#count').press('Tab');await page.waitForTimeout(100);
 const editedKid=await getGroup();assert.equal(editedKid.name,'My alternate');assert.equal(editedKid.samples.length,6);
 assert.deepEqual(await page.evaluate(id=>Tessera.getState().groups.find(g=>g.id===id),pid),parentSnap);
 await page.click('#saveCandidate');await page.waitForTimeout(100);let siblings=await children();assert.equal(siblings.length,4);assert.deepEqual(comparable(siblings.at(-1)),comparable(editedKid));
 await page.click('#undoEdit');await page.waitForTimeout(100);assert.equal((await children()).length,3);
 await page.click('#redoEdit');await page.waitForTimeout(100);assert.equal((await children()).length,4);await page.click('#undoEdit');await page.waitForTimeout(100);
 await childRow(pid).locator('.group-expander').click();await page.waitForTimeout(100);assert.equal(await page.locator('#groups .variant-row').count(),0);assert.equal((await getGroup()).id,pid); assert.equal(await childRow(pid).locator('.group-expander').getAttribute('aria-expanded'),'false');assert(await childRow(pid).locator('.group-expander').evaluate(e=>getComputedStyle(e,'::before').maskImage.includes('chevron-down.svg')));
 await childRow(pid).locator('.group-expander').click();await page.waitForTimeout(100);assert.equal(await page.locator('#groups .variant-row').count(),3);
 // Compare card edits can switch to the child then back to the parent.
 const editFirst=page.locator('[data-preview="'+firstKid.id+'"] .preview-viewport');await editFirst.scrollIntoViewIfNeeded();
 const cardPositions=()=>page.locator('#previews .preview-card').evaluateAll(cards=>cards.map(c=>({key:c.dataset.cardKey,x:c.getBoundingClientRect().left,w:c.getBoundingClientRect().width})));
 const beforePositions=await cardPositions();assert.equal(await page.locator('#previews .preview-card button').filter({hasText:/^編集(中)?$/}).count(),0);assert(!(await page.locator('#curveInfo').isVisible()));await editFirst.click();await page.waitForTimeout(150);assert.deepEqual(await getGroup(),editedKid);const afterPositions=await cardPositions();assert.deepEqual(beforePositions,afterPositions,'edit switch preserves every card position and width');

 await page.locator('[data-preview="'+pid+'"] .preview-card-head>span').click();await page.waitForTimeout(100);assert.deepEqual(await getGroup(),parentSnap);
 // Another material does not display these siblings.
 const unrelated=await page.evaluate(id=>Tessera.getState().groups.find(g=>!g.parentId&&g.id!==id).id,pid);await childRow(unrelated).click();await page.waitForTimeout(150);assert.equal(await page.locator('#previews canvas').count(),2);
 await childRow(pid).click();await page.waitForTimeout(150);assert.equal(await page.locator('#previews canvas').count(),5);assert.deepEqual(await previewIds(),stableOrder);
 // Palette drag adds a cross-material preview without switching the editing target.
 const dragPalette=async(id,cancel=false)=>{
   const row=childRow(id);await row.scrollIntoViewIfNeeded();
   const rb=await row.boundingBox(),pane=await page.locator('.compare-pane').boundingBox();
   await page.mouse.move(rb.x+Math.min(rb.width/2,120),rb.y+rb.height/2);await page.mouse.down();
   await page.mouse.move(pane.x+pane.width*.8,pane.y+pane.height-15,{steps:12});
   assert(await page.locator('.palette-drag-ghost').isVisible());assert(await page.locator('.compare-pane').evaluate(e=>e.classList.contains('palette-drop-target')));
   if(cancel)await page.keyboard.press('Escape');
   await page.mouse.up();await page.waitForTimeout(150);
 };
 await dragPalette(unrelated,true);assert.deepEqual(await previewIds(),stableOrder);
 await dragPalette(unrelated);assert.equal((await getGroup()).id,pid);assert.deepEqual(await previewIds(),[...stableOrder,'palette:'+unrelated]);assert.equal(await page.evaluate(()=>Tessera.getState().comparisonMode),'fixed');
 await dragPalette(unrelated);assert.deepEqual(await previewIds(),[...stableOrder,'palette:'+unrelated]);
 await page.click('#compareTargetButton');await page.locator('[data-compare-mode="family"]').click();await page.keyboard.press('Escape');await page.waitForTimeout(150);
 await page.screenshot({path:path.join(os.tmpdir(),'tessera-icon-review.png'),fullPage:true});
 assert.equal(await page.locator('#saveProject').getAttribute('aria-label'),'プロジェクト保存');
 assert(await page.locator('#saveProject .tabler-glyph').evaluate(e=>getComputedStyle(e).maskImage.includes('device-floppy.svg')));
 assert.equal(await page.locator('#saveProject').textContent(),'');
 // Cross-family fixed comparisons retain cards and positions across editing selection.
 await page.click('#compareTargetButton');assert(await page.locator('#compareTargetMenu').isVisible());
 await page.locator('input[data-compare-target="'+unrelated+'"]').check();await page.waitForTimeout(150);
 assert.equal(await page.evaluate(()=>Tessera.getState().comparisonMode),'fixed');assert.deepEqual(await previewIds(),[...stableOrder,'palette:'+unrelated]);
 await page.screenshot({path:path.join(os.tmpdir(),'tessera-compare-target-review.png'),fullPage:true});
 await page.keyboard.press('Escape');const crossEdit=page.locator('[data-preview="'+unrelated+'"] .preview-viewport');await crossEdit.scrollIntoViewIfNeeded();const crossPos=await cardPositions();await crossEdit.click();await page.waitForTimeout(150);assert.equal((await getGroup()).id,unrelated);assert.deepEqual(await cardPositions(),crossPos);assert.equal(await page.locator('[data-current="true"]').getAttribute('data-preview'),unrelated);
 await childRow(pid).click({button:'right'});assert(await page.locator('#compareTargetMenu').isVisible());await page.locator('input[data-compare-target="'+pid+'"]').uncheck();await page.waitForTimeout(100);assert(!((await previewIds()).includes('palette:'+pid)));await page.locator('input[data-compare-target="'+pid+'"]').check();await page.waitForTimeout(100);assert.equal((await previewIds()).at(-1),'palette:'+pid);
 const fixedOrderTest=await previewIds();await page.locator('[data-compare-mode="family"]').click();await page.keyboard.press('Escape');await page.waitForTimeout(100);assert.equal(await page.locator('#previews canvas').count(),2);
 await childRow(pid).click();await page.waitForTimeout(150);assert.deepEqual(await previewIds(),stableOrder);
 await page.click('#compareTargetButton');await page.locator('[data-compare-mode="fixed"]').click();await page.keyboard.press('Escape');await page.waitForTimeout(150);assert.deepEqual(await previewIds(),fixedOrderTest);
 await page.click('#compareTargetButton');await page.locator('[data-compare-mode="family"]').click();await page.keyboard.press('Escape');await page.waitForTimeout(150);assert.deepEqual(await previewIds(),stableOrder);


 // Detaching a child preserves its ID, curve, samples, name, parent, siblings and visible comparison order.
 const detBefore=await page.evaluate(()=>Tessera.getState().groups);
 const detOrder=await previewIds();
 await childRow(firstKid.id).click({button:"right"});
 assert(await page.locator("#detachVariant").isVisible());
 await page.click("#detachVariant");await page.waitForTimeout(100);
 let detAfter=await page.evaluate(()=>Tessera.getState().groups);
 const detached=detAfter.find(g=>g.id===firstKid.id),expectedDetached={...detBefore.find(g=>g.id===firstKid.id)};delete expectedDetached.parentId;delete expectedDetached.legacyOrphan;
 assert.deepEqual(detached,expectedDetached);assert.deepEqual(detAfter.filter(g=>g.id!==firstKid.id),detBefore.filter(g=>g.id!==firstKid.id));
 assert.equal(await childRow(firstKid.id).evaluate(e=>e.classList.contains("variant-row")),false);
 assert.deepEqual(await previewIds(),detOrder);
 await page.click("#undoEdit");await page.waitForTimeout(100);assert.deepEqual(await page.evaluate(()=>Tessera.getState().groups),detBefore);assert.deepEqual(await previewIds(),detOrder);
 await page.click("#redoEdit");await page.waitForTimeout(100);assert.equal((await page.evaluate(id=>Tessera.getState().groups.find(g=>g.id===id),firstKid.id)).parentId,undefined);
 await page.click("#undoEdit");await page.waitForTimeout(100);
 await childRow(pid).click({button:"right"});assert(!(await page.locator("#detachVariant").isVisible()));await page.locator('[data-compare-mode="family"]').click();await page.keyboard.press("Escape");await page.waitForTimeout(100);assert.deepEqual(await previewIds(),detOrder);
 // Whole-palette adjustment is opened from the heading or existing sample-menu entry.
 const originalAdjust=await getGroup(),initialColors=await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex));
 const storedBefore=await page.evaluate(()=>localStorage.getItem("tessera.v1"));
 const imageBefore=await page.locator('[data-current="true"] canvas').evaluate(c=>c.toDataURL());
 await page.locator('.ramp-outer h2').click({button:'right'});assert(await page.locator('#adjustMenu').isVisible());assert.equal(await page.locator('.settings-grid #adjustH').count(),0);
 const aw=await page.locator('#adjustMenu').boundingBox();assert(aw.x>=0&&aw.y>=0&&aw.x+aw.width<=1440&&aw.y+aw.height<=1000);
 await page.fill('#adjustH','40');await page.locator('#adjustH').press('Tab');await page.fill('#adjustC','140');await page.locator('#adjustC').press('Tab');await page.fill('#adjustL','6');await page.locator('#adjustL').press('Tab');await page.waitForTimeout(150);
 const draft=await getGroup();assert.equal(draft.nodes.length,originalAdjust.nodes.length);assert.deepEqual(draft.samples.map(s=>s.t),originalAdjust.samples.map(s=>s.t));assert.notEqual(JSON.stringify(draft.nodes),JSON.stringify(originalAdjust.nodes));assert.notDeepEqual(await page.evaluate(()=>Tessera.getState().colors.map(c=>c.hex)),initialColors);
 assert.notEqual(await page.locator('[data-current="true"] canvas').evaluate(c=>c.toDataURL()),imageBefore);
 assert.equal(await page.evaluate(()=>localStorage.getItem("tessera.v1")),storedBefore);assert(await page.locator('#adjustMenu').isVisible());
 const expected=await page.evaluate(g=>Tessera.adjustGroup(g,{h:40,c:140,l:6}).group,originalAdjust);assert.deepEqual(draft,expected,'preview always recomputes from original');
 assert(!(await page.locator('#adjustStrength').isVisible()));await page.fill('#adjustContrast','70');await page.locator('#adjustContrast').press('Tab');await page.selectOption('#adjustTone','illuminate');await page.waitForTimeout(100);
 assert(await page.locator('#adjustStrength').isVisible());await page.fill('#adjustStrength','0');await page.locator('#adjustStrength').press('Tab');await page.waitForTimeout(100);
 const flat=await page.evaluate(g=>Tessera.adjustGroup(g,{h:40,c:140,l:6,contrast:70,tone:"offset"}).group,originalAdjust);assert.deepEqual(await getGroup(),flat);
 await page.fill('#adjustStrength','160');await page.locator('#adjustStrength').press('Tab');await page.waitForTimeout(100);
 const combined=await page.evaluate(g=>Tessera.adjustGroup(g,{h:40,c:140,l:6,contrast:70,tone:"illuminate",strength:160}).group,originalAdjust);assert.deepEqual(await getGroup(),combined);assert.notDeepEqual(combined.nodes,draft.nodes);
 await page.screenshot({path:path.join(os.tmpdir(),'tessera-illumination-adjust-review.png'),fullPage:true});

 await page.click('#resetAdjust');await page.waitForTimeout(100);assert.deepEqual(await getGroup(),originalAdjust);
 await page.fill('#adjustH','80');await page.locator('#adjustH').press('Tab');await page.keyboard.press('Escape');await page.waitForTimeout(100);assert.deepEqual(await getGroup(),originalAdjust);assert(!(await page.locator('#adjustMenu').isVisible()));
 await page.locator('.ramp-outer h2').click({button:'right'});await page.fill('#adjustContrast','75');await page.locator('#adjustContrast').press('Tab');await page.waitForTimeout(100);assert.notDeepEqual(await getGroup(),originalAdjust);
 const closeBox=await page.locator('#closeAdjust').boundingBox(),titleBox=await page.locator('#adjustMenuHead').boundingBox();assert(closeBox.x>titleBox.x+titleBox.width*.7);assert(await page.locator('#adjustMenuHead').evaluate(e=>parseFloat(getComputedStyle(e).borderBottomWidth)>0));
 await page.screenshot({path:path.join(os.tmpdir(),'tessera-adjust-titlebar-review.png'),fullPage:true});
 await page.click('#closeAdjust');await page.waitForTimeout(100);assert.deepEqual(await getGroup(),originalAdjust);assert(!(await page.locator('#adjustMenu').isVisible()));

 await page.locator('.ramp-outer h2').click({button:'right'});await page.fill('#adjustC','140');await page.locator('#adjustC').press('Tab');await page.mouse.click(2,2);await page.waitForTimeout(100);assert(await page.locator('#adjustMenu').isVisible());assert.notDeepEqual(await getGroup(),originalAdjust);
 const head=await page.locator('#adjustMenuHead').boundingBox(),winBefore=await page.locator('#adjustMenu').boundingBox();await page.mouse.move(head.x+head.width/2,head.y+head.height/2);await page.mouse.down();await page.mouse.move(head.x+head.width/2+80,head.y+head.height/2-75,{steps:6});await page.mouse.up();await page.waitForTimeout(100);const winAfter=await page.locator('#adjustMenu').boundingBox();assert(winAfter.x>winBefore.x+60&&winAfter.y<winBefore.y-50);
 assert(await page.locator('#count').isDisabled());assert(await page.locator('#adjustTargetHint').isVisible());
 const beforeOther=await page.evaluate(id=>Tessera.getState().groups.find(g=>g.id===id),unrelated);
 const targetDraft=await getGroup();await childRow(unrelated).click();await page.waitForTimeout(100);assert(await page.locator('#adjustMenu').isVisible());assert.equal((await getGroup()).id,unrelated);assert(!(await page.locator('#count').isDisabled()));
 await page.fill('#count',String(beforeOther.samples.length+1));await page.locator('#count').press('Tab');await page.waitForTimeout(100);const otherEdit=await getGroup();assert.equal(otherEdit.samples.length,beforeOther.samples.length+1);
 const targetStored=await page.evaluate(id=>JSON.parse(localStorage.getItem("tessera.v1")).groups.find(g=>g.id===id),pid);assert.deepEqual(targetStored,originalAdjust);
 assert.deepEqual(await page.evaluate(id=>Tessera.getState().groups.find(g=>g.id===id),pid),targetDraft);
 await page.click('#cancelAdjust');await page.waitForTimeout(100);assert(!(await page.locator('#adjustMenu').isVisible()));assert.deepEqual(await getGroup(),otherEdit);assert.deepEqual(await page.evaluate(id=>Tessera.getState().groups.find(g=>g.id===id),pid),originalAdjust);
 await page.click('#undoEdit');await page.waitForTimeout(100);assert.deepEqual(await getGroup(),beforeOther);
 await childRow(pid).click();await page.waitForTimeout(100);assert.deepEqual(await getGroup(),originalAdjust);

 await page.click('#sampleMenuButton');await page.click('#openAdjust');assert(await page.locator('#adjustMenu').isVisible());await page.fill('#adjustC','140');await childRow(unrelated).click();await page.waitForTimeout(100);assert(await page.locator('#adjustMenu').isVisible());await page.click('#adjustCandidate');await page.waitForTimeout(100);assert.equal((await getGroup()).id,unrelated);await childRow(pid).click();await page.waitForTimeout(150);assert.equal(await page.locator('#previews canvas').count(),6);assert.deepEqual(await getGroup(),originalAdjust);const adjustedVariant=(await children()).at(-1);assert.equal(adjustedVariant.parentId,pid);assert.equal((await previewIds()).at(-1),'palette:'+adjustedVariant.id);const intendedVariant=await page.evaluate(g=>Tessera.adjustGroup(g,{h:0,c:140,l:0}).group,originalAdjust);assert.deepEqual(comparable(adjustedVariant),comparable(intendedVariant));
 await page.locator('.ramp-outer h2').click({button:'right'});const adjSlider=await page.locator('#adjustCSlider').boundingBox();await page.mouse.move(adjSlider.x+adjSlider.width/3,adjSlider.y+adjSlider.height/2);await page.mouse.down();await page.mouse.move(adjSlider.x+adjSlider.width*.63,adjSlider.y+adjSlider.height/2,{steps:7});await page.mouse.up();await page.waitForTimeout(100);assert(await page.locator('#adjustMenu').isVisible());
 const finalAdjust=await getGroup();assert.notDeepEqual(finalAdjust.nodes,originalAdjust.nodes);await page.click('#applyAdjust');await page.waitForTimeout(100);assert.deepEqual(await getGroup(),finalAdjust);assert(!(await page.locator('#adjustMenu').isVisible()));
 await page.click('#undoEdit');await page.waitForTimeout(100);assert.deepEqual(await getGroup(),originalAdjust);await page.click('#redoEdit');await page.waitForTimeout(100);assert.deepEqual(await getGroup(),finalAdjust);
 // Exports through real browser download.
 const [gpl]=await Promise.all([page.waitForEvent('download'),page.click('#exportAll')]);const gplPath=await gpl.path();assert(fs.readFileSync(gplPath,'utf8').startsWith('GIMP Palette'));
 const [out]=await Promise.all([page.waitForEvent('download'),page.click('#exportLive')]);let file=fs.readFileSync(await out.path());assert.equal(file.readUInt32BE(16),3);assert.equal(file.readUInt32BE(20),2);
 const [project]=await Promise.all([page.waitForEvent('download'),page.click('#saveProject')]);const saved=JSON.parse(fs.readFileSync(await project.path(),'utf8'));assert.equal(saved.format,'Tessera');assert.equal(saved.source.width,3);assert.equal(saved.groups.filter(g=>g.parentId===pid).length,4);assert.equal(saved.candidates,undefined);assert.deepEqual(saved.comparisonOrder[pid],await previewIds());assert.deepEqual(saved.fixedComparisonOrder,fixedOrderTest);assert.equal(saved.comparisonMode,'family');
 assert.equal(await page.locator('#clearCandidates').count(),0);
 // Selection, variant duplication and deletion are reversible and don't change other rows.
 await childRow(firstKid.id).click();await page.waitForTimeout(100);await page.click('#duplicateGroup');await page.waitForTimeout(100);const dup=await getGroup();assert.equal(dup.parentId,pid);assert.deepEqual(comparable(dup),comparable(editedKid));await page.click('#removeGroup');await page.waitForTimeout(100);assert.equal((await children()).length,4);
 await childRow(firstKid.id).click();await page.waitForTimeout(100);await page.click('#removeGroup');await page.waitForTimeout(150);assert.equal((await children()).length,3);assert(!((await previewIds()).includes('palette:'+firstKid.id)));
 // Removing a parent cannot silently discard its existing variations.
 await childRow(pid).click();await page.waitForTimeout(100);const remainingKids=await children();await page.click('#removeGroup');await page.waitForTimeout(150);
 const preserved=await page.evaluate(ids=>Tessera.getState().groups.filter(g=>ids.includes(g.id)),remainingKids.map(g=>g.id));assert.equal(preserved.length,3);assert(preserved.every(g=>!g.parentId));
 await page.click('#undoEdit');await page.waitForTimeout(100);assert.equal((await children()).length,3);
 await page.locator('#projectInput').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});await page.waitForTimeout(350);
 assert.equal(await page.locator('#previews canvas').count(),6);assert.equal(await page.evaluate(()=>Tessera.getState().groups.length),saved.groups.length);assert.deepEqual(await previewIds(),saved.comparisonOrder[pid]);
 await childRow(firstKid.id).click();await page.waitForTimeout(150);assert.deepEqual(await getGroup(),editedKid);await page.screenshot({path:path.join(os.tmpdir(),'tessera-variants-review.png'),fullPage:true});await page.reload();await page.waitForSelector('#ramp .color-tile');await page.waitForTimeout(150);assert.deepEqual(await getGroup(),editedKid);assert.equal((await children()).length,4);assert.deepEqual(await previewIds(),saved.comparisonOrder[pid]);await page.screenshot({path:path.join(os.tmpdir(),'tessera-comparison-order-review.png'),fullPage:true});
 await page.click('#compareTargetButton');await page.locator('[data-compare-mode="fixed"]').click();await page.keyboard.press('Escape');await page.waitForTimeout(150);assert.deepEqual(await previewIds(),fixedOrderTest);await page.reload();await page.waitForSelector('#ramp .color-tile');await page.waitForTimeout(200);assert.equal(await page.evaluate(()=>Tessera.getState().comparisonMode),'fixed');assert.deepEqual(await previewIds(),fixedOrderTest);

 // Legacy version-one saved candidates migrate on actual import without reordering source colors or guessing unknown ownership.
 const migration=await page.evaluate(async()=>{const p=Tessera.makeRamp("Material","#50485F"),hex=["#FFFFFF","#321345","#000000","#FFFFFF"];await Tessera.loadProject({format:"Tessera",version:1,groups:[p],activeId:p.id,candidates:[{name:"Material / 1",colors:hex},{name:"Unknown / old",colors:["#123456"]}]});const s=Tessera.getState();const child=s.groups.find(g=>g.parentId===p.id),orphan=s.groups.find(g=>g.legacyOrphan);return {child:Tessera.computeRamp(child).colors.map(c=>c.hex),orphan:Tessera.computeRamp(orphan).colors.map(c=>c.hex),childName:child.name,orphanParent:orphan.parentId}});
 assert.deepEqual(migration.child,["#FFFFFF","#321345","#000000","#FFFFFF"]);assert.deepEqual(migration.orphan,["#123456"]);assert.equal(migration.childName,'1');assert.equal(migration.orphanParent,undefined);

 const legacyCheck=await page.evaluate(async()=>{const g=Tessera.makeRamp("legacy","#50485F");delete g.huePolicy;g.shadowShift=-31;g.highlightShift=13;const expected=Tessera.computeRamp(g).colors.map(c=>c.hex);await Tessera.loadProject({format:"Tessera",version:1,groups:[g],activeId:g.id});const s=Tessera.getState();return {expected,actual:s.colors.map(c=>c.hex),policy:s.groups[0].huePolicy}});
 assert.deepEqual(legacyCheck.expected,legacyCheck.actual);assert.equal(legacyCheck.policy,'legacy');
 // A wrapped hue path connects at both edges, never across the long arc.
 await page.evaluate(async()=>{const g=Tessera.makeRamp("Hue path","#50485F");g.mode="curve";g.nodes=[{l:.22,c:.08,h:320},{l:.57,c:.12,h:40},{l:.79,c:.10,h:80}];g.huePolicy="manual";g.hueMode="lightness";await Tessera.loadProject({format:"Tessera",version:1,groups:[g],activeId:g.id})});await page.waitForTimeout(150);
 const huePixels=await page.evaluate(()=>{const c=document.getElementById('hueBar'),dpr=c.width/Math.round(c.getBoundingClientRect().width),ww=Math.round(c.getBoundingClientRect().width)-60,ctx=c.getContext('2d');const rgb=(h,y)=>Array.from(ctx.getImageData(Math.floor((30+h/360*ww)*dpr),Math.floor(y*dpr),1,1).data).slice(0,3);return {lo:rgb(20,12),hi:rgb(340,12),normal:rgb(60,12),middle:rgb(180,12)}});
 for(const v of [huePixels.lo,huePixels.hi,huePixels.normal])assert(v.every(x=>x>190),'hue path visibly rendered');
 assert(huePixels.middle.some(x=>x<185),'no long seam-spanning line');
 await page.screenshot({path:path.join(os.tmpdir(),'tessera-context-closed-review.png'),fullPage:true});await page.locator('#ramp .color-tile').last().click({button:'right'});assert(await page.locator('#detailMenu').isVisible());await page.screenshot({path:path.join(os.tmpdir(),'tessera-detail-sample-slider-review.png'),fullPage:true});await page.keyboard.press('Escape');
 // Close preview cards independently, including the original; never delete the palette or source data.
 await page.click('#demoImage');await page.waitForTimeout(100);
 const closeGroupId=(await getGroup()).id;
 const closePaletteBefore=await page.evaluate(()=>Tessera.getState().groups);
 await page.locator('[data-preview="'+closeGroupId+'"] .close-preview').click();await page.waitForTimeout(100);
 assert.equal(await page.locator('[data-preview="'+closeGroupId+'"]').count(),0);
 assert.deepEqual(await page.evaluate(()=>Tessera.getState().groups),closePaletteBefore);
 await page.locator('[data-preview="source"] .close-preview').click();await page.waitForTimeout(100);
 assert.equal(await page.locator('#previews .preview-card').count(),0);
 await page.click('#compareTargetButton');await page.locator('input[data-compare-target="source"]').check();await page.locator('input[data-compare-target="'+closeGroupId+'"]').check();await page.keyboard.press('Escape');await page.waitForTimeout(100);
 assert.equal(await page.locator('#previews canvas').count(),2);
 // Close confirmation: cancel, save and close, open the exported project and close without saving.
 await page.click('#closeProject');assert(await page.locator('#projectCloseDialog').isVisible());await page.click('#cancelProjectClose');assert(await page.locator('#ramp').isVisible());
 await page.click('#closeProject');await page.screenshot({path:path.join(os.tmpdir(),'tessera-close-project-review.png')});
 const [closedFile]=await Promise.all([page.waitForEvent('download'),page.click('#saveProjectClose')]);const closedDoc=JSON.parse(fs.readFileSync(await closedFile.path(),'utf8'));
 assert.equal(closedDoc.source.width,16);assert.deepEqual(closedDoc.groups,closePaletteBefore);assert(await page.locator('#projectWelcome').isVisible());assert(!(await page.locator('.docking-workspace').isVisible()));
 await page.reload();await page.locator('#projectWelcome').waitFor();assert(!(await page.locator('.docking-workspace').isVisible()));
 await page.locator('#projectInput').setInputFiles({name:'closed.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(closedDoc))});await page.locator('#ramp .color-tile').first().waitFor();await page.locator('#previews canvas').nth(1).waitFor();assert.equal(await page.locator('#previews canvas').count(),2);
 await page.click('#closeProject');await page.click('#discardProjectClose');await page.click('#newProject');await page.locator('#ramp .color-tile').first().waitFor();await page.waitForTimeout(100);
 assert.deepEqual(await page.evaluate(()=>Tessera.getState().groups.map(g=>g.name)),['Deep Sky','Berry','Forest','Sand']);
 // Optional item outline is independent, persists in project JSON, and appears in palette sheet.
 const outlineGroup=await getGroup();assert.equal(await page.locator("#outlineCount").inputValue(),"0");
 await page.fill("#outlineCount","3");await page.locator("#outlineCount").press("Tab");await page.locator(".outline-swatch").nth(2).waitFor();assert.equal(await page.locator(".outline-swatch").count(),3);assert.equal(await page.locator("#outlineCountSlider").count(),0);
 assert.equal(await page.locator('#ramp .color-tile').count(),outlineGroup.samples.length);
 await page.fill('#outlineHex','#142332');await page.locator('#outlineHex').press('Tab');
 await page.waitForFunction(()=>Tessera.getState().groups.find(g=>g.id===Tessera.getState().activeId).outlineHex==='#142332');
 await page.click('#paletteBoardButton');await page.locator('#paletteBoard').waitFor();
 assert.equal(await page.locator('#paletteBoardLayout').inputValue(),'diagonal');
 assert.equal(await page.locator('.diagonal-swatch-stage canvas').count(),4);
 const diagCheck=await page.evaluate(()=>{const canvas=document.querySelector('.diagonal-swatch-stage canvas');return {width:canvas.width,height:canvas.height,pixels:[...canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data]}});assert.equal(diagCheck.width,10);assert.equal(diagCheck.height,10);assert.equal(diagCheck.pixels[(3*4)+3],0);assert.equal(diagCheck.pixels[3],255);
 const stackCheck=await page.evaluate(()=>{const d=diagonalSwatch({colors:["#C8C8C8","#646464","#202020"],outlines:["#808080","#404040"]}),pixel=(x,y)=>Array.from(d.data.slice((y*d.width+x)*4,(y*d.width+x)*4+4));return {overlap:pixel(2,2),outlineOverlap:pixel(2,0),outside:pixel(3,0),background:getComputedStyle(document.querySelector(".diagonal-swatch-stage")).backgroundColor}});assert.deepEqual(stackCheck.overlap,[200,200,200,255]);assert.deepEqual(stackCheck.outlineOverlap,[128,128,128,255]);assert.equal(stackCheck.outside[3],0);assert.equal(stackCheck.background,"rgba(0, 0, 0, 0)");
 const [diagPng]=await Promise.all([page.waitForEvent('download'),page.click('#exportPaletteBoard')]);const diagBytes=fs.readFileSync(await diagPng.path());assert.equal(diagBytes.readUInt32BE(16),43);assert.equal(diagBytes.readUInt32BE(20),10);
 await page.screenshot({path:path.join(os.tmpdir(),'tessera-diagonal-board.png')});
 await page.selectOption('#paletteBoardLayout','vertical');
 assert.equal(await page.locator('.palette-board-row').count(),4);
 assert.equal(await page.locator('.palette-board-row').first().locator('.palette-board-cell').count(),10);
 const [boardPng]=await Promise.all([page.waitForEvent('download'),page.click('#exportPaletteBoard')]);const png=fs.readFileSync(await boardPng.path());assert.equal(png.readUInt32BE(16),4);assert.equal(png.readUInt32BE(20),10);
 await page.selectOption("#paletteBoardLayout","horizontal");const [wideBoard]=await Promise.all([page.waitForEvent("download"),page.click("#exportPaletteBoard")]);const widePng=fs.readFileSync(await wideBoard.path());assert.equal(widePng.readUInt32BE(16),10);assert.equal(widePng.readUInt32BE(20),4);
 const [catalogFile]=await Promise.all([page.waitForEvent("download"),page.click("#exportAsepriteCatalog")]);const catalog=JSON.parse(fs.readFileSync(await catalogFile.path(),"utf8"));assert.equal(catalog.format,"TesseraPaletteCatalog");assert.equal(catalog.palettes[0].colors.length,7);assert.equal(catalog.palettes[0].outlines.length,3);assert.equal(catalog.palettes[0].outlines[0],"#142332");
 await page.click('#closePaletteBoard');const [outlineSave]=await Promise.all([page.waitForEvent('download'),page.click('#saveProject')]);const outlineDoc=JSON.parse(fs.readFileSync(await outlineSave.path(),'utf8'));
 assert.equal(outlineDoc.groups[0].outlineHex,'#142332');assert.equal(outlineDoc.groups[0].outlineEnabled,true);assert.equal(outlineDoc.groups[0].outlineCount,3);
 await page.locator('#projectInput').setInputFiles({name:'outline.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(outlineDoc))});await page.waitForFunction(()=>document.getElementById('outlineHex').value==='#142332');
 await page.click('#resetOutline');await page.waitForFunction(()=>Tessera.getState().groups[0].outlineHex===null);
 await page.fill("#outlineCount","0");await page.locator("#outlineCount").press("Tab");await page.locator(".outline-swatch").first().waitFor({state:"detached"});


 // Managed bridge UI: no user file I/O; a synthetic Aseprite peer acknowledges requests.
 await page.evaluate(()=>{
   const c=document.createElement("canvas");c.width=c.height=16;const x=c.getContext("2d");x.fillStyle="#102030";x.fillRect(0,0,16,16);
   const bytes=Array.from(atob(c.toDataURL("image/png").split(",")[1]),c=>c.charCodeAt(0));
   window.liveWrites=[];
   window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
     if(cmd==="publish_palette_sync"){window.liveWrites.push(JSON.parse(args.snapshot));return "C:/test/aseprite-live.json"}
     if(cmd==="read_bridge_sheet")return bytes;
     if(cmd==="list_bridge_clients"){
       const p=window.liveWrites.at(-1),q=p?.control;
       if(!q)return [];
       const selected=q.clientId==="fixture";let phase=selected?q.mode:"idle";
       if(phase==="apply")phase="applied";if(phase==="restore"||phase==="commit")phase="stopped";
       return [JSON.stringify({format:"TesseraBridgeClient",version:1,id:"fixture",session:p.session,timestamp:Math.floor(Date.now()/1000),docToken:"1",ready:true,name:"fixture.aseprite",layer:"Layer",width:16,height:16,phase,imageReady:phase==="preview"||phase==="applied",ack:q.revision})]
     }
     throw Error(cmd);
   }};
 });
 await page.evaluate(()=>window.openLegacyManagedSync());await page.waitForFunction(()=>document.getElementById("sheetClient").value==="fixture");
 await page.click("#sheetConnect");await page.waitForFunction(()=>document.getElementById("sheetCanvas").width===16);
 await page.selectOption("#sheetZoom","8");
 const sheet=await page.locator("#sheetCanvas").boundingBox();
 const region=async(x,y,w,h)=>{await page.mouse.move(sheet.x+(x+.5)*8,sheet.y+(y+.5)*8);await page.mouse.down();await page.mouse.move(sheet.x+(x+w-.5)*8,sheet.y+(y+h-.5)*8,{steps:4});await page.mouse.up()};
 await region(0,0,4,4);await region(8,8,4,4);
 assert.equal(await page.locator("#sheetRegionRows .sheet-region-row").count(),2);
 const palettes=await page.evaluate(()=>Tessera.getState().groups.map(g=>g.id));
 await page.locator("#sheetRegionRows select").nth(1).selectOption(palettes[1]);
 await page.click("#sheetApply");
 await page.waitForFunction(()=>window.liveWrites.some(x=>x.control?.mode==="apply"&&x.control.bindings.length===2));
 await page.locator("#sheetRegionRows select").first().selectOption(palettes[2]);
 await page.waitForFunction(id=>window.liveWrites.some(x=>x.control?.mode==="apply"&&x.control.bindings[0]?.paletteId===id),palettes[2]);
 await page.locator("#sheetRegionRows select").nth(1).selectOption(palettes[3]);
 await page.waitForFunction(id=>window.liveWrites.some(x=>x.control?.mode==="apply"&&x.control.bindings[1]?.paletteId===id),palettes[3]);
 const managedWrites=await page.evaluate(()=>window.liveWrites.filter(x=>x.control?.mode==="apply"));
 assert.equal(new Set(managedWrites.map(x=>x.session)).size,1);
 await page.screenshot({path:path.join(os.tmpdir(),"tessera-sheet-sync-review.png")});
 await page.click("#sheetRestore");await page.waitForFunction(()=>window.liveWrites.some(x=>x.control?.mode==="restore"));
 await page.waitForFunction(()=>document.querySelectorAll("#sheetRegionRows .sheet-region-row").length===0);
 await page.click("#sheetSyncClose");
 console.log("PASS: Tessera managed connection discovery, sheet preview, drag regions, independent palette switches, restore");
 assert.equal(errors.length,0,errors.join('\n'));console.log('PASS: real browser interactions, LC controls/sample strip/H controls drags, blend modes, L/arc hue, image import+alpha, extraction/remap and candidate PNG, GPL+JSON exports, project import; no page errors');
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
