const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'..'),target=process.argv[2]||'x86_64-pc-windows-msvc';
const metadata=JSON.parse(cp.execFileSync('cargo',['metadata','--locked','--format-version','1','--filter-platform',target,'--manifest-path',path.join(root,'src-tauri','Cargo.toml')],{encoding:'utf8',maxBuffer:32*1024*1024}));
const dist=path.join(root,'dist'),output=path.join(dist,'licenses');
fs.mkdirSync(output,{recursive:true});
const crates=metadata.packages.filter(p=>p.source&&p.source.startsWith('registry+')).sort((a,b)=>a.name.localeCompare(b.name)||a.version.localeCompare(b.version));
const manifest=JSON.parse(fs.readFileSync(path.join(root,'licenses','upstream.json'),'utf8'));
const notices=['# Third-party notices','', 'Tessera is MIT-licensed. Third-party material retains its own license.','', '- Liner CSS and bundled Tabler Icons: see `licenses/frame-css-LICENSE.txt`, `licenses/frame-css-THIRD_PARTY_NOTICES.md`, and the font notices in `licenses/fonts/`.','- Tabler Icons (additional icons): see `licenses/tabler-icons-LICENSE.txt`.','', 'The Rust dependencies below are based on Cargo.lock and filtered for '+target+' (includes build dependencies). The exact original source of each crate is available from the linked crates.io archive. No changes to the MPL-covered crates have been made by Tessera.','', '| Package | License expression | Original source | License directory |','| --- | --- | --- | --- |'];
for(const p of crates){
  const name=p.name+'-'+p.version,dir=path.dirname(p.manifest_path),dest=path.join(output,'rust',name);fs.mkdirSync(dest,{recursive:true});
  const found=fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile()&&/^(license|licence|copyright|notice|copying)([._-]|$)/i.test(e.name));
  for(const e of found)fs.copyFileSync(path.join(dir,e.name),path.join(dest,e.name));
  if(p.license_file&&fs.existsSync(path.resolve(dir,p.license_file)))fs.copyFileSync(path.resolve(dir,p.license_file),path.join(dest,'declared-license.txt'));
  if(manifest[name])fs.writeFileSync(path.join(dest,'UPSTREAM-LICENSE.txt'),manifest[name].text);
  if(name==='selectors-0.41.0'&&!found.length){const other=crates.find(c=>c.name==='cssparser'); fs.copyFileSync(path.join(path.dirname(other.manifest_path),'LICENSE'),path.join(dest,'MPL-2.0.txt'));}
  if(!fs.readdirSync(dest).length)throw Error('Missing license for '+name);
  const source='https://crates.io/api/v1/crates/'+p.name+'/'+p.version+'/download';
  fs.writeFileSync(path.join(dest,'SOURCE.txt'),[name,p.license||p.license_file,source,p.repository||'',manifest[name]?.source||''].filter(Boolean).join('\n')+'\n');
  notices.push('| '+name+' | '+(p.license||p.license_file||'see files')+' | '+source+' | licenses/rust/'+name+' |');
}
const base=path.join(dist,'liner-css');fs.copyFileSync(path.join(base,'LICENSE'),path.join(output,'frame-css-LICENSE.txt'));fs.copyFileSync(path.join(base,'THIRD_PARTY_NOTICES.md'),path.join(output,'frame-css-THIRD_PARTY_NOTICES.md'));
const font=path.join(base,'static','fonts');for(const file of fs.readdirSync(font)){if(/license|notice|copyright/i.test(file)){fs.mkdirSync(path.join(output,'fonts'),{recursive:true});fs.cpSync(path.join(font,file),path.join(output,'fonts',file),{recursive:true});}}
fs.copyFileSync(path.join(root,'assets','tabler-icons','LICENSE'),path.join(output,'tabler-icons-LICENSE.txt'));
fs.copyFileSync(path.join(root,'LICENSE'),path.join(output,'Tessera-LICENSE.txt'));
fs.writeFileSync(path.join(dist,'THIRD_PARTY_NOTICES.md'),notices.join('\n')+'\n');
console.log('Collected licenses for '+crates.length+' Rust packages.');
