local B=dofile(assert(app.params.bridge));local path=app.params.snapshot;local dir=app.fs.filePath(path)
local pc=app.pixelColor;local function p(k)return pc.rgba(k//65536,(k//256)%256,k%256,255)end
local s=Sprite(10,6,ColorMode.RGB);local l=app.layer;local cel=app.cel
local im=Image(10,6,ColorMode.RGB);for y=0,5 do for x=0,9 do im:drawPixel(x,y,p(x%2==0 and 0x112233 or 0x445566))end end
cel.image=im;s:newEmptyFrame();s:newCel(l,2,Image(im));app.frame=1
local cat={format="TesseraPaletteCatalog",version=1,palettes={{id="a",name="A",colors={"#113355","#7799BB"},outlines={}},{id="b",name="B",colors={"#990000","#FF7777"},outlines={}}}}
local req={format="TesseraLive",version=1,active=true,session="import-test",catalog=cat,control={mode="discover",clientId="",docToken="",revision=1,importTool=true}}
local function tick()
 req.timestamp=os.time();local f=assert(io.open(path,"wb"));f:write(json.encode(req));f:close();B.testManagedPoll(path,"import-test")
 local f=assert(io.open(app.fs.joinPath(dir,"aseprite-clients","client-import-test.json"),"rb"));local status=json.decode(f:read("*a"));f:close();assert(status.phase~="error",status.error);return status
end
local d=tick();assert(d.ready and d.importTool and not d.selectionReady)
req.control.clientId="import-test";req.control.docToken=d.docToken;req.control.mode="preview"
d=tick();assert(#d.imports==0)
local sel=Selection(Rectangle(0,0,2,2));sel:add(Rectangle(4,3,2,1));s.selection=sel
req.control.action={token="capture1",type="capture"};local count=s.undoHistory.undoSteps
d=tick();assert(not d.actionError,d.actionError);assert(#d.imports==1 and d.imports[1].previewReady and s.undoHistory.undoSteps==count)
local a=d.imports[1].id;local preview=Image{fromFile=app.fs.joinPath(dir,"aseprite-clients","client-import-test-import-"..a..".png")}
assert(preview.width==6 and preview.height==4 and pc.rgbaA(preview:getPixel(2,2))==0);assert(l:cel(1).image:isEqual(im))
req.control.action={token="assign1",type="assign",id=a,paletteId="a"}
d=tick();assert(not d.actionError and not d.imports[1].error);assert(l:cel(1).image:getPixel(0,0)==p(0x113355));assert(l:cel(1).image:getPixel(5,3)==p(0x7799BB));assert(l:cel(1).image:getPixel(2,2)==im:getPixel(2,2))
s.selection=Selection(Rectangle(2,0,2,2));app.frame=2
req.control.action={token="capture2",type="capture"};d=tick();assert(not d.actionError and #d.imports==2,d.actionError)
local b=d.imports[2].id;req.control.action={token="assign2",type="assign",id=b,paletteId="b"}
d=tick();assert(l:cel(2).image:getPixel(2,0)==p(0x990000));assert(l:cel(1).image:getPixel(0,0)==p(0x113355))
-- Independent palettes & exact restoration, even when another cel is active.
req.control.action={token="variant",type="assign",id=a,paletteId="b"};d=tick()
assert(l:cel(1).image:getPixel(0,0)==p(0x990000))
req.control.action={token="revert",type="revert",id=a};d=tick()
assert(#d.imports==1 and not d.actionError and l:cel(1).image:isEqual(im));assert(l:cel(2).image:getPixel(2,0)==p(0x990000))
-- Drawing outside the import is retained; inside conflict prevents overwriting.
local modified=Image(l:cel(2).image);modified:drawPixel(7,5,p(0xABCDEF));l:cel(2).image=modified
req.control.action={token="edit",type="assign",id=b,paletteId="a"};d=tick();assert(not d.actionError and l:cel(2).image:getPixel(7,5)==p(0xABCDEF))
modified=Image(l:cel(2).image);modified:drawPixel(2,0,p(0xDDAABB));l:cel(2).image=modified;req.control.action=nil;d=tick();assert(d.imports[1].error)
req.control.action={token="refuse",type="revert",id=b};d=tick();assert(d.actionError and l:cel(2).image:getPixel(2,0)==p(0xDDAABB))
req.control.action={token="commit",type="commit",id=b};d=tick();assert(#d.imports==0 and not d.actionError)
assert(#s.slices==0 and s.properties("tessera-bridge").regionData==nil)
-- Linked cels must be rejected without silently unlinking or touching either frame.
app.frame=1;app.range.frames={s.frames[1],s.frames[2]};app.command.LinkCels();assert(l:cel(1).image.id==l:cel(2).image.id,"Linked fixture not linked")
local before=Image(l:cel(2).image);s.selection=Selection(Rectangle(0,0,2,2));req.control.action={token="linked",type="capture"};d=tick();assert(d.actionError and #d.imports==0 and l:cel(2).image:isEqual(before) and l:cel(1).image.id==l:cel(2).image.id)

s:close()
-- Preserve the selected transparent margins around an offset cel.
local off=Sprite(12,12,ColorMode.RGB);local cell=app.cel;local img=Image(2,2,ColorMode.RGB);img:drawPixel(0,0,pc.rgba(90,100,110,128));cell.image=img;cell.position=Point(4,4)
local imports={};local ent=B.captureImport(off,cell,Selection(Rectangle(2,2,6,6)),imports,app.fs.joinPath(dir,"margin-fixture"));assert(ent.w==6 and ent.h==6);local pi=Image{fromFile=ent.path};assert(pc.rgbaA(pi:getPixel(2,2))==128 and pc.rgbaA(pi:getPixel(0,0))==0);off:close()
print("PASS: selected mask capture, transparent crop, per-cel palettes, reversible edits, outside preservation, conflict refusal, no region metadata")
