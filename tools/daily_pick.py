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


SEASONS = json.load(open(os.path.join(ROOT, 'data', 'seasons.json'), encoding='utf-8'))


def easter(y):
    a, b, c = y % 19, y // 100, y % 100
    d, e, f = b // 4, b % 4, (b + 8) // 25
    g = (b - f + 1) // 3
    h_ = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h_ - k) % 7
    m = (a + 11 * h_ + 22 * l) // 451
    return datetime.date(y, (h_ + l - 7 * m + 114) // 31, ((h_ + l - 7 * m + 114) % 31) + 1)


def sunday_of(y, month, n):
    if n > 0:
        f = datetime.date(y, month, 1)
        return f + datetime.timedelta(days=(6 - f.weekday()) % 7 + 7 * (n - 1))
    l = (datetime.date(y + (month == 12), month % 12 + 1, 1) - datetime.timedelta(days=1))
    return l - datetime.timedelta(days=(l.weekday() + 1) % 7)


def season_win(s, y):
    w = s['when']
    if w['type'] == 'fixed':
        fm, fd = map(int, w['from'].split('-')); tm, td = map(int, w['to'].split('-'))
        a, b = datetime.date(y, fm, fd), datetime.date(y, tm, td)
        if b < a:
            b = datetime.date(y + 1, tm, td)
        return a, b
    base = easter(y) if w['type'] == 'easter' else sunday_of(y, w['month'], w['n'])
    return base + datetime.timedelta(days=w['from']), base + datetime.timedelta(days=w['to'])


def season_pools():
    raw = json.load(open(os.path.join(ROOT, 'data', 'questions.json'), encoding='utf-8'))['items']
    bank = []
    for x in raw:
        if not (isinstance(x, list) and x[0] in (1, 2, 3, 4, 5) and isinstance(x[2], str) and isinstance(x[3], list) and len(x[3]) == 4):
            continue
        lv, dom, q, opts, ref, book = x[:6]
        t = x[6] if len(x) > 6 else None
        bank.append(dict(id='q' + b36(h(q)), lv=lv, q=q, ans=str(opts[0]), opts=[str(o) for o in opts], ref=str(ref or ''), book=str(book or ''), triv=(t == 1)))
    for lv, dom, q, opts, ref, book in json.load(open(os.path.join(ROOT, 'data', 'daily_extra.json'), encoding='utf-8'))['items']:
        bank.append(dict(id='q' + b36(h(q)), lv=lv, q=q, ans=str(opts[0]), opts=[str(o) for o in opts], ref=str(ref), book=book, triv=False))
    seen, al = set(), []
    for b in bank:
        if not b['triv'] and b['book'] != '암송 말씀' and link(b['ref']) and b['id'] not in seen:
            seen.add(b['id']); al.append(b)
    def chap(r):
        m = re.search(r'(\d+)', r)
        return int(m.group(1)) if m else 0
    out = {'_all': {b['q']: b for b in al}}
    for s in SEASONS['seasons']:
        rr = [(r.split(':')[0], *map(int, r.split(':')[1].split('-'))) for r in s['refs']]
        kw = re.compile(s['kw'])
        no = re.compile(s['no']) if s.get('no') else None
        nob = s.get('noBooks', [])
        pool = [b for b in al if (any(b['book'] == bk and a <= chap(b['ref']) <= c for bk, a, c in rr) or kw.search(b['q'] + ' ' + b['ans'])) and b['book'] not in nob and not (no and no.search(b['q'] + ' ' + b['ans']))]
        out[s['id']] = {'easy': [b for b in pool if b['lv'] <= 2], 'mid': [b for b in pool if b['lv'] == 3], 'hard': [b for b in pool if b['lv'] >= 4]}
    return out


def season_for(date):
    if date.isoformat() < SEASONS['start']:
        return None
    for s in SEASONS['seasons']:
        for yy in (date.year - 1, date.year):
            a, b = season_win(s, yy)
            if a <= date <= b:
                return s, (date - a).days, s['id'] + str(a.year)
    return None


def pick(date, P=None, SP=None):
    P = P or pools()
    SP = SP or season_pools()
    day = (date - START).days
    se = season_for(date)
    exp = json.load(open(os.path.join(ROOT, 'data', 'daily_exp.json'), encoding='utf-8'))['exp']
    out = []
    for k in ('easy', 'mid', 'hard'):
        pool, at = P[k], day
        if se and len(SP[se[0]['id']][k]) >= 3:
            pool, at = sorted(SP[se[0]['id']][k], key=lambda b: h(b['id'] + se[2])), se[1]
        pin = (SEASONS.get('pins', {}).get(date.isoformat()[5:]) or [None] * 3)[('easy', 'mid', 'hard').index(k)] if date.isoformat() >= SEASONS['start'] else None
        b = SP['_all'].get(pin) if pin and pin in SP['_all'] else pool[at % len(pool)]
        out.append(dict(level=k, id=b['id'], q=b['q'], answer=b['ans'], options=b['opts'], ref=b['ref'], has_exp=b['q'] in exp))
    return dict(date=date.isoformat(), no=day + 1, theme=(se[0]['name'] if se else None), items=out)


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    d0 = datetime.date.fromisoformat(args[0]) if args else datetime.date.today()
    n = int(args[1]) if len(args) > 1 else 1
    P, SP = pools(), season_pools()
    res = [pick(d0 + datetime.timedelta(days=i), P, SP) for i in range(n)]
    if '--json' in sys.argv:
        print(json.dumps(res, ensure_ascii=False, indent=1))
    else:
        for r in res:
            print(f"== {r['date']} (#{r['no']})" + (f" [{r['theme']}]" if r['theme'] else ''))
            for it in r['items']:
                print(f"  [{it['level']}] {it['q']} → {it['answer']} ({it['ref']}) 해설:{'있음' if it['has_exp'] else '없음'}")
