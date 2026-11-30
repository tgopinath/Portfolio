/* Android apps section: filter chips, and project links that follow the cards on this page. */
(function(){
  var sec=document.getElementById('android'); if(!sec) return;
  var rows=[].slice.call(sec.querySelectorAll('.aa-app')), bar=sec.querySelector('.aa-filter'), status=document.getElementById('aa-status');
  var has=function(k){ return !!document.querySelector('#side-projects .card[data-project="'+k+'"]') };
  rows.forEach(function(r){
    var k=r.dataset.key, h=r.querySelector('.aa-name'), a=h.querySelector('a'), tags=r.dataset.tags.split(' ').filter(Boolean), on=has(k);
    if(on&&!a){ a=document.createElement('a'); a.href='project.html?p='+encodeURIComponent(k); a.textContent=h.textContent; h.textContent=''; h.appendChild(a) }
    else if(!on&&a){ h.textContent=a.textContent }
    tags=tags.filter(function(t){return t!=='portfolio'}); if(on) tags.push('portfolio'); r.dataset.tags=tags.join(' ');
    var p=r.querySelector('.aa-part'); if(p&&!has(new URL(p.href).searchParams.get('p'))) p.replaceWith(document.createTextNode(p.textContent));
  });
  var btns=[].slice.call(bar.querySelectorAll('button'));
  var match=function(r,f){ return !f||r.dataset.tags.split(' ').indexOf(f)>=0 };
  btns.forEach(function(b){
    b.querySelector('i').textContent=rows.filter(function(r){return match(r,b.dataset.f)}).length;
    b.addEventListener('click',function(){
      btns.forEach(function(x){x.setAttribute('aria-pressed',x===b)});
      var n=0; rows.forEach(function(r){ var s=match(r,b.dataset.f); r.hidden=!s; if(s) n++ });
      if(status) status.textContent=n+' apps shown';
    });
  });
})();
