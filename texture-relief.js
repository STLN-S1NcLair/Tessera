/* Tileable relief synthesis. Material height and surface colour are independent fields.
 * No reference pixels are copied, and no RGB values are needed by this engine.
 */
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.TesseraReliefGenerator=api})(typeof globalThis!=="undefined"?globalThis:this,function(){
"use strict";
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const wrap=(v,n=1)=>((v%n)+n)%n;
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
const num=(v,d)=>Number.isFinite(v)?v:d;
function hash(s,x,y,c){let h=(s^Math.imul(x+1,0x9e3779b1)^Math.imul(y+1,0x85ebca77)^Math.imul(c+1,0xc2b2ae3d))>>>0;h=Math.imul(h^(h>>>16),0x7feb352d);h=Math.imul(h^(h>>>15),0x846ca68b);return ((h^(h>>>16))>>>0)/4294967296}
function noise(s,u,v,nx,ny,c){
 nx=Math.max(1,nx|0);ny=Math.max(1,ny|0);
 const x=wrap(u)*nx,y=wrap(v)*ny,ix=Math.floor(x),iy=Math.floor(y),tx=smooth(x-ix),ty=smooth(y-iy),h=(a,b)=>hash(s,wrap(a,nx),wrap(b,ny),c);
 return lerp(lerp(h(ix,iy),h(ix+1,iy),tx),lerp(h(ix,iy+1),h(ix+1,iy+1),tx),ty);
}
function direction(profile,p){return p.flow&&p.flow!=="auto"?p.flow:p.material==="wood"?(profile.horizontal===false?"v":"h"):(profile.directionalStrength>.18?profile.flow:(profile.horizontal===false?"v":"h"))}
function uv(x,y,dir){if(dir==="v")return [y,x];if(dir==="down")return [x,wrap(y-x)];if(dir==="up")return [x,wrap(y+x)];return [x,y]}
const td=(a,b)=>wrap(a-b+.5)-.5;
function courses(profile,p){
 const k=Math.round(clamp(num(p.planks,profile.naturalPlanks||0),0,Math.min(6,Math.floor(p.size/3))));
 if(!k)return [];
 // Derive course proportions and seam phase from the reference, never its pixels.
 const refs=(profile.refs||[]).filter(r=>r.horizontal===(direction(profile,p)==="h")&&r.lineRows&&r.lineRows.length===k);
 if(refs.length&&k>1){
  const sizes=Array.from({length:k},(_,i)=>refs.reduce((sum,r)=>{
   const n=r.horizontal?r.h:r.w,a=r.lineRows[i],b=r.lineRows[(i+1)%k];return sum+wrap(b-a,n)/n;
  },0)/refs.length);
  if(sizes.every(x=>x>=2/p.size)){
   // Align the derived course boundaries with the reference's learned seam phase;
   // otherwise a fixed-reference mask can create a second seam one pixel away.
   const start=refs.reduce((sum,r)=>sum+r.lineRows[0]/(r.horizontal?r.h:r.w),0)/refs.length;
   const a=[start];for(let i=0;i<k-1;i++)a.push(a[i]+sizes[i]);return a.map(v=>wrap(v)).sort((a,b)=>a-b);
  }
 }
 return Array.from({length:k},(_,i)=>i/k);
}
function wood(s,u,v,p,seams){
 const n=p.size,px=1/n,grain=clamp(num(p.grain,.5)),warp=clamp(num(p.warp,.35)),length=clamp(num(p.grainLength,.78));
 const stripes=clamp(Math.round((3+6*num(p.density,.5))/num(p.scale,1)),2,Math.max(2,Math.floor(n/1.8)));
 const short=Math.max(1,Math.round(stripes*(1-length)*.8+1));
 let board=0,dist=1,t=.5;
 if(seams.length){
  for(const at of seams)dist=Math.min(dist,Math.abs(td(v,at)));
  board=seams.findLastIndex(a=>a<=v);if(board<0)board=seams.length-1;
  const span=seams.length===1?1:wrap(seams[(board+1)%seams.length]-seams[board]),start=seams[board];t=wrap(v-start)/span;
  const joints=Math.round(clamp(num(p.joints,0),0,4));
  if(joints)for(let i=0;i<joints;i++)dist=Math.min(dist,Math.abs(td(u,(i+(board%2)*.5+.23)/joints)));
 }
 let vv=v+warp*.12*(noise(s,u,v,2,2,1)-.5);
 for(let j=0;j<2;j++)if(hash(s,j,0,2)<num(p.knots,.22)){
  const du=td(u,hash(s,j,0,3)),dv=td(v,hash(s,j,0,4)),q=Math.exp(-(du*du*.3+dv*dv)/.009);vv+=dv*q*.75*warp;
 }
 // A few wide tonal grain families plus interrupted single-pixel streaks.
 // An exact lane is a texel row; its colour varies gradually over short runs.
 const lane=wrap(Math.round(vv*n),n)/n;
 const runs=Math.max(2,Math.min(n,Math.round(n/(2+4*length))));
 const broad=noise(s,u,v,Math.max(2,short),Math.max(2,stripes>>1),5)-.5;
 const fiber=noise(s,u,vv,Math.max(2,short+1),stripes,6)-.5;
 const stroke=noise(s,u,lane,runs,n,7)-.5;
 const broken=clamp((noise(s,u,lane,runs,n,8)-.23)*2);
 const boardColor=(hash(s,board,0,9)-.5)*.055;
 // One dark seam pixel, with directional normals at its immediate neighbours.
 // No rounded face or exaggerated edge gradient across the rest of the board.
 const dark=!!seams.length&&dist<.53*px;
 const recess=dark?1:0;
 const h=.48-.36*recess+grain*(.045*fiber+.035*stroke);
 const tone=.59+boardColor+.085*broad+.13*fiber+(.18+.18*grain)*stroke*broken-.39*recess;
 return {height:h,tone,dark};
}
function stone(s,u,v,p,profile,x,y){
 const n=p.size,scale=num(p.scale,1),d=clamp(num(p.density,.5)),warping=clamp(num(p.irregularity,.55)),detail=clamp(num(p.grain,.5)),cracks=clamp(num(p.cracks,.42));
 const directional=p.flow&&p.flow!=="auto"?.8:clamp(num(profile.directionalStrength,.3)*1.3,.18,.8);
 const bands=clamp(Math.round((2.5+5*d)/scale),2,Math.max(2,Math.floor(n/2)));
 const along=Math.max(2,Math.round(lerp(bands,bands*.55,directional)));
 // Vary the widths and direction of local beds rather than repeating one
 // phase or uniform stripe frequency. A separate field in physical tile
 // coordinates breaks symmetry of the strata without random pixel speckle.
 const vv=v+warping*.32*(noise(s,x,y,3,3,11)-.5)+warping*.16*(noise(s,u,v,2,2,21)-.5);
 const uu=u+warping*.16*(noise(s,x,y,3,2,12)-.5);
 const broad=noise(s,x,y,Math.max(2,along),Math.max(2,bands>>1),13)-.5;
 const strata=noise(s,uu,vv,along,bands,14)-.5;
 const patch=noise(s,x,y,Math.max(2,Math.round(bands*.8)),Math.max(2,Math.round(bands*.8)),15)-.5;
 const fine=noise(s,uu,vv,Math.min(n,along+2),Math.min(n,bands+1),16)-.5;
 // Low, connected strata become depressions only where the bed weakens.
 // Unlike periodic fissure phase, this permits widening, merging and breaks.
 const trough=clamp((-strata-.07)*2.4)*clamp((noise(s,uu,vv,along,bands,17)-.28)*2.0);
 const recess=cracks*trough*.11;
 const h=.48+.20*broad+.20*patch+.22*strata+.025*detail*fine-recess;
 const tone=.5+.27*broad+.22*patch+(.16+.18*directional)*strata+.055*detail*fine-recess;
 return {height:h,tone,dark:false};
}
function rankTone(values,profile,p){
 const sorted=Array.from(values).map((v,i)=>[v,i]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]),out=new Float32Array(values.length);
 const q=profile.quantiles,contrast=num(p.contrast,1),spread=clamp(num(profile.spread,.22)*4,.36,1);
 for(let i=0;i<sorted.length;){
  let j=i+1;while(j<sorted.length&&sorted[j][0]===sorted[i][0])j++;
  const t=(i+j-1)/2/Math.max(1,values.length-1);
  const a=t*((q&&q.length||1)-1),ref=q&&q.length>1?lerp(q[Math.floor(a)],q[Math.min(q.length-1,Math.ceil(a))],a-Math.floor(a)):t;
  const v=clamp(.5+(lerp(t,ref,.62)-.5)*contrast*(.62+.38*spread));
  for(let k=i;k<j;k++)out[sorted[k][1]]=v;i=j;
 }
 return out;
}
function synthesize(profile,p,seed,baseline){
 const n=p.size,geometry=new Float32Array(n*n),albedo=new Float32Array(n*n),seamsMask=new Uint8Array(n*n),raw=new Float32Array(n*n),seams=p.material==="wood"?courses(profile,p):[],dir=direction(profile,p);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const i=y*n+x,[u,v]=uv(x/n,y/n,dir),z=p.material==="wood"?wood(seed,u,v,p,seams):stone(seed,u,v,p,profile,x/n,y/n);
  geometry[i]=z.height;albedo[i]=z.tone;seamsMask[i]=z.dark?1:0;
 }
 const angle=num(p.lightAngle,315)*Math.PI/180,lx=Math.sin(angle),ly=-Math.cos(angle),strength=clamp(num(p.relief,.6),0,2)*clamp(num(p.lightStrength,.7),0,1)/.7;
 const at=(x,y)=>geometry[wrap(y,n)*n+wrap(x,n)];
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const i=y*n+x,gx=(at(x+1,y)-at(x-1,y))*.5,gy=(at(x,y+1)-at(x,y-1))*.5;
  // Clamp gradient lighting gently rather than clipping to pure highlight or shadow.
  const diffuse=Math.tanh(-(gx*lx+gy*ly)*4.0)*(p.material==="wood"?.10:.125)*strength;
  raw[i]=albedo[i]+diffuse;
 }
 const tones=rankTone(raw,profile,p);
 for(let i=0;i<tones.length;i++){
  if(p.material==="wood"&&seams.length){if(seamsMask[i])tones[i]=Math.min(tones[i],.10+.03*clamp(albedo[i]));else tones[i]=clamp(lerp(.59+(raw[i]-.59)*1.35,tones[i],.34));}else if(p.material==="stone")tones[i]=clamp(lerp(.5+(raw[i]-.5)*1.8,tones[i],.56));
  if(baseline&&baseline.length===tones.length)tones[i]=lerp(baseline[i],tones[i],clamp(num(p.variation,.75)));
 }
 return tones;
}
return {synthesize};
});
