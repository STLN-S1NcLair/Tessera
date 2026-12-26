(function(root,factory){
  if(typeof module==="object"&&module.exports)module.exports=factory();
  else root.TesseraExemplarGenerator=factory();
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  // A soft local statistical model, not a patch sampler. Four directed axes
  // encode light/dark ordering and diagonals; length-three motifs retain thin
  // strokes and gradual shade changes instead of pushing every pixel to match.
  const LEVELS=7,K=LEVELS-1,PAIR=LEVELS**2,TRIPLE=LEVELS**3;
  const DIRS=[[1,0],[0,1],[1,1],[-1,1]];
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
  const rank=x=>Math.round(clamp(Number.isFinite(x)?x:.5)*K);
  const number=(x,d)=>Number.isFinite(Number(x))?Number(x):d;
  function rng(seed){
    let x=(Number(seed)>>>0)||0x6D2B79F5;
    return ()=>{x=(x+0x6D2B79F5)|0;let t=Math.imul(x^(x>>>15),1|x);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296};
  }
  function learn(profile){
    const hist=new Float64Array(LEVELS),totalPair=DIRS.map(()=>new Float64Array(PAIR)),totalTriple=DIRS.map(()=>new Float64Array(TRIPLE));
    let validRefs=0;
    for(const ref of profile?.refs||[]){
      const w=ref.w|0,h=ref.h|0;if(w<1||h<1||ref.norm?.length!==w*h)continue;
      let validCount=0;
      const q=new Int8Array(w*h);q.fill(-1);
      for(let i=0;i<q.length;i++)if((!ref.valid||ref.valid[i])&&Number.isFinite(ref.norm[i])){q[i]=rank(ref.norm[i]);validCount++}
      if(!validCount)continue;
      validRefs++;
      for(let i=0;i<q.length;i++)if(q[i]>=0)hist[q[i]]+=1/validCount;
      // Weight each exemplar by sample count, not by image dimensions.
      // Do not learn arbitrary image-border joins.
      DIRS.forEach(([dx,dy],d)=>{
        const pair=new Float64Array(PAIR),tri=new Float64Array(TRIPLE);let np=0,nt=0;
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          const a=q[x+y*w],xx=x+dx,yy=y+dy;
          if(a<0||xx<0||xx>=w||yy<0||yy>=h)continue;
          const b=q[xx+yy*w];if(b<0)continue;
          pair[a*LEVELS+b]++;np++;
          const xxx=xx+dx,yyy=yy+dy;
          if(xxx<0||xxx>=w||yyy<0||yyy>=h)continue;
          const c=q[xxx+yyy*w];if(c<0)continue;
          tri[(a*LEVELS+b)*LEVELS+c]++;nt++;
        }
        // Small exemplars are shrunk toward the prior to avoid overfitting.
        if(np)for(let i=0;i<PAIR;i++)totalPair[d][i]+=pair[i]/(np+12);
        if(nt)for(let i=0;i<TRIPLE;i++)totalTriple[d][i]+=tri[i]/(nt+24);
      });
    }
    const marginal=Float64Array.from(hist,x=>(x+.025)/(validRefs+.025*LEVELS));
    const pairCost=[],tripleCost=[];
    for(let d=0;d<4;d++){
      const raw=totalPair[d],sum=raw.reduce((a,b)=>a+b,0);
      const joint=new Float64Array(PAIR),pc=new Float32Array(PAIR);
      const row=new Float64Array(LEVELS),col=new Float64Array(LEVELS);
      for(let a=0;a<LEVELS;a++)for(let b=0;b<LEVELS;b++){
        const i=a*LEVELS+b;
        joint[i]=(raw[i]+.30*marginal[a]*marginal[b])/(sum+.30);
        row[a]+=joint[i];col[b]+=joint[i];
      }
      for(let a=0;a<LEVELS;a++)for(let b=0;b<LEVELS;b++){
        const i=a*LEVELS+b;
        // Pointwise correlation removes the bias toward common colors that
        // would otherwise turn a Markov smoothing pass into a giant flat blob.
        pc[i]=clamp(-Math.log(joint[i]/(row[a]*col[b])),-1.5,1.5);
      }
      pairCost.push(pc);
      const tr=totalTriple[d],ts=tr.reduce((a,b)=>a+b,0),tc=new Float32Array(TRIPLE);
      for(let a=0;a<LEVELS;a++)for(let b=0;b<LEVELS;b++)for(let c=0;c<LEVELS;c++){
        const i=(a*LEVELS+b)*LEVELS+c;
        const predicted=Math.max(1e-10,joint[a*LEVELS+b]*joint[b*LEVELS+c]/Math.max(1e-8,row[b]));
        // Residual association beyond pair transitions, with a substantial
        // prior: never ban a rank combination just because it was absent.
        const observed=(tr[i]+.75*predicted)/(ts+.75);
        tc[i]=clamp(-Math.log(observed/predicted),-1,1);
      }
      tripleCost.push(tc);
    }
    return {marginal,pairCost,tripleCost,validRefs};
  }
  function synthesize(profile,p={},seed=2026,baseline){
    const n=clamp(Math.round(number(p.size,16)),8,128),len=n*n;
    const strength=clamp(number(p.patternStrength,.65)),useBase=baseline?.length===len;
    const random=rng(seed),model=learn(profile);
    const out=new Float32Array(len),q=new Uint8Array(len),initial=new Uint8Array(len),counts=new Int32Array(LEVELS);
    const modelTarget=model.marginal;
    for(let i=0;i<len;i++){
      if(useBase)out[i]=clamp(number(baseline[i],.5));
      else {
        let v=random(),r=0;
        while(r<K&&(v-=modelTarget[r])>0)r++;
        out[i]=r/K;
      }
      q[i]=initial[i]=rank(out[i]);counts[q[i]]++;
    }
    if(strength===0||!model.validRefs)return out;
    const minOrder=2,order=clamp(Math.round(number(p.patternSize,3)),minOrder,3);
    const target=Float64Array.from(counts,(v,r)=>useBase?.68*v+.32*len*modelTarget[r]:len*modelTarget[r]);
    // Toroidal neighbor connectivity is also used at the outermost pixels.
    const links=new Int32Array(len*16),anchors=new Float32Array(len),protect=new Uint8Array(len);
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const i=x+y*n,wrap=(a,b)=>(a+n)%n+((b+n)%n)*n;
      let edge=0,nearest=1;
      for(let d=0;d<4;d++){
        const [dx,dy]=DIRS[d],k=i*16+d*4;
        links[k]=wrap(x-dx,y-dy);links[k+1]=wrap(x+dx,y+dy);
        links[k+2]=wrap(x-2*dx,y-2*dy);links[k+3]=wrap(x+2*dx,y+2*dy);
        if(useBase&&d<2){const da=Math.abs(out[i]-out[links[k]]),db=Math.abs(out[i]-out[links[k+1]]);edge=Math.max(edge,da,db);nearest=Math.min(nearest,da,db)}
      }
      anchors[i]=useBase?(0.45+edge*(nearest<.12?1.6:.2)+Math.abs(out[i]-.5)*.4):0;
      // Thin shadow gaps and bright lips are structural, not surface noise.
      if(useBase&&p.material==="wood"&&(out[i]<.22||out[i]>.82)&&edge>.29)protect[i]=1;
      if(useBase&&edge>.48&&nearest<.12)anchors[i]+=1.9;
    }
        // Seed short, coherent shade strokes instead of starting from isolated
    // random changes. Their orientation follows the inferred (or explicit)
    // grain direction. They are hypotheses, not copied reference fragments.
    const preferred=Float32Array.from(initial);
    if(useBase){
      const f=p.flow==="auto"||!p.flow?(profile.flow||"h"):p.flow;
      const axis={h:0,v:1,down:2,up:3}[f]??0;
      const [dx,dy]=DIRS[axis];
      const strokes=Math.round(len*strength*.12);
      for(let k=0;k<strokes;k++){
        const x=Math.floor(random()*n),y=Math.floor(random()*n),i=x+y*n;
        if(protect[i]||anchors[i]>2.8)continue;
        const old=initial[i],shift=random()<.5?-1:1,r=clamp(old+shift,0,K);
        if(r===old)continue;
        const span=2+Math.floor(random()*4),run=[];
        for(let t=0;t<span;t++){
          const xx=(x+dx*t+n)%n,yy=(y+dy*t+n)%n,j=xx+yy*n;
          if(protect[j]||anchors[j]>2.8||initial[j]!==old)break;
          run.push(j);
        }
        if(run.length<2)continue;
        for(const j of run){
          counts[q[j]]--;q[j]=r;counts[r]++;
          preferred[j]=old+shift*.75*strength;
        }
      }
    }
    const schedule=new Int32Array(len);for(let i=0;i<len;i++)schedule[i]=i;
    const costs=new Float64Array(LEVELS);
    const sweeps=n>64?4:n>32?6:10;
    const maxShift=useBase?(strength>.55?2:1):K;
    const pairWeight=.58*strength,triWeight=order===3?.12*strength:0;
    const histWeight=.55+strength*1.15;
    const cluster=clamp(number(p.cluster,.8));
    const clusterTarget=1+Math.round(5*cluster);
    // No need to synthesize from a flat source. Preserve baseline if present.
    if(modelTarget.some(v=>v>.86))return useBase?out:out.fill(modelTarget.indexOf(Math.max(...modelTarget))/K);
    for(let sweep=0;sweep<sweeps;sweep++){
      for(let i=len-1;i>0;i--){const j=Math.floor(random()*(i+1)),v=schedule[i];schedule[i]=schedule[j];schedule[j]=v}
      const temperature=(.12+(1-sweep/(sweeps-1))*.55)*strength;
      for(let s=0;s<len;s++){
        const i=schedule[s],old=q[i];if(protect[i])continue;
        const lo=Math.max(0,initial[i]-maxShift),hi=Math.min(K,initial[i]+maxShift);
        counts[old]--;
        let best=Infinity;
        for(let r=lo;r<=hi;r++){
          const delta=r-preferred[i];let cost=anchors[i]*delta*delta/(.3+strength);
          // Soft histogram quota stops one popular rank conquering the tile.
          if(!useBase)cost+=.23*-Math.log(modelTarget[r]);
          cost+=histWeight*clamp((counts[r]-target[r])/Math.max(3,target[r]),-1,2);
          let same=0,shortRegion=1;
          for(let d=0;d<4;d++){
            const k=i*16+d*4,a=q[links[k]],b=q[links[k+1]],pc=model.pairCost[d];
            cost+=pairWeight*(d<2?1:.7)*(pc[a*LEVELS+r]+pc[r*LEVELS+b]);
            if(d<2){
              same+=(a===r)+(b===r);
              if(a===r)shortRegion+=1+(q[links[k+2]]===r);
              if(b===r)shortRegion+=1+(q[links[k+3]]===r);
            }
            if(triWeight){
              const u=q[links[k+2]],v=q[links[k+3]],tc=model.tripleCost[d];
              cost+=triWeight*(tc[(u*LEVELS+a)*LEVELS+r]+tc[(a*LEVELS+r)*LEVELS+b]+tc[(r*LEVELS+b)*LEVELS+v]);
            }
          }
          // Costs peak only at lonely single pixels, not at narrow strokes.
          cost+=.55*strength*cluster*Math.max(0,clusterTarget-shortRegion)/clusterTarget;
          if(same===0)cost+=1.3*strength*cluster; else if(same===4)cost+=.95*strength*cluster;
                    // A proposal can strand its neighbors as well as itself. Penalize
          // newly isolated cardinal neighbors; reward a connected shade run.
          if(cluster>0)for(let d=0;d<2;d++)for(let side=0;side<2;side++){
            const j=links[i*16+d*4+side],v=q[j];if(v===r)continue;
            let supported=false;
            for(let k=0;k<2;k++)for(let off=0;off<2;off++){
              const l=links[j*16+k*4+off];if(l!==i&&q[l]===v)supported=true;
            }
            if(!supported)cost+=.38*strength*cluster;
          }
          costs[r]=cost;best=Math.min(best,cost);
        }
        let weight=0;
        for(let r=lo;r<=hi;r++){costs[r]=Math.exp(-(costs[r]-best)/Math.max(.03,temperature));weight+=costs[r]}
        let sample=random()*weight,r=lo;
        while(r<hi&&(sample-=costs[r])>0)r++;
        q[i]=r;counts[r]++;
      }
    }
    for(let i=0;i<len;i++)if(!protect[i]&&(q[i]!==initial[i]||strength>=.5)){
      // Keep fractional tone gradients from the macro-structure where possible.
      const residual=out[i]-initial[i]/K;
      out[i]=clamp(q[i]/K+residual*(p.material==="wood"?.36:strength<.5?.5:0));
    }
    return out;
  }
  return {learn,synthesize};
});
