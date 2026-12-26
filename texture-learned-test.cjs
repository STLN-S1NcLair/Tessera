/* Portable learned-engine fixtures. No Minecraft artwork. */
const assert=require("assert/strict"),T=require("./texture-generator.js"),L=require("./texture-learned.js");
function im(n,fn){const d=new Uint8ClampedArray(n*n*4);for(let y=0;y<n;y++)for(let x=0;x<n;x++){const v=fn(x,y);d.set([v,v,v,255],(y*n+x)*4)}return {width:n,height:n,data:d}}
const fixture=im(16,(x,y)=>[24,47,81,131,174][((y+(x>>2))%4===0?0:((x+y*3)%5))]),p=T.analyzeReferences([fixture]),opts={engine:"learned",material:"stone",size:16,count:1,seed:310,contrast:1,patternStrength:.65,cluster:.8};
const a=T.generate(p,opts)[0],b=T.generate(p,opts)[0],c=T.generate(p,{...opts,seed:311})[0];assert.deepEqual(a,b);assert.notDeepEqual(a.tones,c.tones);assert(a.tones.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
const inspect=L.inspect(p,T.normalizeOptions(opts,p),opts.seed);assert.deepEqual(a.tones,inspect.tones);assert.deepEqual(Array.from(inspect.rankCounts),Array.from({length:inspect.rankCounts.length},(_,k)=>Array.from(inspect.ranks).filter(v=>v===k).length));
const mixed=T.generate(p,{...opts,count:2,mode:"mixed"});for(let i=0;i<16;i++)for(const j of [i,240+i,16*i,16*i+15])assert.equal(mixed[0].tones[j],mixed[1].tones[j]);
for(const style of ["long","connected","motifs","grammar"]){let v=T.generate(p,{...opts,size:8,learnedStyle:style})[0];assert.equal(v.tones.length,64)}
const flat=T.analyzeReferences([im(8,()=>42)]);assert(T.generate(flat,{...opts,size:8})[0].tones.every(v=>v===.5));
const binary=T.analyzeReferences([im(8,(x,y)=>(x+y)%3?68:133)]);const bi=T.generate(binary,{...opts,size:8})[0];assert.equal(new Set(bi.tones).size,2);
assert.throws(()=>T.generate(p,{...opts,size:64}),/32px/);
assert.throws(()=>T.generate(p,{...opts,material:"wood"}),/石材/);
console.log("PASS: learned 3-region synthesis, deterministic fresh seeds, exact shade counts, four styles, binary/flat sources, mixed edges and supported-size validation");
