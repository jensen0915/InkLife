'use strict';
// MIT. Manual, local-only screenshot utility for the tested Libra H2O layout.
const {spawnSync}=require('node:child_process');
const {gzipSync,gunzipSync,deflateSync,crc32}=require('node:zlib');
const {createHash}=require('node:crypto');
const fs=require('node:fs'), path=require('node:path');
const ip=process.env.INK_DEVICE;
const file=path.join(__dirname,'inklife-sleep.png');
const mode=process.argv[2];
if(!require('node:net').isIPv4(ip)||!['preview','install','remove'].includes(mode))
 throw Error('Set INK_DEVICE to the Kobo IPv4 and choose preview, install or remove');
function run(script){
 const key=process.env.INK_KEY||path.join(require('node:os').homedir(),'.ssh','kobo_ed25519');
 const r=spawnSync('ssh',['-T','-i',key,'-o','IdentitiesOnly=yes','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=7','root@'+ip],
 {input:'set -e\n'+script+'\nexit 0\n',maxBuffer:16*1024*1024,timeout:60000});
 if(r.error||r.status!==0)throw r.error||Error('Kobo SSH failed: '+r.stderr.toString());
 return r.stdout;
}
const word=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
function chunk(name,data){
 const part=Buffer.concat([Buffer.from(name),data]);
 return Buffer.concat([word(data.length),part,word(crc32(part))]);
}
function screen(){
 const raw=gunzipSync(run(`cd /sys/class/graphics/fb0
test "$(cat stride):$(cat bits_per_pixel):$(cat rotate)" = 5120:32:2
grep -q 1264x1680 modes
dd if=/dev/fb0 bs=5120 count=1680 2>/dev/null | gzip -1`));
 if(raw.length!==5120*1680) throw Error('Incomplete screenshot');
 const pixels=Buffer.alloc(1265*1680);
 for(let y=0;y<1680;y++)for(let x=0;x<1264;x++){
  const i=5120*y+4*x;
  pixels[1265*y+x+1]=(29*raw[i]+150*raw[i+1]+77*raw[i+2])>>8;
 }
 // Only the known NickelMenu portrait layout. Always inspect the preview.
 if(!process.argv.includes('--raw')){
  for(let y=0;y<1680;y++)if(y<256||y>=1542)pixels.fill(255,1265*y+1,1265*(y+1));
  const glyphs={S:[15,16,16,14,1,1,30],N:[17,25,25,21,19,19,17],A:[14,17,17,31,17,17,17],P:[30,17,17,30,16,16,16],H:[17,17,17,31,17,17,17],O:[14,17,17,17,17,17,14],T:[31,4,4,4,4,4,4]};
  [...'SNAPSHOT'].forEach((c,i)=>glyphs[c].forEach((bits,y)=>{
   for(let x=0;x<5;x++)if(bits&(16>>x))for(let j=0;j<6;j++){
    const pos=(104+6*y+j)*1265+1+470+42*i+6*x;
    pixels.fill(0,pos,pos+6);
   }
  }));
 }
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
 chunk('IHDR',Buffer.concat([word(1264),word(1680),Buffer.from([8,0,0,0,0])])),
 chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
const guard=`grep -q "^/dev/mmcblk0p3 /mnt/onboard vfat rw" /proc/mounts
cd /mnt/onboard/.kobo
test -f version
f=screensaver/InkLife.png
stamp=.inklife-sleep.sha256
verify(){ test -f "$stamp" && test -f "$f" && test "$(sha256sum "$f" | cut -d " " -f1)" = "$(cat "$stamp")"; }
`;
if(mode==='preview'){
 fs.writeFileSync(file,screen());
 console.log(file);
}else if(mode==='install'){
 const data=fs.readFileSync(process.env.INK_SLEEP_STDIN==='1'?0:file);
 if(data.readUInt32BE(16)!==1264||data.readUInt32BE(20)!==1680||data.length>3000000)throw Error('Unexpected preview');
 const hash=createHash('sha256').update(data).digest('hex');
 const encoded=gzipSync(data).toString('base64').match(/.{1,512}/g).join('\n');
 const result=run(guard+`if test -e "$f"; then verify || exit 2; fi
mkdir -p screensaver
tmp=$(mktemp .inklife.XXXXXX)
trap 'rm -f "$tmp"' EXIT
base64 -d <<'INKDATA' | gzip -dc > "$tmp"
${encoded}
INKDATA
test "$(sha256sum "$tmp" | cut -d " " -f1)" = ${hash}
mv "$tmp" "$f"
echo ${hash} > "$stamp"
sync
verify || exit 3
sha256sum "$f"`);
 if(!result.toString().startsWith(hash))throw Error('Verification failed');
 console.log(result.toString());
}else{
 run(guard+`verify || exit 2
rm "$f" "$stamp"
rmdir screensaver 2>/dev/null || true
sync`);
 console.log('Removed verified InkLife sleep image');
}
