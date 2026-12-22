const fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const pages={weather:require('./weather'),photos:require('./photos'),news:require('./news'),life:require('./life')};
const folder=path.join(__dirname,'photos');
fs.mkdirSync(folder,{recursive:true});
function pictures(){
 return fs.readdirSync(folder,{withFileTypes:true}).filter(e=>e.isFile()&&/\.(jpe?g|png)$/i.test(e.name)).map(e=>e.name).sort();
}
const lunar=new Intl.DateTimeFormat('zh-TW-u-ca-chinese',{month:'long',day:'numeric'});
const pending={};
const server=http.createServer(async(req,res)=>{
 const ip=req.socket.remoteAddress;
 if(!['127.0.0.1',process.env.INK_DEVICE].includes(ip)){res.writeHead(403);return res.end()}
 const url=req.url.split('?')[0];
 const send=(v,type='application/json; charset=utf-8')=>{res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(v)};
 try{
 if(process.env.INK_STUDIO==='1' && process.env.INK_HOST==='127.0.0.1' &&
    (url==='/sleep'||url==='/sleep-art.js'||url.startsWith('/api/sleep/'))){
   return await require('./sleep-api.cjs')(req,res,url,send);
 }
 if(url==='/')return send(fs.readFileSync(path.join(__dirname,'index.html')),'text/html; charset=utf-8');
 if(url==='/pet-art.js')return send(fs.readFileSync(path.join(__dirname,'pet-art.js')),'application/javascript');
 if(url==='/pages.js')return send(Object.keys(pages).map(k=>'clients.'+k+'=('+pages[k].client.toString()+');').join('\n'),'application/javascript');
 if(url==='/api/photos')return send(JSON.stringify(pictures().map(n=>'/photo/'+encodeURIComponent(n))));
 if(url.startsWith('/photo/')){
 const n=decodeURIComponent(url.slice(7));
 if(pictures().includes(n))return send(fs.readFileSync(path.join(folder,n)),/png$/i.test(n)?'image/png':'image/jpeg');
 }
 const m=url.match(/^\/api\/lunar\/(\d{4})\/(\d{1,2})$/);
 if(m&&+m[2]>=1&&+m[2]<=12)return send(JSON.stringify(Array.from({length:31},(_,i)=>lunar.format(new Date(+m[1],m[2]-1,i+1,12)))));
 const k=url.slice(5);
 if(url.startsWith('/api/city/') && req.method==='POST' && req.headers['x-inklife']==='city'){
   if(!pages.weather.choose(decodeURIComponent(url.slice(10)))){res.writeHead(400);return res.end()}
   return send('{}');
 }
 if(url==='/api/weather')return send(JSON.stringify(await pages.weather.data()));
 if(url==='/api/news'){
 pending[k] ||= pages[k].data().finally(()=>delete pending[k]);
 return send(JSON.stringify(await pending[k]));
 }
 res.writeHead(404);res.end();
 }catch(e){console.error(e.message,e.cause?.code||'');res.writeHead(503);res.end('{}')}
});
server.listen(Number(process.env.PORT||8787),process.env.INK_HOST||'127.0.0.1',()=>{
 const local=server.address().address==='127.0.0.1' && process.env.INK_STUDIO==='1';
 const addr='http://'+server.address().address+':'+server.address().port+(local?'/sleep':'');
 console.log('InkLife '+addr);
 if(local && process.env.INK_OPEN==='1' && process.platform==='win32')
  require('node:child_process').execFile('explorer.exe',[addr],{windowsHide:true},()=>{});
});
