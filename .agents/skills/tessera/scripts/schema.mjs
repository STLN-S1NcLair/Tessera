const text={type:"string"},id={type:"string",description:"Palette ID from get_state"},rev={type:"string",description:"Exact current revision returned by get_state or a successful mutation"},hex={type:"string",pattern:"^#[0-9a-fA-F]{6}$"},num=(minimum,maximum)=>({type:"number",minimum,maximum}),integer=(minimum,maximum)=>({type:"integer",minimum,maximum}),arr=(items,minItems,maxItems)=>({type:"array",items,minItems,maxItems});
const obj=(properties={},required=[])=>({type:"object",properties,required,additionalProperties:false});
const named={type:"string",minLength:1,maxLength:64};
const patch=obj({name:named,baseHex:hex,blend:{enum:["OKLCH","RGB","HSV"]},hueMode:{enum:["none","lightness","distance"]},nodes:arr(obj({l:num(0,1),c:num(0,.4),h:num(0,360)},["l","c","h"]),2,64),count:integer(2,32),samplePositions:arr(num(0,1),2,32),outlineCount:integer(0,8),outlineHex:{anyOf:[hex,{type:"null"}]}});
const edit=(props,required)=>obj({expectedRevision:rev,...props},["expectedRevision",...required]);
const tool=(name,description,inputSchema,readOnlyHint=false)=>({name,description,inputSchema,annotations:{readOnlyHint,destructiveHint:false,openWorldHint:false}});
export const tools=[
tool("status","Check whether the local Tessera editor has AI ON. No GUI or network access.",obj(),true),
tool("get_state","Read live palette IDs, curves, generated colors, source metadata, comparison and revision. Read before every edit.",obj(),true),
tool("get_project","Retrieve the current complete project JSON. Prefer export_project for large projects.",obj(),true),
tool("get_preview","Retrieve a PNG preview for a palette, or use source as paletteId. Defaults to active palette.",obj({paletteId:id}),true),
tool("create_palette","Create and select a new material from a basis HEX or exact color list. Optional curve patch. One undo step.",edit({name:named,baseHex:hex,colors:arr(hex,2,32),patch},["name"])),
tool("create_variant","Clone a palette into an independently editable child of its root. One undo step.",edit({paletteId:id,name:named,patch},["paletteId","name"])),
tool("edit_palette","Edit named attributes of an existing palette. Nodes are dark-to-light L in 0..1, C in 0..0.4, H in degrees. outlineCount=0 disables outlines. One undo step.",edit({paletteId:id,patch},["paletteId","patch"])),
tool("adjust_palette","Adjust an existing palette: h signed degrees, hueShift change in dark-to-light hue difference (degrees), l signed brightness percentage, c chroma percentage (100=no change), contrast percentage (100=no change), tone linear/illuminate. One undo step.",edit({paletteId:id,values:obj({h:num(-360,360),hueShift:num(-180,180),l:num(-100,100),c:num(0,300),contrast:num(0,300),tone:{enum:["linear","illuminate"]},strength:num(0,200)})},["paletteId","values"])),
tool("select_palette","Select a material or variant in the active UI.",edit({paletteId:id},["paletteId"])),
tool("set_comparison","Arrange comparison palettes in order; optionally hide source. View state only.",edit({paletteIds:arr(id,0,512),includeSource:{type:"boolean"}},["paletteIds"])),
tool("set_source_outlines","Mark which exact imported source HEX colors represent outlines.",edit({colors:arr(hex,0,32)},["colors"])),
tool("import_texture","Load a user-authorized local PNG as the comparison source. Max 4,194,304 pixels; no other file formats. Source is independent of palette Undo.",edit({path:text,name:named},["path"])),
tool("undo","Undo the most recent palette document edit.",edit({},[])),
tool("redo","Redo a palette document edit.",edit({},[])),
tool("export_project","Export the current JSON project to the explicitly requested local path. Existing files are protected unless overwrite is explicitly true; this does not rebind the app's Ctrl+S destination.",obj({path:text,overwrite:{type:"boolean"}},["path"])),
tool("export_preview","Export a source or recolored PNG to the explicitly requested local path. Existing files are protected unless overwrite is explicitly true.",obj({path:text,paletteId:id,overwrite:{type:"boolean"}},["path"]))
];
export function validate(name,args){const tool=tools.find(t=>t.name===name);if(!tool)throw Error("Unknown operation: "+name);const check=(schema,value,where)=>{
 if(schema.anyOf){if(!schema.anyOf.some(s=>{try{check(s,value,where);return true}catch{return false}}))throw Error("Invalid "+where);return}
 if(schema.enum){if(!schema.enum.includes(value))throw Error("Invalid "+where);return}
 if(schema.type==="null"){if(value!==null)throw Error("Invalid "+where);return}
 if(schema.type==="object"){if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid "+where);for(const k of schema.required||[])if(!Object.hasOwn(value,k))throw Error("Missing "+where+"."+k);for(const k of Object.keys(value)){if(!Object.hasOwn(schema.properties,k))throw Error("Unknown "+where+"."+k);check(schema.properties[k],value[k],where+"."+k)};return}
 if(schema.type==="array"){if(!Array.isArray(value)||value.length<schema.minItems||value.length>schema.maxItems)throw Error("Invalid "+where);value.forEach((v,i)=>check(schema.items,v,where+"["+i+"]"));return}
 if(schema.type==="number"||schema.type==="integer"){if(typeof value!=="number"||!Number.isFinite(value)||value<schema.minimum||value>schema.maximum||(schema.type==="integer"&&!Number.isInteger(value)))throw Error("Invalid "+where);return}
 if(typeof value!==schema.type)throw Error("Invalid "+where);if(schema.type==="string"&&(schema.pattern&&!new RegExp(schema.pattern).test(value)||schema.minLength&&value.length<schema.minLength||schema.maxLength&&value.length>schema.maxLength))throw Error("Invalid "+where)
 };check(tool.inputSchema,args,"arguments");return args}
