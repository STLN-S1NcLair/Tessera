local B=dofile(assert(app.params.bridge));local s=Sprite(16,16,ColorMode.RGB)
local original=Image(s.cels[1].image)
local artist=s:newSlice(Rectangle(12,12,2,2));artist.name="Artist slice";artist.data="do not change"
local selection=Selection(Rectangle(10,10,1,1));s.selection=selection
local a=B.createRegion(s,{{1,1,3},{2,1,3},{3,2,2},{10,3,1}},"cancel")
assert(a);assert(#s.slices==4,"Expected three guide rectangles and original slice")
local function countGuides()
 local n=0;local area=0
 for _,sl in ipairs(s.slices)do if sl.properties("tessera-bridge").guideId then n=n+1;area=area+sl.bounds.width*sl.bounds.height end end
 return n,area
end
local n,area=countGuides();assert(n==3 and area==9,"Exact mask coverage")
assert(s.cels[1].image:isEqual(original) and s.selection:contains(10,10) and not s.selection:contains(1,1))
B.regionAction(s,{type="configure",id=a,name="Renamed"})
n,area=countGuides();assert(n==3 and area==9)
for _,sl in ipairs(s.slices)do if sl.properties("tessera-bridge").guideId then assert(sl.name:find("Renamed",1,true))end end
B.setRegionGuides(s,false);assert(#s.slices==1 and s.slices[1].name=="Artist slice" and s.slices[1].data=="do not change")
B.setRegionGuides(s,true);assert(#s.slices==4)
s:saveAs(app.params.out);s:close();s=app.open(app.params.out)
n,area=countGuides();assert(n==3 and area==9,"Guide metadata persisted")
B.regionAction(s,{type="remove",id=a});assert(#s.slices==1 and s.slices[1].name=="Artist slice")
assert(s.cels[1].image:isEqual(original));s:close()
print("PASS: native region guides, exact mask union, preserved pixels/selection/artist slices, rename, toggle, save/reopen and remove")
