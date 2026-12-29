(function(){
 var main=document.querySelector('main'),header=main.querySelector('header');
 var button=document.createElement('button'),page=document.createElement('section');
 var modeNames={eco:'省電',smart:'智慧',desk:'桌面',manual:'手動'};
 var eventNames={start:'服務啟動',sample:'電量取樣',sleep:'進入休眠（估計）',background:'背景喚醒（未確認前景）',wake:'喚醒',offline:'低耗電換圖',cycle:'定時喚醒',power:'電源狀態變更','wifi-attempt':'Wi-Fi 連線嘗試','wifi-ok':'Wi-Fi 連線成功','wifi-failed':'Wi-Fi 連線失敗','wifi-skip':'Wi-Fi 略過'};
 var opened=false,request=0,loaded=false,records=[],recordLimit=5;
 button.id='battery-button';button.type='button';button.textContent='電量 --';
 button.setAttribute('aria-label','查看電量狀態');button.setAttribute('aria-expanded','false');
 button.onclick=open;header.appendChild(button);
 var style=document.createElement('style');
 style.textContent='#battery-button{float:right;font-size:.8em;margin:.05em .45em .05em 0;padding:.35em .55em;white-space:nowrap}'+
 '#battery-screen{display:none;padding:.25em 0 .8em;font-size:1.05em;line-height:1.38}'+
 '#battery-screen .battery-heading{overflow:hidden;padding:.45em 0;border-bottom:2px solid}'+
 '#battery-screen .battery-heading h2{float:left;padding:.25em 0}'+
 '#battery-screen .battery-heading button{float:right;padding:.5em .7em}'+
 '#battery-screen .battery-section{padding:.48em 0;border-bottom:1px solid #888}'+
 '#battery-screen h3{font-size:1em;margin:0 0 .4em}'+
 '#battery-screen .battery-value{font-size:2.1em;font-weight:bold;line-height:1.1}'+
 '#battery-screen .battery-note{font-size:.82em;color:#444;margin:.3em 0;line-height:1.4}'+
 '#battery-screen canvas{width:100%;height:auto;display:block}'+
 '#battery-screen .battery-record{overflow:hidden;border-bottom:1px dotted #aaa;padding:.45em 0;font-size:.88em}'+
 '#battery-screen .battery-record strong{float:right;margin-left:.45em;white-space:nowrap}'+
 '#battery-screen .battery-record small{display:block;color:#444}'+
 '#battery-screen .battery-action{display:block;width:100%;margin:.6em 0 0;padding:.55em}';
 document.head.appendChild(style);
 page.id='battery-screen';page.setAttribute('aria-label','電量狀態');
 page.innerHTML='<div class="battery-heading"><h2>電量狀態</h2><button type="button" id="battery-back">返回</button></div>'+
 '<div class="battery-section"><p class="battery-value" id="battery-current">--</p><p id="battery-current-state">讀取目前電量中…</p></div>'+
 '<div class="battery-section"><h3>最近 24 小時</h3><canvas id="battery-chart" width="520" height="220" role="img" aria-label="最近 24 小時電量曲線"></canvas><p class="battery-note" id="battery-chart-note"></p></div>'+
 '<div class="battery-section"><h3>最近一次完整休眠</h3><p id="battery-session">讀取紀錄中…</p><p class="battery-note" id="battery-session-note"></p></div>'+
 '<div class="battery-section" id="battery-offline-section" style="display:none"><h3>低耗電輪播異常</h3><div id="battery-offline-records"></div></div>'+
 '<div class="battery-section"><h3>事件紀錄</h3><p class="battery-note" id="battery-history-status" role="status">讀取紀錄中…</p><div id="battery-records"></div><button class="battery-action" type="button" id="battery-more" style="display:none">顯示更多紀錄</button><button class="battery-action" type="button" id="battery-refresh">重新讀取紀錄</button></div>';
 main.appendChild(page);
 var back=get('battery-back'),chart=get('battery-chart'),note=get('battery-chart-note'),recordRoot=get('battery-records');
 back.onclick=close;get('battery-refresh').onclick=load;
 get('battery-more').onclick=function(){recordLimit+=5;renderRecords()};
 function valid(v){return typeof v==='number'&&isFinite(v)&&v>=0&&v<=100}
 function batteryText(v){return valid(v)?v+'%':'--'}
 function clock(at,withDate){
  var d=new Date(at*1000);
  return (withDate?(d.getMonth()+1)+'/'+d.getDate()+' ':'')+pad(d.getHours())+':'+pad(d.getMinutes());
 }
 function duration(seconds){
  if(seconds<60)return '不到 1 分鐘';
  var minutes=Math.floor(seconds/60),hours=Math.floor(minutes/60);
  return (hours?hours+' 小時 ':'')+(minutes%60)+' 分鐘';
 }
 function open(){
  if(opened)return;
  opened=true;button.setAttribute('aria-expanded','true');
  Array.prototype.forEach.call(main.children,function(child){if(child!==page){child._batteryDisplay=child.style.display;child.style.display='none'}});
  page.style.display='block';recordLimit=5;window.scrollTo(0,0);load();
 }
 function close(){
  if(!opened)return;
  opened=false;request++;button.setAttribute('aria-expanded','false');
  Array.prototype.forEach.call(main.children,function(child){if(child!==page){child.style.display=child._batteryDisplay||'';delete child._batteryDisplay}});
  page.style.display='none';
  if(location.search==='?battery'&&window.history&&history.replaceState){try{history.replaceState(null,'',location.pathname)}catch(e){}}
  window.scrollTo(0,0);if(active===0)fitHome();else fitTab(get(names[active]));
 }
 document.addEventListener('keydown',function(e){
  if(!opened)return;
  if(e.keyCode===27){e.preventDefault();close()}
  if(e.keyCode===27||e.keyCode===33||e.keyCode===34||e.keyCode===37||e.keyCode===39)e.stopPropagation();
 },true);
 window.updateBattery=function(v){
  if(!v)return;
  var text='電量 '+batteryText(v.battery)+(v.charging?' 充電':'');
  if(button.textContent!==text)button.textContent=text;
  var value=batteryText(v.battery),state=(valid(v.battery)?(v.charging?'充電中':'目前電量'):'目前無電量讀值'+(v.charging?' · 充電中':''))+(v.cycling?' · 循環中':modeNames[v.mode]?' · '+modeNames[v.mode]:'');
  if(get('battery-current').textContent!==value)get('battery-current').textContent=value;
  if(get('battery-current-state').textContent!==state)get('battery-current-state').textContent=state;
 };
 function drawChart(now,events){
  var ctx=chart.getContext('2d'),left=57,right=497,top=15,bottom=177,start=now-86400;
  var previous=null,count=0;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,520,220);ctx.font='16px sans-serif';ctx.fillStyle='#333';ctx.lineWidth=1;
  for(var i=0;i<=4;i++){
   var y=top+(bottom-top)*i/4;
   ctx.strokeStyle='#bbb';ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();
   ctx.textAlign='right';ctx.fillText((100-i*25)+'%',left-7,y+5);
  }
  for(i=0;i<=4;i++){
   var x=left+(right-left)*i/4;
   ctx.strokeStyle='#ccc';ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom+5);ctx.stroke();
   ctx.textAlign=i===0?'left':i===4?'right':'center';ctx.fillText(clock(start+21600*i,false),x,bottom+27);
  }
  events.forEach(function(e){
   if(e.at<start||e.at>now)return;
   if(e.kind==='start')previous=null;
   if(!valid(e.battery)){previous=null;return}
   var x=left+(right-left)*(e.at-start)/86400,y=bottom-(bottom-top)*e.battery/100;
   ctx.strokeStyle='#171717';ctx.lineWidth=2.5;
   if(previous){ctx.beginPath();ctx.moveTo(previous.x,previous.y);ctx.lineTo(x,y);ctx.stroke()}
   ctx.fillStyle='#171717';ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2,false);ctx.fill();
   previous={x:x,y:y};count++;
  });
  note.textContent=count?'共 '+count+' 筆讀值，連線為估計，重啟處斷開。':'最近 24 小時尚無有效電量讀值。';
 }
 function renderSession(events){
  var pending=null,last=null,interrupted=false,charging=false;
  events.forEach(function(e){
   if(e.kind==='start'){if(pending)interrupted=true;pending=null;charging=false;return}
   if(e.kind==='sleep'){pending=e;charging=e.charging;interrupted=false;return}
   if(pending&&e.charging)charging=true;
   if(pending&&(e.kind==='wake'||e.kind==='cycle'||e.kind==='offline')){
    if(e.at>=pending.at){last={before:pending,after:e,charging:charging};interrupted=false}
    pending=null;charging=false;
   }
  });
  var summary=get('battery-session'),hint=get('battery-session-note');
  var extra=pending?' 另有休眠尚未記錄結束。':interrupted?' 另有休眠因服務重新啟動而中斷。':'';
  if(!last){summary.textContent='尚無完整休眠紀錄';hint.textContent=extra.replace(/^ /,'')||'休眠及喚醒都有紀錄後才可計算。';return}
  var a=last.before,b=last.after,complete=valid(a.battery)&&valid(b.battery),delta=b.battery-a.battery;
  summary.textContent=duration(b.at-a.at)+'　'+batteryText(a.battery)+' → '+batteryText(b.battery);
  var change=complete?'電量變化 '+(delta>0?'+':'')+delta+' 個百分點。':'缺少休眠前或結束時的電量讀值，無法計算變化。';
  hint.textContent=clock(a.at,true)+' 至 '+clock(b.at,true)+' · '+change+(last.charging?' 期間有充電紀錄。':'')+' 依進入休眠與結束事件估計。'+extra;
 }
 function renderRecords(){
  recordRoot.innerHTML='';
  var frag=document.createDocumentFragment();
  records.slice(0,recordLimit).forEach(function(e){
   var row=document.createElement('div'),value=document.createElement('strong'),detail=document.createElement('small');
   row.className='battery-record';value.textContent=batteryText(e.battery)+(e.charging?' · 充電':'');
   row.appendChild(value);row.appendChild(document.createTextNode(eventNames[e.kind]||'其他事件'));
   detail.textContent=clock(e.at,true)+(modeNames[e.mode]?'　'+modeNames[e.mode]:'');row.appendChild(detail);frag.appendChild(row);
  });
  recordRoot.appendChild(frag);get('battery-more').style.display=records.length>recordLimit?'block':'none';
 }
 function renderOfflineRecords(events){
  var section=get('battery-offline-section'),root=get('battery-offline-records');
  section.style.display=Array.isArray(events)?'':'none';
  root.textContent='';
  if(!Array.isArray(events))return;
  var frag=document.createDocumentFragment();
  events.slice().reverse().forEach(function(e){
   if(!e||typeof e.at!=='number'||!isFinite(e.at)||e.at<=0||typeof e.state!=='string'||!e.state)return;
   var row=document.createElement('div'),detail=document.createElement('small');
   row.className='battery-record';row.textContent=e.state;
   detail.textContent=clock(e.at,true);row.appendChild(detail);frag.appendChild(row);
  });
  if(!frag.firstChild){
   var note=document.createElement('p');
   note.className='battery-note';note.textContent='尚無異常紀錄。';frag.appendChild(note);
  }
  root.appendChild(frag);
 }
 function load(){
  var id=++request,status=get('battery-history-status');
  status.textContent='讀取紀錄中…';
  inkGet('/api/battery',function(err,data){
   if(!opened||id!==request)return;
   if(err||!data||typeof data.now!=='number'||!isFinite(data.now)||!Array.isArray(data.events)){
    status.textContent=loaded?'無法更新電量紀錄，目前顯示先前資料。':'無法讀取電量紀錄，請再試一次。';
    if(!loaded){note.textContent='無法讀取電量曲線。';get('battery-session').textContent='無法讀取休眠紀錄。'}return
   }
   loaded=true;
   var events=data.events.filter(function(e){return e&&typeof e.at==='number'&&isFinite(e.at)});
   records=events.slice().reverse();drawChart(data.now,events);renderSession(events);renderRecords();
   renderOfflineRecords(data.offlineEvents);
   status.textContent=records.length?'共 '+records.length+' 筆，較新紀錄在上方。':'尚無事件紀錄。';
  });
 }
 if(location.search==='?battery')open();
})();
