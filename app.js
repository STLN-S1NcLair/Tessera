"use strict";
/* Color engine. All internal OKLCH channel values use real OKLab units. */
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const mod=(x,n)=>((x%n)+n)%n;
const wrapH=h=>mod(h,360);
const deltaH=(h0,h1)=>mod(h1-h0+180,360)-180;
const lerp=(a,b,t)=>a+(b-a)*t;
// Control order on a cyclic hue axis: split a shortest-arc segment at the seam.
function hueSegments(nodes){
  const segments=[];
  for(let i=1;i<nodes.length;i++){
    const h0=wrapH(nodes[i-1].h),h1=h0+deltaH(h0,wrapH(nodes[i].h));
    if(Math.abs(h1-h0)<1e-8)continue;
    if(h1<0){segments.push([h0,0],[360,h1+360])}
    else if(h1>360){segments.push([h0,360],[0,h1-360])}
    else{segments.push([h0,h1])}
  }
  return segments.filter(([a,b])=>Math.abs(a-b)>1e-8);
}
const HEX=/^#[0-9a-f]{6}$/i;
const hexRgb=h=>[parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255];
const rgbHex=rgb=>"#"+rgb.map(v=>Math.round(clamp(v)*255).toString(16).padStart(2,"0")).join("").toUpperCase();
const srgbToLin=x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4;
const linToSrgb=x=>x<=0.0031308?12.92*x:1.055*x**(1/2.4)-0.055;
function rgbToLab(rgb){
  const [r,g,b]=rgb.map(srgbToLin);
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b);
  const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b);
  const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
  return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s];
}
function labToRgb([L,a,b]){
  const l=(L+.3963377774*a+.2158037573*b)**3;
  const m=(L-.1055613458*a-.0638541728*b)**3;
  const s=(L-.0894841775*a-1.291485548*b)**3;
  return [4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s].map(linToSrgb);
}
function labToLch([l,a,b]){const c=Math.hypot(a,b);return {l,c,h:c<1e-7?0:wrapH(Math.atan2(b,a)*180/Math.PI)}}
function lchToLab({l,c,h}){const a=h*Math.PI/180;return [l,c*Math.cos(a),c*Math.sin(a)]}
const hexLch=h=>labToLch(rgbToLab(hexRgb(h)));
const inGamut=rgb=>rgb.every(x=>x>=-0.000001&&x<=1.000001);
function mapGamut(p){
  let l=clamp(p.l), c=clamp(p.c,0,.5),h=wrapH(p.h);
  const raw={l,c,h};let rgb=labToRgb(lchToLab(raw));
  if(inGamut(rgb))return {l,c,h,rgb:rgb.map(v=>clamp(v)),hex:rgbHex(rgb),mapped:false};
  let lo=0,hi=c;
  for(let i=0;i<22;i++){let mid=(lo+hi)/2;if(inGamut(labToRgb(lchToLab({l,c:mid,h}))))lo=mid;else hi=mid}
  rgb=labToRgb(lchToLab({l,c:lo,h}));
  return {l,c:lo,h,rgb:rgb.map(v=>clamp(v)),hex:rgbHex(rgb),mapped:true};
}
function rgbToHsv([r,g,b]){
  let v=Math.max(r,g,b),m=Math.min(r,g,b),d=v-m,h=0;
  if(d>1e-10){if(v===r)h=(g-b)/d;else if(v===g)h=(b-r)/d+2;else h=(r-g)/d+4;h=wrapH(h*60)}
  return [h,v?d/v:0,v];
}
function hsvToRgb([h,s,v]){
  h=wrapH(h);s=clamp(s);v=clamp(v);
  let c=v*s,x=c*(1-Math.abs(h/60%2-1)),m=v-c;
  const k=Math.floor(h/60),arr=[[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]][k];return arr.map(x=>x+m)
}
function channelCoords(p,space){
  if(space==="OKLCH")return [p.l,p.c,p.h];
  const mapped=mapGamut(p);
  return space==="RGB"?mapped.rgb:rgbToHsv(mapped.rgb)
}
function fromChannels(v,space){
  if(space==="OKLCH")return {l:clamp(v[0]),c:clamp(v[1],0,.5),h:wrapH(v[2])};
  return labToLch(rgbToLab(space==="RGB"?v.map(x=>clamp(x)):hsvToRgb(v)));
}
// Monotone cubic Hermite interpolation: shared tangents at every anchor, no channel overshoot.
function tangent(left,right){
  return left*right<=0?0:2*left*right/(left+right);
}
function smoothChannel(a,b,c,d,t,first,last){
  const delta=c-b,m0=first?delta:tangent(b-a,delta),m1=last?delta:tangent(delta,d-c);
  const t2=t*t,t3=t2*t;
  return (2*t3-3*t2+1)*b+(t3-2*t2+t)*m0+(-2*t3+3*t2)*c+(t3-t2)*m1;
}
function curveSampler(nodes,space,smooth){
  let coords=nodes.map(p=>channelCoords(p,space));
  const hueIdx=space==="OKLCH"?2:space==="HSV"?0:-1;
  if(hueIdx>=0){
    const achromatic=p=>space==="HSV"?p[1]<1e-6:p[1]<1e-6;
    for(let i=0;i<coords.length;i++){
      if(achromatic(coords[i])){let neighbor=coords.find(c=>!achromatic(c));if(neighbor)coords[i][hueIdx]=neighbor[hueIdx]}
      if(i>0)coords[i][hueIdx]=coords[i-1][hueIdx]+deltaH(coords[i-1][hueIdx],coords[i][hueIdx]);
    }
  }
  return t=>{
    let u=clamp(t)*(coords.length-1),i=Math.min(coords.length-2,Math.floor(u)),f=u-i;
    const a=coords[Math.max(0,i-1)],b=coords[i],c=coords[i+1],d=coords[Math.min(coords.length-1,i+2)];
    return fromChannels(b.map((v,k)=>smooth?smoothChannel(a[k],v,c[k],d[k],f,i===0,i===coords.length-2):lerp(v,c[k],f)),space);
  };
}
const uid=()=>globalThis.crypto?.randomUUID?.()||"g"+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const uniform=n=>Array.from({length:n},(_,i)=>({t:n>1?i/(n-1):0,h:null}));
function makeRamp(name="# new material",base="#76646F"){
  const p=hexLch(base);
  return {id:uid(),name,mode:"base",blend:"OKLCH",base,shadow:"#27212E",light:"#BBA9AA",darkWidth:.20,lightWidth:.24,nodes:[{l:clamp(p.l-.20),c:p.c*.7,h:p.h},{...p},{l:clamp(p.l+.24),c:p.c*.75,h:p.h}],samples:uniform(7),outlineEnabled:false,outlineHex:null,outlineCount:1,hueMode:"lightness",huePolicy:"manual",shadowShift:0,highlightShift:0};
}
function pathNodes(g){
  if(g.mode==="curve")return g.nodes;
  const p=hexLch(g.base);
  return g.mode==="anchors"?[hexLch(g.shadow),p,hexLch(g.light)]:[
    {l:clamp(p.l-g.darkWidth),c:p.c*.72,h:p.h},p,{l:clamp(p.l+g.lightWidth),c:p.c*.82,h:p.h}
  ];
}
function measurePath(sample,n=256){
  let list=[],dist=0,prev=null;
  for(let i=0;i<=n;i++){const t=i/n,p=sample(t);if(prev)dist+=Math.hypot(p.l-prev.l,p.c-prev.c);list.push({t,p,d:dist});prev=p}
  const at=t=>{const u=clamp(t)*n,i=Math.min(n-1,Math.floor(u));return lerp(list[i].d,list[i+1].d,u-i)};
  const toT=d=>{d=clamp(d,0,dist);if(dist<1e-9)return 0;let lo=0,hi=n;while(hi-lo>1){const m=(lo+hi)>>1;if(list[m].d<d)lo=m;else hi=m}const dd=list[hi].d-list[lo].d;return dd?lerp(list[lo].t,list[hi].t,(d-list[lo].d)/dd):list[lo].t};
  return {list,dist,at,toT};
}
function translatedNodes(nodes,dl,dc){
  const lMin=Math.min(...nodes.map(n=>n.l)),lMax=Math.max(...nodes.map(n=>n.l));
  const cMin=Math.min(...nodes.map(n=>n.c)),cMax=Math.max(...nodes.map(n=>n.c));
  dl=clamp(dl,-lMin,1-lMax);dc=clamp(dc,-cMin,.4-cMax);
  return nodes.map(n=>({...n,l:clamp(n.l+dl),c:clamp(n.c+dc,0,.4)}))
}
function computeRamp(g,hueOverride=null){
  let nodes=pathNodes(g), sample=curveSampler(nodes,g.blend,true),measure=measurePath(sample);
  const baseHue=Number.isFinite(g.legacyBaseHue)?wrapH(g.legacyBaseHue):hexLch(g.base).h,base=sample(.5),start=sample(0),end=sample(1),anchorD=measure.at(.5);
  const hueMode=hueOverride??g.hueMode;
  function get(t,i,manual){
    const raw=sample(t);let h=raw.h;
    if(hueMode!=="none"&&g.huePolicy!=="manual"){
      let ratio;
      if(hueMode==="distance"){
        ratio=t<=.5?(anchorD-measure.at(t))/Math.max(anchorD,1e-10):(measure.at(t)-anchorD)/Math.max(measure.dist-anchorD,1e-10);
      }else{
        const den=t<=.5?base.l-start.l:end.l-base.l;
        ratio=Math.abs(den)>1e-9?(t<=.5?(base.l-raw.l)/den:(raw.l-base.l)/den):(t<=.5?1-2*t:2*t-1);
      }
      h=baseHue+clamp(ratio)*(t<=.5?g.shadowShift:g.highlightShift);
    }
    else if(hueMode!=="none"){
      // Manual hue controls are interpolated within their own L-C segment.
      // Use actual L travel or sampled L-C arc length, falling back to t on a flat segment.
      const u=clamp(t)*(nodes.length-1),i0=Math.min(nodes.length-2,Math.floor(u));
      const t0=i0/(nodes.length-1),t1=(i0+1)/(nodes.length-1);
      const p0=sample(t0),p1=sample(t1);
      let ratio=u-i0;
      if(hueMode==="distance"){const d0=measure.at(t0),d1=measure.at(t1);if(d1-d0>1e-9)ratio=(measure.at(t)-d0)/(d1-d0)}
      else if(Math.abs(p1.l-p0.l)>1e-9){ratio=(raw.l-p0.l)/(p1.l-p0.l)}
      const h0=nodes[i0].c<1e-7?nodes[i0+1].h:nodes[i0].h,h1=nodes[i0+1].c<1e-7?h0:nodes[i0+1].h;
      h=h0+deltaH(h0,h1)*clamp(ratio);
    }
    if(manual!==null&&manual!==undefined)h=manual;
    const mapped=mapGamut({...raw,h:wrapH(h)});
    return {...mapped,t,i,raw:{...raw,h:wrapH(h)},manual:manual!==null&&manual!==undefined}
  }
  return {nodes,sample,measure,colors:g.samples.map((s,i)=>{if(HEX.test(s.hex)){const raw=hexLch(s.hex);return {...mapGamut(raw),hex:s.hex.toUpperCase(),raw,t:s.t,i,manual:true}}return get(s.t,i,s.h)}),get};
}
function outlineColor(g,r=computeRamp(g)){
  if(!g.outlineEnabled)return null;
  if(HEX.test(g.outlineHex))return g.outlineHex.toUpperCase();
  const dark=r.colors.reduce((a,b)=>a.l<=b.l?a:b);
  return mapGamut({l:dark.l*.62,c:dark.c*.8,h:dark.h}).hex;
}
function outlineCount(g){return Number.isFinite(g.outlineCount)?clamp(Math.round(g.outlineCount),1,8):1}
function outlineColors(g,r=computeRamp(g)){
  const first=outlineColor(g,r);if(!first)return [];
  const n=outlineCount(g);if(g.outlineExact?.length===n&&g.outlineExact.every(h=>HEX.test(h)))return g.outlineExact.slice();if(n===1)return [first];
  const dark=r.colors.reduce((a,b)=>a.l<=b.l?a:b),start=hexLch(first);
  const end={l:HEX.test(g.outlineHex)&&start.l>=dark.l*.90?Math.min(1,start.l+.08):dark.l*.90,c:dark.c*.95,h:dark.h};
  return Array.from({length:n},(_,i)=>{if(i===0)return first;const t=i/(n-1);return mapGamut({l:lerp(start.l,end.l,t),c:lerp(start.c,end.c,t),h:wrapH(start.h+deltaH(start.h,end.h)*t)}).hex});
}
function paletteHexes(g,r=computeRamp(g)){return [...outlineColors(g,r),...r.colors.map(c=>c.hex)]}
function groupFromColors(name,colors){
  const c=colors.length===1?[colors[0],colors[0]]:colors.slice();
  const sorted=c.map(h=>({h,p:hexLch(h)})).sort((a,b)=>a.p.l-b.p.l);
  let g=makeRamp(name,sorted[Math.floor(sorted.length/2)].h);
  g.mode="curve";g.hueMode="none";g.nodes=sorted.map(a=>a.p);g.samples=uniform(sorted.length);
  return g;
}
function legacyCandidateRamp(name,colors){
  const g=makeRamp(name,colors[Math.floor(colors.length/2)]),points=colors.map(hexLch);
  g.mode="curve";g.blend="OKLCH";g.hueMode="none";g.nodes=points.length===1?[{...points[0]},{...points[0]}]:points;g.samples=uniform(colors.length);
  return g;
}
function migrateCandidates(rows,old){
  if(!Array.isArray(old)||old.length===0)return rows;
  const parents=rows.filter(g=>!g.parentId),result=rows.slice();
  for(const c of old){
    if(!c||!Array.isArray(c.colors)||!c.colors.length||c.colors.length>32||!c.colors.every(h=>HEX.test(h)))throw Error("旧比較候補の色データが正しくありません");
    const label=String(c.name||"旧候補"),matches=parents.filter(g=>label.startsWith(g.name+" / "));
    // Most specific unique exact-name prefix only. Ambiguous or unknown ownership stays a standalone imported palette.
    const maxLen=Math.max(0,...matches.map(g=>g.name.length)),specific=matches.filter(g=>g.name.length===maxLen);
    const parent=specific.length===1?specific[0]:null;
    const g=legacyCandidateRamp((parent?label.slice(parent.name.length+3):label).slice(0,64)||"旧候補",c.colors);
    if(parent)g.parentId=parent.id;else g.legacyOrphan=true;
    result.push(g);
  }
  if(result.length>512)throw Error("素材とヴァリアントは合計512件までです");
  return result;
}
function adjustGroup(g,vals){
  const shift=clamp(vals.h,-360,360),hueShift=clamp(vals.hueShift??0,-180,180),requestedL=clamp(vals.l/100,-1,1),requestedC=clamp(vals.c/100,0,3),requestedK=clamp((vals.contrast??100)/100,0,3);
  const illuminate=vals.tone==="illuminate"||vals.tone==="tone"||vals.tone===true,strength=illuminate?clamp((vals.strength??100)/100,0,2):0;
  if(Math.abs(shift)<1e-10&&Math.abs(hueShift)<1e-10&&Math.abs(requestedL)<1e-10&&Math.abs(requestedC-1)<1e-10&&Math.abs(requestedK-1)<1e-10)return {group:JSON.parse(JSON.stringify(g)),dl:0,cm:1,contrast:1,autoContrast:1,autoChroma:1,desiredContrast:1,desiredChroma:1};
  const nodes=pathNodes(g),lo=Math.min(...nodes.map(n=>n.l)),hi=Math.max(...nodes.map(n=>n.l)),pivot=(lo+hi)/2,maxC=Math.max(0,...nodes.map(n=>n.c));
  const spread=(hi-lo)/2,limit=spread>1e-9?Math.min(pivot,1-pivot)/spread:3,manualK=Math.min(requestedK,limit);
  // Prioritize reachable movement of the manual ramp. Illumination effects use
  // achieved L, then are limited by the remaining common headroom.
  const cLo=pivot+(lo-pivot)*manualK,cHi=pivot+(hi-pivot)*manualK;
  const dl=clamp(requestedL,-cLo,1-cHi),center=clamp(pivot+dl);
  const autoContrast=Math.exp(1.4*dl*strength),autoChroma=Math.exp(.7*dl*strength);
  const desiredContrast=requestedK*autoContrast,desiredChroma=requestedC*autoChroma;
  const headroom=spread>1e-9?Math.min(center,1-center)/spread:Math.max(3,desiredContrast);
  const k=Math.max(0,Math.min(manualK*autoContrast,headroom)),cm=maxC>0?Math.min(desiredChroma,.4/maxC):desiredChroma;
  const original=hueShift?computeRamp(g):null;
  const fraction=(p,t)=>g.hueMode==="distance"&&original?.measure.dist>1e-9?original.measure.at(t)/original.measure.dist:g.hueMode==="lightness"&&hi-lo>1e-9?clamp((p.l-lo)/(hi-lo)):t;
  const hueDelta=(p,t)=>shift+hueShift*(fraction(p,t)-.5);
  const change=(p,t=.5)=>({l:clamp(center+(p.l-pivot)*k),c:clamp(p.c*cm,0,.4),h:wrapH(p.h+hueDelta(p,t))});
  const result=JSON.parse(JSON.stringify(g));result.mode="curve";
  result.nodes=nodes.map((p,i)=>{const t=i/(nodes.length-1);const raw=hueShift&&g.huePolicy!=="manual"?original.get(t,i,null).raw:p;return change(raw,t)});
  result.samples=g.samples.map(s=>{const p=original?.sample(s.t)??{l:lerp(lo,hi,s.t)};return {t:s.t,h:s.h===null||s.h===undefined?null:wrapH(s.h+hueDelta(p,s.t)),...(HEX.test(s.hex)?{hex:mapGamut(change(hexLch(s.hex),s.t)).hex}:{})}});
  if(hueShift)result.huePolicy="manual";
  for(const key of ["base","shadow","light"])if(HEX.test(g[key]))result[key]=mapGamut(change(hexLch(g[key]),key==="shadow"?0:key==="light"?1:.5)).hex;
  if(HEX.test(g.outlineHex))result.outlineHex=mapGamut(change(hexLch(g.outlineHex),0)).hex;
  if(Array.isArray(g.outlineExact))result.outlineExact=g.outlineExact.map(h=>mapGamut(change(hexLch(h),0)).hex);
  if(g.huePolicy!=="manual")result.legacyBaseHue=wrapH((Number.isFinite(g.legacyBaseHue)?g.legacyBaseHue:hexLch(g.base).h)+shift);
  return {group:result,dl,cm,contrast:k,autoContrast,autoChroma,desiredContrast,desiredChroma};
}
function transformed(g,vals){return computeRamp(adjustGroup(g,vals).group).colors.map(c=>c.hex)}
// Generic starter palettes; existing saved projects are loaded unchanged.
// User-authored demonstration project (palette curves and texture).
const DEMO_PROJECT={
  "format": "Tessera",
  "version": 1,
  "groups": [
    {
      "id": "d282d49f-11f0-48a9-9b46-e3129ac412f1",
      "name": "Deep Sky",
      "mode": "curve",
      "blend": "OKLCH",
      "base": "#687F91",
      "shadow": "#374651",
      "light": "#B4C9D9",
      "darkWidth": 0.2,
      "lightWidth": 0.24,
      "nodes": [
        {
          "l": 0.18068398897773572,
          "c": 0.06892060147495452,
          "h": 266.518060692031
        },
        {
          "l": 0.5561171876320727,
          "c": 0.0983430705871085,
          "h": 220.60692031004612
        },
        {
          "l": 0.8850269639747773,
          "c": 0.16290904447211318,
          "h": 178.19747707583974
        }
      ],
      "samples": [
        {
          "t": 0,
          "h": null
        },
        {
          "t": 0.16666666666666666,
          "h": null
        },
        {
          "t": 0.3333333333333333,
          "h": null
        },
        {
          "t": 0.5,
          "h": null
        },
        {
          "t": 0.6666666666666666,
          "h": null
        },
        {
          "t": 0.8333333333333334,
          "h": null
        },
        {
          "t": 1,
          "h": null
        }
      ],
      "outlineEnabled": false,
      "outlineHex": null,
      "outlineCount": 1,
      "hueMode": "lightness",
      "huePolicy": "manual",
      "shadowShift": 0,
      "highlightShift": 0
    },
    {
      "id": "809da250-6dff-4eae-af70-66ea7ee86c46",
      "name": "Berry",
      "mode": "curve",
      "blend": "OKLCH",
      "base": "#827A70",
      "shadow": "#48423C",
      "light": "#CBC4BB",
      "darkWidth": 0.2,
      "lightWidth": 0.24,
      "nodes": [
        {
          "l": 0.3299917163964634,
          "c": 0.11959263161255307,
          "h": 13.617711130249745
        },
        {
          "l": 0.5442158470407249,
          "c": 0.15718800881141656,
          "h": 23.733725112721004
        },
        {
          "l": 0.7465386370936385,
          "c": 0.13185199374261725,
          "h": 34.23881655605652
        }
      ],
      "samples": [
        {
          "t": 0,
          "h": null
        },
        {
          "t": 0.16666666666666666,
          "h": null
        },
        {
          "t": 0.3333333333333333,
          "h": null
        },
        {
          "t": 0.5,
          "h": null
        },
        {
          "t": 0.6666666666666666,
          "h": null
        },
        {
          "t": 0.8333333333333334,
          "h": null
        },
        {
          "t": 1,
          "h": null
        }
      ],
      "outlineEnabled": false,
      "outlineHex": null,
      "outlineCount": 1,
      "hueMode": "lightness",
      "huePolicy": "manual",
      "shadowShift": 0,
      "highlightShift": 0
    },
    {
      "id": "80548704-9c0f-4979-963d-50d0930a95cc",
      "name": "Forest",
      "mode": "curve",
      "blend": "OKLCH",
      "base": "#668268",
      "shadow": "#354736",
      "light": "#B2CBB4",
      "darkWidth": 0.2,
      "lightWidth": 0.24,
      "nodes": [
        {
          "l": 0.2109783104829848,
          "c": 0.04113271398014238,
          "h": 71.97933025989158
        },
        {
          "l": 0.47821750376143224,
          "c": 0.07259841011397375,
          "h": 112.83246365064088
        },
        {
          "l": 0.690277754298176,
          "c": 0.11714075918654024,
          "h": 135.00987891990474
        }
      ],
      "samples": [
        {
          "t": 0,
          "h": null
        },
        {
          "t": 0.16666666666666666,
          "h": null
        },
        {
          "t": 0.3333333333333333,
          "h": null
        },
        {
          "t": 0.5,
          "h": null
        },
        {
          "t": 0.6666666666666666,
          "h": null
        },
        {
          "t": 0.8333333333333334,
          "h": null
        },
        {
          "t": 1,
          "h": null
        }
      ],
      "outlineEnabled": false,
      "outlineHex": null,
      "outlineCount": 1,
      "hueMode": "lightness",
      "huePolicy": "manual",
      "shadowShift": 0,
      "highlightShift": 0
    },
    {
      "id": "8d76692a-23ca-476e-bf3d-179429c2d061",
      "name": "Sand",
      "mode": "curve",
      "blend": "OKLCH",
      "base": "#AE9269",
      "shadow": "#6C593E",
      "light": "#F8DFBC",
      "darkWidth": 0.2,
      "lightWidth": 0.24,
      "nodes": [
        {
          "l": 0.32350007607391,
          "c": 0.054209366918877504,
          "h": 50.19099245149198
        },
        {
          "l": 0.6827041739218637,
          "c": 0.06646872904894167,
          "h": 70.03394295557018
        },
        {
          "l": 0.877453383598465,
          "c": 0.06892060147495452,
          "h": 99.21475252039113
        }
      ],
      "samples": [
        {
          "t": 0,
          "h": null
        },
        {
          "t": 0.16666666666666666,
          "h": null
        },
        {
          "t": 0.3333333333333333,
          "h": null
        },
        {
          "t": 0.5,
          "h": null
        },
        {
          "t": 0.6666666666666666,
          "h": null
        },
        {
          "t": 0.8333333333333334,
          "h": null
        },
        {
          "t": 1,
          "h": null
        }
      ],
      "outlineEnabled": false,
      "outlineHex": null,
      "outlineCount": 1,
      "hueMode": "lightness",
      "huePolicy": "manual",
      "shadowShift": 0,
      "highlightShift": 0
    }
  ],
  "activeId": "d282d49f-11f0-48a9-9b46-e3129ac412f1",
  "collapsedParents": [],
  "comparisonOrder": {
    "d282d49f-11f0-48a9-9b46-e3129ac412f1": [
      "source",
      "palette:d282d49f-11f0-48a9-9b46-e3129ac412f1"
    ],
    "809da250-6dff-4eae-af70-66ea7ee86c46": [
      "source",
      "palette:809da250-6dff-4eae-af70-66ea7ee86c46"
    ],
    "80548704-9c0f-4979-963d-50d0930a95cc": [
      "source",
      "palette:80548704-9c0f-4979-963d-50d0930a95cc"
    ],
    "8d76692a-23ca-476e-bf3d-179429c2d061": [
      "source",
      "palette:8d76692a-23ca-476e-bf3d-179429c2d061"
    ]
  },
  "comparisonMode": "fixed",
  "fixedComparisonOrder": [
    "source",
    "palette:d282d49f-11f0-48a9-9b46-e3129ac412f1",
    "palette:809da250-6dff-4eae-af70-66ea7ee86c46",
    "palette:8d76692a-23ca-476e-bf3d-179429c2d061",
    "palette:80548704-9c0f-4979-963d-50d0930a95cc"
  ],
  "source": {
    "name": "mystwood_planks.png",
    "width": 16,
    "height": 16,
    "palette": [
      "#34202C",
      "#3B242E",
      "#4C2D38",
      "#503138",
      "#59383B",
      "#603C3F",
      "#664240"
    ],
    "outlines": [],
    "png": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABl0lEQVR4AXTTwU9TQRDH8XGtVJCmvmhMD8QbNz14a6KJ/4AHr978v70ZYwiQFPKg8EKh7GfLQC80+XVmfrO73e+81/Jr/nVNv799X2+L9/PLvPXk2ctc78fn+bpE/YxHo/odsbPz4jFO9l7F2zfj0JNnL/Pd8ctYXC2jXA23cXY5xLBaxfHiOk7Phxb/n2zyrPWsE6m/vG0/Vk76ZdDf075Fp6qP+ougrP8tLlpfJP6wuotyOOvi4/tJk5zUB91+vX4J9UbThzXT6lEXnw7eRXF1XFE/OEmNsdvda2jpmUddVg8eNR9SwYLJLPrlTeNX812Tbx5kg1rUr2OLghMT7pyDnI9RT+4wfkrNrzOYNhac2FP4DmdYn/rba+CNRyUKJoyEMZW1echznZq8Og5pB2AmbOTZYxb5ZNhmRGoHUvlzdB44k01MPozZM58Uj/QLVs882XFuNI3ZZD+e6/HtLfi887jItVxXJO8Dn6zlmdOH7nX77xQ8uEV8NnvWnjMUG/Qo57I9m4IFN5kHyXMzbrV1PNykpnsAAAD//412JLwAAAAGSURBVAMAuuqXiL27hykAAAAASUVORK5CYII="
  }
};
const makeDefaultGroups=()=>JSON.parse(JSON.stringify(DEMO_PROJECT.groups));
const DEFAULT_GROUPS=makeDefaultGroups();
let groups=DEFAULT_GROUPS,activeId=DEMO_PROJECT.activeId,selectedSample=3,selectedControl=-1,adjustSession=null;
let collapsedParents=new Set(),comparisonOrders=new Map(),comparisonScroll=new Map(),comparisonMode="family",fixedComparisonOrder=null,source=null,sourcePalette=[],sourceOutlineColors=new Set(),sourceRoleVersion=0,sourceMap=null,sourceVersion=0,assetsVersion=0,lastComputed=null;
let projectClosed=false;
const $=x=>document.getElementById(x);
const active=()=>groups.find(x=>x.id===activeId)||groups[0];
const adjustLocked=(g=active())=>adjustSession?.base.id===g.id;
const committedGroups=()=>adjustSession?groups.map(g=>g.id===adjustSession.base.id?adjustSession.base:g):groups;
const parentOf=g=>g.parentId?groups.find(p=>p.id===g.parentId)||g:g;
const childrenOf=id=>groups.filter(g=>g.parentId===id);
const rootRows=()=>groups.filter(g=>!g.parentId);
const orderedRows=()=>rootRows().flatMap(g=>[g,...childrenOf(g.id)]);
const familyOf=g=>{const parent=parentOf(g);return [parent,...childrenOf(parent.id)]};
const compareRows=()=>familyOf(active()).filter(g=>g.id!==activeId);
const sourceKey="source",paletteKey=id=>"palette:"+id;
function familyOrder(g=active()){
 const p=parentOf(g),valid=[sourceKey,...familyOf(p).map(v=>paletteKey(v.id))],prior=comparisonOrders.get(p.id)||[];
 const order=[...new Set(prior.filter(key=>valid.includes(key)))];
 for(const key of valid)if(!order.includes(key))order.push(key);
 comparisonOrders.set(p.id,order);return order;
}
function readComparisonOrder(raw,mode="family",fixed=null){
 comparisonOrders=new Map();
 if(raw&&typeof raw==="object"&&!Array.isArray(raw))for(const p of rootRows()){
   const value=raw[p.id];if(Array.isArray(value))comparisonOrders.set(p.id,value.filter(v=>typeof v==="string").slice(0,513));
 }
 comparisonMode=mode==="fixed"?"fixed":"family";
 fixedComparisonOrder=Array.isArray(fixed)?fixed.filter(v=>typeof v==="string").slice(0,513):null;
 comparisonScroll=new Map();
}
function saveComparisonOrder(){return Object.fromEntries(rootRows().map(g=>[g.id,familyOrder(g).slice()]))}
function fixedOrder(){
 const valid=new Set([sourceKey,...groups.map(g=>paletteKey(g.id))]);
 if(!fixedComparisonOrder)fixedComparisonOrder=familyOrder().slice();
 fixedComparisonOrder=[...new Set(fixedComparisonOrder.filter(k=>valid.has(k)))];
 return fixedComparisonOrder;
}
function currentComparisonOrder(){return comparisonMode==="fixed"?fixedOrder():familyOrder()}
function currentComparisonMembers(){
 const byKey=new Map(groups.map(g=>[paletteKey(g.id),g]));
 return currentComparisonOrder().map(k=>byKey.get(k)).filter(Boolean);
}
function currentComparisonScope(){return comparisonMode==="fixed"?"fixed":"family:"+parentOf(active()).id}
function updateComparisonOrder(order){
 if(comparisonMode==="fixed")fixedComparisonOrder=order;
 else comparisonOrders.set(parentOf(active()).id,order);
 persist();invalidate(false,true);
}
function changeComparisonMode(mode){
 comparisonMode=mode;if(mode==="fixed")fixedOrder();
 refreshCompareTargets();persist();invalidate(false,true);
}
function toggleComparisonTarget(id,checked){
 if(comparisonMode==="family"){fixedComparisonOrder=familyOrder().slice();comparisonMode="fixed"}
 const key=id===sourceKey?sourceKey:paletteKey(id),order=fixedOrder().filter(k=>k!==key);
 if(checked)order.push(key);
 fixedComparisonOrder=order;refreshCompareTargets(id);persist();invalidate(false,true);
}
function savedFixedOrder(){return fixedComparisonOrder?fixedOrder().slice():null}
const fullName=g=>g.parentId?parentOf(g).name+" / "+g.name:g.name;
const roomForGroup=()=>{if(groups.length>=512){setStatus("素材とヴァリアントは合計512件までです");return false}return true};
const setStatus=s=>{const el=$("status");el.textContent=s;el.classList.toggle("notice-error",/失敗|できません|してください|ありません|正しくありません|までです|error|invalid|failed/i.test(s))};
const getNum=(id,def=0)=>{const n=Number($(id).value);return Number.isFinite(n)?n:def};
function loadLocal(){
  try{let o=JSON.parse(localStorage.getItem("tessera.v1")||"null");if(o){groups=migrateCandidates(validateGroups(o.groups),o.candidates);activeId=groups.some(g=>g.id===o.activeId)?o.activeId:groups[0].id;collapsedParents=new Set(Array.isArray(o.collapsedParents)?o.collapsedParents:[]);if(active().parentId)collapsedParents.delete(active().parentId);readComparisonOrder(o.comparisonOrder,o.comparisonMode,o.fixedComparisonOrder);return true}}catch(e){console.debug(e)}
  return false
}
function persist(){if(projectClosed)return;try{localStorage.setItem("tessera.v1",JSON.stringify({groups:committedGroups(),activeId,collapsedParents:[...collapsedParents],comparisonOrder:saveComparisonOrder(),comparisonMode,fixedComparisonOrder:savedFixedOrder()}))}catch(e){}}
function validateGroups(raw){
  if(!Array.isArray(raw)||!raw.length||raw.length>512)throw Error("素材行が正しくありません");
  const ids=new Set();
  const rows=raw.map(o=>{
    let g=makeRamp(String(o.name||"Material").slice(0,64),HEX.test(o.base)?o.base:"#76646F");
    if(typeof o.id==="string"&&!ids.has(o.id))g.id=o.id;ids.add(g.id);
    if(typeof o.parentId==="string")g.parentId=o.parentId;if(o.legacyOrphan===true)g.legacyOrphan=true;if(Array.isArray(o.partialRules))g.partialRules=validatePartialRules(o.partialRules);
    if(["base","anchors","curve"].includes(o.mode))g.mode=o.mode;
    if(["OKLCH","RGB","HSV"].includes(o.blend))g.blend=o.blend;
    g.outlineEnabled=o.outlineEnabled===true;g.outlineHex=HEX.test(o.outlineHex)?o.outlineHex.toUpperCase():null;g.outlineCount=outlineCount(o);
    if(HEX.test(o.shadow))g.shadow=o.shadow;if(HEX.test(o.light))g.light=o.light;
    const num=(v,d,a,b)=>typeof v==="number"&&Number.isFinite(v)?clamp(v,a,b):d;
    g.darkWidth=num(o.darkWidth,.2,0,1);g.lightWidth=num(o.lightWidth,.24,0,1);
    if(["none","lightness","distance"].includes(o.hueMode))g.hueMode=o.hueMode;
    g.huePolicy=o.huePolicy==="manual"?"manual":"legacy";
    if(typeof o.legacyBaseHue==="number"&&Number.isFinite(o.legacyBaseHue))g.legacyBaseHue=wrapH(o.legacyBaseHue);
    g.shadowShift=num(o.shadowShift,-12,-360,360);g.highlightShift=num(o.highlightShift,10,-360,360);
    if(Array.isArray(o.nodes)&&o.nodes.length>=2&&o.nodes.length<=64)g.nodes=o.nodes.map(p=>({l:num(p.l,.5,0,1),c:num(p.c,.03,0,.4),h:num(p.h,0,0,360)}));
    if(Array.isArray(o.outlineExact)&&o.outlineExact.length===g.outlineCount&&o.outlineExact.every(h=>HEX.test(h)))g.outlineExact=o.outlineExact.map(h=>h.toUpperCase());
    if(Array.isArray(o.samples)&&o.samples.length>=1&&o.samples.length<=32)g.samples=o.samples.map(s=>({t:num(s.t,0,0,1),h:typeof s.h==="number"&&Number.isFinite(s.h)?wrapH(s.h):null,...(HEX.test(s.hex)?{hex:s.hex.toUpperCase()}:{})})).sort((a,b)=>a.t-b.t);
    if(g.mode!=="curve"){g.nodes=pathNodes(g).map(n=>({...n}));g.mode="curve"}
    return g;
  });
  // Accept only a single parent/child level. Malformed relationships are retained as independent recovered palettes.
  const roots=new Set(rows.filter(g=>!g.parentId).map(g=>g.id));
  for(const g of rows)if(g.parentId&&!roots.has(g.parentId)){delete g.parentId;g.legacyOrphan=true}
  return rows;
}
let raf=0,fullRender=true,previewDirty=true,previewTimer=0;
function invalidate(full=true,previews=true){fullRender=fullRender||full;previewDirty=previewDirty||previews;if(!raf)raf=requestAnimationFrame(render)}
function render(){
  raf=0;if(projectClosed)return;const g=active();if(!g)return;selectedSample=clamp(selectedSample,0,g.samples.length-1);if(selectedControl>=pathNodes(g).length)selectedControl=-1;
  lastComputed=computeRamp(g);
  if(fullRender){renderGroups();renderForm(g);refreshCompareTargets();fullRender=false;}
  renderAdjustmentLock(g);
  renderGraph(g,lastComputed);renderHue(g,lastComputed);renderSampleBar(g,lastComputed);renderRamp(g,lastComputed);renderSelected(g,lastComputed);
  if(previewDirty){previewDirty=false;renderPreviews()}
  renderPartialMenu();historyObserve();persist();liveSyncDirty=true;
}
let renamingGroupId=null,lastNameClick=null;
function beginGroupRename(id){
 const g=groups.find(g=>g.id===id);if(!g||adjustLocked(g)||projectClosed)return;
 if(activeId!==id)chooseGroup(id);renamingGroupId=id;lastNameClick=null;invalidate(true,false);
}
function renderGroups(){
  const root=$("groups"),scroll=root.scrollTop,focused=document.activeElement?.closest(".group-row")?.dataset.groupId;
  if(renamingGroupId&&!groups.some(g=>g.id===renamingGroupId))renamingGroupId=null;
  if(renamingGroupId&&root.querySelector(".group-rename-input"))return;
  root.replaceChildren();
  function renderRow(g,children=[]){
    const e=document.createElement("div");e.className="group-row"+(g.id===activeId?" active":"")+(g.parentId?" variant-row":"");e.dataset.groupId=g.id;e.title="F2 または名前をゆっくり2回クリックで名前変更・比較欄にドラッグして追加";e.tabIndex=0;e.setAttribute("role","button");e.setAttribute("aria-pressed",g.id===activeId);
    const name=document.createElement("div");name.className="group-name";
    if(children.length){const toggle=document.createElement("button");toggle.type="button";toggle.className="group-expander";const collapsed=collapsedParents.has(g.id);toggle.setAttribute("aria-expanded",String(!collapsed));toggle.setAttribute("aria-label",g.name+" のヴァリアント "+(collapsed?"展開":"折りたたむ"));toggle.addEventListener("click",ev=>{ev.stopPropagation();if(collapsedParents.has(g.id))collapsedParents.delete(g.id);else{collapsedParents.add(g.id);if(active().parentId===g.id)chooseGroup(g.id)}invalidate(true,false)});toggle.addEventListener("keydown",ev=>ev.stopPropagation());name.append(toggle)}
    else{const space=document.createElement("span");space.className="group-expander-space";name.append(space)}
    const text=document.createElement("span");text.className="group-name-text";text.textContent=g.name||"Untitled";text.title=g.name;name.append(text);
    if(renamingGroupId===g.id){
     const input=document.createElement("input");input.type="text";input.className="group-rename-input";input.maxLength=64;input.value=g.name;input.setAttribute("aria-label",g.parentId?"ヴァリアント名":"素材名");text.replaceWith(input);
     let done=false;const finish=(commit,focusRow=false)=>{if(done)return;done=true;renamingGroupId=null;lastNameClick=null;if(commit){const value=input.value.trim().slice(0,64);if(value&&value!==g.name)g.name=value}if(focusRow)e.focus({preventScroll:true});invalidate()};
     input.addEventListener("click",ev=>ev.stopPropagation());input.addEventListener("contextmenu",ev=>ev.stopPropagation());input.addEventListener("keydown",ev=>{ev.stopPropagation();if(ev.isComposing)return;if(ev.key==="Enter"||ev.key==="Escape"){ev.preventDefault();finish(ev.key==="Enter",true)}});input.addEventListener("blur",()=>finish(true));
    }
    if(g.legacyOrphan){const badge=document.createElement("span");badge.className="legacy-orphan";badge.textContent="旧";badge.title="旧比較候補：所属不明のため独立素材として保存";name.append(badge)}
    const n=document.createElement("div");n.className="group-count";n.textContent=(g.samples.length+(g.outlineEnabled?outlineCount(g):0))+" 色";
    if(children.length)n.title=children.length+" ヴァリアント";
    const strip=document.createElement("div");strip.className="ramp-mini";for(const [i,h] of paletteHexes(g).entries()){const sw=document.createElement("i");sw.style.background=h;sw.title=h;if(g.outlineEnabled&&i===outlineCount(g)-1)sw.className="outline-chip";strip.append(sw)}
    e.append(name,n,strip);e.addEventListener("contextmenu",ev=>{ev.preventDefault();openCompareTargets(ev.clientX,ev.clientY,g.id)});e.onclick=ev=>{if(ev.target.closest("input"))return;const onName=!!ev.target.closest(".group-name-text"),now=performance.now();if(onName&&lastNameClick?.id===g.id&&now-lastNameClick.time<=1400){beginGroupRename(g.id);return}lastNameClick=onName?{id:g.id,time:now}:null;if(activeId!==g.id)chooseGroup(g.id);else e.focus({preventScroll:true})};e.onkeydown=ev=>{if(ev.target!==e)return;if(ev.key==="ContextMenu"||(ev.key==="F10"&&ev.shiftKey)){ev.preventDefault();const r=e.getBoundingClientRect();openCompareTargets(r.left,r.bottom,g.id)}else if(ev.key==="Delete"&&!ev.isComposing){ev.preventDefault();if(activeId!==g.id)chooseGroup(g.id);$("removeGroup").click()}else if(ev.key==="F2"){ev.preventDefault();beginGroupRename(g.id)}else if(ev.key==="Enter"||ev.key===" "){ev.preventDefault();chooseGroup(g.id)}};root.append(e);
  }
  for(const g of rootRows()){const children=childrenOf(g.id);renderRow(g,children);if(!collapsedParents.has(g.id))for(const c of children)renderRow(c)}
  root.scrollTop=scroll;
  const renameInput=root.querySelector(".group-rename-input");if(renameInput){renameInput.focus({preventScroll:true});renameInput.select();renameInput.closest(".group-row").scrollIntoView({block:"nearest"})}else if(focused){const next=[...root.querySelectorAll(".group-row")].find(e=>e.dataset.groupId===focused);next?.focus({preventScroll:true})}
  $("removeGroup").disabled=groups.length<=1;
  $("removeGroup").title=childrenOf(activeId).length?"素材を削除（ヴァリアントは独立素材として残す）":"選択した素材・ヴァリアントを削除";
}
function chooseGroup(id){closeDetail();activeId=id;const g=active();if(g.parentId)collapsedParents.delete(g.parentId);hoveredControl=-1;selectedSample=Math.floor(g.samples.length/2);selectedControl=-1;invalidate()}
function setVal(id,value){if(document.activeElement!==$(id))$(id).value=value;const range=numericRanges.get(id);if(range){range.value=value;range.disabled=$(id).disabled||$(id).readOnly}}
function renderForm(g){
  setVal("count",g.samples.length);setVal("blend",g.blend);const basis=mapGamut(pathNodes(g)[Math.floor(pathNodes(g).length/2)]).hex;setVal("baseColor",basis);setVal("baseHex",basis);
  setVal("darkWidth",g.darkWidth);setVal("lightWidth",g.lightWidth);setVal("shadowColor",g.shadow);setVal("shadowHex",g.shadow);
  setVal("lightColor",g.light);setVal("lightHex",g.light);
  setVal("hueMode",g.hueMode);
  $("outlineEnabled").checked=g.outlineEnabled===true;$("outlineField").hidden=!g.outlineEnabled;const countField=$("outlineCount").closest(".numeric-range");if(countField)countField.hidden=!g.outlineEnabled;setVal("outlineCount",g.outlineEnabled?outlineCount(g):0);
  const oc=outlineColor(g,lastComputed)||"#000000";setVal("outlineColor",oc);setVal("outlineHex",oc);
  for(const mode of ["base","anchors","curve"]){document.querySelectorAll("."+mode+"Only").forEach(el=>el.classList.toggle("hide",g.mode!==mode))}
  for(const btn of $("modes").querySelectorAll("button"))btn.classList.toggle("active",g.mode===btn.dataset.mode)
}
function renderAdjustmentLock(g){
 const locked=adjustLocked(g),ids=["count","blend","baseColor","baseHex","shadowColor","shadowHex","lightColor","lightHex","darkWidth","lightWidth","hueMode","saveCandidate","uniformSamples","arcSamples","duplicateGroup"];
 for(const id of ids){const el=$(id);if(!el)continue;el.disabled=locked;const range=numericRanges.get(id);if(range)range.disabled=locked;}
 for(const b of $("modes").querySelectorAll("button"))b.disabled=locked;
 $("outlineEnabled").disabled=locked;for(const id of ["outlineColor","outlineHex"])$(id).disabled=locked||!g.outlineEnabled;$("outlineCount").disabled=locked;const outlineRange=numericRanges.get("outlineCount");if(outlineRange)outlineRange.disabled=locked||!g.outlineEnabled;$("resetOutline").disabled=locked||!g.outlineEnabled||!g.outlineHex;
 $("removeGroup").disabled=groups.length<=1||locked||!!(adjustSession&&adjustSession.base.parentId===g.id);
 $("openProject").disabled=!!adjustSession;$("closeProject").disabled=!!adjustSession;
 $("adjustTargetHint").hidden=!locked;
}
function detailValue(g,r){
 if(controlChosen(g)){const raw=r.nodes[selectedControl],mapped=mapGamut(raw);return {...raw,hex:mapped.hex,mapped:mapped.mapped,t:selectedControl/Math.max(1,r.nodes.length-1),manual:true}}
 return r.colors[selectedSample]
}
function renderSelected(g,r){
  const control=controlChosen(g),c=detailValue(g,r);
  $("selectedTitle").textContent=control?"制御点":"採用色";
  $("selectedIndex").textContent=control?(selectedControl+1)+" / "+r.nodes.length:(selectedSample+1)+" / "+r.colors.length;
  const locked=adjustLocked(g);$("sampleT").readOnly=control||locked;$("sampleL").readOnly=$("sampleC").readOnly=!control||locked;$("sampleH").readOnly=locked;
  setVal("selectedFill",c.hex);$("selectedFill").disabled=control||locked;$("selectedHex").readOnly=control||locked;setVal("selectedHex",c.hex);setVal("sampleT",(c.t*100).toFixed(1));setVal("sampleL",c.l.toFixed(4));setVal("sampleC",c.c.toFixed(4));setVal("sampleH",c.h.toFixed(1));
  $("selectedInfo").textContent=(control?(g.mode==="anchors"?anchorLabels[selectedControl]:"制御点の値"):(c.manual?"手動色相":"自動色相"))+(c.mapped?" · 色域外のクロマを圧縮":" · sRGB内");
  $("clearHue").hidden=control;$("clearHue").disabled=control||!c.manual||locked;
}
function renderRamp(g,r){
  const t=$("ramp"),focused=document.activeElement?.closest(".color-tile")?.getAttribute("aria-label");t.replaceChildren();
  const outlines=outlineColors(g,r);outlines.forEach((hex,i)=>{const sw=document.createElement(i===0?"button":"span");sw.className="outline-swatch"+(i===outlines.length-1?" outline-end":"");sw.style.background=hex;sw.style.color=hexLch(hex).l>.6?"#17202a":"#e8edf3";sw.title="輪郭色 "+(i+1)+" "+hex;sw.setAttribute("aria-label",sw.title);sw.textContent=outlines.length===1?"O":"O"+(i+1);if(i===0){sw.type="button";sw.disabled=adjustLocked(g);sw.onclick=()=>{$("outlineColor").scrollIntoView({block:"nearest"});$("outlineColor").click()}}t.append(sw)});
  for(const c of r.colors){
    const b=document.createElement("button");b.className="color-tile"+(!controlChosen(g)&&c.i===selectedSample?" selected":"");b.type="button";b.title="採用色 "+(c.i+1)+"（右クリックで詳細）";b.setAttribute("aria-label",b.title);b.setAttribute("aria-pressed",!controlChosen(g)&&c.i===selectedSample);
    const fill=document.createElement("span");fill.className="fill";fill.style.background=c.hex;
    fill.style.color=c.l>.6?"#17202a":"#e8edf3";fill.textContent=String(c.i+1);
    if(c.mapped){const warn=document.createElement("span");warn.className="gamut";warn.textContent="G";fill.append(warn)}
    const label=document.createElement("span");label.className="label";label.textContent=c.hex;b.append(fill,label);
    b.onclick=()=>{selectSample(c.i);invalidate(false,false)};
    b.ondblclick=e=>{const q=b.getBoundingClientRect();openDetail("sample",c.i,q.right,q.bottom,b);$("selectedFill").click()};
    b.addEventListener("keydown",e=>{if(e.key==="Delete"&&!e.isComposing){e.preventDefault();deleteAdoptedColor(c.i)}});
    b.addEventListener("contextmenu",e=>{e.preventDefault();openDetail("sample",c.i,e.clientX,e.clientY,b)});
    b.addEventListener("keydown",e=>{if(e.key==="ContextMenu"||(e.shiftKey&&e.key==="F10")){e.preventDefault();const q=b.getBoundingClientRect();openDetail("sample",c.i,q.right,q.bottom,b)}});
    t.append(b)
  }
  if(focused){const focus=t.querySelectorAll(".color-tile")[selectedSample];focus?.focus({preventScroll:true})}
  const bad=r.colors.filter(x=>x.mapped).length;
  $("rampLabel").textContent=(r.colors.length+outlines.length)+" 色"+(bad?" · 色域調整 "+bad+" 色":"");
}
function chartFont(size,weight="normal"){return weight+" "+size+"px "+(getComputedStyle(document.documentElement).getPropertyValue("--font-family").trim()||"monospace")}
function canvasContext(el){
  const rect=el.getBoundingClientRect(),dpr=devicePixelRatio||1,w=Math.round(rect.width),h=Math.round(rect.height);
  if(el.width!==Math.round(w*dpr)||el.height!==Math.round(h*dpr)){el.width=Math.round(w*dpr);el.height=Math.round(h*dpr)}
  const ctx=el.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);return {ctx,w,h,dpr}
}
let chromaViewMax=.4;
function geom(w,h){
  let x=45,y=12,ww=Math.max(30,w-x-16),hh=Math.max(30,h-y-32);
  return {x,y,ww,hh,point:p=>({x:x+clamp(p.l)*ww,y:y+(1-clamp(p.c,0,.4)/chromaViewMax)*hh}),from:(x0,y0)=>({l:clamp((x0-x)/ww),c:clamp((1-(y0-y)/hh)*chromaViewMax,0,chromaViewMax)})}
}
let graphCache=null;
const anchorKeys=["shadow","base","light"],anchorLabels=["暗点","中央色","明点"];
function anchorEditing(g=active()){return g.mode==="anchors"}
function updateAnchor(i,raw,manualHue=false){
  const g=active(),key=anchorKeys[i],m=mapGamut(raw);g[key]=m.hex;if(manualHue)g.huePolicy="manual";selectedControl=i;invalidate();
}
function gamutBackground(hue,width,height,dpr){
  hue=Math.round(wrapH(hue)*10)/10;
  const bw=Math.max(2,Math.round(width*dpr)),bh=Math.max(2,Math.round(height*dpr));
  if(graphCache&&graphCache.hue===hue&&graphCache.cMax===chromaViewMax&&graphCache.canvas.width===bw&&graphCache.canvas.height===bh)return graphCache.canvas;
  const cvs=document.createElement("canvas");cvs.width=bw;cvs.height=bh;
  const ctx=cvs.getContext("2d"),data=ctx.createImageData(bw,bh),px=data.data,rad=hue*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad),step=Math.max(1,Math.round(5*dpr));
  for(let y=0;y<bh;y++){
    const c=(1-y/(bh-1))*chromaViewMax,a=c*cos,b=c*sin;
    const da=.3963377774*a+.2158037573*b,dm=-.1055613458*a-.0638541728*b,ds=-.0894841775*a-1.291485548*b;
    for(let x=0;x<bw;x++){
      const L=x/(bw-1),l=(L+da)**3,m=(L+dm)**3,s=(L+ds)**3,i=4*(y*bw+x);
      const r=4.0767416621*l-3.3077115913*m+.2309699292*s,g=-1.2684380046*l+2.6097574011*m-.3413193965*s,bl=-.0041960863*l-.7034186147*m+1.707614701*s;
      const ok=r>=-1e-7&&r<=1.000001&&g>=-1e-7&&g<=1.000001&&bl>=-1e-7&&bl<=1.000001;
      if(ok){px[i]=255*linToSrgb(clamp(r));px[i+1]=255*linToSrgb(clamp(g));px[i+2]=255*linToSrgb(clamp(bl))}
      else{const v=((Math.floor(x/step)+Math.floor(y/step))%2?40:26);px[i]=px[i+1]=px[i+2]=v}
      px[i+3]=255;
    }
  }
  ctx.putImageData(data,0,0);graphCache={hue,cMax:chromaViewMax,canvas:cvs};return cvs;
}
function renderGraph(g,r){
  const el=$("lcGraph"),{ctx,w,h,dpr}=canvasContext(el),gg=geom(w,h),p=gg.point;
  const hue=controlChosen(g)?r.nodes[selectedControl].h:hexLch(g.base).h;
  ctx.clearRect(0,0,w,h);ctx.imageSmoothingEnabled=false;ctx.drawImage(gamutBackground(hue,gg.ww,gg.hh,dpr),gg.x,gg.y,gg.ww,gg.hh);
  ctx.save();ctx.strokeStyle="rgba(214,223,236,.21)";ctx.lineWidth=1;
  for(let i=0;i<=4;i++){let xx=gg.x+gg.ww*i/4;ctx.beginPath();ctx.moveTo(xx,gg.y);ctx.lineTo(xx,gg.y+gg.hh);ctx.stroke()}
  for(let i=0;i<=5;i++){let yy=gg.y+gg.hh*i/5;ctx.beginPath();ctx.moveTo(gg.x,yy);ctx.lineTo(gg.x+gg.ww,yy);ctx.stroke()}
  ctx.strokeStyle="#657080";ctx.strokeRect(gg.x,gg.y,gg.ww,gg.hh);ctx.restore();
  ctx.font=chartFont(11);ctx.fillStyle="#999999";ctx.textAlign="right";for(let i=0;i<=5;i++){let yy=gg.y+gg.hh*i/5;ctx.fillText((chromaViewMax*(1-i/5)).toFixed(2),gg.x-7,yy+4)}
  ctx.textAlign="center";for(let i=0;i<=4;i++){let xx=gg.x+gg.ww*i/4;ctx.fillText((i/4).toFixed(2),xx,gg.y+gg.hh+17)}
  ctx.fillText("L",gg.x+gg.ww-1,h-2);ctx.textAlign="left";ctx.fillText("C",8,15);
  ctx.save();ctx.beginPath();ctx.rect(gg.x-1,gg.y-1,gg.ww+2,gg.hh+2);ctx.clip();ctx.lineJoin="round";ctx.lineCap="round";ctx.beginPath();
  for(let [i,v] of r.measure.list.entries()){let q=p(v.p);if(i)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y)}
  ctx.strokeStyle="#121212";ctx.lineWidth=4;ctx.stroke();ctx.strokeStyle="#e6f6ee";ctx.lineWidth=1.8;ctx.stroke();
  ctx.restore();
  // Draw distinct high-contrast controls above the curve, without clipping at its edge.
  const paintNode=(n,i)=>{
    const q=p(n),chosen=controlChosen(g)&&i===selectedControl,hovered=i===hoveredControl,radius=hovered?9:chosen?7.5:5.5,endpoint=i===0||i===r.nodes.length-1;
    ctx.save();ctx.translate(q.x,q.y);
    ctx.beginPath();if(endpoint){ctx.rect(-radius,-radius,radius*2,radius*2)}else{ctx.arc(0,0,radius,0,Math.PI*2)}
    ctx.strokeStyle="#111111";ctx.lineWidth=5;ctx.stroke();ctx.fillStyle=mapGamut(n).hex;ctx.fill();
    ctx.strokeStyle=hovered?"#b5f9dc":chosen?"#e1e8f9":"#ffffff";ctx.lineWidth=hovered?3:2;ctx.stroke();ctx.restore();

  };
  r.nodes.forEach((n,i)=>{if(i!==selectedControl&&i!==hoveredControl)paintNode(n,i)});if(controlChosen(g))paintNode(r.nodes[selectedControl],selectedControl);if(hoveredControl>=0&&hoveredControl<r.nodes.length&&hoveredControl!==selectedControl)paintNode(r.nodes[hoveredControl],hoveredControl);
  $("graphHue").textContent="H "+hue.toFixed(1)+"° · C≤"+chromaViewMax.toFixed(2);
  $("addControl").disabled=adjustLocked(g)||r.nodes.length>=64;$("removeControl").disabled=adjustLocked(g)||g.mode!=="curve"||g.nodes.length<=2||selectedControl<0;
  $("resetCurve").disabled=adjustLocked(g)||g.mode!=="curve";
  $("curveInfo").textContent="左ドラッグ: 点の移動 / 右ドラッグ: 曲線全体の移動 / ダブルクリック: 点追加 / 右クリック: 詳細・操作";
}
const HUE_TOP=4,HUE_HEIGHT=16,HUE_CENTER=12;
function hueGeometry(w){const x=30,ww=Math.max(40,w-60);return {x,ww,to:h=>x+wrapH(h)/360*ww,from:x0=>clamp((x0-x)/ww,0,.999999)*360}}
function controlHueMarkers(g,r,w){const hg=hueGeometry(w);return r.nodes.map((n,i)=>({x:hg.to(n.h),y:HUE_CENTER,n,i,kind:"control"}))}
function controlChosen(g=active()){return selectedControl>=0&&selectedControl<pathNodes(g).length}
function changeControlHue(i,h){
 const g=active();if(adjustLocked(g))return;
 if(g.mode==="anchors")updateAnchor(i,{...pathNodes(g)[i],h},true);
 else {ensureCurve(g);if(g.nodes[i]){g.nodes[i].h=wrapH(h);g.huePolicy="manual";selectedControl=i;invalidate()}}
}
function drawHueDot(ctx,x,y,color,selected=false,anchor=false){
  ctx.beginPath();ctx.arc(x,y,selected?4.3:3,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
  ctx.strokeStyle=selected?"#ffffff":anchor?"#f2e6ba":"#e9e9e9";ctx.lineWidth=selected?1.7:1;ctx.stroke();
  if(selected){ctx.beginPath();ctx.arc(x,y,5.7,0,Math.PI*2);ctx.strokeStyle="#121212";ctx.lineWidth=1;ctx.stroke()}
}
function renderHue(g,r){
  const hb=$("hueBar");if(hb.style.height!=="25px")hb.style.height="25px";
  const {ctx,w,h}=canvasContext(hb),hg=hueGeometry(w);ctx.clearRect(0,0,w,h);
  for(let i=0;i<Math.ceil(hg.ww);i++){const h0=i/hg.ww*360;ctx.fillStyle=mapGamut({l:.65,c:.18,h:h0}).hex;ctx.fillRect(hg.x+i,HUE_TOP,1.3,HUE_HEIGHT)}
  ctx.strokeStyle="#747d8b";ctx.strokeRect(hg.x,HUE_TOP,hg.ww,HUE_HEIGHT);
  // Hue control path stays inside the bar; draw before the markers.
  const segments=hueSegments(r.nodes);
  ctx.save();ctx.beginPath();ctx.rect(hg.x,HUE_TOP,hg.ww,HUE_HEIGHT);ctx.clip();
  ctx.beginPath();const xAt=h=>hg.x+h/360*hg.ww;
  for(const [from,to] of segments){ctx.moveTo(xAt(from),HUE_CENTER);ctx.lineTo(xAt(to),HUE_CENTER)}
  ctx.lineCap="round";ctx.strokeStyle="#121212";ctx.lineWidth=4;ctx.stroke();
  ctx.strokeStyle="#e6f6ee";ctx.lineWidth=1.8;ctx.stroke();ctx.restore();
  {
    const controls=controlHueMarkers(g,r,w),chosen=controlChosen(g);
    for(const p of controls)if(!chosen||p.i!==selectedControl)drawHueDot(ctx,p.x,p.y,mapGamut(p.n).hex,false,true);
    if(chosen){const p=controls.find(q=>q.i===selectedControl);if(p)drawHueDot(ctx,p.x,p.y,mapGamut(p.n).hex,true,true)}
    const hovered=controls.find(q=>q.i===hoveredControl);if(hovered){ctx.beginPath();ctx.arc(hovered.x,hovered.y,7,0,Math.PI*2);ctx.strokeStyle="#111111";ctx.lineWidth=4;ctx.stroke();ctx.strokeStyle="#b5f9dc";ctx.lineWidth=2;ctx.stroke()}
  }
  ctx.fillStyle="#999999";ctx.font=chartFont(10);ctx.textAlign="left";ctx.fillText("0°",0,15);ctx.textAlign="right";ctx.fillText("360°",w,15);

}
let hoveredControl=-1;
function updateLinkHover(i){if(hoveredControl===i)return;hoveredControl=i;if(lastComputed){renderGraph(active(),lastComputed);renderHue(active(),lastComputed)}}
function pointerPoint(ev,el){const r=el.getBoundingClientRect();return {x:ev.clientX-r.left,y:ev.clientY-r.top}}
const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
function nearestAlong(pos,r,gg){
  let best={d:Infinity,t:0};const l=r.measure.list;
  for(let i=0;i<l.length-1;i++){
    const a=gg.point(l[i].p),b=gg.point(l[i+1].p),dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;
    const f=length?clamp(((pos.x-a.x)*dx+(pos.y-a.y)*dy)/length):0;
    const d=distance(pos,{x:a.x+f*dx,y:a.y+f*dy});if(d<best.d)best={d,t:lerp(l[i].t,l[i+1].t,f)};
  }
  return best
}
// Change a single adopted colour through the curve itself, rather than a detached HEX override.
 // Keep every other adopted colour and existing non-coincident control point (within the 64-node limit).
 function fitAdoptedColor(g,index,hex){
  if(!HEX.test(hex)||!g.samples[index])return index;
  const ramp=computeRamp(g);
  const adopted=ramp.colors.map((c,i)=>({p:hexLch(i===index?hex:c.hex),sample:i,t:c.t}));
  const extra=ramp.nodes.map((p,i)=>({p:{...p},t:i/(ramp.nodes.length-1)})).filter(n=>!g.samples.some(s=>Math.abs(s.t-n.t)<1e-7)&&!adopted.some(a=>Math.abs(a.p.l-n.p.l)<1e-8&&Math.abs(a.p.c-n.p.c)<1e-8));
  // All colours may be chosen freely; a lightness crossing reorders the adopted positions.
  const nodes=[...adopted,...extra.slice(0,Math.max(0,64-adopted.length))].sort((a,b)=>a.p.l-b.p.l||a.t-b.t);
  g.mode="curve";g.nodes=nodes.map(n=>({...n.p}));g.huePolicy="manual";
  const ordered=nodes.map((n,i)=>({n,i})).filter(({n})=>n.sample!==undefined);
  g.samples=ordered.map(({i})=>({t:i/(nodes.length-1),h:null}));
  const next=ordered.findIndex(({n})=>n.sample===index);
  return next;
 }
 function editAdoptedColor(hex){
  const g=active();if(controlChosen(g)||adjustLocked(g)||!HEX.test(hex))return;
  if(computeRamp(g).colors[selectedSample]?.hex===hex.toUpperCase())return;
  selectedSample=fitAdoptedColor(g,selectedSample,hex.toUpperCase());selectedControl=-1;
  if(detailOrigin){detailOrigin.index=selectedSample;detailOrigin.element=null}
  invalidate();setStatus("採用色を変更しました");
 }
 function deleteAdoptedColor(index){
  const g=active();if(adjustLocked(g)||g.samples.length<=2)return;
  g.samples.splice(index,1);selectSample(Math.min(index,g.samples.length-1));closeDetail();invalidate();
 }
 function selectSample(idx){selectedSample=clamp(idx,0,active().samples.length-1);selectedControl=-1}
function moveSample(idx,t){
  const g=active(),s=g.samples;if(adjustLocked(g))return;
  const lo=idx>0?s[idx-1].t:0,hi=idx<s.length-1?s[idx+1].t:1;
  s[idx].t=clamp(t,lo,hi);selectSample(idx);$("sampleT").value=(s[idx].t*100).toFixed(1);invalidate(true)
}
function ensureCurve(g){if(g.mode!=="curve"){g.nodes=pathNodes(g).map(p=>({...p}));g.mode="curve"}}
function moveControl(idx,p){
  const g=active();if(adjustLocked(g))return;if(anchorEditing(g)){const old=pathNodes(g)[idx];updateAnchor(idx,{...p,h:old.h});return}ensureCurve(g);
  const n=g.nodes[idx];const lo=idx>0?g.nodes[idx-1].l:0,hi=idx<g.nodes.length-1?g.nodes[idx+1].l:1;n.l=clamp(p.l,Math.min(lo,hi),Math.max(lo,hi));n.c=clamp(p.c,0,.4);
  selectedControl=idx;invalidate()
}
function insertControl(t,p){
  const g=active();if(adjustLocked(g))return;ensureCurve(g);if(g.nodes.length>=64){setStatus("制御点は最大64点");return}
  const point={l:clamp(p.l),c:clamp(p.c,0,.4),h:p.h??hexLch(g.base).h};
  let i=clamp(Math.floor(t*(g.nodes.length-1))+1,1,g.nodes.length-1);
  // On a dark-to-light curve, order by L rather than clamping the clicked position to a segment.
  if(g.nodes.every((n,j)=>j===0||n.l>=g.nodes[j-1].l)){const next=g.nodes.findIndex(n=>n.l>point.l);i=next<0?g.nodes.length:next}
  g.nodes.splice(i,0,point);selectedControl=i;invalidate()
}
function controlAtPointer(ev){
 if(!lastComputed)return null;
 const pos=pointerPoint(ev,graph),gg=geom(graph.getBoundingClientRect().width,graph.getBoundingClientRect().height);
 if(pos.x<gg.x||pos.x>gg.x+gg.ww||pos.y<gg.y||pos.y>gg.y+gg.hh)return null;
 if(lastComputed.nodes.some(n=>distance(pos,gg.point(n))<=12))return null;
 const near=nearestAlong(pos,lastComputed,gg);
 if(near.d>8||near.t<=.001||near.t>=.999)return null;
 return {t:near.t,p:lastComputed.sample(near.t)};
}
let graphDrag=null,hueDrag=null,openPlaneAt=null;
const graph=$("lcGraph"),hue=$("hueBar");
graph.addEventListener("pointerdown",ev=>{
  if(![0,2].includes(ev.button)||!lastComputed)return;graph.focus({preventScroll:true});let pos=pointerPoint(ev,graph),gg=geom(graph.getBoundingClientRect().width,graph.getBoundingClientRect().height),r=lastComputed;
  if(ev.button===2){
    const inside=pos.x>=gg.x&&pos.x<=gg.x+gg.ww&&pos.y>=gg.y&&pos.y<=gg.y+gg.hh;
    graphDrag={kind:"translate",start:pos,nodes:r.nodes.map(n=>({...n})),moved:false,inside};
    graph.classList.add("translating");
  }else{
    const hits=r.nodes.map((p,i)=>({i,d:distance(pos,gg.point(p))})).filter(p=>p.d<=12).sort((a,b)=>a.d-b.d||a.i-b.i);
    if(hits.length){const near=hits.filter(p=>p.d<=hits[0].d+4),i=near.findIndex(p=>p.i===selectedControl);
      const hit=(i>=0&&(ev.shiftKey||ev.altKey)?near[(i+1)%near.length]:near.find(p=>p.i===selectedControl))||near[0];
      graphDrag={kind:"control",i:hit.i};selectedControl=hit.i;hoveredControl=hit.i;
    }
  }
  if(graphDrag){graph.setPointerCapture(ev.pointerId);invalidate(false,false);ev.preventDefault()}
});
graph.addEventListener("pointermove",ev=>{
  if(!graphDrag)return;let p=pointerPoint(ev,graph),gg=geom(graph.getBoundingClientRect().width,graph.getBoundingClientRect().height);
  if(graphDrag.kind==="control")moveControl(graphDrag.i,gg.from(p.x,p.y));
  else if(graphDrag.kind==="translate"){
    const dx=p.x-graphDrag.start.x,dy=p.y-graphDrag.start.y;
    if(!graphDrag.moved&&Math.hypot(dx,dy)<2)return;
    graphDrag.moved=true;if(!graphDrag.inside)return;const g=active();if(adjustLocked(g))return;ensureCurve(g);
    g.nodes=translatedNodes(graphDrag.nodes,dx/gg.ww,-dy/gg.hh*chromaViewMax);invalidate();
  }
});
function endGraph(e){const was=graphDrag;graphDrag=null;graph.classList.remove("translating");invalidate();
 if(e.type==="pointerup"&&was?.kind==="translate"&&!was.moved){
   const gg=geom(graph.getBoundingClientRect().width,graph.getBoundingClientRect().height);
   const hits=was.nodes.map((n,i)=>({i,d:distance(was.start,gg.point(n))})).filter(p=>p.d<=12).sort((a,b)=>a.d-b.d||a.i-b.i);
   const near=hits.filter(p=>p.d<=hits[0].d+4),hit=near.find(p=>p.i===selectedControl)||near[0];
   if(hit)openDetail("control",hit.i,e.clientX,e.clientY,graph);else openPlaneAt?.(e.clientX,e.clientY);
 }
}
graph.addEventListener("pointerup",endGraph);graph.addEventListener("pointercancel",endGraph);
graph.addEventListener("contextmenu",ev=>ev.preventDefault());
graph.addEventListener("dblclick",ev=>{
  if(ev.button!==0||!lastComputed)return;const at=controlAtPointer(ev);if(at)insertControl(at.t,at.p)
});
graph.addEventListener("pointermove",ev=>{
  if(graphDrag||!lastComputed)return;const pos=pointerPoint(ev,graph),gg=geom(graph.getBoundingClientRect().width,graph.getBoundingClientRect().height);
  const hit=lastComputed.nodes.map((n,i)=>({i,d:distance(pos,gg.point(n))})).sort((a,b)=>a.d-b.d)[0];
  updateLinkHover(hit&&hit.d<=12?hit.i:-1)
});
graph.addEventListener("pointerleave",()=>updateLinkHover(-1));
let hueCycle=null,hueStart=null;
const pointKey=p=>p.kind+":"+p.i;
hue.addEventListener("pointerdown",ev=>{
 if(ev.button!==0||!lastComputed)return;hue.focus({preventScroll:true});const pos=pointerPoint(ev,hue),w=hue.getBoundingClientRect().width,hg=hueGeometry(w);
 if(pos.x<hg.x-6||pos.x>hg.x+hg.ww+6||pos.y<HUE_TOP-4||pos.y>HUE_TOP+HUE_HEIGHT+4)return;
 const g=active(),all=controlHueMarkers(g,lastComputed,w);
 let hits=all.map(p=>({...p,d:distance(p,pos)})).filter(p=>p.d<=8).sort((a,b)=>a.d-b.d||a.i-b.i);
 if(ev.shiftKey||ev.altKey){const control=hits.filter(p=>p.kind==="control");if(control.length)hits=control}
 const selected=controlChosen(g)?"control:"+selectedControl:"";
 let target=null;
 if(hits.length){
   const same=hits.filter(p=>p.d<=hits[0].d+5),signature=same.map(pointKey).sort().join(",");
   if(hueCycle&&signature===hueCycle.signature&&Math.abs(pos.x-hueCycle.x)<5&&performance.now()-hueCycle.time<900){const index=same.findIndex(p=>pointKey(p)===selected);target=same[(index+1)%same.length]}
   else target=same.find(p=>pointKey(p)===selected)||same[0];
   hueCycle={signature,x:pos.x,time:performance.now()};
 }else{target=all.find(p=>pointKey(p)===selected);hueCycle=null}
 if(!target)return;
 selectedControl=target.i;hoveredControl=target.i;hueDrag={control:target.i};
 hueStart={x:pos.x,moved:false};hue.setPointerCapture(ev.pointerId);invalidate(false,false);ev.preventDefault();
});
hue.addEventListener("pointermove",ev=>{
 if(hueDrag===null)return;const pos=pointerPoint(ev,hue);if(hueStart&&!hueStart.moved){if(Math.abs(pos.x-hueStart.x)<2)return;hueStart.moved=true;hueCycle=null}
 const h=hueGeometry(hue.getBoundingClientRect().width).from(pos.x);
 if(typeof hueDrag==="object")changeControlHue(hueDrag.control,h)
});
hue.addEventListener("pointermove",ev=>{
 if(hueDrag!==null||!lastComputed)return;const pos=pointerPoint(ev,hue),w=hue.getBoundingClientRect().width;
 const controls=controlHueMarkers(active(),lastComputed,w).map(p=>({...p,label:(active().mode==="anchors"||active().mode==="base"?anchorLabels[p.i]:"制御点 "+(p.i+1))+" · "+mapGamut(p.n).hex+" · "+p.n.h.toFixed(1)+"°"}));
 const hit=controls.map(p=>({...p,d:distance(p,pos)})).sort((x,y)=>x.d-y.d||x.i-y.i)[0];
 hue.title=hit&&hit.d<8?"制御点 "+(hit.i+1)+"（右クリックで詳細・重なった点は再クリックで切替）":"色相バー：制御点をドラッグして調整";
});
hue.addEventListener("pointermove",ev=>{
  if(hueDrag!==null||!lastComputed)return;const pos=pointerPoint(ev,hue),marks=controlHueMarkers(active(),lastComputed,hue.getBoundingClientRect().width);
  const hits=marks.map(m=>({...m,d:distance(pos,m)})).filter(m=>m.d<=8).sort((a,b)=>a.d-b.d);
  updateLinkHover(hits.find(m=>m.i===selectedControl)?.i??hits[0]?.i??-1)
});
hue.addEventListener("pointerleave",()=>updateLinkHover(-1));
hue.addEventListener("contextmenu",e=>{
 e.preventDefault();e.stopPropagation();if(!lastComputed)return;
 const pos=pointerPoint(e,hue),hits=controlHueMarkers(active(),lastComputed,hue.getBoundingClientRect().width).map(m=>({...m,d:distance(pos,m)})).filter(m=>m.d<=8).sort((a,b)=>a.d-b.d||a.i-b.i);
 const hit=hits.find(m=>m.i===selectedControl)||hits[0];if(hit)openDetail("control",hit.i,e.clientX,e.clientY,hue);else openPlaneAt?.(e.clientX,e.clientY);
});
function endHue(){hueDrag=null;hueStart=null}
hue.addEventListener("pointerup",endHue);hue.addEventListener("pointercancel",endHue);
/* Discrete sample positions: independent of L-C/H control point editing. */
const sampleBar=$("sampleBar");
let sampleDrag=null,sampleStart=null,sampleCycle=null;
function sampleGeometry(w){const x=10,ww=Math.max(1,w-20);return {x,ww,to:t=>x+clamp(t)*ww,from:x0=>clamp((x0-x)/ww)}}
function sampleMarkers(r,w){const sg=sampleGeometry(w);return r.colors.map(c=>({x:sg.to(c.t),y:27,c,i:c.i}))}
function renderSampleBar(g,r){
 const {ctx,w,h}=canvasContext(sampleBar),sg=sampleGeometry(w);ctx.clearRect(0,0,w,h);
 // Evaluate the actual continuous palette function rather than interpolating exported swatches.
 for(let x=0;x<Math.ceil(sg.ww);x++){ctx.fillStyle=r.get(clamp((x+.5)/sg.ww),0,null).hex;ctx.fillRect(sg.x+x,2,1.2,22)}
 ctx.strokeStyle="#747d8b";ctx.lineWidth=1;ctx.strokeRect(sg.x,2,sg.ww,22);
 const chosen=!controlChosen(g),marks=sampleMarkers(r,w);
 function marker(p,selected=false){
   const x=p.x;ctx.beginPath();ctx.moveTo(x,2);ctx.lineTo(x,25);ctx.strokeStyle="#121212";ctx.lineWidth=selected?4:2.5;ctx.stroke();
   ctx.beginPath();ctx.moveTo(x,2);ctx.lineTo(x,25);ctx.strokeStyle=selected?"#ffffff":"#ddd";ctx.lineWidth=selected?2:1;ctx.stroke();
   ctx.beginPath();ctx.moveTo(x,22);ctx.lineTo(x-5.5,34);ctx.lineTo(x+5.5,34);ctx.closePath();ctx.fillStyle=p.c.hex;ctx.fill();ctx.strokeStyle=selected?"#ffffff":"#8c99bc";ctx.lineWidth=selected?2:1;ctx.stroke();
 }
 for(const p of marks)if(!chosen||p.i!==selectedSample)marker(p);
 if(chosen&&marks[selectedSample])marker(marks[selectedSample],true);
}
function hitSamples(pos,r,w){if(pos.y<0||pos.y>37)return [];return sampleMarkers(r,w).map(p=>({...p,d:Math.abs(p.x-pos.x)})).filter(p=>p.d<=9).sort((a,b)=>a.d-b.d||a.i-b.i)}
function chooseSampleHit(pos,cycle=true){
 if(!lastComputed)return null;
 const hits=hitSamples(pos,lastComputed,sampleBar.getBoundingClientRect().width);
 if(!hits.length)return null;
 const near=hits.filter(p=>p.d<=hits[0].d+4),signature=near.map(p=>p.i).sort((a,b)=>a-b).join(",");
 let target=near.find(p=>!controlChosen()&&p.i===selectedSample)||near[0];
 if(cycle&&sampleCycle&&signature===sampleCycle.signature&&Math.abs(pos.x-sampleCycle.x)<5&&performance.now()-sampleCycle.time<900){
   const current=near.findIndex(p=>p.i===selectedSample);target=near[(current+1)%near.length];
 }
 sampleCycle={signature,x:pos.x,time:performance.now()};return target;
}
sampleBar.addEventListener("pointerdown",e=>{
 if(e.button!==0)return;
 const pos=pointerPoint(e,sampleBar),hit=chooseSampleHit(pos);
 if(!hit)return;
 sampleBar.focus({preventScroll:true});selectSample(hit.i);sampleDrag=hit.i;sampleStart={x:pos.x,moved:false};
 sampleBar.setPointerCapture(e.pointerId);invalidate(false,false);e.preventDefault();
});
sampleBar.addEventListener("pointermove",e=>{
 if(!lastComputed)return;
 const pos=pointerPoint(e,sampleBar),sg=sampleGeometry(sampleBar.getBoundingClientRect().width);
 if(sampleDrag!==null){
   if(sampleStart&&!sampleStart.moved){if(Math.abs(pos.x-sampleStart.x)<2)return;sampleStart.moved=true;sampleCycle=null}
   moveSample(sampleDrag,sg.from(pos.x));return;
 }
 const hits=hitSamples(pos,lastComputed,sampleBar.getBoundingClientRect().width),p=hits.find(p=>!controlChosen()&&p.i===selectedSample)||hits[0];
 sampleBar.title=p?"採用色 "+(p.i+1)+"（右クリックで詳細）":"採用点をドラッグして曲線上の位置を調整";
});
function endSample(){sampleDrag=null;sampleStart=null}
for(const type of ["pointerup","pointercancel","lostpointercapture"])sampleBar.addEventListener(type,endSample);
sampleBar.addEventListener("keydown",e=>{
 if(e.key==="Delete"&&!e.isComposing&&!controlChosen()){e.preventDefault();deleteAdoptedColor(selectedSample);return}
  if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"].includes(e.key))return;
 e.preventDefault();selectSample(selectedSample);const g=active(),s=g.samples[selectedSample];
 if(e.key==="ArrowUp"||e.key==="ArrowDown"){selectSample(selectedSample+(e.key==="ArrowUp"?-1:1));invalidate(false,false);return}
 moveSample(selectedSample,e.key==="Home"?0:e.key==="End"?1:s.t+(e.shiftKey?.01:.001)*(e.key==="ArrowLeft"?-1:1));
});
function setupSampleMenu(){
 const menu=$("sampleMenu"),button=$("sampleMenuButton");
 function close(restore=false){menu.hidden=true;button.setAttribute("aria-expanded","false");if(restore)button.focus()}
 function openAt(x,y,keyboard=false){
  menu.hidden=false;button.setAttribute("aria-expanded","true");menu.style.left="0px";menu.style.top="0px";
  const r=menu.getBoundingClientRect();menu.style.left=clamp(x,8,Math.max(8,innerWidth-r.width-8))+"px";menu.style.top=clamp(y,8,Math.max(8,innerHeight-r.height-8))+"px";
  if(keyboard)menu.querySelector("button:not(:disabled)")?.focus();
 }
 button.addEventListener("click",e=>{if(!menu.hidden){close();return}const r=button.getBoundingClientRect();openAt(r.right-210,r.bottom+4,e.detail===0)});
 sampleBar.addEventListener("contextmenu",e=>{e.preventDefault();const hit=chooseSampleHit(pointerPoint(e,sampleBar),false);if(hit)openDetail("sample",hit.i,e.clientX,e.clientY,sampleBar);else openAt(e.clientX,e.clientY)});
 sampleBar.addEventListener("keydown",e=>{if(e.key==="ContextMenu"||(e.key==="F10"&&e.shiftKey)){e.preventDefault();const r=sampleBar.getBoundingClientRect(),x=sampleGeometry(r.width).to(active().samples[selectedSample].t);openDetail("sample",selectedSample,r.left+x,r.bottom,sampleBar)}});
 document.addEventListener("pointerdown",e=>{if(!menu.hidden&&!menu.contains(e.target)&&!button.contains(e.target))close()});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!menu.hidden){e.preventDefault();close(true)}});
 menu.addEventListener("click",e=>{if(e.target.closest("button")&&!e.target.closest("button").disabled)close()});
 window.addEventListener("resize",()=>close());
}
/* Local texture import and OKLab palette extraction */
function imageColors(data){
  const freq=new Map();for(let i=0;i<data.data.length;i+=4){if(!data.data[i+3])continue;const v=(data.data[i]<<16)|(data.data[i+1]<<8)|data.data[i+2];freq.set(v,(freq.get(v)||0)+1)}
  // Use exact colors for pixel art. For extremely varied photos, bin to a weighted 5-bit RGB grid.
  if(freq.size>8192){
    const bins=new Map();for(let [v,n] of freq){const r=v>>>16,g=(v>>>8)&255,b=v&255,k=((r>>3)<<10)|((g>>3)<<5)|(b>>3),e=bins.get(k)||[0,0,0,0];e[0]+=r*n;e[1]+=g*n;e[2]+=b*n;e[3]+=n;bins.set(k,e)}
    return [...bins.values()].map(([r,g,b,n])=>({lab:rgbToLab([r/n/255,g/n/255,b/n/255]),n,hex:rgbHex([r/n/255,g/n/255,b/n/255])}));
  }
  return [...freq].map(([v,n])=>{const rgb=[(v>>>16)/255,((v>>>8)&255)/255,(v&255)/255];return {lab:rgbToLab(rgb),n,hex:rgbHex(rgb)}});
}
const labDist=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
function extractColors(data,count){
  const all=imageColors(data);if(!all.length)return [];
  if(all.length<=count)return all.sort((a,b)=>a.lab[0]-b.lab[0]).map(p=>p.hex);
  count=Math.min(count,all.length);
  let centers=[all.reduce((a,b)=>b.n>a.n?b:a).lab],dists=all.map(()=>Infinity);
  while(centers.length<count){
    const last=centers[centers.length-1];let best=0,max=-1;
    all.forEach((v,i)=>{dists[i]=Math.min(dists[i],labDist(v.lab,last));const value=dists[i]*Math.sqrt(v.n);if(value>max){max=value;best=i}});
    centers.push(all[best].lab);
  }
  for(let step=0;step<12;step++){
    const sums=centers.map(()=>[0,0,0,0]);
    for(let v of all){let best=0,d=Infinity;centers.forEach((c,i)=>{const q=labDist(c,v.lab);if(q<d){d=q;best=i}});for(let k=0;k<3;k++)sums[best][k]+=v.lab[k]*v.n;sums[best][3]+=v.n}
    centers=centers.map((c,i)=>sums[i][3]?sums[i].slice(0,3).map(v=>v/sums[i][3]):c);
  }
  return [...new Set(centers.sort((a,b)=>a[0]-b[0]).map(l=>mapGamut(labToLch(l)).hex))];
}
function indexMap(data,pal){
  const mapped=new Int8Array(data.width*data.height);mapped.fill(-1);
  if(!pal.length)return mapped;
  const labs=pal.map(x=>rgbToLab(hexRgb(x))),lut=new Map();
  for(let n=0,i=0;n<mapped.length;n++,i+=4){
    if(!data.data[i+3])continue;const r=data.data[i],g=data.data[i+1],b=data.data[i+2],key=(r<<16)|(g<<8)|b;
    let idx=lut.get(key);if(idx===undefined){const lab=rgbToLab([r/255,g/255,b/255]);let best=Infinity;idx=0;labs.forEach((p,j)=>{const d=labDist(lab,p);if(d<best){best=d;idx=j}});lut.set(key,idx)}
    mapped[n]=idx
  }
  return mapped;
}
function recolor(data,pal,sourcePal=sourcePalette,mapped=sourceMap){
  if(!sourcePal.length||!pal.length||!mapped)return new ImageData(new Uint8ClampedArray(data.data),data.width,data.height);
  let out=new Uint8ClampedArray(data.data),rgb=pal.map(x=>hexRgb(x).map(v=>Math.round(v*255)));
  for(let n=0,i=0;n<mapped.length;n++,i+=4){let idx=mapped[n];if(idx<0)continue;let q=sourcePal.length===1?Math.floor(pal.length/2):Math.round(idx*(pal.length-1)/(sourcePal.length-1));out.set(rgb[q],i)}
  return new ImageData(out,data.width,data.height)
}
// Tint the inner one-pixel silhouette while preserving image dimensions and alpha.
function applyItemOutline(data,hexes,mapped=null,sourceCount=0){
  const colors=(Array.isArray(hexes)?hexes:[hexes]).filter(h=>HEX.test(h));if(!colors.length)return data;
  const bytes=data.data,w=data.width,h=data.height;let transparent=false;
  for(let i=3;i<bytes.length;i+=4)if(bytes[i]===0){transparent=true;break}
  if(!transparent)return data;
  const out=new Uint8ClampedArray(bytes),rgb=colors.map(hex=>hexRgb(hex).map(v=>Math.round(v*255)));
  const empty=(x,y)=>x<0||y<0||x>=w||y>=h||bytes[4*(y*w+x)+3]===0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=4*(y*w+x);if(bytes[i+3]&&(empty(x-1,y)||empty(x+1,y)||empty(x,y-1)||empty(x,y+1))){const rank=mapped&&sourceCount>1?clamp(mapped[i/4]/(sourceCount-1)):0;out.set(rgb[Math.round(rank*(rgb.length-1))],i)}}
  return new ImageData(out,w,h);
}
function buildSourcePaletteMap(sourcePal,main,outlines,marked){
 const groups=[[],[]],map=Array(sourcePal.length).fill(null),selected=marked instanceof Set?marked:new Set(marked||[]);
 sourcePal.forEach((h,i)=>groups[selected.has(h.toUpperCase())?1:0].push(i));
 for(let kind=0;kind<2;kind++){const ids=groups[kind],target=kind?outlines:main;if(!target.length)continue;
  ids.forEach((id,i)=>{const j=ids.length===1?Math.round((target.length-1)/2):Math.round(i*(target.length-1)/(ids.length-1));map[id]=target[j]});
 }
 return map;
}
function recolorSourceRoles(data,main,outlines,sourcePal,mapped,marked){
 if(!sourcePal.length||!mapped)return data;
 const colors=buildSourcePaletteMap(sourcePal,main,outlines,marked).map(h=>h?hexRgb(h).map(v=>Math.round(v*255)):null);
 const out=new Uint8ClampedArray(data.data);
 for(let n=0,i=0;n<mapped.length;n++,i+=4){const k=mapped[n];if(k>=0&&colors[k]&&out[i+3])out.set(colors[k],i)}
 return new ImageData(out,data.width,data.height);
}
function recolorGroup(data,g,r=computeRamp(g),sourcePal=sourcePalette,mapped=sourceMap){return recolorSourceRoles(data,r.colors.map(c=>c.hex),outlineColors(g,r),sourcePal,mapped,sourceOutlineColors)}
/* Partial replacement uses exact original RGB, never cascading replacements. */
function validatePartialRules(raw){
 if(!Array.isArray(raw))return undefined;
 return raw.slice(0,32).filter(r=>r&&typeof r==="object").map(r=>({
  mode:r.mode==="palette"?"palette":"colors",
  sourceId:typeof r.sourceId==="string"?r.sourceId:"",
  targetId:typeof r.targetId==="string"?r.targetId:"",
  colors:Array.isArray(r.colors)?[...new Set(r.colors.filter(h=>typeof h==="string"&&HEX.test(h)).map(h=>h.toUpperCase()))].slice(0,512):[]
 }));
}
function partialPaletteMapping(g){
 if(!Array.isArray(g?.partialRules))return null;
 const map=new Map(),overlap=new Set(),byId=new Map(groups.map(v=>[v.id,v]));
 for(const rule of g.partialRules){
  const target=byId.get(rule.targetId);if(!target)continue;
  const ramp=computeRamp(target),main=ramp.colors.map(c=>c.hex),outlines=outlineColors(target,ramp);
  let from,marked;
  if(rule.mode==="palette"){
   const src=byId.get(rule.sourceId);if(!src)continue;
   const r=computeRamp(src),o=outlineColors(src,r);from=[...o,...r.colors.map(c=>c.hex)];marked=new Set(o.map(h=>h.toUpperCase()));
  }else{
   from=rule.colors.slice().sort((a,b)=>hexLch(a).l-hexLch(b).l);marked=sourceOutlineColors;
  }
  const dest=buildSourcePaletteMap(from,main,outlines,marked);
  from.forEach((h,i)=>{h=h.toUpperCase();if(!dest[i])return;if(map.has(h)){overlap.add(h);return}map.set(h,dest[i].toUpperCase())});
 }
 return {entries:[...map],overlap:[...overlap]};
}
function recolorExactMap(data,entries){
 const map=new Map(entries.map(([a,b])=>[parseInt(a.slice(1),16),hexRgb(b).map(v=>Math.round(v*255))]));
 const out=new Uint8ClampedArray(data.data);
 for(let i=0;i<out.length;i+=4){if(!out[i+3])continue;const rgb=map.get((out[i]<<16)|(out[i+1]<<8)|out[i+2]);if(rgb)out.set(rgb,i)}
 return new ImageData(out,data.width,data.height);
}
function comparisonImage(data,g,r=computeRamp(g)){
 const partial=partialPaletteMapping(g);
 return partial?recolorExactMap(data,partial.entries):recolorGroup(data,g,r);
}
function toggleSourceOutline(h){
 h=h.toUpperCase();if(sourceOutlineColors.has(h))sourceOutlineColors.delete(h);else sourceOutlineColors.add(h);
 sourceRoleVersion++;for(const b of document.querySelectorAll("#previews .source-outline-swatch"))b.setAttribute("aria-pressed",String(sourceOutlineColors.has(b.dataset.sourceColor.toUpperCase())));renderSourceSwatches();invalidate(false,true)
}
function sourceOutlineSwatch(h){
 const b=document.createElement("button");b.type="button";b.className="source-outline-swatch";b.style.background=h;
 b.dataset.sourceColor=h;b.setAttribute("aria-pressed",String(sourceOutlineColors.has(h.toUpperCase())));b.title=h+" / 輪郭色を切替";b.setAttribute("aria-label",h+" 輪郭色");b.onclick=e=>{e.stopPropagation();toggleSourceOutline(h)};return b;
}
function renderSourceSwatches(){ if(!$("extractDialog").open)$("sourcePalette").replaceChildren(...sourcePalette.map(sourceOutlineSwatch)) }

function refreshSource(){
  if(!source)return;
  const n=clamp(Math.floor(getNum("extractCount",7)),2,32);$("extractCount").value=n;
  sourcePalette=extractColors(source.data,n);sourceOutlineColors=new Set([...sourceOutlineColors].filter(h=>sourcePalette.includes(h)));sourceMap=indexMap(source.data,sourcePalette);sourceVersion++;assetsVersion++;
  renderSourceSwatches();
  $("sourceHint").textContent=sourcePalette.length?sourcePalette.length+" 色を抽出。候補画像は暗→明の順位で置換。":"不透明な色がありません。";
  invalidate(false)
}
function canvasFromData(data){let c=document.createElement("canvas");c.width=data.width;c.height=data.height;c.getContext("2d").putImageData(data,0,0);return c}
function setSource(data,name,pal=null,outlines=[]){
  source={data,name};sourceOutlineColors=new Set((Array.isArray(outlines)?outlines:[]).filter(h=>HEX.test(h)).map(h=>h.toUpperCase()));sourceVersion++;assetsVersion++;
  $("imageInfo").textContent=name+" · "+data.width+"×"+data.height+" px";
  if(pal&&pal.length){sourcePalette=pal;sourceMap=indexMap(source.data,pal);sourceOutlineColors=new Set([...sourceOutlineColors].filter(h=>sourcePalette.includes(h)));renderSourceSwatches();$("sourceHint").textContent=pal.length+" 色を復元。"}
  else{const exact=imageColors(data);if(exact.length<=32&&exact.length>0){sourcePalette=exact.sort((a,b)=>a.lab[0]-b.lab[0]).map(p=>p.hex);sourceMap=indexMap(source.data,sourcePalette);$("extractCount").value=Math.max(2,sourcePalette.length);renderSourceSwatches();$("sourceHint").textContent=sourcePalette.length+" 色"}else refreshSource()}
  invalidate(false)
}
async function readImageFile(file){
  let bmp;try{bmp=await createImageBitmap(file)}catch(e){throw Error("画像を読み込めませんでした")}
  try{
    if(!bmp.width||!bmp.height||bmp.width*bmp.height>4_194_304)throw Error("試作版は最大419万ピクセルの画像に対応しています");
    const c=document.createElement("canvas");c.width=bmp.width;c.height=bmp.height;let ctx=c.getContext("2d",{willReadFrequently:true});ctx.drawImage(bmp,0,0);
    setSource(ctx.getImageData(0,0,c.width,c.height),file.name);setStatus("画像を読み込みました")
  }finally{bmp.close()}
}
async function demoTexture(){
 const spec=DEMO_PROJECT.source,img=new Image(),version=sourceVersion;img.src=spec.png;
 try{await img.decode();if(projectClosed||version!==sourceVersion)return;const c=document.createElement("canvas");c.width=spec.width;c.height=spec.height;const ctx=c.getContext("2d");ctx.drawImage(img,0,0);setSource(ctx.getImageData(0,0,c.width,c.height),spec.name,spec.palette.slice(),spec.outlines.slice())}catch(e){setStatus("デモ画像の読み込みに失敗: "+e.message)}
}
function addVariant(snapshot=active(),label=null){
  if(!roomForGroup())return false;
  const p=parentOf(snapshot),siblings=childrenOf(p.id);let n=1;
  while(siblings.some(v=>v.name==="ヴァリアント "+n))n++;
  const variant=structuredClone(snapshot);variant.id=uid();for(const r of variant.partialRules||[])if(r.targetId===snapshot.id)r.targetId=variant.id;variant.parentId=p.id;variant.name=label||"ヴァリアント "+n;delete variant.legacyOrphan;
  groups.push(variant);collapsedParents.delete(p.id);if(comparisonMode==="fixed")fixedComparisonOrder=[...fixedOrder(),paletteKey(variant.id)];assetsVersion++;invalidate();setStatus("ヴァリアントを追加しました");return true;
}
function exportPng(data,name){canvasFromData(data).toBlob(b=>{if(b)download(b,safeName(name)+".png")})}
function safeName(s){return String(s).trim().replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").slice(0,80)||"tessera"}
let generatedSaveBusy=false;
 async function saveGeneratedFile(blob,name,mime=blob.type){
  if(nativeProjectFiles()){
   if(generatedSaveBusy)return false;generatedSaveBusy=true;
   try{if(!(blob instanceof Blob))blob=new Blob([blob],{type:mime});if(blob.size>32*1024*1024)throw Error("ファイルは最大32MiBです");
    const data=Array.from(new Uint8Array(await blob.arrayBuffer()));const path=await window.__TAURI_INTERNALS__.invoke("save_generated_file",{filename:name,data});if(!path)return false;setStatus("ファイルを保存しました");return true
   }catch(e){setStatus("ファイルの保存に失敗: "+e);return false}finally{generatedSaveBusy=false}
  }
  const u=URL.createObjectURL(blob),a=document.createElement("a");a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1500);return true
 }
 function download(blob,name){return saveGeneratedFile(blob,name)}

function effectiveZoom(){const raw=$("zoom").value;if(raw!=="fit")return Number(raw)||8;if(!source)return 8;const root=$("previews"),n=clamp(currentComparisonOrder().length,1,Math.max(1,Math.floor(root.clientWidth/220))),width=Math.min(400,Math.floor((root.clientWidth-(n-1)*12)/n)-28),height=Math.min(330,root.clientHeight-78);return Math.max(1,Math.min(64,Math.floor(width/source.data.width),Math.floor(height/source.data.height)))}
let previewDrag=null,lastPreviewKey="",lastPreviewLayoutKey="",lastPreviewFamily=null,previewFocusKey=null,previewRevealKey=null;
function reorderPreview(key,beforeKey){
 const order=currentComparisonOrder(),next=order.filter(k=>k!==key);
 if(!order.includes(key))return;
 const i=beforeKey===null?next.length:next.indexOf(beforeKey);
 next.splice(i<0?next.length:i,0,key);
 if(order.join("\u0000")===next.join("\u0000"))return;
 updateComparisonOrder(next);
}
function addPaletteComparison(id,beforeKey=null){
 if(!groups.some(g=>g.id===id))return;
 const order=currentComparisonOrder().slice(),key=paletteKey(id);
 if(comparisonMode==="family"){comparisonScroll.set("fixed",$("previews").scrollLeft);comparisonMode="fixed";}
 if(!order.includes(key)){const at=beforeKey===null?-1:order.indexOf(beforeKey);order.splice(at<0?order.length:at,0,key);}
 fixedComparisonOrder=order;previewRevealKey=key;refreshCompareTargets();persist();lastPreviewKey="";invalidate(false,true);
}
let partialMenuId=null,partialMenuSignature="",partialColorCache={version:-1,colors:[]};
function exactSourceChoices(){
 if(!source)return [];
 if(partialColorCache.version===sourceVersion)return partialColorCache.colors;
 const counts=new Map(),d=source.data.data;
 for(let i=0;i<d.length;i+=4){if(!d[i+3])continue;const k=(d[i]<<16)|(d[i+1]<<8)|d[i+2];counts.set(k,(counts.get(k)||0)+1)}
 const colors=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,512).map(([k])=>"#"+k.toString(16).padStart(6,"0").toUpperCase()).sort((a,b)=>hexLch(a).l-hexLch(b).l);
 partialColorCache={version:sourceVersion,colors,total:counts.size};return colors;
}
function closePartialMenu(){
 partialMenuId=null;partialMenuSignature="";$("partialMenu").hidden=true;
}
function openPartialMenu(id){
 if(projectClosed||!groups.some(g=>g.id===id))return;
 partialMenuId=id;partialMenuSignature="";const m=$("partialMenu");m.hidden=false;renderPartialMenu(true);
 m.style.left=Math.max(8,innerWidth-m.offsetWidth-22)+"px";m.style.top=Math.max(8,Math.min(80,innerHeight-m.offsetHeight-8))+"px";
}
function editPartialRules(change){
 const g=groups.find(v=>v.id===partialMenuId);if(!g||projectClosed||adjustSession||historyDrag)return;
 historyObserve();change(g);historyObserve();partialMenuSignature="";invalidate();renderPartialMenu(true);
}
function renderPartialMenu(force=false){
 const m=$("partialMenu");if(m.hidden)return;const g=groups.find(v=>v.id===partialMenuId);if(!g||projectClosed){closePartialMenu();return}
 const signature=JSON.stringify([g.id,g.name,g.partialRules,groups.map(v=>[v.id,v.name,v.parentId]),sourceVersion,[...sourceOutlineColors]]);
 const mapping=partialPaletteMapping(g);
 $("partialSummary").textContent=mapping?(mapping.overlap.length?"重複 "+mapping.overlap.length+" 色：上のルールを優先":"指定色 "+mapping.entries.length+" 色"):"全体置換";
 if(!force&&signature===partialMenuSignature)return;partialMenuSignature=signature;
 $("partialTitle").textContent=fullName(g)+" / 部分置換";
 const rs=$("partialRules"),scroll=rs.scrollTop;rs.replaceChildren();
 const rules=g.partialRules||[],choices=exactSourceChoices();
 $("partialFull").hidden=!Array.isArray(g.partialRules);
 $("partialAdd").disabled=rules.length>=32||!!adjustSession;
 const selectPalette=(value,label,onchange)=>{
  const box=document.createElement("select");box.className="partial-palette-drop";box.dataset.partialDrop="true";box.setAttribute("aria-label",label);box.append(new Option("選択…",""));
  for(const p of orderedRows())box.append(new Option(fullName(p),p.id));box.value=value;
  box.onchange=()=>onchange(box.value);return box;
 };
 rules.forEach((rule,i)=>{
  const panel=document.createElement("section");panel.className="partial-rule";panel.dataset.ruleIndex=String(i);
  const head=document.createElement("div");head.className="row";const label=document.createElement("span");label.textContent=String(i+1);
  const mode=document.createElement("select");mode.setAttribute("aria-label","置換元方式 "+(i+1));mode.append(new Option("元画像の色","colors"),new Option("素材パレット","palette"));mode.value=rule.mode;
  mode.onchange=()=>editPartialRules(v=>v.partialRules[i].mode=mode.value);
  const del=document.createElement("button");del.type="button";iconify(del,"x","置換ルールを削除 "+(i+1));del.onclick=()=>editPartialRules(v=>v.partialRules.splice(i,1));head.append(label,mode,del);panel.append(head);
  if(rule.mode==="palette")panel.append(selectPalette(rule.sourceId,"置換元 "+(i+1),id=>editPartialRules(v=>v.partialRules[i].sourceId=id)));
  else{
   const swatches=document.createElement("div");swatches.className="partial-source-swatches";
   for(const h of [...new Set([...choices,...rule.colors])]){
    const b=document.createElement("button");b.type="button";b.style.backgroundColor=h;b.title=h;b.setAttribute("aria-label","元色 "+h);b.setAttribute("aria-pressed",String(rule.colors.includes(h)));
    b.onclick=()=>editPartialRules(v=>{const c=v.partialRules[i].colors;const at=c.indexOf(h);if(at>=0)c.splice(at,1);else if(c.length<512)c.push(h)});swatches.append(b)
   }
   if(!choices.length){const p=document.createElement("span");p.textContent="元画像を開いてください";swatches.append(p)}
   panel.append(swatches);
  }
  const row=document.createElement("div");row.className="row";const arrow=document.createElement("span");arrow.textContent="→";row.append(arrow,selectPalette(rule.targetId,"置換先 "+(i+1),id=>editPartialRules(v=>v.partialRules[i].targetId=id)));panel.append(row);rs.append(panel)
 });
 rs.scrollTop=scroll;
}
function setupPartialMenu(){
 $("partialClose").onclick=closePartialMenu;
 $("partialAdd").onclick=()=>editPartialRules(g=>{if(!g.partialRules)g.partialRules=[];if(g.partialRules.length<32)g.partialRules.push({mode:"colors",sourceId:"",targetId:g.id,colors:[]})});
 $("partialFull").onclick=()=>editPartialRules(g=>{delete g.partialRules});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("partialMenu").hidden&&!document.querySelector(".palette-drag-ghost")){e.preventDefault();closePartialMenu()}});
 iconify($("partialClose"),"x","部分置換を閉じる");iconify($("partialAdd"),"plus","置換ルールを追加");
}
function setupPaletteDnd(){
 const list=$("groups"),pane=document.querySelector(".compare-pane"),previews=$("previews");
 let drag=null,suppressClick=false;
 function target(x,y){
   const partial=document.elementFromPoint(x,y)?.closest("[data-partial-drop]");
   for(const p of document.querySelectorAll(".partial-drop-target"))p.classList.toggle("partial-drop-target",p===partial);
   if(partial){partial.classList.add("partial-drop-target");pane.classList.remove("palette-drop-target");return {inside:false,partial}}
   const r=pane.getBoundingClientRect(),inside=x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;
   pane.classList.toggle("palette-drop-target",inside);
   for(const c of previews.querySelectorAll(".palette-insert-before"))c.classList.remove("palette-insert-before");
   let before=null;
   if(inside){const c=document.elementFromPoint(x,y)?.closest(".preview-card");if(c&&previews.contains(c)){const b=c.getBoundingClientRect(),next=x<b.left+b.width/2?c:c.nextElementSibling;before=next?.dataset.cardKey??null;next?.classList.add("palette-insert-before")}}
   return {inside,before};
 }
 function end(commit,e){
   const d=drag;if(!d)return;drag=null;
   const drop=d.active&&commit?target(e.clientX,e.clientY):null;
   if(d.active){lastNameClick=null;suppressClick=true;setTimeout(()=>suppressClick=false,0);d.ghost.remove();d.row.classList.remove("palette-dragging");}
   pane.classList.remove("palette-drop-target");for(const c of previews.querySelectorAll(".palette-insert-before"))c.classList.remove("palette-insert-before");
   if(list.hasPointerCapture(d.pointer))list.releasePointerCapture(d.pointer);
   for(const p of document.querySelectorAll(".partial-drop-target"))p.classList.remove("partial-drop-target");if(drop?.partial){drop.partial.value=d.id;drop.partial.dispatchEvent(new Event("change",{bubbles:true}))}else if(drop?.inside)addPaletteComparison(d.id,drop.before);
 }
 list.addEventListener("pointerdown",e=>{
   const row=e.target.closest(".group-row");if(e.button!==0||!row||e.target.closest("button,input")||drag)return;
   drag={id:row.dataset.groupId,row,pointer:e.pointerId,x:e.clientX,y:e.clientY,active:false,ghost:null};
 });
 document.addEventListener("pointermove",e=>{
   const d=drag;if(!d||e.pointerId!==d.pointer)return;
   if(!d.active&&Math.hypot(e.clientX-d.x,e.clientY-d.y)>=5){
     d.active=true;const g=d.row.cloneNode(true);g.classList.add("palette-drag-ghost");g.style.width=Math.min(d.row.getBoundingClientRect().width,300)+"px";g.removeAttribute("data-group-id");g.inert=true;g.setAttribute("aria-hidden","true");
     document.querySelector(".workspace").append(g);d.ghost=g;d.row.classList.add("palette-dragging");list.setPointerCapture(e.pointerId);
   }
   if(d.active){e.preventDefault();d.ghost.style.left=clamp(e.clientX+10,4,Math.max(4,innerWidth-d.ghost.offsetWidth-4))+"px";d.ghost.style.top=clamp(e.clientY+10,4,Math.max(4,innerHeight-d.ghost.offsetHeight-4))+"px";target(e.clientX,e.clientY)}
 },{passive:false});
 document.addEventListener("pointerup",e=>{if(drag?.pointer===e.pointerId)end(true,e)});
 document.addEventListener("pointercancel",e=>{if(drag?.pointer===e.pointerId)end(false,e)});
 list.addEventListener("lostpointercapture",e=>{if(drag?.pointer===e.pointerId)end(false,e)});
 list.addEventListener("click",e=>{if(suppressClick){e.stopImmediatePropagation();e.preventDefault()}},true);
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&drag?.active){e.preventDefault();e.stopImmediatePropagation();end(false,e)}},true);
 window.addEventListener("blur",()=>{if(drag)end(false,{})});
}
function setupPreviewDnd(){
 const root=$("previews"),reduce=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
 const cards=()=>[...root.querySelectorAll(".preview-card")];
 function createGhost(d){
   const ghost=d.card.cloneNode(true);
   for(const attr of ["data-preview","data-card-key","data-current"])ghost.removeAttribute(attr);
   ghost.setAttribute("aria-hidden","true");ghost.inert=true;ghost.classList.add("preview-ghost");
   ghost.style.width=d.rect.width+"px";ghost.style.height=d.rect.height+"px";
   const src=d.card.querySelectorAll("canvas"),dst=ghost.querySelectorAll("canvas");
   src.forEach((c,i)=>{if(dst[i])dst[i].getContext("2d").drawImage(c,0,0)});
   document.querySelector(".workspace").append(ghost);d.ghost=ghost;
   d.card.classList.add("preview-placeholder");root.classList.add("reordering");
 }
 function moveGhost(d){if(d.ghost){d.ghost.style.left=(d.x-d.offsetX)+"px";d.ghost.style.top=(d.y-d.offsetY)+"px"}}
 function movePlaceholder(d){
   const others=cards().filter(c=>c!==d.card),r=root.getBoundingClientRect();
   // Layout positions exclude temporary FLIP transforms.
   const before=others.find(c=>d.x<r.left+c.offsetLeft-root.scrollLeft+c.offsetWidth/2)||null;
   if(d.card.nextElementSibling===before||(before===null&&d.card===root.lastElementChild))return;
   const visual=new Map(others.map(c=>[c,c.getBoundingClientRect().left]));
   root.insertBefore(d.card,before);
   if(!reduce())for(const c of others){
     c.getAnimations().forEach(anim=>anim.cancel());
     const dx=visual.get(c)-c.getBoundingClientRect().left;
     if(Math.abs(dx)>1)c.animate([{transform:"translateX("+dx+"px)"},{transform:"translateX(0px)"}],{duration:160,easing:"cubic-bezier(.2,.75,.25,1)"});
   }
 }
 function tick(){
   const d=previewDrag;if(!d?.active)return;
   const r=root.getBoundingClientRect(),edge=56,x=d.x;
   const speed=x<r.left+edge?-Math.min(20,(r.left+edge-x)*.35):x>r.right-edge?Math.min(20,(x-r.right+edge)*.35):0;
   if(speed)root.scrollLeft+=speed;
   movePlaceholder(d);d.raf=requestAnimationFrame(tick);
 }
 function end(commit){
   const d=previewDrag;if(!d)return;previewDrag=null;cancelAnimationFrame(d.raf);
   if(d.active){
     if(commit){const next=cards().map(c=>c.dataset.cardKey);if(next.join("\u0000")!==d.original.join("\u0000"))updateComparisonOrder(next)}
     else{const map=new Map(cards().map(c=>[c.dataset.cardKey,c]));for(const k of d.original)if(map.has(k))root.append(map.get(k))}
     cards().forEach(c=>c.getAnimations().forEach(anim=>anim.cancel()));
     d.card.classList.remove("preview-placeholder");root.classList.remove("reordering");
     if(d.ghost){
       const r=d.card.getBoundingClientRect(),g=d.ghost.getBoundingClientRect();
       if(!reduce()&&commit){const anim=d.ghost.animate([{transform:"translate(0,0)",opacity:1},{transform:"translate("+(r.left-g.left)+"px,"+(r.top-g.top)+"px)",opacity:0}],{duration:130,easing:"ease-out"});anim.finished.catch(()=>{}).finally(()=>d.ghost.remove())}
       else d.ghost.remove();
     }
     previewFocusKey=d.key;
   }else if(commit&&d.card.dataset.preview!==sourceKey&&d.card.dataset.current!=="true"){
     previewFocusKey=d.key;chooseGroup(d.card.dataset.preview);
   }
   if(root.hasPointerCapture(d.pointer))root.releasePointerCapture(d.pointer);
   invalidate(false,true);
 }
 root.addEventListener("pointerdown",e=>{
   const header=e.target.closest(".preview-card-head"),card=header?.closest(".preview-card");
   if(e.button!==0||!card||e.target.closest("button")||previewDrag)return;
   const rect=card.getBoundingClientRect();
   previewDrag={key:card.dataset.cardKey,header,card,rect,pointer:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,offsetX:e.clientX-rect.left,offsetY:e.clientY-rect.top,active:false,original:currentComparisonOrder().slice(),raf:0};
   root.setPointerCapture(e.pointerId);header.focus({preventScroll:true});e.preventDefault();
 });
 root.addEventListener("pointermove",e=>{
   const d=previewDrag;if(!d||e.pointerId!==d.pointer)return;d.x=e.clientX;d.y=e.clientY;
   if(!d.active&&Math.hypot(d.x-d.startX,d.y-d.startY)>=5){d.active=true;createGhost(d);d.raf=requestAnimationFrame(tick)}
   if(d.active){moveGhost(d);movePlaceholder(d)}
 });
 root.addEventListener("pointerup",e=>{if(previewDrag?.pointer===e.pointerId)end(true)});
 root.addEventListener("pointercancel",e=>{if(previewDrag?.pointer===e.pointerId)end(false)});
 root.addEventListener("lostpointercapture",e=>{if(previewDrag?.pointer===e.pointerId)end(false)});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&previewDrag){e.preventDefault();e.stopImmediatePropagation();end(false)}},true);
 root.addEventListener("keydown",e=>{
   if(!e.target.matches(".preview-card-head"))return;
   if(e.key==="Enter"||e.key===" "){const card=e.target.closest(".preview-card");if(card.dataset.preview!=="source"){e.preventDefault();if(card.dataset.current!=="true"){previewFocusKey=card.dataset.cardKey;chooseGroup(card.dataset.preview)}}return}
   if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
   e.preventDefault();const key=e.target.closest(".preview-card").dataset.cardKey,order=currentComparisonOrder(),i=order.indexOf(key);
   const to=e.key==="Home"?0:e.key==="End"?order.length-1:clamp(i+(e.key==="ArrowLeft"?-1:1),0,order.length-1);if(i<0||to===i)return;
   previewFocusKey=key;reorderPreview(key,order.filter(k=>k!==key)[to]??null);
 });
}
function iconify(button,name,label){
 button.classList.add("tabler-button");button.setAttribute("aria-label",label);if(!button.title)button.title=label;
 const glyph=document.createElement("span");glyph.className="tabler-glyph";glyph.setAttribute("aria-hidden","true");glyph.style.maskImage='url("assets/tabler-icons/'+name+'.svg")';button.replaceChildren(glyph);
}
function setupTablerIcons(){for(const [id,name,label] of [["extractMaterial","photo-scan","画像からパレット抽出"],["extractOpen","photo","抽出する画像を開く"],["extractClose","x","閉じる"],["paletteBoardButton","palette","パレット一覧"],["exportPaletteBoard","file-type-png","パレット画像をPNG出力"],["closePaletteBoard","x","パレット一覧を閉じる"],["resetOutline","refresh","輪郭色を自動生成に戻す"],["closeProject","x","プロジェクトを閉じる"],["undoEdit","arrow-back-up","元に戻す (Ctrl+Z)"],["redoEdit","arrow-forward-up","やり直す (Ctrl+Y)"],["saveProject","device-floppy","プロジェクト保存"],["openProject","folder-open","プロジェクトを開く"],["exportAll","file-export","全パレット GPL出力"],["addGroup","plus","素材を追加"],["duplicateGroup","copy","複製"],["removeGroup","trash","削除"],["exportGroup","file-export","選択パレット GPL出力"],["importPalette","file-import","GPL読み込み"],["openImage","photo","画像を開く"],["demoImage","photo-scan","デモテクスチャ"],["compareTargetButton","list-check","比較対象"],["exportLive","file-type-png","現在画像 PNG出力"],["copyRamp","clipboard-copy","HEX一覧をコピー"],["copyHex","copy","HEXをコピー"],["closeAdjust","x","色調整を閉じて取消"]])iconify($(id),name,label)}
function previewCard(root,title,colors,data,opts={}){
  const card=document.createElement("article"),key=opts.id?paletteKey(opts.id):sourceKey,zoom=effectiveZoom();
  card.className="preview-card"+(opts.current?" current-preview":"");card.dataset.preview=opts.id||"source";card.dataset.cardKey=key;
  card.dataset.current=opts.current?"true":"false";card._previewData=data;card.style.width=Math.max(220,Math.min(420,(data?.width||0)*zoom+24))+"px";
  const header=document.createElement("div");header.className="preview-card-head";const label=document.createElement("span");label.textContent=title;label.title=label.textContent;header.append(label);
  if(opts.id){card.classList.add("editable-preview");card.setAttribute("aria-label",title);card.setAttribute("aria-current",opts.current?"true":"false");card.addEventListener("click",e=>{if(e.target.closest("button")||e.target.closest(".preview-card-head")||previewDrag||card.dataset.current==="true")return;previewFocusKey=key;chooseGroup(opts.id)})}
  if(!opts.id&&data){card.addEventListener("contextmenu",e=>{e.preventDefault();openSourceContext(e.clientX,e.clientY)});header.addEventListener("keydown",e=>{if(e.key==="ContextMenu"||(e.shiftKey&&e.key==="F10")){e.preventDefault();const r=header.getBoundingClientRect();openSourceContext(r.left,r.bottom)}})}
  if(opts.id){const part=document.createElement("button");part.type="button";part.className="partial-settings";iconify(part,"adjustments-horizontal","部分置換");part.onclick=()=>openPartialMenu(opts.id);header.append(part);
 card.addEventListener("contextmenu",e=>{e.preventDefault();openPartialMenu(opts.id)});header.addEventListener("keydown",e=>{if(e.key==="ContextMenu"||(e.shiftKey&&e.key==="F10")){e.preventDefault();openPartialMenu(opts.id)}});
 }
 if(data){const exp=document.createElement("button");iconify(exp,"file-type-png",title+" PNG出力");exp.onclick=()=>exportPng(card._previewData,title);header.append(exp)}
  const close=document.createElement("button");close.type="button";close.className="close-preview";iconify(close,"x",title+" を閉じる");close.onclick=()=>{toggleComparisonTarget(opts.id||sourceKey,false);lastPreviewKey="";previewFocusKey=null;$("compareTargetButton").focus({preventScroll:true})};header.append(close);
  header.tabIndex=0;header.setAttribute("aria-label",title+(opts.id?"。クリックで編集、":"。")+"ドラッグまたは左右矢印で並べ替え");header.title=opts.id?"クリックで編集・ドラッグで並べ替え":"ドラッグで並べ替え";card.append(header);
  const vp=document.createElement("div");vp.className="preview-viewport";
  if(data){const cvs=canvasFromData(data);cvs.style.width=data.width*zoom+"px";cvs.style.height=data.height*zoom+"px";vp.append(cvs)}
  else{const empty=document.createElement("p");empty.className="empty-text";empty.textContent="画像を読み込むと比較できます";vp.append(empty)}
  card.append(vp);
  const ramp=document.createElement("div");ramp.className="candidate-ramp";for(const [i,h] of (colors||[]).entries()){const sw=opts.id?document.createElement("i"):sourceOutlineSwatch(h);sw.style.background=h;if(opts.id)sw.title=h;if(opts.outlineCount&&i===opts.outlineCount-1)sw.className="outline-chip";ramp.append(sw)}if(!opts.id&&colors.length){const role=document.createElement("small");role.className="source-outline-label";role.textContent="輪郭色を指定";ramp.append(role)}card.append(ramp);root.append(card);return card;
}
function previewImageFor(c){return source?(c.partial?recolorExactMap(source.data,c.partial.entries):(window.liveComparisonPreview?.(c.colors,c.outlines)??recolorSourceRoles(source.data,c.colors,c.outlines,sourcePalette,sourceMap,sourceOutlineColors))):null}
function previewColorSignature(c){return JSON.stringify([c.colors,c.outlines,c.partial,sourceRoleVersion])}
function refreshPreviewCard(card,c,current){
 card.querySelector(".partial-settings")?.classList.toggle("ui-button-primary",!!c.partial);card.dataset.current=current?"true":"false";card.classList.toggle("current-preview",current);card.setAttribute("aria-current",String(current));
 const sig=previewColorSignature(c);if(card._colorSignature===sig)return;
 card._colorSignature=sig;const data=previewImageFor(c);card._previewData=data;
 const canvas=card.querySelector("canvas");if(data&&canvas){canvas.getContext("2d").putImageData(data,0,0)}
 const row=card.querySelector(".candidate-ramp"),colors=[...c.outlines,...c.colors];
 if(row.children.length!==colors.length){row.replaceChildren(...colors.map(()=>document.createElement("i")))}
 colors.forEach((h,i)=>{const sw=row.children[i];sw.style.background=h;sw.title=h;sw.classList.toggle("outline-chip",c.outlines.length>0&&i===c.outlines.length-1)})
}
function renderPreviews(){
  if(previewDrag)return;
  const g=active(),scope=currentComparisonScope(),root=$("previews"),order=currentComparisonOrder(),family=currentComparisonMembers().map(v=>{const r=computeRamp(v);return {id:v.id,name:fullName(v),colors:r.colors.map(c=>c.hex),outlines:outlineColors(v,r),partial:partialPaletteMapping(v)}}),byKey=new Map(family.map(v=>[paletteKey(v.id),v]));
  const key=JSON.stringify([sourceVersion,sourceRoleVersion,assetsVersion,g.id,scope,family,order,effectiveZoom()]);
  if(key===lastPreviewKey)return;lastPreviewKey=key;
  const layoutKey=JSON.stringify([sourceVersion,assetsVersion,scope,family.map(v=>[v.id,v.name]),order,effectiveZoom()]);
  const cards=[...root.querySelectorAll(".preview-card")],visibleOrder=order.filter(k=>k===sourceKey||byKey.has(k));
  if(layoutKey===lastPreviewLayoutKey&&cards.length===visibleOrder.length&&cards.every((c,i)=>c.dataset.cardKey===visibleOrder[i])&&!previewRevealKey&&!previewFocusKey){
    for(const card of cards){const c=byKey.get(card.dataset.cardKey);if(c)refreshPreviewCard(card,c,c.id===g.id)}return;
  }
  lastPreviewLayoutKey=layoutKey;
  if(lastPreviewFamily)comparisonScroll.set(lastPreviewFamily,root.scrollLeft);
  const scrollLeft=comparisonScroll.get(scope)||0,oldVp=root.querySelector(".preview-viewport"),xy=oldVp?[oldVp.scrollLeft,oldVp.scrollTop]:[0,0];
  lastPreviewFamily=scope;
  root.replaceChildren();
  for(const k of order){
    if(k===sourceKey)previewCard(root,"元画像",sourcePalette,source?.data||null,{});
    else{const c=byKey.get(k);if(c){const card=previewCard(root,c.name,[...c.outlines,...c.colors],previewImageFor(c),{id:c.id,current:c.id===g.id,outlineCount:c.outlines.length});card._colorSignature=previewColorSignature(c);card.querySelector(".partial-settings")?.classList.toggle("ui-button-primary",!!c.partial)}}
  }
  if(!order.length){const empty=document.createElement("p");empty.className="empty-text";empty.textContent="比較対象を追加";root.append(empty)}
  root.scrollLeft=scrollLeft;
  if(previewRevealKey){const c=[...root.querySelectorAll(".preview-card")].find(e=>e.dataset.cardKey===previewRevealKey);if(c){const r=root.getBoundingClientRect(),b=c.getBoundingClientRect();if(b.right>r.right)root.scrollLeft+=b.right-r.right+8;else if(b.left<r.left)root.scrollLeft-=r.left-b.left+8}previewRevealKey=null;}
  let sync=false;root.querySelectorAll(".preview-viewport").forEach(vp=>{
    vp.scrollLeft=xy[0];vp.scrollTop=xy[1];vp.addEventListener("scroll",()=>{if(sync)return;sync=true;root.querySelectorAll(".preview-viewport").forEach(q=>{if(q!==vp){q.scrollLeft=vp.scrollLeft;q.scrollTop=vp.scrollTop}});sync=false})
  });
  if(previewFocusKey){const c=[...root.querySelectorAll(".preview-card")].find(c=>c.dataset.cardKey===previewFocusKey);c?.querySelector(".preview-card-head").focus({preventScroll:true});previewFocusKey=null}
}
function detachVariant(id){
 const g=groups.find(v=>v.id===id);if(!g?.parentId||adjustSession||historyDrag||projectClosed)return false;
 historyObserve();const before=historySnapshot(true);
 // Freeze the visible family order if detaching a member would remove its preview.
 if(comparisonMode==="family"&&parentOf(active()).id===g.parentId){
   fixedComparisonOrder=currentComparisonOrder().slice();comparisonMode="fixed";
 }
 delete g.parentId;delete g.legacyOrphan;
 pushHistory(before,historySnapshot(true));invalidate();return true;
}
function refreshCompareTargets(focusId=null){
 const menu=$("compareTargetMenu"),button=$("compareTargetButton");if(!menu||!button)return;
 const order=currentComparisonOrder(),checked=new Set(order);
 button.title=(order.filter(k=>k!==sourceKey).length)+"件 · "+(comparisonMode==="fixed"?"固定比較":"選択素材の家族");
 for(const b of menu.querySelectorAll("[data-compare-mode]")){const active=b.dataset.compareMode===comparisonMode;b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active))}
 if(menu.hidden)return;
 const detach=$("detachVariant"),target=groups.find(g=>g.id===menu.dataset.contextGroup);detach.hidden=!target?.parentId;detach.disabled=!!adjustSession||!!historyDrag;
 const list=$("compareTargetsList"),scroll=list.scrollTop,focus=focusId||document.activeElement?.dataset.compareTarget;
 list.replaceChildren();
 const original=document.createElement("label");original.className="compare-target-row";const originalCheck=document.createElement("input");originalCheck.type="checkbox";originalCheck.checked=checked.has(sourceKey);originalCheck.dataset.compareTarget=sourceKey;originalCheck.setAttribute("aria-label","元画像");originalCheck.addEventListener("change",()=>toggleComparisonTarget(sourceKey,originalCheck.checked));const originalName=document.createElement("span");originalName.textContent="元画像";original.append(originalCheck,originalName);list.append(original);
 for(const g of orderedRows()){
   const label=document.createElement("label");label.className="compare-target-row"+(g.parentId?" variant":"");
   const check=document.createElement("input");check.type="checkbox";check.checked=checked.has(paletteKey(g.id));check.dataset.compareTarget=g.id;check.setAttribute("aria-label",fullName(g));
   check.addEventListener("change",()=>toggleComparisonTarget(g.id,check.checked));
   const name=document.createElement("span");name.textContent=g.name;name.title=fullName(g);label.append(check,name);
   if(g.id===activeId)label.classList.add("current-target");
   list.append(label);
 }
 list.scrollTop=scroll;
 if(focus){const check=[...list.querySelectorAll("input")].find(e=>e.dataset.compareTarget===focus);check?.focus({preventScroll:true});if(focusId)check?.scrollIntoView({block:"nearest"})}
}
function openCompareTargets(x,y,focusId=null){
 const menu=$("compareTargetMenu"),button=$("compareTargetButton");
 menu.dataset.contextGroup=focusId||"";menu.hidden=false;button.setAttribute("aria-expanded","true");refreshCompareTargets(focusId);
 menu.style.left="0px";menu.style.top="0px";const r=menu.getBoundingClientRect();
 menu.style.left=clamp(x,8,Math.max(8,innerWidth-r.width-8))+"px";menu.style.top=clamp(y,8,Math.max(8,innerHeight-r.height-8))+"px";
 if(!focusId)menu.querySelector("[data-compare-mode]")?.focus({preventScroll:true});
}
function setupCompareTargets(){
 const menu=$("compareTargetMenu"),button=$("compareTargetButton");
 const close=(restore=false)=>{menu.hidden=true;delete menu.dataset.contextGroup;button.setAttribute("aria-expanded","false");if(restore)button.focus({preventScroll:true})};
 button.addEventListener("click",()=>{if(!menu.hidden){close();return}const r=button.getBoundingClientRect();openCompareTargets(r.left,r.bottom+4)});
 menu.addEventListener("click",e=>{if(e.target.closest("#detachVariant")){const id=menu.dataset.contextGroup;if(detachVariant(id)){close();requestAnimationFrame(()=>[...document.querySelectorAll(".group-row")].find(r=>r.dataset.groupId===id)?.focus({preventScroll:true}))}return}const b=e.target.closest("[data-compare-mode]");if(b)changeComparisonMode(b.dataset.compareMode)});
 document.addEventListener("pointerdown",e=>{if(!menu.hidden&&!menu.contains(e.target)&&!button.contains(e.target))close()});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!menu.hidden){e.preventDefault();close(true)}},true);
 window.addEventListener("resize",()=>close());
}
/* Interaction wiring */
function change(id,fn){$(id).addEventListener("change",fn)}
function click(id,fn){$(id).addEventListener("click",fn)}
click("addGroup",()=>{if(!roomForGroup())return;const g=makeRamp("新しい素材","#867884");ensureCurve(g);groups.push(g);chooseGroup(g.id);beginGroupRename(g.id)});
click("duplicateGroup",()=>{if(!roomForGroup())return;let g=structuredClone(active()),originalId=g.id;g.id=uid();for(const r of g.partialRules||[])if(r.targetId===originalId)r.targetId=g.id;g.name+=" コピー";groups.push(g);chooseGroup(g.id)});
click("removeGroup",()=>{
 if(groups.length<=1)return;
 const g=active(),child=childrenOf(g.id),parent=g.parentId;if(adjustLocked(g)||adjustSession?.base.parentId===g.id)return;
 // Never silently remove children. Their exact palettes remain available as independent materials.
 for(const v of child)delete v.parentId;
 groups=groups.filter(v=>v.id!==g.id);collapsedParents.delete(g.id);
 chooseGroup(parent&&groups.some(p=>p.id===parent)?parent:child[0]?.id||rootRows()[0]?.id||groups[0].id);
 if(child.length)setStatus("素材を削除しました。ヴァリアント "+child.length+" 件は独立素材として保持しました");
});

$("modes").addEventListener("click",ev=>{if(!ev.target.dataset.mode)return;const g=active();if(ev.target.dataset.mode==="curve")ensureCurve(g);else {g.mode=ev.target.dataset.mode;if(g.mode==="anchors")g.huePolicy="manual"}selectedControl=-1;invalidate()});
change("blend",()=>{active().blend=$("blend").value;invalidate()});
change("chromaView",()=>{const mode=$("chromaView").value;if(mode==="fit"){const r=computeRamp(active()),max=Math.max(.025,...r.nodes.map(n=>n.c),...r.colors.map(c=>c.raw.c),...r.measure.list.map(v=>v.p.c));chromaViewMax=clamp(Math.ceil(max*1.25/.025)*.025,.05,.4)}else chromaViewMax=Number(mode);invalidate(false,false)});
change("count",()=>{let g=active(),n=clamp(Math.floor(getNum("count",7)),2,32),old=g.samples;g.samples=Array.from({length:n},(_,i)=>{let t=i/(n-1),j=old.findIndex(s=>Math.abs(s.t-t)<1e-6);return {t,h:j>=0?old[j].h:null}});selectedSample=clamp(selectedSample,0,n-1);$("count").value=n;invalidate()});
function rebaseCurve(g,hex){
 ensureCurve(g);const old=g.nodes[Math.floor(g.nodes.length/2)],target=hexLch(hex),dh=deltaH(old.h,target.h),copy=g.nodes.map(n=>({...n}));
 const extent=(key)=>({lo:Math.min(0,...copy.map(n=>n[key]-old[key])),hi:Math.max(0,...copy.map(n=>n[key]-old[key]))});
 const l=extent("l"),c=extent("c");
 function scale(v,e,center,max){return v<0?v*Math.min(1,e.lo<0?center/-e.lo:1):v*Math.min(1,e.hi>0?(max-center)/e.hi:1)}
 g.nodes=copy.map(n=>({l:clamp(target.l+scale(n.l-old.l,l,target.l,1)),c:clamp(target.c+scale(n.c-old.c,c,target.c,.4),0,.4),h:wrapH(n.h+dh)}));
 g.base=hex;g.huePolicy="manual";delete g.legacyBaseHue;
 for(const sample of g.samples){if(sample.h!=null)sample.h=wrapH(sample.h+dh)}
}
function colorPair(id,key){
  const color=$(id+"Color"),hex=$(id+"Hex");
  color.addEventListener("input",()=>{if(key==="base")rebaseCurve(active(),color.value.toUpperCase());else active()[key]=color.value.toUpperCase();hex.value=active()[key];invalidate()});
  hex.addEventListener("change",()=>{let v=hex.value.trim();if(!v.startsWith("#"))v="#"+v;if(HEX.test(v)){if(key==="base")rebaseCurve(active(),v.toUpperCase());else active()[key]=v.toUpperCase();invalidate()}else{hex.value=active()[key];setStatus("6桁のHEXカラーを入力してください")}})
}
colorPair("base","base");colorPair("shadow","shadow");colorPair("light","light");
change("outlineEnabled",()=>{active().outlineEnabled=$("outlineEnabled").checked;invalidate()});
change("outlineCount",()=>{const g=active(),n=clamp(Math.round(getNum("outlineCount",0)),0,8);if(n!==g.outlineCount)delete g.outlineExact;g.outlineEnabled=n>0;g.outlineCount=n;$("outlineCount").value=n;invalidate()});
$("outlineColor").addEventListener("input",()=>{delete active().outlineExact;active().outlineHex=$("outlineColor").value.toUpperCase();$("outlineHex").value=active().outlineHex;invalidate()});
change("outlineHex",()=>{let h=$("outlineHex").value.trim();if(!h.startsWith("#"))h="#"+h;if(HEX.test(h)){delete active().outlineExact;active().outlineHex=h.toUpperCase();invalidate()}else $("outlineHex").value=outlineColor(active())||"#000000"});
click("resetOutline",()=>{delete active().outlineExact;active().outlineHex=null;invalidate()});
for(let key of ["darkWidth","lightWidth"])change(key,()=>{active()[key]=clamp(getNum(key,.2),0,1);$(key).value=active()[key];invalidate()});
change("hueMode",()=>{const g=active();g.hueMode=$("hueMode").value;g.huePolicy="manual";invalidate()});
click("addControl",()=>{let g=active(),r=computeRamp(g),t=(g.samples[selectedSample]?.t??.5);if(t>=1)t=.95;if(t<=0)t=.05;insertControl(t,r.sample(t))});
click("removeControl",()=>{if(active().mode==="curve"&&active().nodes.length>2&&selectedControl>=0){active().nodes.splice(selectedControl,1);selectedControl=-1;invalidate()}});
click("resetCurve",()=>{let g=active();g.nodes=pathNodes({...g,mode:"base"}).map(x=>({...x}));selectedControl=-1;invalidate()});
click("uniformSamples",()=>{let g=active();g.samples.forEach((s,i)=>s.t=g.samples.length>1?i/(g.samples.length-1):0);invalidate()});
click("arcSamples",()=>{let g=active(),r=computeRamp(g);if(r.measure.dist<1e-10||g.samples.length<2)return;g.samples.forEach((s,i)=>s.t=r.measure.toT(r.measure.dist*i/(g.samples.length-1)));invalidate()});
change("sampleT",()=>{if(!controlChosen())moveSample(selectedSample,clamp(getNum("sampleT",50)/100))});
change("sampleH",()=>{const h=wrapH(getNum("sampleH",0));if(controlChosen()){changeControlHue(selectedControl,h);return}active().samples[selectedSample].h=h;invalidate()});
for(const key of ["sampleL","sampleC"])change(key,()=>{if(!controlChosen())return;const n=pathNodes(active())[selectedControl],p={...n};p[key==="sampleL"?"l":"c"]=getNum(key,key==="sampleL"?n.l:n.c);moveControl(selectedControl,p)});
$("selectedFill").addEventListener("input",()=>editAdoptedColor($("selectedFill").value));
 change("selectedHex",()=>{let h=$("selectedHex").value.trim();if(!h.startsWith("#"))h="#"+h;if(HEX.test(h))editAdoptedColor(h);else $("selectedHex").value=detailValue(active(),computeRamp(active())).hex});
 click("clearHue",()=>{active().samples[selectedSample].h=null;invalidate()});
click("saveCandidate",()=>addVariant());
const adjustVals=()=>({h:clamp(getNum("adjustH"),-360,360),hueShift:clamp(getNum("adjustHueShift"),-180,180),c:clamp(getNum("adjustC",100),0,300),l:clamp(getNum("adjustL"),-100,100),contrast:clamp(getNum("adjustContrast",100),0,300),tone:$("adjustTone").value,strength:clamp(getNum("adjustStrength",100),0,200)});

click("openImage",()=>$("imageInput").click());
change("imageInput",async()=>{let file=$("imageInput").files[0];if(file){try{await readImageFile(file)}catch(e){setStatus(e.message)}}$("imageInput").value=""});
click("demoImage",demoTexture);
let extractionDraft=null;
 function openSourceContext(x,y){
  const menu=$("sourceContextMenu");if(!source)return;menu.hidden=false;menu.style.left="0px";menu.style.top="0px";const r=menu.getBoundingClientRect();menu.style.left=clamp(x,8,innerWidth-r.width-8)+"px";menu.style.top=clamp(y,8,innerHeight-r.height-8)+"px";$("extractFromSource").focus();
 }
 function renderExtraction(){
  const d=extractionDraft,c=$("extractPreview"),root=$("sourcePalette");root.replaceChildren();$("extractImageName").textContent=d?.name||"画像を選択";$("extractPalette").disabled=!d;$("extractToGroup").disabled=!d?.colors.length;
  if(!d){c.width=c.height=1;$("sourceHint").textContent="";return}
  c.width=d.data.width;c.height=d.data.height;c.getContext("2d").putImageData(d.data,0,0);
  for(const h of d.colors){const b=document.createElement("button");b.type="button";b.className="source-outline-swatch";b.style.background=h;b.title=h+" / 輪郭色を切替";b.setAttribute("aria-label",b.title);b.setAttribute("aria-pressed",String(d.outlines.has(h)));b.onclick=()=>{if(d.outlines.has(h))d.outlines.delete(h);else d.outlines.add(h);renderExtraction()};root.append(b)}
  $("sourceHint").textContent=d.colors.length+" 色";
 }
 function extractDraftColors(){
  if(!extractionDraft)return;const count=clamp(Math.floor(getNum("extractCount",7)),2,32);$("extractCount").value=count;
  extractionDraft.colors=extractColors(extractionDraft.data,count);extractionDraft.outlines=new Set([...extractionDraft.outlines].filter(h=>extractionDraft.colors.includes(h)));renderExtraction();
 }
 function openExtraction(){
  $("sourceContextMenu").hidden=true;if(projectClosed)return;
  extractionDraft=source?{data:source.data,name:source.name,colors:sourcePalette.slice(),outlines:new Set(sourceOutlineColors)}:null;
  if(extractionDraft)$("extractCount").value=Math.max(2,extractionDraft.colors.length);
  renderExtraction();$("extractDialog").showModal();
 }
 click("extractMaterial",openExtraction);click("extractFromSource",openExtraction);click("extractClose",()=>$("extractDialog").close());click("extractOpen",()=>$("extractImageInput").click());
 change("extractImageInput",async()=>{const f=$("extractImageInput").files[0];if(!f)return;let bitmap;try{bitmap=await createImageBitmap(f);if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>4_194_304)throw Error("最大419万ピクセル");const c=document.createElement("canvas");c.width=bitmap.width;c.height=bitmap.height;const cx=c.getContext("2d",{willReadFrequently:true});cx.drawImage(bitmap,0,0);const data=cx.getImageData(0,0,c.width,c.height);if(!$("extractDialog").open)return;extractionDraft={data,name:f.name,colors:[],outlines:new Set()};extractDraftColors()}catch(e){$("extractImageName").textContent="画像を開けません: "+e.message}finally{bitmap?.close();$("extractImageInput").value=""}});
 click("extractPalette",extractDraftColors);change("extractCount",extractDraftColors);
 click("extractToGroup",()=>{const d=extractionDraft;if(!d?.colors.length||!roomForGroup())return;const regular=d.colors.filter(h=>!d.outlines.has(h)),outlined=d.colors.filter(h=>d.outlines.has(h)).slice(0,8);const g=groupFromColors(d.name.replace(/\.[^.]+$/,""),regular.length?regular:[d.colors[Math.floor(d.colors.length/2)]]);if(outlined.length){g.outlineEnabled=true;g.outlineCount=outlined.length;g.outlineHex=outlined[0];g.outlineExact=outlined}groups.push(g);$("extractDialog").close();chooseGroup(g.id);setStatus("抽出パレットを素材行に追加しました")});
 $("extractDialog").addEventListener("close",()=>{extractionDraft=null;renderSourceSwatches()});
 document.addEventListener("pointerdown",e=>{const menu=$("sourceContextMenu");if(!menu.hidden&&!menu.contains(e.target))menu.hidden=true});
 document.addEventListener("keydown",e=>{if(e.key==="Escape")$("sourceContextMenu").hidden=true});

change("zoom",()=>invalidate(false));
click("exportLive",()=>{if(!source){setStatus("画像を開いてください");return}exportPng(comparisonImage(source.data,active()),fullName(active()))});
function gpl(rows){
  return "GIMP Palette\nName: Tessera\nColumns: 8\n#\n"+rows.flatMap(g=>paletteHexes(g).map((h,i)=>hexRgb(h).map(v=>String(Math.round(v*255)).padStart(3," ")).join(" ")+"\t"+String(fullName(g)).replace(/[\r\n]/g," ")+" "+(i+1))).join("\n")+"\n"
}
function exportGpl(gs,name){download(new Blob([gpl(gs)],{type:"text/plain;charset=utf-8"}),safeName(name)+".gpl")}
function paletteBoardEntries(){return orderedRows().map(g=>{const r=computeRamp(g);return {name:fullName(g),outlines:outlineColors(g,r),colors:r.colors.map(c=>c.hex)}})}
function boardRows(){const rows=paletteBoardEntries(),n=Math.max(0,...rows.map(r=>r.outlines.length));return rows.map(r=>({name:r.name,colors:[...Array(n-r.outlines.length).fill(null),...r.outlines,...r.colors]}))}
function diagonalSwatch(entry){
 const lightFirst=colors=>colors.slice().sort((a,b)=>hexLch(b).l-hexLch(a).l);
 const body=lightFirst(entry.colors),outline=lightFirst(entry.outlines),hasOutline=outline.length>0;
 const steps=Math.max(1,body.length,outline.length),size=steps+(hasOutline?3:1),data=new ImageData(size,size);
 const shade=(colors,i)=>colors[Math.round(i/Math.max(1,steps-1)*(colors.length-1))];
 const paint=(x,y,n,hex)=>{if(!hex)return;const rgba=[...hexRgb(hex).map(v=>Math.round(v*255)),255];for(let j=y;j<y+n;j++)for(let k=x;k<x+n;k++)data.data.set(rgba,(j*size+k)*4)};
 if(hasOutline)for(let i=steps-1;i>=0;i--){paint(i,i,3,shade(outline,i));paint(i+1,i+1,3,shade(outline,i))}
 // Paint from dark (bottom-right) to light (top-left), keeping the bright square in front.
 for(let i=steps-1;i>=0;i--)paint(i+(hasOutline?1:0),i+(hasOutline?1:0),2,shade(body,i));
 return data;
}
function diagonalBoard(){
 const entries=paletteBoardEntries(),swatches=entries.map(diagonalSwatch),size=Math.max(1,...swatches.map(d=>d.width)),cols=Math.min(4,Math.max(1,swatches.length)),rows=Math.max(1,Math.ceil(swatches.length/cols)),step=size+1;
 return {entries,swatches,size,cols,rows,step};
}
function renderPaletteBoard(){
 const root=$("paletteBoardRows"),layout=$("paletteBoardLayout").value;
 root.classList.toggle("vertical",layout==="vertical");root.classList.toggle("diagonal",layout==="diagonal");root.replaceChildren();
 if(layout==="diagonal"){
  const board=diagonalBoard();root.style.setProperty("--diagonal-cols",board.cols);const scale=Math.max(3,Math.min(12,Math.floor(144/board.size)));root.style.setProperty("--diagonal-size",board.size*scale+"px");
  board.entries.forEach((r,i)=>{const row=document.createElement("div");row.className="palette-board-row";const label=document.createElement("span");label.className="palette-board-name";label.textContent=r.name;label.title=r.name;const stage=document.createElement("div");stage.className="diagonal-swatch-stage";const canvas=canvasFromData(board.swatches[i]);canvas.style.width=board.swatches[i].width*scale+"px";canvas.style.height=board.swatches[i].height*scale+"px";canvas.setAttribute("role","img");canvas.setAttribute("aria-label",r.name+" の斜めパレット");stage.append(canvas);row.append(label,stage);root.append(row)});return;
 }
 for(const r of boardRows()){const row=document.createElement("div");row.className="palette-board-row";const label=document.createElement("span");label.className="palette-board-name";label.textContent=r.name;label.title=r.name;row.append(label);const strip=document.createElement("div");strip.className="palette-board-strip";for(const h of r.colors){const sw=document.createElement("span");sw.className="palette-board-cell";if(h){sw.style.background=h;sw.title=h}else sw.classList.add("empty");strip.append(sw)}row.append(strip);root.append(row)}
}
function paletteBoardImage(){
 if($("paletteBoardLayout").value==="diagonal"){const board=diagonalBoard(),w=board.cols*board.step-1,h=board.rows*board.step-1,d=new ImageData(w,h);board.swatches.forEach((s,i)=>{const x=i%board.cols*board.step,y=Math.floor(i/board.cols)*board.step;for(let j=0;j<s.height;j++)d.data.set(s.data.subarray(j*s.width*4,(j+1)*s.width*4),((y+j)*w+x)*4)});return d}
 const rows=boardRows(),vertical=$("paletteBoardLayout").value==="vertical",steps=Math.max(1,...rows.map(r=>r.colors.length)),count=Math.max(1,rows.length),w=vertical?count:steps,h=vertical?steps:count,d=new ImageData(w,h);rows.forEach((r,row)=>r.colors.forEach((hex,col)=>{const x=vertical?row:col,y=vertical?col:row;if(hex)d.data.set([...hexRgb(hex).map(v=>Math.round(v*255)),255],(y*w+x)*4)}));return d
}
function asepriteCatalog(){return {format:"TesseraPaletteCatalog",version:1,palettes:orderedRows().map(g=>{const r=computeRamp(g);return {id:g.id,name:fullName(g),colors:r.colors.map(c=>c.hex),outlines:outlineColors(g,r)}}),...(sourcePalette.length?{source:sourcePalette.slice()}: {})}}

let liveSyncEnabled=false,liveSyncId="",liveSyncBusy=false,liveSyncLast="",liveSyncSent=0,liveSyncDirty=true,liveSyncPath="",liveSyncError="";
function liveSyncUI(){
 const native=!!window.__TAURI_INTERNALS__?.invoke;
 $("liveSync").setAttribute("aria-pressed",String(liveSyncEnabled));
 $("liveSync").classList.toggle("ui-button-primary",liveSyncEnabled);
 $("liveSyncState").textContent=!native?"デスクトップ版で利用できます。":liveSyncError?liveSyncError:liveSyncEnabled?"同期ファイルをAsepriteで選択し、領域を登録してください。":"停止中";
 $("liveSyncPath").value=liveSyncPath;
 $("toggleLiveSync").textContent=liveSyncEnabled?"停止":"開始";
 $("toggleLiveSync").disabled=!native||liveSyncBusy||projectClosed;
 $("copyLiveSyncPath").disabled=!liveSyncPath;
}
async function liveSyncPublish(force=false){
 if(liveSyncBusy||!window.__TAURI_INTERNALS__?.invoke||(!liveSyncEnabled&&!force))return;
 let catalog=null,signature="";
 if(liveSyncEnabled&&!projectClosed){
   if(liveSyncDirty||force||!liveSyncLast){catalog=asepriteCatalog();signature=JSON.stringify(catalog);liveSyncDirty=false}
   else signature=liveSyncLast;
   if(!force&&signature===liveSyncLast&&Date.now()-liveSyncSent<2000)return;
 }
 liveSyncBusy=true;
 try{
   const payload={format:"TesseraLive",version:1,active:liveSyncEnabled&&!projectClosed,session:liveSyncId,timestamp:Math.floor(Date.now()/1000)};
   if(payload.active)payload.catalog=catalog||JSON.parse(signature);
   liveSyncPath=await window.__TAURI_INTERNALS__.invoke("publish_palette_sync",{snapshot:JSON.stringify(payload)});
   liveSyncLast=signature;liveSyncSent=Date.now();
 }catch(e){liveSyncEnabled=false;liveSyncError="同期失敗: "+e;setStatus("Aseprite LIVE: "+e)}
 finally{liveSyncBusy=false;liveSyncUI()}
}
function stopLiveSync(){if(!liveSyncEnabled)return;liveSyncEnabled=false;liveSyncUI();if(liveSyncBusy){const t=setInterval(()=>{if(!liveSyncBusy){clearInterval(t);if(!liveSyncEnabled)liveSyncPublish(true)}},100)}else liveSyncPublish(true)}
click("liveSync",()=>window.openManagedSync());
click("closeLiveSync",()=>$("liveSyncDialog").close());
click("copyLiveSyncPath",()=>copyText(liveSyncPath));
click("toggleLiveSync",()=>{if(liveSyncEnabled){stopLiveSync();return}liveSyncError="";liveSyncId=crypto.randomUUID();liveSyncEnabled=true;liveSyncLast="";liveSyncDirty=true;liveSyncUI();liveSyncPublish(true)});
setInterval(()=>{if(liveSyncEnabled)liveSyncPublish()},250);

click("exportAsepriteCatalog",()=>download(new Blob([JSON.stringify(asepriteCatalog(),null,2)],{type:"application/json"}),"Tessera-aseprite.json"));
change("paletteBoardLayout",renderPaletteBoard);click("paletteBoardButton",()=>{renderPaletteBoard();$("paletteBoard").showModal()});click("closePaletteBoard",()=>$("paletteBoard").close());click("exportPaletteBoard",()=>exportPng(paletteBoardImage(),"Tessera-palette-sheet"));
click("exportAll",()=>exportGpl(orderedRows(),"Tessera-palettes"));click("exportGroup",()=>exportGpl([active()],fullName(active())));
click("importPalette",()=>$("gplInput").click());
change("gplInput",async()=>{const f=$("gplInput").files[0];if(f){try{
  const lines=(await f.text()).split(/\r?\n/),colors=[];
  if(!lines[0]?.startsWith("GIMP Palette"))throw Error("GPL形式のパレットではありません");
  for(let l of lines){const m=l.match(/^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s|$)/);if(m&&m.slice(1).every(v=>Number(v)<=255))colors.push(rgbHex(m.slice(1).map(v=>Number(v)/255)))}
  if(!colors.length)throw Error("有効な色がありません");
  let n=0;for(let i=0;i<colors.length;i+=32){if(!roomForGroup())break;const g=groupFromColors(f.name.replace(/\.gpl$/i,"")+(colors.length>32?" "+(++n):""),colors.slice(i,i+32));groups.push(g);chooseGroup(g.id)}setStatus("GPLを素材行に追加しました");
}catch(e){setStatus(e.message)}}$("gplInput").value=""});
async function copyText(str){try{await navigator.clipboard.writeText(str);setStatus("コピーしました")}catch{const ta=document.createElement("textarea");ta.value=str;ta.style.position="fixed";ta.style.opacity="0";document.body.append(ta);ta.select();let ok=document.execCommand("copy");ta.remove();setStatus(ok?"コピーしました":"コピーできませんでした")}}
click("copyHex",()=>copyText(detailValue(active(),lastComputed).hex));click("copyRamp",()=>copyText(paletteHexes(active()).join("\n")));
let projectSaveBusy=false,lastProjectSavePath=null,projectFileBound=false;
const nativeProjectFiles=()=>!!window.__TAURI_INTERNALS__?.invoke&&navigator.userAgent.includes("Windows");
function rememberProjectPath(path){lastProjectSavePath=path;projectFileBound=true;try{localStorage.setItem("tessera.savePath",path)}catch{}}
async function resetProjectBinding(){projectFileBound=false;lastProjectSavePath=null;try{localStorage.removeItem("tessera.savePath")}catch{};if(nativeProjectFiles()){try{await window.__TAURI_INTERNALS__.invoke("clear_project_file")}catch(e){console.debug(e)}}}
try{lastProjectSavePath=localStorage.getItem("tessera.savePath")||null}catch{}
async function saveCurrentProject(saveAs=false){
  if(projectSaveBusy||projectClosed||newProjectBusy)return false;
  const project={format:"Tessera",version:1,groups:committedGroups(),activeId,collapsedParents:[...collapsedParents],comparisonOrder:saveComparisonOrder(),comparisonMode,fixedComparisonOrder:savedFixedOrder(),source:source?{name:source.name,width:source.data.width,height:source.data.height,palette:sourcePalette,outlines:[...sourceOutlineColors],png:canvasFromData(source.data).toDataURL("image/png")}:null};
  const snapshot=JSON.stringify(project,null,2);
  if(!nativeProjectFiles()){download(new Blob([snapshot],{type:"application/json"}),"Tessera-project.json");setStatus("プロジェクトを保存しました");return true}
  projectSaveBusy=true;for(const id of ["saveProject","saveProjectClose","discardProjectClose","cancelProjectClose"])$(id).disabled=true;
  try{const path=await window.__TAURI_INTERNALS__.invoke("save_project",{snapshot,forceDialog:saveAs||!projectFileBound,previousPath:lastProjectSavePath});if(!path)return false;rememberProjectPath(path);setStatus("プロジェクトを保存しました");return true}
  catch(e){setStatus("プロジェクトの保存に失敗: "+(window.tesseraNativeError?.(e)??e));return false}
  finally{projectSaveBusy=false;for(const id of ["saveProject","saveProjectClose","discardProjectClose","cancelProjectClose"])$(id).disabled=false}
}
click("saveProject",()=>saveCurrentProject(false));
async function openCurrentProject(){
 if(projectSaveBusy||newProjectBusy||adjustSession)return;
 if(!nativeProjectFiles()){$("projectInput").click();return}
 projectSaveBusy=true;for(const id of ["openProject","welcomeOpen","saveProject","newProject"])$(id).disabled=true;
 try{const selected=await window.__TAURI_INTERNALS__.invoke("open_project_dialog",{previousPath:lastProjectSavePath});if(!selected)return;const [token,path,contents]=selected;await loadProject(JSON.parse(contents.replace(/^\uFEFF/,"")));projectFileBound=false;await window.__TAURI_INTERNALS__.invoke("accept_open_project",{token});rememberProjectPath(path)}
 catch(e){setStatus("プロジェクトを開けません: "+(e.message||e))}
 finally{projectSaveBusy=false;for(const id of ["openProject","welcomeOpen","saveProject","newProject"])$(id).disabled=false}
}
click("openProject",openCurrentProject);
function setProjectClosed(closed){
 if(closed){stopLiveSync();window.stopManagedSync?.()}$("liveSync").hidden=closed;
 projectClosed=closed;document.querySelector(".docking-workspace").hidden=closed;$("projectWelcome").hidden=!closed;
 for(const id of ["undoEdit","redoEdit","saveProject","openProject","closeProject","exportAll"])$(id).hidden=closed;
 try{localStorage.setItem("tessera.project.closed",closed?"1":"0")}catch{}
 if(closed){closePartialMenu();closeDetail();for(const [id,btn] of [["planeMenu","planeMenuButton"],["sampleMenu","sampleMenuButton"],["compareTargetMenu","compareTargetButton"]]){$(id).hidden=true;$(btn).setAttribute("aria-expanded","false")}clearTimeout(previewTimer);previewTimer=0;$("previews").replaceChildren();$("newProject").focus()}
 else{lastPreviewKey="";invalidate()}
}
const closeDialog=$("projectCloseDialog");closeDialog.addEventListener("cancel",e=>{if(projectSaveBusy)e.preventDefault()});
let pendingProjectAction="close",newProjectBusy=false;
function requestProjectAction(action){
 if(projectSaveBusy||newProjectBusy||adjustSession||closeDialog.open)return;
 if(projectClosed){if(action==="new")startNewProject();return}
 pendingProjectAction=action;const creating=action==="new";$("projectCloseTitle").textContent=creating?"新規プロジェクトを作成":"プロジェクトを閉じる";$("projectCloseMessage").textContent=creating?"現在のプロジェクトを保存しますか？":"閉じる前に編集内容を保存しますか？";$("discardProjectClose").textContent=creating?"保存せず作成":"保存せず閉じる";$("saveProjectClose").textContent=creating?"保存して作成":"保存して閉じる";closeDialog.showModal();
}
click("closeProject",()=>requestProjectAction("close"));
click("cancelProjectClose",()=>closeDialog.close());
async function finishProjectClose(save){if(projectSaveBusy||newProjectBusy)return;if(save&&!await saveCurrentProject())return;const action=pendingProjectAction;persist();closeDialog.close();if(action==="new")await startNewProject();else{await resetProjectBinding();setProjectClosed(true)}}
click("discardProjectClose",()=>finishProjectClose(false));click("saveProjectClose",()=>finishProjectClose(true));
click("welcomeOpen",openCurrentProject);
async function startNewProject(){if(newProjectBusy||projectSaveBusy)return;newProjectBusy=true;try{await resetProjectBinding();await loadProject(JSON.parse(JSON.stringify(DEMO_PROJECT)))}catch(e){setStatus("新規プロジェクトの作成に失敗: "+e.message)}finally{newProjectBusy=false}}
click("newProject",()=>requestProjectAction("new"));
async function loadProject(o){
 closePartialMenu();stopLiveSync();window.stopManagedSync?.();
  if(adjustSession)cancelAdjust();
  if(!o||o.format!=="Tessera"||o.version!==1)throw Error("Tesseraプロジェクト形式ではありません");
  const next=migrateCandidates(validateGroups(o.groups),o.candidates);
  let nextSource=null;
  if(o.source){
    if(typeof o.source.png!=="string"||!o.source.png.startsWith("data:image/png;base64,")||!(o.source.width*o.source.height>0&&o.source.width*o.source.height<=4_194_304))throw Error("プロジェクト画像が無効です");
    const img=new Image();img.src=o.source.png;await img.decode();
    if(img.width*img.height>4_194_304||img.width!==o.source.width||img.height!==o.source.height)throw Error("プロジェクト画像サイズが無効です");
    const c=document.createElement("canvas");c.width=img.width;c.height=img.height;const ctx=c.getContext("2d");ctx.drawImage(img,0,0);
    nextSource={data:ctx.getImageData(0,0,c.width,c.height),name:String(o.source.name||"Image"),pal:Array.isArray(o.source.palette)&&o.source.palette.length<=32&&o.source.palette.every(x=>HEX.test(x))?o.source.palette:null,outlines:o.source.outlines}
  }
  groups=next;activeId=groups.some(g=>g.id===o.activeId)?o.activeId:groups[0].id;collapsedParents=new Set(Array.isArray(o.collapsedParents)?o.collapsedParents:[]);readComparisonOrder(o.comparisonOrder,o.comparisonMode,o.fixedComparisonOrder);lastPreviewFamily=null;lastPreviewKey="";
  if(nextSource)setSource(nextSource.data,nextSource.name,nextSource.pal,nextSource.outlines);else{source=null;sourcePalette=[];sourceOutlineColors=new Set();sourceMap=null;$("imageInfo").textContent="";$("sourcePalette").replaceChildren();$("sourceHint").textContent="画像を開いて抽出してください";sourceVersion++}
  setProjectClosed(false);assetsVersion++;chooseGroup(activeId);historyReset();setStatus("プロジェクトを開きました")
}
change("projectInput",async()=>{let f=$("projectInput").files[0];if(f){try{if(f.size>32*1024*1024)throw Error("プロジェクトは32MiBまでです");await loadProject(JSON.parse(await f.text()));await resetProjectBinding()}catch(e){setStatus(e.message)}}$("projectInput").value=""});

/* Docking layout state, independent left and right row splits. */
function setupDocking(){
 const app=document.querySelector(".docking-workspace"),workspace=document.querySelector(".workspace"),left=$("dockLeft"),right=$("dockRight");
 const defaults={columns:.30,left:.35,right:.35},ratios={...defaults};
 try{const saved=JSON.parse(localStorage.getItem("tessera.dock.v1")||"null");for(const k of Object.keys(defaults))if(Number.isFinite(saved?.[k]))ratios[k]=clamp(saved[k],.05,.95)}catch{}
 const defs=[{el:$("splitColumns"),key:"columns",axis:"x",container:app,firstMin:255,lastMin:350},{el:$("splitLeft"),key:"left",axis:"y",container:left,firstMin:105,lastMin:230},{el:$("splitRight"),key:"right",axis:"y",container:right,firstMin:150,lastMin:170}];
 const persistDock=()=>{try{localStorage.setItem("tessera.dock.v1",JSON.stringify(ratios))}catch{}};
 function limits(d){
   const rect=d.container.getBoundingClientRect(),extra=d.key==="left"?(document.querySelector(".live-pane")?.getBoundingClientRect().height||0)+9:0,space=Math.max(0,(d.axis==="x"?rect.width:rect.height)-9-extra);
   const lo=Math.min(d.firstMin,space*.40),hi=Math.max(lo,space-Math.min(d.lastMin,space*.55));
   return {rect,space,lo,hi};
 }
 function applyDock(){
   if(app.clientWidth<=830)return;
   for(const d of defs){const {space,lo,hi}=limits(d);if(!space)continue;const val=clamp(ratios[d.key]*space,lo,hi);
     d.container.style.setProperty(d.key==="columns"?"--dock-left":"--dock-top",val+"px");
     d.el.setAttribute("aria-valuemin",Math.round(100*lo/space));d.el.setAttribute("aria-valuemax",Math.round(100*hi/space));d.el.setAttribute("aria-valuenow",Math.round(100*val/space));
   }
 }
 function resize(d,position){
   const {space,lo,hi}=limits(d);if(space<=0)return;ratios[d.key]=clamp(position,lo,hi)/space;applyDock();
 }
 for(const d of defs){
   let capture=null;
   d.el.addEventListener("pointerdown",e=>{if(e.button!==0)return;capture=e.pointerId;d.el.setPointerCapture(e.pointerId);d.el.classList.add("dragging");workspace.classList.add("resizing");workspace.dataset.axis=d.axis;e.preventDefault()});
   d.el.addEventListener("pointermove",e=>{if(capture!==e.pointerId)return;const {rect}=limits(d);resize(d,(d.axis==="x"?e.clientX-rect.left:e.clientY-rect.top)-4.5)});
   const end=()=>{capture=null;d.el.classList.remove("dragging");workspace.classList.remove("resizing");delete workspace.dataset.axis;persistDock()};
   for(const type of ["pointerup","pointercancel","lostpointercapture"])d.el.addEventListener(type,end);
   d.el.addEventListener("keydown",e=>{const {space,lo,hi}=limits(d);const low=d.axis==="x"?"ArrowLeft":"ArrowUp",high=d.axis==="x"?"ArrowRight":"ArrowDown";if(![low,high,"Home","End"].includes(e.key))return;e.preventDefault();resize(d,e.key==="Home"?lo:e.key==="End"?hi:clamp(ratios[d.key]*space,lo,hi)+(e.key===low?-16:16));persistDock()});
   d.el.addEventListener("dblclick",()=>{ratios[d.key]=defaults[d.key];applyDock();persistDock()});
 }
 new ResizeObserver(applyDock).observe(app);applyDock();
}
/* One LC command menu shared by the title button and the context menu. */
function setupPlaneMenu(){
 const menu=$("planeMenu"),button=$("planeMenuButton"),pane=document.querySelector(".plane-pane");
 const close=(restore=false)=>{menu.hidden=true;button.setAttribute("aria-expanded","false");if(restore)button.focus()};
 function openAt(x,y,keyboard=false){
   menu.hidden=false;button.setAttribute("aria-expanded","true");menu.style.left="0px";menu.style.top="0px";
   const r=menu.getBoundingClientRect();menu.style.left=clamp(x,8,Math.max(8,innerWidth-r.width-8))+"px";menu.style.top=clamp(y,8,Math.max(8,innerHeight-r.height-8))+"px";
   if(keyboard)menu.querySelector("select,button:not(:disabled)")?.focus();
 }
 openPlaneAt=openAt;
 pane.addEventListener("contextmenu",e=>{e.preventDefault();if(e.target!==graph)openAt(e.clientX,e.clientY)});
 button.addEventListener("click",e=>{if(!menu.hidden){close();return}const r=button.getBoundingClientRect();openAt(r.right-210,r.bottom+4,e.detail===0)});
 document.addEventListener("pointerdown",e=>{if(!menu.hidden&&!menu.contains(e.target)&&!button.contains(e.target))close()});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!menu.hidden){e.preventDefault();close(true)}});
 menu.addEventListener("click",e=>{if(e.target.closest("button")&&!e.target.closest("button").disabled)close()});
 window.addEventListener("resize",()=>close());
}
/* Shared contextual color inspector, without a persistent settings column. */
let detailOrigin=null;
function closeDetail(restore=false){
 const menu=$("detailMenu");if(menu.hidden)return;menu.hidden=true;
 const origin=detailOrigin;detailOrigin=null;
 if(restore&&origin){const target=origin.element?.isConnected?origin.element:origin.kind==="sample"?$("ramp").querySelectorAll(".color-tile")[origin.index]:graph;target?.focus({preventScroll:true})}
}
function openDetail(kind,index,x,y,element){
 const g=active(),r=computeRamp(g),menu=$("detailMenu");
 // Invalid points cannot open a stale inspector.
 if(kind==="control"){if(index<0||index>=r.nodes.length)return;selectedControl=index;hoveredControl=-1}else selectSample(index);
 // Right-click a new point even while another pop-up is open.
 for(const [id,btn] of [["planeMenu","planeMenuButton"],["sampleMenu","sampleMenuButton"]]){$(id).hidden=true;$(btn).setAttribute("aria-expanded","false")}
 detailOrigin={kind,index,element};
 renderSelected(g,r);menu.hidden=false;menu.style.left="0px";menu.style.top="0px";
 const rect=menu.getBoundingClientRect();menu.style.left=clamp(x,8,Math.max(8,innerWidth-rect.width-8))+"px";menu.style.top=clamp(y,8,Math.max(8,innerHeight-rect.height-8))+"px";
 menu.focus({preventScroll:true});invalidate(false,false);
}
function setupDetailMenu(){
 const menu=$("detailMenu");
 document.addEventListener("pointerdown",e=>{if(!menu.hidden&&!menu.contains(e.target)&&!e.target.closest("dialog.color-picker"))closeDetail()});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!menu.hidden&&!historyDrag&&!document.querySelector("dialog.color-picker[open]")){e.preventDefault();closeDetail(true)}});
 window.addEventListener("resize",()=>closeDetail());
 menu.addEventListener("contextmenu",e=>{e.preventDefault();e.stopPropagation()});
}
/* Live whole-palette adjustment is a reversible draft, not a stream of document edits. */
function resetAdjustFields(){
 for(const [id,v] of [["adjustH",0],["adjustHueShift",0],["adjustC",100],["adjustL",0],["adjustContrast",100],["adjustStrength",100]]){$(id).value=v;setVal(id,v)}$("adjustTone").value="offset";renderAdjustMode();
}
function fitAdjustWindow(){const menu=$("adjustMenu");if(menu.hidden)return;const r=menu.getBoundingClientRect();menu.style.left=clamp(r.left,8,Math.max(8,innerWidth-r.width-8))+"px";menu.style.top=clamp(r.top,8,Math.max(8,innerHeight-r.height-8))+"px"}
function renderAdjustMode(){const on=$("adjustTone").value==="illuminate";$("adjustStrength").closest(".wide-slider-field").hidden=!on;$("adjustAuto").hidden=!on;fitAdjustWindow()}
function replaceAdjustedGroup(group){
 const index=groups.findIndex(g=>g.id===group.id);if(index>=0)groups[index]=group;
}
function openAdjustAt(x,y){
 if(adjustSession){$("adjustMenu").focus({preventScroll:true});setStatus("調整対象は "+fullName(adjustSession.base)+" です");return}
 closeDetail();for(const [id,btn] of [["planeMenu","planeMenuButton"],["sampleMenu","sampleMenuButton"]]){$(id).hidden=true;$(btn).setAttribute("aria-expanded","false")}
 historyObserve();adjustSession={base:structuredClone(active())};$("adjustMenuTitle").textContent="色調整 / "+fullName(adjustSession.base);historyButtons();invalidate();
 resetAdjustFields();$("adjustLimit").textContent="";$("adjustAuto").textContent="";
 clearTimeout(previewTimer);previewTimer=0;
 const menu=$("adjustMenu");menu.hidden=false;menu.style.left="0px";menu.style.top="0px";
 const rect=menu.getBoundingClientRect(),rightPane=document.querySelector(".settings-pane").getBoundingClientRect();
 menu.style.left=clamp(Math.max(x,rightPane.left+8),8,Math.max(8,innerWidth-rect.width-8))+"px";
 menu.style.top=clamp(y,8,Math.max(8,innerHeight-rect.height-8))+"px";
 menu.focus({preventScroll:true});
}
function previewAdjust(){
 if(!adjustSession)return;
 const vals=adjustVals(),next=adjustGroup(adjustSession.base,vals);
 replaceAdjustedGroup(next.group);
 const notes=[];
 if(Math.abs(next.dl-vals.l/100)>.0001)notes.push("L: "+(next.dl*100).toFixed(1)+"% に制限");
 if(Math.abs(next.cm-next.desiredChroma)>.0001)notes.push("C: "+(next.cm*100).toFixed(1)+"% に制限");
 if(Math.abs(next.contrast-next.desiredContrast)>.0001)notes.push("コントラスト: "+(next.contrast*100).toFixed(1)+"% に制限");
 $("adjustLimit").textContent=notes.join(" / ");$("adjustAuto").textContent="照明補正: コントラスト ×"+next.autoContrast.toFixed(2)+" / C ×"+next.autoChroma.toFixed(2);fitAdjustWindow();
 invalidate();
}
function finishAdjust(commit=false){
 if(!adjustSession)return;
 historyObserve();const before=historySnapshot(),session=adjustSession;
 adjustSession=null;$("adjustMenu").hidden=true;
 if(commit)pushHistory(before,historySnapshot());
 else{replaceAdjustedGroup(session.base);historyLast=historySnapshot();historyButtons()}
 clearTimeout(previewTimer);previewTimer=0;lastComputed=computeRamp(active());invalidate();
}
function cancelAdjust(){if(adjustSession)finishAdjust(false)}
function setupAdjustMenu(){
 const menu=$("adjustMenu"),area=document.querySelector(".ramp-outer"),head=$("adjustMenuHead");
 let windowDrag=null;
 document.addEventListener("keydown",e=>{if(e.key==="Escape"&&adjustSession&&!e.defaultPrevented){e.preventDefault();cancelAdjust()}});
 window.addEventListener("resize",()=>{if(adjustSession){const r=menu.getBoundingClientRect();menu.style.left=clamp(r.left,8,Math.max(8,innerWidth-r.width-8))+"px";menu.style.top=clamp(r.top,8,Math.max(8,innerHeight-r.height-8))+"px"}});
 area.addEventListener("contextmenu",e=>{if(e.target===sampleBar||e.target.closest(".color-tile"))return;e.preventDefault();openAdjustAt(e.clientX,e.clientY)});
 click("openAdjust",()=>{const r=$("sampleMenu").getBoundingClientRect();openAdjustAt(r.left,r.top)});
 for(const key of ["adjustH","adjustHueShift","adjustC","adjustL","adjustContrast","adjustStrength"]){
   $(key).addEventListener("input",()=>{if($(key).value!==""&&Number.isFinite(Number($(key).value)))previewAdjust()});
   change(key,()=>{if(adjustSession)previewAdjust()});
 }
 change("adjustTone",()=>{renderAdjustMode();previewAdjust()});
 click("applyAdjust",()=>{if(adjustSession){finishAdjust(true);setStatus("素材行の色調整を適用しました")}});
 click("cancelAdjust",()=>cancelAdjust());
 click("closeAdjust",()=>cancelAdjust());
 click("adjustCandidate",()=>{if(!adjustSession||!roomForGroup())return;const snapshot=structuredClone(groups.find(g=>g.id===adjustSession.base.id));finishAdjust(false);addVariant(snapshot)});
 click("resetAdjust",()=>{if(adjustSession){resetAdjustFields();previewAdjust()}});
 head.addEventListener("pointerdown",e=>{if(e.button!==0||!adjustSession||e.target.closest("button"))return;const r=menu.getBoundingClientRect();windowDrag={dx:e.clientX-r.left,dy:e.clientY-r.top};head.setPointerCapture(e.pointerId);e.preventDefault()});
 head.addEventListener("pointermove",e=>{if(!windowDrag)return;const r=menu.getBoundingClientRect();menu.style.left=clamp(e.clientX-windowDrag.dx,8,Math.max(8,innerWidth-r.width-8))+"px";menu.style.top=clamp(e.clientY-windowDrag.dy,8,Math.max(8,innerHeight-r.height-8))+"px"});
 for(const type of ["pointerup","pointercancel","lostpointercapture"])head.addEventListener(type,()=>{windowDrag=null});
 menu.addEventListener("contextmenu",e=>{e.preventDefault();e.stopPropagation()});
}
/* Numeric fields retain exact text editing and get a synchronized range input. */
const numericRanges=new Map();
function setupNumericRanges(){
 for(const input of document.querySelectorAll('input[type="number"]')){
   if(input.dataset.noSlider!==undefined||input.closest(".retired-generation-controls"))continue;
   if(input.closest(".range-pair")){const wrap=input.closest(".range-pair"),label=document.querySelector('label[for="'+input.id+'"]');if(label&&label.parentElement===wrap.parentElement&&wrap.parentElement.classList.contains("formgrid")){wrap.classList.add("wide-slider-field");wrap.prepend(label)}continue;}
   const range=document.createElement("input"),wrap=document.createElement("span");range.type="range";range.id=input.id+"Slider";wrap.className="numeric-range";
   for(const cls of ["baseOnly","anchorsOnly","curveOnly","hide"])if(input.classList.contains(cls))wrap.classList.add(cls);
   const label=document.querySelector('label[for="'+input.id+'"]')||input.closest("label");
   const labelText=label?.textContent.trim()||input.id;
   range.setAttribute("aria-label",labelText+" スライダー");if(!input.hasAttribute("aria-label"))input.setAttribute("aria-label",labelText);
   for(const name of ["min","max","step"])if(input.hasAttribute(name))range.setAttribute(name,input.getAttribute(name));
   range.value=input.value||range.value;
   input.before(wrap);wrap.append(range,input);numericRanges.set(input.id,range);if(label&&label.parentElement===wrap.parentElement&&wrap.parentElement.classList.contains("formgrid")){wrap.classList.add("wide-slider-field");wrap.prepend(label)}
   range.addEventListener("input",()=>{if(input.readOnly||input.disabled)return;input.value=range.value;input.dispatchEvent(new Event("change",{bubbles:true}));range.value=input.value});
   input.addEventListener("input",()=>{if(input.value!==""&&Number.isFinite(Number(input.value)))range.value=input.value});
   input.addEventListener("change",()=>{if(input.value!=="")range.value=input.value});
 }
}


/* Palette document history (view, comparison and imported image are independent). */
const historyPast=[],historyFuture=[];
let historyLast=null,historyDrag=null;
const historySnapshot=(includeComparison=false)=>({groups:structuredClone(committedGroups()),activeId,selectedSample,selectedControl,...(includeComparison?{comparisonView:{mode:comparisonMode,fixed:structuredClone(fixedComparisonOrder),orders:structuredClone(comparisonOrders)}}:{})});
const historyChanged=(a,b)=>JSON.stringify(a.groups)!==JSON.stringify(b.groups);
function historyButtons(){ $("undoEdit").disabled=!!adjustSession||!historyPast.length;$("redoEdit").disabled=!!adjustSession||!historyFuture.length }
function pushHistory(from,to){
 if(historyChanged(from,to)){historyPast.push(from);if(historyPast.length>80)historyPast.shift();historyFuture.length=0}
 historyLast=to;historyButtons();
}
function historyReset(){historyPast.length=historyFuture.length=0;historyDrag=null;historyLast=historySnapshot();historyButtons()}
function historyObserve(){if(!historyLast||historyDrag)return;pushHistory(historyLast,historySnapshot())}
function restoreHistory(s){
 groups=structuredClone(s.groups);activeId=s.activeId;selectedSample=s.selectedSample;selectedControl=s.selectedControl;if(active().parentId)collapsedParents.delete(active().parentId);
 if(s.comparisonView){comparisonMode=s.comparisonView.mode;fixedComparisonOrder=structuredClone(s.comparisonView.fixed);comparisonOrders=structuredClone(s.comparisonView.orders)}
 historyDrag=null;historyLast=historySnapshot();historyButtons();invalidate()
}
function undoEdit(){if(historyDrag||adjustSession)return;historyObserve();if(!historyPast.length)return;const target=historyPast.pop();historyFuture.push(historySnapshot(!!target.comparisonView));restoreHistory(target);setStatus("元に戻しました")}
function redoEdit(){if(historyDrag||adjustSession)return;historyObserve();if(!historyFuture.length)return;const target=historyFuture.pop();historyPast.push(historySnapshot(!!target.comparisonView));restoreHistory(target);setStatus("やり直しました")}
function setupProjectShortcuts(){
 const labels={saveProject:["上書き保存 (Ctrl+S) / 名前を付けて保存 (Ctrl+Shift+S)","Control+S Control+Shift+S"],openProject:["プロジェクトを開く (Ctrl+O)","Control+O"],welcomeOpen:["プロジェクトを開く (Ctrl+O)","Control+O"],newProject:["新規プロジェクト (Ctrl+N)","Control+N"],closeProject:["プロジェクトを閉じる (Ctrl+W)","Control+W"],undoEdit:["元に戻す (Ctrl+Z)","Control+Z"],redoEdit:["やり直す (Ctrl+Y / Ctrl+Shift+Z)","Control+Y Control+Shift+Z"]};
 for(const [id,[title,keys]] of Object.entries(labels)){$(id).title=title;$(id).setAttribute("aria-keyshortcuts",keys)}
 document.addEventListener("keydown",e=>{
  if(e.isComposing||e.altKey||!(e.ctrlKey||e.metaKey))return;
  const key=e.key.toLowerCase();if(!["s","o","n","w"].includes(key)||(e.shiftKey&&key!=="s"))return;
  e.preventDefault();
  if(e.repeat||e.defaultPrevented&&e.cancelBubble||projectSaveBusy||newProjectBusy||adjustSession||historyDrag||document.querySelector("dialog[open]"))return;
  // Commit an inline name/number edit just as clicking a toolbar button would.
  if(document.activeElement?.matches("input:not([type=range]),textarea,[contenteditable=true]"))document.activeElement.blur();
  if(key==="s"){if(!projectClosed)saveCurrentProject(e.shiftKey)}
  else if(key==="o")$(projectClosed?"welcomeOpen":"openProject").click();
  else if(key==="n")requestProjectAction("new");
  else if(!projectClosed)requestProjectAction("close");
 },true);
}

function setupHistory(){
 click("undoEdit",undoEdit);click("redoEdit",redoEdit);
 document.addEventListener("pointerdown",e=>{
   if(adjustSession&&$("adjustMenu").contains(e.target))return;
   if(!(e.target===graph&&e.button===2)&&!(e.button===0&&(e.target===graph||e.target===hue||e.target===sampleBar||e.target.matches('input[type="range"]'))))return;
   historyObserve();historyDrag={pointer:e.pointerId,from:historySnapshot()};
 },true);
 const end=e=>{if(!historyDrag||e&&e.pointerId!==historyDrag.pointer)return;const from=historyDrag.from;historyDrag=null;pushHistory(from,historySnapshot())};
 document.addEventListener("pointerup",e=>queueMicrotask(()=>end(e)),true);
 document.addEventListener("pointercancel",e=>queueMicrotask(()=>end(e)),true);
 window.addEventListener("blur",()=>end());
 document.addEventListener("keydown",e=>{
   if(projectClosed||closeDialog.open||$("paletteBoard").open||adjustSession)return;
   if(e.key==="Escape"&&historyDrag){const drag=historyDrag;graphDrag=null;graph.classList.remove("translating");hueDrag=null;hueStart=null;sampleDrag=null;sampleStart=null;restoreHistory(drag.from);if(graph.hasPointerCapture(drag.pointer))graph.releasePointerCapture(drag.pointer);if(hue.hasPointerCapture(drag.pointer))hue.releasePointerCapture(drag.pointer);if(sampleBar.hasPointerCapture(drag.pointer))sampleBar.releasePointerCapture(drag.pointer);e.preventDefault();return}
   if(e.target.matches("input:not([type=range]),textarea,select,[contenteditable=true]")||document.querySelector("dialog[open]"))return;
   if(e.key==="Delete"&&!e.isComposing&&!$("detailMenu").hidden){e.preventDefault();if(controlChosen())$("removeControl").click();else deleteAdoptedColor(selectedSample);return;}
   if((e.ctrlKey||e.metaKey)&&!e.altKey){const key=e.key.toLowerCase();if(key==="z"||key==="y"){e.preventDefault();if(key==="y"||e.shiftKey)redoEdit();else undoEdit()} }
 });
}
function setupChartKeys(){
 graph.tabIndex=0;hue.tabIndex=0;
 graph.addEventListener("keydown",e=>{
   if(e.key==="ContextMenu"||(e.key==="F10"&&e.shiftKey)){e.preventDefault();const r=graph.getBoundingClientRect();if(controlChosen()){const p=geom(r.width,r.height).point(pathNodes(active())[selectedControl]);openDetail("control",selectedControl,r.left+p.x,r.top+p.y,graph)}else{$("planeMenuButton").focus();$("planeMenuButton").click()}return}
   if(e.key==="Delete"&&controlChosen()&&active().mode==="curve"&&active().nodes.length>2){e.preventDefault();$("removeControl").click();return}
   if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;
   e.preventDefault();
   if(!controlChosen())selectedControl=Math.floor(pathNodes(active()).length/2);
   const step=e.shiftKey?.01:.002;
   if(controlChosen()){const n=pathNodes(active())[selectedControl],p={...n};if(e.key==="ArrowLeft")p.l-=step;if(e.key==="ArrowRight")p.l+=step;if(e.key==="ArrowDown")p.c-=step;if(e.key==="ArrowUp")p.c+=step;moveControl(selectedControl,p)}

 });
 hue.addEventListener("keydown",e=>{
   if(e.key==="Delete"&&controlChosen()&&active().mode==="curve"&&active().nodes.length>2){e.preventDefault();$("removeControl").click();return}
    if(e.key==="ContextMenu"||(e.key==="F10"&&e.shiftKey)){e.preventDefault();const r=hue.getBoundingClientRect();if(controlChosen())openDetail("control",selectedControl,r.left+hueGeometry(r.width).to(pathNodes(active())[selectedControl].h),r.bottom,hue);else openPlaneAt?.(r.left,r.bottom);return}
   if(!["ArrowLeft","ArrowRight"].includes(e.key)||!lastComputed)return;e.preventDefault();
   const step=(e.shiftKey?5:1)*(e.key==="ArrowRight"?1:-1);
   {if(!controlChosen())selectedControl=Math.floor(pathNodes(active()).length/2);changeControlHue(selectedControl,pathNodes(active())[selectedControl].h+step)}
 });
}

setupTablerIcons();setupNumericRanges();setupDocking();setupPreviewDnd();setupPaletteDnd();setupCompareTargets();setupPartialMenu();setupPlaneMenu();setupSampleMenu();setupDetailMenu();setupAdjustMenu();setupHistory();setupChartKeys();setupProjectShortcuts();
new ResizeObserver(()=>invalidate(false,false)).observe(graph);
new ResizeObserver(()=>invalidate(false,false)).observe(sampleBar);
new ResizeObserver(()=>{if($("zoom").value==="fit")invalidate(false,true)}).observe($("previews"));
const restoredLocal=loadLocal();if(!restoredLocal){collapsedParents=new Set(DEMO_PROJECT.collapsedParents);readComparisonOrder(DEMO_PROJECT.comparisonOrder,DEMO_PROJECT.comparisonMode,DEMO_PROJECT.fixedComparisonOrder)}
historyReset();try{projectClosed=localStorage.getItem("tessera.project.closed")==="1"}catch{};setProjectClosed(projectClosed);if(!projectClosed){demoTexture();invalidate()}
/* Public test surface; all data remains local. */
window.Tessera={rgbToLab,labToRgb,labToLch,lchToLab,mapGamut,hexRgb,rgbHex,hexLch,wrapH,deltaH,rgbToHsv,hsvToRgb,makeRamp,computeRamp,adjustGroup,extractColors,indexMap,recolor,applyItemOutline,recolorGroup,outlineColor,outlineColors,paletteHexes,groupFromColors,fitAdoptedColor,measurePath,getState:()=>({groups:structuredClone(groups),activeId,candidates:groups.filter(g=>g.parentId).map(g=>({id:g.id,parentId:g.parentId,name:g.name,colors:computeRamp(g).colors.map(c=>c.hex)})),sourcePalette:sourcePalette.slice(),sourceOutlines:[...sourceOutlineColors],selectedSample,selectedControl,hoveredControl,comparisonOrder:saveComparisonOrder(),comparisonMode,fixedComparisonOrder:savedFixedOrder(),colors:computeRamp(active()).colors}),loadProject};
