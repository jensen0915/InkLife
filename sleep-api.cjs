'use strict';
// Only registered on an explicitly enabled loopback listener. No SSH endpoint on LAN.
const fs=require('node:fs'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const {spawn}=require('node:child_process');
const {crc32,inflateSync}=require('node:zlib');
const token=randomBytes(32).toString('hex');
let busy=false;

function validPNG(buf){
 if(buf.length<57||buf.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')return false;
 const chunks=[];
 for(let i=8;i+12<=buf.length;){
  const len=buf.readUInt32BE(i),end=i+8+len;
  if(end+4>buf.length||crc32(buf.subarray(i+4,end))!==buf.readUInt32BE(end))return false;
  const type=buf.toString('ascii',i+4,i+8);
  if(i===8){
   if(type!=='IHDR'||len!==13||buf.readUInt32BE(16)!==1264||buf.readUInt32BE(20)!==1680||
      buf[24]!==8||![2,6].includes(buf[25])||buf[26]||buf[27]||buf[28])return false;
  }else if(type==='IDAT')chunks.push(buf.subarray(i+8,end));
  else if(type==='IEND'){
   if(len||end+4!==buf.length)return false;
   const size=(1264*(buf[25]===6?4:3)+1)*1680;
   try{return inflateSync(Buffer.concat(chunks),{maxOutputLength:size}).length===size}
   catch{return false}
  }else if(!['sRGB','pHYs','gAMA','cHRM','iCCP','eXIf'].includes(type))return false;
  i=end+4;
 }
 return false;
}
function transfer(mode,bytes){
 return new Promise((resolve,reject)=>{
  const proc=spawn(process.execPath,[path.join(__dirname,'sleep.cjs'),mode],{
   windowsHide:true,stdio:['pipe','ignore','ignore'],env:{...process.env,INK_SLEEP_STDIN:'1'},timeout:70000
  });
  proc.on('error',reject);
  proc.stdin.on('error',reject);
  proc.on('close',code=>code===0?resolve():reject(new Error('SSH failed')));
  proc.stdin.end(bytes);
 });
}
module.exports=async function(req,res,url,send){
 const host='127.0.0.1:'+req.socket.localPort;
 const fail=(status,error)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error}))};
 if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==host)return fail(403,'限本機操作');
 res.setHeader('X-Frame-Options','DENY');
 res.setHeader('Referrer-Policy','no-referrer');
 if(url==='/sleep'&&req.method==='GET')return send(fs.readFileSync(path.join(__dirname,'sleep.html'),'utf8').replace('__SLEEP_TOKEN__',token),'text/html; charset=utf-8');
 if(url==='/sleep-art.js'&&req.method==='GET')return send(fs.readFileSync(path.join(__dirname,'sleep-art.js')),'application/javascript');
 if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['x-inklife']!==token)return fail(403,'請重新載入設定頁');
 if(!['/api/sleep/install','/api/sleep/remove'].includes(url))return fail(404,'無此操作');
 if(!require('node:net').isIPv4(process.env.INK_DEVICE))return fail(400,'請先指定 Kobo 的 IPv4 位址');
 if(busy)return fail(409,'正在傳送，請稍候');
 busy=true;
 try{
  const mode=url.endsWith('install')?'install':'remove';
  let size=0;const chunks=[];
  for await(const part of req){
   size+=part.length;
   if(size>3000000)return fail(413,'圖片過大，請改選較簡單的圖片');
   chunks.push(part);
  }
  const bytes=Buffer.concat(chunks);
  if(mode==='install'&&!validPNG(bytes))return fail(400,'請重新產生 1264 × 1680 PNG');
  await transfer(mode,bytes);
  send('{"ok":true}');
 }catch{return fail(502,'未能確認操作成功。請喚醒 Kobo、確認 Wi-Fi 和 SSH 金鑰。若圖片曾由其他工具修改，InkLife 會拒絕覆寫。')}
 finally{busy=false}
};
