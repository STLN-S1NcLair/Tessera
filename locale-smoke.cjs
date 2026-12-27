const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const candidates=[process.env.CHROMIUM_PATH,chromium.executablePath(),...(process.platform==='win32'?[path.join(process.env['ProgramFiles(x86)']||'','Microsoft','Edge','Application','msedge.exe'),path.join(process.env.PROGRAMFILES||'','Google','Chrome','Application','chrome.exe')]:['/usr/bin/google-chrome','/usr/bin/chromium'])].filter(Boolean);
 const executablePath=candidates.find(p=>fs.existsSync(p));if(!executablePath)throw Error('Chromium unavailable');
 const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.TESSERA_TEST_URL||pathToFileURL(path.join(__dirname,'dist','index.html')).href);
  await page.waitForSelector('#ramp .color-tile');
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  assert.equal(await page.locator('.materials-pane h2').textContent(),'Material palettes');
  assert.equal(await page.locator('#saveProject').getAttribute('title'),'Save (Ctrl+S) / Save As (Ctrl+Shift+S)');
  assert.equal(await page.locator('#previews .preview-card').count()>0,true);
  await page.click('#baseColor');await page.locator('dialog.color-picker').waitFor({state:'visible'});
  assert.equal(await page.locator('dialog.color-picker strong').textContent(),'Choose color');
  await page.locator('.color-cancel').click();
  await page.click('#tg-open');await page.locator('#tg-title').waitFor({state:'visible'});
  assert.equal(await page.locator('#tg-title').textContent(),'Texture generator');await page.click('#tg-close');
  // User-authored palette names must not be translated, even when identical to UI keys.
  await page.evaluate(async()=>{const g=Tessera.makeRamp('素材パレット','#786A90');await Tessera.loadProject({format:'Tessera',version:1,groups:[g],activeId:g.id})});
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>Tessera.getState().groups[0].name),'素材パレット');
  assert((await page.locator('#groups').innerText()).includes('素材パレット'));
  await page.selectOption('#languageSelect','ja');assert(await page.locator('#languagePending').isVisible());
  assert.equal(await page.locator('html').getAttribute('lang'),'en');await page.reload();await page.waitForSelector('#ramp .color-tile');
  assert.equal(await page.locator('html').getAttribute('lang'),'ja');
  assert.equal(await page.locator('.materials-pane h2').textContent(),'素材パレット');
  assert.equal(await page.evaluate(()=>Tessera.getState().groups[0].name),'素材パレット');
  await page.selectOption('#languageSelect','en');await page.reload();await page.waitForSelector('#ramp .color-tile');assert.equal(await page.locator('html').getAttribute('lang'),'en');
  assert.deepEqual(errors,[]);console.log('Language smoke: English and Japanese startup, palette names preserved, picker and generator localized.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
