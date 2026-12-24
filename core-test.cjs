const {readFileSync}=require("node:fs");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const path=require("node:path");
class ImageData {
 constructor(data,width,height){if(typeof data==="number"){this.width=data;this.height=width;this.data=new Uint8ClampedArray(data*width*4)}else{this.width=width;this.height=height;this.data=data}}
}
const source=readFileSync(path.join(__dirname,"index.html"),"utf8").match(/<script>([\s\S]*)<\/script>/)[1];
new Function(source); // Entire browser script parses.
const c=vm.createContext({ImageData,console,crypto:require("node:crypto").webcrypto,Uint8ClampedArray,Int8Array});
const engine=source.slice(source.indexOf("const clamp="),source.indexOf("let groups=DEFAULT_GROUPS"));
const texture=source.slice(source.indexOf("function imageColors"),source.indexOf("function refreshSource"));
vm.runInContext(engine+"\n"+texture+"\n globalThis.api={rgbToLab,labToRgb,labToLch,lchToLab,mapGamut,hexRgb,rgbHex,hexLch,wrapH,deltaH,rgbToHsv,hsvToRgb,makeRamp,computeRamp,measurePath,groupFromColors,transformed,extractColors,indexMap,recolor};",c);
const t=c.api;
const examples=["#000000","#FFFFFF","#FF0000","#00FF00","#0000FF","#3A292D","#50485F","#AB28CD"];
for(const h of examples)assert.equal(t.mapGamut(t.hexLch(h)).hex,h);
for(let i=0;i<300;i++){let h="#"+Math.floor(Math.random()*0x1000000).toString(16).padStart(6,"0").toUpperCase();assert.equal(t.mapGamut(t.hexLch(h)).hex,h)}
assert.equal(t.deltaH(350,10),20);assert.equal(t.deltaH(10,350),-20);
const out=t.mapGamut({l:.65,c:.4,h:240});assert(out.mapped&&out.c<.4);assert.equal(out.l,.65);assert.equal(out.h,240);assert(out.rgb.every(x=>x>=0&&x<=1));
for(const h of examples){let rgb=t.hexRgb(h);assert.equal(t.rgbHex(t.hsvToRgb(t.rgbToHsv(rgb))),h)}
let g=t.makeRamp("test","#3A292D");for(let mode of ["base","anchors","curve"])for(let blend of ["OKLCH","RGB","HSV"]){g.mode=mode;g.blend=blend;const {colors,measure}=t.computeRamp(g);assert.equal(colors.length,7);assert(colors.every(c=>/^#[A-F0-9]{6}$/.test(c.hex)));assert(measure.dist>=0);assert(measure.list.every(v=>Number.isFinite(v.d)))}
g.mode="anchors";g.hueMode="none";g.shadow="#22245C";g.base="#815E45";g.light="#DFC5C3";const blends=["OKLCH","RGB","HSV"].map(b=>{g.blend=b;return t.computeRamp(g).colors.map(c=>c.hex).join()});assert.equal(new Set(blends).size,3);
g.mode="curve";g.blend="OKLCH";g.nodes=[{l:.12,c:.02,h:300},{l:.31,c:.19,h:340},{l:.5,c:.08,h:15},{l:.76,c:.12,h:20}];g.shadowShift=-80;g.highlightShift=40;
const L=t.computeRamp(g,"lightness").colors.map(c=>c.hex).join(),arc=t.computeRamp(g,"distance").colors.map(c=>c.hex).join();assert.notEqual(L,arc);
g.samples[2].h=225;assert.equal(t.computeRamp(g,"lightness").colors[2].h,225);assert.equal(t.computeRamp(g,"distance").colors[2].h,225);
let reconstructed=t.groupFromColors("source",["#FFFFFF","#000000","#3A292D","#50485F"]);assert.deepEqual(Array.from(t.computeRamp(reconstructed).colors,x=>x.hex),["#000000","#3A292D","#50485F","#FFFFFF"]);
let data=new ImageData(new Uint8ClampedArray([0,0,0,0,12,20,30,128,210,230,240,255]),3,1),pal=t.extractColors(data,7);assert.equal(pal.length,2);let dst=t.recolor(data,["#112233","#AACCEE"],pal,t.indexMap(data,pal));assert.deepEqual(Array.from(dst.data),[0,0,0,0,17,34,51,128,170,204,238,255]);assert.equal(dst.width,3);assert.equal(dst.height,1);
data=new ImageData(32,32);for(let i=0;i<1024;i++){data.data.set([i%256,(i*13)%256,(Math.floor(i/8)*29)%256,255],i*4)};pal=t.extractColors(data,8);assert(pal.length<=8&&pal.length>=2);assert.equal(t.extractColors(data,8).join(),pal.join());console.log("PASS: JS syntax, 308 OKLCH roundtrips, RGB/HSV roundtrips, hue wrapping, gamut mapping, all generation/blend modes, distinct L/arc and manual hue, exact imported palette ramps, deterministic extraction, alpha/dimension preserving recolor");
