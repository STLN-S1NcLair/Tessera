// Local visual-review server; never serve source or other files from the repository.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..','dist'),port=Number(process.env.TESSERA_PREVIEW_PORT||4389);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff2':'font/woff2','.svg':'image/svg+xml','.md':'text/plain; charset=utf-8'};
http.createServer((req,res)=>{
  try {
    const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    const rel=pathname==='/'?'index.html':pathname.slice(1);
    if(!['index.html','app.js','tessera.css'].includes(rel)&&!rel.startsWith('liner-css/')&&!rel.startsWith('assets/tabler-icons/')){res.writeHead(404).end();return}
    const file=path.resolve(root,rel),resolved=fs.realpathSync(file);
    if(!resolved.startsWith(root+path.sep)||!fs.statSync(resolved).isFile()){res.writeHead(404).end();return}
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    fs.createReadStream(resolved).pipe(res);
  }catch{res.writeHead(404).end()}
}).listen(port,'127.0.0.1',()=>console.log('Tessera preview http://127.0.0.1:'+port+'/'));
