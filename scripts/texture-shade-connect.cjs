/* Shade-only isolated-pixel refinement for andesite and tuff. */
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),R=require("./texture-region-experiment.cjs"),S=require("./texture-region-shading.cjs"),L=require("./texture-preference-lab.cjs"),root=process.env.TESSERA_LAB_DIR;
const read=f=>JSON.parse(fs.readFileSync(path.join(root,f),"utf8")),write=(f,v)=>fs.writeFileSync(path.join(root,f),JSON.stringify(v)),at=(x,y)=>((y+16)%16)*16+(x+16)%16;
function isolated(q){let a=0,b=0;for(let i=0;i<256;i++){let x=i%16,y=i>>4,k=q[i],nn=[q[at(x-1,y)],q[at(x+1,y)],q[at(x,y-1)],q[at(x,y+1)]];if(!nn.includes(k)){a++;if(![q[at(x-1,y-1)],q[at(x+1,y-1)],q[at(x-1,y+1)],q[at(x+1,y+1)]].includes(k))b++}}return [a,b]}
function rgb(rank,pal){const color=pal.map(h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)));return {width:16,height:16,data:Array.from(rank,k=>[...color[k],255]).flat()}}
async function main(){
 const prev=read("round-11-shading.json");if(prev.status==="pending"){prev.status="voted";prev.votes=[{name:"deepslate",choice:"A"},{name:"stone",choice:"C"},{name:"andesite",choice:"none"},{name:"tuff",choice:"none",comment:"both lower stones still too many isolated color dots"}];write("round-11-shading.json",prev)}
 const rows=[];for(const row of prev.rows.slice(2)){
  const ref=S.rankImage(row.ref,row.palette),mask=row.mask,classes=R.segment(row.ref).labels,m=S.contextModel(classes,ref,row.palette.length),model=S.colorMotifs(ref,row.palette.length),base=isolated(ref),min=isolated(mask),candidates=[];
  for(const [k,red] of [0,.18,.32,.46].entries()){
   let best=null;const phenotype=S.colorMotifs(ref,row.palette.length,red||.18);
   for(let j=0;j<(red?8:1);j++){
    const seed=18000+k*127+j*901,previous=row.candidates[j%4],{scores}=S.initialShade(mask,m,seed,"center-motif");
    const q=red?S.optimizeShade(previous.ranks,mask,phenotype,scores,seed+1,"center-motif",18000):Uint8Array.from(row.candidates.find(c=>c.label==="C").ranks);
    assert.deepEqual(Array.from(q,k=>m.rankClass[k]),mask);assert.deepEqual(Array.from(m.counts),Array.from({length:m.counts.length},(_,k)=>Array.from(q).filter(v=>v===k).length));
    const im=rgb(q,row.palette),iso=isolated(q),expect=[Math.max(min[0],base[0]*(1-red)),Math.max(min[1],base[1]*(1-red))],fine=L.features(im),reference=L.features(row.ref);
    const score=model.err(q)+.64*(iso[0]-expect[0])**2+1.6*(iso[1]-expect[1])**2+100*Math.max(0,fine[11]-reference[11]-.05),c={reduction:red,seed,ranks:Array.from(q),im,score,isolated:iso};
    if(!best||score<best.score)best=c;
   }candidates.push(best)
  }
  const order=[2,0,3,1];rows.push({...row,candidates:order.map((i,k)=>({...candidates[i],label:"ABCD"[k]}))});console.log(row.name,"reference",base,"minimum",min,rows.at(-1).candidates.map(c=>[c.label,c.reduction,c.isolated,Math.round(c.score)]));
 }
 const {chromium}=require("playwright"),edge=path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe"),b=await chromium.launch(fs.existsSync(edge)?{executablePath:edge}:{});
 try{const p=await b.newPage(),png=await p.evaluate(rows=>{const c=document.createElement("canvas");c.width=1210;c.height=50+rows.length*205;const g=c.getContext("2d");g.fillStyle="#27292d";g.fillRect(0,0,c.width,c.height);g.imageSmoothingEnabled=false;g.fillStyle="#eee";g.font="bold 18px sans-serif";g.fillText("ROUND 12  |  CONNECTED SHADE CLUSTERS",16,24);["REFERENCE","A","B","C","D"].forEach((l,i)=>{g.font="bold 15px sans-serif";g.fillText(l,16+i*240,46)});
 rows.forEach((row,y)=>{const yy=58+y*205;g.fillStyle="#eee";g.font="bold 14px sans-serif";g.fillText(row.name.toUpperCase(),16,yy+11);for(let k=0;k<row.palette.length;k++){g.fillStyle=row.palette[k];g.fillRect(160+k*9,yy,9,12)};[{im:row.ref},...row.candidates].forEach(({im},x)=>{const t=document.createElement("canvas");t.width=t.height=16;t.getContext("2d").putImageData(new ImageData(Uint8ClampedArray.from(im.data),16,16),0,0);const xx=16+x*240;g.drawImage(t,xx,yy+18,80,80);for(let j=0;j<3;j++)for(let k=0;k<3;k++)g.drawImage(t,xx+84+k*48,yy+18+j*48,48,48)})});return c.toDataURL("image/png").split(",")[1]},rows);fs.writeFileSync(path.join(root,"round-12-shading.png"),Buffer.from(png,"base64"));}finally{await b.close()}
 write("round-12-shading.json",{round:12,status:"pending",rows});console.log("All eight candidates preserve the selected region and per-color counts.");
}
main().catch(e=>{console.error(e);process.exitCode=1});
