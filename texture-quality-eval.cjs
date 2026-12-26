/* Independent visual benchmark; original fixtures, no third-party art.
 * NODE_PATH may point to another project's Playwright installation.
 * node texture-quality-eval.cjs [output.png] [seed] [wood=local.png] [stone=local.png] ...
 * TESSERA_EVAL_MASK=1 enables the same UI-inferred mask for all methods.
 * External inputs are local, opaque, square pixel-art PNGs of 8–128 pixels; use explicit
 * wood= or stone= for material type; optional -h/-v/-up/-down suffix specifies flow.
 * For an enlarged screenshot, append @x,y,width,height (center-sample as a 16x16 grid).
 * Omit the material prefix to evaluate both. No artwork is downloaded.
 * Check the actual contact sheet for relief, cluster shape, grain, seam continuity and repetition.
 * Numerical scores are diagnostics, not aesthetics or an algorithm ranking.
 * Reports descriptive (not pass/fail) metrics and writes a nearest-neighbor contact sheet.
 */
const fs=require("node:fs"), path=require("node:path"),os=require("node:os");
const T=require("./texture-generator.js");
const autoMask=process.env.TESSERA_EVAL_MASK==="1";
const n=16, seed=Number(process.argv[3]||2026), output=path.resolve(process.argv[2]||path.join(os.tmpdir(),"tessera-texture-quality.png"));
const wood=["#342323","#4b3230","#62443e","#79544a","#8d6658","#a57b67"];
const slate=["#293136","#384044","#465158","#52605f","#667172","#788582"];
const sandstone=["#514235","#685645","#806b54","#958067","#ad9274","#c2a583"];
function rowsImage(rows,palette){if(rows.length!==n||rows.some(row=>row.length!==n))throw Error("bad fixture size");return T.renderRgb({size:n,tones:Float32Array.from(rows.join(""),c=>Number(c)/(palette.length-1))},palette)}
const boards=[
"0000000000000000",
"4544334443334433",
"3333322233333344",
"3222233333223333",
"3333444433332223",
"4443333322223334",
"3333323334444433",
"2222233333322222",
"0000000000000000",
"3444433344444334",
"3333444433333333",
"4333332222333444",
"3333222233333333",
"3334444433332322",
"3223333333444433",
"2222333322223333"];
const horiz=boards.map((s,y)=>y%8===0?s:s.slice(0,y<8?12:4)+"0"+s.slice((y<8?12:4)+1));
const vert=Array.from({length:16},(_,x)=>boards.map(r=>r[x]).join(""));
const darkStone=[
"3333222344332233","4333322234433223","4433332223443322","3443333222344432",
"2344333332234443","2234433333223444","3223443333322334","3322344333332223",
"3332234443333222","4333223444333322","4433322344433332","3443332234443333",
"2344333322344433","2234433332234443","3223443333223444","3322344333322334"
].map((s,y)=>Array.from(s,(c,x)=>{const p=(x+3*y)%19;return p===0&&c==="3"?"4":c}).join(""));
const tanStone=[
"2223333322223333","2234443333344433","3345554433445544","4455443322344434",
"3333322222233333","2222112223333222","3332222233443333","4443333344554444",
"5444444433444334","4333333222233323","3222222112222222","2333333222333322",
"3444433333444433","4555443334455444","4444332223344433","3333222222333333"
];
const fixtures=[
 {name:"Synthetic / vertical boards",palette:wood,material:"wood",flow:"v",ref:rowsImage(vert,wood)},
 {name:"Synthetic / staggered boards",palette:wood,material:"wood",flow:"h",ref:rowsImage(horiz,wood)},
 {name:"Synthetic / diagonal slate",palette:slate,material:"stone",flow:"down",ref:rowsImage(darkStone,slate)},
 {name:"Synthetic / wavy sandstone",palette:sandstone,material:"stone",flow:"h",ref:rowsImage(tanStone,sandstone)}];
function metrics(im){
 const {width:w,height:h,data}=im, keys=Array.from({length:w*h},(_,i)=>data.slice(i*4,i*4+3).join(",")),
 lum=Array.from({length:w*h},(_,i)=>.2126*data[i*4]+.7152*data[i*4+1]+.0722*data[i*4+2]), hist={}, seen=new Uint8Array(w*h), sizes=[],dir={};
 for(let i=0;i<keys.length;i++){hist[keys[i]]=(hist[keys[i]]||0)+1;if(seen[i])continue;let stack=[i],count=0;seen[i]=1;
  while(stack.length){const k=stack.pop(),x=k%w,y=Math.floor(k/w);count++;for(const j of [x>0?k-1:-1,x<w-1?k+1:-1,y>0?k-w:-1,y<h-1?k+w:-1])if(j>=0&&!seen[j]&&keys[j]===keys[i]){seen[j]=1;stack.push(j)}}sizes.push(count)}
 for(const [label,dx,dy] of [["h",1,0],["v",0,1],["down",1,1],["up",1,-1]]){let equal=0,delta=0,total=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const xx=x+dx, yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;const a=y*w+x,b=yy*w+xx;equal+=keys[a]===keys[b];delta+=Math.abs(lum[a]-lum[b]);total++}dir[label]={equal:round(equal/total),delta:round(delta/total)}}
 const seamH=lum.slice(0,w).reduce((s,v,x)=>s+Math.abs(v-lum[(h-1)*w+x]),0)/w, seamV=Array.from({length:h},(_,y)=>Math.abs(lum[y*w]-lum[y*w+w-1])).reduce((a,b)=>a+b,0)/h;
 return {colors:hist,dir,clusters:sizes.length,singletons:sizes.filter(s=>s===1).length,median:sizes.sort((a,b)=>a-b)[Math.floor(sizes.length/2)],largest:Math.max(...sizes),pixelFraction4to6:round(sizes.filter(s=>s>=4&&s<=6).reduce((a,b)=>a+b,0)/(w*h)),seamH:round(seamH),seamV:round(seamV)};
}
function round(x){return Math.round(x*100)/100}
const pixels=im=>im&&{width:im.width,height:im.height,data:Array.from(im.data)};
(async()=>{
 const {chromium}=require("playwright"); const edge=path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe");
 const browser=await chromium.launch(fs.existsSync(edge)?{executablePath:edge}:{});
 try {
 const page=await browser.newPage();
 const decode=async url=>page.evaluate(async url=>{const im=new Image();im.src=url;await im.decode();let c=document.createElement("canvas");c.width=im.width;c.height=im.height;const g=c.getContext("2d");g.drawImage(im,0,0);return {width:c.width,height:c.height,data:Array.from(g.getImageData(0,0,c.width,c.height).data)}},url);
 const getPalette=d=>[...new Set(Array.from({length:d.width*d.height},(_,i)=>"#"+d.data.slice(i*4,i*4+3).map(v=>v.toString(16).padStart(2,"0")).join("")))].sort((a,b)=>lumHex(a)-lumHex(b));
 const linear=x=>x/255<=.04045?x/255/12.92:Math.pow((x/255+.055)/1.055,2.4);
 const lumHex=h=>.2126*linear(parseInt(h.slice(1,3),16))+.7152*linear(parseInt(h.slice(3,5),16))+.0722*linear(parseInt(h.slice(5,7),16));
 if(process.env.TESSERA_EVAL_ONLY_LOCAL==="1"&&process.argv.length>4)fixtures.length=0;
 for(const arg of process.argv.slice(4)){
  const match=arg.match(/^(wood|stone)(?:-(h|v|down|up))?=(.+)$/),input=match?match[3]:arg,crop=input.match(/@(\d+),(\d+),(\d+),(\d+)$/),file=path.resolve(crop?input.slice(0,crop.index):input),bin=fs.readFileSync(file);
  if(path.extname(file).toLowerCase()!==".png"||!bin.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error("Expected a local PNG: "+file);
  if(bin.length<24)throw Error("Invalid PNG header: "+file);
  const w=bin.readUInt32BE(16),h=bin.readUInt32BE(20);
  if(!crop&&(w!==h||w<8||w>128))throw Error("Expected square 8–128px tile; screenshot crop syntax is @x,y,width,height: "+file);
  if(crop&&(w>4096||h>4096))throw Error("Screenshot too large: "+file);
  let d=await decode("data:image/png;base64,"+bin.toString("base64"));
  if(crop){const [x,y,cw,ch]=crop.slice(1).map(Number);if(x+cw>d.width||y+ch>d.height||cw<16||ch<16)throw Error("Crop outside image or smaller than 16x16: "+file);
   const data=[];for(let yy=0;yy<16;yy++)for(let xx=0;xx<16;xx++){const sx=x+Math.floor((xx+.5)*cw/16),sy=y+Math.floor((yy+.5)*ch/16);data.push(...d.data.slice((sy*d.width+sx)*4,(sy*d.width+sx)*4+4))}d={width:16,height:16,data};}
  if(d.data.some((v,i)=>i%4===3&&v!==255))throw Error("Expected opaque tile: "+file);
  const palette=getPalette(d);if(palette.length<2||palette.length>256)throw Error("Expected 2–256 distinct palette colors: "+file);
  for(const material of match?[match[1]]:["wood","stone"])fixtures.push({name:({"170220":"Vertical wood","170221":"Staggered wood","170223":"Diagonal stone","170224":"Wavy stone"}[path.basename(file).match(/-(\d{6})\)/)?.[1]]||"Local / "+path.basename(file)+" / "+material),palette,material,flow:match?.[2]||"auto",ref:d});
 }
 const demo=fs.readFileSync(path.join(__dirname,"app.js"),"utf8").match(/"png": "(data:image\/png;base64,[^"]+)"/);
 if(demo&&process.env.TESSERA_EVAL_ONLY_LOCAL!=="1"){const d=await decode(demo[1]);
 if(d.width===n&&d.height===n){const palette=getPalette(d);if(palette.length>=2&&palette.length<=16)fixtures.push({name:"Built-in demo / stone",palette,ref:d,material:"stone",flow:"auto"},{name:"Built-in demo / wood",palette,ref:d,material:"wood",flow:"auto"});}}
 const names=["reference","legacy","relief","exemplar","hybrid"],report=[];
 for(const f of fixtures){const profile=T.analyzeReferences([f.ref]),p=T.normalizeOptions({material:f.material,flow:f.flow,size:f.ref.width,count:4,mode:"single",seed},profile),mask=autoMask?T.inferMask(profile,p.size,p.material):null,generated=T.generate(profile,{...p,engine:"compare"},mask);
  const cells=[{name:"reference",image:pixels(f.ref),metrics:metrics(f.ref)}];for(const name of names.slice(1)){const a=generated.find(t=>t.engine===name),im=a&&T.renderRgb(a,f.palette);cells.push({name,image:pixels(im),metrics:im&&metrics(im)})}report.push({name:f.name,maskPixels:mask?Array.from(mask.mask).reduce((a,b)=>a+b,0):0,cells});}
 const png=await page.evaluate(({report,names,autoMask})=>{const c=document.createElement("canvas"),cw=278,rh=234;c.width=names.length*cw+28;c.height=report.length*rh+56;const g=c.getContext("2d");g.imageSmoothingEnabled=false;g.fillStyle="#202328";g.fillRect(0,0,c.width,c.height);g.fillStyle="#ddd";g.font="bold 16px sans-serif";names.forEach((s,i)=>g.fillText(s.toUpperCase(),16+i*cw,24));
 for(let y=0;y<report.length;y++){const row=report[y],yy=42+y*rh;g.fillStyle="#ddd";g.font="bold 13px sans-serif";g.fillText(row.name+(autoMask?" ("+row.maskPixels+" mask px)":""),16,yy);for(let x=0;x<row.cells.length;x++){const v=row.cells[x],xx=16+x*cw;if(!v.image){g.fillStyle="#777";g.fillText("module pending",xx,yy+60);continue;}const a=document.createElement("canvas");a.width=v.image.width;a.height=v.image.height;const ctx=a.getContext("2d");ctx.putImageData(new ImageData(Uint8ClampedArray.from(v.image.data),a.width,a.height),0,0);g.drawImage(a,xx,yy+12,64,64);for(let i=0;i<3;i++)for(let j=0;j<3;j++)g.drawImage(a,xx+84+j*64,yy+12+i*64,64,64);g.fillStyle="#bbb";g.font="11px monospace";const m=v.metrics;g.fillText("single "+m.singletons+" | groups "+m.clusters,xx,yy+218);}}return c.toDataURL("image/png").split(",")[1]}, {report,names,autoMask});
 fs.writeFileSync(output,Buffer.from(png,"base64"));console.error("Wrote: "+output);console.log(JSON.stringify(report.map(r=>({name:r.name,seed,autoMask,maskPixels:r.maskPixels,cells:r.cells.map(({name,metrics})=>({name,metrics}))})),null,2));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
