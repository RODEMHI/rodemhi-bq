"""공통 상단 메뉴·하단을 모든 화면(site/*.html)에 넣습니다. 고칠 때는 이 파일의 TOP/FOOT만 바꾸고 다시 실행하세요.
   python3 tools/chrome.py"""
import re, pathlib
TOP = '''<!--bh-top--><div class="bh-top"><div class="bh-in">
  <a class="bh-logo" href="/" aria-label="바이블허브 처음으로"><span class="bh-mark" aria-hidden="true"></span>바이블허브</a>
  <nav class="bh-nav" aria-label="주 메뉴"><a href="/quiz">성경퀴즈</a><a href="/#word">성경말씀</a><a href="/#church">공동체 퀴즈</a></nav>
  <div class="bh-themes" role="radiogroup" aria-label="화면 색상 고르기"><span class="lb">색상</span><button type="button" role="radio" data-t="rose" aria-label="로즈 핑크"><i style="background:#f2d4d7"></i></button><button type="button" role="radio" data-t="sky" aria-label="하늘색"><i style="background:#d6e4f5"></i></button><button type="button" role="radio" data-t="mint" aria-label="민트"><i style="background:#d5eadb"></i></button><button type="button" role="radio" data-t="lavender" aria-label="라벤더"><i style="background:#e3dcf2"></i></button></div>
  <a class="bh-cta" href="/quiz#go-all">나의 BQ 테스트</a>
</div></div><!--/bh-top-->'''
FOOT = '''<!--bh-ft--><div class="bh-ft" role="contentinfo"><div class="bh-in">
  <p class="bh-copy">Copyright ⓒ Since 2026 바이블허브 <a href="https://www.biblehub.co.kr" target="_blank" rel="noopener">www.biblehub.co.kr</a> All Rights Reserved.</p>
  <div class="bh-sns"><a class="yt" href="https://www.youtube.com/@biblehubro" target="_blank" rel="noopener" aria-label="바이블허브 유튜브" title="유튜브"><img src="/img/sns/yt.png" width="32" height="32" alt="" loading="lazy"></a><a class="tt" href="https://www.tiktok.com/@biblehubro" target="_blank" rel="noopener" aria-label="바이블허브 틱톡" title="틱톡"><img src="/img/sns/tt.png" width="32" height="32" alt="" loading="lazy"></a><a class="ig" href="https://www.instagram.com/biblehubro/" target="_blank" rel="noopener" aria-label="바이블허브 인스타그램" title="인스타그램"><img src="/img/sns/ig.png" width="32" height="32" alt="" loading="lazy"></a><a class="th" href="https://www.threads.net/@biblehubro" target="_blank" rel="noopener" aria-label="바이블허브 스레드" title="스레드"><img src="/img/sns/th.png" width="32" height="32" alt="" loading="lazy"></a></div>
</div></div><!--/bh-ft-->'''
MIG = '<!--bh-mig--><script>(function(){var L=localStorage,h=location.hash;function put(d){var n=0;for(var k in d){if(L.getItem(k)!==d[k]){L.setItem(k,d[k]);n++}}return n}try{if(h.indexOf("#bhmv=")===0){try{var b=h.slice(6).replace(/-/g,"+").replace(/_/g,"/"),j=JSON.parse(decodeURIComponent(escape(atob(b))));put(j.s||{});L.setItem("bh-migd","1");history.replaceState(null,"",location.pathname+location.search+(j.h||""))}catch(e){history.replaceState(null,"",location.pathname+location.search)}return}if(L.getItem("bh-migd")||location.hostname!=="www.biblehub.co.kr")return;addEventListener("message",function(e){if(e.origin!=="https://bq.biblehub.co.kr"||!e.data||e.data.bhmig!==1)return;L.setItem("bh-migd","1");var f=document.getElementById("bhmigf");if(f)f.remove();if(put(e.data.s||{}))location.reload()});addEventListener("DOMContentLoaded",function(){var f=document.createElement("iframe");f.id="bhmigf";f.src="https://bq.biblehub.co.kr/_bhmig";f.style.display="none";f.setAttribute("aria-hidden","true");document.body.appendChild(f)})}catch(e){}})()</script><!--/bh-mig-->'
HEAD = '<!--bh-head--><meta name="apple-mobile-web-app-title" content="바이블허브"><meta name="application-name" content="바이블허브"><link rel="stylesheet" href="/site.css"><!--/bh-head-->'
TAIL = '<!--bh-js--><script src="/js/site.js"></script><!--/bh-js-->'
def put(s, mark, block, anchor, after):
    pat = re.compile(r'<!--%s-->.*?<!--/%s-->' % (mark, mark), re.S)
    if pat.search(s): return pat.sub(lambda m: block, s, 1)
    i = s.index(anchor)
    return s[:i+len(anchor)] + '\n' + block + s[i+len(anchor):] if after else s[:i] + block + '\n' + s[i:]
for name in ['index', 'quiz', 'verse', 'live', 'basics', 'school', 'meditate']:
    p = pathlib.Path('site/%s.html' % name); s = p.read_text()
    s = put(s, 'bh-mig', MIG, '<head>', True)
    s = put(s, 'bh-head', HEAD, '</head>', False)
    s = put(s, 'bh-top', TOP, '<body>', True)
    s = put(s, 'bh-ft', FOOT, '</body>', False)
    s = put(s, 'bh-js', TAIL, '</body>', False)
    p.write_text(s); print('ok', name)
