const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=fs.realpathSync(path.resolve(__dirname,'..'));
const submodule=path.join(root,'vendor','frame-css');
const source=path.join(submodule,'.agents','skills','liner-css','assets','liner-css');
const style=path.join(source,'css','optimized','style.css');
if(!fs.existsSync(style))throw Error('frame-css not initialized. Run: git submodule update --init --recursive');
const revision=execFileSync('git',['-C',submodule,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
const dist=path.join(root,'dist');
fs.mkdirSync(dist,{recursive:true});
if(fs.realpathSync(dist)!==dist||fs.lstatSync(dist).isSymbolicLink())throw Error('Unexpected dist location');
for(const file of ['index.html','app.js','tessera.css','sheet-sync.js','selection-sync.js','editor-api.js','texture-relief.js','texture-exemplar.js','texture-learned.js','texture-generator.js','texture-generator.css'])fs.copyFileSync(path.join(root,file),path.join(dist,file));
const output=path.join(dist,'liner-css');
// Only replace the generated asset tree; never touch the submodule or project data.
if(fs.existsSync(output)){
  if(fs.realpathSync(output)!==output||fs.lstatSync(output).isSymbolicLink()||path.relative(dist,output)!=='liner-css')throw Error('Unexpected generated asset location');
  fs.rmSync(output,{recursive:true,force:true});
}
fs.cpSync(source,output,{recursive:true});
fs.cpSync(path.join(root,'assets'),path.join(dist,'assets'),{recursive:true});
fs.writeFileSync(path.join(dist,'frame-css-revision.txt'),revision+'\n');
console.log('Built offline frontend at dist/ — frame-css '+revision);
