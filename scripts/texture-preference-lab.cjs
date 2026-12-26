/* Local texture preference lab. No Minecraft artwork stored in repository.
 * Commands: catalog (from JSON base64 assets), round <category> <reference>,
 * vote <round> <A-D|none>. State is outside the repo. Requires Playwright.
 */
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),assert=require("node:assert/strict");
const T=require("../texture-generator.js");
const root=process.env.TESSERA_LAB_DIR||path.join(os.tmpdir(),"Tessera-preference-lab");
const file=n=>path.join(root,n),read=n=>JSON.parse(fs.readFileSync(file(n),"utf8").replace(/^\uFEFF/,"")),write=(n,x)=>fs.writeFileSync(file(n),JSON.stringify(x));
const n=16, N=256, engines=["legacy","relief","exemplar","hybrid"];
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const lum=(r,g,b)=>.2126*r+.7152*g+.0722*b;
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
function rng(seed){let x=seed>>>0;return()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296}}
function category(name){
 if(/_planks$/.test(name))return "planks";
 if(/^(stripped_).+_(log|stem)$/.test(name))return "stripped";
 if(/^(?!stripped_).+_(log|stem)$/.test(name)&&!/(campfire|mushroom)/.test(name))return "bark";
 if(/^(stone|cobblestone|granite|andesite|diorite|tuff|calcite|deepslate|cobbled_deepslate|smooth_basalt|basalt_side|blackstone|end_stone|dripstone_block|netherrack|sandstone|red_sandstone|obsidian|bedrock|prismarine)$/.test(name))return "stone";
 if(/^(?!chiseled_).*(bricks|tiles)$/.test(name)&&!/(cracked|mossy|prismarine|resin)/.test(name))return "masonry";
 if(/^(iron_block|gold_block|copper_block|netherite_block|exposed_copper|weathered_copper|oxidized_copper|cut_copper|exposed_cut_copper|weathered_cut_copper|oxidized_cut_copper)$/.test(name))return "metal";
 return null;
}
function palette(im){return [...new Set(Array.from({length:N},(_,i)=>"#"+im.data.slice(4*i,4*i+3).map(v=>v.toString(16).padStart(2,"0")).join("")))].sort((a,b)=>{let f=s=>lum(...[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)));return f(a)-f(b)||a.localeCompare(b)})}
function rgba(im){return {width:n,height:n,data:Array.from(im.data)}}
function features(im){
 const key=Array.from({length:N},(_,i)=>im.data.slice(i*4,i*4+3).join(",")),raw=Array.from({length:N},(_,i)=>lum(...im.data.slice(i*4,i*4+3)));
 const min=Math.min(...raw),max=Math.max(...raw),v=raw.map(x=>(x-min)/Math.max(1,max-min)),at=(x,y)=>v[((y+n)%n)*n+(x+n)%n],diff=(dx,dy)=>mean(v.map((z,i)=>Math.abs(z-at(i%n+dx,(i/n)|0+dy))));
 // Explicit parentheses: offsets wrap in both axes; edge metric separately tests repeat.
 const d=(dx,dy)=>mean(v.map((z,i)=>Math.abs(z-at(i%n+dx,Math.floor(i/n)+dy))));
 const x=d(1,0),y=d(0,1),d2=(d(2,0)+d(0,2))/2,d4=(d(4,0)+d(0,4))/2;
 const seen=new Set(),sizes=[];for(let i=0;i<N;i++){if(seen.has(i))continue;let q=[i];seen.add(i);for(let j=0;j<q.length;j++){let z=q[j],xx=z%n,yy=Math.floor(z/n);for(const k of [yy*n+(xx+1)%n,yy*n+(xx+n-1)%n,((yy+1)%n)*n+xx,((yy+n-1)%n)*n+xx]){if(key[k]===key[i]&&!seen.has(k)){seen.add(k);q.push(k)}}}sizes.push(q.length)}
 const rows=Array.from({length:n},(_,i)=>mean(v.slice(i*n,i*n+n))),cols=Array.from({length:n},(_,i)=>mean(v.filter((_,j)=>j%n===i))),sd=a=>Math.sqrt(mean(a.map(x=>(x-mean(a))**2)));
 const boundary=(mean(Array.from({length:n},(_,i)=>Math.abs(at(0,i)-at(n-1,i))))+mean(Array.from({length:n},(_,i)=>Math.abs(at(i,0)-at(i,n-1)))))/2;
 return [x,y,d(1,1),d(1,-1),d2,d4,sd(rows),sd(cols),sd(v),sizes.filter(s=>s===1).length/N,sizes.filter(s=>s>=2&&s<=6).reduce((a,b)=>a+b,0)/N,sizes.filter(s=>s>12).reduce((a,b)=>a+b,0)/N,Math.max(...sizes)/N,boundary,Math.abs(x-y),new Set(key).size/N];
}
function degrade(im,type,seed){const r=rng(seed),p=palette(im),base=rgba(im),out=base.data.slice(),pick=(x,y)=>base.data.slice((((y+n)%n)*n+(x+n)%n)*4,(((y+n)%n)*n+(x+n)%n)*4+4);
 if(type==="shuffle"){for(let i=N-1;i>0;i--){let j=Math.floor(r()*(i+1));for(let k=0;k<4;k++){let a=out[i*4+k];out[i*4+k]=out[j*4+k];out[j*4+k]=a}}}
 else for(let i=0;i<N;i++){let x=i%n,y=Math.floor(i/n),rgb=pick(x,y);if(type==="blob")rgb=pick(Math.floor(x/3)*3,Math.floor(y/3)*3);else if(type==="noise"&&r()<.25)rgb=pick(Math.floor(r()*n),Math.floor(r()*n));else if(type==="flatten"){let index=p.indexOf("#"+rgb.slice(0,3).map(v=>v.toString(16).padStart(2,"0")).join(""));let h=p[Math.round(Math.round(index/Math.max(1,p.length-1)*2)/2*(p.length-1))];rgb=[1,3,5].map(j=>parseInt(h.slice(j,j+2),16)).concat(255)}out.splice(i*4,4,...rgb);}
 return {width:n,height:n,data:out};
}
function plankPenalty(im,ref){
 const a=T.analyzeReferences([im]),b=T.analyzeReferences([ref]);
 const face=e=>{const p=T.analyzeReferences([e]).refs[0],skip=new Set(p.lineRows);let xs=[],ys=[];for(let y=0;y<n;y++)for(let x=0;x<n;x++){if(skip.has(y))continue;let i=y*n+x;if(x<n-1)xs.push(Math.abs(p.norm[i]-p.norm[i+1]));if(y<n-1&&!skip.has(y+1))ys.push(Math.abs(p.norm[i]-p.norm[i+n]));}return [mean(xs),mean(ys)]};
 const af=face(im),bf=face(ref);return 8*Math.abs(a.naturalJoints-b.naturalJoints)+4*Math.abs(a.naturalPlanks-b.naturalPlanks)+14*Math.abs(a.along/a.across-b.along/b.across)+20*(Math.abs(af[0]-bf[0])+Math.abs(af[1]-bf[1]));
}
const distance=(a,b)=>a.map((x,i)=>Math.abs(x-b[i]));
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
function fit(pairs,scales){const w=scales.map(()=>0);for(let step=0;step<300;step++){const g=w.map(x=>.08*x);for(const p of pairs){const z=p.bad.map((x,i)=>(x-p.good[i])/scales[i]),v=clamp(dot(w,z),-40,40),f=p.weight/(1+Math.exp(v));z.forEach((x,i)=>{g[i]-=f*x})}w.forEach((x,i)=>w[i]-=.12*g[i]/Math.max(1,pairs.length));}return w}
function score(f,ref,w,s){return -dot(w,distance(f,ref).map((x,i)=>x/s[i]))}
async function browser(){const {chromium}=require("playwright"),edge=path.join(process.env["ProgramFiles(x86)"]||"C:\\Program Files (x86)","Microsoft","Edge","Application","msedge.exe");return chromium.launch(fs.existsSync(edge)?{executablePath:edge}:{})}
async function catalog(source){
 const raws=JSON.parse(fs.readFileSync(source,"utf8").replace(/^\uFEFF/,"")),b=await browser();try{const page=await b.newPage(),filtered=raws.filter(x=>category(x.name)),decoded=await page.evaluate(async a=>{const result=[];for(const v of a){const im=new Image();im.src="data:image/png;base64,"+v.png;try{await im.decode()}catch{continue}if(im.width!==16||im.height!==16)continue;let c=document.createElement("canvas");c.width=c.height=16;let g=c.getContext("2d");g.drawImage(im,0,0);let d=Array.from(g.getImageData(0,0,16,16).data);if(d.some((x,i)=>i%4===3&&x!==255))continue;result.push({name:v.name,width:16,height:16,data:d})}return result},filtered);
 const entries=decoded.map(x=>({...x,category:category(x.name),f:features(x)}));write("catalog.json",entries);let counts={};for(const e of entries)counts[e.category]=(counts[e.category]||0)+1;console.log(JSON.stringify({examined:raws.length,usable:entries.length,counts}));}finally{await b.close()}
}
function family(e){return e.name.replace(/^(stripped_|polished_|cut_|exposed_|weathered_|oxidized_)/,"").replace(/_(planks|log|stem|block)$/,"")}
function model(catalog,cat,votes){
 const group=catalog.filter(x=>x.category===cat);if(group.length<4)throw Error("Not enough same-material examples");
 // Holdout entire source family; no model fitting against the heldout reference.
 const families=[...new Set(group.map(family))].sort(),hold=families.filter((_,i)=>i%4===3),train=group.filter(x=>!hold.includes(family(x))),test=group.filter(x=>hold.includes(family(x)));
 const scale=train[0].f.map((_,i)=>Math.max(.025,Math.sqrt(mean(train.map(e=>(e.f[i]-mean(train.map(t=>t.f[i])))**2)))));
 const pairsFor=es=>es.flatMap((e,i)=>["shuffle","blob","noise","flatten"].map((kind,j)=>({good:e.f.map(()=>0),bad:distance(features(degrade(e,kind,128+i*13+j)),e.f),weight:1})));
 const pairs=pairsFor(train);for(const v of votes.filter(v=>v.category===cat)){const good=v.choice==="none"?v.ref.f:v.candidates.find(c=>c.label===v.choice).f;for(const c of v.candidates.filter(c=>c.label!==v.choice))pairs.push({good:distance(good,v.ref.f),bad:distance(c.f,v.ref.f),weight:v.weight??8})}
 const w=fit(pairs,scale),validation=pairsFor(test);
 return {w,scale,train:train.length,test:test.length,syntheticAccuracy:validation.length?mean(validation.map(p=>dot(w,p.bad.map((x,i)=>x/scale[i]))>0?1:0)):null,votes:votes.filter(v=>v.category===cat).length};
}
async function round(cat,name){
 const data=read("catalog.json"),ref=data.find(x=>x.name===name&&x.category===cat);if(!ref)throw Error("Unknown reference "+name);if(!["planks","stripped","bark","stone","masonry"].includes(cat))throw Error("Generation not implemented for category");
 const state=fs.existsSync(file("state.json"))?read("state.json"):{rounds:[],votes:[]};
 if(state.rounds.some(r=>r.status==="pending"))throw Error("Vote on pending round before generating another");
 const id=state.rounds.length+1,seed=2026+id*73,r=rng(seed),profile=T.analyzeReferences([ref]),colors=palette(ref),material=["planks","stripped","bark"].includes(cat)?"wood":"stone",mask=T.inferMask(profile,n,material),m=model(data.filter(e=>family(e)!==family(ref)),cat,state.votes),pool=[];
 // First rounds explore methods; after a human preference, exploit the winner and
 // keep its exact unchanged image as a blind control. The other three candidates
 // vary grain scales and reference-pattern influence, not palette.
 const recent=[...state.votes].reverse().find(v=>v.category===cat&&v.choice!=="none");
 const incumbent=recent&&state.rounds.find(v=>v.id===recent.id&&v.ref.name===name)?.candidates.find(c=>c.label===recent.choice);
 const quality=(im,f)=>score(f,ref.f,m.w,m.scale)-(cat==="planks"?plankPenalty(im,ref):0);
 const make=p=>{const tile=T.generate(profile,p,mask)[0],im=rgba(T.renderRgb(tile,colors)),f=features(im);return {engine:p.engine,p,im,f,score:quality(im,f)}};
 let chosen=[];
 if(incumbent){
  chosen.push({...incumbent,score:quality(incumbent.im,incumbent.f)});
  const categories=[{grainLength:[.1,.35],patternStrength:[.2,.6]},{grainLength:[.68,.95],patternStrength:[.2,.65]},{grainLength:[.3,.7],patternStrength:[.65,.98]}];
  for(let j=0;j<categories.length;j++){
   const group=[];for(let k=0;k<12;k++){const g=categories[j],between=a=>a[0]+r()*(a[1]-a[0]),p=T.normalizeOptions({...incumbent.p,seed:incumbent.p.seed,grainLength:between(g.grainLength),patternStrength:between(g.patternStrength),grain:.5+r()*.5,contrast:.92+r()*.16,structure:.82+r()*.18,scale:.85+r()*.45,cluster:.15+r()*.4},profile);group.push(make(p))}
   pool.push(...group);
   const delta=(x,y)=>mean(x.im.data.map((v,i)=>Math.abs(v-y.im.data[i])));
   const ranked=group.filter(x=>chosen.every(y=>delta(x,y)>1.05)).sort((a,b)=>b.score-a.score);
   chosen.push(ranked[0]||group.sort((a,b)=>b.score-a.score)[0]);
  }
 }else{
  for(const engine of engines)for(let j=0;j<8;j++){
   const p=T.normalizeOptions({material,engine,size:16,count:1,seed,mode:"single",...(cat==="stripped"||cat==="bark"?{planks:0,joints:0}:{}),...(j?{seed:seed+j,structure:.65+r()*.35,cluster:r()*.72,contrast:.75+r()*.65,grain:.25+r()*.7,grainLength:.45+r()*.5,scale:.65+r()*.9,patternStrength:.25+r()*.75,lightStrength:.2+r()*.7,relief:.25+r()*.65,warp:r()*.5}: {})},profile);
   pool.push(make(p));
  }
  chosen=engines.map(e=>pool.filter(c=>c.engine===e).sort((a,b)=>b.score-a.score)[0]);
 }
 for(let i=chosen.length-1;i>0;i--){let j=Math.floor(r()*(i+1));[chosen[i],chosen[j]]=[chosen[j],chosen[i]]}
 const candidates=chosen.map((c,i)=>({...c,label:"ABCD"[i]})),record={id,status:"pending",category:cat,ref:{...ref},palette:colors,model:m,candidates};
 state.rounds.push(record);write("state.json",state);
 const b=await browser();try{const page=await b.newPage(),png=await page.evaluate(({ref,candidates,id,colors})=>{let c=document.createElement("canvas");c.width=1220;c.height=370;let g=c.getContext("2d");g.fillStyle="#25282c";g.fillRect(0,0,c.width,c.height);g.imageSmoothingEnabled=false;g.fillStyle="#e8e8e8";g.font="bold 18px sans-serif";g.fillText("ROUND "+id+"  |  SAME PALETTE",16,25);for(let i=0;i<colors.length;i++){g.fillStyle=colors[i];g.fillRect(380+i*8,8,8,20)};for(const [idx,item] of [{label:"REFERENCE",im:ref},...candidates].entries()){let x=16+idx*242;g.fillStyle="#e8e8e8";g.font="bold 16px sans-serif";g.fillText(item.label,x,55);let t=document.createElement("canvas");t.width=t.height=16;t.getContext("2d").putImageData(new ImageData(Uint8ClampedArray.from(item.im.data),16,16),0,0);g.drawImage(t,x,68,64,64);for(let yy=0;yy<3;yy++)for(let xx=0;xx<3;xx++)g.drawImage(t,x+xx*72,143+yy*72,72,72)}return c.toDataURL("image/png").split(",")[1]}, {ref,candidates,id,colors});fs.writeFileSync(file("round-"+id+".png"),Buffer.from(png,"base64"));}finally{await b.close()}
 console.log(JSON.stringify({id,category:cat,name,model:m,pool:pool.length,output:file("round-"+id+".png"),candidates:candidates.map(c=>({label:c.label,engine:c.engine,score:c.score,p:c.p}))}));
}
async function multiStone(names){
 const data=read("catalog.json"),state=read("state.json");if(state.rounds.some(r=>r.status==="pending"))throw Error("Vote on pending round first");
 const refs=names.map(name=>data.find(x=>x.name===name&&x.category==="stone"));if(refs.some(x=>!x)||refs.length<2||refs.length>5)throw Error("Provide 2-5 stone names");
 const id=state.rounds.length+1,seed=2026+id*73,r=rng(seed),kinds=["facets","mottled","strata","granular"];
 for(let i=kinds.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[kinds[i],kinds[j]]=[kinds[j],kinds[i]]}
 const samples=refs.map(ref=>{
  const m=model(data.filter(e=>!refs.some(x=>family(x)===family(e))),"stone",state.votes),profile=T.analyzeReferences([ref]),colors=palette(ref);
  const candidates=kinds.map((engine,k)=>{let pool=[];for(let j=0;j<12;j++){
   const p=T.normalizeOptions({engine,material:"stone",count:1,size:16,seed:seed+j,structure:0,cluster:.15+r()*.5,scale:.64+r()*.75,density:.55+r()*.38,grain:.55+r()*.4,cracks:.3+r()*.5,irregularity:.3+r()*.6,relief:.45+r()*.45,lightStrength:.55+r()*.4,contrast:.9+r()*.25},profile);
   const im=rgba(T.renderRgb(T.generate(profile,p,null)[0],colors)),f=features(im);pool.push({engine,p,im,f,score:score(f,ref.f,m.w,m.scale)});
  }return {...pool.sort((a,b)=>b.score-a.score)[0],label:"ABCD"[k]}});
  return {ref,palette:colors,model:m,candidates};
 });
 const b=await browser();try{const page=await b.newPage(),png=await page.evaluate(({samples,id})=>{let c=document.createElement("canvas");c.width=1190;c.height=62+samples.length*190;let g=c.getContext("2d");g.fillStyle="#25282c";g.fillRect(0,0,c.width,c.height);g.imageSmoothingEnabled=false;g.fillStyle="#eee";g.font="bold 18px sans-serif";g.fillText("ROUND "+id+"  |  STONE PATTERNS",16,24);
 ["REFERENCE","A","B","C","D"].forEach((l,i)=>{g.font="bold 16px sans-serif";g.fillText(l,16+i*236,48)});
 samples.forEach((row,y)=>{let yy=58+y*190;g.fillStyle="#ddd";g.font="bold 16px sans-serif";g.fillText(row.ref.name.toUpperCase(),16,yy+13);for(let k=0;k<row.palette.length;k++){g.fillStyle=row.palette[k];g.fillRect(194+k*8,yy+1,8,14)};for(const [idx,item] of [{im:row.ref},...row.candidates].entries()){let x=16+idx*236;let t=document.createElement("canvas");t.width=t.height=16;t.getContext("2d").putImageData(new ImageData(Uint8ClampedArray.from(item.im.data),16,16),0,0);g.drawImage(t,x,yy+20,64,64);for(let r=0;r<3;r++)for(let col=0;col<3;col++)g.drawImage(t,x+68+col*48,yy+20+r*48,48,48);g.strokeStyle="#444";g.strokeRect(x,yy+20,64,64)}});
 return c.toDataURL("image/png").split(",")[1]}, {samples,id});fs.writeFileSync(file("round-"+id+".png"),Buffer.from(png,"base64"));}finally{await b.close()}
 state.rounds.push({id,status:"pending",category:"stone",ref:samples[0].ref,candidates:samples[0].candidates,samples});write("state.json",state);
 console.log(JSON.stringify({id,rows:samples.map(s=>({ref:s.ref.name,candidates:s.candidates.map(c=>({label:c.label,engine:c.engine,score:c.score}))})),pool:samples.length*4*12,output:file("round-"+id+".png")}));
}

async function masks(id,mode=2){
 mode=Number(mode);if(![2,3].includes(mode))throw Error("2 or 3 regions");
 const state=read("state.json"),r=state.rounds.find(r=>r.id===Number(id));if(!r?.samples)throw Error("Expected a multi-stone round");
 const rows=r.samples.map(row=>{
  const p=T.analyzeReferences([row.ref]).refs[0],values=Array.from(p.norm).sort((a,b)=>a-b),total=values.reduce((a,b)=>a+b,0);let sum=0,best=-1,cut=.5;
  for(let i=0;i<values.length-1;i++){sum+=values[i];if(values[i]===values[i+1])continue;const a=(i+1)/values.length,b=1-a;if(a<.09||b<.09)continue;const m1=sum/(i+1),m2=(total-sum)/(values.length-i-1),q=a*b*(m1-m2)**2;if(q>best){best=q;cut=(values[i]+values[i+1])/2}}
  let cuts=[cut];if(mode===3){let score=-1;const sum=[0];for(const v of values)sum.push(sum.at(-1)+v);for(let i=1;i<values.length-1;i++){if(values[i]===values[i-1])continue;for(let j=i+1;j<values.length;j++){if(values[j]===values[j-1])continue;const n=values.length,a=i,b=j-i,c=n-j;if(Math.min(a,b,c)<2)continue;const q=sum[i]**2/a+(sum[j]-sum[i])**2/b+(sum[n]-sum[j])**2/c;if(q>score){score=q;cuts=[(values[i-1]+values[i])/2,(values[j-1]+values[j])/2]}}}}
  const lookup=new Map();for(let i=0;i<N;i++){const k=row.ref.data.slice(4*i,4*i+3).join(",");lookup.set(k,cuts.reduce((a,t)=>a+Number(p.norm[i]>=t),0))}
  const binary=im=>Array.from({length:N},(_,i)=>lookup.get(im.data.slice(4*i,4*i+3).join(","))??0);
  return {name:row.ref.name,cuts,tiles:[{label:"REFERENCE",bits:binary(row.ref)},...row.candidates.map(c=>({label:c.label,bits:binary(c.im)}))]};
 });
 const b=await browser();try{const page=await b.newPage(),png=await page.evaluate(({id,rows,mode})=>{const c=document.createElement("canvas"),g=c.getContext("2d");c.width=1210;c.height=48+rows.length*205;g.fillStyle="#27292d";g.fillRect(0,0,c.width,c.height);g.imageSmoothingEnabled=false;g.fillStyle="#eee";g.font="bold 18px sans-serif";g.fillText("ROUND "+id+"  |  "+(mode===3?"DARK / MID / LIGHT":"LIGHT / DARK REGIONS"),16,24);["REFERENCE","A","B","C","D"].forEach((l,i)=>{g.font="bold 15px sans-serif";g.fillText(l,16+i*240,46)});
 rows.forEach((r,y)=>{let yy=58+y*205;g.fillStyle="#eee";g.font="bold 14px sans-serif";g.fillText(r.name.toUpperCase(),16,yy+11);r.tiles.forEach(({bits},x)=>{let xx=16+x*240,t=document.createElement("canvas");t.width=t.height=16;let p=t.getContext("2d");bits.forEach((bit,i)=>{p.fillStyle=mode===3?["#171717","#828282","#ffffff"][bit]:(bit?"#ffffff":"#171717");p.fillRect(i%16,Math.floor(i/16),1,1)});g.drawImage(t,xx,yy+18,80,80);for(let j=0;j<3;j++)for(let k=0;k<3;k++)g.drawImage(t,xx+84+k*48,yy+18+j*48,48,48)})});
 return c.toDataURL("image/png").split(",")[1]}, {id,rows,mode});fs.writeFileSync(file("round-"+id+(mode===3?"-three.png":"-binary.png")),Buffer.from(png,"base64"));}finally{await b.close()}
 console.log(JSON.stringify({file:file("round-"+id+(mode===3?"-three.png":"-binary.png")),rows:rows.map(r=>({name:r.name,cuts:r.cuts,coverage:r.tiles.map(t=>Array.from({length:mode},(_,i)=>t.bits.filter(x=>x===i).length))}))}));
}
function vote(id,choice){const state=read("state.json"),round=state.rounds.find(r=>r.id===Number(id));if(!round||round.status!=="pending")throw Error("Invalid pending vote");const samples=round.samples||[round],choices=choice.split(",");if(choices.length!==1&&choices.length!==samples.length||choices.some(x=>!["A","B","C","D","none"].includes(x)))throw Error("Invalid choice count or value");round.status="voted";for(const [i,sample] of samples.entries())state.votes.push({id:round.id,category:round.category,reference:sample.ref.name,choice:choices.length===1?choices[0]:choices[i],ref:{f:sample.ref.f},candidates:sample.candidates.map(({label,f,p,engine})=>({label,f,p,engine}))});write("state.json",state);console.log("Recorded round "+id+": "+choice)}
async function main(){fs.mkdirSync(root,{recursive:true});const [cmd,...args]=process.argv.slice(2);if(cmd==="catalog")await catalog(args[0]);else if(cmd==="round")await round(args[0],args[1]);else if(cmd==="stone-multi")await multiStone(args);else if(cmd==="masks")await masks(args[0],args[1]??2);else if(cmd==="vote")vote(args[0],args[1]);else if(cmd==="status"){const s=read("state.json");console.log(JSON.stringify({rounds:s.rounds.map(r=>({id:r.id,category:r.category,reference:r.ref.name,status:r.status})),votes:s.votes.map(v=>({id:v.id,choice:v.choice}))}))}else throw Error("catalog | round | vote | status")}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={category,features,palette,degrade,fit,score,model};
