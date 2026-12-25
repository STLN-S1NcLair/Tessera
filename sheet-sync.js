
(() => {
const el=id=>document.getElementById(id);
const dialog=el("sheetSyncDialog"), canvas=el("sheetCanvas"), ctx=canvas.getContext("2d");
const invoke=(name,args)=>window.__TAURI_INTERNALS__.invoke(name,args);
let enabled=false, session="", client=null, mode="discover", revision=0, records=[], clients=[], sourceImage=null, selected=-1, drag=null, busy=false, closed=false, lastPayload="", lastSent=0, status="", lastClient="";

let regionAction=null, regionSignature="", regionLayers=[], regionFrames=1, regionImageVersion=null, regionChecked=new Set(), regionDetails=new Set(), regionPaused=false, regionError="";
const nativeRegions=()=>!!client?.regionTool;
const colorHex=k=>"#"+Number(k).toString(16).padStart(6,"0").toUpperCase();
function command(action){
 if(regionAction){setStatusLine("前の操作の反映待ち");return false}
 regionAction={...action,token:crypto.randomUUID()};regionError="";markDirty();tick();return true;
}
function selectedPaletteColors(id){const p=asepriteCatalog().palettes.find(p=>p.id===id);return p?[...p.outlines,...p.colors]:[]}
function rankAt(i,n){return n===1?5000:Math.round(i*10000/(n-1))}
function colorChoice(colors,rank){
 const s=document.createElement("select");colors.forEach((hex,i)=>{const o=document.createElement("option");o.value=String(rankAt(i,colors.length));o.textContent=hex;o.style.background=hex;s.append(o)});
 if(colors.length)s.selectedIndex=Math.min(colors.length-1,Math.max(0,Math.round(Number(rank)*(colors.length-1)/10000)));return s;
}
function addPinned(id,hex){
 const g=groups.find(g=>g.id===id);if(!g||g.samples.length>=32||adjustSession){setStatusLine("パレットを追加できません（最大32色 / 色調整中は終了してください）");return null}
 const prior=selectedPaletteColors(id);if(prior.includes(hex))return rankAt(prior.indexOf(hex),prior.length);
 const l=hexLch(hex).l,r=computeRamp(g);let best=0,err=Infinity;
 for(let i=0;i<=1000;i++){const t=i/1000,e=Math.abs(r.get(t,0,null).l-l);if(e<err){err=e;best=t}}
 g.samples.push({t:best,h:null,hex});g.samples.sort((a,b)=>a.t-b.t);
 invalidate();persist();
 const colors=selectedPaletteColors(id);const i=colors.indexOf(hex);return i>=0?rankAt(i,colors.length):null;
}
function button(label,title,fn){const b=document.createElement("button");b.type="button";b.textContent=label;b.title=title;b.onclick=e=>{e.stopPropagation();fn()};return b}
function renderNativeRegions(){
 const rows=el("sheetRegionRows");rows.replaceChildren();
 const toolbar=document.createElement("div");toolbar.className="region-toolbar";
 toolbar.append(button("結合","選択した領域を結合",()=>{const ids=[...regionChecked];if(ids.length<2)return setStatusLine("2つ以上の領域を選択してください");if(command({type:"merge",id:ids[0],ids}))regionChecked.clear()}),button("分割","選択した領域を連結成分に分ける",()=>{const r=records[selected];if(r)command({type:"split",id:r.id})}));
 rows.append(toolbar);
 if(!records.length){const hint=document.createElement("p");hint.textContent="Asepriteの File > Scripts > Tessera Region Tools から領域を作成";hint.className="region-hint";rows.append(hint)}
 records.forEach((r,i)=>{
  const row=document.createElement("div");row.className="sheet-region-row"+(i===selected?" selected":"");
  const name=document.createElement("input");name.value=r.name;name.setAttribute("aria-label","領域名");name.maxLength=64;name.onchange=()=>command({type:"configure",id:r.id,name:name.value});
  const actions=document.createElement("div");actions.className="region-row-actions";
  const check=document.createElement("input");check.type="checkbox";check.title="結合対象";check.checked=regionChecked.has(r.id);check.onchange=()=>{if(check.checked)regionChecked.add(r.id);else regionChecked.delete(r.id)};
  actions.append(check,button("×","領域を削除（画像は保持）",()=>command({type:"remove",id:r.id})));
  const detail=document.createElement("small");detail.textContent=r.pixels+" px · "+r.layers.length+" layer · F"+r.first+(r.last!==r.first?"–"+r.last:"");
  if(r.warning)detail.textContent+=" / "+r.warning;
  const selector=document.createElement("select");selector.setAttribute("aria-label",r.name+" palette");refreshPaletteSelect(selector,r.paletteId);
  const empty=selector.querySelector('option[value=""]');if(empty)empty.textContent="未割り当て";else{const opt=document.createElement("option");opt.value="";opt.textContent="未割り当て";selector.prepend(opt);selector.value=r.paletteId}
  selector.onchange=()=>command({type:"configure",id:r.id,paletteId:selector.value});
  const swatches=document.createElement("div");swatches.className="sheet-region-colors";regionSwatches(swatches,r.paletteId);
  const more=document.createElement("details");more.className="region-details";more.open=regionDetails.has(r.id);more.ontoggle=()=>{if(more.open)regionDetails.add(r.id);else regionDetails.delete(r.id)};
  const summary=document.createElement("summary");summary.textContent="範囲・色対応";more.append(summary);
  const layers=document.createElement("select");layers.multiple=true;layers.size=Math.min(5,Math.max(2,regionLayers.length));layers.setAttribute("aria-label","対象レイヤー");
  for(const l of regionLayers){const o=document.createElement("option");o.value=l.id;o.textContent=l.name;o.selected=r.layers.includes(l.id);o.disabled=!l.editable;layers.append(o)}
  const scope=document.createElement("div");scope.className="region-scope";
  const f1=document.createElement("input"),f2=document.createElement("input");for(const [f,v] of [[f1,r.first],[f2,r.last]]){f.type="number";f.min=1;f.max=regionFrames;f.value=v;f.title="対象フレーム"}
  scope.append(f1,document.createTextNode("–"),f2,button("適用","対象レイヤーとフレームを反映",()=>command({type:"configure",id:r.id,layers:[...layers.selectedOptions].map(o=>o.value),first:Number(f1.value),last:Number(f2.value)})));
  more.append(layers,scope);
  const colors=selectedPaletteColors(r.paletteId);
  if(colors.length){
   for(const [key,rank] of Object.entries(r.roles||{})){
    const field=document.createElement("div");field.className="region-map";const chip=document.createElement("span");chip.style.background=colorHex(key);chip.title=colorHex(key);const s=colorChoice(colors,rank);
    s.onchange=()=>command({type:"mapping",id:r.id,color:Number(key),rank:Number(s.value)});field.append(chip,document.createTextNode("→"),s);more.append(field);
   }
  }
  const unknown=document.createElement("div");unknown.className="region-unknown";
  for(const [key,count] of Object.entries(r.unknown||{})){
    const info=document.createElement("small");info.textContent="未登録 "+colorHex(key)+" ("+count+" px)";const field=document.createElement("div");field.className="region-map";
    const chip=document.createElement("span");chip.style.background=colorHex(key);const s=colorChoice(colors,5000);
    field.append(chip,s,button("対応","選択色へ対応",()=>command({type:"resolve",id:r.id,color:Number(key),rank:Number(s.value)})),button("+","パレットに追加",()=>{if(regionAction)return;const v=addPinned(r.paletteId,colorHex(key));if(v!==null)command({type:"resolve",id:r.id,color:Number(key),rank:v})}),button("除外","この色を維持",()=>command({type:"resolve",id:r.id,color:Number(key),rank:"exclude"})));
    unknown.append(info,field);
  }
  row.append(name,actions,detail,selector,swatches,unknown,more);
  row.onclick=e=>{if(e.target.closest("select,input,button,details"))return;selected=i;if(groups.some(g=>g.id===r.paletteId))chooseGroup(r.paletteId);renderNativeRegions();draw()};
  rows.append(row);
 });
 renderControls();
}

const hasNative=()=>!!window.__TAURI_INTERNALS__?.invoke;
const paletteList=()=>orderedRows().map(g=>({id:g.id,name:fullName(g)}));
function setStatusLine(text){if(status!==text){status=text;el("sheetSyncStatus").textContent=text}}
function markDirty(){revision++;lastPayload=""}
const activeMode=()=>mode==="apply";
const waitingStop=()=>mode==="commit"||mode==="restore";
function renderControls(){
 el("sheetConnect").disabled=waitingStop()||(!client&&(!el("sheetClient").value||!enabled));
 el("sheetConnect").textContent=client?"切断":"接続";
 el("sheetClient").disabled=!!client;
 el("sheetApply").disabled=!sourceImage||waitingStop()||(!activeMode()&&!records.length);
 el("sheetApply").textContent=nativeRegions()?(regionPaused?"再開":activeMode()?"一時停止":"同期開始"):activeMode()?"確定して停止":"同期開始";
 el("sheetRestore").disabled=!sourceImage||waitingStop();el("sheetRestore").hidden=nativeRegions();
 el("sheetClear").disabled=!records.length||waitingStop();
 el("sheetRefresh").disabled=!enabled;
}
function refreshPaletteSelect(select,value){
 const list=paletteList();
 if(select.dataset.signature===JSON.stringify(list))return;
 select.dataset.signature=JSON.stringify(list);select.replaceChildren();
 for(const p of list){const opt=document.createElement("option");opt.value=p.id;opt.textContent=p.name;select.append(opt)}
 if(!list.some(p=>p.id===value)){const opt=document.createElement("option");opt.value=value;opt.textContent="(削除されたパレット)";select.append(opt)}
 select.value=value;
}
function regionSwatches(node,id){const g=groups.find(x=>x.id===id);const colors=g?computeRamp(g).colors.map(c=>c.hex):[];const signature=colors.join(",");if(node.dataset.signature===signature)return;node.dataset.signature=signature;node.replaceChildren();for(const color of colors){const chip=document.createElement("i");chip.style.background=color;node.append(chip)}}
function renderRegions(){
 if(nativeRegions()){renderNativeRegions();return}
 const rows=el("sheetRegionRows");rows.replaceChildren();
 records.forEach((r,i)=>{
  const row=document.createElement("div");row.className="sheet-region-row"+(i===selected?" selected":"");
  const label=document.createElement("b");label.textContent="Region "+(i+1);
  const remove=document.createElement("button");remove.type="button";remove.textContent="×";remove.title="解除";
  remove.onclick=e=>{e.stopPropagation();records.splice(i,1);selected=-1;markDirty();renderRegions();draw()};
  const detail=document.createElement("small");detail.textContent=r.x+", "+r.y+" / "+r.w+" × "+r.h;
  const select=document.createElement("select");select.setAttribute("aria-label","Region "+(i+1)+" palette");refreshPaletteSelect(select,r.paletteId);
  const swatches=document.createElement("div");swatches.className="sheet-region-colors";regionSwatches(swatches,r.paletteId);
  select.onchange=()=>{r.paletteId=select.value;markDirty();selected=i;regionSwatches(swatches,r.paletteId);draw()};
  row.onclick=e=>{if(e.target.closest("select,button"))return;selected=i;if(groups.some(g=>g.id===r.paletteId))chooseGroup(r.paletteId);for(const [j,node] of [...rows.children].entries())node.classList.toggle("selected",j===selected);draw()};
  row.append(label,remove,detail,select,swatches);rows.append(row);
 });
 renderControls();
}

function draw(){
 const overlay=el("sheetOverlay"),stage=el("sheetStage");overlay.replaceChildren();
 if(!sourceImage){canvas.width=1;canvas.height=1;canvas.style.width="1px";canvas.style.height="1px";return}
 const view=el("sheetViewport"),fit=Math.min(view.clientWidth/sourceImage.width,view.clientHeight/sourceImage.height);
 const zoom=el("sheetZoom").value==="fit"?Math.max(.05,Math.min(8,fit>=1?Math.floor(fit):fit)):Number(el("sheetZoom").value);
 if(canvas.width!==sourceImage.width||canvas.height!==sourceImage.height){canvas.width=sourceImage.width;canvas.height=sourceImage.height}
 canvas.style.width=sourceImage.width*zoom+"px";canvas.style.height=sourceImage.height*zoom+"px";
 stage.style.width=canvas.style.width;stage.style.height=canvas.style.height;
 ctx.imageSmoothingEnabled=false;ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(sourceImage,0,0);
 function rect(r,highlight){const el=document.createElement("div");el.className="sheet-selection-rect"+(highlight?" selected":"");Object.assign(el.style,{left:r.x*zoom+"px",top:r.y*zoom+"px",width:r.w*zoom+"px",height:r.h*zoom+"px"});overlay.append(el)}
 if(nativeRegions()){for(let i=0;i<records.length;i++){const r=records[i];ctx.save();ctx.fillStyle=i===selected?"#65e0c055":"#58a9d035";for(const [y,x,w] of r.mask||[])ctx.fillRect(x,y,w,1);ctx.restore()}}else records.forEach((r,i)=>rect(r,i===selected));
 if(drag)rect(dragRect(),true);
}

function pixel(e){
 const b=canvas.getBoundingClientRect();return [Math.max(0,Math.min(canvas.width-1,Math.floor((e.clientX-b.left)*canvas.width/b.width))),Math.max(0,Math.min(canvas.height-1,Math.floor((e.clientY-b.top)*canvas.height/b.height)))];
}
function dragRect(){const [x,y]=drag.a,[a,b]=drag.b;return {x:Math.min(x,a),y:Math.min(y,b),w:Math.abs(x-a)+1,h:Math.abs(y-b)+1}}
function intersects(a,b){return a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h}
canvas.addEventListener("pointerdown",e=>{if(nativeRegions()||!sourceImage||waitingStop()||e.button!==0)return;const p=pixel(e);drag={a:p,b:p};canvas.setPointerCapture(e.pointerId);draw()});
canvas.addEventListener("pointermove",e=>{if(drag){drag.b=pixel(e);draw()}});
canvas.addEventListener("pointercancel",()=>{drag=null;draw()});
canvas.addEventListener("pointerup",e=>{if(!drag)return;drag.b=pixel(e);const r=dragRect();drag=null;
 const overlap=records.findIndex(x=>intersects(x,r));
 if(overlap>=0){selected=overlap;if(r.w>1||r.h>1)setStatusLine("既存領域と重なっています");renderRegions();draw();return}
 if(records.length>=128){setStatusLine("128領域まで");draw();return}
 const pixels=ctx.getImageData(r.x,r.y,r.w,r.h).data;let unique=new Set();for(let i=0;i<pixels.length;i+=4){if(pixels[i+3])unique.add((pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2]);if(unique.size>32)break}
 if(!unique.size||unique.size>32){setStatusLine(!unique.size?"画像がない領域です":"32色以下の領域を選択してください");draw();return}
 records.push({...r,paletteId:active().id});selected=records.length-1;markDirty();renderRegions();draw();
});
el("sheetZoom").onchange=draw;new ResizeObserver(()=>{if(dialog.open&&sourceImage&&el("sheetZoom").value==="fit")draw()}).observe(el("sheetViewport"));
function updateClients(raw){
 const now=Math.floor(Date.now()/1000);
 clients=raw.flatMap(s=>{try{const d=JSON.parse(s);return d.format==="TesseraBridgeClient"&&d.version===1&&d.session===session&&Math.abs(now-d.timestamp)<=5?[d]:[]}catch{return []}});
 if(!client){
  const choices=clients.filter(x=>x.ready);
  const sig=JSON.stringify(choices.map(x=>[x.id,x.docToken,x.name,x.layer,x.width,x.height]));
  if(sig!==lastClient){const old=el("sheetClient").value;lastClient=sig;el("sheetClient").replaceChildren();
    const placeholder=document.createElement("option");placeholder.value="";placeholder.textContent="接続先を選択";el("sheetClient").append(placeholder);
    for(const d of choices){const opt=document.createElement("option");opt.value=d.id;opt.textContent=d.name+" / "+d.layer+" ("+d.width+"×"+d.height+")";el("sheetClient").append(opt)}
    el("sheetClient").value=choices.some(d=>d.id===old)?old:choices.length===1?choices[0].id:"";
  }
  setStatusLine(choices.length?"接続先を選択":clients.find(c=>c.phase==="manual")?.error||"Aseprite Bridge v0.4.0 の接続待ち");
 }else{
  const d=clients.find(x=>x.id===client.id);
  if(!d){setStatusLine("Asepriteからの応答待ち");return null}
  if(nativeRegions()){
    if(regionAction&&d.regionAck===regionAction.token){regionAction=null;regionError=d.actionError||"";markDirty()}
    regionPaused=d.phase==="paused";
    const sig=JSON.stringify([d.regions,d.layers,d.frameCount]);
    if(d.regions&&sig!==regionSignature){const prev=records[selected]?.id;records=d.regions;regionLayers=d.layers||[];regionFrames=d.frameCount||1;selected=records.findIndex(r=>r.id===prev);regionSignature=sig;renderRegions();draw()}
  }
  if(d.phase==="error"){setStatusLine(d.error||"同期停止");return d}
  if(d.phase==="stopped"&&waitingStop()&&d.ack===revision){resetConnection();if(closed)enabled=false;return d}
  setStatusLine(nativeRegions()?(regionError|| (d.phase==="paused"?"Undoを検知: 再開してください":d.phase==="applied"?"同期中":d.phase==="preview"?"Asepriteで領域を作成":"接続中")):d.phase==="applied"?"同期中":d.phase==="preview"?"ドラッグで領域を選択":"接続中");
  return d;
 }
 return null;
}
async function tick(){
 if(!enabled||busy||!hasNative())return;
 busy=true;
 try {
  const control={clientId:client?.id||"",docToken:client?.docToken||"",mode,revision,bindings:nativeRegions()?[]:records,regionTool:client?nativeRegions():true,...(regionAction?{action:regionAction}:{})};
  const catalog=asepriteCatalog();
  const payload={format:"TesseraLive",version:1,active:true,session,timestamp:Math.floor(Date.now()/1000),catalog,control};
  const sig=JSON.stringify([catalog,control]);
  if(sig!==lastPayload||Date.now()-lastSent>=1500){await invoke("publish_palette_sync",{snapshot:JSON.stringify(payload)});lastPayload=sig;lastSent=Date.now()}
  const d=updateClients(await invoke("list_bridge_clients"));
  if(client&&d?.imageReady&&(!sourceImage||(nativeRegions()&&d.imageVersion!==regionImageVersion))){
   const bytes=await invoke("read_bridge_sheet",{clientId:client.id});
   const image=new Image();const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:"image/png"}));
   try{image.src=url;await image.decode();if(image.width!==client.width||image.height!==client.height)throw Error("画像サイズが一致しません");sourceImage=image;regionImageVersion=d.imageVersion;draw()}finally{URL.revokeObjectURL(url)}
  }
  if(nativeRegions()){for(const [i,r] of records.entries()){const row=el("sheetRegionRows").querySelectorAll(".sheet-region-row")[i];if(row)regionSwatches(row.querySelector(".sheet-region-colors"),r.paletteId)}}else for(let i=0;i<records.length;i++){const select=el("sheetRegionRows").children[i]?.querySelector("select");if(select){refreshPaletteSelect(select,records[i].paletteId);regionSwatches(select.parentElement.querySelector(".sheet-region-colors"),records[i].paletteId)}}
  renderControls();
 }catch(e){setStatusLine("接続エラー: "+e)}
 finally{busy=false}
}
function resetConnection(){regionAction=null;regionSignature="";regionImageVersion=null;regionChecked.clear();regionDetails.clear();regionPaused=false;regionError="";client=null;sourceImage=null;records=[];selected=-1;mode="discover";lastClient="";markDirty();renderRegions();draw()}
function open(){
 if(!hasNative()){setStatusLine("デスクトップ版で利用できます");dialog.show();return}
 if(!enabled){
  if(liveSyncEnabled)stopLiveSync();
  resetConnection();session=crypto.randomUUID();enabled=true;closed=false;
  markDirty();tick();
 }
 if(!dialog.open)dialog.show();
}
el("sheetClient").onchange=renderControls;
el("sheetRefresh").onclick=()=>{lastClient="";tick()};
el("sheetConnect").onclick=()=>{if(client){mode="commit";markDirty();renderControls();tick();return}const d=clients.find(c=>c.id===el("sheetClient").value&&c.ready);if(!d)return;client=d;mode="preview";markDirty();renderControls();tick()};
el("sheetApply").onclick=()=>{if(!sourceImage)return;if(nativeRegions()){if(regionPaused){command({type:"resume"});return}mode=activeMode()?"preview":"apply"}else mode=activeMode()?"commit":"apply";markDirty();renderControls();tick()};
el("sheetRestore").onclick=()=>{if(!sourceImage)return;mode="restore";markDirty();renderControls();tick()};
el("sheetClear").onclick=()=>{if(nativeRegions()){if(confirm("全領域の登録を削除しますか？（画像は保持）"))command({type:"clear"});return}records=[];selected=-1;markDirty();renderRegions();draw()};
el("sheetSyncClose").onclick=()=>dialog.close();
el("legacyLiveOpen").onclick=()=>{if(client){setStatusLine("現在の同期を停止してから手動連携を開いてください");return}enabled=false;dialog.close();liveSyncUI();el("liveSyncDialog").showModal()};
window.openManagedSync=open;
window.stopManagedSync=()=>{if(!enabled)return;closed=true;if(client){mode="commit";markDirty();tick()}else enabled=false;dialog.close()};

const header=dialog.querySelector(".sheet-sync-head");
let panelDrag=null;
header.addEventListener("pointerdown",e=>{if(e.button!==0||e.target.closest("button"))return;const r=dialog.getBoundingClientRect();panelDrag={dx:e.clientX-r.left,dy:e.clientY-r.top};header.setPointerCapture(e.pointerId)});
header.addEventListener("pointermove",e=>{if(!panelDrag)return;dialog.style.right="auto";dialog.style.left=Math.max(0,Math.min(innerWidth-dialog.offsetWidth,e.clientX-panelDrag.dx))+"px";dialog.style.top=Math.max(0,Math.min(innerHeight-dialog.offsetHeight,e.clientY-panelDrag.dy))+"px"});
header.addEventListener("pointerup",()=>panelDrag=null);header.addEventListener("pointercancel",()=>panelDrag=null);

setInterval(tick,500);
})();
