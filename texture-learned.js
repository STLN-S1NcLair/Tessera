/* Region-first, reference-conditioned stone texture synthesis.
 * Phase randomization, directional motifs, fixed-region palette allocation.
 * No template artwork or user images are bundled.
 */
(function(root,factory){
 if(typeof module==="object"&&module.exports)module.exports=factory();
 else root.TesseraLearnedGenerator=factory();
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const TAU=Math.PI*2,clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
 const instances=new Map();
 function instance(n){
  if(instances.has(n))return instances.get(n);
  const N=n*n,at=(x,y)=>((y%n+n)%n)*n+(x%n+n)%n,mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
  const assert=x=>{if(!x)throw Error("Invalid learned reference")};
function rng(seed){let z=seed>>>0;return()=>{z=(Math.imul(z,1664525)+1013904223)>>>0;return z/4294967296}}
const cos=Array.from({length:n},(_,k)=>Array.from({length:n},(_,x)=>Math.cos(TAU*k*x/n))),sin=Array.from({length:n},(_,k)=>Array.from({length:n},(_,x)=>Math.sin(TAU*k*x/n)));
function dft(real,imag=null,inverse=false){
 const a=new Float64Array(N),b=new Float64Array(N),outR=new Float64Array(N),outI=new Float64Array(N),sign=inverse?1:-1;
 for(let y=0;y<n;y++)for(let k=0;k<n;k++){let u=0,v=0;for(let x=0;x<n;x++){const j=y*n+x,c=cos[k][x],s=sign*sin[k][x],re=real[j],im=imag?imag[j]:0;u+=re*c-im*s;v+=re*s+im*c;}a[y*n+k]=u;b[y*n+k]=v}
 for(let k=0;k<n;k++)for(let x=0;x<n;x++){let u=0,v=0;for(let y=0;y<n;y++){const j=y*n+x,c=cos[k][y],s=sign*sin[k][y];u+=a[j]*c-b[j]*s;v+=a[j]*s+b[j]*c;}outR[k*n+x]=u/(inverse?N:1);outI[k*n+x]=v/(inverse?N:1);}
 return [outR,outI];
}
function exactScalar(v,counts){const idx=Array.from(v,(_,i)=>i).sort((a,b)=>v[a]-v[b]||a-b),q=new Uint8Array(N);let k=0;for(let t=0;t<3;t++)for(let j=0;j<counts[t];j++)q[idx[k++]]=t;return q}
function exactChannels(v,counts){
 const triples=[];for(let i=0;i<N;i++)for(let k=0;k<3;k++)triples.push([v[k][i],i,k]);triples.sort((a,b)=>b[0]-a[0]||a[1]-b[1]);
 const q=new Uint8Array(N).fill(255),left=counts.slice();for(const [_,i,k] of triples)if(q[i]===255&&left[k]>0){q[i]=k;left[k]--}
 // Improve assignment while preserving exact quotas.
 for(let pass=0;pass<2;pass++)for(let i=0;i<N;i++)for(let j=i+1;j<N;j++){const a=q[i],b=q[j];if(a!==b&&v[b][i]+v[a][j]>v[a][i]+v[b][j]+1e-9){q[i]=b;q[j]=a}}
 return q;
}
function phases(r){const re=new Float64Array(N),im=new Float64Array(N);for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=y*n+x,j=at(-x,-y);if(i>j)continue;const a=i===0?0:(i===j?(r()<.5?0:Math.PI):TAU*r());re[i]=re[j]=Math.cos(a);im[i]=Math.sin(a);im[j]=-Math.sin(a)}return [re,im]}
function spectrum(source,counts,seed,multi,iterations=22,initial=null){
 const r=rng(seed),src=multi?[0,1,2].map(k=>dft(source.map(v=>+(v===k)))):[dft(source)],weights=phases(r);let q;
 if(initial){const dest=multi?[0,1,2].map(k=>dft(Array.from(initial,v=>+(v===k)))):[dft(initial)];for(let i=1;i<N;i++){let ar=0,ai=0;for(let k=0;k<src.length;k++){const [a,b]=src[k],[c,d]=dest[k];ar+=c[i]*a[i]+d[i]*b[i];ai+=d[i]*a[i]-c[i]*b[i]}const mag=Math.hypot(ar,ai);if(mag>.0001){weights[0][i]=ar/mag;weights[1][i]=ai/mag}}}
 for(let step=0;step<iterations;step++){
  const fields=src.map(([re,im])=>{const ar=Float64Array.from(re,(v,i)=>v*weights[0][i]-im[i]*weights[1][i]),ai=Float64Array.from(im,(v,i)=>v*weights[0][i]+re[i]*weights[1][i]);return dft(ar,ai,true)[0]});
  q=multi?exactChannels(fields,counts):exactScalar(fields[0],counts);
  // Project back to common spectral phase, using all class cross-spectra
  // when multi-channel. Do not reuse the original phases.
  const dest=multi?[0,1,2].map(k=>dft(Array.from(q,v=>+(v===k)))):[dft(q)];
  for(let i=1;i<N;i++){let ar=0,ai=0;for(let k=0;k<src.length;k++){const [a,b]=src[k],[c,d]=dest[k];ar+=c[i]*a[i]+d[i]*b[i];ai+=d[i]*a[i]-c[i]*b[i]}const mag=Math.hypot(ar,ai);if(mag>.0001){weights[0][i]=ar/mag;weights[1][i]=ai/mag}}
 }
 return q;
}
const PAIRS=[[1,0],[0,1],[1,1],[-1,1],[2,0],[0,2],[2,2],[-2,2],[3,0],[0,3],[2,1],[-2,1],[1,2],[-1,2]];
function learn(src,mode){
 const specs=PAIRS.map(([x,y],i)=>({o:[[0,0],[x,y]],w:i<4?1.6:.55}));
 for(const [x,y] of PAIRS.slice(0,4))specs.push({o:[[0,0],[x,y],[2*x,2*y]],w:1.6});
 specs.push({o:[[0,0],[1,0],[0,1],[1,1]],w:mode==="grammar"?3.0:1.6});
 if(mode==="grammar"||mode==="long"||mode.startsWith("connected")){specs.push({o:[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1]],w:1.2},{o:[[0,0],[1,0],[0,1],[1,1],[0,2],[1,2]],w:1.2})}
 if(mode==="long"||mode.startsWith("connected")){for(const [x,y] of [[1,0],[0,1],[1,1],[-1,1]]){specs.push({o:[[0,0],[x,y],[2*x,2*y],[3*x,3*y]],w:2.3},{o:[[0,0],[x,y],[2*x,2*y],[3*x,3*y],[4*x,4*y]],w:1.7},{o:[[0,0],[4*x,4*y]],w:1.2},{o:[[0,0],[5*x,5*y]],w:.75});}specs.push({o:[[0,0],[1,0],[2,0],[3,0],[0,1],[1,1],[2,1],[3,1]],w:1.4},{o:[[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[0,2],[1,2],[2,2]],w:1.4})}
 if(mode.startsWith("connected")){
  // Explicit singleton accounting per shade and direction. Higher-order
  // patterns alone can match histograms while still leaving isolated dots.
  for(const [o,w,name] of [
   [[[0,0],[-1,0],[1,0]],12,"horizontal"],
   [[[0,0],[-1,0],[1,0],[0,-1],[0,1]],16,"cardinal"],
   [[[0,0],[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]],6,"all"]
  ]){const map=new Int16Array(3**o.length);for(let k=0;k<map.length;k++){const a=[];let v=k;for(let i=o.length-1;i>=0;i--){a[i]=v%3;v=Math.floor(v/3)}const same=a.slice(1).filter(x=>x===a[0]).length;map[k]=a[0]*3+Math.min(2,same)}specs.push({o,w,name,map})}
 }
 let pos=0;const templates=specs.map(({o,w,map,name})=>{const L=map?9:3**o.length,start=pos;pos+=L;
  const links=Array.from({length:N},(_,i)=>o.map(([dx,dy])=>at(i%n+dx,Math.floor(i/n)+dy))),
  back=Array.from({length:N},(_,i)=>o.map(([dx,dy])=>at(i%n-dx,Math.floor(i/n)-dy)));
  return {L,start,links,back,w,map,name}});
 const codes=(q,t,i)=>{let code=0;for(const k of t.links[i])code=code*3+q[k];return t.start+(t.map?t.map[code]:code)};
 const counts=q=>{const a=new Int16Array(pos);for(const t of templates)for(let i=0;i<N;i++)a[codes(q,t,i)]++;return a};
 const target=counts(src),weight=new Float32Array(pos);if(mode.startsWith("connected")){const reduction=Number(mode.slice(9)||20)/100;for(const t of templates.filter(x=>x.map))for(let k=0;k<3;k++){const a=t.start+3*k,cut=Math.round(target[a]*reduction);target[a]-=cut;target[a+2]+=cut;}}for(const t of templates)for(let i=t.start;i<t.start+t.L;i++)weight[i]=t.w/Math.max(3,target[i]+2);
 const error=q=>{const a=counts(q);return a.reduce((v,x,i)=>v+weight[i]*(x-target[i])**2,0)};
 return {templates,target,weight,counts,codes,error,pos};
}
function optimize(start,model,seed,steps=10000){
 const r=rng(seed),q=Uint8Array.from(start),observed=model.counts(q),d=new Int16Array(model.pos),touched=[],stamp=new Int32Array(model.pos);let epoch=0,energy=model.error(q),best=energy,bestQ=q.slice();
 const update=(k,v)=>{if(stamp[k]!==epoch){stamp[k]=epoch;d[k]=0;touched.push(k)}d[k]+=v};
 for(let step=0;step<steps;step++){
  const i=Math.floor(r()*N),j=step%3===0?Math.floor(r()*N):at(i%n+Math.floor(r()*9)-4,Math.floor(i/n)+Math.floor(r()*9)-4);if(q[i]===q[j])continue;
  epoch++;touched.length=0;
  const anchorSets=[];for(const t of model.templates){const aa=[...t.back[i],...t.back[j]].filter((k,p,l)=>l.indexOf(k)===p);anchorSets.push(aa);for(const a of aa)update(model.codes(q,t,a),-1)}
  const a=q[i],b=q[j];q[i]=b;q[j]=a;
  model.templates.forEach((t,k)=>{for(const a of anchorSets[k])update(model.codes(q,t,a),1)});
  let delta=0;for(const k of touched)if(d[k]){const old=observed[k]-model.target[k];delta+=model.weight[k]*(2*old*d[k]+d[k]*d[k])}
  const temperature=.12+7*(1-step/steps)**1.5;
  if(delta<=0||r()<Math.exp(-delta/temperature)){for(const k of touched)observed[k]+=d[k];energy+=delta;if(energy<best){best=energy;bestQ=q.slice()}}else{q[i]=a;q[j]=b}
 }
 return bestQ;
}
function cyclicMatch(a,b){let best=0;for(let dy=0;dy<n;dy++)for(let dx=0;dx<n;dx++){let same=0;for(let i=0;i<N;i++)same+=a[i]===b[at(i%n+dx,Math.floor(i/n)+dy)];best=Math.max(best,same/N)}return best}
function spectrumError(q,ref){
 const a=[0,1,2].map(k=>dft(Array.from(q,v=>+(v===k)))),b=[0,1,2].map(k=>dft(ref.map(v=>+(v===k))));let err=0,total=0;
 for(let k=1;k<N;k++)for(let c=0;c<3;c++){const x=Math.hypot(a[c][0][k],a[c][1][k]),y=Math.hypot(b[c][0][k],b[c][1][k]);err+=(x-y)**2;total+=y*y}
 return err/Math.max(1,total);
}
function feature(q,i){const x=i%n,y=Math.floor(i/n),m=q[i],get=(dx,dy)=>q[at(x+dx,y+dy)],nn=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>get(dx,dy));let same=0,core=0,near=[0,0,0];for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){if(!dx&&!dy)continue;const v=get(dx,dy),d=Math.hypot(dx,dy);if(d>2.3)continue;if(v===m)core+=1/(d*d);near[v]++}same=nn.filter(v=>v===m).length;return {m,nn,core,keys:["c"+same,"i"+Math.round(core/1.5),"near"+near.map(v=>Math.round(v/2)).join(":"),"n"+nn.join(""),"h"+nn[0]+nn[1],"v"+nn[2]+nn[3],"dr"+get(1,1)+get(-1,-1),"dl"+get(-1,1)+get(1,-1)]}}
function contextModel(ref,rank,K){
 const table=Array.from({length:3},()=>new Map),counts=new Int32Array(K),groups=[[],[],[]],rankClass=new Int8Array(K).fill(-1);
 for(let i=0;i<N;i++){const f=feature(ref,i),k=rank[i];if(k<0)throw Error("Invalid source rank");counts[k]++;if(rankClass[k]!==-1&&rankClass[k]!==f.m)throw Error("Inconsistent source rank classes");rankClass[k]=f.m;for(const key of f.keys){let h=table[f.m].get(key);if(!h)table[f.m].set(key,h=new Int32Array(K));h[k]++}}
 for(let k=0;k<K;k++)groups[rankClass[k]].push(k);
 return {table,counts,groups,rankClass};
}
function initialShade(mask,m,seed,method){
 const r=rng(seed),K=m.counts.length,cost=[],scores=Array.from({length:N},()=>new Float64Array(K).fill(-1e6)),features=mask.map((_,i)=>feature(mask,i));
 const core=features.map(f=>f.core),lo=[0,1,2].map(b=>Math.min(...core.filter((_,i)=>mask[i]===b))),hi=[0,1,2].map(b=>Math.max(...core.filter((_,i)=>mask[i]===b)));
 // Low-frequency seeded accent positions provide continuity but do not set
 // the region geometry. Adjacent gray classes are never recolored across.
 const side=Math.max(2,Math.ceil(n/2)),lattice=Array.from({length:side*side},()=>r()),patch=(i)=>{let x=(i%n)/2,y=Math.floor(i/n)/2,a=Math.floor(x),b=Math.floor(y),dx=x-a,dy=y-b;const get=(x,y)=>lattice[(y%side)*side+x%side];return (1-dy)*((1-dx)*get(a,b)+dx*get(a+1,b))+dy*((1-dx)*get(a,b+1)+dx*get(a+1,b+1))};
 for(let i=0;i<N;i++){
  const f=features[i],b=mask[i],g=m.groups[b],frac=clamp((f.core-lo[b])/Math.max(.1,hi[b]-lo[b])),context=m.table[b];
  for(const k of g){
   const rank=g.length===1?0:(g.indexOf(k)/(g.length-1)-.5)*2,central=(b===0?-rank:b===2?rank:0)*frac,coherent=rank*(patch(i)-.5);
   let p=0;for(const key of f.keys){const h=context.get(key);if(!h)continue;const total=h.reduce((a,v)=>a+v,0),prior=m.counts[k]/g.reduce((a,v)=>a+m.counts[v],0),w=total/(total+5);p+=w*Math.log((h[k]+2*prior)/(total+2)/prior)}
   const near=f.nn.reduce((a,v)=>a+v,0)/4;
   const middle=b===1?rank*(near-1):0;
   scores[i][k]=method==="center"?2.4*central+.50*coherent+.42*middle:method==="context"?p+.28*central+.25*coherent:method==="center-motif"?p+1.20*central+.55*coherent:p+.45*central+.30*coherent;
  }
 }
 const q=new Uint8Array(N).fill(255),left=Array.from(m.counts);
 for(let b=0;b<3;b++){
  const ids=Array.from(mask,(_,i)=>i).filter(i=>mask[i]===b),g=m.groups[b];
  if(g.length===1){for(const i of ids)q[i]=g[0];continue}
  if(g.length===2){const [a,c]=g;ids.sort((i,j)=>(scores[j][c]-scores[j][a])-(scores[i][c]-scores[i][a])||i-j);for(let i=0;i<ids.length;i++)q[ids[i]]=i<left[c]?c:a}
  else{const options=ids.flatMap(i=>g.map(k=>[scores[i][k],i,k])).sort((a,b)=>b[0]-a[0]);for(const [,i,k] of options)if(q[i]===255&&left[k]>0){q[i]=k;left[k]--}}
 }
 return {q,scores};
}
function colorMotifs(ref,K,reduction=0){
 const specs=[[ [0,0],[1,0] ],[[0,0],[0,1]],[[0,0],[1,1]],[[0,0],[-1,1]],[[0,0],[2,0]],[[0,0],[0,2]],[[0,0],[1,0],[2,0]],[[0,0],[0,1],[0,2]],[[0,0],[1,0],[0,1],[1,1]]];
 if(reduction>0){specs.push([[0,0],[-1,0],[1,0],[0,-1],[0,1]],[[0,0],[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]],[[0,0],[-1,0],[1,0]],[[0,0],[-1,-1],[1,1]],[[0,0],[-1,1],[1,-1]])}
 let pos=0;const ts=specs.map((o,j)=>{const aggregate=j>=9,size=aggregate?K*3:K**o.length,start=pos;pos+=size;return {o,size,start,aggregate,w:aggregate?(j===9?18:j===10?16:5):j<4?1.5:j===8?1.1:.8,links:Array.from({length:N},(_,i)=>o.map(([dx,dy])=>at(i%n+dx,Math.floor(i/n)+dy))),back:Array.from({length:N},(_,i)=>o.map(([dx,dy])=>at(i%n-dx,Math.floor(i/n)-dy)))}}),code=(q,t,i)=>{if(t.aggregate){const l=t.links[i],a=q[l[0]],same=l.slice(1).filter(j=>q[j]===a).length;return t.start+a*3+Math.min(2,same)}let c=0;for(const k of t.links[i])c=c*K+q[k];return t.start+c};
 const counts=q=>{const a=new Int16Array(pos);for(const t of ts)for(let i=0;i<N;i++)a[code(q,t,i)]++;return a};
 const target=counts(ref),w=new Float32Array(pos);if(reduction>0)for(const t of ts.filter(x=>x.aggregate))for(let k=0;k<K;k++){const a=t.start+k*3,cut=Math.round(target[a]*reduction);target[a]-=cut;target[a+1]+=cut;}for(const t of ts)for(let j=t.start;j<t.start+t.size;j++)w[j]=t.w/Math.max(2,target[j]+1);
 const err=q=>counts(q).reduce((s,v,i)=>s+w[i]*(v-target[i])**2,0);return {ts,code,counts,target,w,err,pos};
}
function optimizeShade(start,mask,model,scores,seed,method,steps=8500){
 const r=rng(seed),q=Uint8Array.from(start),observed=model.counts(q),d=new Int16Array(model.pos),mark=new Int32Array(model.pos),touched=[],ids=[0,1,2].map(b=>Array.from(mask,(_,i)=>i).filter(i=>mask[i]===b));let epoch=0,best=q.slice(),energy=model.err(q),bestE=energy;
 const weight=method==="center-motif"?.8:.42;
 const unary=(i,k)=>-weight*scores[i][k];for(let i=0;i<N;i++)energy+=unary(i,q[i]);bestE=energy;
 const add=(k,v)=>{if(mark[k]!==epoch){mark[k]=epoch;d[k]=0;touched.push(k)}d[k]+=v};
 for(let t=0;t<steps;t++){const i=Math.floor(r()*N),a=ids[mask[i]],j=a[Math.floor(r()*a.length)];if(q[i]===q[j])continue;epoch++;touched.length=0;
  const anchors=model.ts.map(x=>[...new Set([...x.back[i],...x.back[j]])]);model.ts.forEach((x,k)=>{for(const a of anchors[k])add(model.code(q,x,a),-1)});
  const x=q[i],y=q[j];q[i]=y;q[j]=x;model.ts.forEach((v,k)=>{for(const a of anchors[k])add(model.code(q,v,a),1)});
  let delta=unary(i,y)+unary(j,x)-unary(i,x)-unary(j,y);for(const k of touched)if(d[k])delta+=model.w[k]*(2*(observed[k]-model.target[k])*d[k]+d[k]*d[k]);
  const temp=.15+2.1*(1-t/steps);if(delta<=0||r()<Math.exp(-delta/temp)){for(const k of touched)observed[k]+=d[k];energy+=delta;if(energy<bestE){bestE=energy;best=q.slice()}}else{q[i]=x;q[j]=y}
 }return best;
}

 function sourceData(ref,p){
  const values=Array.from({length:N},(_,i)=>{
    const x=i%n,y=Math.floor(i/n),sx=Math.min(ref.w-1,Math.floor(x/n*ref.w)),sy=Math.min(ref.h-1,Math.floor(y/n*ref.h)),j=sy*ref.w+sx;
    return ref.valid[j]?((ref.gray||ref.norm)[j]):.5;
  });
  const sorted=values.slice().sort((a,b)=>a-b),levels=[...new Set(sorted.map(v=>Math.round(v*65535)))];
  if(levels.length===1)return {flat:true};
  // Keep exact pixel-art shade ranks when feasible; bin noisy/photo inputs.
  const exact=levels.length<=16,map=new Map(levels.map((v,i)=>[v,i])),K=Math.min(16,levels.length);
  const rank=values.map(v=>{const k=map.get(Math.round(v*65535));return exact?k:Math.min(K-1,Math.floor(k/levels.length*K))});
  // Multi-Otsu on shade bins, never split equal source shades.
  const hist=Array(K).fill(0),sums=Array(K).fill(0);values.forEach((v,i)=>{hist[rank[i]]++;sums[rank[i]]+=v});
  const count=[0],sum=[0];for(let k=0;k<K;k++){count.push(count.at(-1)+hist[k]);sum.push(sum.at(-1)+sums[k])}
  let cut1=0,cut2=K-2,best=-Infinity;
  if(K===2){cut1=0;cut2=0}else for(let a=1;a<K-1;a++)for(let b=a+1;b<K;b++){const m1=count[a],m2=count[b]-count[a],m3=count[K]-count[b];if(!m1||!m2||!m3)continue;const q=sum[a]**2/m1+(sum[b]-sum[a])**2/m2+(sum[K]-sum[b])**2/m3;if(q>best){best=q;cut1=a-1;cut2=b-1}}
  if(K>2&&best===-Infinity){cut1=Math.max(0,Math.floor(K/3)-1);cut2=Math.max(cut1+1,Math.floor(2*K/3)-1)}
  const classes=rank.map(v=>v<=cut1?0:v<=cut2?1:2);
  return {rank,classes,K,counts:[0,1,2].map(k=>classes.filter(v=>v===k).length)};
 }
 function run(profile,p,seed){
  const random=rng(seed+17),ref=profile.refs[Math.floor(random()*profile.refs.length)],data=sourceData(ref,p);
  if(data.flat)return {tones:new Float32Array(N).fill(.5),style:"flat",regions:new Uint8Array(N).fill(1)};
  let style=p.learnedStyle||"auto";
  if(style==="auto"){
   const flow=ref.flow,diagonal=flow==="up"||flow==="down";
   if(diagonal&&ref.tensorStrength>.40)style="grammar";
   else if(diagonal)style="motifs";
   else if(ref.dark<.20||data.K<=4)style="connected";
   else style="long";
  }
  const regionMode=style==="connected"?"connected42":style,shadeMode=style==="long"?"motif":"center-motif";
  const reduction=style==="grammar"?.46*clamp((p.cluster??.8)/.8):Math.max(0,((p.cluster??.8)-.8)*1.2);
  const stepsBase={long:24000,connected:23000,motifs:9500,grammar:13000}[style]||13000;
  const strength=clamp(p.patternStrength??.65),steps=Math.round(Math.min(30000,stepsBase*(.65+.54*strength)*Math.max(.75,n/16)));
  const model=learn(data.classes,regionMode);
  let region=spectrum(data.classes,data.counts,seed,true,n>24?10:22);
  region=optimize(region,model,seed+1,steps);
  if(cyclicMatch(region,data.classes)>.84){
    const candidate=spectrum(data.classes,data.counts,seed+2039,true,n>24?8:16);
    region=optimize(candidate,model,seed+2040,Math.round(steps*.65));
  }
  const shade=contextModel(data.classes,data.rank,data.K),motifs=colorMotifs(data.rank,data.K,reduction);
  const initial=initialShade(Array.from(region),shade,seed+777,shadeMode);
  const ranks=optimizeShade(initial.q,Array.from(region),motifs,initial.scores,seed+877,shadeMode,Math.round(Math.min(18000,8500*Math.max(.75,n/16)*(1+reduction))));
  const contrast=clamp(p.contrast??1,.65,1.45);
  const tones=Float32Array.from(ranks,k=>clamp(.5+(k/Math.max(1,data.K-1)-.5)*contrast));
  return {tones,style,regions:region,rankCounts:Array.from(shade.counts),ranks};
 }
 const api={run};instances.set(n,api);return api;
 }
 function synthesize(profile,p,seed){if(p.size<8||p.size>32)throw Error("領域・配色学習は8〜32pxに対応しています。");return instance(p.size).run(profile,p,seed).tones}
 function inspect(profile,p,seed){return instance(p.size).run(profile,p,seed)}
 return {synthesize,inspect};
});
