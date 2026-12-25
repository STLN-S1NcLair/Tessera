const {readFileSync}=require("node:fs");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const path=require("node:path");
class ImageData {
 constructor(data,width,height){if(typeof data==="number"){this.width=data;this.height=width;this.data=new Uint8ClampedArray(data*width*4)}else{this.width=width;this.height=height;this.data=data}}
}
const source=readFileSync(path.join(__dirname,"app.js"),"utf8");
new Function(source); // Entire browser script parses.
const c=vm.createContext({ImageData,console,crypto:require("node:crypto").webcrypto,Uint8ClampedArray,Int8Array});
const engine=source.slice(source.indexOf("const clamp="),source.indexOf("let groups=DEFAULT_GROUPS"));
const texture=source.slice(source.indexOf("function imageColors"),source.indexOf("function refreshSource"));
vm.runInContext(engine+"\n"+texture+"\n globalThis.api={rgbToLab,labToRgb,labToLch,lchToLab,mapGamut,hexRgb,rgbHex,hexLch,wrapH,deltaH,hueSegments,rgbToHsv,hsvToRgb,makeRamp,computeRamp,measurePath,translatedNodes,adjustGroup,groupFromColors,legacyCandidateRamp,migrateCandidates,transformed,extractColors,indexMap,recolor,buildSourcePaletteMap,recolorSourceRoles,applyItemOutline,outlineColor,outlineColors,paletteHexes};",c);
const t=c.api;
const examples=["#000000","#FFFFFF","#FF0000","#00FF00","#0000FF","#3A292D","#50485F","#AB28CD"];
for(const h of examples)assert.equal(t.mapGamut(t.hexLch(h)).hex,h);
for(let i=0;i<300;i++){let h="#"+Math.floor(Math.random()*0x1000000).toString(16).padStart(6,"0").toUpperCase();assert.equal(t.mapGamut(t.hexLch(h)).hex,h)}
assert.equal(t.deltaH(350,10),20);assert.equal(t.deltaH(10,350),-20);
const seg=(...h)=>JSON.parse(JSON.stringify(t.hueSegments(h.map(h=>({h})))));
assert.deepEqual(seg(20,80,110),[[20,80],[80,110]]);
assert.deepEqual(seg(350,10),[[350,360],[0,10]]);
assert.deepEqual(seg(10,350),[[10,0],[360,350]]);
assert.deepEqual(seg(0,360,0),[]);
assert.deepEqual(seg(330,0,30),[[330,360],[0,30]]);
assert.deepEqual(seg(90,270),[[90,0],[360,270]]);
const out=t.mapGamut({l:.65,c:.4,h:240});assert(out.mapped&&out.c<.4);assert.equal(out.l,.65);assert.equal(out.h,240);assert(out.rgb.every(x=>x>=0&&x<=1));
for(const h of examples){let rgb=t.hexRgb(h);assert.equal(t.rgbHex(t.hsvToRgb(t.rgbToHsv(rgb))),h)}
let g=t.makeRamp("test","#3A292D");for(let mode of ["base","anchors","curve"])for(let blend of ["OKLCH","RGB","HSV"]){g.mode=mode;g.blend=blend;const {colors,measure}=t.computeRamp(g);assert.equal(colors.length,7);assert(colors.every(c=>/^#[A-F0-9]{6}$/.test(c.hex)));assert(measure.dist>=0);assert(measure.list.every(v=>Number.isFinite(v.d)))}
g.mode="anchors";g.hueMode="none";g.shadow="#22245C";g.base="#815E45";g.light="#DFC5C3";const blends=["OKLCH","RGB","HSV"].map(b=>{g.blend=b;return t.computeRamp(g).colors.map(c=>c.hex).join()});assert.equal(new Set(blends).size,3);
// All three chosen anchors are interpolated exactly and share a continuous tangent.
g.blend="OKLCH";const ar=t.computeRamp(g),eps=1e-5;
for(const [x,h] of [[0,g.shadow],[.5,g.base],[1,g.light]])assert.equal(t.mapGamut(ar.sample(x)).hex,h);
const left=ar.sample(.5-eps),mid=ar.sample(.5),right=ar.sample(.5+eps);
for(const k of ["l","c"])assert(Math.abs((mid[k]-left[k])/eps-(right[k]-mid[k])/eps)<.001,"continuous anchor tangent "+k);
g.mode="curve";g.blend="OKLCH";g.nodes=[{l:.12,c:.02,h:300},{l:.31,c:.19,h:340},{l:.5,c:.08,h:15},{l:.76,c:.12,h:20}];g.shadowShift=-80;g.highlightShift=40;
g.huePolicy="legacy";const L=t.computeRamp(g,"lightness").colors.map(c=>c.hex).join(),arc=t.computeRamp(g,"distance").colors.map(c=>c.hex).join();assert.notEqual(L,arc);
g.samples[2].h=225;assert.equal(t.computeRamp(g,"lightness").colors[2].h,225);assert.equal(t.computeRamp(g,"distance").colors[2].h,225);
// Manual hue interpolation uses L vs arc distance, with exact anchor hues.
g.huePolicy="manual";g.samples[2].h=null;
const ml=t.computeRamp(g,"lightness"),ma=t.computeRamp(g,"distance");
assert(ml.colors.some((v,i)=>Math.abs(t.deltaH(v.raw.h,ma.colors[i].raw.h))>0.001));
for(let i=0;i<g.nodes.length;i++){const pos=i/(g.nodes.length-1);assert(Math.abs(t.deltaH(ml.get(pos,i,null).raw.h,g.nodes[i].h))<1e-5);assert(Math.abs(t.deltaH(ma.get(pos,i,null).raw.h,g.nodes[i].h))<1e-5)}
const legacy=t.makeRamp("old","#3A292D");legacy.huePolicy="legacy";legacy.shadowShift=-12;legacy.highlightShift=10;const old=t.computeRamp(legacy);delete legacy.huePolicy;assert.equal(t.computeRamp(legacy).colors.map(c=>c.hex).join(),old.colors.map(c=>c.hex).join());
const pan=t.translatedNodes(g.nodes,10,-10),deltaL=pan[0].l-g.nodes[0].l,deltaC=pan[0].c-g.nodes[0].c;
assert(pan.every((n,i)=>n.l>=0&&n.l<=1&&n.c>=0&&n.c<=.4&&Math.abs(n.l-g.nodes[i].l-deltaL)<1e-9&&Math.abs(n.c-g.nodes[i].c-deltaC)<1e-9&&n.h===g.nodes[i].h));
// Whole-palette adjustment preserves point count, sampled positions, and exact neutral state.
g.samples[2].h=350;const orig=JSON.stringify(g),neutral=t.adjustGroup(g,{h:0,c:100,l:0});assert.equal(JSON.stringify(neutral.group),orig);
const adjusted=t.adjustGroup(g,{h:30,c:300,l:100});
assert.equal(JSON.stringify(g),orig);assert.equal(adjusted.group.id,g.id);assert.equal(adjusted.group.nodes.length,g.nodes.length);
assert(adjusted.group.nodes.every((n,i)=>Math.abs(n.l-g.nodes[i].l-adjusted.dl)<1e-8&&Math.abs(n.c-g.nodes[i].c*adjusted.cm)<1e-8&&Math.abs(t.deltaH(g.nodes[i].h,n.h)-30)<1e-8&&n.l<=1&&n.c<=.4));assert(adjusted.dl<1&&adjusted.cm<3);
assert.deepEqual(Array.from(adjusted.group.samples,s=>s.t),Array.from(g.samples,s=>s.t));assert.equal(adjusted.group.samples[2].h,20);
assert.equal(JSON.stringify(t.adjustGroup(g,{h:30,c:300,l:100}).group),JSON.stringify(adjusted.group));
// Contrast uses one shared midpoint scale; tone lightness is bounded and monotonic.
const lowContrast=t.adjustGroup(g,{h:0,c:100,l:0,contrast:65});
const pivot=(Math.min(...g.nodes.map(n=>n.l))+Math.max(...g.nodes.map(n=>n.l)))/2;
assert(lowContrast.group.nodes.every((n,i)=>Math.abs(n.l-(pivot+(g.nodes[i].l-pivot)*.65))<1e-8));
const highContrast=t.adjustGroup(g,{h:0,c:100,l:80,contrast:300});
assert(highContrast.group.nodes.every((n,i)=>n.l>=0&&n.l<=1&&Math.abs(n.l-(pivot+(g.nodes[i].l-pivot)*highContrast.contrast+highContrast.dl))<1e-8));
// Lighting-inspired edit: actual L displacement controls contrast/chroma factors.
const illumUp=t.adjustGroup(g,{h:0,c:100,l:10,contrast:100,tone:"illuminate",strength:100}),illumDown=t.adjustGroup(g,{h:0,c:100,l:-10,contrast:100,tone:"illuminate",strength:100});
assert(Math.abs(illumUp.autoContrast-Math.exp(.14))<1e-8&&Math.abs(illumUp.autoChroma-Math.exp(.07))<1e-8);
assert(Math.abs(illumDown.autoContrast-Math.exp(-.14))<1e-8&&Math.abs(illumDown.autoChroma-Math.exp(-.07))<1e-8);
assert(illumUp.contrast>1&&illumUp.cm>1&&illumDown.contrast<1&&illumDown.cm<1);
assert.equal(JSON.stringify(t.adjustGroup(g,{h:0,c:100,l:0,contrast:100,tone:"illuminate",strength:200}).group),JSON.stringify(g));
assert.equal(JSON.stringify(t.adjustGroup(g,{h:0,c:100,l:10,contrast:100,tone:"illuminate",strength:0}).group),JSON.stringify(t.adjustGroup(g,{h:0,c:100,l:10,contrast:100}).group));
const tight={...g,nodes:[{l:0,c:.01,h:20},{l:.5,c:.2,h:30},{l:1,c:.01,h:50}]};
const limited=t.adjustGroup(tight,{h:0,c:300,l:80,contrast:300,tone:"illuminate",strength:200});assert.equal(limited.dl,0);assert(limited.group.nodes.every((n,i)=>Number.isFinite(n.l)&&n.l>=0&&n.l<=1&&n.c<=.4&&(i===0||n.l>=limited.group.nodes[i-1].l)));assert.equal(limited.autoContrast,1);
// Legacy color-only candidates must preserve palette order, repeated colors and one-color counts.
const oldParent=t.makeRamp("Material","#50485F"),oldParent2=t.makeRamp("Other","#303030");
const legacyColors=["#FFFFFF","#220033","#000000","#FFFFFF"],oldRows=t.migrateCandidates([oldParent,oldParent2],[{name:"Material / candidate",colors:legacyColors},{name:"Unknown",colors:["#123456"]}]);
assert.equal(oldRows[2].parentId,oldParent.id);assert.equal(oldRows[2].name,"candidate");
assert.deepEqual(Array.from(t.computeRamp(oldRows[2]).colors,c=>c.hex),legacyColors);
assert(oldRows[3].legacyOrphan&&!oldRows[3].parentId);assert.deepEqual(Array.from(t.computeRamp(oldRows[3]).colors,c=>c.hex),["#123456"]);
const ambiguous=t.migrateCandidates([oldParent,t.makeRamp("Material","#111111")],[{name:"Material / 1",colors:["#AABBCC","#654321"]}]);assert(ambiguous[2].legacyOrphan&&!ambiguous[2].parentId);
let reconstructed=t.groupFromColors("source",["#FFFFFF","#000000","#3A292D","#50485F"]);assert.deepEqual(Array.from(t.computeRamp(reconstructed).colors,x=>x.hex),["#000000","#3A292D","#50485F","#FFFFFF"]);
let data=new ImageData(new Uint8ClampedArray([0,0,0,0,12,20,30,128,210,230,240,255]),3,1),pal=t.extractColors(data,7);assert.equal(pal.length,2);let dst=t.recolor(data,["#112233","#AACCEE"],pal,t.indexMap(data,pal));assert.deepEqual(Array.from(dst.data),[0,0,0,0,17,34,51,128,170,204,238,255]);assert.equal(dst.width,3);assert.equal(dst.height,1);
data=new ImageData(32,32);for(let i=0;i<1024;i++){data.data.set([i%256,(i*13)%256,(Math.floor(i/8)*29)%256,255],i*4)};pal=t.extractColors(data,8);assert(pal.length<=8&&pal.length>=2);assert.equal(t.extractColors(data,8).join(),pal.join());console.log("PASS: JS syntax, 308 OKLCH roundtrips, RGB/HSV roundtrips, hue wrapping, gamut mapping, all generation/blend modes, distinct L/arc and manual hue, exact imported palette ramps, deterministic extraction, alpha/dimension preserving recolor");

// Separate outline color never changes the ramp sample count or the source alpha.
const og=t.makeRamp("Item","#6C8B96");assert.equal(t.outlineColor(og),null);
og.outlineEnabled=true;const ordinary=t.computeRamp(og).colors;const auto=t.outlineColor(og);
assert(t.hexLch(auto).l<Math.min(...ordinary.map(c=>c.l)));
assert.equal(t.paletteHexes(og).length,ordinary.length+1);
og.outlineHex="#142332";assert.equal(t.outlineColor(og),"#142332");
const icon=new ImageData(5,5);for(let y=1;y<4;y++)for(let x=1;x<4;x++)icon.data.set([100,150,200,x===1&&y===1?128:255],(y*5+x)*4);
const bordered=t.applyItemOutline(icon,og.outlineHex),p=(d,x,y)=>Array.from(d.data.slice((y*5+x)*4,(y*5+x)*4+4));
assert.deepEqual(p(bordered,1,1),[20,35,50,128]);assert.deepEqual(p(bordered,2,2),[100,150,200,255]);assert.deepEqual(p(bordered,0,0),[0,0,0,0]);assert.deepEqual(p(icon,1,1),[100,150,200,128]);
const opaque=new ImageData(new Uint8ClampedArray(16).fill(255),2,2);assert.deepEqual(Array.from(t.applyItemOutline(opaque,"#000000").data),Array.from(opaque.data));
console.log("PASS: independent outline shade, alpha-preserving inner silhouette, opaque texture unchanged");

// Multi-color outlines use source lightness rank, without altering the normal ramp.
og.outlineCount=3;const outlineRamp=t.outlineColors(og);assert.equal(outlineRamp.length,3);assert.equal(outlineRamp[0],og.outlineHex);assert.deepEqual(t.computeRamp(og).colors,ordinary);assert.equal(t.paletteHexes(og).length,ordinary.length+3);const rank=new Int8Array(25);rank[1*5+1]=0;rank[1*5+2]=2;const multi=t.applyItemOutline(icon,outlineRamp,rank,3);assert.deepEqual(p(multi,1,1).slice(0,3),Array.from(t.hexRgb(outlineRamp[0]),v=>Math.round(v*255)));assert.deepEqual(p(multi,2,1).slice(0,3),Array.from(t.hexRgb(outlineRamp[2]),v=>Math.round(v*255)));assert.deepEqual(p(multi,2,2),p(icon,2,2));og.outlineEnabled=false;assert.equal(t.outlineColors(og).length,0);console.log("PASS: independent multi-shade outline generation and rank mapping");

const autoGroup=t.makeRamp("Dark","#6C8B96");autoGroup.outlineEnabled=true;autoGroup.outlineCount=8;const autoDark=t.outlineColors(autoGroup);assert.equal(autoDark.length,8);assert(autoDark.every(h=>t.hexLch(h).l<Math.min(...t.computeRamp(autoGroup).colors.map(c=>c.l))));autoGroup.mode="anchors";autoGroup.shadow="#000000";assert(t.outlineColors(autoGroup).every(h=>h==="#000000"));

const src=["#112233","#445566","#778899"]; const main=["#334455","#AABBCC"], edge=["#010203"];let roles=Array.from(t.buildSourcePaletteMap(src,main,edge,[]));assert.deepEqual(roles,["#334455","#AABBCC","#AABBCC"]);roles=Array.from(t.buildSourcePaletteMap(src,main,edge,["#112233"]));assert.deepEqual(roles,["#010203","#334455","#AABBCC"]);roles=Array.from(t.buildSourcePaletteMap(src,main,[],["#112233"]));assert.deepEqual(roles,[null,"#334455","#AABBCC"]);const pixels=new ImageData(new Uint8ClampedArray([17,34,51,128,68,85,102,255,119,136,153,255,0,0,0,0]),4,1),maskIndex=new Int8Array([0,1,2,-1]);const result=t.recolorSourceRoles(pixels,main,[],src,maskIndex,["#112233"]);assert.deepEqual(Array.from(result.data.slice(0,4)),[17,34,51,128]);assert.deepEqual(Array.from(result.data.slice(4,8)),[51,68,85,255]);assert.deepEqual(Array.from(result.data.slice(12,16)),[0,0,0,0]);console.log("PASS: explicit source outline roles, zero outlines preserve source, alpha preserved");
