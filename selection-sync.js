
(() => {
const el=id=>document.getElementById(id), invoke=(name,args)=>window.__TAURI_INTERNALS__.invoke(name,args);
const hasNative=()=>!!window.__TAURI_INTERNALS__?.invoke;
let enabled=false,session="",client=null,clients=[],record=null,revision=0,mode="discover",pending=null,busy=false,lastSent=0,lastPayload="",status="",clientSignature="",chosen="",lastError="",captureIssued=false,stopAfterRevert=false,lastRequested="",liveData=null;
let comparisonData=null,comparisonColors=null,comparisonIndexMap=null;
const mapPrefix='__tessera_selection:';
const mappedId=id=>mapPrefix+id;
const originalId=id=>id?.startsWith(mapPrefix)?id.slice(mapPrefix.length):id;
const colorKey=h=>parseInt(h.slice(1),16);
function statusLine(s){if(s!==status){status=s;el("selectionStatus").textContent=s;el("selectionStatus").title=s}}
function dirty(){revision++;lastPayload=""}
function focusedComparison(){
 const id=active().id;return currentComparisonOrder().includes(paletteKey(id))?id:null;
}
function command(type,fields={}){
 if(pending||!client||mode!=="preview")return false;
 pending={type,...fields,token:crypto.randomUUID()};lastError="";dirty();renderControls();return true;
}
function renderControls(){
 const live=el("liveSync");live.textContent=enabled?"LIVE OFF":"LIVE ON";live.setAttribute("aria-pressed",String(enabled));live.classList.toggle("ui-button-primary",enabled);
 live.disabled=mode==="commit"||stopAfterRevert||(!hasNative());
 el("selectionClient").disabled=!enabled||!!client||mode==="commit";
 el("selectionRevert").disabled=!enabled||!record||!!pending||mode==="commit";
 el("selectionTarget").textContent=record?.paletteId&&groups.some(g=>g.id===originalId(record.paletteId))?fullName(groups.find(g=>g.id===originalId(record.paletteId))):"";
}
// Build an exact one-to-one palette for the original selected pixels. Bridge
// v0.5 already maps equally sized palettes one-to-one, so no extension update.
function mappedCatalog(){
 if(!record||!comparisonColors?.length)return asepriteCatalog();
 const ids=new Set([focusedComparison(),originalId(record.paletteId),originalId(pending?.paletteId)].filter(Boolean));
 const palettes=[];
 for(const id of ids){const g=groups.find(v=>v.id===id);if(!g)continue;
  const r=computeRamp(g),partial=partialPaletteMapping(g),exact=partial?new Map(partial.entries):null,map=exact?comparisonColors.map(h=>exact.get(h.toUpperCase())||h):buildSourcePaletteMap(comparisonColors,r.colors.map(c=>c.hex),outlineColors(g,r),sourceOutlineColors);
  palettes.push({id:mappedId(g.id),name:fullName(g),colors:map.map((h,i)=>h||comparisonColors[i]),outlines:[]})
 }
 return palettes.length?{format:"TesseraPaletteCatalog",version:1,palettes}:asepriteCatalog();
}
window.liveComparisonPreview=(colors,outlines)=>{
 if(!comparisonData||source?.data!==comparisonData)return null;
 return recolorSourceRoles(comparisonData,colors,outlines,comparisonColors,comparisonIndexMap,sourceOutlineColors)
};
function resetSession(){
 client=null;clients=[];record=null;mode="discover";pending=null;lastError="";chosen="";clientSignature="";captureIssued=false;stopAfterRevert=false;lastRequested="";liveData=null;
 el("selectionClient").replaceChildren(new Option("接続先",""));dirty();renderControls();
}
function stop(){
 if(!enabled)return;
 if(client){mode="commit";pending=null;stopAfterRevert=false;dirty();renderControls();tick()}
 else{enabled=false;resetSession();statusLine("OFF")}
}
function start(){
 if(!hasNative()){statusLine("デスクトップ版で利用できます");return}
 if(liveSyncEnabled)stopLiveSync();
 resetSession();session=crypto.randomUUID();enabled=true;statusLine("接続待ち");renderControls();tick();
}
function connect(d){
 if(client||captureIssued||!d?.ready||!d.selectionReady)return;
 client=d;mode="preview";captureIssued=true;dirty();
 command("capture");statusLine("取り込み中");renderControls();
}
function updateClients(raw){
 const now=Math.floor(Date.now()/1000);
 clients=raw.flatMap(s=>{try{const d=JSON.parse(s);return d.format==="TesseraBridgeClient"&&d.version===1&&d.session===session&&Math.abs(now-d.timestamp)<=5?[d]:[]}catch{return[]}});
 if(!client){
  const choices=clients.filter(d=>d.ready&&d.importTool),ready=choices.filter(d=>d.selectionReady);
  const sign=JSON.stringify(choices.map(d=>[d.id,d.docToken,d.name,d.layer,d.frame,d.selectionReady]));
  if(sign!==clientSignature){
   const select=el("selectionClient");select.replaceChildren(new Option("接続先を選択",""));
   for(const d of choices){const opt=new Option(d.name+" / "+d.layer+" F"+d.frame+(d.selectionReady?"":" (選択なし)"),d.id);select.append(opt)}
   select.value=choices.some(d=>d.id===chosen)?chosen:ready.length===1?ready[0].id:"";clientSignature=sign;
  }
  // Never pick arbitrarily among multiple selected documents.
  const chosenDoc=choices.find(d=>d.id===chosen);
  if(chosenDoc?.selectionReady){connect(chosenDoc);return null}
  if(!chosen&&ready.length===1){connect(ready[0]);return null}
  statusLine(!choices.length?(clients.length?"Bridge v0.5.0 が必要":"接続待ち"):ready.length>1&&!chosen?"接続先を選択":"Asepriteで範囲を選択");
  return null;
 }
 const d=clients.find(c=>c.id===client.id&&c.docToken===client.docToken);
 if(!d){statusLine("接続待ち");return null}
 if(d.phase==="stopped"&&mode==="commit"&&d.ack===revision){
  enabled=false;resetSession();statusLine("OFF");return null;
 }
 if(pending&&d.importAck===pending.token){
  const prev=pending;pending=null;lastError=d.actionError||"";dirty();
  if(stopAfterRevert&&prev.type==="revert"){stopAfterRevert=false;if(!lastError){stop();return null}}
 }
 if(Array.isArray(d.imports)){record=d.imports[0]||null}
 const error=lastError||record?.error||d.error;
 statusLine(error|| (d.phase==="paused"?"接続中の画像に戻ってください":!record?"取り込み中":!liveData?"読み込み中":!focusedComparison()?"比較パネルを選択":record.paletteId?"同期中":"配色を反映中"));
 return d;
}
async function readPreview(r){
 const bytes=await invoke("read_bridge_import",{clientId:client.id,importId:r.id});
 const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:"image/png"})),img=new Image();
 try{
  img.src=url;await img.decode();if(img.width!==r.width||img.height!==r.height)throw Error("プレビューサイズ不一致");
  if(!enabled||mode!=="preview"||record?.id!==r.id)return;
  const c=document.createElement("canvas");c.width=img.width;c.height=img.height;const ctx=c.getContext("2d");ctx.drawImage(img,0,0);liveData=ctx.getImageData(0,0,c.width,c.height);
  comparisonData=liveData;comparisonColors=r.colors.slice();comparisonIndexMap=indexMap(liveData,comparisonColors);
  setSource(liveData,"Aseprite / "+r.layer+" F"+r.frame,r.colors);
 }finally{URL.revokeObjectURL(url)}
}
async function tick(){
 if(!enabled){renderControls();return}if(busy||!hasNative())return;busy=true;
 try{
  // Avoid coloring an unrelated file if another source image replaces this import.
  if(mode==="preview"&&liveData&&source?.data!==liveData){stop();statusLine("画像切替のためLIVE停止")}
  const control={importTool:true,clientId:client?.id||"",docToken:client?.docToken||"",mode,revision,...(pending?{action:pending}:{})};
  const catalog=mappedCatalog(),sig=JSON.stringify([catalog,control]);
  if(sig!==lastPayload||Date.now()-lastSent>=1500){
   await invoke("publish_palette_sync",{snapshot:JSON.stringify({format:"TesseraLive",version:1,active:true,session,timestamp:Math.floor(Date.now()/1000),catalog,control})});
   lastPayload=sig;lastSent=Date.now();
  }
  const d=updateClients(await invoke("list_bridge_clients"));
  if(client&&record&&mode==="preview"){
   if(record.previewReady&&!liveData)await readPreview(record);
   const group=focusedComparison(),target=group?mappedId(group):null;
   if(liveData&&target&&!pending&&!stopAfterRevert&&!record.error&&record.paletteId!==target&&lastRequested!==target&&d?.phase!=="paused"){
    lastRequested=target;command("assign",{id:record.id,paletteId:target});
   }
   if(record.paletteId===target)lastRequested="";
  }
  renderControls();
 }catch(e){statusLine("接続エラー: "+e)}finally{busy=false}
}
el("selectionClient").onchange=()=>{chosen=el("selectionClient").value;const d=clients.find(x=>x.id===chosen);if(d?.selectionReady)connect(d);tick()};
el("selectionRevert").onclick=()=>{if(!record)return;if(command("revert",{id:record.id})){stopAfterRevert=true;renderControls();tick()}};
window.openLegacyManagedSync=window.openManagedSync;
window.openManagedSync=()=>enabled?stop():start();
window.stopLegacyManagedSync=window.stopManagedSync;
window.stopManagedSync=stop;
setInterval(tick,350);renderControls();
})();
