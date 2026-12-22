// SPDX-License-Identifier: MIT
(function(){
 var key=document.querySelector('script[data-key]').getAttribute('data-key');
 var link, timer, busy=false, pending=false, last='';
 var note=document.createElement('p');
 note.setAttribute('role','status');
 document.getElementById('pet-card').appendChild(note);
 function profile(){
   var p=window.petProfile();
   try{localStorage.setItem('inklife.activePet',JSON.stringify(p))}catch(e){}
   return p;
 }
 function sync(){
   if(!link)return;
   if(busy){pending=true;return}
   var p=profile(), id=JSON.stringify([p,link,new Date().toDateString()]);
   if(last===id)return;
   busy=true;
   var canvas=document.createElement('canvas');
   function finish(ok){
     if(ok)last=id;
     note.textContent=ok?'':'寵物休眠圖未同步，請重新開啟 InkLife。';
     busy=false;
     if(pending){pending=false;changed()}
   }
   try{
     window.drawSleep(canvas,{mode:'pet',pet:p.index,petProfile:p,date:link.date,caption:link.caption},{},function(err){
       if(err)return finish(false);
       var x=new XMLHttpRequest();
       x.open('POST','/api/sleep/sync-pet?options='+encodeURIComponent(JSON.stringify(link)),true);
       x.setRequestHeader('X-InkLife',key);
       x.timeout=30000;
       x.onerror=x.ontimeout=function(){finish(false)};
       x.onload=function(){finish(x.status===200)};
       x.send(canvas.toDataURL('image/png'));
       canvas.width=canvas.height=1;
     });
   }catch(e){finish(false)}
 }
 function changed(){
   if(window.updateWeatherPet)window.updateWeatherPet();
   profile();
   clearTimeout(timer);
   if(link)timer=setTimeout(sync,650);
 }
 window.onPetChanged=changed;
 changed();
 inkGet('/api/sleep/rotation',function(err,r){if(!err&&r&&r.pet){link=r.pet;changed()}});
 window.addEventListener('pageshow',function(e){if(e.persisted)location.reload()});
})();
