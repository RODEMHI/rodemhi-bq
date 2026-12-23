/* 공통 상단 메뉴: 색 고르기, 지금 보는 메뉴 표시, BQ 테스트 바로 시작 */
(function(){
  var root=document.documentElement,M={rose:'#fdf9f8',sky:'#f8fafc',mint:'#f8fbf8',lavender:'#faf9fc'};
  var btns=[].slice.call(document.querySelectorAll('.bh-themes button'));
  function set(t,save){root.setAttribute('data-color',t);btns.forEach(function(b){var on=b.getAttribute('data-t')===t;b.setAttribute('aria-checked',on);b.tabIndex=on?0:-1});
    var m=document.querySelector('meta[name=theme-color]');if(m&&!matchMedia('(prefers-color-scheme: dark)').matches)m.content=M[t];
    if(save){try{localStorage.setItem('bq-theme',t)}catch(e){}}}
  set(root.getAttribute('data-color')||'rose',false);
  btns.forEach(function(b,i){b.onclick=function(){set(b.getAttribute('data-t'),true)};
    b.onkeydown=function(e){var d=e.key==='ArrowRight'||e.key==='ArrowDown'?1:e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:0;if(!d)return;e.preventDefault();var n=btns[(i+d+btns.length)%btns.length];n.focus();set(n.getAttribute('data-t'),true)}});
  var p=location.pathname.replace(/\/$/,'')||'/',map={'/quiz':'/quiz','/today':'/quiz','/verse':'/verse','/live':'/live'};
  [].forEach.call(document.querySelectorAll('.bh-nav a'),function(a){if(map[p]&&a.getAttribute('href')===map[p])a.setAttribute('aria-current','page')});
  /* 상단 버튼에 나의 BQ 표시(공식 기록 평균, 없으면 마지막 점수) */
  try{var a=JSON.parse(localStorage.getItem('bq-official')||'[]'),q=null,ok=(Array.isArray(a)?a:[]).filter(function(x){return x&&isFinite(+x.score)});
    if(ok.length)q=Math.round(ok.reduce(function(t,x){return t+(+x.score)},0)/ok.length);else{var v=JSON.parse(localStorage.getItem('bq-my')||'null');if(v&&isFinite(+v.score))q=Math.round(+v.score)}
    var c0=document.querySelector('.bh-cta');if(c0&&q!=null){c0.textContent='나의 BQ '+q;c0.setAttribute('aria-label','나의 BQ '+q+' · 다시 테스트하기')}}catch(e){}
  /* 퀴즈 화면에서 'BQ 테스트'를 누르면 바로 시작되도록 새로 불러오기 */
  var cta=document.querySelector('.bh-cta');if(cta&&p==='/quiz')cta.onclick=function(e){e.preventDefault();location.href='/quiz#go-all';location.reload()};
})();
