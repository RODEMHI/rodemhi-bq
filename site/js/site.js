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
  var p=location.pathname.replace(/\/$/,'')||'/',map={'/quiz':'/quiz','/today':'/quiz','/verse':'/#word','/live':'/#church','/school':'/#church','/meditate':'/#word'};
  [].forEach.call(document.querySelectorAll('.bh-nav a'),function(a){if(map[p]&&a.getAttribute('href')===map[p]){a.setAttribute('aria-current','page');var d=a.closest('.bh-dd');if(d)d.querySelector('.bh-ddb').classList.add('cur')}});
  /* 하위 메뉴(성경말씀): 누르면 열고 닫기, 바깥을 누르거나 Esc로 닫기 */
  [].forEach.call(document.querySelectorAll('.bh-dd'),function(d){var b=d.querySelector('.bh-ddb');
    function set(o){d.classList.toggle('open',o);b.setAttribute('aria-expanded',o)}
    b.onclick=function(e){e.stopPropagation();set(!d.classList.contains('open'))};
    d.addEventListener('keydown',function(e){if(e.key==='Escape'){set(false);b.focus()}});
    d.addEventListener('focusout',function(e){if(!d.contains(e.relatedTarget))set(false)});
    document.addEventListener('click',function(e){if(!d.contains(e.target))set(false)})});
  /* 상단 버튼에 나의 BQ 표시(공식 기록 평균, 없으면 마지막 점수) */
  try{var a=JSON.parse(localStorage.getItem('bq-official')||'[]'),q=null,ok=(Array.isArray(a)?a:[]).filter(function(x){return x&&isFinite(+x.score)});
    if(ok.length)q=Math.round(ok.reduce(function(t,x){return t+(+x.score)},0)/ok.length);else{var v=JSON.parse(localStorage.getItem('bq-my')||'null');if(v&&isFinite(+v.score))q=Math.round(+v.score)}
    var c0=document.querySelector('.bh-cta');if(c0&&q!=null){c0.textContent='나의 BQ '+q;c0.setAttribute('aria-label','나의 BQ '+q+' · 다시 테스트하기')}}catch(e){}
  /* 메뉴별 이용 기록(관리자 통계용): 개인정보 없이 이 휴대폰의 무작위 번호만 보냅니다. 같은 날 같은 메뉴 방문은 한 번만 */
  var EVP={'/':'main','/quiz':'quiz','/today':'today','/verse':'verse','/live':'live','/basics':'basics','/school':'school','/meditate':'meditate'};
  window.bhEv=function(a,x){try{var pg=EVP[p];if(!pg||document.body.classList.contains('admin-only'))return;
    var d=new Date(Date.now()+324e5).toISOString().slice(0,10),k='bq-ev:'+pg+':'+a+':'+(x==null?'':x);
    if(a==='view'){if(localStorage.getItem(k)===d)return;localStorage.setItem(k,d)}
    var dev=localStorage.getItem('bq-dev');if(!dev){dev='d'+Date.now().toString(36)+Math.random().toString(36).slice(2,10);localStorage.setItem('bq-dev',dev)}
    var src=(new URL(location.href).searchParams.get('from')||'').toLowerCase();if(!src){try{src=JSON.parse(localStorage.getItem('bq-from')||'""')||''}catch(e){src=''}}
    var body=JSON.stringify({action:'ev',p:pg,a:a,x:x==null?'':String(x),dev:dev,src:String(src).slice(0,20)});
    if(!(navigator.sendBeacon&&navigator.sendBeacon('/api/store',new Blob([body],{type:'text/plain'}))))fetch('/api/store',{method:'POST',body:body,keepalive:true}).catch(function(){})}catch(e){}};
  bhEv('view');
  /* 반응(🙏 아멘·❤️ 하트·외웠어요)과 공유 횟수: bhReact.get(k) / bhReact.set(k, kind, on) / bhReact.share(k) */
  var rdev=function(){var d='';try{d=localStorage.getItem('bq-dev')||'';if(!d){d='d'+Date.now().toString(36)+Math.random().toString(36).slice(2,10);localStorage.setItem('bq-dev',d)}}catch(e){}return d};
  var rj=function(r){return r.json()};
  window.bhReact={
    get:function(k){return fetch('/api/react?k='+encodeURIComponent(k)+'&dev='+encodeURIComponent(rdev()),{cache:'no-store'}).then(rj)},
    set:function(k,kind,on){return fetch('/api/react',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({k:k,kind:kind,on:!!on,dev:rdev()})}).then(rj)},
    share:function(k){return fetch('/api/react',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({k:k,kind:'share',dev:rdev()}),keepalive:true}).then(rj).catch(function(){})},
    n:function(x){return (+x||0).toLocaleString('ko-KR')}
  };
  /* 퀴즈 화면에서 'BQ 테스트'를 누르면 바로 시작되도록 새로 불러오기 */
  var cta=document.querySelector('.bh-cta');if(cta&&p==='/quiz')cta.onclick=function(e){e.preventDefault();location.href='/quiz#go-all';location.reload()};
})();

// ---- 휴대폰 홈 화면에 바이블허브 아이콘 추가 (메인 화면 버튼) ----
(function(){
  var ev=null;addEventListener('beforeinstallprompt',function(e){e.preventDefault();ev=e});
  var b=document.getElementById('bhAddHome');if(!b)return;
  var ua=navigator.userAgent,mobile=/Android|iPhone|iPad|iPod/i.test(ua);
  var standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  if(standalone)return;b.hidden=false;
  if(!mobile)b.textContent='💻 PC 바탕화면에 바이블허브 아이콘 추가하기';
  b.onclick=async function(){
    if(ev){ev.prompt();try{var r=await ev.userChoice;if(r.outcome==='accepted')alert('홈 화면에 추가됐어요. 이제 바이블허브 아이콘을 눌러 바로 여세요!')}catch(_){}ev=null;return}
    if(/KAKAOTALK/i.test(ua)){alert('휴대폰 기본 브라우저로 여는 중이에요. 열리면 이 버튼을 한 번 더 눌러 주세요.');location.href='kakaotalk://web/openExternal?url='+encodeURIComponent(location.origin+'/?from=kakao');return}
    if(/iPhone|iPad|iPod/i.test(ua)){alert('사파리 아래쪽 공유 버튼(네모에 위 화살표) → "홈 화면에 추가"를 누르세요.');return}
    if(!mobile){if(/Safari/i.test(ua)&&!/Chrome|Edg/i.test(ua)){alert('사파리 위쪽 메뉴의 [파일] → "Dock에 추가"를 누르세요.');return}
      alert(/Edg/i.test(ua)?'엣지 오른쪽 위 … 메뉴 → [앱] → "이 사이트를 앱으로 설치"를 누르세요.':'크롬 주소창 오른쪽의 설치 아이콘(모니터에 아래 화살표)을 누르거나, 오른쪽 위 ⋮ 메뉴 → [전송, 저장, 공유] → "바로가기 만들기"를 누르세요.');return}
    alert('브라우저 오른쪽 위 ⋮ 메뉴 → "홈 화면에 추가" 또는 "앱 설치"를 누르세요.')};
})();
