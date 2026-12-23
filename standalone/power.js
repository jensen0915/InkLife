(function(){
 var last=null,busy=false;
 function check(){
  if(busy)return;
  busy=true;
  inkGet('/api/power',function(err,v){
   busy=false;
   if(err||!v)return;
   if(window.updateBattery)window.updateBattery(v);
   var labels={eco:'省電',smart:'智慧',desk:'桌面',manual:''};
   var tag=document.getElementById('mode-label');
   var text=v.cycling?'循環中':(labels[v.mode]||'');
   if(tag.textContent!==text)tag.textContent=text;
   if((last!==null&&v.epoch!==last)||(last===null&&v.epoch>0&&location.search.indexOf('?cycle=')===0)){
    tick();
    refreshCycle();
    if(window.refreshForecast)window.refreshForecast();
    if(window.refreshHeadlines)window.refreshHeadlines();
   }
   last=v.epoch;
  });
 }
 function refreshCycle(){
  inkGet('/api/cycle',function(err,data){
   if(err||!data||!data.round||location.search!=='?cycle='+data.round)return;
   inkGet('/api/sleep/rotation',function(err,r){
    if(err||!r)return;
    if(r.fixed)r.items=[r.fixed];
    if(!r.items)return;
    var prefs={};
    try{prefs=JSON.parse(localStorage.getItem('inklife.sleep.settings'))||{}}catch(e){}
    var items=r.items.slice();
    function next(){
     if(!items.length)return;
     var item=items.shift();
     if(item.id!=='calendar'&&!data[item.id])return next();
     var c=document.createElement('canvas');
     var opts={mode:item.id,caption:prefs.caption||'',date:prefs.date!==false};
     window.drawSleep(c,opts,data,function(error){
      if(error)return next();
      var x=new XMLHttpRequest();
      x.open('POST','/api/cycle?theme='+item.id+'&hash='+item.hash,true);
      x.setRequestHeader('X-InkLife',document.querySelector('script[data-key]').getAttribute('data-key'));
      x.timeout=15000;x.onload=x.onerror=x.ontimeout=next;
      x.send(c.toDataURL('image/png'));c.width=c.height=1;
     });
    }
    next();
   });
  });
 }
 check();setInterval(check,location.search.indexOf('?cycle=')===0?5000:15000);
})();
