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
  <div class="bh-sns"><a class="yt" href="https://www.youtube.com/@biblehubro" target="_blank" rel="noopener" aria-label="바이블허브 유튜브" title="유튜브"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8.8 6.6v10.8l8.8-5.4z" fill="#fff"/></svg></a><a class="tt" href="https://www.tiktok.com/@biblehubro" target="_blank" rel="noopener" aria-label="바이블허브 틱톡" title="틱톡"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M13.6 4v10.6a3 3 0 1 1-3-3" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="M13.6 4c.4 2.4 2 3.9 4.4 4.1" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg></a><a class="ig" href="https://www.instagram.com/biblehubro/" target="_blank" rel="noopener" aria-label="바이블허브 인스타그램" title="인스타그램"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="4.2" fill="none" stroke="#fff" stroke-width="1.9"/><circle cx="12" cy="12" r="3.3" fill="none" stroke="#fff" stroke-width="1.9"/><circle cx="16.1" cy="7.9" r="1" fill="#fff"/></svg></a><a class="th" href="https://www.threads.net/@biblehubro" target="_blank" rel="noopener" aria-label="바이블허브 스레드" title="스레드"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15.6 11.4c-.3-2.2-1.8-3.3-3.8-3.3-2.5 0-4 1.7-4 4 0 2.5 1.6 4.1 4.1 4.1 1.8 0 3-.8 3.5-2.1.6-1.5-.1-2.9-2-2.9-1.4 0-2.3.7-2.3 1.7 0 .9.7 1.5 1.7 1.5 1.9 0 2.5-2 2.4-3.8M18.4 12c0 3.9-2.6 6.6-6.4 6.6S5.6 15.9 5.6 12 8.2 5.4 12 5.4c2.9 0 5 1.5 5.9 4" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg></a></div>
</div></div><!--/bh-ft-->'''
HEAD = '<!--bh-head--><link rel="stylesheet" href="/site.css"><!--/bh-head-->'
TAIL = '<!--bh-js--><script src="/js/site.js"></script><!--/bh-js-->'
def put(s, mark, block, anchor, after):
    pat = re.compile(r'<!--%s-->.*?<!--/%s-->' % (mark, mark), re.S)
    if pat.search(s): return pat.sub(lambda m: block, s, 1)
    i = s.index(anchor)
    return s[:i+len(anchor)] + '\n' + block + s[i+len(anchor):] if after else s[:i] + block + '\n' + s[i:]
for name in ['index', 'quiz', 'verse', 'live', 'basics', 'school', 'meditate']:
    p = pathlib.Path('site/%s.html' % name); s = p.read_text()
    s = put(s, 'bh-head', HEAD, '</head>', False)
    s = put(s, 'bh-top', TOP, '<body>', True)
    s = put(s, 'bh-ft', FOOT, '</body>', False)
    s = put(s, 'bh-js', TAIL, '</body>', False)
    p.write_text(s); print('ok', name)
