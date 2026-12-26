/* Continuation of the three-class experiment: weak/rejected stone classes.
   No shaded texture generation: focus on directional arrangement. */
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),M=require("./texture-region-experiment.cjs");
const n=16,N=256,root=process.env.TESSERA_LAB_DIR,read=f=>JSON.parse(fs.readFileSync(path.join(root,f),"utf8")),write=(f,v)=>fs.writeFileSync(path.join(root,f),JSON.stringify(v)),at=(x,y)=>((y+n)%n)*n+(x+n)%n;
function rng(seed){let z=seed>>>0;return()=>{z=(Math.imul(z,1664525)+1013904223)>>>0;return z/4294967296}}
// Conditional raster grammar with Bayesian back-off across preceding columns
// and neighboring rows. Context statistics never retain the source position.
function directional(src,counts,seed){
 const r=rng(seed),contexts=[[[-1,0]],[[-1,0],[-2,0]],[[0,-1]],[[0,-1],[-1,-1]],[[0,-1],[1,-1]],[[-1,0],[0,-1]],[[-1,0],[0,-1],[1,-1]],[[-1,0],[-2,0],[0,-1]],[[-1,0],[-2,0],[0,-1],[-1,-1],[1,-1]],[[-1,0],[-2,0],[-3,0]],[[0,-1],[0,-2]]];
 const tables=contexts.map(o=>{let m=new Map;for(let i=0;i<N;i++){const x=i%n,y=Math.floor(i/n),k=o.map(([dx,dy])=>src[at(x+dx,y+dy)]).join("");if(!m.has(k))m.set(k,[0,0,0]);m.get(k)[src[i]]++}return m});
 const q=new Uint8Array(N).fill(255),left=counts.slice(),shiftX=Math.floor(r()*n),shiftY=Math.floor(r()*n);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const xx=(x+shiftX)%n,yy=(y+shiftY)%n,i=at(xx,yy),prob=counts.map(v=>Math.log((v+.4)/(N+1.2)));
  contexts.forEach((o,k)=>{const v=o.map(([dx,dy])=>q[at(xx+dx,yy+dy)]);if(v.includes(255))return;const h=tables[k].get(v.join(""));if(!h)return;const total=h.reduce((a,b)=>a+b,0),w=(.85+o.length*.3)*total/(total+6);for(let a=0;a<3;a++)prob[a]+=w*(Math.log((h[a]+1.2*counts[a]/N)/(total+1.2))-Math.log(counts[a]/N))});
  const weights=left.map((l,k)=>l?Math.exp(prob[k])*(l/Math.max(1,counts[k]))**.45:0),tot=weights.reduce((a,b)=>a+b,0);let sample=r()*tot,k=0;while(k<2&&(sample-=weights[k])>0)k++;if(!left[k])k=left.findIndex(x=>x>0);q[i]=k;left[k]--;
 }
 return q;
}
async function main(){
 const prev=read("round-8-regions.json");assert(prev.round===8);
 if(prev.status==="pending"){prev.status="voted";prev.votes=[{name:"deepslate",choice:"D",strength:"weak",comment:"x-leaning; disorder remains"},{name:"stone",choice:"none"},{name:"andesite",choice:"D",strength:"accepted-region"},{name:"tuff",choice:"B",strength:"accepted-region"}];write("round-8-regions.json",prev)}
 const rows=[],methods=["control","long-motifs","directional-grammar","alternating"];
 for(const row of prev.rows.filter(r=>["deepslate","stone"].includes(r.name))){
  const ref=row.reference,counts=row.counts,m=M.learn(ref,"motifs"),g=M.learn(ref,"grammar"),long=M.learn(ref,"long"),control=row.candidates.find(c=>c.label===(row.name==="deepslate"?"D":"B"));
  const assess=q=>{let similarity=M.cyclicMatch(q,ref),spectral=M.spectrumError(q,ref),local=m.error(q),fine=g.error(q),range=long.error(q);return {similarity,spectral,local,fine,range,score:local+fine*.25+range*.34+spectral*240+Math.max(0,similarity-.71)*2400}};
  const candidates=[];
  for(const [index,method] of methods.entries()){
   let best=null;for(let trial=0;trial<(method==="control"?1:7);trial++){
    const seed=10090+index*319+trial*1009;
    let q;
    if(method==="control")q=Uint8Array.from(control.labels);
    else if(method==="long-motifs"){const initial=M.spectrum(ref,counts,seed,true,30);q=M.optimize(initial,long,seed+1,24000)}
    else if(method==="directional-grammar"){const initial=directional(ref,counts,seed);q=M.optimize(initial,long,seed+1,18000)}
    else {const initial=M.spectrum(ref,counts,seed,true,24);let a=M.optimize(initial,long,seed+1,14000);a=M.spectrum(ref,counts,seed+2,true,4,a);q=M.optimize(a,long,seed+3,22000)}
    const a=assess(q),c={method,seed,labels:Array.from(q),...a};assert.deepEqual([0,1,2].map(k=>c.labels.filter(x=>x===k).length),counts);
    if(!best||c.score<best.score)best=c;
   }candidates.push(best)
  }
  // Blind labels, including the unchanged preceding candidate.
  const order=[2,0,3,1];rows.push({...row,candidates:order.map((j,i)=>({...candidates[j],label:"ABCD"[i]}))});console.log(row.name,rows.at(-1).candidates.map(c=>[c.label,c.method,Math.round(c.score),c.similarity.toFixed(2)]))
 }
 const {chromium}=require("playwright"),edge=path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe"),b=await chromium.launch(fs.existsSync(edge)?{executablePath:edge}:{});
 try{const page=await b.newPage(),png=await page.evaluate(rows=>{const c=document.createElement("canvas");c.width=1210;c.height=48+rows.length*242;const g=c.getContext("2d");g.fillStyle="#27292d";g.fillRect(0,0,c.width,c.height);g.imageSmoothingEnabled=false;g.fillStyle="#eee";g.font="bold 18px sans-serif";g.fillText("ROUND 9  |  DIRECTIONAL REGION REFINEMENT",16,24);["REFERENCE","A","B","C","D"].forEach((l,i)=>{g.font="bold 15px sans-serif";g.fillText(l,16+i*240,46)});
 rows.forEach((row,y)=>{const yy=58+y*242;g.fillStyle="#eee";g.font="bold 14px sans-serif";g.fillText(row.name.toUpperCase(),16,yy+11);[{labels:row.reference},...row.candidates].forEach(({labels},x)=>{const t=document.createElement("canvas");t.width=t.height=16;let p=t.getContext("2d");labels.forEach((bit,i)=>{p.fillStyle=["#171717","#828282","#ffffff"][bit];p.fillRect(i%16,Math.floor(i/16),1,1)});const xx=16+x*240;g.drawImage(t,xx,yy+18,80,80);for(let j=0;j<3;j++)for(let k=0;k<3;k++)g.drawImage(t,xx+84+k*48,yy+18+j*48,48,48)})});return c.toDataURL("image/png").split(",")[1]},rows);fs.writeFileSync(path.join(root,"round-9-regions.png"),Buffer.from(png,"base64"));}finally{await b.close()}
 write("round-9-regions.json",{round:9,status:"pending",rows});console.log(path.join(root,"round-9-regions.png"));
}
main().catch(e=>{console.error(e);process.exitCode=1});
