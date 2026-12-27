/* Opt-in local editor protocol: the live UI remains the only palette state owner. */
(()=>{
"use strict";
const button=$("editorApi"),native=()=>!!window.__TAURI_INTERNALS__?.invoke;
const invoke=(cmd,args)=>window.__TAURI_INTERNALS__.invoke(cmd,args);
let session=null,polling=false,starting=false,serial=0,signature="",lastAction="";
const allowed=new Set(["get_state","get_project","get_preview","create_palette","create_variant","edit_palette","adjust_palette","select_palette","set_comparison","import_texture","set_source_outlines","undo","redo"]);
function fail(message){throw Error(message)}
function object(value,label){if(!value||typeof value!=="object"||Array.isArray(value))fail(label+" must be an object");return value}
function keys(o,list){for(const k of Object.keys(o))if(!list.includes(k))fail("Unknown field: "+k)}
function number(v,min,max,label,integer=false){if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max||(integer&&!Number.isInteger(v)))fail(label+" is out of range");return v}
function name(v){if(typeof v!=="string"||!v.trim()||v.trim().length>64)fail("Name must contain 1–64 characters");return v.trim()}
function hex(v){if(typeof v!=="string"||!HEX.test(v))fail("Expected #RRGGBB");return v.toUpperCase()}
function group(id){const g=groups.find(g=>g.id===id);if(!g)fail("Palette ID not found");return g}
function revision(){
 const current=JSON.stringify([projectClosed,committedGroups(),activeId,currentComparisonOrder(),comparisonMode,sourceVersion,sourceRoleVersion]);
 if(current!==signature){signature=current;serial++}
 return (session||"offline")+":"+serial;
}
function describe(g){const r=computeRamp(g);return {...structuredClone(g),basisHex:mapGamut(r.nodes[Math.floor(r.nodes.length/2)]).hex,colors:r.colors.map(c=>c.hex),outlineCount:g.outlineEnabled?outlineCount(g):0,outlineColors:outlineColors(g,r)}}
function state(){const rev=revision();return {revision:rev,projectOpen:!projectClosed,activeId:projectClosed?null:activeId,comparison:projectClosed?[]:currentComparisonOrder().map(k=>k===sourceKey?{source:true}:{paletteId:k.slice("palette:".length)}),palettes:projectClosed?[]:orderedRows().map(describe),source:projectClosed||!source?null:{name:source.name,width:source.data.width,height:source.data.height,colors:sourcePalette.slice(),outlineColors:[...sourceOutlineColors]},undoAvailable:historyPast.length>0,redoAvailable:historyFuture.length>0,editing:!!(adjustSession||historyDrag||renamingGroupId||previewDrag||projectSaveBusy||newProjectBusy)}}
function guard(args,expectedSession,expiresAt=Infinity){
 if(Date.now()>expiresAt)fail("Editor request expired");
 if(session!==expectedSession)fail("Editor API stopped");
 if(projectClosed)fail("Open a project in Tessera first");
 if(!!(adjustSession||historyDrag||renamingGroupId||previewDrag||projectSaveBusy||newProjectBusy||document.querySelector("dialog[open]")))fail("Tessera is busy editing or displaying a dialog; finish that operation first");
 if(document.activeElement?.matches("input[type=text],input[type=number],textarea,[contenteditable=true]"))fail("Finish the active text/number edit first");
 if(typeof args.expectedRevision!=="string"||args.expectedRevision!==revision())fail("Revision conflict. Read get_state again before editing.");
}
function positions(values){if(!Array.isArray(values)||values.length<2||values.length>32)fail("samplePositions must contain 2–32 points");return values.map((v,i)=>{number(v,0,1,"sample position");if(i&&v<values[i-1])fail("Sample positions must be ascending");return {t:v,h:null}})}
function curveNodes(values){
 if(!Array.isArray(values)||values.length<2||values.length>64)fail("nodes must contain 2–64 points");
 return values.map((p,i)=>{object(p,"node");keys(p,["l","c","h"]);const l=number(p.l,0,1,"L"),c=number(p.c,0,.4,"C"),h=number(p.h,0,360,"H");if(i&&l<values[i-1].l)fail("Control points must be ordered from dark to light");return {l,c,h:wrapH(h)}});
}
function patchPalette(g,patch){
 object(patch,"patch");keys(patch,["name","baseHex","blend","hueMode","nodes","count","samplePositions","outlineCount","outlineHex"]);
 if("name"in patch)g.name=name(patch.name);
 if("baseHex"in patch&&"nodes"in patch)fail("Choose baseHex or explicit nodes, not both");
 if("baseHex"in patch)rebaseCurve(g,hex(patch.baseHex));
 if("nodes"in patch){g.nodes=curveNodes(patch.nodes);g.mode="curve";g.huePolicy="manual";g.samples=g.samples.map(({t,h})=>({t,h}));}
 if("blend"in patch){if(!["OKLCH","RGB","HSV"].includes(patch.blend))fail("Invalid blend mode");g.blend=patch.blend}
 if("hueMode"in patch){if(!["none","lightness","distance"].includes(patch.hueMode))fail("Invalid hue basis");g.hueMode=patch.hueMode}
 if("count"in patch&&"samplePositions"in patch)fail("Choose count or samplePositions, not both");
 if("count"in patch)g.samples=uniform(number(patch.count,2,32,"count",true));
 if("samplePositions"in patch)g.samples=positions(patch.samplePositions);
 if("outlineCount"in patch){const n=number(patch.outlineCount,0,8,"outlineCount",true);g.outlineEnabled=n>0;g.outlineCount=n||1;delete g.outlineExact}
 if("outlineHex"in patch){g.outlineHex=patch.outlineHex===null?null:hex(patch.outlineHex);delete g.outlineExact}
 if(!Object.keys(patch).length)fail("No fields to edit");
 return g;
}
function commitPalette(g,created=false){
 historyObserve();
 if(created){if(groups.length>=512)fail("Palette limit reached");groups.push(g);if(g.parentId)collapsedParents.delete(g.parentId);assetsVersion++}
 else groups=groups.map(old=>old.id===g.id?g:old);
 chooseGroup(g.id);
 if(comparisonMode==="fixed"&&!fixedOrder().includes(paletteKey(g.id)))fixedComparisonOrder=[...fixedOrder(),paletteKey(g.id)];
 historyObserve();invalidate();return {revision:revision(),palette:describe(g)};
}
function projectSnapshot(){return {format:"Tessera",version:1,groups:structuredClone(committedGroups()),activeId,collapsedParents:[...collapsedParents],comparisonOrder:saveComparisonOrder(),comparisonMode,fixedComparisonOrder:savedFixedOrder(),source:source?{name:source.name,width:source.data.width,height:source.data.height,palette:sourcePalette.slice(),outlines:[...sourceOutlineColors],png:canvasFromData(source.data).toDataURL("image/png")}:null}}
async function dispatch(op,args,expectedSession,expiresAt){
 if(!allowed.has(op))fail("Unknown editor operation");
 object(args,"arguments");
 if(op==="get_state"){keys(args,[]);return state()}
 if(projectClosed)fail("Open a project in Tessera first");
 if(op==="get_project"){keys(args,[]);return {revision:revision(),project:projectSnapshot()}}
 if(op==="get_preview"){keys(args,["paletteId"]);if(!source)fail("No texture loaded");const id=args.paletteId??activeId;const data=id==="source"?source.data:comparisonImage(source.data,group(id));return {revision:revision(),width:data.width,height:data.height,png:canvasFromData(data).toDataURL("image/png")}}
 guard(args,expectedSession,expiresAt);
 switch(op){
 case "create_palette":{
   keys(args,["expectedRevision","name","baseHex","colors","patch"]);const n=name(args.name);if("baseHex"in args&&"colors"in args)fail("Choose baseHex or colors");
   let g;if("colors"in args){if(!Array.isArray(args.colors)||args.colors.length<2||args.colors.length>32)fail("colors must contain 2–32 HEX values");g=groupFromColors(n,args.colors.map(hex))}else{g=makeRamp(n,hex(args.baseHex??"#76646F"));ensureCurve(g)}if(args.patch)patchPalette(g,args.patch);return commitPalette(g,true);
 }
 case "create_variant":{
   keys(args,["expectedRevision","paletteId","name","patch"]);const old=group(args.paletteId),g=structuredClone(old);g.id=uid();for(const r of g.partialRules||[])if(r.targetId===old.id)r.targetId=g.id;g.parentId=parentOf(old).id;g.name=name(args.name);delete g.legacyOrphan;if(args.patch)patchPalette(g,args.patch);return commitPalette(g,true);
 }
 case "edit_palette":{
   keys(args,["expectedRevision","paletteId","patch"]);return commitPalette(patchPalette(structuredClone(group(args.paletteId)),args.patch));
 }
 case "adjust_palette":{
   keys(args,["expectedRevision","paletteId","values"]);const v=object(args.values,"values");keys(v,["h","hueShift","l","c","contrast","tone","strength"]);
   const vals={h:number(v.h??0,-360,360,"h"),hueShift:number(v.hueShift??0,-180,180,"hueShift"),l:number(v.l??0,-100,100,"l"),c:number(v.c??100,0,300,"c"),contrast:number(v.contrast??100,0,300,"contrast"),tone:v.tone??"linear",strength:number(v.strength??100,0,200,"strength")};if(!["linear","illuminate"].includes(vals.tone))fail("tone must be linear or illuminate");return commitPalette(adjustGroup(group(args.paletteId),vals).group);
 }
 case "select_palette":keys(args,["expectedRevision","paletteId"]);chooseGroup(group(args.paletteId).id);return {revision:revision(),activeId};
 case "set_comparison":{
   keys(args,["expectedRevision","paletteIds","includeSource"]);if(!Array.isArray(args.paletteIds)||args.paletteIds.length>512)fail("paletteIds must be an array");if("includeSource"in args&&typeof args.includeSource!=="boolean")fail("includeSource must be boolean");const ids=[...new Set(args.paletteIds.map(id=>group(id).id))];comparisonMode="fixed";fixedComparisonOrder=[...(args.includeSource===false?[]:[sourceKey]),...ids.map(paletteKey)];persist();invalidate(true,true);return{revision:revision(),comparison:fixedComparisonOrder.slice()};
 }
 case "set_source_outlines":{
   keys(args,["expectedRevision","colors"]);if(!source||!Array.isArray(args.colors))fail("No source or invalid colors");const marks=[...new Set(args.colors.map(hex))];if(marks.some(h=>!sourcePalette.includes(h)))fail("Outline colors must exist in the source palette");sourceOutlineColors=new Set(marks);sourceRoleVersion++;for(const b of document.querySelectorAll("#previews .source-outline-swatch"))b.setAttribute("aria-pressed",String(sourceOutlineColors.has(b.dataset.sourceColor.toUpperCase())));renderSourceSwatches();invalidate(false,true);return{revision:revision(),outlineColors:marks};
 }
 case "import_texture":{
   keys(args,["expectedRevision","name","png"]);const n=name(args.name);if(typeof args.png!=="string"||!args.png.startsWith("data:image/png;base64,")||args.png.length>24*1024*1024)fail("Expected a bounded PNG data URL");const img=new Image();img.src=args.png;await img.decode();if(!img.width||!img.height||img.width*img.height>4_194_304)fail("Texture exceeds the pixel limit");guard(args,expectedSession,expiresAt);const c=document.createElement("canvas");c.width=img.width;c.height=img.height;const ctx=c.getContext("2d");ctx.drawImage(img,0,0);setSource(ctx.getImageData(0,0,c.width,c.height),n);return{revision:revision(),source:{name:n,width:c.width,height:c.height,colors:sourcePalette.slice()}};
 }
 case "undo":keys(args,["expectedRevision"]);historyObserve();if(!historyPast.length)fail("Nothing to undo");undoEdit();return{revision:revision(),activeId};
 case "redo":keys(args,["expectedRevision"]);if(!historyFuture.length)fail("Nothing to redo");redoEdit();return{revision:revision(),activeId};
 }
}
function refreshButton(){button.textContent=session?"AI ON":"AI OFF";button.setAttribute("aria-pressed",String(!!session));button.classList.toggle("ui-button-primary",!!session);button.title=session?"ローカルAI編集を停止"+(lastAction?" / 最後: "+lastAction:""):"ローカルCLI・MCPからの編集を許可";button.disabled=starting||!native()}
async function start(){if(starting||session||!native())return;starting=true;refreshButton();const id=crypto.randomUUID();try{await invoke("editor_start",{session:id});session=id;serial=0;signature="";lastAction="";setStatus("AI編集を有効にしました")}catch(e){setStatus("AI編集の接続に失敗: "+e)}finally{starting=false;refreshButton()}}
async function stop(){const id=session;session=null;refreshButton();if(id)try{await invoke("editor_stop",{session:id})}catch(e){setStatus("AI編集の停止に失敗: "+e)}}
async function poll(){if(!session||polling)return;const id=session;polling=true;
 try{const req=await invoke("editor_poll",{session:id});if(!req||id!==session)return;const [requestId,raw]=req;let response;
  try{const o=JSON.parse(raw);object(o,"request");if(o.protocol!==1||o.session!==id||o.id!==requestId||typeof o.expiresAt!=="number"||Date.now()>o.expiresAt||o.expiresAt>Date.now()+60_000)fail("Invalid or expired editor request");const value=await dispatch(o.operation,o.arguments??{},id,o.expiresAt);response={ok:true,result:value};lastAction=o.operation;refreshButton()}
  catch(e){response={ok:false,error:e.message||String(e),revision:revision()}}
  const json=JSON.stringify({protocol:1,session:id,id:requestId,...response});if(id===session)await invoke("editor_respond",{session:id,id:requestId,response:json.length>31*1024*1024?JSON.stringify({protocol:1,session:id,id:requestId,ok:false,error:"Editor response exceeds size limit"}):json})
 }catch(e){if(id===session){await stop();setStatus("AI編集が停止しました: "+e)}}finally{polling=false}}
button.addEventListener("click",()=>session?stop():start());refreshButton();if(native())invoke("editor_startup_requested").then(on=>{if(on===true)start()}).catch(()=>{});setInterval(poll,120);window.addEventListener("beforeunload",()=>{if(session)invoke("editor_stop",{session}).catch(()=>{})});
})();
