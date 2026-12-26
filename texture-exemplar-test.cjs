const assert=require("node:assert/strict");
const {learn,synthesize}=require("./texture-exemplar.js");
const n=16;
function reference(fn,w=n,h=n){
  const norm=new Float32Array(w*h),valid=new Uint8Array(w*h);valid.fill(1);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)norm[x+y*w]=fn(x,y);
  return {w,h,norm,valid};
}
const stripe=(x,y)=>(Math.floor(y/2)%3+2)/6;
const cross=(x,y)=>stripe(y,x);
const h={refs:[reference(stripe)]},v={refs:[reference(cross)]};
const a=learn(h),b=learn(v);
assert.notDeepEqual(a.pairCost[0],b.pairCost[0]);
assert.ok(a.pairCost[0][3*7+3]<a.pairCost[1][3*7+3],"reference learns horizontal continuity");
const mixed={refs:[reference(stripe),reference(cross)]};
const base=Float32Array.from({length:n*n},(_,i)=>.5+.16*Math.sin(2*Math.PI*(i%n)/n)+.08*Math.cos(2*Math.PI*Math.floor(i/n)/n));
const p={material:"stone",size:n,patternStrength:1,patternSize:3};
const one=synthesize(h,p,200,base),two=synthesize(h,p,200,base);
assert.ok(one instanceof Float32Array);
assert.deepEqual(one,two);
assert.notDeepEqual(one,synthesize(h,p,201,base),"seeds provide variation");
assert.notDeepEqual(one,synthesize(v,p,200,base),"different reference patterns change output");
assert.notDeepEqual(one,base,"synthesis adds local texture");
assert.deepEqual(base,synthesize(h,{...p,patternStrength:0},200,base));
assert.notDeepEqual(one,h.refs[0].norm,"not direct copy");
for(const profile of [h,v,mixed,{refs:[reference(()=>.5)]},{refs:[]}]){
  for(const size of [8,16,128]){
    const t=synthesize(profile,{...p,size},51);
    assert.equal(t.length,size**2);
    assert.ok(t.every(x=>Number.isFinite(x)&&x>=0&&x<=1));
  }
}
const woodBase=Float32Array.from({length:n*n},(_,i)=>Math.floor(i/n)%4===0?.1:.55+.1*Math.sin(i));
const wood=synthesize(h,{...p,material:"wood"},55,woodBase);
for(let i=0;i<wood.length;i++)if(Math.floor(i/n)%4===0)assert.equal(wood[i],woodBase[i],"wood gaps remain intact");
// A flat opaque reference should not turn into arbitrary noise with no base.
const flat=synthesize({refs:[reference(()=>.5)]},p,2);
assert.ok(flat.filter(x=>Math.abs(x-.5)<.001).length>flat.length*.65);
// A noisy but directional stone field should become more coherent without
// copying the reference or flattening its tonal variety.
const diag={flow:"down",refs:[reference((x,y)=>(Math.floor(((x-y+n)%n)/3)%3+2)/6)]};
const noisy=Float32Array.from(diag.refs[0].norm,(v,i)=>Math.min(1,v+(i%3===0?.17:0)));
function singletonCount(t){
  const q=Array.from(t,x=>Math.round(x*6));let count=0;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const value=q[x+y*n],at=(a,b)=>q[(a+n)%n+((b+n)%n)*n];
    if([at(x-1,y),at(x+1,y),at(x,y-1),at(x,y+1)].every(k=>k!==value))count++;
  }
  return count;
}
const coherent=synthesize(diag,{size:n,patternStrength:.65,cluster:.8},23,noisy);
assert.ok(singletonCount(coherent)<singletonCount(noisy)/2);
assert.ok(new Set(Array.from(coherent,v=>Math.round(v*6))).size>=3);
assert.notDeepEqual(coherent,diag.refs[0].norm);
console.log("texture exemplar tests passed");
