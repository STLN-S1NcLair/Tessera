"use strict";
const assert=require("node:assert/strict");
const {synthesize}=require("./texture-relief.js");
const profile={horizontal:true,directionalStrength:.7,flow:"down",spread:.24,naturalPlanks:3,refs:[],quantiles:Array.from({length:65},(_,i)=>i/64)};
const p={size:16,material:"wood",flow:"h",planks:3,joints:2,grain:.5,grainLength:.78,scale:1,density:.5,contrast:1,relief:.6};
for(const material of ["wood","stone"])for(const size of [8,16,32,64,128]){
 const params={...p,material,size},a=synthesize(profile,params,42),b=synthesize(profile,params,42),c=synthesize(profile,params,43);
 assert(a instanceof Float32Array);assert.equal(a.length,size*size);assert.deepEqual(a,b);assert.notDeepEqual(a,c);assert(a.every(v=>Number.isFinite(v)&&v>=0&&v<=1));assert(Math.max(...a)-Math.min(...a)>.3);
 assert.deepEqual(a,synthesize(profile,{...params,palette:["#123456","#654321"]},42));
 assert.notDeepEqual(synthesize(profile,{...params,lightAngle:45},42),synthesize(profile,{...params,lightAngle:225},42));
 assert.deepEqual(synthesize(profile,{...params,relief:0,lightAngle:45},42),synthesize(profile,{...params,relief:0,lightAngle:225},42));
 assert.deepEqual(synthesize(profile,{...params,lightStrength:0,lightAngle:45},42),synthesize(profile,{...params,lightStrength:0,lightAngle:225},42));
 assert.deepEqual(synthesize(profile,{...params,variation:0},43,a),a);
}
const wood=synthesize(profile,p,42);
for(const y of [0,5,11])assert([...wood.slice(y*16,y*16+16)].filter(x=>x<.2).length>=14,"consistent dark course seam");
console.log("Relief synthesis passed: deterministic, lighting-sensitive, palette-independent, variable size, dark seams.");
