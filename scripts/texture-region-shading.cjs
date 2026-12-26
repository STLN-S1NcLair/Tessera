/* Shade the four accepted three-region structures without altering a single region pixel. */
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),R=require("./texture-region-experiment.cjs"),L=require("./texture-preference-lab.cjs");
const n=16,N=256,root=process.env.TESSERA_LAB_DIR,read=f=>JSON.parse(fs.readFileSync(path.join(root,f),"utf8")),write=(f,v)=>fs.writeFileSync(path.join(root,f),JSON.stringify(v)),at=(x,y)=>((y+n)%n)*n+(x+n)%n;
const rng=seed=>{let z=seed>>>0;return()=>{z=(Math.imul(z,1664525)+1013904223)>>>0;return z/4294967296}};
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
function rankImage(ref,pal){return Array.from({length:N},(_,i)=>pal.indexOf("#"+ref.data.slice(i*4,i*4+3).map(v=>v.toString(16).padStart(2,"0")).join("")))}
function rgb(rank,pal){const color=pal.map(h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)));return {width:n,height:n,data:Array.from(rank,k=>[...color[k],255]).flat()}}
function feature(q,i){const x=i%n,y=Math.floor(i/n),m=q[i],get=(dx,dy)=>q[at(x+dx,y+dy)],nn=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>get(dx,dy));let same=0,core=0,near=[0,0,0];for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){if(!dx&&!dy)continue;const v=get(dx,dy),d=Math.hypot(dx,dy);if(d>2.3)continue;if(v===m)core+=1/(d*d);near[v]++}same=nn.filter(v=>v===m).length;return {m,nn,core,keys:["c"+same,"i"+Math.round(core/1.5),"near"+near.map(v=>Math.round(v/2)).join(":"),"n"+nn.join(""),"h"+nn[0]+nn[1],"v"+nn[2]+nn[3],"dr"+get(1,1)+get(-1,-1),"dl"+get(-1,1)+get(1,-1)]}}
function contextModel(ref,rank,K){
 const table=Array.from({length:3},()=>new Map),counts=new Int32Array(K),groups=[[],[],[]],rankClass=new Int8Array(K).fill(-1);
 for(let i=0;i<N;i++){const f=feature(ref,i),k=rank[i];assert(k>=0);counts[k]++;if(rankClass[k]!==-1)assert.equal(rankClass[k],f.m);rankClass[k]=f.m;for(const key of f.keys){let h=table[f.m].get(key);if(!h)table[f.m].set(key,h=new Int32Array(K));h[k]++}}
 for(let k=0;k<K;k++)groups[rankClass[k]].push(k);
 return {table,counts,groups,rankClass};
}
function initialShade(mask,m,seed,method){
 const r=rng(seed),K=m.counts.length,cost=[],scores=Array.from({length:N},()=>new Float64Array(K).fill(-1e6)),features=mask.map((_,i)=>feature(mask,i));
 const core=features.map(f=>f.core),lo=[0,1,2].map(b=>Math.min(...core.filter((_,i)=>mask[i]===b))),hi=[0,1,2].map(b=>Math.max(...core.filter((_,i)=>mask[i]===b)));
 // Low-frequency seeded accent positions provide continuity but do not set
 // the region geometry. Adjacent gray classes are never recolored across.
 const lattice=Array.from({length:64},()=>r()),patch=(i)=>{let x=(i%n)/2,y=Math.floor(i/n)/2,a=Math.floor(x),b=Math.floor(y),dx=x-a,dy=y-b;const get=(x,y)=>lattice[(y%8)*8+x%8];return (1-dy)*((1-dx)*get(a,b)+dx*get(a+1,b))+dy*((1-dx)*get(a,b+1)+dx*get(a+1,b+1))};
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
async function main(){
 const catalog=read("catalog.json"),r8=read("round-8-regions.json"),r9=read("round-9-regions.json"),r10=read("round-10-regions.json");
 if(r10.status==="pending"){r10.status="voted";r10.votes=[{name:"stone",choice:"C",strength:"accepted-region"}];write("round-10-regions.json",r10)}
 const specs=[["deepslate",r9,"D"],["stone",r10,"C"],["andesite",r8,"D"],["tuff",r8,"B"]],methods=["center","context","motif","center-motif"],rows=[];
 for(const [name,round,label] of specs){
  const row=round.rows.find(r=>r.name===name),picked=row.candidates.find(c=>c.label===label),ref=catalog.find(r=>r.name===name),pal=L.palette(ref),ranks=rankImage(ref,pal),refClasses=R.segment(ref).labels,K=pal.length,m=contextModel(refClasses,ranks,K),motifs=colorMotifs(ranks,K),mask=picked.labels,candidates=[];
  for(const [index,method] of methods.entries()){
   let best=null;for(let trial=0;trial<5;trial++){const seed=5812+index*1201+trial*887,{q,scores}=initialShade(mask,m,seed,method),out=method.includes("motif")?optimizeShade(q,mask,motifs,scores,seed+100,method):q;
    assert.deepEqual(Array.from(out,k=>m.rankClass[k]),mask);assert.deepEqual(Array.from(m.counts),Array.from({length:K},(_,k)=>Array.from(out).filter(v=>v===k).length));
    const im=rgb(out,pal),score=motifs.err(out)+20*L.features(im).reduce((s,v,k)=>s+Math.abs(v-L.features(ref)[k]),0),c={method,seed,ranks:Array.from(out),im,score};if(!best||score<best.score)best=c;
   }candidates.push(best)
  }
  const order=[2,0,3,1];rows.push({name,sourceRound:round.round,sourceLabel:label,mask,palette:pal,ref,candidates:order.map((i,k)=>({...candidates[i],label:"ABCD"[k]}))});
  console.log(name,rows.at(-1).candidates.map(c=>[c.label,c.method,Math.round(c.score)]));
 }
 const {chromium}=require("playwright"),edge=path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe"),b=await chromium.launch(fs.existsSync(edge)?{executablePath:edge}:{});
 try{const p=await b.newPage(),png=await p.evaluate(rows=>{const c=document.createElement("canvas");c.width=1210;c.height=50+rows.length*205;const g=c.getContext("2d");g.fillStyle="#27292d";g.fillRect(0,0,c.width,c.height);g.imageSmoothingEnabled=false;g.fillStyle="#eee";g.font="bold 18px sans-serif";g.fillText("ROUND 11  |  SHADING ONLY - FIXED REGION GEOMETRY",16,24);["REFERENCE","A","B","C","D"].forEach((l,i)=>{g.font="bold 15px sans-serif";g.fillText(l,16+i*240,46)});
  rows.forEach((row,y)=>{const yy=58+y*205;g.fillStyle="#eee";g.font="bold 14px sans-serif";g.fillText(row.name.toUpperCase(),16,yy+11);for(let k=0;k<row.palette.length;k++){g.fillStyle=row.palette[k];g.fillRect(160+k*9,yy,9,12)};[{im:row.ref},...row.candidates].forEach(({im},x)=>{const t=document.createElement("canvas");t.width=t.height=16;t.getContext("2d").putImageData(new ImageData(Uint8ClampedArray.from(im.data),16,16),0,0);const xx=16+x*240;g.drawImage(t,xx,yy+18,80,80);for(let j=0;j<3;j++)for(let k=0;k<3;k++)g.drawImage(t,xx+84+k*48,yy+18+j*48,48,48)})});return c.toDataURL("image/png").split(",")[1]},rows);fs.writeFileSync(path.join(root,"round-11-shading.png"),Buffer.from(png,"base64"));}finally{await b.close()}
 write("round-11-shading.json",{round:11,status:"pending",rows});console.log("All 16 candidates preserve exact accepted region and original palette counts");
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={rankImage,contextModel,initialShade,colorMotifs,optimizeShade};
