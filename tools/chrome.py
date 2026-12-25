"""공통 상단 메뉴·하단을 모든 화면(site/*.html)에 넣습니다. 고칠 때는 이 파일의 TOP/FOOT만 바꾸고 다시 실행하세요.
   python3 tools/chrome.py"""
import re, pathlib
TOP = '''<!--bh-top--><div class="bh-top"><div class="bh-in">
  <a class="bh-logo" href="/" aria-label="바이블허브 처음으로"><span class="bh-mark" aria-hidden="true"></span>바이블허브</a>
  <nav class="bh-nav" aria-label="주 메뉴"><a href="/quiz">성경퀴즈</a><div class="bh-dd"><button type="button" class="bh-ddb" aria-expanded="false" aria-controls="bh-dd-word">성경말씀<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button><div class="bh-ddm" id="bh-dd-word"><a href="/verse">성경암송</a><span class="bh-soon" aria-disabled="true">말씀묵상<em>준비중</em></span><span class="bh-soon" aria-disabled="true">성경통독<em>준비중</em></span></div></div><a href="/#church">교회와 함께</a></nav>
  <div class="bh-themes" role="radiogroup" aria-label="화면 색상 고르기"><span class="lb">색상</span><button type="button" role="radio" data-t="rose" aria-label="로즈 핑크"><i style="background:#f2d4d7"></i></button><button type="button" role="radio" data-t="sky" aria-label="하늘색"><i style="background:#d6e4f5"></i></button><button type="button" role="radio" data-t="mint" aria-label="민트"><i style="background:#d5eadb"></i></button><button type="button" role="radio" data-t="lavender" aria-label="라벤더"><i style="background:#e3dcf2"></i></button></div>
  <a class="bh-cta" href="/quiz#go-all">나의 BQ 테스트</a>
</div></div><!--/bh-top-->'''
FOOT = '''<!--bh-ft--><div class="bh-ft" role="contentinfo"><div class="bh-in">
  <div class="n"><b>바이블허브</b><span>말씀을 알고, 외우고, 나누는 곳 · @biblehubro</span></div>
  <div class="bh-sns"><a href="https://www.youtube.com/@biblehubro" target="_blank" rel="noopener">유튜브</a><a href="https://www.tiktok.com/@biblehubro" target="_blank" rel="noopener">틱톡</a><a href="https://www.instagram.com/biblehubro/" target="_blank" rel="noopener">인스타그램</a><a href="https://www.threads.net/@biblehubro" target="_blank" rel="noopener">스레드</a></div>
</div></div><!--/bh-ft-->'''
HEAD = '<!--bh-head--><link rel="stylesheet" href="/site.css"><!--/bh-head-->'
TAIL = '<!--bh-js--><script src="/js/site.js"></script><!--/bh-js-->'
def put(s, mark, block, anchor, after):
    pat = re.compile(r'<!--%s-->.*?<!--/%s-->' % (mark, mark), re.S)
    if pat.search(s): return pat.sub(lambda m: block, s, 1)
    i = s.index(anchor)
    return s[:i+len(anchor)] + '\n' + block + s[i+len(anchor):] if after else s[:i] + block + '\n' + s[i:]
for name in ['index', 'quiz', 'verse', 'live', 'basics', 'school']:
    p = pathlib.Path('site/%s.html' % name); s = p.read_text()
    s = put(s, 'bh-head', HEAD, '</head>', False)
    s = put(s, 'bh-top', TOP, '<body>', True)
    s = put(s, 'bh-ft', FOOT, '</body>', False)
    s = put(s, 'bh-js', TAIL, '</body>', False)
    p.write_text(s); print('ok', name)
