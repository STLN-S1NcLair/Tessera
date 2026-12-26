/* Single-material refinement: isolated points in ordinary stone. */
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),M=require("./texture-region-experiment.cjs"),root=process.env.TESSERA_LAB_DIR;
const read=f=>JSON.parse(fs.readFileSync(path.join(root,f),"utf8")),write=(f,v)=>fs.writeFileSync(path.join(root,f),JSON.stringify(v)),at=(x,y)=>((y+16)%16)*16+(x+16)%16;
function isolated(q){const a=[0,0,0],h=[0,0,0];for(let i=0;i<256;i++){let x=i%16,y=i>>4,k=q[i],nn=[q[at(x-1,y)],q[at(x+1,y)],q[at(x,y-1)],q[at(x,y+1)]];if(!nn.includes(k))a[k]++;if(!nn.slice(0,2).includes(k))h[k]++}return {a,h,total:a.reduce((x,y)=>x+y,0),horizontal:h.reduce((x,y)=>x+y,0)}}
async function main(){
 const prev=read("round-9-regions.json");if(prev.status==="pending"){prev.status="voted";prev.votes=[{name:"deepslate",choice:"D",strength:"accepted-region"},{name:"stone",choice:"none",comment:"slightly too many isolated pixels"}];write("round-9-regions.json",prev)}
 const row=prev.rows.find(r=>r.name==="stone"),ref=row.reference,counts=row.counts,m=M.learn(ref,"motifs"),g=M.learn(ref,"grammar"),target=isolated(ref),candidates=[];
 for(const [k,reduction] of [0,12,28,42].entries()){
  let best=null;const model=M.learn(ref,"connected"+(reduction||12));for(let j=0;j<(reduction?5:1);j++){
   const seed=12312+k*331+j*1009,initial=Uint8Array.from(row.candidates[j%4].labels),q=reduction?M.optimize(initial,model,seed,23000):Uint8Array.from(row.candidates.find(c=>c.label==="B").labels);
   assert.deepEqual([0,1,2].map(k=>Array.from(q).filter(x=>x===k).length),counts);
   const stat=isolated(q),similarity=M.cyclicMatch(q,ref),local=m.error(q),fine=g.error(q),spectral=M.spectrumError(q,ref);
   const expected=target.total*(1-reduction/100),expectedH=target.horizontal*(1-reduction/100);
   const score=local+fine*.25+spectral*200+4*(stat.total-expected)**2+1.6*(stat.horizontal-expectedH)**2+Math.max(0,similarity-.71)*2000;
   const c={reduction,seed,labels:Array.from(q),stat,score,similarity,local,fine,spectral};if(!best||score<best.score)best=c;
  }candidates.push(best)
 }
 const order=[2,0,3,1],choices=order.map((i,k)=>({...candidates[i],label:"ABCD"[k]}));console.log("ref",target,choices.map(c=>({label:c.label,reduction:c.reduction,stat:c.stat,score:c.score})));
 const {chromium}=require("playwright"),edge=path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe"),b=await chromium.launch(fs.existsSync(edge)?{executablePath:edge}:{});try{
  const p=await b.newPage(),png=await p.evaluate(({ref,choices})=>{const c=document.createElement("canvas");c.width=1210;c.height=252;const g=c.getContext("2d");g.fillStyle="#27292d";g.fillRect(0,0,c.width,c.height);g.imageSmoothingEnabled=false;g.fillStyle="#eee";g.font="bold 18px sans-serif";g.fillText("ROUND 10  |  STONE: CONNECTED REGIONS",16,24);["REFERENCE","A","B","C","D"].forEach((l,i)=>{g.font="bold 15px sans-serif";g.fillText(l,16+i*240,46)});
   [{labels:ref},...choices].forEach(({labels},x)=>{const t=document.createElement("canvas");t.width=t.height=16;let p=t.getContext("2d");labels.forEach((bit,i)=>{p.fillStyle=["#171717","#828282","#ffffff"][bit];p.fillRect(i%16,Math.floor(i/16),1,1)});const xx=16+x*240,yy=60;g.drawImage(t,xx,yy,80,80);for(let j=0;j<3;j++)for(let k=0;k<3;k++)g.drawImage(t,xx+84+k*48,yy+j*48,48,48)});return c.toDataURL("image/png").split(",")[1]}, {ref,choices});fs.writeFileSync(path.join(root,"round-10-regions.png"),Buffer.from(png,"base64"));
 }finally{await b.close()}
 write("round-10-regions.json",{round:10,status:"pending",rows:[{...row,candidates:choices}]});
}
main().catch(e=>{console.error(e);process.exitCode=1});
