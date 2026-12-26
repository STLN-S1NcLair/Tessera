/* Deterministic, palette-only, reference-conditioned and seam tests for the procedural generator. */
const assert=require("node:assert/strict");
const T=require("./texture-generator.js");
function reference(w,h,fn){const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const k=(y*w+x)*4,v=fn(x,y);data.set([v,v,v,255],k)}return {width:w,height:h,data}}
const wood=reference(16,16,(x,y)=>y===0||y===8?27:88+((y*5+Math.round(x/6))%5)*28);
const stone=reference(16,16,(x,y)=>50+(Math.imul(x+3,y+13)*73%170));
const woodP=T.analyzeReferences([wood]),stoneP=T.analyzeReferences([stone]),both=T.analyzeReferences([wood,stone]);
assert.equal(woodP.horizontal,true);
assert(woodP.coherence>stoneP.coherence);
assert(both.edgeDensity>woodP.edgeDensity&&both.edgeDensity<stoneP.edgeDensity);
assert.notDeepEqual(woodP.quantiles,stoneP.quantiles);
const opts={size:16,count:8,seed:120,material:"stone",variation:.9,mode:"mixed",cracks:.6};
const a=T.generate(stoneP,opts),again=T.generate(stoneP,opts);
assert.equal(a.length,8);assert.deepEqual(a,again);assert.notDeepEqual(a[0].tones,a[1].tones);
assert.notDeepEqual(a[1].tones,T.generate(stoneP,{...opts,seed:121})[1].tones);
assert.notDeepEqual(a[1].tones,T.generate(woodP,opts)[1].tones);
assert.notDeepEqual(a[1].tones,T.generate(both,opts)[1].tones);
assert.notDeepEqual(a[1].tones,T.generate(stoneP,{...opts,material:"wood"})[1].tones);
for(const mode of ["single","mixed"])for(const rotation of [0,90,180,270])for(const flip of ["none","h","v","hv"]){
 const tiles=T.generate(stoneP,{...opts,mode,rotation,flip,size:16});
 for(const tile of tiles)for(let i=0;i<tile.size;i++){
   const n=tile.size,j=i*n;
   if(mode==="mixed"){
    assert.equal(tile.tones[i],tiles[0].tones[i],"mixed north edge");
    assert.equal(tile.tones[j],tiles[0].tones[j],"mixed west edge");
    assert.equal(tile.tones[(n-1)*n+i],tiles[0].tones[(n-1)*n+i],"mixed south edge");
    assert.equal(tile.tones[j+n-1],tiles[0].tones[j+n-1],"mixed east edge");
   }
 }
}
const mask=T.inferMask(woodP,16,"wood");assert(mask.mask.some(Boolean));mask.mask.fill(0);mask.mask[7*16+7]=1;mask.values[7*16+7]=.25;
const locked=T.generate(woodP,{...opts,material:"wood",structure:1},mask);
for(const t of locked)assert.equal(t.tones[7*16+7],.25,"manually fixed reference tone");
const p=["#111111","#333333","#555555","#888888","#BBBBBB"];
const p2=["#112233","#334455","#556677","#8899AA","#BBCCDD"];
let t=a[3],rgb=T.renderRgb(t,p),rgb2=T.renderRgb(t,p2);
for(let i=0;i<t.tones.length;i++){const rank=Math.round(t.tones[i]*(p.length-1)),k=i*4;
  assert.equal(rgb.data[k+3],255);assert.equal(rgb2.data[k+3],255);
  for(let ch=0;ch<3;ch++){assert.equal(rgb.data[k+ch],parseInt(p[rank].slice(1+ch*2,3+ch*2),16));assert.equal(rgb2.data[k+ch],parseInt(p2[rank].slice(1+ch*2,3+ch*2),16));}
}
const tiled=T.compose(a,p,3,"mixed",22);assert.equal(tiled.width,48);assert.equal(tiled.height,48);
assert.deepEqual(tiled,T.compose(a,p,3,"mixed",22));for(let y=0;y<16;y++)assert.deepEqual(tiled.data.subarray(((y+16)*48+16)*4,((y+16)*48+32)*4),rgb.data.subarray(y*64,(y+1)*64));
assert.notDeepEqual(T.compose(a,p,3,"single",22),tiled);
const sheet=T.composeSheet(a,p);assert.equal(sheet.width,64);assert.equal(sheet.height,32);assert.deepEqual(sheet.data.subarray(0,64),T.renderRgb(a[0],p).data.subarray(0,64));const partial=T.composeSheet(a.slice(0,5),p);assert.equal(partial.data[(16*partial.width+16)*4+3],0);
assert.throws(()=>T.analyzeReferences([]),/reference/);
console.log("PASS: procedural stone and wood, reference profile blend, reproducible seeds, new geometry, all rotations/reflections, seamless singles and compatible mixed edges, editable mask, palette-exact recolor and 3x3 preview");


// Ordered wood faces and recessed staggered joints; directional rock and clustered pixels.
const stripe=reference(16,16,(x,y)=>{const q=((y-x)%10+10)%10;return [55,65,79,91,101,103,98,90,78,64][q]});
const stratified=T.analyzeReferences([stripe]);assert.equal(stratified.flow,"down");assert(stratified.directionalStrength>.6);
const boards=T.generate(woodP,{material:"wood",size:16,count:1,seed:2026,flow:"h",planks:2,joints:1,cluster:1})[0].tones;
for(let x=0;x<16;x++){assert(boards[x]<.15);assert(boards[8*16+x]<.15)}
assert(Math.min(boards[2*16+14],boards[2*16+15])<.15&&boards[2*16+6]>.3,"first board dark joint and bright face");
assert(Math.min(boards[10*16+6],boards[10*16+7])<.15&&boards[10*16+14]>.3,"staggered butt joint on next board");
const seven=["#101010","#303030","#505050","#707070","#909090","#B0B0B0","#D0D0D0"];
function clusterStats(tile){const rgb=T.renderRgb(tile,seven),n=tile.size,px=Array.from({length:n*n},(_,i)=>rgb.data[4*i]);let equal=0,total=0,isolated=0;for(let y=1;y<n-1;y++)for(let x=1;x<n-1;x++){const i=y*n+x,s=[px[i-1],px[i+1],px[i-n],px[i+n]].filter(v=>v===px[i]).length;equal+=s;total+=4;if(!s)isolated++}return {adjacency:equal/total,isolated}}
const rockOpts={size:16,count:1,seed:2026,material:"stone",mode:"single"};
const loose=clusterStats(T.generate(stratified,{...rockOpts,cluster:0})[0]),coherent=clusterStats(T.generate(stratified,{...rockOpts,cluster:1})[0]);
assert(coherent.adjacency>loose.adjacency&&coherent.isolated<loose.isolated,"cluster option increases contiguous colors");
assert.notDeepEqual(T.generate(stratified,{...rockOpts,flow:"h"})[0].tones,T.generate(stratified,{...rockOpts,flow:"v"})[0].tones);
console.log("PASS: explicit dark recessed plank joints, staggered butt joints, diagonal stone flow, coherent connected pixel clusters");

// A 5-pixel connected color region already satisfies the target; its exact original
// tones (including subtle gradients) are retained. Only undersized neighbors may merge.
const layout=new Float32Array(8*8).fill(.68),kept=[17,18,19,20,21];kept.forEach((i,j)=>layout[i]=.33+j*.002);layout[35]=.49;
const merged=T.polishClusters(layout,{size:8,material:"stone",cluster:.8,flow:"h"},stratified);
for(const i of kept)assert.equal(merged[i],layout[i],"sufficient cluster is unchanged");
assert.notEqual(merged[35],layout[35],"single speck can merge into a nearby color");
console.log("PASS: minimum cluster target, preserved larger regions and subtle tonal gradients");

const seamTile=T.generate(woodP,{material:"wood",size:16,count:1,seed:2026,planks:2,joints:0,flow:"h"})[0].tones;
assert(seamTile[0]<.15&&seamTile[15*16]>.3,"horizontal joint is not duplicated on opposite tile borders");
console.log("PASS: periodic sampling avoids doubled plank-joint rows at tile boundaries");

// All engines remain comparable on the exact same palette and seed; mixed borders
// are compatible within the selected engine, not between disparate algorithms.
const compareOpts={...rockOpts,engine:"compare",mode:"mixed",count:8,patternStrength:.95};
const allMethods=T.generate(stratified,compareOpts);
assert.equal(allMethods.length,8);
assert.deepEqual(allMethods.slice(0,4).map(t=>t.engine),["legacy","relief","exemplar","hybrid"]);
assert(allMethods.slice(0,4).every(t=>t.seed===compareOpts.seed));
assert(allMethods.slice(4).every(t=>t.seed===allMethods[4].seed));
assert.deepEqual(allMethods,T.generate(stratified,compareOpts));
for(let k=0;k<4;k++)for(let i=0;i<16;i++){const a=allMethods[k].tones,b=allMethods[k+4].tones;for(const j of [i,i*16,i*16+15,240+i])assert.equal(a[j],b[j],"mixed boundary per engine")}
assert.notDeepEqual(allMethods[0].tones,allMethods[1].tones,"relief differs from legacy");
assert.notDeepEqual(allMethods[0].tones,allMethods[2].tones,"learned mode changes baseline");
assert.notDeepEqual(allMethods[1].tones,allMethods[3].tones,"hybrid changes relief");
for(const t of allMethods)assert(t.tones.every(v=>v>=0&&v<=1&&Number.isFinite(v)));
const qA=T.compose(allMethods,seven,1,"mixed",4),qB=T.compose([allMethods[1],allMethods[5]],seven,0,"mixed",4);
assert.deepEqual(qA,qB,"mixed preview only uses variants of selected engine");
console.log("PASS: four synthesis modes, equal-seed comparison, palette independence and matching boundaries within each engine");

const verticalGrain=reference(16,16,(x,y)=>x%4===3?24+((y*3)%8):x===9?65+((y*7)%8):110+((y*7+x*9)%30));
const inferred=T.analyzeReferences([verticalGrain]);
assert.equal(inferred.horizontal,false);assert.equal(inferred.naturalPlanks,4,"faint grain line is not a structural seam");assert.equal(inferred.naturalJoints,0,"vertical grain without transverse joints");
console.log("PASS: distinguished faint directional grain from truly recessed wood seams");

// Shallow, staggered butt joints are relative to the board face, not its darkest recess.
const shallow=reference(16,16,(x,y)=>{
 const lane=y%4,board=Math.floor(y/4),join=board%2?7:15;
 if(lane===3)return 26+((Math.floor(x/3)+board)%3)*9;
 if(x===join)return [95,87,78][lane];
 return [178,151,136][lane]+((Math.floor((x+lane+board)/3)%3)-1)*15;
});
const shallowP=T.analyzeReferences([shallow]);assert.equal(shallowP.naturalPlanks,4);assert.equal(shallowP.naturalJoints,1);
for(const engine of ["legacy","relief","exemplar","hybrid"]){
 const out=T.generate(shallowP,{material:"wood",count:1,size:16,seed:33,engine},T.inferMask(shallowP,16,"wood"))[0];
 const q=T.analyzeReferences([T.renderRgb(out,seven)]);
 assert.equal(q.naturalPlanks,4,engine+" preserves separating courses");
 assert(q.naturalJoints>=1,engine+" preserves shallower butt joints");
 assert(q.across>q.along*1.5,engine+" maintains directional grain");
}
console.log("PASS: shallow staggered butt joints and anisotropic grain preserved across all engines");


// Stone patterns are morphology alternatives, not four palette variants.
const fourStone=["facets","mottled","strata","granular"].map(engine=>T.generate(stratified,{material:"stone",engine,size:16,count:2,seed:811,mode:"mixed",variation:1}));
assert.equal(new Set(fourStone.map(a=>JSON.stringify(Array.from(a[0].tones)))).size,4);
for(const a of fourStone){assert(a[0].tones.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
 for(let i=0;i<16;i++)for(const j of [i,240+i,16*i,16*i+15])assert.equal(a[0].tones[j],a[1].tones[j]);}
console.log("PASS: four stone morphology families, bounded tones and compatible tile boundaries");
