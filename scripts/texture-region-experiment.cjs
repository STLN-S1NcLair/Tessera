/* Experimental three-class stone region synthesis. No shaded textures are generated.
   Phase randomization preserves periodic directional statistics without copying coordinates.
   Local ordered motifs are learned as distributions, not as source patches. */
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const T=require("../texture-generator.js");
const n=16,N=n*n,TAU=Math.PI*2,root=process.env.TESSERA_LAB_DIR;
if(!root)throw Error("Set TESSERA_LAB_DIR to your local lab directory");
const read=f=>JSON.parse(fs.readFileSync(path.join(root,f),"utf8")),write=(f,v)=>fs.writeFileSync(path.join(root,f),JSON.stringify(v));
const at=(x,y)=>((y+n)%n)*n+(x+n)%n,mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
function rng(seed){let z=seed>>>0;return()=>{z=(Math.imul(z,1664525)+1013904223)>>>0;return z/4294967296}}
const cos=Array.from({length:n},(_,k)=>Array.from({length:n},(_,x)=>Math.cos(TAU*k*x/n))),sin=Array.from({length:n},(_,k)=>Array.from({length:n},(_,x)=>Math.sin(TAU*k*x/n)));
function dft(real,imag=null,inverse=false){
 const a=new Float64Array(N),b=new Float64Array(N),outR=new Float64Array(N),outI=new Float64Array(N),sign=inverse?1:-1;
 for(let y=0;y<n;y++)for(let k=0;k<n;k++){let u=0,v=0;for(let x=0;x<n;x++){const j=y*n+x,c=cos[k][x],s=sign*sin[k][x],re=real[j],im=imag?imag[j]:0;u+=re*c-im*s;v+=re*s+im*c;}a[y*n+k]=u;b[y*n+k]=v}
 for(let k=0;k<n;k++)for(let x=0;x<n;x++){let u=0,v=0;for(let y=0;y<n;y++){const j=y*n+x,c=cos[k][y],s=sign*sin[k][y];u+=a[j]*c-b[j]*s;v+=a[j]*s+b[j]*c;}outR[k*n+x]=u/(inverse?N:1);outI[k*n+x]=v/(inverse?N:1);}
 return [outR,outI];
}
function segment(ref){
 const p=T.analyzeReferences([ref]).refs[0],values=Array.from(p.norm).sort((a,b)=>a-b),sum=[0];for(const v of values)sum.push(sum.at(-1)+v);let best=-Infinity,cuts=[.33,.66];
 for(let i=1;i<N-1;i++)if(values[i]!==values[i-1])for(let j=i+1;j<N;j++)if(values[j]!==values[j-1]&&Math.min(i,j-i,N-j)>1){const q=sum[i]**2/i+(sum[j]-sum[i])**2/(j-i)+(sum[N]-sum[j])**2/(N-j);if(q>best){best=q;cuts=[(values[i-1]+values[i])/2,(values[j-1]+values[j])/2]}}
 const classify=v=>cuts.reduce((k,t)=>k+Number(v>=t),0),labels=Array.from(p.norm,classify);return {cuts,labels,counts:[0,1,2].map(k=>labels.filter(x=>x===k).length)};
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
async function main(){
 const previous=read("state.json"),refRows=previous.rounds.find(r=>r.id===7).samples;
 const methods=["scalar-spectrum","class-spectrum","spectrum-motifs","spectrum-grammar"],shuffle=rng(8*192+2026);
 for(let i=methods.length-1;i>0;i--){let j=Math.floor(shuffle()*(i+1));[methods[i],methods[j]]=[methods[j],methods[i]]}
 const rows=[];for(const row of refRows){
  const {labels,counts,cuts}=segment(row.ref),motifs=learn(labels,"motifs"),grammar=learn(labels,"grammar"),candidates=[];
  for(const [j,method] of methods.entries()){
   let best=null;for(let trial=0;trial<5;trial++){
    const seed=3821+j*73+trial*1009,initial=spectrum(labels,counts,seed,method!=="scalar-spectrum",method==="scalar-spectrum"?24:22);
    const q=method==="spectrum-motifs"?optimize(initial,motifs,seed+1,9500):method==="spectrum-grammar"?optimize(initial,grammar,seed+1,13000):initial;
    const similarity=cyclicMatch(q,labels),spectral=spectrumError(q,labels),local=motifs.error(q),fine=grammar.error(q);
    // Select on relative arrangement, not hue. Penalize exact or near-copy
    // translations; all counts must remain identical to source.
    const score=local+fine*.25+spectral*180+Math.max(0,similarity-.72)*2000;
    const c={label:"ABCD"[j],method,seed,labels:Array.from(q),similarity,spectral,local,fine,score};
    assert.deepEqual([0,1,2].map(k=>c.labels.filter(x=>x===k).length),counts);if(!best||score<best.score)best=c;
   }candidates.push(best);
  }
  rows.push({name:row.ref.name,cuts,counts,reference:labels,candidates});console.log(row.ref.name,candidates.map(c=>[c.label,c.method,Math.round(c.score),c.similarity.toFixed(2)]));
 }
 const {chromium}=require("playwright"),edge=path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe"),b=await chromium.launch(fs.existsSync(edge)?{executablePath:edge}:{});try{const page=await b.newPage(),png=await page.evaluate(rows=>{
  const c=document.createElement("canvas");c.width=1210;c.height=50+rows.length*205;const g=c.getContext("2d");g.fillStyle="#27292d";g.fillRect(0,0,c.width,c.height);g.imageSmoothingEnabled=false;g.fillStyle="#eee";g.font="bold 18px sans-serif";g.fillText("ROUND 8  |  THREE REGION GEOMETRY ONLY",16,24);["REFERENCE","A","B","C","D"].forEach((l,i)=>{g.font="bold 15px sans-serif";g.fillText(l,16+i*240,46)});
  rows.forEach((row,y)=>{const yy=58+y*205;g.fillStyle="#eee";g.font="bold 14px sans-serif";g.fillText(row.name.toUpperCase(),16,yy+11);[{labels:row.reference},...row.candidates].forEach(({labels},x)=>{const xx=16+x*240,t=document.createElement("canvas");t.width=t.height=16;let p=t.getContext("2d");labels.forEach((bit,i)=>{p.fillStyle=["#171717","#828282","#ffffff"][bit];p.fillRect(i%16,Math.floor(i/16),1,1)});g.drawImage(t,xx,yy+18,80,80);for(let j=0;j<3;j++)for(let k=0;k<3;k++)g.drawImage(t,xx+84+k*48,yy+18+j*48,48,48)})});
  return c.toDataURL("image/png").split(",")[1]},rows);fs.writeFileSync(path.join(root,"round-8-regions.png"),Buffer.from(png,"base64"));}finally{await b.close()}
 write("round-8-regions.json",{round:8,status:"pending",methods,rows});console.log(path.join(root,"round-8-regions.png"));
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});module.exports={segment,spectrum,learn,optimize,cyclicMatch,spectrumError};
