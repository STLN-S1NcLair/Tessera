local B=dofile(assert(app.params.bridge))
local s=Sprite(8,4,ColorMode.RGB)
local pc=app.pixelColor
local function p(k)return pc.rgba(k//65536,(k//256)%256,k%256,255)end
local function fixture()local im=Image(8,4,ColorMode.RGB);for x=0,7 do for y=0,1 do im:drawPixel(x,y,p(x%2==0 and 0x112233 or 0x445566))end end;return im end
app.cel.image=fixture()
local l1=app.layer;local l2=s:newLayer();l2.name="Second";s:newCel(l2,1,fixture());s:newEmptyFrame();s:newCel(l1,2,fixture());s:newCel(l2,2,fixture())
app.layer=l1;app.frame=1
local a=B.createRegion(s,{{0,0,2},{0,4,2}},"cancel")
local b=B.createRegion(s,{{0,2,2}},"cancel")
assert(a and b)
local rows,layers,frames=B.regionStatus(s)
assert(#rows==2 and rows[1].pixels==4 and #layers==2 and frames==2)
B.regionAction(s,{type="configure",id=a,paletteId="a",layers={layers[1].id,layers[2].id},first=1,last=2})
B.regionAction(s,{type="configure",id=b,paletteId="b"})
local req={format="TesseraLive",version=1,active=true,session="managed-regions",timestamp=os.time(),catalog={format="TesseraPaletteCatalog",version=1,palettes={
{id="a",name="A",colors={"#224466","#6688AA"},outlines={}},
{id="b",name="B",colors={"#AA0011","#EE6677"},outlines={}}}},control={clientId="",docToken="",mode="discover",revision=1,regionTool=true}}
local path=app.params.snapshot
local function tick()
 req.timestamp=os.time();local f=assert(io.open(path,"wb"));f:write(json.encode(req));f:close()
 B.testManagedPoll(path,"region-test")
 local file=assert(io.open(app.fs.joinPath(app.fs.filePath(path),"aseprite-clients","client-region-test.json"),"rb"));local d=json.decode(file:read("*a"));file:close();assert(d.phase~="error",d.error);return d
end
local d=tick();assert(d.ready and d.regionTool)
req.control.clientId="region-test";req.control.docToken=d.docToken;req.control.mode="apply"
d=tick();assert(d.phase=="applied" and #d.regions==2)
assert(l1:cel(1).image:getPixel(0,0)==p(0x224466));assert(l2:cel(2).image:getPixel(4,0)==p(0x224466));assert(l1:cel(1).image:getPixel(2,0)==p(0xAA0011));assert(l2:cel(1).image:getPixel(2,0)==p(0x112233));assert(l1:cel(1).image:getPixel(0,1)==p(0x112233))
-- Existing target color is a shade role; unknown colors remain until resolved.
local im=Image(l1:cel(1).image);im:drawPixel(0,0,p(0x6688AA));im:drawPixel(1,0,p(0x019988));l1:cel(1).image=im
d=tick();assert(d.regions[1].unknown[tostring(0x019988)]==1)
req.control.action={token="1",type="resolve",id=a,color=0x019988,rank=0}
d=tick();assert(d.regionAck=="1" and not d.actionError);assert(l1:cel(1).image:getPixel(1,0)==p(0x224466))
req.control.action={token="2",type="configure",id=a,paletteId="b"}
d=tick();assert(not d.actionError);assert(l1:cel(1).image:getPixel(0,0)==p(0xEE6677));assert(l1:cel(1).image:getPixel(1,0)==p(0xAA0011))
req.control.action=nil;local undoSteps=s.undoHistory.undoSteps;d=tick();assert(s.undoHistory.undoSteps==undoSteps,"Stable poll must not add undo steps")
app.undo();d=tick();assert(d.phase=="paused","Undo must pause the sync");app.redo();req.control.action={token="resume",type="resume"};d=tick();assert(d.phase=="applied")
-- Save and reopen, verify stored masks/settings.
local outfile=app.fs.joinPath(app.fs.filePath(path),"test-region.aseprite")
s:saveAs(outfile);s:close();s=app.open(outfile);rows,layers,frames=B.regionStatus(s);assert(#rows==2 and rows[1].paletteId=="b" and #rows[1].layers==2 and rows[1].last==2)
B.regionAction(s,{type="split",id=a});rows=B.regionStatus(s);assert(#rows==3)
local first,second=rows[2],rows[3];assert(first.paletteId=="b" and second.paletteId=="b");B.regionAction(s,{type="merge",id=first.id,ids={first.id,second.id}});rows=B.regionStatus(s);assert(#rows==2 and rows[2].pixels==4)
s:close()
print("PASS: regions, masks, scopes, live edits, unknown resolution, variant swap, persistent metadata, split")
