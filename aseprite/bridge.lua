-- Tessera Bridge: exact, region-bounded RGB palette replacement.
local Bridge = {}
local bridgeLocale = "en"
local function localText(ja,en) return bridgeLocale=="ja" and ja or en end
local function chooseBridgeLocale(plugin)
  local saved=plugin.preferences.locale
  if saved=="ja" or saved=="en" then bridgeLocale=saved;return end
  local ok,language=pcall(function() return app.preferences.general.language end)
  if not ok or type(language)~="string" then language=os.getenv("LANG") or "" end
  bridgeLocale=language:lower():match("^ja") and "ja" or "en"
end


local pc = app.pixelColor
local function hex(v)
  assert(type(v)=="string" and v:match("^#%x%x%x%x%x%x$"),"Invalid palette color")
  return v:upper()
end
local function rgbKey(h) return tonumber(hex(h):sub(2),16) end
local function pixelKey(p) return pc.rgbaR(p)*65536+pc.rgbaG(p)*256+pc.rgbaB(p) end
local function matchPixel(k,a) return pc.rgba(k//65536,(k//256)%256,k%256,a) end
local function copyColors(values,minimum,maximum)
  local n=values and #values or 0
  assert(n>=minimum and n<=maximum,"Invalid palette length")
  local out={}
  for i=1,n do out[i]=hex(values[i]) end
  return out
end
function Bridge.decodeCatalog(raw)
  assert(type(raw)=="string" and #raw<=2097152,"Catalog too large")
  local doc=json.decode(raw)
  assert(doc.format=="TesseraPaletteCatalog" and doc.version==1,"Tessera palette catalog v1 required")
  assert(doc.palettes and #doc.palettes>=1 and #doc.palettes<=512,"Invalid catalog size")
  local result,seen={},{}
  for i=1,#doc.palettes do
    local p=doc.palettes[i]
    assert(type(p.id)=="string" and #p.id<=128 and not seen[p.id],"Invalid palette ID")
    assert(type(p.name)=="string" and #p.name<=512,"Invalid palette name")
    seen[p.id]=true
    result[i]={id=p.id,name=p.name,colors=copyColors(p.colors,1,32),outlines=copyColors(p.outlines,0,8)}
  end
  if doc.source then
    result[#result+1]={id="__source",name=localText("Tessera 元画像の抽出色","Tessera source colors"),colors=copyColors(doc.source,1,32),outlines={},sourceOnly=true}
  end
  return result
end
function Bridge.readCatalog(path)
  local f,err=io.open(path,"rb");assert(f,err or "Cannot open catalog")
  local raw=f:read(2097153);f:close()
  return Bridge.decodeCatalog(raw or "")
end
local function mappingRank(i,n,m)
  if n==1 then return math.floor((m-1)/2+0.5)+1 end
  return math.floor((i-1)/(n-1)*(m-1)+0.5)+1
end
function Bridge.makeMapping(source,target)
  local mapping={}
  local function assign(from,to)
    local k,v=rgbKey(from),rgbKey(to)
    -- One source RGB cannot safely represent two distinct roles.
    assert(mapping[k]==nil or mapping[k]==v,localText("元色が重複し、置換先が異なります: ","Duplicate source color has conflicting targets: ")..from)
    mapping[k]=v
  end
  for i,h in ipairs(source.colors) do assign(h,target.colors[mappingRank(i,#source.colors,#target.colors)]) end
  for i,h in ipairs(source.outlines or {}) do
    local t=target.outlines or {}
    assign(h,#t>0 and t[mappingRank(i,#source.outlines,#t)] or h)
  end
  return mapping
end
function Bridge.selectionForSlices(slices)
  local selection=Selection()
  for _,s in ipairs(slices) do
    local r=s.bounds
    if r.width>0 and r.height>0 then selection:add(r) end
  end
  return selection
end
local function eachSelectedPixel(cel,selection,fn)
  assert(selection and not selection.isEmpty,localText("対象範囲を選択してください","Select target region"))
  local image=cel.image
  assert(image.colorMode==ColorMode.RGB,localText("RGB画像のみ対応しています","Only RGB images are supported"))
  local b,pos=selection.bounds,cel.position
  local x0=math.max(0,b.x-pos.x); local x1=math.min(image.width-1,b.x+b.width-1-pos.x)
  local y0=math.max(0,b.y-pos.y); local y1=math.min(image.height-1,b.y+b.height-1-pos.y)
  for y=y0,y1 do
    for x=x0,x1 do
      if selection:contains(pos.x+x,pos.y+y) then
        local pixel=image:getPixel(x,y)
        if pc.rgbaA(pixel)>0 then fn(x,y,pixel) end
      end
    end
  end
end
-- Sort representative source colors by OKLab lightness, like Tessera.
local function linear(v) v=v/255;return v<=0.04045 and v/12.92 or ((v+.055)/1.055)^2.4 end
local function lightness(k)
  local r,g,b=linear(k//65536),linear((k//256)%256),linear(k%256)
  local l=(.4122214708*r+.5363325363*g+.0514459929*b)^(1/3)
  local m=(.2119034982*r+.6806995451*g+.1073969566*b)^(1/3)
  local s=(.0883024619*r+.2817188376*g+.6299787005*b)^(1/3)
  return .2104542553*l+.7936177850*m-.0040720468*s
end
function Bridge.extractSource(cel,selection)
  local keys,seen={},{}
  eachSelectedPixel(cel,selection,function(_,_,p)
    local k=pixelKey(p)
    if not seen[k] then
      seen[k]=true;keys[#keys+1]=k
      assert(#keys<=32,localText("抽出色が32色を超えています。素材1種類の範囲を選択するか、Tesseraの元パレットを指定してください。","More than 32 colors. Select one material or specify the Tessera source palette."))
    end
  end)
  assert(#keys>0,localText("選択範囲に不透明な色がありません","No opaque colors in selection"))
  table.sort(keys,function(a,b) local x,y=lightness(a),lightness(b);return x==y and a<b or x<y end)
  local colors={};for i,k in ipairs(keys) do colors[i]=string.format("#%06X",k) end
  return {id="__capture",name=localText("選択範囲の抽出色","Selection colors"),colors=colors,outlines={}}
end
function Bridge.plan(cel,selection,mapping)
  local dest=Image(cel.image)
  local scanned,matched,changed=0,0,0
  eachSelectedPixel(cel,selection,function(x,y,p)
    scanned=scanned+1
    local key=pixelKey(p);local to=mapping[key]
    if to~=nil then
      matched=matched+1
      if to~=key then dest:drawPixel(x,y,matchPixel(to,pc.rgbaA(p)));changed=changed+1 end
    end
  end)
  return {image=dest,scanned=scanned,matched=matched,changed=changed}
end
function Bridge.apply(cel,plan)
  if plan.changed==0 then return false end
  app.transaction("Tessera palette apply",function() cel.image=plan.image end)
  app.refresh()
  return true
end
local function getEditableCel()
  local sprite,cel=app.sprite,app.cel
  assert(sprite and cel and sprite.colorMode==ColorMode.RGB,localText("RGBスプライトの編集対象セルを選択してください","Select an editable RGB sprite cel"))
  assert(not cel.layer.isTilemap,localText("タイルマップは未対応です","Tilemaps are not supported"))
  local layer=cel.layer
  while layer and layer~=sprite do
    assert(layer.isEditable and layer.isVisible,localText("表示中のロックされていないレイヤーを選択してください","Select a visible, unlocked layer"))
    layer=layer.parent
  end
  return sprite,cel
end
local function chooseSlices(sprite)
  local slices={}
  for _,sl in ipairs(sprite.slices) do if sl.bounds.width>0 and sl.bounds.height>0 then slices[#slices+1]=sl end end
  if #slices==0 then return nil end
  local candidates=slices
  if #slices>24 then
    local filter=Dialog{title=localText("Tessera | スライス絞り込み","Tessera | Filter slices")}:entry{id="prefix",label=localText("名前を含む","Name contains"),text=""}:button{id="ok",text=localText("絞り込む","Filter")}:button{text=localText("キャンセル","Cancel")}:show().data
    if not filter.ok then return nil end
    candidates={}
    for _,sl in ipairs(slices) do if sl.name:find(filter.prefix,1,true) then candidates[#candidates+1]=sl end end
    assert(#candidates>0 and #candidates<=24,localText("1～24件に絞り込んでください","Filter to 1–24 results"))
  end
  local dlg=Dialog{title=localText("Tessera | 対象スライス","Tessera | Target slices")}
  for i,sl in ipairs(candidates) do
    local r=sl.bounds
    dlg:check{id="slice"..i,text=sl.name.." ("..r.x..","..r.y.." / "..r.width.."x"..r.height..")",selected=false}
    dlg:newrow()
  end
  dlg:button{id="ok",text=localText("選択","Select")}:button{text=localText("キャンセル","Cancel")}:show()
  if not dlg.data.ok then return nil end
  local chosen={};for i,sl in ipairs(candidates) do if dlg.data["slice"..i] then chosen[#chosen+1]=sl end end
  assert(#chosen>0,localText("スライスを1つ以上選択してください","Select at least one slice"))
  return Bridge.selectionForSlices(chosen),#chosen
end
local function registerRegion()
  local sprite=assert(app.sprite,localText("スプライトを開いてください","Open a sprite"))
  local sel=sprite.selection;assert(not sel.isEmpty,localText("矩形で登録する領域を選択してください","Select a rectangular region"))
  local r=sel.bounds
  assert(r.width*r.height<=4194304,localText("選択範囲が大きすぎます","Selection is too large"))
  for y=r.y,r.y+r.height-1 do for x=r.x,r.x+r.width-1 do
    assert(sel:contains(x,y),localText("領域登録は矩形1つずつです。離れた選択範囲は一括適用でそのまま使用できます。","Register one rectangular region at a time. Noncontiguous selections can be used with Apply palettes."))
  end end
  local d=Dialog{title=localText("Tessera | 領域登録","Tessera | Register region")}:entry{id="name",label=localText("名前","Name"),text="Tessera "..(#sprite.slices+1)}:button{id="ok",text=localText("登録","Register")}:button{text=localText("キャンセル","Cancel")}:show().data
  if not d.ok then return end
  local name=d.name:match("^%s*(.-)%s*$");assert(name~="",localText("領域名を入力してください","Enter region name"))
  for _,s in ipairs(sprite.slices) do assert(s.name~=name,localText("同名の領域があります","A region with that name already exists")) end
  app.transaction("Tessera region",function() local slice=sprite:newSlice(r);slice.name=name end);app.refresh()
end
local function showApply(plugin)
  local sprite,cel=getEditableCel()
  assert(not sprite.selection.isEmpty or #sprite.slices>0,localText("選択範囲またはスライスが必要です","Selection or slices required"))
  local pick=Dialog{title=localText("Tessera | パレット読込","Tessera | Import palette")}:file{id="path",label="JSON",filename=plugin.preferences.catalog or "",open=true,entry=true,filetypes={"json"}}:button{id="ok",text=localText("読み込む","Import")}:button{text=localText("キャンセル","Cancel")}:show().data
  if not pick.ok then return end
  local list=Bridge.readCatalog(pick.path)
  plugin.preferences.catalog=pick.path
  local sourceOptions,targetOptions,byOption={}, {}, {}
  local capture=localText("現在の選択範囲から抽出","Extract from current selection")
  if not sprite.selection.isEmpty then sourceOptions[1]=capture end
  for i,p in ipairs(list) do
    local label=string.format("%02d  %s (%d+%d)",i,p.name,#p.outlines,#p.colors)
    byOption[label]=p;sourceOptions[#sourceOptions+1]=label
    if not p.sourceOnly then targetOptions[#targetOptions+1]=label end
  end
  local scopes={};if not sprite.selection.isEmpty then scopes[#scopes+1]=localText("現在の選択範囲","Current selection") end
  if #sprite.slices>0 then scopes[#scopes+1]=localText("スライスを複数指定","Select multiple slices") end
  local dlg=Dialog{title=localText("Tessera | 一括適用","Tessera | Apply palettes")}
  dlg:combobox{id="from",label=localText("置換元","Source palette"),options=sourceOptions,option=sourceOptions[1]}
  dlg:combobox{id="to",label=localText("置換先","Target palette"),options=targetOptions,option=targetOptions[1]}
  dlg:combobox{id="scope",label=localText("対象","Target"),options=scopes,option=scopes[1]}
  dlg:label{text=localText("現在のレイヤー・フレームだけ編集します。","Only the current layer and frame will be edited.")}
  dlg:button{id="ok",text=localText("確認","Review")}:button{text=localText("キャンセル","Cancel")}:show()
  local d=dlg.data;if not d.ok then return end
  local from=d.from==capture and Bridge.extractSource(cel,sprite.selection) or byOption[d.from]
  local to=assert(byOption[d.to],localText("置換先を選択してください","Choose target palette"))
  local sel,n
  if d.scope==localText("現在の選択範囲","Current selection") then sel=sprite.selection else sel,n=chooseSlices(sprite);if not sel then return end end
  local plan=Bridge.plan(cel,sel,Bridge.makeMapping(from,to))
  if plan.changed==0 then app.alert(localText("変更される色がありません。置換元と対象範囲を確認してください。","No colors will change. Check source and target region."));return end
  local confirm=app.alert{title=localText("Tessera | 一括適用","Tessera | Apply palettes"),text={from.name.." → "..to.name,(n and n..localText(" 領域 / "," regions / ") or "")..localText("変更: ","Changed: ")..plan.changed.." px",localText("一致しない色は変更しません。保存は行いません。","Unmatched colors are preserved. No automatic save.")},buttons={localText("適用","Apply"),localText("キャンセル","Cancel")}}
  if confirm==1 then Bridge.apply(cel,plan) end
end
local function protect(fn)
  local ok,err=pcall(fn);if not ok then app.alert{title="Tessera",text=tostring(err)} end
end

-- Live sessions keep an immutable source image and an exact last-applied image.
-- Each independently assigned region is evaluated against the original pixels.
function Bridge.newLiveState(cel)
  assert(cel.image.width*cel.image.height<=4194304,localText("同期対象が大きすぎます","Sync target too large"))
  return {base=Image(cel.image),expected=Image(cel.image),position=Point(cel.position.x,cel.position.y),bindings={},occupied=Selection()}
end
function Bridge.assertLiveUnchanged(state,cel)
  assert(cel.position.x==state.position.x and cel.position.y==state.position.y and cel.image:isEqual(state.expected),
    localText("画像が編集またはUndoされました。上書きを防ぐため同期を停止しました。","Image changed or was undone. Sync stopped to prevent overwriting."))
end
function Bridge.addLiveBinding(state,selection,source,targetId)
  assert(#state.bindings<128,localText("最大128件まで登録できます","Up to 128 regions"))
  assert(not selection.isEmpty,localText("対象領域がありません","No target region"))
  local copy=Selection();copy:add(selection)
  local overlap=Selection();overlap:add(copy);overlap:intersect(state.occupied)
  assert(overlap.isEmpty,localText("登録済み領域と重なっています","Overlaps a registered region"))
  local pixels={}
  eachSelectedPixel({image=state.base,position=state.position},copy,function(x,y,p)
    pixels[#pixels+1]={x=x,y=y,p=p,key=pixelKey(p)}
  end)
  assert(#pixels>0,localText("選択範囲に画像がありません","No image in selection"))
  state.occupied:add(copy)
  state.bindings[#state.bindings+1]={pixels=pixels,source=source,targetId=targetId,selection=copy}
end
function Bridge.updateLive(state,cel,list)
  Bridge.assertLiveUnchanged(state,cel)
  local byId={};for _,p in ipairs(list) do byId[p.id]=p end
  local maps={}
  for i,b in ipairs(state.bindings) do
    local target=assert(byId[b.targetId],localText("同期先のパレットがありません","Sync target palette missing"))
    maps[i]=Bridge.makeMapping(b.source,target)
  end
  local out=Image(state.base)
  for i,b in ipairs(state.bindings) do
    local map=maps[i]
    for _,p in ipairs(b.pixels) do
      local target=map[p.key]
      if target and target~=p.key then out:drawPixel(p.x,p.y,matchPixel(target,pc.rgbaA(p.p))) end
    end
  end
  if out:isEqual(state.expected) then return false end
  app.transaction("Tessera live palette",function() cel.image=out end)
  state.expected=Image(cel.image);app.refresh();return true
end
function Bridge.restoreLive(state,cel)
  Bridge.assertLiveUnchanged(state,cel)
  if state.base:isEqual(state.expected) then return false end
  app.transaction("Tessera restore source",function() cel.image=Image(state.base) end)
  state.expected=Image(cel.image);app.refresh();return true
end
function Bridge.readLive(path)
  local f=assert(io.open(path,"rb"),localText("Tessera LIVE ファイルがありません","Tessera LIVE file not found"))
  local raw=f:read(2097153);f:close()
  assert(raw and #raw<=2097152,"Invalid live snapshot")
  local doc=json.decode(raw)
  assert(doc.format=="TesseraLive" and doc.version==1 and type(doc.session)=="string","Invalid live snapshot")
  assert(doc.active==true and type(doc.timestamp)=="number" and math.abs(os.time()-doc.timestamp)<=15,localText("Tessera LIVE が停止しています","Tessera LIVE is stopped"))
  return doc.session,Bridge.decodeCatalog(json.encode(doc.catalog))
end

-- Only inspect Tessera's documented local snapshot and an explicitly remembered file.
function Bridge.defaultLivePath()
  local ok,root=pcall(os.getenv,"LOCALAPPDATA")
  if ok and type(root)=="string" and root~="" then
    return app.fs.joinPath(root,"net.st1n.tessera","aseprite-live.json")
  end
  return nil
end
function Bridge.findLiveCandidates(paths)
  local seen,result={},{}
  for _,path in ipairs(paths) do
    if type(path)=="string" and path~="" and not seen[path:lower()] then
      seen[path:lower()]=true
      local ok,session,list=pcall(Bridge.readLive,path)
      if ok then
        local names={};for _,p in ipairs(list) do if not p.sourceOnly then names[#names+1]=p.name end end
        local short={};for i=1,math.min(3,#names) do short[i]=names[i] end
        result[#result+1]={path=path,session=session,count=#names,summary=table.concat(short,", ")..(#names>3 and " ..." or "")}
      end
    end
  end
  return result
end
local function chooseLivePath(plugin)
  local manual=localText("ファイルを手動で選択...","Choose file manually...")
  while true do
    local paths={}
    local standard=Bridge.defaultLivePath()
    if standard then paths[#paths+1]=standard end
    local remembered=plugin.preferences.livePath
    if remembered and remembered~="" then paths[#paths+1]=remembered end
    local candidates=Bridge.findLiveCandidates(paths)
    local options,byLabel={},{}
    for i,c in ipairs(candidates) do
      local label=string.format("%d: Tessera (%d palettes) - %s",i,c.count,c.summary)
      options[#options+1]=label;byLabel[label]=c
    end
    options[#options+1]=manual
    local d=Dialog{title=localText("Tessera | LIVE 接続先","Tessera | LIVE connection")}
      :label{text=#candidates==0 and localText("同期中のTesseraがありません。TesseraでLIVEを開始してください。","No Tessera sync found. Start LIVE in Tessera.") or localText("同期先を選択してください。","Choose sync target.")}
      :combobox{id="candidate",label=localText("接続先","Connection"),options=options,option=options[1]}
      :button{id="ok",text=localText("接続","Connect")}:button{id="refresh",text=localText("再検索","Refresh")}:button{text=localText("キャンセル","Cancel")}:show().data
    if d.ok then
      if d.candidate~=manual then return byLabel[d.candidate].path end
      local file=Dialog{title=localText("Tessera | LIVE ファイル指定","Tessera | LIVE file")}:file{id="path",label=localText("同期ファイル","Sync file"),filename=remembered or standard or "",open=true,entry=true,filetypes={"json"}}:button{id="ok",text=localText("接続","Connect")}:button{text=localText("キャンセル","Cancel")}:show().data
      if file.ok then return file.path end
      return nil
    end
    if not d.refresh then return nil end
  end
end

local live=nil
local function closeLive(restore)
  local s=live;if not s then return end
  if restore then
    local _,cel=getEditableCel()
    assert(app.sprite==s.sprite and cel==s.cel,localText("同期対象のセルを選択してください","Choose the cel to synchronize"))
    Bridge.restoreLive(s.state,cel)
  end
  live=nil;s.timer:stop()
  if s.dialog then s.dialog:close() end
end
local function liveStatus(s,text)
  if live==s and s.dialog then s.dialog:modify{id="status",text=text} end
end
local function liveTick(s)
  if live~=s or s.busy then return end
  local found=false;for _,sprite in ipairs(app.sprites) do if sprite==s.sprite then found=true end end
  if not found then closeLive(false);return end
  if app.sprite~=s.sprite or app.cel~=s.cel then liveStatus(s,localText("対象セルを選択すると再開","Select target cel to resume"));return end
  local ok,session,list=pcall(Bridge.readLive,s.path)
  if not ok then liveStatus(s,localText("Tessera LIVE の再開待ち","Waiting for Tessera LIVE to resume"));return end
  if session~=s.session then
    liveStatus(s,localText("新しい接続です。再登録してください","New connection. Register regions again."));s.timer:stop();return
  end
  local success,err=pcall(function()
    local _,cel=getEditableCel()
    Bridge.assertLiveUnchanged(s.state,cel)
    local parts={};for _,p in ipairs(list) do parts[#parts+1]=p.id..":"..table.concat(p.colors,",")..":"..table.concat(p.outlines,",") end
    local signature=table.concat(parts,";")
    if signature~=s.last then Bridge.updateLive(s.state,cel,list);s.last=signature end
    liveStatus(s,localText("同期中 / ","Syncing / ")..#s.state.bindings..localText(" 件"," items"))
  end)
  if not success then s.timer:stop();liveStatus(s,localText("停止: ","Stopped: ")..tostring(err)) end
end
local function addLiveRegion(plugin)
  local sprite,cel=getEditableCel()
  local s=live
  if s then
    assert(s.sprite==sprite and s.cel==cel,localText("既存の同期と同じセルを選択してください","Select the same cel as the existing sync"))
    Bridge.assertLiveUnchanged(s.state,cel)
  end
  local path=s and s.path
  if not path then
    path=chooseLivePath(plugin)
    if not path then return end
  end
  local session,list=Bridge.readLive(path)
  if s then assert(session==s.session,localText("Tessera LIVE の接続が変更されました","Tessera LIVE connection changed")) end
  local targets,sources,byLabel={}, {}, {}
  local capture=localText("対象領域の元色を抽出","Extract source colors from target")
  sources[1]=capture
  for i,p in ipairs(list) do
    local label=string.format("%02d  %s (%d+%d)",i,p.name,#p.outlines,#p.colors)
    byLabel[label]=p;sources[#sources+1]=label
    if not p.sourceOnly then targets[#targets+1]=label end
  end
  local scopes={};if not sprite.selection.isEmpty then scopes[#scopes+1]=localText("現在の選択範囲","Current selection") end
  if #sprite.slices>0 then scopes[#scopes+1]=localText("複数スライス","Multiple slices") end
  assert(#scopes>0,localText("選択範囲またはスライスを用意してください","Prepare a selection or slices"))
  local d=Dialog{title=localText("Tessera | LIVE 領域追加","Tessera | Add LIVE region")}
    :combobox{id="from",label=localText("元色","Source color"),options=sources,option=sources[1]}
    :combobox{id="to",label=localText("同期先","Sync target"),options=targets,option=targets[1]}
    :combobox{id="scope",label=localText("領域","Region"),options=scopes,option=scopes[1]}
    :label{text=localText("このセルを自動更新します。保存は手動です。","This cel updates automatically. Save manually.")}
    :button{id="ok",text=localText("同期開始","Start sync")}:button{text=localText("キャンセル","Cancel")}:show().data
  if not d.ok then return end
  local sel
  if d.scope==localText("現在の選択範囲","Current selection") then sel=sprite.selection else sel=chooseSlices(sprite);if not sel then return end end
  local state=s and s.state or Bridge.newLiveState(cel)
  Bridge.assertLiveUnchanged(state,cel)
  local src=d.from==capture and Bridge.extractSource({image=state.base,position=state.position},sel) or byLabel[d.from]
  local dst=assert(byLabel[d.to],localText("同期先を選択してください","Choose sync target"))
  Bridge.makeMapping(src,dst)
  Bridge.addLiveBinding(state,sel,src,dst.id)
  if s then s.last=nil;liveTick(s);return end
  plugin.preferences.livePath=path
  s={sprite=sprite,cel=cel,state=state,path=path,session=session}
  live=s
  s.timer=Timer{interval=0.5,ontick=function() liveTick(s) end}
  s.dialog=Dialog{title="Tessera LIVE",onclose=function()if live==s then live=nil;s.timer:stop() end end}
  s.dialog:label{id="status",text=localText("接続中","Connected")}
    :button{text=localText("領域追加","Add region"),onclick=function()
      s.busy=true;protect(function() addLiveRegion(plugin) end);s.busy=false;liveTick(s)
    end}
    :button{text=localText("確定して停止","Apply and stop"),onclick=function()closeLive(false)end}
    :button{text=localText("元に戻して停止","Restore and stop"),onclick=function()protect(function()closeLive(true)end)end}
    :show{wait=false}
  s.timer:start();liveTick(s)
end


-- Tessera-controlled connections. A background listener only advertises when
-- Tessera has explicitly enabled a fresh managed session. No save operations.
local managed=nil
local managedTimer=nil
local managedClientId=nil
local managedDocCounter=0
local managedPrefix=nil
local managedLastSeen=0
local function cleanupManagedFiles()
  if managedPrefix then os.remove(managedPrefix..".json");os.remove(managedPrefix..".png");managedPrefix=nil end
end
local function readManaged(path)
  local f=io.open(path,"rb");if not f then return nil end
  local raw=f:read(2097153);f:close()
  if not raw or #raw>2097152 then return nil end
  local d=json.decode(raw)
  if d.format~="TesseraLive" or d.version~=1 or type(d.session)~="string" or
    type(d.timestamp)~="number" or math.abs(os.time()-d.timestamp)>15 or
    (type(d.control)~="table" and type(d.control)~="userdata") then return nil end
  return d
end
function Bridge.replaceLiveBindings(state, specs, list, width, height)
  assert((type(specs)=="table" or type(specs)=="userdata") and #specs<=128,"Invalid regions")
  local draft={base=state.base,expected=state.expected,position=state.position,bindings={},occupied=Selection()}
  local byId={};for _,p in ipairs(list) do byId[p.id]=p end
  for _,r in ipairs(specs) do
    local function integer(v) return type(v)=="number" and v%1==0 end
    assert(integer(r.x) and integer(r.y) and integer(r.w) and integer(r.h) and r.x>=0 and r.y>=0 and r.w>0 and r.h>0 and r.x+r.w<=width and r.y+r.h<=height,"Invalid region")
    local selection=Selection(Rectangle(r.x,r.y,r.w,r.h))
    local source=Bridge.extractSource({image=state.base,position=state.position},selection)
    local target=assert(byId[r.paletteId],"Palette missing")
    assert(not target.sourceOnly,"Invalid target palette")
    Bridge.makeMapping(source,target)
    Bridge.addLiveBinding(draft,selection,source,r.paletteId)
  end
  return draft
end
local function publishManaged(path,status)
  local raw=json.encode(status)
  local tmp=path..".tmp"
  local f=assert(io.open(tmp,"wb"));f:write(raw);f:close()
  -- Windows Lua rename does not replace an existing destination. The reader
  -- tolerates the brief absence of our own status file.
  os.remove(path);assert(os.rename(tmp,path))
end

-- Region Tool v1: masks are sprite-coordinate runs; each region has one palette.
local NS="tessera-bridge"
local function copyJson(v)
  if type(v)~="userdata" and type(v)~="table" then return v end
  local out={}
  if v[1]~=nil then for i,x in ipairs(v)do out[i]=copyJson(x)end else for k,x in pairs(v)do out[k]=copyJson(x)end end
  return out
end
local function regionDoc(sprite)
  local raw=sprite.properties(NS).regionData
  if type(raw)~="string" or raw=="" then return {version=1,regions={}} end
  assert(#raw<=12000000,"Region metadata too large")
  local d=copyJson(json.decode(raw))
  assert(d.version==1 and type(d.regions)=="table","Invalid region metadata")
  return d
end
local function saveRegionDoc(sprite,d)
  local raw=json.encode(d)
  assert(#raw<=12000000,"Region metadata too large")
  if sprite.properties(NS).regionData~=raw then sprite.properties(NS).regionData=raw end
end
local function layerId(l)return tostring(l.uuid)end
local function listRegionLayers(sprite)
  local out,objects={},{}
  local function walk(layers, prefix)
    for _,l in ipairs(layers) do
      if l.isGroup then walk(l.layers,prefix..l.name.."/")
      elseif not l.isTilemap then
        local id=layerId(l);out[#out+1]={id=id,name=prefix..l.name,editable=l.isEditable and l.isVisible};objects[id]=l
      end
    end
  end
  walk(sprite.layers,"");return out,objects
end
local function maskRect(sprite,a,b)
  local x0,x1=math.max(0,math.min(a.x,b.x)),math.min(sprite.width-1,math.max(a.x,b.x))
  local y0,y1=math.max(0,math.min(a.y,b.y)),math.min(sprite.height-1,math.max(a.y,b.y))
  local runs={};if x0<=x1 then for y=y0,y1 do runs[#runs+1]={y,x0,x1-x0+1} end end;return runs
end
local function maskSelection(sprite,sel)
  local b=sel.bounds;local runs={}
  for y=math.max(0,b.y),math.min(sprite.height-1,b.y+b.height-1) do
    local x=math.max(0,b.x);local e=math.min(sprite.width-1,b.x+b.width-1)
    while x<=e do
      if sel:contains(x,y) then local a=x;repeat x=x+1 until x>e or not sel:contains(x,y);runs[#runs+1]={y,a,x-a}
      else x=x+1 end
    end
  end
  return runs
end
local function maskPolygon(sprite,points)
  local minX,minY,maxX,maxY=sprite.width,sprite.height,0,0
  for _,p in ipairs(points) do minX=math.min(minX,p.x);maxX=math.max(maxX,p.x);minY=math.min(minY,p.y);maxY=math.max(maxY,p.y) end
  local runs={}
  for y=math.max(0,minY),math.min(sprite.height-1,maxY) do
    local x0=math.max(0,minX);local x1=math.min(sprite.width-1,maxX);local start=nil
    for x=x0,x1+1 do
      local inside=false
      if x<=x1 then
        local px,py=x+.5,y+.5
        local j=#points
        for i=1,#points do local a,b=points[i],points[j]
          if (a.y>py)~=(b.y>py) and px<(b.x-a.x)*(py-a.y)/(b.y-a.y)+a.x then inside=not inside end
          j=i
        end
      end
      if inside and not start then start=x elseif not inside and start then runs[#runs+1]={y,start,x-start};start=nil end
    end
  end
  return runs
end
local function maskFromMap(points,width)
  local ids={};for id in pairs(points) do ids[#ids+1]=id end;table.sort(ids)
  local runs={}
  for _,id in ipairs(ids) do
    local y,x=id//width,id%width;local prev=runs[#runs]
    if prev and prev[1]==y and prev[2]+prev[3]==x then prev[3]=prev[3]+1 else runs[#runs+1]={y,x,1} end
  end
  return runs
end
local function maskMap(runs,width)
  local out={}
  for _,r in ipairs(runs) do for x=r[2],r[2]+r[3]-1 do out[r[1]*width+x]=true end end
  return out
end
local function maskFlood(sprite,cel,p)
  local pos=cel.position;local im=cel.image
  local function get(x,y) if x<0 or y<0 or x>=sprite.width or y>=sprite.height or x<pos.x or y<pos.y or x>=pos.x+im.width or y>=pos.y+im.height then return 0 end;return im:getPixel(x-pos.x,y-pos.y) end
  local color=get(p.x,p.y);assert(pc.rgbaA(color)>0,"Choose a non-transparent pixel")
  local w=sprite.width;local q={p.y*w+p.x};local visited={[q[1]]=true};local selected={};local i=1
  while i<=#q do
    local id=q[i];i=i+1;local x,y=id%w,id//w
    if get(x,y)==color then
      selected[id]=true
      local function push(a,b) if a>=0 and a<w and b>=0 and b<sprite.height then local n=b*w+a;if not visited[n] then visited[n]=true;q[#q+1]=n end end end
      push(x-1,y);push(x+1,y);push(x,y-1);push(x,y+1)
    end
  end
  return maskFromMap(selected,w)
end
local function scopeOverlap(a,b)
  if a.last<b.first or b.last<a.first then return false end
  local set={};for _,id in ipairs(a.layers)do set[id]=true end
  for _,id in ipairs(b.layers)do if set[id]then return true end end;return false
end
local function sameScope(a,b)
  if a.first~=b.first or a.last~=b.last or #a.layers~=#b.layers then return false end
  local seen={};for _,id in ipairs(a.layers)do seen[id]=true end
  for _,id in ipairs(b.layers)do if not seen[id]then return false end end;return true
end
local function findOverlap(d,r,width,ignore)
  local m=maskMap(r.mask,width);local out={}
  for _,old in ipairs(d.regions)do
    if old.id~=ignore and scopeOverlap(r,old)then
      local found=false
      for _,row in ipairs(old.mask)do for x=row[2],row[2]+row[3]-1 do if m[row[1]*width+x] then found=true;break end end;if found then break end end
      if found then out[#out+1]=old end
    end
  end;return out,m
end

-- Native Aseprite slice guides are display-only; region masks remain authoritative.
-- Generate only namespaced guides, never alter or remove artist-created slices.
local guideColors={{92,216,181},{101,174,255},{255,182,90},{222,147,240},{249,121,131},{145,209,110},{98,215,229},{239,214,102}}
local function guideColor(id)
  local h=0;for i=1,#id do h=(h*31+id:byte(i))%2147483647 end
  local c=guideColors[h%#guideColors+1];return Color{r=c[1],g=c[2],b=c[3],a=255}
end
local function guideRects(mask)
  -- Combine identical adjacent scanline runs into rectangles; their union is exact.
  local sorted={};for _,row in ipairs(mask)do sorted[#sorted+1]=row end
  table.sort(sorted,function(a,b)if a[1]==b[1]then return a[2]<b[2]end;return a[1]<b[1]end)
  local out,open={},{}
  local left,top,right,bottom=math.huge,math.huge,-math.huge,-math.huge
  for _,run in ipairs(sorted)do
    local y,x,w=run[1],run[2],run[3]
    left=math.min(left,x);top=math.min(top,y);right=math.max(right,x+w);bottom=math.max(bottom,y+1)
    local key=x..":"..w;local old=open[key]
    if old and old.y+old.h==y then old.h=old.h+1
    else local r={x=x,y=y,w=w,h=1};out[#out+1]=r;open[key]=r end
  end
  if #out>256 then return {{x=left,y=top,w=right-left,h=bottom-top}},true end
  return out,false
end
local function guideName(r,i,n,bounds,frameCount)
  local clean=tostring(r.name or "Region"):gsub('[%c/\\:*?"<>|]','_'):sub(1,96)
  local label="Tessera - "..clean
  if frameCount>1 then label=label.." [F"..r.first.."-"..r.last.."]"end
  if bounds then label=label.." [bounds]"end
  if n>1 then label=label.." ("..i.."/"..n..")"end
  return label
end
local function refreshRegionGuides(sprite,d)
  local desired={}
  if d.guides then
    for _,r in ipairs(d.regions)do
      local rects,bounds=guideRects(r.mask)
      for i,part in ipairs(rects)do
        local id=r.id..":"..i
        desired[id]={rect=Rectangle(part.x,part.y,part.w,part.h),name=guideName(r,i,#rects,bounds,#sprite.frames),color=guideColor(r.id)}
      end
    end
  end
  local remove={}
  for _,slice in ipairs(sprite.slices)do
    local id=slice.properties(NS).guideId
    if type(id)=="string" and id~=""then
      local wanted=desired[id]
      if wanted then
        local b=slice.bounds
        if b.x~=wanted.rect.x or b.y~=wanted.rect.y or b.width~=wanted.rect.width or b.height~=wanted.rect.height then slice.bounds=wanted.rect end
        if slice.name~=wanted.name then slice.name=wanted.name end
        local c=slice.color
        if c.red~=wanted.color.red or c.green~=wanted.color.green or c.blue~=wanted.color.blue or c.alpha~=wanted.color.alpha then slice.color=wanted.color end
        desired[id]=nil
      else remove[#remove+1]=slice end
    end
  end
  for _,slice in ipairs(remove)do sprite:deleteSlice(slice)end
  local keys={};for id in pairs(desired)do keys[#keys+1]=id end;table.sort(keys)
  for _,id in ipairs(keys)do
    local wanted=desired[id];local slice=sprite:newSlice(wanted.rect)
    slice.name=wanted.name;slice.color=wanted.color;slice.properties(NS).guideId=id
  end
end
local function enableGuideView(sprite)
  if app.isUIAvailable then
    pcall(function()app.preferences.document(sprite).show.slices=true end)
    app.refresh()
  end
end
function Bridge.setRegionGuides(sprite,enabled)
  local d=regionDoc(sprite);d.guides=enabled
  app.transaction(enabled and "Show Tessera region guides" or "Remove Tessera region guides",function()
    refreshRegionGuides(sprite,d);saveRegionDoc(sprite,d)
  end)
  if enabled then enableGuideView(sprite)elseif app.isUIAvailable then app.refresh()end
end

function Bridge.createRegion(sprite,mask,decision)
  assert(#mask>0 and #mask<=65536,"Empty or too complex region")
  assert(sprite.width*sprite.height<=4194304,"Image too large")
  local layer=assert(app.layer,"Select a layer");assert(not layer.isGroup and not layer.isTilemap and layer.isEditable,"Select an editable image layer")
  local d=regionDoc(sprite);assert(#d.regions<128,"128 region limit");d.width=d.width or sprite.width;d.height=d.height or sprite.height;assert(d.width==sprite.width and d.height==sprite.height,"Canvas changed; clear and register regions again")
  local frame=app.frame.frameNumber
  local r={id=tostring(Uuid()),name="Region "..(#d.regions+1),mask=mask,layers={layerId(layer)},first=frame,last=frame,frameCount=#sprite.frames,paletteId="",cells={},roles={},unknown={}}
  local overlaps,m=findOverlap(d,r,sprite.width)
  if #overlaps>0 then
    local action=decision
    if action==nil then
      local res=app.alert{title="Tessera | Overlap",text="The region overlaps existing regions.",buttons={"Merge","Cut new region","Cancel"}}
      action=({"merge","cut","cancel"})[res] or "cancel"
    end
    if action=="cancel"then return end
    for _,old in ipairs(overlaps)do assert(sameScope(r,old),"Overlapping regions have different layer/frame scopes. Change the scope first.")end
    if action=="cut"then
      for _,old in ipairs(overlaps)do for id in pairs(maskMap(old.mask,sprite.width))do m[id]=nil end end
      r.mask=maskFromMap(m,sprite.width);if #r.mask==0 then return end
    elseif action=="merge"then
      local first=overlaps[1];r.paletteId=first.paletteId;r.name=first.name;r.lastColors=first.lastColors
      local remove={};for _,old in ipairs(overlaps)do
        assert(old.paletteId==r.paletteId or old.paletteId=="" or r.paletteId=="","Different palettes: split or unassign before merging")
        if r.paletteId==""then r.paletteId=old.paletteId end
        remove[old.id]=true;for id in pairs(maskMap(old.mask,sprite.width))do m[id]=true end
        -- Keep previously assigned pixels so merging does not re-rank them.
        for _,cell in ipairs(old.cells or {})do r.cells[#r.cells+1]=cell end
        for k,v in pairs(old.roles or {})do assert(r.roles[k]==nil or r.roles[k]==v,"Source mappings differ; align before merging");r.roles[k]=v end
      end
      r.mask=maskFromMap(m,sprite.width)
      local keep={};for _,old in ipairs(d.regions)do if not remove[old.id]then keep[#keep+1]=old end end;d.regions=keep
    else return end
  end
  d.regions[#d.regions+1]=r
  if d.guides==nil then d.guides=true end
  app.transaction("Tessera create region",function()sprite.useLayerUuids=true;refreshRegionGuides(sprite,d);saveRegionDoc(sprite,d)end)
  if d.guides then enableGuideView(sprite)end
  return r.id
end
local regionToolSprite,regionRearm=nil,nil
local function regionTool(kind)
  local sprite,cel=getEditableCel();assert(app.editor and app.editor.askPoint,"This Aseprite version lacks the region tool")
  if regionRearm then regionRearm:stop();regionRearm=nil end
  local points={};local editor=app.editor;regionToolSprite=sprite
  local arm
  local function again()
    -- askPoint is one-shot; the editor cancels its current state AFTER onclick.
    -- Re-enter on the next event loop rather than recursively replacing it.
    regionRearm=Timer{interval=.05,ontick=function()
      local timer=regionRearm;regionRearm=nil;if timer then timer:stop()end
      if regionToolSprite==sprite and app.sprite==sprite and app.editor==editor then arm()else regionToolSprite=nil end
    end};regionRearm:start()
  end
  local function click(ev)
    local p=ev.point
    if app.sprite~=sprite or not p then regionToolSprite=nil;return end
    if p.x>=0 and p.y>=0 and p.x<sprite.width and p.y<sprite.height then
      protect(function()
        if kind=="color"then Bridge.createRegion(sprite,maskFlood(sprite,app.cel,p))
        elseif kind=="rectangle"then
          if #points==0 then points={Point(p.x,p.y)}
          else Bridge.createRegion(sprite,maskRect(sprite,points[1],p));points={} end
        else
          if #points>=3 and math.abs(p.x-points[1].x)<=1 and math.abs(p.y-points[1].y)<=1 then
            Bridge.createRegion(sprite,maskPolygon(sprite,points));points={}
          else points[#points+1]=Point(p.x,p.y) end
        end
      end)
    end
    again()
  end
  arm=function()
    local title
    if kind=="rectangle"then title=#points==0 and "Tessera Region: first corner (Esc to exit)" or "Tessera Region: opposite corner (Esc to cancel)"
    elseif kind=="color"then title="Tessera Region: click connected color (Esc to exit)"
    else title="Tessera Region: vertex "..(#points+1).." (click first point to close; Esc exits)"end
    editor:askPoint{title=title,point=points[1],decorate={rulers=true},onclick=click,oncancel=function()points={};regionToolSprite=nil end}
  end
  arm()
end
Bridge.startRegionTool=regionTool
-- The legacy rectangle protocol is kept for older clients; new clients read
-- region definitions from the sprite, not from a selection in Tessera.
function Bridge.regionStatus(sprite)
  local d=regionDoc(sprite);local layers=listRegionLayers(sprite);local out={}
  for _,r in ipairs(d.regions)do
    local pixels=0;for _,row in ipairs(r.mask)do pixels=pixels+row[3]end
    out[#out+1]={id=r.id,name=r.name,paletteId=r.paletteId,mask=r.mask,layers=r.layers,first=r.first,last=r.last,pixels=pixels,unknown=r.unknown or {},roles=r.roles or {},warning=r.warning}
  end
  return out,layers,#sprite.frames
end


local function paletteKeys(target)
  local all={}
  for _,h in ipairs(target.outlines or {})do all[#all+1]=rgbKey(h)end
  for _,h in ipairs(target.colors)do all[#all+1]=rgbKey(h)end
  return all
end
local function rank(i,n) if n==1 then return 5000 end;return math.floor((i-1)*10000/(n-1)+.5)end
local function atRank(r,n)return math.max(1,math.min(n,math.floor(r*(n-1)/10000+.5)+1))end
local function rgbHex(k)return string.format("#%06X",k)end
local function layerCells(sprite,r,objects)
  local cells={}
  for _,id in ipairs(r.layers)do
    local l=assert(objects[id],"A bound layer no longer exists")
    assert(l.isEditable and not l.isTilemap,"A bound layer is locked")
    for f=r.first,r.last do
      local cel=l:cel(f)
      if cel then cells[#cells+1]={cel=cel,key=id..":"..f}end
    end
  end
  return cells
end
local function eachMaskPixel(sprite,r,cel,fn)
  local image,pos=cel.image,cel.position
  for _,run in ipairs(r.mask)do
    local y=run[1];if y>=pos.y and y<pos.y+image.height and y>=0 and y<sprite.height then
      for x=math.max(run[2],pos.x,0),math.min(run[2]+run[3]-1,pos.x+image.width-1,sprite.width-1)do
        fn(x,y,image:getPixel(x-pos.x,y-pos.y))
      end
    end
  end
end
local function priorCells(r,w)
  local out={}
  for _,cell in ipairs(r.cells or {})do
    local map=out[cell.key] or {};out[cell.key]=map
    for _,run in ipairs(cell.runs or {})do
      for x=run[2],run[2]+run[3]-1 do map[run[1]*w+x]={role=run[4],expected=run[5]}end
    end
  end
  return out
end
local function appendState(runs,x,y,role,expected)
  local p=runs[#runs]
  if p and p[1]==y and p[2]+p[3]==x and p[4]==role and p[5]==expected then p[3]=p[3]+1
  else runs[#runs+1]={y,x,1,role,expected}end
end
local function lookupRank(colors,k)
  local found=nil
  for i,v in ipairs(colors or {})do
    if v==k then if found~=nil then return nil end;found=rank(i,#colors)end
  end
  return found
end
local function resolveRole(r,role,colors)
  local kind,value=role:match("^(%a):(%d+)$");local k=tonumber(value)
  if kind=="p"then return colors[atRank(k,#colors)]end
  if kind=="s"then
    local val=r.roles[tostring(k)];if type(val)=="number"then return colors[atRank(val,#colors)]end
  elseif kind=="u"then
    local val=(r.decisions or {})[tostring(k)]
    if type(val)=="number"then return colors[atRank(val,#colors)]end
    if val=="exclude"then return k end
  elseif kind=="x"then return k end
  return nil
end
function Bridge.applyRegionDocument(sprite,d,catalog)
  assert(not d.width or (d.width==sprite.width and d.height==sprite.height),"Canvas size changed; region sync paused")
  local _,objects=listRegionLayers(sprite);local byId={}
  for _,p in ipairs(catalog)do byId[p.id]=p end
  local output={};local width=sprite.width;local changed=false
  -- Refuse linked images: reassigning a linked cel could modify an unbound frame.
  local imageCounts={};for _,cel in ipairs(sprite.cels)do local id=cel.image.id;imageCounts[id]=(imageCounts[id]or 0)+1 end
  for _,r in ipairs(d.regions)do
    local target=byId[r.paletteId]
    if r.paletteId~="" and not target then r.warning="Palette unavailable"
    elseif target and r.frameCount and r.frameCount~=#sprite.frames then r.warning="Frame count changed; confirm frame scope"
    elseif target then
      r.warning=nil
      local colors=paletteKeys(target);assert(#colors>0,"Empty palette")
      local cells=layerCells(sprite,r,objects)
      local old=priorCells(r,width)
      r.roles=r.roles or {};r.decisions=r.decisions or {}
      if not r.initialized then
        local set={}
        for _,c in ipairs(cells)do eachMaskPixel(sprite,r,c.cel,function(_,_,p)if pc.rgbaA(p)>0 then set[pixelKey(p)]=true end end)end
        local keys={};for k in pairs(set)do keys[#keys+1]=k end;assert(#keys<=128,"Too many colors in region; split it first")
        table.sort(keys,function(a,b)local la,lb=lightness(a),lightness(b);return la==lb and a<b or la<lb end)
        for i,k in ipairs(keys)do if r.roles[tostring(k)]==nil then r.roles[tostring(k)]=rank(i,#keys)end end
        r.initialized=true
      end
      local unknown={};local nextCells={}
      for _,c in ipairs(cells)do
        assert(imageCounts[c.cel.image.id]==1,"Linked cels: unlink before region synchronization")
        local image=output[c.key] and output[c.key].image or Image(c.cel.image)
        local runs={};local previous=old[c.key] or {};local pos=c.cel.position
        eachMaskPixel(sprite,r,c.cel,function(x,y,p)
          if pc.rgbaA(p)==0 then return end
          local k=pixelKey(p);local o=previous[y*width+x];local role
          if o and p==o.expected then role=o.role
          elseif not o and r.roles[tostring(k)]~=nil then role="s:"..k
          else
            local rankValue=lookupRank(r.lastColors,k)
            if rankValue==nil then rankValue=lookupRank(colors,k)end
            if rankValue~=nil then role="p:"..rankValue
            elseif not o and r.roles[tostring(k)]~=nil then role="s:"..k
            else role="u:"..k end
          end
          local dst=resolveRole(r,role,colors)
          if dst==nil then
            if role:sub(1,2)=="u:"then unknown[tostring(k)]=(unknown[tostring(k)]or 0)+1 end
            dst=k
          end
          local nextPixel=matchPixel(dst,pc.rgbaA(p))
          if p~=nextPixel then image:drawPixel(x-pos.x,y-pos.y,nextPixel);changed=true end
          appendState(runs,x,y,role,nextPixel)
        end)
        output[c.key]={cel=c.cel,image=image}
        nextCells[#nextCells+1]={key=c.key,runs=runs}
      end
      r.cells=nextCells;r.lastColors=colors;r.unknown=unknown
    end
  end
  local raw=json.encode(d);assert(#raw<=12000000,"Region state too large")
  if changed or sprite.properties(NS).regionData~=raw then
    app.transaction("Tessera region sync",function()
      for _,c in pairs(output)do if not c.cel.image:isEqual(c.image)then c.cel.image=c.image end end
      saveRegionDoc(sprite,d)
    end)
    if changed then app.refresh()end
  end
end
local function regionById(d,id)
  for i,r in ipairs(d.regions)do if r.id==id then return r,i end end
  error("Region not found")
end
function Bridge.regionAction(sprite,a)
  local d=regionDoc(sprite);local r,i
  if a.id and a.id~=""then r,i=regionById(d,a.id)end
  if a.type=="configure"then
    assert(r,"Region required")
    if a.name~=nil then assert(type(a.name)=="string" and #a.name<=128,"Invalid name");r.name=a.name end
    if a.paletteId~=nil then assert(type(a.paletteId)=="string" and #a.paletteId<=128,"Invalid palette");r.paletteId=a.paletteId end
    if a.layers~=nil then
      local _,objects=listRegionLayers(sprite);local ids,seen={},{}
      for _,id in ipairs(a.layers)do assert(objects[id] and not seen[id],"Invalid layer");ids[#ids+1]=id;seen[id]=true end
      assert(#ids>0,"Select layer(s)");r.layers=ids
    end
    if a.first~=nil or a.last~=nil then
      local first,last=a.first or r.first,a.last or r.last
      assert(type(first)=="number"and type(last)=="number"and first%1==0 and last%1==0 and first>=1 and last>=first and last<=#sprite.frames,"Invalid frame range")
      r.first,r.last=first,last;r.frameCount=#sprite.frames
    end
    local overlaps=findOverlap(d,r,sprite.width,r.id);assert(#overlaps==0,"Scope conflicts with another region")
  elseif a.type=="resolve"then
    local key=string.format('%d',a.color)
    assert(tonumber(key)and tonumber(key)>=0 and tonumber(key)<=16777215,"Invalid color")
    local val=a.rank;assert(val=="exclude"or(type(val)=="number"and val>=0 and val<=10000),"Invalid mapping")
    r.decisions=r.decisions or {};r.decisions[key]=val
  elseif a.type=="mapping"then
    local key=string.format('%d',a.color);assert(r.roles[key]~=nil,"Source color not found")
    assert(type(a.rank)=="number"and a.rank>=0 and a.rank<=10000,"Invalid mapping");r.roles[key]=a.rank
  elseif a.type=="remove"then table.remove(d.regions,i)
  elseif a.type=="clear"then d.regions={}
  elseif a.type=="merge"then
    local keep,remove={},{};local base=r;local m=maskMap(base.mask,sprite.width)
    for _,id in ipairs(a.ids)do
      local other=regionById(d,id)
      if other~=base then
        assert(sameScope(base,other),"Merge requires matching layer/frame scopes")
        assert(other.paletteId==base.paletteId or other.paletteId=="" or base.paletteId=="","Assign the same palette before merging")
        if base.paletteId==""then base.paletteId=other.paletteId end
        for k in pairs(maskMap(other.mask,sprite.width))do m[k]=true end
        for _,cell in ipairs(other.cells or {})do base.cells[#base.cells+1]=cell end
        for k,v in pairs(other.roles or {})do assert(base.roles[k]==nil or base.roles[k]==v,"Source mappings differ");base.roles[k]=v end
        remove[id]=true
      end
    end
    base.mask=maskFromMap(m,sprite.width)
    for _,old in ipairs(d.regions)do if not remove[old.id]then keep[#keep+1]=old end end;d.regions=keep
  elseif a.type=="split"then
    local map=maskMap(r.mask,sprite.width);local components={};local w=sprite.width
    while next(map)do
      assert(#components+#d.regions<=128,"128 region limit")
      local start=next(map);map[start]=nil;local component={[start]=true};local queue={start};local j=1
      while j<=#queue do
        local id=queue[j];j=j+1;local x,y=id%w,id//w
        local function push(a,b)if a>=0 and a<w and b>=0 and b<sprite.height then local n=b*w+a;if map[n]then map[n]=nil;component[n]=true;queue[#queue+1]=n end end end
        push(x-1,y);push(x+1,y);push(x,y-1);push(x,y+1)
      end
      components[#components+1]=maskFromMap(component,w)
    end
    assert(#components>1,"Region is already continuous")
    table.remove(d.regions,i)
    for j,mask in ipairs(components)do
      local new=copyJson(json.decode(json.encode(r)));new.id=tostring(Uuid());new.name=r.name.." "..j;new.mask=mask
      local m=maskMap(mask,w)
      local cells=priorCells(new,w);new.cells={}
      for key,points in pairs(cells)do
        local runs={};for _,row in ipairs(mask)do for x=row[2],row[2]+row[3]-1 do local p=points[row[1]*w+x];if p then appendState(runs,x,row[1],p.role,p.expected)end end end
        new.cells[#new.cells+1]={key=key,runs=runs}
      end
      d.regions[#d.regions+1]=new
    end
  else error("Invalid region action")end
  app.transaction("Tessera region configuration",function()refreshRegionGuides(sprite,d);saveRegionDoc(sprite,d)end)
end


-- Temporary selection imports, independent from the retired persisted region editor.
-- No sprite properties, selections, layers or slices are changed by capture.
local function importPreviewPath(prefix,id)return prefix.."-import-"..id..".png"end
local function dropImports(s)
  if s and s.imports then for _,entry in ipairs(s.imports)do if entry.path then os.remove(entry.path)end end end
  if s then s.imports={}end
end
local function checkedImportCel(sprite,entry)
  assert(sprite.isValid and entry.sprite==sprite,"The imported sprite was closed")
  local found=false
  for _,cel in ipairs(sprite.cels)do if cel==entry.cel then found=true;break end end
  assert(found,"The imported cel no longer exists")
  local cel=entry.cel
  assert(cel.layer.isEditable and not cel.layer.isTilemap,"The imported layer is locked")
  assert(cel.position.x==entry.pos.x and cel.position.y==entry.pos.y and cel.image.width==entry.cw and cel.image.height==entry.ch,"The cel moved or changed size")
  local shared=0;for _,other in ipairs(sprite.cels)do if other.image.id==cel.image.id then shared=shared+1 end end
  assert(shared==1,"Linked cels are not supported; no pixels changed")
  return cel
end
local function checkImportPixels(sprite,entry)
  local cel=checkedImportCel(sprite,entry)
  for _,p in ipairs(entry.pixels)do assert(cel.image:getPixel(p.x,p.y)==p.expected,"Selected pixels changed. Keep current image or re-import")end
  return cel
end
function Bridge.captureImport(sprite,cel,selection,imports,prefix)
  assert(#imports<64,"Maximum 64 imported selections");assert(selection and not selection.isEmpty,localText("Asepriteで範囲を選択してください","Select a region in Aseprite"))
  local b=selection.bounds;local pos=cel.position;local im=cel.image
  local x0=math.max(0,b.x);local y0=math.max(0,b.y)
  local x1=math.min(sprite.width-1,b.x+b.width-1)
  local y1=math.min(sprite.height-1,b.y+b.height-1)
  assert(x0<=x1 and y0<=y1 and (x1-x0+1)*(y1-y0+1)<=4194304,"Empty or too large selection")
  local id=tostring(Uuid())
  local entry={id=id,sprite=sprite,cel=cel,pos=Point(pos.x,pos.y),cw=im.width,ch=im.height,pixels={},colors={},paletteId="",manual={},frame=cel.frame.frameNumber,layer=cel.layer.name,w=x1-x0+1,h=y1-y0+1,x=x0,y=y0}
  checkedImportCel(sprite,entry)
  local occupied={}
  for _,old in ipairs(imports)do if old.cel==cel then for _,p in ipairs(old.pixels)do occupied[p.y*im.width+p.x]=true end end end
  local preview=Image(entry.w,entry.h,ColorMode.RGB);local keys,seen={},{}
  for y=y0,y1 do for x=x0,x1 do
    if selection:contains(x,y)and x>=pos.x and y>=pos.y and x<pos.x+im.width and y<pos.y+im.height then
      local ix,iy=x-pos.x,y-pos.y;local pixel=im:getPixel(ix,iy)
      assert(not occupied[iy*im.width+ix],"Selection overlaps an existing import. Commit or revert it first.")
      entry.pixels[#entry.pixels+1]={x=ix,y=iy,original=pixel,expected=pixel,key=pixelKey(pixel)}
      if pc.rgbaA(pixel)>0 then
        local key=pixelKey(pixel);if not seen[key]then seen[key]=true;keys[#keys+1]=key;assert(#keys<=32,"Maximum 32 colors per imported selection")end
        preview:drawPixel(x-x0,y-y0,pixel)
      end
    end
  end end
  assert(#keys>0,"The selected area has no painted pixels")
  table.sort(keys,function(a,b)local l,r=lightness(a),lightness(b);return l==r and a<b or l<r end)
  for _,k in ipairs(keys)do entry.colors[#entry.colors+1]=string.format("#%06X",k)end
  entry.path=importPreviewPath(prefix,id);preview:saveAs(entry.path)
  imports[#imports+1]=entry;return entry
end
local function importById(imports,id)
  for i,e in ipairs(imports)do if e.id==id then return e,i end end
  error("Imported selection not found")
end
local function targetImportKeys(p)
  local t={};for _,h in ipairs(p.outlines or {})do t[#t+1]=rgbKey(h)end;for _,h in ipairs(p.colors)do t[#t+1]=rgbKey(h)end;return t
end
function Bridge.importMapping(entry,palette)
  local targets=targetImportKeys(palette);assert(#targets>0,"Empty palette")
  local map={}
  for i,h in ipairs(entry.colors)do local k=rgbKey(h);local manual=entry.manual[tostring(k)]
    local index=manual~=nil and atRank(manual,#targets)or mappingRank(i,#entry.colors,#targets)
    map[k]=targets[index]
  end
  return map
end
function Bridge.applyImport(sprite,entry,palette,restore)
  local cel=checkImportPixels(sprite,entry)
  local map=not restore and Bridge.importMapping(entry,palette)or nil
  local out=Image(cel.image);local nextExpected={};local changed=false
  for i,p in ipairs(entry.pixels)do
    local nextPixel=p.original
    if not restore and pc.rgbaA(p.original)>0 and map[p.key]~=nil then nextPixel=matchPixel(map[p.key],pc.rgbaA(p.original))end
    nextExpected[i]=nextPixel
    if nextPixel~=p.expected then out:drawPixel(p.x,p.y,nextPixel);changed=true end
  end
  if changed then app.transaction(restore and "Tessera revert selection" or "Tessera selection palette",function()cel.image=out end) end
  for i,p in ipairs(entry.pixels)do p.expected=nextExpected[i]end
  if changed and app.isUIAvailable then app.refresh()end
  return changed
end
local function importAction(s,sprite,cel,action,prefix)
  if action.type=="capture"then
    assert(cel and app.sprite==sprite,"Select an editable RGB cel")
    Bridge.captureImport(sprite,cel,sprite.selection,s.imports,prefix)
  else
    local entry,i=importById(s.imports,action.id)
    if action.type=="assign"then
      assert(type(action.paletteId)=="string" and #action.paletteId>0 and #action.paletteId<=128,"Invalid palette")
      checkImportPixels(sprite,entry);entry.paletteId=action.paletteId;entry.signature=nil
    elseif action.type=="map"then
      assert(type(action.color)=="number" and action.color%1==0 and action.color>=0 and action.color<=16777215,"Invalid source color")
      local key=string.format("%d",action.color);local found=false
      for _,h in ipairs(entry.colors)do if rgbKey(h)==action.color then found=true;break end end
      assert(found and type(action.rank)=="number" and action.rank>=0 and action.rank<=10000,"Invalid mapping")
      checkImportPixels(sprite,entry);entry.manual[key]=action.rank;entry.signature=nil
    elseif action.type=="commit"or action.type=="revert"then
      if action.type=="revert"then Bridge.applyImport(sprite,entry,nil,true)end
      os.remove(entry.path);table.remove(s.imports,i)
    else error("Invalid selection import command")end
  end
end
local function updateImports(s,sprite,catalog)
  local byId={};for _,p in ipairs(catalog)do byId[p.id]=p end
  for _,entry in ipairs(s.imports)do
    local ok,err=pcall(function()
      -- Check pixels even when the palette has not changed, so direct edits
      -- and Undo cannot silently be overwritten by a subsequent palette tick.
      checkImportPixels(sprite,entry)
      if entry.paletteId~=""then
        local palette=assert(byId[entry.paletteId],"Palette missing from Tessera")
        local sig=table.concat(palette.colors,",").."|"..table.concat(palette.outlines,",").."|"..json.encode(entry.manual)
        if entry.signature~=sig then Bridge.applyImport(sprite,entry,palette,false);entry.signature=sig end
      end
    end)
    entry.error=not ok and tostring(err):sub(1,240)or nil
  end
end
local function importStatus(s)
  local out={}
  for _,e in ipairs(s.imports or {})do
    out[#out+1]={id=e.id,layer=e.layer,frame=e.frame,width=e.w,height=e.h,colors=e.colors,paletteId=e.paletteId,manual=e.manual,error=e.error,previewReady=app.fs.isFile(e.path)}
  end
  return out
end

local function managedPoll(overridePath)
  local rootPath=overridePath or Bridge.defaultLivePath()
  if not rootPath then return end
  local request=readManaged(rootPath)
  if not request then if overridePath then error("Test request unreadable") end;if managedPrefix and os.time()-managedLastSeen>15 then cleanupManagedFiles();if managed then managed.imageSent=false end end;return end
  local dir=app.fs.joinPath(app.fs.filePath(rootPath),"aseprite-clients")
  app.fs.makeAllDirectories(dir)
  local prefix=app.fs.joinPath(dir,"client-"..managedClientId)
  managedPrefix=prefix;managedLastSeen=os.time()
  local c=request.control
  local ok,sprite,cel=pcall(getEditableCel)
  local s=managed
  if not s or s.session~=request.session then if s then dropImports(s)end;s={session=request.session,imports={}};managed=s end
  local target=c.clientId==managedClientId
  -- Retain the original binding/cel during a live session, never redirect
  -- an existing plan to whichever document happened to become active.
  if not s.locked and (s.sprite~=sprite or (not c.regionTool and not c.importTool and s.cel~=cel)) then
    s.sprite=ok and sprite or nil;s.cel=ok and cel or nil
    managedDocCounter=managedDocCounter+1;s.docToken=tostring(managedDocCounter);s.state=nil;s.imageSent=false;s.signature=nil
  end
  local status={format="TesseraBridgeClient",version=1,id=managedClientId,session=request.session,timestamp=os.time(),
    docToken=s.docToken or "",ready=false,phase="idle",regionTool=true,importTool=true}
  if s.sprite then
    -- Access only an open document, and only send pixels upon explicit selection.
    local found=false;for _,sp in ipairs(app.sprites) do if sp==s.sprite then found=true end end
    if found then
      status.name=app.fs.fileName(s.sprite.filename or "")
      if status.name=="" then status.name="Untitled" end
      status.width=s.sprite.width;status.height=s.sprite.height
      if ok and sprite==s.sprite and (c.regionTool or c.importTool or cel==s.cel) then status.layer=cel.layer.name;status.ready=true;status.selectionReady=not sprite.selection.isEmpty;status.frame=cel.frame.frameNumber end
    else status.phase="closed" end
  end
  if live then status.ready=false;status.phase="manual";status.error=localText("Asepriteの手動LIVEを停止してください","Stop manual LIVE in Aseprite") end
  if target and not live then
    local current=status.ready and c.docToken==s.docToken
    local success,err=pcall(function()
      if c.importTool then
        if c.mode=="commit" then dropImports(s);s.locked=false;s.importAck=nil;status.phase="stopped";status.ack=c.revision;return end
        if c.mode~="preview" then return end
        assert(request.active and s.sprite and s.sprite.isValid and c.docToken==s.docToken,"Connected sprite is no longer available")
        s.locked=true;s.imports=s.imports or {}
        if c.action and c.action.token~=s.importAck then
          local good,problem=pcall(importAction,s,s.sprite,current and cel or nil,c.action,prefix)
          s.importAck=c.action.token;s.importError=not good and tostring(problem):sub(1,250)or nil
        end
        status.importAck=s.importAck;status.actionError=s.importError
        if app.sprite==s.sprite then updateImports(s,s.sprite,Bridge.decodeCatalog(json.encode(request.catalog)))end
        status.imports=importStatus(s);status.phase=app.sprite==s.sprite and "preview"or "paused";status.ack=c.revision
        return
      end
      if c.regionTool then
        if c.mode=="commit" then s.locked=false;s.imageSent=false;s.regionPaused=false;s.regionSignature=nil;s.regionIgnoreRedo=nil;s.regionAck=nil;status.phase="stopped";status.ack=c.revision;return end
        if c.mode~="preview" and c.mode~="apply" then return end
        assert(request.active and current,"Select the connected sprite")
        s.locked=true
        if c.action and c.action.token~=s.regionAck then
          local good,problem=pcall(function()
            if c.action.type=="resume" then s.regionPaused=false;s.regionIgnoreRedo=sprite.undoHistory and sprite.undoHistory.redoSteps or 0 else Bridge.regionAction(sprite,c.action) end
          end)
          s.regionAck=c.action.token;s.regionError=not good and tostring(problem):sub(1,250) or nil
        end
        status.regionAck=s.regionAck;status.actionError=s.regionError
        if c.mode=="apply" then
          local history= sprite.undoHistory
          if history and history.redoSteps>0 and history.redoSteps~=s.regionIgnoreRedo then s.regionPaused=true end
          if history and history.redoSteps==0 then s.regionIgnoreRedo=nil end
          local catalogRaw=json.encode(request.catalog)
          local sig=tostring(history and history.undoSteps or 0)..":"..tostring(history and history.redoSteps or 0)..":"..catalogRaw
          if not s.regionPaused and regionToolSprite~=sprite and (s.regionSignature~=sig or c.action) then
            Bridge.applyRegionDocument(sprite,regionDoc(sprite),Bridge.decodeCatalog(catalogRaw))
            history=sprite.undoHistory;s.regionSignature=tostring(history and history.undoSteps or 0)..":"..tostring(history and history.redoSteps or 0)..":"..catalogRaw
          end
        end
        status.regions,status.layers,status.frameCount=Bridge.regionStatus(sprite)
        status.phase=s.regionPaused and "paused" or c.mode=="apply" and "applied" or "preview"
        status.ack=c.revision
        local signature=tostring(sprite.undoHistory and sprite.undoHistory.undoSteps or 0)..":"..tostring(app.frame.frameNumber)
        if not s.imageSent or s.imageSignature~=signature then
          local image=Image(sprite.width,sprite.height,ColorMode.RGB); image:drawSprite(sprite,app.frame.frameNumber)
          local tmp=prefix..".tmp.png";image:saveAs(tmp);os.remove(prefix..".png");assert(os.rename(tmp,prefix..".png"))
          s.imageSent=true;s.imageSignature=signature;s.imageVersion=(s.imageVersion or 0)+1
        end
        status.imageReady=true;status.imageVersion=s.imageVersion
        return
      end
      if c.mode=="restore" or c.mode=="commit" then
        if not s.state then status.phase="stopped";status.ack=c.revision;return end
        if c.mode=="restore" then assert(current,localText("対象セルを選択してください","Select target cel"));Bridge.restoreLive(s.state,cel) end
        s.state=nil;s.locked=false;s.imageSent=false;s.signature=nil;s.conflict=false;os.remove(prefix..".png");status.phase="stopped";status.ack=c.revision
        return
      end
      if c.mode~="preview" and c.mode~="apply" then return end
      assert(request.active==true,"Tessera LIVE stopped")
      assert(current,localText("対象のドキュメントが変更されました","Target document changed"))
      assert(sprite.width* sprite.height<=4194304,localText("画像が大きすぎます","Image is too large"))
      if not s.state then s.state=Bridge.newLiveState(cel);s.locked=true end
      assert(not s.conflict,localText("画像が編集されました。確定停止して再接続してください","Image was edited. Apply and stop, then reconnect."))
      local unchanged,changeErr=pcall(Bridge.assertLiveUnchanged,s.state,cel)
      if not unchanged then s.conflict=true;error(changeErr) end
      if not s.imageSent then
        local image=Image(sprite.width,sprite.height,ColorMode.RGB)
        image:drawImage(s.state.base,s.state.position)
        local tmp=prefix..".tmp.png";image:saveAs(tmp);os.remove(prefix..".png");assert(os.rename(tmp,prefix..".png"))
        s.imageSent=true
      end
      status.imageReady=true
      if c.mode=="preview" then status.phase="preview";return end
      local catalog=Bridge.decodeCatalog(json.encode(request.catalog))
      local parts={json.encode(c.bindings)}
      local used={};for _,b in ipairs(c.bindings) do used[b.paletteId]=true end
      for _,p in ipairs(catalog) do if used[p.id] then parts[#parts+1]=p.id..":"..table.concat(p.colors,",")..":"..table.concat(p.outlines,",") end end
      local signature=table.concat(parts,";")
      if s.signature~=signature then
        local draft=Bridge.replaceLiveBindings(s.state,c.bindings,catalog,sprite.width,sprite.height)
        Bridge.updateLive(draft,cel,catalog);s.state=draft;s.signature=signature
      end
      status.phase="applied";status.ack=c.revision
    end)
    if not success then status.phase="error";status.error=tostring(err):sub(1,300);status.imageReady=s.imageSent end
  end
  publishManaged(prefix..".json",status)
end
function Bridge.testManagedPoll(path,id)
  assert(not app.isUIAvailable,"Test only")
  managedClientId=id;return managedPoll(path)
end
local function startManaged()
  if not app.isUIAvailable then return end
  local ok,id=pcall(function()return tostring(Uuid()) end)
  managedClientId=(ok and id or tostring(os.time()).."-"..tostring(math.random(100000000,999999999))):gsub("[^%w%-]","")
  if managedClientId=="" then managedClientId=tostring(os.time()).."-"..tostring(math.random(100000000,999999999)) end
  managedTimer=Timer{interval=0.5,ontick=function()pcall(managedPoll)end}
  managedTimer:start()
end

function init(plugin)
  chooseBridgeLocale(plugin)
  plugin:newCommand{id="TesseraLanguage",title="Tessera: Language / 言語",group="file_scripts",onclick=function()
    local d=Dialog{title="Tessera: Language / 言語"}:combobox{id="locale",label="Language",options={"English","日本語"},option=bridgeLocale=="ja" and "日本語" or "English"}:button{id="ok",text="OK"}:show().data
    if d and d.ok then bridgeLocale=d.locale=="日本語" and "ja" or "en";plugin.preferences.locale=bridgeLocale;app.alert(localText("メニュー名には再起動後に反映されます。","Restart Aseprite to update command names.")) end
  end}

  startManaged()
  plugin:newCommand{id="TesseraRemoveOldGuides",title="Tessera: remove old region guides",group="file_scripts",onenabled=function()return app.sprite~=nil end,onclick=function()protect(function()Bridge.setRegionGuides(app.sprite,false)end)end}
  plugin:newCommand{id="TesseraApplyPalette",title=localText("Tessera: パレット一括適用","Tessera: Apply palettes"),group="file_scripts",onenabled=function()return app.sprite~=nil and app.cel~=nil end,onclick=function()protect(function()showApply(plugin)end)end}
end
function exit(plugin) dropImports(managed);if regionRearm then regionRearm:stop() end;regionToolSprite=nil;if managedTimer then managedTimer:stop() end;cleanupManagedFiles();closeLive(false) end
return Bridge
