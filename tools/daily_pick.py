#!/usr/bin/env python3
"""오늘의 성경퀴즈: 날짜별로 서버(src/worker.js)가 내는 3문제를 똑같은 규칙으로 계산합니다.

사용법
  python3 tools/daily_pick.py 2026-12-10            # 그날 문제와 해설 유무
  python3 tools/daily_pick.py 2026-12-10 3 --json   # 그날부터 3일치를 JSON으로
매일 0시 예약 작업이 이 결과를 보고 data/daily_exp.json에 해설을 채웁니다.
규칙을 바꿀 때는 src/worker.js의 DPOOL·daily()와 함께 바꿔야 합니다.
"""
import json, re, sys, datetime, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
START = datetime.date(2026, 12, 9)


def h(s):
    x = 5381
    for c in s:
        x = ((x * 33) ^ ord(c)) & 0xFFFFFFFF
    return x


def b36(n):
    d = '0123456789abcdefghijklmnopqrstuvwxyz'
    out = ''
    while True:
        n, r = divmod(n, 36)
        out = d[r] + out
        if n == 0:
            return out


worker = open(os.path.join(ROOT, 'src', 'worker.js'), encoding='utf-8').read()
CODES = dict(re.findall(r"([가-힣]+): '([0-9a-z]+)'", re.search(r"const BOOKS_CODE = \{(.*?)\};", worker, re.S).group(1)))


def link(ref):
    for m in re.finditer(r'([1-3]?\s?[가-힣]+)\s*(\d+)', str(ref)):
        k = re.sub(r'\s', '', m.group(1))
        if k in CODES:
            return k + ' ' + m.group(2)
    return None


def pools():
    raw = json.load(open(os.path.join(ROOT, 'data', 'questions.json'), encoding='utf-8'))['items']
    bank = []
    for x in raw:
        if not (isinstance(x, list) and x[0] in (1, 2, 3, 4, 5) and isinstance(x[2], str) and isinstance(x[3], list) and len(x[3]) == 4):
            continue
        lv, dom, q, opts, ref, book = x[:6]
        t = x[6] if len(x) > 6 else None
        bank.append(dict(id='q' + b36(h(q)), lv=lv, q=q, ans=str(opts[0]), opts=[str(o) for o in opts], ref=str(ref or ''), book=str(book or ''), triv=(t == 1), nod=(t == 3)))
    extra = json.load(open(os.path.join(ROOT, 'data', 'daily_extra.json'), encoding='utf-8'))['items']
    for lv, dom, q, opts, ref, book in extra:
        bank.append(dict(id='q' + b36(h(q)), lv=lv, q=q, ans=str(opts[0]), opts=[str(o) for o in opts], ref=str(ref), book=book, triv=False))
    al = [b for b in bank if not b['triv'] and not b.get('nod') and b['book'] != '암송 말씀' and link(b['ref'])]
    seen, uniq = set(), []
    for b in al:
        if b['id'] not in seen:
            seen.add(b['id']); uniq.append(b)
    ordf = lambda a: sorted(a, key=lambda b: h(b['id'] + 'daily'))
    return {'easy': ordf([b for b in uniq if b['lv'] == 1]), 'mid': ordf([b for b in uniq if b['lv'] == 3]), 'hard': ordf([b for b in uniq if b['lv'] >= 4])}


def pick(date, P=None):
    P = P or pools()
    day = (date - START).days
    exp = json.load(open(os.path.join(ROOT, 'data', 'daily_exp.json'), encoding='utf-8'))['exp']
    out = []
    for k in ('easy', 'mid', 'hard'):
        b = P[k][day % len(P[k])]
        out.append(dict(level=k, id=b['id'], q=b['q'], answer=b['ans'], options=b['opts'], ref=b['ref'], has_exp=b['q'] in exp))
    return dict(date=date.isoformat(), no=day + 1, items=out)


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    d0 = datetime.date.fromisoformat(args[0]) if args else datetime.date.today()
    n = int(args[1]) if len(args) > 1 else 1
    P = pools()
    res = [pick(d0 + datetime.timedelta(days=i), P) for i in range(n)]
    if '--json' in sys.argv:
        print(json.dumps(res, ensure_ascii=False, indent=1))
    else:
        for r in res:
            print(f"== {r['date']} (#{r['no']})")
            for it in r['items']:
                print(f"  [{it['level']}] {it['q']} → {it['answer']} ({it['ref']}) 해설:{'있음' if it['has_exp'] else '없음'}")
