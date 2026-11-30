/* Android apps section (Play-style): filter chips with counts, project links that follow the cards on this page,
   and arrows for the Featured row. */
(function(){
  var sec=document.getElementById('android'); if(!sec) return;
  var rows=[].slice.call(sec.querySelectorAll('.aa-app')), bar=sec.querySelector('.aa-filter'), status=document.getElementById('aa-status');
  var has=function(k){ return !!document.querySelector('#side-projects .card[data-project="'+k+'"]') };
  rows.forEach(function(r){
    var k=r.dataset.key, h=r.querySelector('.aa-name'), a=h.querySelector('a'), tags=r.dataset.tags.split(' ').filter(Boolean), on=has(k);
    if(on&&!a){ a=document.createElement('a'); a.className='aa-open'; a.href='project.html?p='+encodeURIComponent(k); a.textContent=h.textContent; h.textContent=''; h.appendChild(a) }
    else if(!on&&a){ h.textContent=a.textContent }
    tags=tags.filter(function(t){return t!=='portfolio'}); if(on) tags.push('portfolio'); r.dataset.tags=tags.join(' ');
    var p=r.querySelector('.aa-part'); if(p&&!has(new URL(p.href).searchParams.get('p'))){ var s=document.createElement('span'); s.textContent=p.textContent; p.replaceWith(s) }
  });
  [].slice.call(sec.querySelectorAll('.aa-feat')).forEach(function(f){
    var k=new URL(f.querySelector('a').href).searchParams.get('p'); if(!has(k)) f.remove();
  });
  var total=document.getElementById('aa-total'); if(total) total.textContent=rows.length;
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

  var track=sec.querySelector('.aa-featured'); if(!track) return;
  var wrap=sec.querySelector('.aa-featwrap'), prev=sec.querySelector('.aa-prev'), next=sec.querySelector('.aa-next');
  if(!track.children.length){ wrap.remove(); return }
  var arrows=sec.querySelector('.aa-arrows');
  var sync=function(){
    var max=track.scrollWidth-track.clientWidth;
    arrows.style.visibility=max>4?'':'hidden';
    prev.disabled=track.scrollLeft<=4; next.disabled=track.scrollLeft>=max-4;
  };
  var step=function(d){
    var card=track.children[0], w=card.getBoundingClientRect().width+16;
    var reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.scrollBy({left:d*w*Math.max(1,Math.floor(track.clientWidth/w)),behavior:reduce?'auto':'smooth'});
  };
  prev.addEventListener('click',function(){step(-1)}); next.addEventListener('click',function(){step(1)});
  track.addEventListener('scroll',sync,{passive:true}); window.addEventListener('resize',sync);
  sync();
})();
