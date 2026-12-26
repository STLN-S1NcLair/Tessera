/* Procedural pixel-art tile workbench. Geometry is synthesized from reference statistics,
 * then mapped to the exact selected material ramp. No reference-patch sampling. */
(function(root,factory){
 "use strict";
 const node=typeof module==="object"&&module.exports;
 const relief=node?require("./texture-relief.js"):root.TesseraReliefGenerator;
 const exemplar=node?require("./texture-exemplar.js"):root.TesseraExemplarGenerator;
 const learned=node?require("./texture-learned.js"):root.TesseraLearnedGenerator;
 const api=factory(relief,exemplar,learned);
 if(typeof module==="object"&&module.exports)module.exports=api;
 else {root.TesseraTextureGenerator=api;api.instance=api.mount();}
})(typeof globalThis!=="undefined"?globalThis:this,function(relief,exemplar,learned){
 "use strict";
 const TAU=Math.PI*2,MAX_SIZE=128;
 const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
 const lerp=(a,b,t)=>a+(b-a)*t;
 const wrap=(x,n=1)=>((x%n)+n)%n;
 const smooth=t=>t*t*(3-2*t);
 const mix=(a,b)=>{a=(a^b)>>>0;a=Math.imul(a^(a>>>16),0x7feb352d);a=Math.imul(a^(a>>>15),0x846ca68b);return (a^(a>>>16))>>>0};
 const hash=(seed,x,y,channel=0)=>mix(seed>>>0,Math.imul(x|0,0x9e3779b1)^Math.imul(y|0,0x85ebca6b)^Math.imul(channel|0,0xc2b2ae35))/4294967296;
 const percentile=(sorted,t)=>{if(!sorted.length)return .5;const p=clamp(t)*(sorted.length-1),a=Math.floor(p);return lerp(sorted[a],sorted[Math.min(a+1,sorted.length-1)],p-a)};
 const luminance=(r,g,b)=>(.2126*r+.7152*g+.0722*b)/255;
 const nint=(raw,def,min,max)=>Math.round(clamp(Number.isFinite(Number(raw))?Number(raw):def,min,max));
 const nfloat=(raw,def,min=0,max=1)=>clamp(Number.isFinite(Number(raw))?Number(raw):def,min,max);
 function imageProfile(img){
  const w=img.width|0,h=img.height|0;if(w<2||h<2||!img.data||img.data.length!==w*h*4)throw Error("Reference image must be at least 2×2 pixels");
  const gray=new Float32Array(w*h),valid=new Uint8Array(w*h),samples=[];
  for(let i=0;i<gray.length;i++){const p=i*4;if(img.data[p+3]<128)continue;valid[i]=1;gray[i]=luminance(img.data[p],img.data[p+1],img.data[p+2]);samples.push(gray[i])}
  if(!samples.length)throw Error("Reference has no opaque pixels");
  samples.sort((a,b)=>a-b);const lo=percentile(samples,.02),hi=percentile(samples,.98),spread=hi-lo,avg=samples.reduce((a,b)=>a+b,0)/samples.length;
  const norm=new Float32Array(w*h);for(let i=0;i<gray.length;i++)norm[i]=!valid[i]||spread<.0001?.5:clamp((gray[i]-lo)/spread);
  let dx=0,dy=0,nx=0,ny=0,edges=0,adj=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(!valid[i])continue;
    if(x+1<w&&valid[i+1]){const d=Math.abs(norm[i]-norm[i+1]);dx+=d;nx++;edges+=d>.24?1:0;adj++}
    if(y+1<h&&valid[i+w]){const d=Math.abs(norm[i]-norm[i+w]);dy+=d;ny++;edges+=d>.24?1:0;adj++}
  }
  dx/=Math.max(1,nx);dy/=Math.max(1,ny);
  const horizontal=dy>=dx,axisCoherence=Math.abs(dx-dy)/Math.max(dx+dy,.001);
  // A gradient tensor detects diagonal striations as well as axis-aligned grain.
  let xx=0,yy=0,xy=0;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;if(!valid[i]||!valid[i-1]||!valid[i+1]||!valid[i-w]||!valid[i+w])continue;const gx=norm[i+1]-norm[i-1],gy=norm[i+w]-norm[i-w];xx+=gx*gx;yy+=gy*gy;xy+=gx*gy;}
  const tensorStrength=Math.hypot(xx-yy,2*xy)/Math.max(xx+yy,.001),angle=wrap(.5*Math.atan2(2*xy,xx-yy)+Math.PI/2,Math.PI);
  const flow=["h","down","v","up"][Math.round(angle/(Math.PI/4))%4],coherence=Math.max(axisCoherence,tensorStrength);

  const along=horizontal?dx:dy,across=horizontal?dy:dx;
  const rowMeans=(rows)=>Array.from({length:rows?h:w},(_,i)=>{let sum=0,count=0;for(let j=0;j<(rows?w:h);j++){const k=rows?i*w+j:j*w+i;if(valid[k]){sum+=norm[k];count++}}return count?sum/count:.5});
  const means=rowMeans(horizontal),orderedMeans=means.slice().sort((a,b)=>a-b),med=percentile(orderedMeans,.5),low=orderedMeans[0],lineRows=[];
  // Faint grain ribbons are not board seams. A seam must be a deep, whole-course valley,
  // near the darkest row rather than simply darker than its neighbours.
  const seamCeiling=low+(med-low)*.40;
  for(let i=0;i<means.length;i++){const a=means[wrap(i-1,means.length)],b=means[wrap(i+1,means.length)],v=means[i];if(v<med-.12&&v<=seamCeiling&&v<Math.max(a,b)-.08&&v<=a&&v<=b)lineRows.push(i)}
  // Detect recessed butt joints separately from horizontal plank gaps.
  // Measure each face interior along the grain; do not mistake every dark grain pixel for a joint.
  const acrossSize=horizontal?h:w,alongSize=horizontal?w:h,jointCounts=[],jointPositions=[],woodBands=[];
  for(let j=0;j<lineRows.length;j++){
   const start=lineRows[j],end=j+1<lineRows.length?lineRows[j+1]:lineRows[0]+acrossSize;
   if(end-start<3)continue;
   const rows=Array.from({length:end-start-1},(_,k)=>Array.from({length:alongSize},(_,x)=>{const y=wrap(start+1+k,acrossSize),i=horizontal?y*w+x:x*w+y;return valid[i]?norm[i]:null}));
   const medians=rows.map(row=>percentile(row.filter(v=>v!==null).sort((a,b)=>a-b),.5));
   // Detect a local butt-joint valley repeated across the face relative to each row, not absolute black.
   const stats=Array.from({length:alongSize},(_,x)=>{let deficit=0,local=0,agree=0,k=0;for(let y=0;y<rows.length;y++){const v=rows[y][x],a=rows[y][wrap(x-1,alongSize)],b=rows[y][wrap(x+1,alongSize)];if(v===null||a===null||b===null)continue;const d=medians[y]-v,l=(a+b)/2-v;deficit+=d;local+=l;if(d>.12&&l>.045)agree++;k++;}return {deficit:deficit/Math.max(1,k),local:local/Math.max(1,k),agree:agree/Math.max(1,k)}});
   const positions=[];for(let x=0;x<alongSize;x++){const d=stats[x],a=stats[wrap(x-1,alongSize)],b=stats[wrap(x+1,alongSize)];if(d.deficit>.15&&d.local>.075&&d.agree>=.6&&d.deficit>=a.deficit&&d.deficit>=b.deficit)positions.push(x)}
   jointCounts.push(positions.length);jointPositions.push({start,positions:positions.map(x=>x/alongSize)});
   const buckets=rows.map(row=>row.filter((v,x)=>v!==null&&!positions.includes(x)).sort((a,b)=>a-b));
   const seam=Array.from({length:alongSize},(_,x)=>{const i=horizontal?start*w+x:x*w+start;return valid[i]?norm[i]:null}).filter(v=>v!==null).sort((a,b)=>a-b);
   const joints=rows.map(row=>positions.map(x=>row[x]).filter(v=>v!==null).sort((a,b)=>a-b));
   woodBands.push({start,span:end-start,seam,faces:buckets,joints});
  }
  const quantiles=Array.from({length:65},(_,i)=>spread<.0001?.5:clamp((percentile(samples,i/64)-lo)/spread));
  return {w,h,norm,gray,valid,mean:avg,spread,dx,dy,coherence,horizontal,flow,angle,tensorStrength,along,across,edgeDensity:edges/Math.max(1,adj),lineRows,jointCounts,jointPositions,woodBands,quantiles,dark:quantiles.filter(t=>t<.2).length/quantiles.length};
 }
 function analyzeReferences(images){
  if(!Array.isArray(images)||images.length<1||images.length>8)throw Error("Provide 1–8 reference images");
  const refs=images.map(imageProfile),mean=k=>refs.reduce((v,r)=>v+r[k],0)/refs.length;
  const horizontal=refs.reduce((a,r)=>a+(r.horizontal?1:-1)*Math.max(.05,r.coherence),0)>=0;
  const edgeDensity=mean("edgeDensity"),coherence=mean("coherence"),along=mean("along"),across=mean("across");
  const ax=refs.reduce((a,r)=>a+Math.cos(2*r.angle)*r.tensorStrength,0),ay=refs.reduce((a,r)=>a+Math.sin(2*r.angle)*r.tensorStrength,0);
  const flowAngle=wrap(Math.atan2(ay,ax)/2,Math.PI),directionalStrength=Math.hypot(ax,ay)/refs.length;
  const flow=["h","down","v","up"][Math.round(flowAngle/(Math.PI/4))%4];
  const quantiles=Array.from({length:65},(_,i)=>refs.reduce((v,r)=>v+r.quantiles[i],0)/refs.length);
  return {refs,mean:mean("mean"),spread:mean("spread"),horizontal,coherence,flow,directionalStrength,along,across,edgeDensity,quantiles,dark:mean("dark"),
    scale:clamp(.75+(1-edgeDensity)*.85,.75,1.6),
    density:clamp(.25+edgeDensity*.65,.18,.8),
    naturalPlanks:Math.min(5,Math.round(refs.reduce((a,r)=>a+r.lineRows.length,0)/refs.length)),naturalJoints:Math.min(3,Math.round(percentile(refs.flatMap(r=>r.jointCounts).sort((a,b)=>a-b),.5))),grain:clamp(.2+across*.9,.2,.8)};
 }
 function profileAt(profile,n,x,y){
  let v=0,k=0;for(const r of profile.refs){const sx=Math.min(r.w-1,Math.floor(x/n*r.w)),sy=Math.min(r.h-1,Math.floor(y/n*r.h)),i=sy*r.w+sx;if(r.valid[i]){v+=r.norm[i];k++}}
  return k?v/k:.5;
 }
 function inferMask(profile,size,material){
  const n=nint(size,16,8,MAX_SIZE),values=new Float32Array(n*n),mask=new Uint8Array(n*n);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)values[y*n+x]=profileAt(profile,n,x,y);
  const at=(x,y)=>values[wrap(y,n)*n+wrap(x,n)];
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const v=at(x,y);if(v>.36)continue;
   const horizontalRidge=at(x-1,y)<.42&&at(x+1,y)<.42&&(at(x,y-1)+at(x,y+1))/2-v>.12;
   const verticalRidge=at(x,y-1)<.42&&at(x,y+1)<.42&&(at(x-1,y)+at(x+1,y))/2-v>.12;
   if(material==="wood"){
    if(profile.horizontal?horizontalRidge:verticalRidge)mask[y*n+x]=1;
   }else if(horizontalRidge||verticalRidge)mask[y*n+x]=1;
  }
  // Explicit plank seams are strong rows/columns in the reference, not copied raster fragments.
  if(material==="wood"&&profile.naturalPlanks){
   for(const r of profile.refs){if(r.horizontal!==profile.horizontal)continue;for(const seam of r.lineRows){const p=Math.floor(seam/(r.horizontal?r.h:r.w)*n);for(let i=0;i<n;i++){const idx=r.horizontal?p*n+i:i*n+p;if(values[idx]<.43)mask[idx]=1}}}
  }
  return {size:n,mask,values};
 }
 function normalizeOptions(raw={},profile=null){
  const engine=["legacy","relief","exemplar","hybrid","compare","facets","mottled","strata","granular","learned"].includes(raw.engine)?raw.engine:"legacy";
  const def=profile||{scale:1,density:.5,grain:.5,naturalPlanks:2,naturalJoints:1};
  return {material:raw.material==="wood"?"wood":"stone",size:nint(raw.size,16,8,MAX_SIZE),seed:nint(raw.seed,2026,0,4294967295),mode:raw.mode==="mixed"?"mixed":"single",
   engine,learnedStyle:["auto","long","connected","motifs","grammar"].includes(raw.learnedStyle)?raw.learnedStyle:"auto",count:nint(raw.count,8,engine==="compare"?4:1,8),lightAngle:nfloat(raw.lightAngle,315,0,360),lightStrength:nfloat(raw.lightStrength,.7),patternStrength:nfloat(raw.patternStrength,.65),patternSize:nint(raw.patternSize,3,2,3),scale:nfloat(raw.scale,def.scale,.4,2.5),density:nfloat(raw.density,def.density,.1,1),variation:nfloat(raw.variation,.75),
   contrast:nfloat(raw.contrast,1,.25,2),structure:nfloat(raw.structure,.85),cluster:nfloat(raw.cluster,.8),flow:["h","v","up","down"].includes(raw.flow)?raw.flow:"auto",rotation:[0,90,180,270].includes(Number(raw.rotation))?Number(raw.rotation):0,flip:["h","v","hv"].includes(raw.flip)?raw.flip:"none",
   grain:nfloat(raw.grain,def.grain),grainLength:nfloat(raw.grainLength,.78),warp:nfloat(raw.warp,.35),knots:nfloat(raw.knots,.22),
   planks:nint(raw.planks,def.naturalPlanks,0,6),joints:nint(raw.joints,def.naturalJoints??0,0,4),cracks:nfloat(raw.cracks,.42),irregularity:nfloat(raw.irregularity,.55),relief:nfloat(raw.relief,.6)};
 }
 function noise(seed,u,v,nx,ny,channel=0){
  nx=Math.max(1,nx|0);ny=Math.max(1,ny|0);const x=wrap(u)*nx,y=wrap(v)*ny,ix=Math.floor(x),iy=Math.floor(y),fx=smooth(x-ix),fy=smooth(y-iy);
  const z=(a,b)=>hash(seed,wrap(a,nx),wrap(b,ny),channel);
  return lerp(lerp(z(ix,iy),z(ix+1,iy),fx),lerp(z(ix,iy+1),z(ix+1,iy+1),fx),fy);
 }
 function fractal(seed,u,v,nx,ny,channel=0){return .60*noise(seed,u,v,nx,ny,channel)+.27*noise(seed,u,v,nx*2,ny*2,channel+1)+.13*noise(seed,u,v,nx*4,ny*4,channel+2)}
 // Integer-coordinate flow transforms are periodic on the tile torus.
 function direction(p,profile){
  if(p.flow!=="auto")return p.flow;
  if(p.material==="wood")return profile.horizontal?"h":"v";
  return profile.directionalStrength>.18?profile.flow:(profile.horizontal?"h":"v");
 }
 function flowUV(u,v,dir){if(dir==="v")return [v,u];if(dir==="down")return [wrap(u+v),wrap(v-u)];if(dir==="up")return [wrap(u-v),wrap(v+u)];return [u,v]}
 function stoneField(seed,u,v,p,profile){
  [u,v]=flowUV(u,v,direction(p,profile));
  // Large coherent material domains, elongated along the measured rock flow.
  const strength=p.flow==="auto"?clamp(profile.directionalStrength*1.25):.87;
  const across=Math.max(2,Math.min(Math.floor(p.size/2),Math.round((2.3+5*p.density)/p.scale)));
  const along=Math.max(1,Math.round(across*(1-.66*strength)));
  const warpedU=u+p.irregularity*.12*(noise(seed,u,v,2,2,16)-.5),warpedV=v+p.irregularity*.18*(noise(seed,u,v,2,3,17)-.5);
  const x=wrap(warpedU)*along,y=wrap(warpedV)*across,ix=Math.floor(x),iy=Math.floor(y);
  let first=1e4,second=1e4,tag=0,cellY=0;
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
   const gx=ix+dx,gy=iy+dy,hx=wrap(gx,along),hy=wrap(gy,across),jitter=.25+.6*p.irregularity;
   const px=gx+.5+(hash(seed,hx,hy,21)-.5)*jitter,py=gy+.5+(hash(seed,hx,hy,22)-.5)*jitter,d=(x-px)**2+(y-py)**2;
   if(d<first){second=first;first=d;tag=hash(seed,hx,hy,23);cellY=y-py}else if(d<second)second=d;
  }
  const boundary=Math.sqrt(second)-Math.sqrt(first),ridge=1-smooth(clamp(boundary/(.08+.19*p.cracks)));
  const broad=noise(seed,u,warpedV,Math.max(1,Math.round(along/2)),Math.max(2,Math.round(across/2)),26);
  const vein=noise(seed,u,warpedV,Math.max(1,along),Math.max(2,across),28);
  const detail=noise(seed,u,warpedV,Math.min(Math.floor(p.size/3),along*2),Math.min(Math.floor(p.size/3),across*2),35);
  const inside=clamp(boundary/.4),relief=p.relief*(.10*inside-.12*cellY);
  // Fewer tiny random grains; use coherent strata and broad faceted areas instead.
  const flowBands=noise(seed,u,warpedV,Math.max(1,Math.round(along*.65)),across,38);
  const isotropic=.31*broad+.29*tag+.24*vein+.10*p.grain*detail+relief-.24*p.cracks*ridge;
  // A striated reference calls for layered, wavy regions, not a cellular/cracked surface.
  const striated=.22*broad+.44*flowBands+.24*vein+.10*p.grain*detail+.40*relief-.08*p.cracks*ridge;
  return lerp(isotropic,striated,strength*.95);
 }

 // Region-first tone synthesis. Learn binary light/dark topology, then choose
 // discrete shades inside each region. Source pixels are never copied.
 function regionTones(raw,profile,p,seed,kind){
  const n=p.size,len=n*n,refs=profile.refs,values=refs.flatMap(r=>Array.from(r.norm).filter((_,i)=>r.valid[i])).sort((a,b)=>a-b);
  if(values.length<2||values[0]===values.at(-1))return new Float32Array(len).fill(.5);
  // Between-class variance chooses a material-dependent cut; never assume
  // dark/bright occupy the same area for every stone.
  let total=values.reduce((a,b)=>a+b,0),sum=0,best=-1,cut=.5;
  for(let i=0;i<values.length-1;i++){sum+=values[i];if(values[i]===values[i+1])continue;let a=(i+1)/values.length,b=1-a;if(a<.09||b<.09)continue;const m1=sum/(i+1),m2=(total-sum)/(values.length-i-1),s=a*b*(m1-m2)**2;if(s>best){best=s;cut=(values[i]+values[i+1])/2}}
  const parts=[values.filter(v=>v<cut),values.filter(v=>v>=cut)];
  // Luminance is used for analysis, but colors are evenly indexed along the
  // chosen palette. Map unique source shade levels to ordinal positions so
  // unevenly spaced values never accidentally collapse distinct shades.
  const levels=[...new Set(values.map(v=>Math.round(v*65535)))].sort((a,b)=>a-b);const rankLookup=new Map(levels.map((v,i)=>[v,i]));
  if(!parts[0].length||!parts[1].length)return Float32Array.from(raw,v=>clamp(v));
  const pLight=parts[1].length/values.length;
  const at=(x,y)=>wrap(y,n)*n+wrap(x,n),order=Array.from(raw,(_,i)=>i).sort((a,b)=>raw[a]-raw[b]||a-b),mask=new Uint8Array(len);
  order.slice(len-Math.round(pLight*len)).forEach(i=>mask[i]=1);

  // Represent coherent light/dark islands by their measured area, primary
  // axis, aspect ratio and compactness. Grow new connected polyominoes rather
  // than rearranging individual pixels with local motif optimization.
  const minor=pLight<=.5?1:0,minorCount=Math.round(len*(minor?pLight:1-pLight)),descriptors=[];
  for(const r of refs){
   const seen=new Uint8Array(r.w*r.h),isMinor=i=>r.valid[i]&&Number(r.norm[i]>=cut)===minor;
   for(let i=0;i<seen.length;i++)if(!seen[i]&&isMinor(i)){
    const queue=[{i,x:0,y:0}];seen[i]=1;
    for(let h=0;h<queue.length;h++){
     const a=queue[h],x=a.i%r.w,y=Math.floor(a.i/r.w);
     for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]){const j=wrap(y+dy,r.h)*r.w+wrap(x+dx,r.w);if(!seen[j]&&isMinor(j)){seen[j]=1;queue.push({i:j,x:a.x+dx,y:a.y+dy})}}
    }
    const count=queue.length,avgX=queue.reduce((s,a)=>s+a.x,0)/count,avgY=queue.reduce((s,a)=>s+a.y,0)/count;
    let xx=0,yy=0,xy=0,perim=0;
    for(const a of queue){const dx=a.x-avgX,dy=a.y-avgY;xx+=dx*dx;yy+=dy*dy;xy+=dx*dy;
      const x=a.i%r.w,y=Math.floor(a.i/r.w);for(const [ox,oy] of [[-1,0],[1,0],[0,-1],[0,1]])if(!isMinor(wrap(y+oy,r.h)*r.w+wrap(x+ox,r.w)))perim++;}
    const eigen=Math.hypot(xx-yy,2*xy),major=(xx+yy+eigen)/2,small=(xx+yy-eigen)/2;
    descriptors.push({area:clamp(count,1,64),angle:.5*Math.atan2(2*xy,xx-yy),aspect:clamp(Math.sqrt((major+count*.16)/(small+count*.16)),1,5),compact:clamp(16*count/(Math.max(4,perim)**2),.1,1)});
   }
  }
  if(!descriptors.length)return Float32Array.from(raw,v=>clamp(v));
  let z=seed>>>0;const random=()=>{z=(Math.imul(z,1664525)+1013904223)>>>0;return z/4294967296};
  const dirs=[[-1,0],[1,0],[0,-1],[0,1]],neighbors=i=>{const x=i%n,y=Math.floor(i/n);return dirs.map(([dx,dy])=>at(x+dx,y+dy))};
  // Area distribution as measured, with small seeded variation; use the
  // reference's minority coverage instead of forcing equally sized cells.
  const shapes=[],areaScale=clamp(p.scale*p.scale,.7,1.6);
  let remaining=minorCount;
  while(remaining>0){const d=descriptors[Math.floor(random()*descriptors.length)];let area=Math.min(remaining,Math.max(1,Math.round(d.area*areaScale*(.85+.3*random()))));shapes.push({...d,area});remaining-=area;}
  shapes.sort((a,b)=>b.area-a.area);
  mask.fill(1-minor);const occupied=new Int32Array(len).fill(-1),blocks=[],vmin=Math.min(...raw),vmax=Math.max(...raw);
  const src=(i)=>minor?clamp((raw[i]-vmin)/Math.max(.0001,vmax-vmin)):1-clamp((raw[i]-vmin)/Math.max(.0001,vmax-vmin));
  const flow={h:0,v:Math.PI/2,down:Math.PI/4,up:-Math.PI/4}[direction(p,profile)]??0;
  const delta=(x,y)=>wrap(x-y+n/2,n)-n/2;
  for(let id=0;id<shapes.length;id++){
   const q=shapes[id];let seedIndex=-1,bestScore=-Infinity;
   // Spread shapes in the tile while retaining the morphology's placement
   // tendencies. Empty-space preference is not a rigid lattice.
   for(let k=0;k<Math.min(len,48);k++){
    const a=Math.floor(random()*len);if(occupied[a]>=0)continue;
    const near=neighbors(a).filter(j=>occupied[j]>=0).length;
    let bestDist=n;for(const b of blocks){const d=Math.hypot(delta(a%n,b%n),delta(Math.floor(a/n),Math.floor(b/n)));bestDist=Math.min(bestDist,d)}
    const score=Math.min(4,bestDist)*.16-near*.9+src(a)*.45+random()*.27;
    if(score>bestScore){bestScore=score;seedIndex=a}
   }
   if(seedIndex<0)seedIndex=occupied.indexOf(-1);if(seedIndex<0)break;blocks.push(seedIndex);
   const angle=kind==="strata"?flow+(random()-.5)*.38:kind==="facets"?q.angle+(random()-.5)*.34:kind==="granular"?q.angle+(random()-.5)*.75:q.angle+(random()-.5)*.6;
   const aspect=clamp(q.aspect*(kind==="strata"?1.25:kind==="granular"?.78:1),1,5),sx=seedIndex%n,sy=Math.floor(seedIndex/n),ca=Math.cos(angle),sa=Math.sin(angle);
   let frontier=new Set(),cells=[];
   const claim=i=>{if(occupied[i]>=0)return;occupied[i]=id;mask[i]=minor;cells.push(i);frontier.delete(i);for(const j of neighbors(i))if(occupied[j]<0)frontier.add(j)};
   claim(seedIndex);
   while(cells.length<q.area&&frontier.size){
    let pick=-1,best=Infinity;
    for(const i of frontier){
     const ox=delta(i%n,sx),oy=delta(Math.floor(i/n),sy),u=ox*ca+oy*sa,v=-ox*sa+oy*ca;
     const a=Math.abs(u)/Math.sqrt(aspect),b=Math.abs(v)*Math.sqrt(aspect);
     const form=kind==="facets"?Math.max(a,b)*.75+.25*(a+b):kind==="strata"?a*.65+b*1.25:Math.hypot(a,b);
     const adj=neighbors(i),other=adj.filter(j=>occupied[j]>=0&&occupied[j]!==id).length,same=adj.filter(j=>occupied[j]===id).length;
     const cost=form+.85*other-.26*same+.38*hash(seed,i,id,223)-.13*src(i);
     if(cost<best){best=cost;pick=i}
    }
    if(pick<0)break;claim(pick);
   }
  }
  // A rare blocked growth can leave a small coverage deficit. Add only empty
  // boundary pixels rather than randomly scattering single-pixel impulses.
  let deficit=minorCount-mask.reduce((a,b)=>a+Number(b===minor),0);
  while(deficit>0){let candidate=-1,best=-Infinity;for(let i=0;i<len;i++)if(mask[i]!==minor){let near=neighbors(i).filter(j=>mask[j]===minor).length;const score=src(i)+.22*near;if(score>best){best=score;candidate=i}}if(candidate<0)break;mask[candidate]=minor;deficit--;}
  // Components get discrete surface shades. Boundary accents use the learned
  // relation between opposite-region neighbors and shade, and whole regions
  // share an albedo offset. No continuous interpolation across a boundary.
  const seen=new Uint8Array(len),component=new Int32Array(len);let ids=0;
  for(let i=0;i<len;i++)if(!seen[i]){const q=[i];seen[i]=1;for(let j=0;j<q.length;j++){const a=q[j],x=a%n,y=Math.floor(a/n);component[a]=ids;for(const k of [at(x-1,y),at(x+1,y),at(x,y-1),at(x,y+1)])if(!seen[k]&&mask[k]===mask[i]){seen[k]=1;q.push(k)}}ids++}
  // Learn the reference's core/shade relation by class. The user wants a
  // center preference, not perfect concentric gradients. Blend a modest prior
  // with the observed correlation; avoid forcing all extreme values inward.
  const coreOf=(get,x,y,m)=>{let core=0;for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){if(dx===0&&dy===0)continue;const d=Math.hypot(dx,dy);if(d>3.2)continue;if(get(x+dx,y+dy)===m)core+=1/(d*d);}return core};
  const corrData=[[],[]];for(const r of refs){const get=(x,y)=>{let j=wrap(y,r.h)*r.w+wrap(x,r.w);return r.valid[j]?Number(r.norm[j]>=cut):-1};
   for(let y=0;y<r.h;y++)for(let x=0;x<r.w;x++){const i=y*r.w+x,m=get(x,y);if(m<0)continue;corrData[m].push([coreOf(get,x,y,m),r.norm[i]])}
  }
  const strength=corrData.map((a,m)=>{const n=a.length;if(n<2)return .3;const x=a.reduce((s,v)=>s+v[0],0)/n,y=a.reduce((s,v)=>s+v[1],0)/n;let xx=0,yy=0,xy=0;for(const [c,v] of a){xx+=(c-x)**2;yy+=(v-y)**2;xy+=(c-x)*(v-y)}return clamp(.17+.55*Math.max(0,(m?1:-1)*xy/Math.max(.00001,Math.sqrt(xx*yy))),.17,.62)});
  const buckets=[[],[]],light=p.lightAngle*Math.PI/180,lx=Math.sin(light),ly=-Math.cos(light),get=(x,y)=>mask[at(x,y)];
  for(let i=0;i<len;i++){
   const x=i%n,y=Math.floor(i/n),m=mask[i],opp=(dx,dy)=>Number(get(x+dx,y+dy)!==m),facing=(opp(1,0)-opp(-1,0))*lx+(opp(0,1)-opp(0,-1))*ly;
   const chip=hash(seed,component[i],0,221),fine=noise(seed,x/n,y/n,Math.max(2,Math.round(n/2.5)),Math.max(2,Math.round(n/2.5)),222),core=coreOf(get,x,y,m);
   buckets[m].push({i,core,accent:.65*fine+.35*chip+.035*facing*p.lightStrength});
  }
  for(let m=0;m<2;m++){
   const group=buckets[m];if(!group.length)continue;const lo=Math.min(...group.map(c=>c.core)),hi=Math.max(...group.map(c=>c.core));
   for(const c of group)c.a=strength[m]*(m?1:-1)*(c.core-lo)/Math.max(.001,hi-lo)+(1-strength[m])*c.accent;
  }
  const out=new Float32Array(len),rankSizes=levels.map(()=>[]);
  // Measure same-tone connected components separately from binary surfaces.
  // Paint new connected accent clusters, not independent point samples.
  const rankIndex=v=>rankLookup.get(Math.round(v*65535));
  for(const r of refs){
   const seen=new Uint8Array(r.w*r.h),rank=Array.from(r.norm,rankIndex);
   for(let i=0;i<rank.length;i++)if(!seen[i]&&r.valid[i]){const q=[i];seen[i]=1;for(let j=0;j<q.length;j++){let a=q[j],x=a%r.w,y=Math.floor(a/r.w);for(const [dx,dy] of dirs){let k=wrap(y+dy,r.h)*r.w+wrap(x+dx,r.w);if(!seen[k]&&r.valid[k]&&rank[k]===rank[i]){seen[k]=1;q.push(k)}}}rankSizes[rank[i]]?.push(q.length)}
  }
  const assigned=new Int16Array(len).fill(-1);
  for(let b=0;b<2;b++){
   const group=buckets[b],tones=parts[b],counts=new Int32Array(levels.length);for(let i=0;i<group.length;i++){const q=Math.min(tones.length-1,Math.floor((i+.5)*tones.length/group.length));counts[rankIndex(tones[q])]++}
   const base=counts.indexOf(Math.max(...counts)),info=new Map(group.map(c=>[c.i,c])),ranks=Array.from(counts,(_,i)=>i).filter(i=>i!==base&&counts[i]>0).sort((i,j)=>b?j-i:i-j);
   for(const rank of ranks){
    let left=counts[rank];
    while(left>0){
     const available=group.filter(c=>assigned[c.i]<0);if(!available.length)break;
     const sizes=rankSizes[rank],sample=sizes.length?sizes[Math.floor(random()*sizes.length)]:2;
     const desired=Math.min(left,Math.max(left>1?2:1,Math.min(sample,6)));
     let start=-1,best=-Infinity;
     for(let t=0;t<Math.min(available.length,24);t++){
      const c=available[Math.floor(random()*available.length)],adj=neighbors(c.i),near=adj.filter(j=>assigned[j]===rank).length;
      const pref=(b?1:-1)*(c.a)+(b?1:-1)*(c.core/15)*.10;
      const score=pref-.12*near+random()*.13;
      if(score>best){best=score;start=c.i}
     }
     if(start<0)start=available[0].i;
     const cluster=[],frontier=new Set();
     const put=i=>{assigned[i]=rank;cluster.push(i);frontier.delete(i);for(const j of neighbors(i))if(mask[j]===b&&assigned[j]<0)frontier.add(j)};
     put(start);
     while(cluster.length<desired&&frontier.size){let pick=-1,best=-Infinity;const angle=flow,ca=Math.cos(angle),sa=Math.sin(angle);
      for(const i of frontier){const c=info.get(i),u=delta(i%n,start%n),v=delta(Math.floor(i/n),Math.floor(start/n)),along=u*ca+v*sa,across=-u*sa+v*ca;
       const s=(b?1:-1)*c.a-.055*(along*along*.5+across*across*1.6)+neighbors(i).filter(j=>assigned[j]===rank).length*.08+hash(seed,i,rank,224)*.06;
       if(s>best){best=s;pick=i}}
      if(pick<0)break;put(pick);
     }
     left-=cluster.length;
    }
   }
   for(const c of group){if(assigned[c.i]<0)assigned[c.i]=base;out[c.i]=assigned[c.i]/Math.max(1,levels.length-1)}
  }
  return out;
 }
 // Four explicit stone morphology families, independent of the chosen palette.
 // Generate new periodic geometry and then fit the reference's tonal distribution.
 const STONE_ENGINES=["facets","mottled","strata","granular"];
 function stoneMorphology(profile,p,seed,kind){
  const n=p.size,out=new Float32Array(n*n),dir=direction(p,profile),ratio=clamp(profile.along/Math.max(.03,profile.across),.35,1),aspect=Math.sqrt(ratio);
  const spacing=clamp((3.4-1.2*p.density)*p.scale,1.6,6.5),nx=clamp(Math.round(n/(spacing/aspect)),2,n),ny=clamp(Math.round(n/spacing/aspect),2,n);
  const light=p.lightAngle*Math.PI/180,lx=Math.sin(light),ly=-Math.cos(light),dark=clamp(profile.dark*1.8,.12,.8);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const i=y*n+x,[u,v]=dir==="down"?[x/n,wrap((y-x)/n)]:dir==="up"?[x/n,wrap((y+x)/n)]:flowUV(x/n,y/n,dir),fine=noise(seed,u,v,Math.max(2,Math.floor(n*.74)),Math.max(2,Math.floor(n*.72)),209);
   const warpU=u+.06*p.irregularity*(noise(seed,u,v,3,3,201)-.5),warpV=v+.09*p.irregularity*(noise(seed,u,v,3,3,202)-.5);
   let val=0;
   if(kind==="facets"||kind==="granular"){
    const xx=wrap(warpU)*nx,yy=wrap(warpV)*ny,ix=Math.floor(xx),iy=Math.floor(yy);
    let first=100,second=100,cx=0,cy=0,tag=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
     const gx=ix+dx,gy=iy+dy,hx=wrap(gx,nx),hy=wrap(gy,ny),jitter=.42+.48*p.irregularity;
     const px=gx+.5+jitter*(hash(seed,hx,hy,203)-.5),py=gy+.5+jitter*(hash(seed,hx,hy,204)-.5);
     const ox=xx-px,oy=yy-py,d=ox*ox+oy*oy;
     if(d<first){second=first;first=d;cx=ox;cy=oy;tag=hash(seed,hx,hy,205)}else if(d<second)second=d;
    }
    // Distance to the interface produces a narrow, irregular recess between
    // independent rock faces. A lit ridge and a shadow lip are one-sided.
    const edge=Math.sqrt(second)-Math.sqrt(first),recess=1-smooth(clamp(edge/(.11+.23*p.cracks)));
    const slope=clamp(cx*lx+cy*ly,-.7,.7),inside=clamp(edge/.50);
    const softer=noise(seed,u,v,Math.max(2,nx+1),Math.max(2,ny+1),206);
    const relief=p.relief*p.lightStrength;
    if(kind==="facets")val=.20*tag+.34*inside+.25*softer+.08*fine+relief*.45*slope-dark*(.28+.35*p.cracks)*recess;
    else val=.28*tag+.36*softer+.25*fine+.10*inside+relief*.12*slope-.05*recess;
   }else if(kind==="strata"){
    // Short overlapping strata, not globally continuous sine waves.
    const wv=warpV+.12*p.irregularity*(noise(seed,u,v,Math.max(2,nx>>1),Math.max(2,ny>>1),210)-.5);
    const broad=noise(seed,warpU,wv,Math.max(2,Math.round(nx*.70)),Math.max(3,Math.round(ny*1.5)),211);
    const thin=noise(seed,warpU,wv,Math.max(2,nx),Math.min(n,ny*2),212);
    const patches=noise(seed,u,v,Math.max(2,nx+1),Math.max(2,ny+1),213);
    val=.40*broad+.28*thin+.18*patches+.14*fine;
   }else{
    // Fine mottles: compact two- to four-pixel domains over broad mineral variations.
    const broad=noise(seed,warpU,warpV,Math.max(2,nx-2),Math.max(2,ny-2),214);
    const patch=noise(seed,warpU,warpV,Math.min(n,nx+1),Math.min(n,ny+1),215);
    const finePatch=noise(seed,u,v,Math.min(n,nx*2),Math.min(n,ny*2),216);
    val=.12*broad+.44*patch+.24*finePatch+.20*fine;
   }
   out[i]=val;
  }
  // First make a discrete, learned region layout, then shade its interiors.
  return regionTones(out,profile,p,seed,kind);
 }
 function torusDistance(a,b){return wrap(a-b+.5)-.5}
 function plankSeams(p,profile){
  if(!p.planks)return [];
  const dir=direction(p,profile),horizontal=dir==="h";
  const matching=profile.refs.filter(r=>(dir==="h"||dir==="v")&&r.horizontal===horizontal&&r.lineRows.length===p.planks);
  if(matching.length){
   return Array.from({length:p.planks},(_,i)=>matching.reduce((sum,r)=>sum+r.lineRows[i]/Math.max(1,(r.horizontal?r.h:r.w)),0)/matching.length).map(v=>wrap(v)).sort((a,b)=>a-b);
  }
  return Array.from({length:p.planks},(_,i)=>i/p.planks);
 }
 function woodRole(u,v,p,profile,seams){
  if(!seams.length)return {role:2,board:0,faceT:.5};
  const [along,across]=flowUV(u,v,direction(p,profile));let nearest=0,dist=Infinity;
  for(const at of seams){const q=torusDistance(across,at);if(Math.abs(q)<Math.abs(dist)){dist=q;nearest=at}}
  // The first row is a continuous, dark recessed joint, and the adjacent lip catches light.
  const px=1/Math.max(1,p.size),width=px*.53;
  if(Math.abs(dist)<=width)return {role:0,board:nearest};
  let board=seams.findLastIndex(a=>a<=across);if(board<0)board=seams.length-1;
  // Staggered vertical joints break up long plank courses without random speckles.
  if(p.joints){
   const matching=p.joints===profile.naturalJoints?profile.refs.find(r=>r.horizontal===(direction(p,profile)==="h")&&r.lineRows.length===p.planks):null;
   const detected=matching?.jointPositions?.find(j=>Math.abs(j.start/(matching.horizontal?matching.h:matching.w)-seams[board])<.05)?.positions;
   const stagger=board%2?.5:0,positions=detected?.length===p.joints?detected:Array.from({length:p.joints},(_,j)=>wrap((j+stagger)/p.joints-1.5*px));
   for(const q of positions)if(Math.abs(torusDistance(along,q))<=width)return {role:matching?.jointCounts.some(Boolean)?3:0,board,faceT:clamp(wrap(across-seams[board])/Math.max(seams.length===1?1:wrap(seams[(board+1)%seams.length]-seams[board]),1e-6))};
  }
  const start=seams[board],end=seams[(board+1)%seams.length],span=seams.length===1?1:wrap(end-start),faceT=clamp(wrap(across-start)/Math.max(span,1e-6));
  if(dist>width&&dist<=px*1.47)return {role:1,board,faceT};
  return {role:2,board,faceT};
 }
 function woodField(seed,u,v,p,profile,seams){
  const role=woodRole(u,v,p,profile,seams);
  [u,v]=flowUV(u,v,direction(p,profile));
  const stripes=Math.max(2,Math.min(Math.floor(p.size/2),Math.round((3+7*p.density+2*profile.across)/p.scale)));
  const along=Math.max(1,Math.round(1+stripes*(1-p.grainLength)*.6)),warp=p.warp*.13*(noise(seed,u,v,2,2,51)-.5);
  let vv=v+warp,knot=0;
  for(let i=0;i<2;i++){
   const ku=hash(seed,i,0,52),kv=hash(seed,i,0,53),radius=.09+.10*hash(seed,i,0,54),du=torusDistance(u,ku),dv=torusDistance(v,kv),dist=Math.sqrt(du*du*.35+dv*dv);
   if(hash(seed,i,0,55)<p.knots){const effect=Math.exp(-dist*dist/(radius*radius));vv+=effect*dv*.8;knot-=.13*effect*(.5+.5*Math.cos(dist*stripes*TAU))}
  }
  // A board has its own broad tone. Grain is long coherent ribbons, not independently sampled pixels.
  const board=(hash(seed,role.board|0,0,67)-.5)*.12;
  const long=noise(seed,u,vv,along,stripes,56),coarse=noise(seed,u,v,Math.max(1,along-1),Math.max(2,Math.round(stripes/2)),60);
  const fine=noise(seed,u,vv,along+1,Math.min(Math.floor(p.size/2),stripes*2),64);
  const ribbon=noise(seed,u,vv,Math.max(2,along+1),Math.min(Math.floor(p.size/2),stripes+1),65);
  // Long, narrow tonal strokes fade gently along the board; retain the row-by-row shading.
  return .26*coarse+(.27+.20*p.grain)*long+.18*p.grain*ribbon+.11*p.grain*fine+board+knot;
 }
 function field(profile,p,seed,seams){
  const n=p.size,values=new Float32Array(n*n);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){const u=wrap(x/n),v=wrap(y/n);values[y*n+x]=p.material==="wood"?woodField(seed,u,v,p,profile,seams):stoneField(seed,u,v,p,profile)}
  return values;
 }
 // The goal is a small coherent colour cluster, not maximum unity.
 // Detect 4-connected regions in tonal ranks. Preserve any sufficiently large component
 // and only recolour undersized ones; never flatten all tones or merge the whole image.
 function polishClusters(values,p,profile,protect=null){
  const target=1+Math.round(5*p.cluster);if(target<=1)return values;
  const n=p.size,steps=6,dir=direction(p,profile),len=n*n,rank=Int8Array.from(values,v=>Math.round(clamp(v)*steps));
  const result=values.slice(),labels=new Int32Array(len).fill(-1),components=[];
  function neighbors(i){const x=i%n,y=Math.floor(i/n);return [[wrap(x-1,n)+y*n,0],[wrap(x+1,n)+y*n,0],[x+wrap(y-1,n)*n,1],[x+wrap(y+1,n)*n,1]]}
  // Immutable intentional joints, reference locks and matching edge bands cannot participate.
  for(let i=0;i<len;i++){if(labels[i]>=0||protect?.[i])continue;const label=components.length,pixels=[i];labels[i]=label;
   for(let k=0;k<pixels.length;k++)for(const [j] of neighbors(pixels[k]))if(labels[j]<0&&!protect?.[j]&&rank[j]===rank[i]){labels[j]=label;pixels.push(j)}
   components.push({pixels,tone:rank[i],parent:label,originalSize:pixels.length});
  }
  function root(id){while(components[id].parent!==id){id=components[id].parent}return id}
  const order=components.map((c,i)=>i).sort((a,b)=>components[a].pixels.length-components[b].pixels.length||a-b);
  for(const id of order){if(root(id)!==id)continue;const c=components[id],size=c.pixels.length;if(size>=target)continue;
   const contacts=new Map();for(const i of c.pixels)for(const [j,axis] of neighbors(i)){if(labels[j]<0)continue;const k=root(labels[j]);if(k===id)continue;const old=contacts.get(k)||{count:0,flow:0};old.count++;if(p.material==="wood"&&((dir==="h"&&axis===0)||(dir==="v"&&axis===1)))old.flow++;contacts.set(k,old)}
   let best=-1,bestScore=-Infinity;
   for(const [k,edge] of contacts){const d=components[k],diff=Math.abs(c.tone-d.tone),combined=size+d.pixels.length;
    // A small rich highlight or shadow may be intentional: never absorb it across
    // a large tonal step. Prefer modest clusters near the requested size, not huge ones.
    if(diff>1+(size===1?1:0))continue;
    if(p.material==="wood"&&edge.flow===0&&size>=2)continue;
    const excess=Math.max(0,combined-(target+2)),score=edge.count*1.3+edge.flow*1.2-diff*2.6-Math.min(8,excess)*.65-(combined<target?.35:0);
    if(score>bestScore){bestScore=score;best=k}
   }
   if(best<0)continue;
   const dest=components[best];for(const i of c.pixels){rank[i]=dest.tone;result[i]=dest.tone/steps;dest.pixels.push(i)}c.parent=best;c.pixels=[];
  }
  return result;
 }
 function applyWoodStructure(values,p,profile,seams){
  if(!seams.length)return values;
  const n=p.size;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=y*n+x,{role,faceT}=woodRole(wrap(x/n),wrap(y/n),p,profile,seams),t=values[i];
   const shade=.09*(.5-faceT)*2;
   values[i]=role===0?lerp(.035,.14,t):role===3?lerp(.23,.38,t):role===1?clamp(.59+.33*t):clamp(.34+.56*t+shade);
  }
  return values;
 }
 function matchTones(values,profile,p){
  const rank=values.slice().sort(),q=profile.quantiles,out=new Float32Array(values.length);
  for(let k=0;k<values.length;k++){
   const v=values[k];let lo=0,hi=rank.length;while(lo<hi){const mid=(lo+hi)>>1;if(rank[mid]<v)lo=mid+1;else hi=mid}
   const start=lo;hi=rank.length;while(lo<hi){const mid=(lo+hi)>>1;if(rank[mid]<=v)lo=mid+1;else hi=mid}
   const t=(start+lo-1)/2/Math.max(1,rank.length-1),ref=percentile(q,t),contrast=.55+.45*Math.min(1,profile.spread*4);
   out[k]=clamp(.5+(lerp(t,ref,.7)-.5)*p.contrast*contrast);
  }
  return out;
 }
 // Sample a periodic field at x/n and y/n rather than duplicating its endpoints.
 // Opposite border pixels are adjacent samples, not identical samples; duplicated
 // endpoints create double-width joints and unnatural stripes at repeated tile borders.
 // Mixed tiles share each corresponding edge band of the same periodic base.
 function lockMask(tones,mask,p){if(mask?.size===p.size&&mask.mask?.length===tones.length&&mask.values?.length===tones.length)
  for(let i=0;i<tones.length;i++)if(mask.mask[i])tones[i]=lerp(tones[i],clamp(mask.values[i]),p.structure);}
 function rotate(a,n,p){
  const out=new Float32Array(a.length);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   let sx=x,sy=y;
   if(p.rotation===90)[sx,sy]=[y,n-1-x];
   if(p.rotation===180)[sx,sy]=[n-1-x,n-1-y];
   if(p.rotation===270)[sx,sy]=[n-1-y,x];
   if(p.flip.includes("h"))sx=n-1-sx;if(p.flip.includes("v"))sy=n-1-sy;
   out[y*n+x]=a[sy*n+sx];
  }
  return out;
 }
 // Independently learn each board's row tone distribution and synthesize elongated grain.
 function shapeWood(tones,p,profile,seams,seed){
  if(!seams.length||!["h","v"].includes(direction(p,profile)))return tones;
  const r=profile.refs.find(r=>r.horizontal===(direction(p,profile)==="h")&&r.lineRows.length===p.planks&&r.woodBands?.length);
  if(!r||p.joints!==profile.naturalJoints||!r.jointCounts.some(Boolean))return tones;
  const n=p.size,groups=new Map();
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const i=y*n+x,u=x/n,v=y/n,role=woodRole(u,v,p,profile,seams),[along,across]=flowUV(u,v,direction(p,profile));
   const board=role.role===0?seams.indexOf(role.board):role.board,band=r.woodBands.find(b=>Math.abs(b.start/(r.horizontal?r.h:r.w)-seams[board])<.05);
   if(!band)continue;
   const lane=clamp(Math.round((role.faceT??0)*band.span)-1,0,band.faces.length-1);
   const kind=role.role===0?"seam":role.role===3?"joint":"face";
   const dist=kind==="seam"?band.seam:kind==="joint"?band.joints[lane]:band.faces[lane];
   if(!dist?.length)continue;
   const k=board+":"+kind+":"+lane;
   const stroke=noise(seed,along,across,Math.max(2,Math.round(n/(2.3+2.6*p.grainLength))),n,101);
   const detail=noise(seed,along,across,Math.max(3,Math.round(n/2.5)),n,102);
   const val=.45*tones[i]+.43*stroke+.12*detail;
   if(!groups.has(k))groups.set(k,{dist,kind,values:[]});groups.get(k).values.push({i,val});
  }
  for(const {dist,kind,values} of groups.values()){
   values.sort((a,b)=>a.val-b.val||a.i-b.i);
   values.forEach(({i},j)=>{const target=percentile(dist,(j+.5)/values.length);tones[i]=clamp(.5+(target-.5)*clamp(p.contrast,.80,1.20));});
  }
  return tones;
 }
 // Separate synthesis from palette assignment, transforms and tile edge constraints.
 const ENGINES=["legacy","relief","exemplar","hybrid"];
 const ENGINE_NAME={learned:"領域・配色学習",facets:"岩片・溝",mottled:"斑状石肌",strata:"層状石目",granular:"粒状集合",legacy:"現行",relief:"凹凸・陰影",exemplar:"参照学習",hybrid:"凹凸＋学習"};
 function generate(profile,options,mask=null){
  const p=normalizeOptions(options,profile),n=p.size;if(p.engine==="learned"&&p.material!=="stone")throw Error("領域・配色学習は石材用です。");const seams=p.material==="wood"?plankSeams(p,profile):[],common=field(profile,p,p.seed,seams);
  const band=Math.max(1,Math.floor(n*.125)),result=[],protectedPixels=new Uint8Array(n*n),baseCache=new Map(),methodCache=new Map();
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=y*n+x,boundary=Math.min(x,y,n-1-x,n-1-y);
   protectedPixels[i]=boundary<(p.mode==="mixed"?band:1)||p.structure>=.999&&mask?.mask?.[i]||p.material==="wood"&&woodRole(wrap(x/n),wrap(y/n),p,profile,seams).role!==2?1:0;
  }
  function baseline(seed){if(baseCache.has(seed))return baseCache.get(seed);
   const values=seed===p.seed?common:field(profile,p,seed,seams).map((v,i)=>lerp(common[i],v,p.variation));
   const tones=matchTones(values,profile,p);if(p.material==="wood")applyWoodStructure(tones,p,profile,seams);
   baseCache.set(seed,tones);return tones;
  }
  function checked(tones){if(!tones||tones.length!==n*n)throw Error("Invalid texture generator output");return Float32Array.from(tones,v=>{if(!Number.isFinite(v))throw Error("Invalid generated tone");return clamp(v)})}
  function raw(kind,seed){const key=kind+":"+seed;if(methodCache.has(key))return methodCache.get(key);
   let tones;const base=baseline(seed);
   if(kind==="legacy")tones=base.slice();
   else if(kind==="relief")tones=checked(relief.synthesize(profile,p,seed));
   else if(kind==="exemplar")tones=checked(exemplar.synthesize(profile,p,seed,base));
   else if(kind==="learned")tones=checked(learned.synthesize(profile,p,seed));
   else if(STONE_ENGINES.includes(kind))tones=checked(p.material==="stone"?stoneMorphology(profile,p,seed,kind):exemplar.synthesize(profile,p,seed,base));
   else tones=checked(exemplar.synthesize(profile,p,seed,raw("relief",seed)));
   // A zero variation switch has the same semantics for all engines.
   if(kind!=="legacy"&&kind!=="learned"&&seed!==p.seed&&p.variation<1){const first=raw(kind,p.seed);tones=tones.map((v,i)=>lerp(first[i],v,p.variation))}
   methodCache.set(key,tones);return tones;
  }
  function masked(kind,seed){const tones=raw(kind,seed).slice();if(p.material==="wood")shapeWood(tones,p,profile,seams,seed);lockMask(tones,mask,p);return tones}
  for(let v=0;v<p.count;v++){
   const kind=p.engine==="compare"?ENGINES[v%ENGINES.length]:p.engine,number=p.engine==="compare"?Math.floor(v/ENGINES.length):v;
   // Each generation method sees identical seed and palette in comparison mode.
   const seed=number?mix(p.seed,number+1):p.seed;let a=masked(kind,seed);
   if(p.mode==="mixed"&&number){const shared=masked(kind,p.seed);for(let y=0;y<n;y++)for(let x=0;x<n;x++){const scale=smooth(clamp(Math.min(x,y,n-1-x,n-1-y)/band));const i=y*n+x;a[i]=kind==="learned"?(scale<.5?shared[i]:a[i]):lerp(shared[i],a[i],scale)}}
   // Exemplar synthesis already learns local pixel group statistics. Do not flatten it again.
   if(kind==="legacy"||kind==="relief")a=polishClusters(a,p.material==="wood"&&profile.naturalJoints>0?{...p,cluster:p.cluster*.35}:kind==="relief"?{...p,cluster:p.cluster*.8}:p,profile,protectedPixels);
   result.push({size:n,tones:rotate(a,n,p),index:v,seed,engine:kind,number});
  }
  return result;
 }
 function renderRgb(tile,palette){
  if(!Array.isArray(palette)||palette.length<2||palette.some(h=>!/^#[0-9a-f]{6}$/i.test(h)))throw Error("Choose a 2+ color material palette");
  const colors=palette.map(h=>[parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)]),data=new Uint8ClampedArray(tile.tones.length*4);
  for(let i=0;i<tile.tones.length;i++){const c=colors[Math.round(clamp(tile.tones[i])*(colors.length-1))],k=i*4;data[k]=c[0];data[k+1]=c[1];data[k+2]=c[2];data[k+3]=255}
  return {width:tile.size,height:tile.size,data};
 }
 function compose(tiles,palette,selection,mode="single",seed=0){
  const n=tiles[0].size,w=n*3,result=new Uint8ClampedArray(w*w*4),images=tiles.map(t=>renderRgb(t,palette)),compatible=tiles.map((t,i)=>({t,i})).filter(({t})=>t.engine===tiles[selection].engine).map(({i})=>i);
  for(let row=0;row<3;row++)for(let col=0;col<3;col++){
   const i=mode==="mixed"&&!(row===1&&col===1)?compatible[Math.floor(hash(seed,col,row,81)*compatible.length)]:selection;
   const pixels=images[i].data;for(let y=0;y<n;y++)result.set(pixels.subarray(y*n*4,(y+1)*n*4),((row*n+y)*w+col*n)*4);
  }
  return {width:w,height:w,data:result};
 }
 function composeSheet(tiles,palette,columns=4){const n=tiles[0].size,cols=Math.min(tiles.length,Math.max(1,columns|0)),rows=Math.ceil(tiles.length/cols),width=n*cols,height=n*rows,result=new Uint8ClampedArray(width*height*4);for(let k=0;k<tiles.length;k++){const pixels=renderRgb(tiles[k],palette).data,x=(k%cols)*n,y=Math.floor(k/cols)*n;for(let j=0;j<n;j++)result.set(pixels.subarray(j*n*4,(j+1)*n*4),((y+j)*width+x)*4)}return {width,height,data:result}}
 function mount(){
  if(typeof document==="undefined"||!document.querySelector(".workbar")||document.getElementById("tg-open"))return;
  const button=document.createElement("button");button.type="button";button.id="tg-open";button.textContent="テクスチャ生成";button.title="参考画像からシームレスなピクセルテクスチャを生成";
  const tools=document.querySelector(".top-tools");tools.insertBefore(button,document.getElementById("editorApi"));
  const dialog=document.createElement("dialog");dialog.id="textureGenerator";dialog.className="texture-generator-dialog";dialog.setAttribute("aria-labelledby","tg-title");
  dialog.innerHTML=`
  <div class="tg-head"><h2 id="tg-title">テクスチャ生成</h2><span id="tg-status" role="status"></span><span class="spacer"></span><button type="button" id="tg-close" aria-label="閉じる">×</button></div>
  <div class="tg-workspace">
   <div class="tg-panel tg-inputs">
    <section class="tg-section"><h3>参考画像</h3><div class="row wrap"><button type="button" id="tg-import" class="ui-button-primary">画像を追加</button><input id="tg-files" type="file" accept="image/png,image/webp,image/jpeg,image/bmp" multiple hidden><button id="tg-source" type="button" title="比較の元画像を追加">元画像を使用</button></div><div id="tg-references" class="tg-references"></div><div id="tg-profile" class="tiny"></div></section>
    <section class="tg-section"><h3>パレット</h3><select id="tg-palette" aria-label="生成に使う素材パレット"></select><div class="tg-swatches" id="tg-swatches"></div></section>
    <section class="tg-section"><h3>生成設定</h3><div class="tg-fields">
     <label for="tg-engine">素材・生成方式</label><select id="tg-engine"><option value="learned" selected>石材 - 領域・配色学習</option><option value="exemplar">板材 - 木目学習</option></select>
     <label id="tg-learned-style-label" for="tg-learnedStyle" hidden>領域方式</label><select id="tg-learnedStyle" hidden><option value="auto">参照から推定</option><option value="long">横の連なり</option><option value="connected">連結重視</option><option value="motifs">局所パターン</option><option value="grammar">層状パターン</option></select>
     <select id="tg-material" hidden><option value="stone">石材</option><option value="wood">板材</option></select>
     <label for="tg-mode">つなぎ方</label><select id="tg-mode"><option value="single">単独でシームレス</option><option value="mixed">混在可能</option></select>
     <label for="tg-size">サイズ (px)</label><input id="tg-size" type="number" min="8" max="128" step="1" value="16" data-no-slider>
     <label for="tg-count">候補数</label><input id="tg-count" type="number" min="1" max="8" step="1" value="4" data-no-slider>
     <label for="tg-seed">シード</label><div class="row"><input id="tg-seed" type="number" min="0" max="4294967295" step="1" value="2026" data-no-slider><button type="button" id="tg-random" title="シードをランダム化">↻</button></div>
     <label for="tg-flow">模様の流れ</label><select id="tg-flow"><option value="auto">参考画像から推定</option><option value="h">横</option><option value="v">縦</option><option value="down">斜め ↘</option><option value="up">斜め ↗</option></select>
     <label for="tg-rotation">回転</label><select id="tg-rotation"><option value="0">0°</option><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select>
     <label for="tg-flip">反転</label><select id="tg-flip"><option value="none">なし</option><option value="h">左右</option><option value="v">上下</option><option value="hv">上下左右</option></select>
    </div><div id="tg-common"></div><div id="tg-light-settings"></div><div id="tg-pattern-settings"><div class="tg-fields"><label for="tg-patternSize">局所パターン</label><select id="tg-patternSize"><option value="2">2px</option><option value="3" selected>3px</option></select></div></div></section>
    <section class="tg-section"><h3 id="tg-specific-title">石材</h3><div id="tg-stone"></div><div id="tg-wood" hidden></div></section>
    <section class="tg-section"><h3>構造マスク</h3><div class="row wrap"><button id="tg-mask-auto" type="button">自動推定</button><button id="tg-mask-clear" type="button">解除</button><button id="tg-mask-paint" type="button" aria-pressed="true">固定</button><button id="tg-mask-erase" type="button" aria-pressed="false">消去</button></div><canvas id="tg-mask" aria-label="参考画像の固定構造を描画"></canvas><p class="tiny">明るい部分が固定範囲。ドラッグで修正。固定部分は参考画像の階調を維持します。</p></section>
   </div>
   <div class="tg-panel tg-output"><div class="tg-panel-head"><h3>生成候補</h3><span class="spacer"></span><button type="button" id="tg-generate" class="ui-button-primary">生成</button></div><div class="tg-candidates" id="tg-candidates"></div><div class="tg-foot"><button type="button" id="tg-adopt">比較の元画像にする</button><button type="button" id="tg-export-sheet" title="候補を1枚のスプライトシートにまとめる">セット PNG</button><button type="button" id="tg-export" class="ui-button-primary">PNG出力</button></div></div>
   <div class="tg-panel tg-preview"><h3>敷き詰めプレビュー</h3><div class="row wrap"><button id="tg-preview-single" type="button" aria-pressed="true">単独</button><button id="tg-preview-mixed" type="button" aria-pressed="false">混在</button><button id="tg-preview-shuffle" type="button" title="混在プレビューを並べ替え">↻</button></div><canvas id="tg-preview" aria-label="3×3のタイルプレビュー"></canvas><p id="tg-preview-note" class="tiny"></p><h3>選択タイル</h3><canvas id="tg-detail" aria-label="選択したタイル"></canvas><p id="tg-detail-note" class="tiny"></p></div>
  </div>`;
  document.querySelector("main.workspace").append(dialog);
  const $=id=>document.getElementById("tg-"+id),state={refs:[],profile:null,mask:null,maskExplicit:false,currentEngine:"learned",engineSettings:{},tiles:[],selected:0,previewMode:"single",previewSeed:0,painting:"paint",timer:0};
  const common=[["scale","模様のスケール",.4,2.5,.05,1],["density","密度",.1,1,.01,.5],["variation","変化量",0,1,.01,.75],["contrast","階調のコントラスト",.25,2,.01,1],["structure","構造の維持度",0,1,.01,.85],["cluster","色のまとまり (目安)",0,1,.01,.8]];
  const lighting=[["lightAngle","光の方向 (°)",0,360,5,315],["lightStrength","陰影の強さ",0,1,.01,.7]],learning=[["patternStrength","参照パターンの影響",0,1,.01,.65]];
  const stone=[["grain","粒の細かさ",0,1,.01,.5],["cracks","亀裂",0,1,.01,.42],["irregularity","不規則さ",0,1,.01,.55],["relief","凹凸",0,1,.01,.6]];
  const wood=[["woodGrain","木目の強さ",0,1,.01,.5],["grainLength","木目の長さ",0,1,.01,.78],["warp","木目のうねり",0,1,.01,.35],["knots","節",0,1,.01,.22],["planks","板の分割",0,6,1,2],["joints","縦継ぎ目",0,4,1,1]];
  function controls(container,configs){for(const [id,label,min,max,step,value] of configs){const row=document.createElement("div");row.className="tg-range";row.innerHTML=`<label for="tg-${id}">${label}</label><input type="range" id="tg-${id}" min="${min}" max="${max}" step="${step}" value="${value}"><output for="tg-${id}" id="tg-${id}-value">${value}</output>`;container.append(row);
    const input=$(id),outputLabel=()=>id==="cluster"?(1+Math.round(5*Number(input.value)))+" px":input.value;$(id+"-value").textContent=outputLabel();input.addEventListener("input",()=>{$(id+"-value").textContent=outputLabel();queue()})}}
  controls($("common"),common);controls($("light-settings"),lighting);controls($("pattern-settings"),learning);controls($("stone"),stone);controls($("wood"),wood);
  const status=s=>{$("status").textContent=s};
  const getNum=id=>Number($(id).value);
  function palette(){const g=groups.find(g=>g.id===$("palette").value)||active();return g?computeRamp(g).colors.map(c=>c.hex):[]}
  function setPalette(){const prior=$("palette").value||activeId;$("palette").replaceChildren(...groups.map(g=>{const opt=document.createElement("option");opt.value=g.id;opt.textContent=fullName(g);return opt}));$("palette").value=groups.some(g=>g.id===prior)?prior:activeId;swatches()}
  function swatches(){$("swatches").replaceChildren(...palette().map(h=>{const s=document.createElement("i");s.style.backgroundColor=h;s.title=h;return s}));renderTiles()}
  function snapshot(data,name){return {name,data:new ImageData(new Uint8ClampedArray(data.data),data.width,data.height)}}
  function addRef(ref){
   if(state.refs.length>=8)throw Error("参考画像は8枚までです");
   if(ref.data.width<2||ref.data.height<2||ref.data.width*ref.data.height>4_194_304)throw Error("参考画像は2×2以上・419万画素以下");
   // Analyze at most 256×256 samples to bound computation without blurring pixel art.
   if(ref.data.width>256||ref.data.height>256){const scale=Math.min(256/ref.data.width,256/ref.data.height),src=canvasFromImage(ref.data),c=document.createElement("canvas");c.width=Math.max(2,Math.round(ref.data.width*scale));c.height=Math.max(2,Math.round(ref.data.height*scale));const ctx=c.getContext("2d");ctx.imageSmoothingEnabled=false;ctx.drawImage(src,0,0,c.width,c.height);ref={name:ref.name,data:ctx.getImageData(0,0,c.width,c.height)}}
   imageProfile(ref.data);state.refs.push(ref);
  }
  function canvasFromImage(d){const c=document.createElement("canvas");c.width=d.width;c.height=d.height;c.getContext("2d").putImageData(d,0,0);return c}
  function importSource(){if(projectClosed||!source)throw Error("比較元画像がありません");if(state.refs.some(r=>r.name===source.name&&r.data.width===source.data.width&&r.data.height===source.data.height&&r.data.data.every((v,i)=>v===source.data.data[i])))return;addRef(snapshot(source.data,source.name));analyze(true)}
  function renderRefs(){$("references").replaceChildren(...state.refs.map((r,i)=>{const div=document.createElement("div");div.className="tg-ref";const img=canvasFromImage(r.data),text=document.createElement("span");text.textContent=r.name;text.title=r.name;const remove=document.createElement("button");remove.type="button";remove.textContent="×";remove.setAttribute("aria-label",r.name+" を削除");remove.onclick=()=>{state.refs.splice(i,1);analyze(true)};div.append(img,text,remove);return div}))}
  function analyze(reset){
   renderRefs();if(!state.refs.length){state.profile=null;state.mask=null;state.tiles=[];$("profile").textContent="画像を追加してください";drawMask();renderTiles();status("参考画像が必要です");return}
   try{
    const profile=analyzeReferences(state.refs.map(r=>r.data));state.profile=profile;$("profile").textContent=`${state.refs.length}枚 · ${profile.directionalStrength>.18?({h:"横方向",v:"縦方向",down:"斜め ↘",up:"斜め ↗"}[profile.flow]):"不規則"} · 密度 ${Math.round(profile.edgeDensity*100)}%`;
    if(reset){for(const [id,value] of [["scale",profile.scale],["density",profile.density],["grain",profile.grain],["woodGrain",$("engine").value==="exemplar"?getNum("woodGrain"):profile.grain],["planks",profile.naturalPlanks],["joints",profile.naturalJoints]]){$(id).value=value;$(id+"-value").textContent=$(id).value}}
    makeMask();generateNow();
   }catch(e){status(e.message)}
  }
  function options(){return {engine:$("engine").value,learnedStyle:$("learnedStyle").value,material:$("material").value,mode:$("mode").value,size:getNum("size"),count:getNum("count"),seed:getNum("seed"),patternSize:getNum("patternSize"),flow:$("flow").value,rotation:getNum("rotation"),flip:$("flip").value,...Object.fromEntries([...common,...lighting,...learning,...stone,...wood].map(([id])=>[id,getNum(id)])),grain:getNum($("material").value==="wood"?"woodGrain":"grain")}}
  function makeMask(){if(!state.profile)return;state.mask=inferMask(state.profile,getNum("size"),$("material").value);state.maskExplicit=false;if($("engine").value==="learned")state.mask.mask.fill(0);drawMask()}
  function drawMask(){const c=$("mask"),m=state.mask;if(!m){c.width=c.height=8;c.getContext("2d").clearRect(0,0,8,8);return}c.width=c.height=m.size;const d=new ImageData(m.size,m.size);
   for(let i=0;i<m.mask.length;i++){const v=Math.round(m.values[i]*170)+20,k=i*4,dark=m.mask[i];d.data[k]=dark?95:v;d.data[k+1]=dark?255:v;d.data[k+2]=dark?208:v;d.data[k+3]=255}c.getContext("2d").putImageData(d,0,0)}
  function paint(ev){if(!state.mask)return;const r=$("mask").getBoundingClientRect(),m=state.mask,n=m.size,x=Math.min(n-1,Math.floor((ev.clientX-r.left)/r.width*n)),y=Math.min(n-1,Math.floor((ev.clientY-r.top)/r.height*n));if(x<0||y<0)return;m.mask[y*n+x]=state.painting==="paint"?1:0;state.maskExplicit=true;drawMask();queue()}
  let drawing=false,lastPoint=null;
  $("mask").addEventListener("pointerdown",e=>{drawing=true;lastPoint=null;$("mask").setPointerCapture(e.pointerId);paint(e);lastPoint={x:e.clientX,y:e.clientY}});
  $("mask").addEventListener("pointermove",e=>{if(!drawing)return;const previous=lastPoint||{x:e.clientX,y:e.clientY},n=state.mask?.size||16,rect=$("mask").getBoundingClientRect(),steps=Math.max(1,Math.ceil(Math.max(Math.abs(e.clientX-previous.x),Math.abs(e.clientY-previous.y))/(rect.width/n/2)));for(let i=1;i<=steps;i++)paint({clientX:lerp(previous.x,e.clientX,i/steps),clientY:lerp(previous.y,e.clientY,i/steps)});lastPoint={x:e.clientX,y:e.clientY}});
  $("mask").addEventListener("pointerup",()=>{drawing=false;lastPoint=null});$("mask").addEventListener("lostpointercapture",()=>{drawing=false;lastPoint=null});
  function asImage(d){return new ImageData(d.data,d.width,d.height)}
  function draw(c,d){c.width=d.width;c.height=d.height;c.getContext("2d").putImageData(asImage(d),0,0)}
  function picked(){return state.tiles[state.selected]||null}
  function renderPreview(){const tile=picked(),colors=palette(),valid=tile&&colors.length>=2;$("export").disabled=$("export-sheet").disabled=$("adopt").disabled=!valid;
   if(!valid){for(const c of [$("preview"),$("detail")]){c.width=c.height=8;c.getContext("2d").clearRect(0,0,8,8)}$("detail-note").textContent="候補を生成してください";$("preview-note").textContent="";return}
   draw($("preview"),compose(state.tiles,colors,state.selected,state.previewMode,state.previewSeed));draw($("detail"),renderRgb(tile,colors));
   $("detail-note").textContent=`${ENGINE_NAME[tile.engine]??""} #${tile.number+1} · ${tile.size}×${tile.size} px · seed ${tile.seed}`;
   $("preview-note").textContent=state.previewMode==="single"?"同じ候補を3×3配置":$("mode").value==="mixed"?"同じ生成方式でランダム混在（共通境界）":"同じ方式の候補を混在（境界は単独用）";
  }
  function renderTiles(){const colors=palette(),compare=$("engine").value==="compare";$("export-sheet").textContent=compare?"比較セット PNG":"セット PNG";$("export-sheet").title=compare?"4方式の比較シート。混在用の素材セットは生成方式を1つ選択して出力":"生成候補をまとめてPNGに保存";$("candidates").classList.toggle("method-compare",$("engine").value==="compare");$("candidates").replaceChildren(...state.tiles.map((tile,index)=>{
   const b=document.createElement("button");b.type="button";b.className="tg-candidate";b.setAttribute("aria-pressed",String(index===state.selected));b.setAttribute("aria-label",(ENGINE_NAME[tile.engine]??"")+" 生成候補 "+(index+1));const c=document.createElement("canvas");draw(c,renderRgb(tile,colors));const label=document.createElement("span");label.textContent=($("engine").value==="compare"?ENGINE_NAME[tile.engine]+" ":"")+"#"+(tile.number+1);b.append(c,label);b.onclick=()=>{state.selected=index;for(const [i,el] of [...$("candidates").children].entries())el.setAttribute("aria-pressed",String(i===index));renderPreview()};return b}));renderPreview()}
  function generateNow(){clearTimeout(state.timer);if(!state.profile)return;const p=normalizeOptions(options(),state.profile);
   $("size").value=p.size;$("count").value=p.count;$("seed").value=p.seed;
   if(state.mask?.size!==p.size)makeMask();
   try{state.tiles=generate(state.profile,p,p.engine==="learned"&&!state.maskExplicit?null:state.mask);state.selected=clamp(state.selected,0,state.tiles.length-1);renderTiles();status(`${state.tiles.length}候補`)}catch(e){status(e.message)}
  }
  function queue(){clearTimeout(state.timer);state.timer=setTimeout(generateNow,120)}
  function syncLearnedControls(){const enabled=$("engine").value==="learned";$("learnedStyle").hidden=$("learned-style-label").hidden=!enabled;$("size").max=enabled?"32":"128";if(enabled&&getNum("size")>32)$("size").value=32;for(const id of ["scale","density","variation","grain","cracks","irregularity","relief"])$(id).disabled=enabled;$("flow").disabled=enabled;$("patternSize").disabled=enabled;$("learnedStyle").title="領域を参照から推定、または学習方式を指定します";$("size").title=enabled?"領域・配色学習は8〜32px":"8〜128px";}
 function materialChanged(){$("engine").value=$("material").value==="wood"?"exemplar":"learned";engineChanged()}
 $("material").addEventListener("change",materialChanged);
 $("size").addEventListener("change",()=>{makeMask();generateNow()});
 const perEngine=["patternStrength","cluster","contrast","structure","variation","woodGrain","grainLength","warp","knots","scale","density","patternSize","flow"];
 function engineChanged(){const engine=$("engine").value;if(engine!==state.currentEngine){state.engineSettings[state.currentEngine]=Object.fromEntries(perEngine.map(id=>[id,$(id).value]));const defaults=engine==="exemplar"?{patternStrength:.29,cluster:.27,contrast:1.02,structure:.87,woodGrain:.87,grainLength:.46,warp:.25,knots:.22,scale:1.03,flow:"auto"}:{patternStrength:.65,cluster:.8,contrast:1,structure:.85,flow:"auto"};for(const [id,value] of Object.entries(state.engineSettings[engine]||defaults)){$(id).value=value;if($(id+"-value"))$(id+"-value").textContent=$(id).value}state.currentEngine=engine;state.maskExplicit=false;}
 $("material").value=engine==="learned"?"stone":"wood";syncLearnedControls();$("stone").hidden=engine!=="learned";$("wood").hidden=engine==="learned";$("specific-title").textContent=engine==="learned"?"石材":"板材";$("light-settings").hidden=true;$("pattern-settings").hidden=false;$("count").min=1;makeMask();generateNow()}
 $("engine").addEventListener("change",engineChanged);
  for(const id of ["mode","flow","rotation","flip","count","seed","patternSize","learnedStyle"])$(id).addEventListener("change",generateNow);
  $("palette").addEventListener("change",swatches);
  $("random").onclick=()=>{const r=new Uint32Array(1);crypto.getRandomValues(r);$("seed").value=r[0];generateNow()};
  $("import").onclick=()=>$("files").click();
  $("files").onchange=async()=>{const files=[...$("files").files];$("files").value="";let error=null;for(const file of files){try{const bmp=await createImageBitmap(file);try{if(bmp.width*bmp.height>4_194_304)throw Error("画像サイズの上限を超えています");const c=document.createElement("canvas");c.width=bmp.width;c.height=bmp.height;const ctx=c.getContext("2d");ctx.drawImage(bmp,0,0);addRef({name:file.name,data:ctx.getImageData(0,0,c.width,c.height)})}finally{bmp.close()}}catch(e){error=e.message;break}}analyze(true);if(error)status(error)};
  $("source").onclick=()=>{try{importSource()}catch(e){status(e.message)}};
  $("mask-auto").onclick=()=>{if(state.profile){state.mask=inferMask(state.profile,getNum("size"),$("material").value);state.maskExplicit=true;drawMask()}generateNow()};$("mask-clear").onclick=()=>{if(state.mask){state.mask.mask.fill(0);state.maskExplicit=true;drawMask();generateNow()}};
  function brush(mode){state.painting=mode;$("mask-paint").setAttribute("aria-pressed",String(mode==="paint"));$("mask-erase").setAttribute("aria-pressed",String(mode==="erase"))}
  $("mask-paint").onclick=()=>brush("paint");$("mask-erase").onclick=()=>brush("erase");
  $("generate").onclick=generateNow;
  function previewMode(mode){state.previewMode=mode;$("preview-single").setAttribute("aria-pressed",String(mode==="single"));$("preview-mixed").setAttribute("aria-pressed",String(mode==="mixed"));renderPreview()}
  $("preview-single").onclick=()=>previewMode("single");$("preview-mixed").onclick=()=>previewMode("mixed");$("preview-shuffle").onclick=()=>{state.previewSeed++;previewMode("mixed")};
  function filename(){const g=groups.find(g=>g.id===$("palette").value)||active();return safeName((g?.name||"texture")+"_"+$("material").value+"_"+(picked()?.engine??$("engine").value)+"_"+$("seed").value+"_"+(state.selected+1))+".png"}
  $("adopt").onclick=()=>{const tile=picked();if(!tile||projectClosed)return;const colors=palette(),name=filename();setSource(asImage(renderRgb(tile,colors)),name);dialog.close();setStatus("生成テクスチャを比較元画像に設定しました")};
  $("export").onclick=async()=>{const tile=picked();if(!tile)return;const c=canvasFromImage(asImage(renderRgb(tile,palette()))),blob=await new Promise(resolve=>c.toBlob(resolve,"image/png"));if(!blob)return;try{if(typeof saveGeneratedFile==="function"){const ok=await saveGeneratedFile(blob,filename(),"image/png");if(ok)status("PNGを保存しました")}else download(blob,filename())}catch(e){status(e.message)}};
  $("export-sheet").onclick=async()=>{if(!state.tiles.length)return;const c=canvasFromImage(asImage(composeSheet(state.tiles,palette()))),blob=await new Promise(resolve=>c.toBlob(resolve,"image/png"));if(!blob)return;const name=filename().replace(/_\d+\.png$/,"_set.png").replace(/_(legacy|relief|exemplar|hybrid)_/,$("engine").value==="compare"?"_compare_":"_$1_");try{if(typeof saveGeneratedFile==="function"){if(await saveGeneratedFile(blob,name,"image/png"))status("セット PNGを保存しました")}else download(blob,name)}catch(e){status(e.message)}};
  $("close").onclick=()=>dialog.close();dialog.addEventListener("close",()=>clearTimeout(state.timer));
  syncLearnedControls();$("light-settings").hidden=true;button.onclick=()=>{if(projectClosed){setStatus("プロジェクトを開いてください");return}setPalette();if(!state.refs.length&&source){$("size").value=clamp(source.data.width,8,$("engine").value==="learned"?32:MAX_SIZE);try{importSource()}catch(e){status(e.message)}}else renderTiles();dialog.showModal()};
  // Expose a read-only snapshot for deterministic tests and future editor integrations.
  return {getState:()=>({refCount:state.refs.length,paletteId:$("palette").value,options:options(),tiles:state.tiles.map(t=>({size:t.size,index:t.index,seed:t.seed,engine:t.engine,number:t.number,tones:Array.from(t.tones)})),selected:state.selected,mask:state.mask?Array.from(state.mask.mask):null})};
 }
 return {analyzeReferences,inferMask,normalizeOptions,generate,renderRgb,compose,composeSheet,polishClusters,mount};
});
