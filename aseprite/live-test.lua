local B=dofile(assert(app.params["bridge"]))
local pc=app.pixelColor
local function px(r,g,b,a)return pc.rgba(r,g,b,a or 255) end
local s=Sprite(6,3,ColorMode.RGB)
local cel=s.cels[1]
assert(app.sprite==s and app.cel==cel,"Target identity mismatch")
local im=Image(6,3,ColorMode.RGB)
im:drawPixel(0,0,px(16,32,48,120))
im:drawPixel(1,0,px(48,64,80))
im:drawPixel(4,0,px(16,32,48))
im:drawPixel(5,0,px(48,64,80))
im:drawPixel(3,1,px(99,98,97))
cel.image=im
local source={colors={"#102030","#304050"},outlines={}}
local a=Selection(Rectangle(0,0,2,1))
local b=Selection(Rectangle(4,0,2,1))
local state=B.newLiveState(cel)
B.addLiveBinding(state,a,source,"a")
B.addLiveBinding(state,b,source,"b")
assert(not pcall(function()B.addLiveBinding(state,a,source,"c")end))
local list={{id="a",colors={"#304050","#304050"},outlines={}},
{id="b",colors={"#010203","#040506"},outlines={}}}
assert(B.updateLive(state,cel,list))
assert(cel.image:getPixel(0,0)==px(48,64,80,120))
assert(cel.image:getPixel(1,0)==px(48,64,80))
assert(cel.image:getPixel(4,0)==px(1,2,3))
assert(cel.image:getPixel(3,1)==px(99,98,97))
assert(not B.updateLive(state,cel,list))
list[1].colors={"#111111","#EEEEEE"}
assert(B.updateLive(state,cel,list))
assert(cel.image:getPixel(0,0)==px(17,17,17,120))
assert(cel.image:getPixel(1,0)==px(238,238,238))
assert(not pcall(function()B.updateLive(state,cel,{list[1]})end))
assert(B.restoreLive(state,cel))
assert(cel.image:isEqual(im))
assert(B.updateLive(state,cel,list))
app.command.Undo()
assert(not pcall(function() B.updateLive(state,cel,list) end))
local fresh=B.newLiveState(cel)
B.addLiveBinding(fresh,a,source,"a")
cel.image:drawPixel(3,1,px(11,22,33))
assert(not pcall(function()B.updateLive(fresh,cel,list)end))
print("PASS: independent live regions, simultaneous replacement, dedup, collision recovery, restore, Undo and edit guard")

local temp=assert(app.params["snapshot"],"--script-param snapshot=... required")
list[1].name="A";list[2].name="B"
local doc={format="TesseraLive",version=1,active=true,session="test",timestamp=os.time(),catalog={format="TesseraPaletteCatalog",version=1,palettes=list}}
local function putSnapshot()
  local f=assert(io.open(temp,"wb"));f:write(json.encode(doc));f:close()
end
putSnapshot()
local session,decoded=B.readLive(temp)
assert(session=="test" and #decoded==2 and decoded[1].colors[1]=="#111111")
local default=B.defaultLivePath()
assert(type(default)=="string" and default:find("net.st1n.tessera",1,true),"Windows auto path unavailable")
local candidates=B.findLiveCandidates({temp,temp,temp..".missing"})
assert(#candidates==1 and candidates[1].count==2 and candidates[1].path==temp)
doc.active=false;putSnapshot();assert(not pcall(B.readLive,temp));assert(#B.findLiveCandidates({temp})==0)
doc.active=true;doc.timestamp=os.time()-60;putSnapshot();assert(not pcall(B.readLive,temp));assert(#B.findLiveCandidates({temp})==0)
os.remove(temp)
print("PASS: live snapshot JSON, automatic candidate discovery, stop and stale heartbeat")

s:close()
