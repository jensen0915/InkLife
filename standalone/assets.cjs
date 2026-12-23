const fs=require('node:fs');
fs.mkdirSync('web',{recursive:true});
function read(n){return fs.readFileSync('../'+n,'utf8')}
function put(n,v){fs.writeFileSync('web/'+n,v)}
put('index.html',read('index.html').replace('<span>INKLIFE</span>','<span id="mode-label" style="float:left;margin-left:1em"></span><a href="/sleep" style="float:right;color:inherit;padding:.2em">休眠設定</a>').replace('</body>','<script src="/sleep-art.js"></script><script src="/pet-sync.js" data-key="__SLEEP_TOKEN__"></script><script>'+fs.readFileSync('battery.js','utf8')+'</script><script>'+fs.readFileSync('power.js','utf8')+'</script></body>'));
put('pages.js',['weather','news','photos','life'].map(n=>'clients.'+n+'='+require('../'+n).client.toString().replace('button.onclick = refresh;', 'window.refreshForecast = refresh;button.onclick = refresh;').replace('function refreshNews() {','window.refreshHeadlines = refreshNews; function refreshNews() {')+';').join('\n'));
let art=read('sleep-art.js').replace('async function (canvas, opts, data)','function (canvas, opts, data, done)')
.replace('Array.from(String(value || \'\'))',"String(value || '').split('')")
.replace(/String\(([^)]*)\)\.padStart\(2, '0'\)/g,"('0'+($1)).slice(-2)")
.replace('Number.isFinite(current.temperature)',"isFinite(current.temperature) && current.temperature !== null")
.replace('!isFinite(current.temperature) && current.temperature !== null',"current.temperature == null || !isFinite(current.temperature)")
.replace(/async function photo\(\)[\s\S]*?if \(image\) \{/,'function photo(image) { if (opts.photo) { if (image) {')
.replace('else await photo();',`else if(opts.photo){
 const pic=new Image();
 pic.onload=function(){photo(pic);done()};
 pic.onerror=function(){done(new Error("無法讀取照片"))};
 pic.src=opts.photo;return;
}else photo();
done();`.replace('const pic','var pic'));
put('sleep-art.js',art);
put('pet-art.js',read('pet-art.js'));
put('pet-sync.js',fs.readFileSync('pet-sync.js'));
const fmt=new Intl.DateTimeFormat('zh-TW-u-ca-chinese',{month:'long',day:'numeric',timeZone:'Asia/Taipei'});
const months={};
for(let y=1900;y<=2100;y++)for(let m=1;m<=12;m++){
 const list=[];
 for(let d=1;d<=new Date(Date.UTC(y,m,0)).getUTCDate();d++)list.push(fmt.format(new Date(Date.UTC(y,m-1,d))));
 months[y+'/'+m]=list;
}
put('lunar.json',JSON.stringify(months));
put('studio.html',fs.readFileSync('studio.html'));
put('roots.pem',require('node:tls').rootCertificates.join('\n'));
