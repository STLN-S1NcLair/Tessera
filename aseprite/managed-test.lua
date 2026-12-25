
local B=dofile(assert(app.params["bridge"]))
local path=assert(app.params["snapshot"])
local dir=app.fs.filePath(path)
local pc=app.pixelColor
local s=Sprite(8,4,ColorMode.RGB)
local cel=app.cel
local im=Image(8,4,ColorMode.RGB)
for x=0,7 do im:drawPixel(x,0,pc.rgba(x%2==0 and 16 or 48,x%2==0 and 32 or 64,x%2==0 and 48 or 80,255)) end
cel.image=im
local catalog={format="TesseraPaletteCatalog",version=1,palettes={
{id="a",name="Material A",colors={"#112233","#445566"},outlines={}},
{id="b",name="Material A / Variant",colors={"#001122","#99AABB"},outlines={}},
{id="c",name="Material B",colors={"#AA0011","#EE6677"},outlines={}}
}}
local req={format="TesseraLive",version=1,active=true,session="managed-test",timestamp=os.time(),catalog=catalog,control={clientId="",docToken="",mode="discover",revision=1,bindings={}}}
local function put()
 local f=assert(io.open(path,"wb"));f:write(json.encode(req));f:close()
end
local client="test-client"
local function tick()
 put();B.testManagedPoll(path,client)
 local status=assert(io.open(app.fs.joinPath(dir,"aseprite-clients","client-"..client..".json"),"rb"))
 local d=json.decode(status:read("*a"));status:close();return d
end
local d=tick();assert(d.ready and d.width==8 and d.height==4,d.error or d.phase)
req.control.clientId=client;req.control.docToken=d.docToken;req.control.mode="preview"
d=tick();assert(d.phase=="preview" and d.imageReady,d.error or d.phase)
local png=Image{fromFile=app.fs.joinPath(dir,"aseprite-clients","client-"..client..".png")}
assert(png.width==8 and png.height==4)
assert(cel.image:isEqual(im))
req.control.mode="apply";req.control.bindings={{x=0,y=0,w=2,h=1,paletteId="a"},{x=4,y=0,w=2,h=1,paletteId="b"}}
d=tick();assert(d.phase=="applied",d.error or d.phase)
assert(cel.image:getPixel(0,0)==pc.rgba(17,34,51,255));assert(cel.image:getPixel(4,0)==pc.rgba(0,17,34,255));assert(cel.image:getPixel(2,0)==im:getPixel(2,0))
req.control.revision=2;req.control.bindings[1].paletteId="c";req.control.bindings[2].paletteId="a"
d=tick();assert(d.phase=="applied" and d.ack==2,d.error or d.phase)
assert(cel.image:getPixel(0,0)==pc.rgba(170,0,17,255));assert(cel.image:getPixel(4,0)==pc.rgba(17,34,51,255))
req.control.bindings[1].paletteId="b";req.control.revision=3
d=tick();assert(d.phase=="applied" and d.ack==3)
assert(cel.image:getPixel(0,0)==pc.rgba(0,17,34,255))
req.control.mode="restore";req.control.revision=4
d=tick();assert(d.phase=="stopped" and d.ack==4,d.error or d.phase)
assert(cel.image:isEqual(im))
d=tick();assert(d.phase=="stopped" and d.ack==4)
s:close()
print("PASS: managed discover, PNG preview, direct multiple region assignments, material/variant switching, restore, stable acknowledgement")
