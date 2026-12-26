// 성경 퀴즈 서버(Cloudflare Worker)
// 문제은행(data/questions.json)은 서버 안에만 두고, 시험 한 번에 필요한 문제만 내줍니다.
// 그 밖의 요청(화면, 이미지)은 site 폴더의 파일을 그대로 보냅니다.
import RAW from '../data/questions.json';
import DEXP from '../data/daily_exp.json';
import DEXTRA from '../data/daily_extra.json';
import SEASONS from '../data/seasons.json';
import VERSE_TEXT from '../data/verses_text.json';
import { store } from './store.js';
import { LiveRoom, live } from './live.js';
import { postDaily, threadsAdmin } from './threads.js';
export { LiveRoom };

const hash = s => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h; };
const DOMS = ['구약', '신약', '인물', '말씀', '교리'], TRIV = 0.15;
const CORE = ['하나님은 어떤 분이신가', '예수님은 누구신가', '하나님이 내게 바라시는 것', '사도신경', '주기도문', '십계명', '기본 교리', '꼭 알아야 할 성경의 숫자'];
const MODES = {
  beg: { mix: { 1: 14, 2: 6 } },
  mid: { mix: { 2: 8, 3: 9, 4: 3 } },
  adv: { mix: { 4: 12, 5: 8 }, triv: 0.35 },
  study: { n: 20 },
};

const BANK = (RAW.items || []).filter(x => Array.isArray(x) && [1, 2, 3, 4, 5].includes(x[0]) && typeof x[2] === 'string' && Array.isArray(x[3]) && x[3].length === 4)
  .map(([lv, dom, q, opts, ref, book, t]) => ({ id: 'q' + hash(q).toString(36), lv, dom: dom === '지리·역사' ? '구약' : dom, triv: t === 1, ess: t === 2, nod: t === 3, q, opts: opts.map(String), ref: String(ref || ''), book: String(book || '') }));
// 암송 말씀 문제(440개)는 data/verses_text.json 의 개역개정 본문으로 바꿔 냅니다.
// 문제 id·해설·절기 고정 문제는 원래 문장(qk) 기준이라 통계·오늘의 퀴즈 순서는 그대로입니다.
// quizUse:false 이면 퀴즈는 개역한글(저작권 만료본) 그대로, 암송 화면만 개역개정
(() => {
  if (VERSE_TEXT.quizUse === false) return;
  const T = Object.assign({}, VERSE_TEXT.texts || {}, VERSE_TEXT.quiz || {}), VER = VERSE_TEXT.version || '개역개정', base = r => String(r).replace(/\s*\(.*\)\s*$/, '').trim();
  const old = new Map(); // 개역한글 본문 → 장절
  for (const b of BANK) { if (b.book !== '암송 말씀') continue; const m = /「(.+)」/.exec(b.q); if (m) old.set(m[1], base(b.ref)); }
  const cut = t => t.length > 40 ? t.slice(0, 40).trimEnd() + '…' : t;
  const find = o => { if (old.has(o)) return old.get(o); if (!o.endsWith('…')) return null; const p = o.slice(0, -1).trimEnd(); let hit = null; for (const [h, r] of old) if (h.startsWith(p)) { if (hit && hit !== r) return null; hit = r; } return hit; };
  for (const b of BANK) {
    if (b.book !== '암송 말씀') continue;
    const r = base(b.ref), t = T[r]; if (!t) continue;
    const m = /^(.*「)(.+)(」.*)$/.exec(b.q);
    if (m) { b.qk = b.q; b.q = m[1] + t + m[3]; }
    else if (/말씀은\?$/.test(b.q)) { b.opts = b.opts.map(o => { const rr = find(o); return rr && T[rr] ? cut(T[rr]) : o; }); }
    else continue;
    b.ref = r + ' (' + VER + ')';
  }
})();
const BYID = new Map(BANK.map(b => [b.id, b]));
// 같은 암송 구절에서 나온 두 문제(구절→장절, 장절→구절)는 한 시험에 함께 내지 않도록 묶음 키를 둡니다.
// 말씀(구절) 문제와 암송 문제는 '구절' 단위로 묶습니다: 같은 구절을 다른 방식으로 묻는 문제는 같은 문제로 봅니다.
const vref = b => String(b.ref).split(/[;,]/)[0].replace(/\s*\(.*\)\s*$/, '').replace(/\s+/g, '');
// 그 밖의 문제는 '정답 + 첫 성경 구절'이 같으면 같은 내용을 묻는 문제로 봅니다(예: 같은 족보 숫자를 다르게 묻는 두 문제).
const plain = t => String(t).replace(/[^가-힣0-9a-zA-Z]/g, '');
const vkey = b => (b.book === '암송 말씀' || b.dom === '말씀') && vref(b) ? 'v:' + vref(b) : (vref(b) ? 'a:' + plain(b.opts[0]) + '|' + vref(b) : b.id);
// 본 문제 판단: 그 문제를 봤거나, 같은 구절의 다른 문제를 봤으면 '본 문제'
const seenOf = ids => { const v = new Set(); for (const id of ids) { const b = BYID.get(id); if (b) v.add(vkey(b)); } return { has: id => ids.has(id) || (BYID.has(id) && v.has(vkey(BYID.get(id)))) }; };
const isCore = b => b.ess || CORE.includes(b.book);
const FIXED = [1, 2, 3, 4, 5].flatMap(lv => {
  const pool = BANK.filter(b => b.lv === lv && !b.triv).sort((a, b) => hash(a.id + 'f') - hash(b.id + 'f'));
  const out = []; let d = 0;
  while (out.length < 4 && pool.length) { const k = pool.findIndex(b => b.dom === DOMS[d % 5]); out.push(pool.splice(k < 0 ? 0 : k, 1)[0]); d++; }
  return out;
});
const BOOKS = (() => { const m = new Map(); for (const b of BANK) if (b.book) m.set(b.book, (m.get(b.book) || 0) + 1); return [...m]; })();

const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pub = b => ({ id: b.id, lv: b.lv, b: Math.round(bOf(b) * 100) / 100, dom: b.dom, q: b.q, opts: b.opts, ref: b.ref, book: b.book });
const ids = (v, max) => new Set((Array.isArray(v) ? v : []).slice(0, max).map(x => String(x).slice(0, 16)));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

// 초급에서 빼는 문제: ① 참여자 정답률이 낮은 문제(5회 이상 출제, 45% 미만) ② 말씀 위치(장절) 맞히기
let HARD = new Set(), HARD_AT = 0;
async function loadHard(env) {
  if (!env.DB || Date.now() - HARD_AT < 30 * 60000) return;
  HARD_AT = Date.now();
  try {
    const st = {}, rows = await env.DB.prepare('SELECT r FROM runs ORDER BY ts DESC LIMIT 5000').all();
    for (const row of rows.results) { let r = []; try { r = JSON.parse(row.r); } catch (_) {} for (const [id, ok] of r) { const s = st[id] || (st[id] = [0, 0]); s[0]++; if (ok) s[1]++; } }
    HARD = new Set(Object.entries(st).filter(([, [n, k]]) => n >= 5 && k / n < 0.45).map(([id]) => id));
  } catch (_) { HARD_AT = 0; }
}
// ---- 문제 난이도 보정: 관리자 화면에서 실제 정답률로 계산한 난이도(kv 'calib')를 씁니다. 없으면 ★ 기준(lv-3) ----
let CAL = new Map(), CAL_AT = 0;
async function loadCal(env) {
  if (!env.DB || Date.now() - CAL_AT < 10 * 60000) return;
  CAL_AT = Date.now();
  try {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)').run();
    const row = await env.DB.prepare("SELECT v FROM kv WHERE k = 'calib'").first();
    const o = row ? JSON.parse(row.v) : null;
    CAL = new Map(o && o.b ? Object.entries(o.b).filter(([id, v]) => BYID.has(id) && Number.isFinite(v)) : []);
  } catch (_) { CAL_AT = 0; }
}
const bOf = b => CAL.has(b.id) ? CAL.get(b.id) : b.lv - 3;
const begOk = b => !HARD.has(b.id) && !/성경 어디에|몇 장 몇 절/.test(b.q);

// 단계·학습·암송·함께 풀기 문제지
function drawSet(mode, book, seen, domOrder) {
  if (mode === 'grp') return FIXED;
  const memo = mode === 'memo', key = memo ? 'study' : mode, M = MODES[key];
  if (!M) return null;
  if (memo) book = '암송 말씀';
  if (!DOMS.every(d => domOrder.includes(d))) domOrder = shuffle(DOMS);
  const out = []; let d = 0;
  const pri = b => key !== 'adv' && isCore(b);
  const order = c => [...shuffle(c.filter(b => !seen.has(b.id) && pri(b))), ...shuffle(c.filter(b => !seen.has(b.id) && !pri(b))), ...shuffle(c.filter(b => seen.has(b.id)))];
  // 고르는 순서: ① 이번 영역의 안 본 문제 ② 다른 영역의 안 본 문제 ③ 이번 영역의 본 문제 ④ 아무 문제
  const keys = new Set();
  const take = (pool, n) => {
    let c = 0;
    pool = pool.filter(b => !keys.has(vkey(b)));
    while (c < n && pool.length) {
      const dm = domOrder[d % 5];
      let k = pool.findIndex(b => b.dom === dm && !seen.has(b.id));
      if (k < 0) k = pool.findIndex(b => !seen.has(b.id));
      if (k < 0) k = pool.findIndex(b => b.dom === dm);
      if (k < 0) k = 0;
      const it = pool.splice(k, 1)[0]; keys.add(vkey(it)); pool = pool.filter(b => vkey(b) !== vkey(it));
      out.push(it); d++; c++;
    }
    return c;
  };
  const draw = (cand, n) => {
    if (key === 'study') return take(order(cand), n);
    const core = order(cand.filter(b => !b.triv)), tri = order(cand.filter(b => b.triv));
    // 암기형 몫은 안 본 암기형 문제가 있는 만큼만: 다 봤으면 그 자리를 안 본 일반 문제로 채웁니다.
    const freshCore = core.filter(b => !seen.has(b.id)).length, freshTri = tri.filter(b => !seen.has(b.id)).length;
    let t = Math.floor(n * (M.triv ?? TRIV) + Math.random());
    if (freshTri < t && freshCore >= n - freshTri) t = freshTri;
    const got = take(core, n - t); take(tri, n - got);
  };
  if (M.mix) Object.entries(M.mix).forEach(([lv, n]) => draw(BANK.filter(b => b.lv === +lv && (key !== 'beg' || begOk(b))), n));
  else draw(BANK.filter(b => !book || b.book === book), M.n);
  return out.sort((a, b) => a.lv - b.lv);
}

// 종합(적응형): 다음 한 문제
function pickNext(used, seen, target, dom) {
  const usedKeys = new Set([...used].map(id => BYID.get(id)).filter(Boolean).map(vkey));
  let pool = BANK.filter(b => !used.has(b.id) && !usedKeys.has(vkey(b)));
  // 안 본 문제를 먼저: 이번 영역의 안 본 문제 → 다른 영역의 안 본 문제 → 이번 영역 전체
  const fresh = pool.filter(b => !seen.has(b.id)), fd = fresh.filter(b => b.dom === dom), inDom = pool.filter(b => b.dom === dom);
  if (fd.length) pool = fd; else if (fresh.length) pool = fresh; else if (inDom.length) pool = inDom;
  let best = null, bd = Infinity;
  for (const b of pool) {
    const d = Math.abs(bOf(b) - target) + Math.random() * 0.4 + (seen.has(b.id) ? 3 : 0) + (b.triv ? 1.2 : 0) - (isCore(b) && !seen.has(b.id) ? 0.4 : 0);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}


// ---- 오늘의 성경퀴즈: 한국 시간 날짜마다 모두에게 같은 3문제(쉬움·중간·어려움) ----
const BOOKS_CODE = { 창: 'gen', 창세기: 'gen', 출: 'exo', 출애굽기: 'exo', 레: 'lev', 레위기: 'lev', 민: 'num', 민수기: 'num', 신: 'deu', 신명기: 'deu', 수: 'jos', 여호수아: 'jos', 삿: 'jdg', 사사기: 'jdg', 룻: 'rut', 룻기: 'rut', 삼상: '1sa', 사무엘상: '1sa', 삼하: '2sa', 사무엘하: '2sa', 왕상: '1ki', 열왕기상: '1ki', 왕하: '2ki', 열왕기하: '2ki', 대상: '1ch', 역대상: '1ch', 대하: '2ch', 역대하: '2ch', 스: 'ezr', 에스라: 'ezr', 느: 'neh', 느헤미야: 'neh', 에: 'est', 에스더: 'est', 욥: 'job', 욥기: 'job', 시: 'psa', 시편: 'psa', 잠: 'pro', 잠언: 'pro', 전: 'ecc', 전도서: 'ecc', 아: 'sng', 아가: 'sng', 사: 'isa', 이사야: 'isa', 렘: 'jer', 예레미야: 'jer', 애: 'lam', 예레미야애가: 'lam', 겔: 'ezk', 에스겔: 'ezk', 단: 'dan', 다니엘: 'dan', 호: 'hos', 호세아: 'hos', 욜: 'jol', 요엘: 'jol', 암: 'amo', 아모스: 'amo', 옵: 'oba', 오바댜: 'oba', 욘: 'jnh', 요나: 'jnh', 미: 'mic', 미가: 'mic', 나: 'nam', 나훔: 'nam', 합: 'hab', 하박국: 'hab', 습: 'zep', 스바냐: 'zep', 학: 'hag', 학개: 'hag', 슥: 'zec', 스가랴: 'zec', 말: 'mal', 말라기: 'mal', 마: 'mat', 마태복음: 'mat', 막: 'mrk', 마가복음: 'mrk', 눅: 'luk', 누가복음: 'luk', 요: 'jhn', 요한복음: 'jhn', 행: 'act', 사도행전: 'act', 롬: 'rom', 로마서: 'rom', 고전: '1co', 고린도전서: '1co', 고후: '2co', 고린도후서: '2co', 갈: 'gal', 갈라디아서: 'gal', 엡: 'eph', 에베소서: 'eph', 빌: 'php', 빌립보서: 'php', 골: 'col', 골로새서: 'col', 살전: '1th', 데살로니가전서: '1th', 살후: '2th', 데살로니가후서: '2th', 딤전: '1ti', 디모데전서: '1ti', 딤후: '2ti', 디모데후서: '2ti', 딛: 'tit', 디도서: 'tit', 몬: 'phm', 빌레몬서: 'phm', 히: 'heb', 히브리서: 'heb', 약: 'jas', 야고보서: 'jas', 벧전: '1pe', 베드로전서: '1pe', 벧후: '2pe', 베드로후서: '2pe', 요일: '1jn', 요한일서: '1jn', 요이: '2jn', 요한이서: '2jn', 요삼: '3jn', 요한삼서: '3jn', 유: 'jud', 유다서: 'jud', 계: 'rev', 요한계시록: 'rev' };
// 출처 글에서 첫 번째로 알아볼 수 있는 '책 장'을 찾아 대한성서공회 성경 읽기 주소를 만듭니다.
const bibleLink = ref => {
  for (const m of String(ref).matchAll(/([1-3]?\s?[가-힣]+)\s*(\d+)/g)) {
    const code = BOOKS_CODE[m[1].replace(/\s/g, '')];
    if (code) return { label: m[1].replace(/\s/g, '') + ' ' + m[2] + (code === 'psa' ? '편' : '장'), url: 'https://www.bskorea.or.kr/bible/korbibReadpage.php?version=GAE&book=' + code + '&chap=' + m[2] };
  }
  return null;
};
const kstDate = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
// 문제은행(+추가 문제)에서 날짜마다 자동으로 고릅니다. 같은 문제가 다시 나오려면 각 묶음을 한 바퀴 다 돌아야 합니다.
// tools/daily_pick.py가 같은 규칙으로 날짜별 문제를 계산합니다(예약 작업이 해설을 쓸 때 사용). 규칙을 바꾸면 두 곳을 함께 바꿉니다.
const DAILY_START = '2026-12-09';
const DPOOL = (() => {
  const extra = (DEXTRA.items || []).map(([lv, dom, q, opts, ref, book]) => ({ id: 'q' + hash(q).toString(36), lv, dom, q, opts: opts.map(String), ref: String(ref), book, triv: false }));
  const all = [...BANK, ...extra].filter(b => !b.triv && !b.nod && b.book !== '암송 말씀' && bibleLink(b.ref));
  const seen = new Set(), uniq = all.filter(b => !seen.has(b.id) && seen.add(b.id));
  const ord = a => a.slice().sort((x, y) => hash(x.id + 'daily') - hash(y.id + 'daily'));
  return { easy: ord(uniq.filter(b => b.lv === 1)), mid: ord(uniq.filter(b => b.lv === 3)), hard: ord(uniq.filter(b => b.lv >= 4)) };
})();
// ---- 절기 특집(data/seasons.json): 절기 기간에는 그 절기 문제 묶음에서 고릅니다 ----
const D0 = s => Date.parse(s + 'T00:00:00Z'), DAYMS = 86400000, ymd = t => new Date(t).toISOString().slice(0, 10);
function easter(y) { // 부활절(그레고리력)
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, mo - 1, da);
}
function sundayOf(y, month, n) {
  if (n > 0) { const f = Date.UTC(y, month - 1, 1), w = new Date(f).getUTCDay(); return f + (((7 - w) % 7) + 7 * (n - 1)) * DAYMS; }
  const l = Date.UTC(y, month, 0), w = new Date(l).getUTCDay(); return l - w * DAYMS;
}
function seasonWin(s, y) { // 그 해의 [시작, 끝] (UTC ms)
  const w = s.when;
  if (w.type === 'fixed') { const [fm, fd] = w.from.split('-').map(Number), [tm, td] = w.to.split('-').map(Number); let a = Date.UTC(y, fm - 1, fd), b = Date.UTC(y, tm - 1, td); if (b < a) b = Date.UTC(y + 1, tm - 1, td); return [a, b]; }
  const base = w.type === 'easter' ? easter(y) : sundayOf(y, w.month, w.n);
  return [base + w.from * DAYMS, base + w.to * DAYMS];
}
const SPOOL = (() => {
  const extra = (DEXTRA.items || []).map(([lv, dom, q, opts, ref, book]) => ({ id: 'q' + hash(q).toString(36), lv, dom, q, opts: opts.map(String), ref: String(ref), book, triv: false }));
  const seen = new Set(), all = [...BANK, ...extra].filter(b => !b.triv && b.book !== '암송 말씀' && bibleLink(b.ref) && !seen.has(b.id) && seen.add(b.id));
  const chap = r => { const m = /(\d+)/.exec(r); return m ? +m[1] : 0; };
  const out = {};
  for (const s of SEASONS.seasons) {
    const rr = s.refs.map(r => { const [bk, cs] = r.split(':'); const [a, c] = cs.split('-').map(Number); return [bk, a, c]; }), kw = new RegExp(s.kw);
    const no = s.no ? new RegExp(s.no) : null, nob = s.noBooks || [];
    const pool = all.filter(b => (rr.some(([bk, a, c]) => b.book === bk && chap(b.ref) >= a && chap(b.ref) <= c) || kw.test(b.q + ' ' + b.opts[0])) && !nob.includes(b.book) && !(no && no.test(b.q + ' ' + b.opts[0])));
    out[s.id] = { easy: pool.filter(b => b.lv <= 2), mid: pool.filter(b => b.lv === 3), hard: pool.filter(b => b.lv >= 4) };
  }
  out._all = new Map(all.map(b => [b.qk || b.q, b]));
  return out;
})();
function seasonFor(date) {
  if (date < SEASONS.start) return null;
  const t = D0(date), y = +date.slice(0, 4);
  for (const s of SEASONS.seasons) for (const yy of [y - 1, y]) { const [a, b] = seasonWin(s, yy); if (t >= a && t <= b) return { s, idx: Math.round((t - a) / DAYMS), key: s.id + ymd(a).slice(0, 4) }; }
  return null;
}

function daily(date) {
  const day = Math.round((Date.parse(date) - Date.parse(DAILY_START)) / 86400000);
  const se = seasonFor(date);
  const items = ['easy', 'mid', 'hard'].map((k, i) => {
    let pool = DPOOL[k], at = day;
    if (se && SPOOL[se.s.id][k].length >= 3) { pool = SPOOL[se.s.id][k].slice().sort((x, y) => hash(x.id + se.key) - hash(y.id + se.key)); at = se.idx; }
    const pin = date >= SEASONS.start && ((SEASONS.pins || {})[date.slice(5)] || [])[i];
    const b = (pin && SPOOL._all.get(pin)) || pool[((at % pool.length) + pool.length) % pool.length];
    return { id: b.id, lv: b.lv, dom: b.dom, q: b.q, opts: b.opts, ref: b.ref, book: '오늘의 성경퀴즈', exp: (DEXP.exp || {})[b.qk || b.q] || '', link: bibleLink(b.ref), level: ['쉬움', '중간', '어려움'][i] };
  });
  return { date, no: day + 1, items, theme: se ? { id: se.s.id, name: se.s.name, emoji: se.s.emoji } : null };
}

// ---- 오늘의 암송 말씀: 암송 말씀 220구절(개역한글)에서 날짜마다 한 구절, 절기에는 절기 구절 ----
const VERSES = (() => {
  const seen = new Set(), out = [];
  for (const b of BANK) {
    if (b.book !== '암송 말씀') continue;
    const m = /「(.+)」/.exec(b.qk || b.q); if (!m) continue;
    const ref = String(b.ref).replace(/\s*\(.*\)\s*$/, '').trim();
    if (seen.has(ref)) continue; seen.add(ref);
    const alt = (VERSE_TEXT.texts || {})[ref]; // 개역개정 본문이 들어 있으면 그것으로(data/verses_text.json)
    out.push({ ref, name: String(b.opts[0]), text: alt || m[1], ver: alt ? (VERSE_TEXT.version || '개역개정') : '개역한글' });
  }
  return out.sort((x, y) => hash(x.ref + 'verse') - hash(y.ref + 'verse'));
})();
const VMAP = new Map(VERSES.map(v => [v.ref, v]));
const VERSE_START = '2026-12-23';
function verseOf(date) {
  const day = Math.round((D0(date) - D0(VERSE_START)) / DAYMS);
  const se = seasonFor(date), pin = date >= SEASONS.start && (SEASONS.versePins || {})[date.slice(5)];
  let v = pin && VMAP.get(pin);
  if (!v && se && se.s.verses) { const list = se.s.verses.map(r => VMAP.get(r)).filter(Boolean); if (list.length) v = list[se.idx % list.length]; }
  if (!v) v = VERSES[((day % VERSES.length) + VERSES.length) % VERSES.length];
  return { ok: true, date, no: day + 1, ...v, theme: se ? { id: se.s.id, name: se.s.name, emoji: se.s.emoji } : null };
}

// ---- 암송 말씀 AI 음성(구글 클라우드 음성): 구절·목소리마다 한 번 만들어 D1에 저장해 두고 계속 씁니다 ----
// 비밀값 GOOGLE_TTS_KEY 가 없으면 꺼져 있고, 화면은 휴대폰 목소리로 읽습니다.
const TTS_VOICES = [
  { id: 'f1', label: '여성 1', names: ['ko-KR-Chirp3-HD-Kore', 'ko-KR-Neural2-A'] },
  { id: 'f2', label: '여성 2', names: ['ko-KR-Chirp3-HD-Aoede', 'ko-KR-Neural2-B'] },
  { id: 'm1', label: '남성 1', names: ['ko-KR-Chirp3-HD-Charon', 'ko-KR-Neural2-C'] },
  { id: 'm2', label: '남성 2', names: ['ko-KR-Chirp3-HD-Fenrir', 'ko-KR-Wavenet-D'] },
];
// 일레븐랩스: 비밀값 ELEVENLABS_API_KEY + 변수 ELEVENLABS_VOICES = "장로님=voiceId;여성=voiceId" (목소리 ID는 일레븐랩스 Voices에서 복사)
const elVoices = env => String(env.ELEVENLABS_VOICES || '').split(/[;\n]/).map(x => x.split('=').map(t => t.trim())).filter(([l, id]) => l && /^[A-Za-z0-9]{10,40}$/.test(id || '')).slice(0, 6).map(([label, id], i) => ({ id: 'e' + (i + 1), label, el: id }));
const ttsVoices = env => [...(env.ELEVENLABS_API_KEY ? elVoices(env) : []), ...(env.GOOGLE_TTS_KEY ? TTS_VOICES : [])];
const SINO = n => { const d = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구']; n = +n; if (!n) return '영'; let o = ''; for (const [v, w] of [[1000, '천'], [100, '백'], [10, '십']]) { const q = Math.floor(n / v); if (q) { o += (q > 1 ? d[q] : '') + w; n %= v; } } return o + d[n]; };
async function tts(url, env) {
  const list = ttsVoices(env), r = url.searchParams.get('r') || '', V = VMAP.get(r), voice = list.find(x => x.id === url.searchParams.get('v')) || list[0];
  if (!list.length) return json({ ok: false, error: 'off' }, 404);
  if (!V || !voice) return json({ ok: false, error: 'bad' }, 400);
  // 본문이 바뀌면(개역한글→개역개정 등) 열쇠도 바뀌어 새로 만듭니다.
  const db = env.DB, key = (voice.el ? 'el:' + voice.el : voice.id) + '|' + r + '|' + hash(V.text).toString(36);
  await db.prepare('CREATE TABLE IF NOT EXISTS tts (k TEXT PRIMARY KEY, v TEXT, audio BLOB, ts INTEGER)').run();
  const hit = await db.prepare('SELECT audio FROM tts WHERE k = ?1').bind(key).first();
  const send = buf => new Response(buf, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'public, max-age=2592000, immutable' } });
  if (hit && hit.audio) return send(new Uint8Array(hit.audio));
  const text = V.name.replace(/\d+/g, SINO) + '. ' + V.text;
  if (voice.el) {
    const res = await fetch((env.TTS_TEST_URL || 'https://api.elevenlabs.io/v1/text-to-speech/' + voice.el) + '?output_format=mp3_44100_64', {
      method: 'POST', headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: env.ELEVENLABS_MODEL || 'eleven_multilingual_v2', voice_settings: { stability: 0.6, similarity_boost: 0.8 } }),
    });
    if (!res.ok) return json({ ok: false, error: 'el ' + res.status }, 502);
    const bin = new Uint8Array(await res.arrayBuffer());
    await db.prepare('INSERT OR REPLACE INTO tts (k, v, audio, ts) VALUES (?1, ?2, ?3, ?4)').bind(key, 'el:' + voice.el, bin, Date.now()).run();
    return send(bin);
  }
  if (!env.GOOGLE_TTS_KEY) return json({ ok: false, error: 'off' }, 404);
  for (const name of voice.names) {
    const res = await fetch((env.TTS_TEST_URL || 'https://texttospeech.googleapis.com/v1/text:synthesize') + '?key=' + encodeURIComponent(env.GOOGLE_TTS_KEY), {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: { text }, voice: { languageCode: 'ko-KR', name }, audioConfig: { audioEncoding: 'MP3' } }),
    });
    if (!res.ok) continue;
    const j = await res.json(); if (!j.audioContent) continue;
    const bin = Uint8Array.from(atob(j.audioContent), c => c.charCodeAt(0));
    await db.prepare('INSERT OR REPLACE INTO tts (k, v, audio, ts) VALUES (?1, ?2, ?3, ?4)').bind(key, name, bin, Date.now()).run();
    return send(bin);
  }
  return json({ ok: false, error: 'tts' }, 502);
}

// ---- 외우고 싶은 말씀 추천: 구독자가 추천한 말씀을 모아, 많이 추천된 말씀을 정기적으로 암송 말씀에 더합니다 ----
const CHAPS = { 창세기: 50, 출애굽기: 40, 레위기: 27, 민수기: 36, 신명기: 34, 여호수아: 24, 사사기: 21, 룻기: 4, 사무엘상: 31, 사무엘하: 24, 열왕기상: 22, 열왕기하: 25, 역대상: 29, 역대하: 36, 에스라: 10, 느헤미야: 13, 에스더: 10, 욥기: 42, 시편: 150, 잠언: 31, 전도서: 12, 아가: 8, 이사야: 66, 예레미야: 52, 예레미야애가: 5, 에스겔: 48, 다니엘: 12, 호세아: 14, 요엘: 3, 아모스: 9, 오바댜: 1, 요나: 4, 미가: 7, 나훔: 3, 하박국: 3, 스바냐: 3, 학개: 2, 스가랴: 14, 말라기: 4, 마태복음: 28, 마가복음: 16, 누가복음: 24, 요한복음: 21, 사도행전: 28, 로마서: 16, 고린도전서: 16, 고린도후서: 13, 갈라디아서: 6, 에베소서: 6, 빌립보서: 4, 골로새서: 4, 데살로니가전서: 5, 데살로니가후서: 3, 디모데전서: 6, 디모데후서: 4, 디도서: 3, 빌레몬서: 1, 히브리서: 13, 야고보서: 5, 베드로전서: 5, 베드로후서: 3, 요한일서: 5, 요한이서: 1, 요한삼서: 1, 유다서: 1, 요한계시록: 22 };
const ABBR = (() => { const o = {}; for (const full of Object.keys(CHAPS)) { const code = BOOKS_CODE[full]; const ab = Object.keys(BOOKS_CODE).filter(k => BOOKS_CODE[k] === code && k !== full).sort((a, b) => a.length - b.length)[0]; o[full] = ab || full; } return o; })();
async function verseReq(req, url, env) {
  const db = env.DB;
  await db.prepare('CREATE TABLE IF NOT EXISTS verse_req (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, dev TEXT, ref TEXT, name TEXT, note TEXT, UNIQUE (dev, ref))').run();
  if (url.pathname === '/api/verse/reqs') { // 관리자: 추천 많은 순
    const k = (url.searchParams.get('key') || '').trim();
    if (!env.ADMIN_KEY || k !== String(env.ADMIN_KEY).trim()) return json({ ok: false, error: 'key' }, 403);
    const rows = (await db.prepare("SELECT ref, MAX(name) name, COUNT(*) n, MAX(ts) last, GROUP_CONCAT(CASE WHEN note <> '' THEN note END, ' / ') notes FROM verse_req GROUP BY ref ORDER BY n DESC, last DESC LIMIT 60").all()).results;
    const tot = await db.prepare('SELECT COUNT(*) n, COUNT(DISTINCT dev) p FROM verse_req').first();
    return json({ ok: true, total: tot.n, people: tot.p, items: rows.map(r => ({ ...r, notes: String(r.notes || '').slice(0, 300), inList: VMAP.has(r.ref.split('-')[0]) })) });
  }
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  let b = {}; try { b = await req.json(); } catch (_) {}
  const dev = String(b.dev || '').slice(0, 40), book = String(b.book || ''), ch = +b.ch, vs = +b.vs, vs2 = +b.vs2 || 0;
  if (!/^d[0-9a-z]{6,}$/.test(dev) || !CHAPS[book] || !(ch >= 1 && ch <= CHAPS[book]) || !(vs >= 1 && vs <= 176) || (vs2 && !(vs2 > vs && vs2 <= vs + 10)))
    return json({ ok: false, error: 'bad' }, 400);
  const today = await db.prepare('SELECT COUNT(*) n FROM verse_req WHERE dev = ?1 AND ts > ?2').bind(dev, Date.now() - 86400000).first();
  if (today && today.n >= 10) return json({ ok: false, error: 'many' }, 429);
  const ref = ABBR[book] + ' ' + ch + ':' + vs + (vs2 ? '-' + vs2 : ''), name = book + ' ' + ch + (book === '시편' ? '편 ' : '장 ') + vs + (vs2 ? '~' + vs2 : '') + '절';
  const note = String(b.note || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const ins = await db.prepare('INSERT OR IGNORE INTO verse_req (ts, dev, ref, name, note) VALUES (?1, ?2, ?3, ?4, ?5)').bind(Date.now(), dev, ref, name, note).run();
  const c = await db.prepare('SELECT COUNT(*) n FROM verse_req WHERE ref = ?1').bind(ref).first();
  return json({ ok: true, ref, name, count: c ? c.n : 1, again: !(ins.meta && ins.meta.changes), inList: VMAP.has(ref) });
}

// ---- 실시간 대회: 출제 범위·난이도에 맞춰 문제를 뽑습니다 ----
const OT = ['창세기', '출애굽기', '레위기', '민수기', '신명기', '여호수아', '사사기', '룻기', '사무엘상', '사무엘하', '열왕기상', '열왕기하', '역대상', '역대하', '에스라', '느헤미야', '에스더', '욥기', '시편', '잠언', '전도서', '아가', '이사야', '예레미야', '예레미야애가', '에스겔', '다니엘', '호세아', '요엘', '아모스', '오바댜', '요나', '미가', '나훔', '하박국', '스바냐', '학개', '스가랴', '말라기'];
const NT = ['마태복음', '마가복음', '누가복음', '요한복음', '사도행전', '로마서', '고린도전서', '고린도후서', '갈라디아서', '에베소서', '빌립보서', '골로새서', '데살로니가전서', '데살로니가후서', '디모데전서', '디모데후서', '디도서', '빌레몬서', '히브리서', '야고보서', '베드로전서', '베드로후서', '요한일서', '요한이서', '요한삼서', '유다서', '요한계시록'];
const LV = { all: [1, 2, 3, 4, 5], easy: [1, 2], mid: [2, 3, 4], hard: [4, 5] };
const LIVE_POOL = BANK.filter(b => b.book !== '암송 말씀' && b.dom !== '말씀');
const inScope = (b, scope, book) => Array.isArray(book) ? book.includes(b.book) : scope === 'ot' ? OT.includes(b.book) : scope === 'nt' ? NT.includes(b.book) : scope === 'book' ? b.book === book : true;
const liveInfo = () => {
  const cnt = {}; for (const b of LIVE_POOL) cnt[b.book] = (cnt[b.book] || 0) + 1;
  return { ok: true, ot: OT.map(k => [k, cnt[k] || 0]).filter(x => x[1]), nt: NT.map(k => [k, cnt[k] || 0]).filter(x => x[1]) };
};
function livePick(scope, book, level, n) {
  const base = LIVE_POOL.filter(b => inScope(b, scope, book)), lv = LV[level] || LV.all;
  let pool = shuffle(base.filter(b => lv.includes(b.lv))), extra = shuffle(base.filter(b => !lv.includes(b.lv)));
  // 범위가 좁아 문제가 모자라면 다른 난이도에서 채웁니다(쉬운 쪽 우선).
  extra.sort((a, b) => Math.abs(a.lv - lv[0]) - Math.abs(b.lv - lv[0]));
  const out = [], keys = new Set();
  for (const b of pool.concat(extra)) { if (out.length >= n) break; const k = vkey(b); if (keys.has(k)) continue; keys.add(k); out.push(b); }
  if (level !== 'hard') out.sort((a, b) => a.lv - b.lv); // 쉬운 문제부터
  return out.map(b => { const o = shuffle(b.opts.map((t, i) => [t, i])); return { q: b.q, opts: o.map(x => x[0]), ans: o.findIndex(x => x[1] === 0), ref: b.ref, lv: b.lv }; });
}

async function api(req, url, env) {
  const p = url.pathname;
  if (p === '/api/react') { // 반응 수: 🙏 아멘·❤️ 하트·외웠어요(기기당 1번, 다시 누르면 취소) + 공유 횟수
    // k 예: v:<말씀코드>(오늘의 말씀·암송), med:<날짜>(말씀묵상), basics:<부>(성경상식)
    await env.DB.batch([
      env.DB.prepare('CREATE TABLE IF NOT EXISTS react (k TEXT, kind TEXT, dev TEXT, ts INTEGER, PRIMARY KEY (k, kind, dev))'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS shares (k TEXT PRIMARY KEY, n INTEGER)'),
    ]);
    let k = url.searchParams.get('k') || '', dev = url.searchParams.get('dev') || '', b = null;
    if (req.method === 'POST') { try { b = await req.json(); } catch (_) { b = {}; } k = String(b.k || ''); dev = String(b.dev || ''); }
    if (!/^(v|med|basics):[가-힣A-Za-z0-9_.: -]{1,40}$/.test(k)) return json({ ok: false, error: 'k' }, 400);
    dev = dev.replace(/[^a-z0-9]/gi, '').slice(0, 40);
    if (b) {
      const kind = String(b.kind || '');
      if (kind === 'share') await env.DB.prepare('INSERT INTO shares (k, n) VALUES (?1, 1) ON CONFLICT(k) DO UPDATE SET n = MIN(n + 1, 100000000)').bind(k).run();
      else if (['amen', 'heart', 'learn'].includes(kind) && dev) {
        if (b.on) await env.DB.prepare('INSERT OR IGNORE INTO react (k, kind, dev, ts) VALUES (?1, ?2, ?3, ?4)').bind(k, kind, dev, Date.now()).run();
        else await env.DB.prepare('DELETE FROM react WHERE k = ?1 AND kind = ?2 AND dev = ?3').bind(k, kind, dev).run();
      } else return json({ ok: false, error: 'kind' }, 400);
    }
    const [r, sh] = await env.DB.batch([
      env.DB.prepare('SELECT kind, COUNT(*) n, MAX(CASE WHEN dev = ?2 THEN 1 ELSE 0 END) me FROM react WHERE k = ?1 GROUP BY kind').bind(k, dev),
      env.DB.prepare('SELECT n FROM shares WHERE k = ?1').bind(k),
    ]);
    const out = { ok: true, k, amen: 0, heart: 0, learn: 0, share: (sh.results[0] || {}).n || 0, me: {} };
    for (const x of r.results) { out[x.kind] = x.n; out.me[x.kind] = !!x.me; }
    return json(out);
  }
  if (p === '/api/meditate/amen') { // 말씀묵상 참여(아멘) 수: GET ?d=&dev=, POST {d, dev} 누르기/취소
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS amen (d TEXT, dev TEXT, ts INTEGER, PRIMARY KEY (d, dev))').run();
    let d = url.searchParams.get('d') || '', dev = url.searchParams.get('dev') || '', on = null;
    if (req.method === 'POST') { let b = {}; try { b = await req.json(); } catch (_) {} d = String(b.d || ''); dev = String(b.dev || ''); on = !!b.on; }
    d = /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= kstDate() ? d : ''; dev = dev.replace(/[^a-z0-9]/gi, '').slice(0, 40);
    if (!d) return json({ ok: false, error: 'date' }, 400);
    if (on !== null && dev) {
      if (on) await env.DB.prepare('INSERT OR IGNORE INTO amen (d, dev, ts) VALUES (?1, ?2, ?3)').bind(d, dev, Date.now()).run();
      else await env.DB.prepare('DELETE FROM amen WHERE d = ?1 AND dev = ?2').bind(d, dev).run();
    }
    const c = await env.DB.prepare('SELECT COUNT(*) n, MAX(CASE WHEN dev = ?2 THEN 1 ELSE 0 END) me FROM amen WHERE d = ?1').bind(d, dev).first();
    return json({ ok: true, d, n: c ? c.n : 0, me: !!(c && c.me) });
  }
  if (p === '/api/meditate/plan') { // 말씀묵상 본문 일정(장절만): GET 누구나, POST 관리자
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)').run();
    const row = await env.DB.prepare("SELECT v FROM kv WHERE k = 'medplan'").first();
    let plan = {}; try { plan = JSON.parse(row ? row.v : '{}') || {}; } catch (_) {}
    if (req.method === 'POST') {
      const k = (url.searchParams.get('key') || '').trim();
      if (!env.ADMIN_KEY || k !== String(env.ADMIN_KEY).trim()) return json({ ok: false, error: 'key' }, 403);
      const txt = (await req.text()).slice(0, 20000), y0 = +kstDate().slice(0, 4); let n = 0;
      for (const ln of txt.split(/\r?\n/)) {
        const m = ln.trim().match(/^(?:(\d{4})[-./])?(\d{1,2})[-./](\d{1,2})\.?\s+(.{2,60})$/); if (!m) continue;
        const y = m[1] ? +m[1] : (+m[2] < +kstDate().slice(5, 7) - 6 ? y0 + 1 : y0);
        const d = y + '-' + String(+m[2]).padStart(2, '0') + '-' + String(+m[3]).padStart(2, '0');
        const ref = m[4].trim(); if (ref === '-' || ref === '삭제') delete plan[d]; else plan[d] = ref; n++;
      }
      await env.DB.prepare("INSERT INTO kv (k, v) VALUES ('medplan', ?1) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(plan)).run();
      return json({ ok: true, saved: n, plan });
    }
    return json({ ok: true, plan });
  }
  if (p === '/api/calib') { // 관리자: 난이도 보정 — GET 자료(풀이 기록), POST 저장
    const k = (url.searchParams.get('key') || '').trim();
    if (!env.ADMIN_KEY || k !== String(env.ADMIN_KEY).trim()) return json({ ok: false, error: 'key' }, 403);
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)').run();
    if (req.method === 'POST') {
      let o = {}; try { o = await req.json(); } catch (_) {}
      const b = {}; for (const [id, v] of Object.entries(o.b || {})) if (BYID.has(id) && Number.isFinite(+v)) b[id] = Math.max(-4, Math.min(4, Math.round(+v * 100) / 100));
      const meta = { at: Date.now(), runs: +o.runs || 0, resp: +o.resp || 0, items: Object.keys(b).length };
      await env.DB.prepare("INSERT INTO kv (k, v) VALUES ('calib', ?1) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify({ ...meta, b })).run();
      CAL_AT = 0;
      return json({ ok: true, ...meta });
    }
    const rows = (await env.DB.prepare('SELECT mode, official, score, r FROM runs ORDER BY ts DESC LIMIT 20000').all()).results;
    const lv = {}, runs = [];
    for (const x of rows) { let r = []; try { r = JSON.parse(x.r); } catch (_) {} r = r.filter(a => Array.isArray(a) && BYID.has(a[0])); if (!r.length) continue;
      for (const [id] of r) lv[id] = BYID.get(id).lv; runs.push([x.mode, x.official ? 1 : 0, x.score, r.map(a => [a[0], a[1] ? 1 : 0])]); }
    const cur = await env.DB.prepare("SELECT v FROM kv WHERE k = 'calib'").first();
    let meta = null; try { const o = cur && JSON.parse(cur.v); if (o) meta = { at: o.at, runs: o.runs, resp: o.resp, items: o.items }; } catch (_) {}
    return json({ ok: true, runs, lv, current: meta });
  }
  if (p === '/api/verse/req' || p === '/api/verse/reqs') return verseReq(req, url, env);
  if (p === '/api/tts/info') { const l = ttsVoices(env); return json({ ok: true, enabled: l.length > 0, voices: l.map(({ id, label }) => ({ id, label })) }); }
  if (p === '/api/tts') return tts(url, env);
  if (p === '/api/tts/status') { // 관리자: 목소리별로 몇 구절이 만들어져 있는지
    const k = (url.searchParams.get('key') || '').trim();
    if (!env.ADMIN_KEY || k !== String(env.ADMIN_KEY).trim()) return json({ ok: false, error: 'key' }, 403);
    const l = ttsVoices(env), out = [];
    try { await env.DB.prepare('CREATE TABLE IF NOT EXISTS tts (k TEXT PRIMARY KEY, v TEXT, audio BLOB, ts INTEGER)').run(); } catch (_) {}
    const want = new Set(VERSES.map(x => x.ref + '|' + hash(x.text).toString(36)));
    for (const v of l) { const pre = (v.el ? 'el:' + v.el : v.id) + '|'; const rs = await env.DB.prepare('SELECT k FROM tts WHERE k LIKE ?1').bind(pre + '%').all(); out.push({ id: v.id, label: v.label, done: rs.results.filter(x => want.has(x.k.slice(pre.length))).length }); }
    return json({ ok: true, total: VERSES.length, refs: VERSES.map(v => v.ref), voices: out });
  }
  if (p === '/api/verse') { // ?r=장절(공유 링크) 또는 ?date=오늘 이전 날짜
    const r = url.searchParams.get('r'), d = url.searchParams.get('date'), today = kstDate();
    if (r && VMAP.has(r)) { const v = verseOf(today); const x = VMAP.get(r); return json(x.ref === v.ref ? v : { ok: true, date: today, shared: true, ...x, theme: null }); }
    return json(verseOf(/^\d{4}-\d{2}-\d{2}$/.test(d || '') && d <= today ? d : today));
  }
  if (p === '/api/daily') { // ?date=YYYY-MM-DD 는 오늘 이전 날짜만(확인용)
    const q = url.searchParams.get('date'), t = kstDate();
    return json({ ok: true, ...daily(q && /^\d{4}-\d{2}-\d{2}$/.test(q) && q <= t ? q : t) });
  }
  if (p === '/api/meta') return json({ ok: true, total: BANK.length, fixedN: FIXED.length, books: BOOKS });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  let b; try { b = await req.json(); } catch (_) { return json({ ok: false, error: 'bad_request' }, 400); }
  if (p === '/api/set') {
    if (b.mode === 'beg') await loadHard(env);
    await loadCal(env);
    const items = drawSet(String(b.mode || ''), String(b.book || '').slice(0, 30), seenOf(ids(b.seen, 3000)), Array.isArray(b.domOrder) ? b.domOrder.map(String) : []);
    return items ? json({ ok: true, items: items.map(pub) }) : json({ ok: false, error: 'mode' }, 400);
  }
  if (p === '/api/next') {
    await loadCal(env);
    const t = Math.max(-4, Math.min(4, Number(b.target) || 0));
    const it = pickNext(ids(b.used, 60), seenOf(ids(b.seen, 3000)), t, DOMS.includes(b.dom) ? b.dom : DOMS[0]);
    return json({ ok: true, item: it ? pub(it) : null });
  }
  if (p === '/api/items') { // 관리자 통계·검토용: 한 번에 60문항까지
    return json({ ok: true, items: [...ids(b.ids, 60)].map(id => BYID.get(id)).filter(Boolean).map(pub) });
  }
  return json({ ok: false, error: 'not_found' }, 404);
}

// ---- 대표 주소 www.biblehub.co.kr 로 이전 ----
// biblehub.co.kr → www 로 바로 이동(301).
// bq.biblehub.co.kr: 처음 오는 휴대폰·PC는 이 주소에 저장된 기록(BQ 기록, 묵상 연속일 등)을
// 주소 뒤 # 부분에 담아 www 로 넘깁니다(# 부분은 서버로 전송되지 않음). 한 번 넘어간 뒤와
// 검색 로봇·미리보기 수집기는 바로 301 이동. 옛 화면이 부르는 /api/ 는 그대로 처리합니다.
const NEW_ORIGIN = 'https://www.biblehub.co.kr';
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|kakaotalk-scrap|Threads|Twitterbot|Yeti|Daum|preview/i;
function oldHost(req, url) {
  const host = url.hostname;
  if (host !== 'bq.biblehub.co.kr' && host !== 'biblehub.co.kr') return null;
  if (url.pathname.startsWith('/api/') || url.pathname === '/googlef11515b2e5eae057.html') return null;
  // 새 주소 화면이 숨은 창으로 불러 옛 주소의 기록을 받아 가는 곳(바이블허브 새 주소에만 전달)
  if (url.pathname === '/_bhmig' && host === 'bq.biblehub.co.kr') {
    const page = '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><script>(function(){var s={};try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);s[k]=localStorage.getItem(k)}}catch(e){}'
      + 'document.cookie="bhmv=1;max-age=31536000;path=/;secure;samesite=lax";'
      + 'if(parent!==window)parent.postMessage({bhmig:1,s:s},"https://www.biblehub.co.kr")})()</script>';
    return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  }
  // ?move=1 : 이미 한 번 넘어갔더라도 옛 주소의 기록을 다시 옮겨 줌
  const force = url.searchParams.has('move'); if (force) url.searchParams.delete('move');
  const to = NEW_ORIGIN + url.pathname + url.search;
  const go = () => new Response(null, { status: 301, headers: { Location: to, 'Cache-Control': 'no-store' } });
  if (host === 'biblehub.co.kr' || req.method !== 'GET') return go();
  const ua = req.headers.get('user-agent') || '';
  // 화면 이동인지: 앱용 서비스 워커를 거치면 sec-fetch-dest 가 document 가 아닐 수 있어 넓게 봅니다.
  const dest = req.headers.get('sec-fetch-dest') || '';
  const nav = (req.headers.get('accept') || '').includes('text/html') && ['', 'document', 'empty', 'iframe'].includes(dest);
  if (BOT.test(ua)) return go();
  if (!force && (!nav || /(^|;\s*)bhmv=1/.test(req.headers.get('cookie') || ''))) return go();
  const html = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="robots" content="noindex">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>바이블허브 새 주소로 이동 중</title>'
    + '<noscript><meta http-equiv="refresh" content="0;url=' + to.replace(/"/g, '&quot;') + '"></noscript></head>'
    + '<body style="font-family:sans-serif;text-align:center;padding:40px;color:#555">바이블허브가 새 주소 <b>www.biblehub.co.kr</b> 로 옮겼어요. 잠시만요…'
    + '<script>(function(){var to=' + JSON.stringify(to) + ',s={},n=0;try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);s[k]=localStorage.getItem(k);n++}}catch(e){}'
    + 'document.cookie="bhmv=1;max-age=31536000;path=/;secure;samesite=lax";'
    + 'var h=location.hash||"";if(!n){location.replace(to+h);return}'
    + 'var b=btoa(unescape(encodeURIComponent(JSON.stringify({s:s,h:h})))).replace(/\\+/g,"-").replace(/\\//g,"_").replace(/=+$/,"");'
    + 'location.replace(to+"#bhmv="+b)})()</script></body></html>';
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

export default {
  // 매일 07:00(한국 시간) 스레드에 오늘의 성경퀴즈 1문제 게시
  async scheduled(ev, env, ctx) {
    if (env.THREADS_TOKEN) ctx.waitUntil(postDaily(env, daily, kstDate()));
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const moved = oldHost(req, url); if (moved) return moved;
    if (url.pathname === '/api/store') return store(req, url, env, ctx);
    // 구글 서치콘솔 소유 확인 파일 (정적 파일로 두면 .html 주소가 다른 주소로 넘어가서 여기서 직접 응답)
    if (url.pathname === '/googlef11515b2e5eae057.html') return new Response('google-site-verification: googlef11515b2e5eae057.html', { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (url.pathname === '/api/threads') return threadsAdmin(req, url, env, daily, kstDate);
    if (url.pathname.startsWith('/api/live/')) return live(req, url, env, { info: liveInfo, pick: livePick });
    if (url.pathname.startsWith('/api/')) return api(req, url, env);
    // 오늘의 암송 말씀: verse.html에 그 구절의 카톡 미리보기(og)를 넣어 줍니다.
    // 시험용 주소였던 /new 는 새 첫 화면으로
    // 관리자 화면: 퀴즈 화면 파일을 그대로 쓰되 관리자 부분만 보임(검색 제외)
    if (url.pathname === '/admin' || url.pathname === '/admin/') {
      const r = await env.ASSETS.fetch(new Request(url.origin + '/quiz', req));
      const h = new Headers(r.headers); h.set('X-Robots-Tag', 'noindex'); h.set('Cache-Control', 'no-store');
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (url.pathname === '/new' || url.pathname === '/new/') return Response.redirect(url.origin + '/' + url.search, 301);
    if (url.pathname === '/verse' || url.pathname === '/verse/') {
      const page = await env.ASSETS.fetch(new Request(url.origin + '/verse', req));
      let html = await page.text();
      const r = url.searchParams.get('r'), v = r && VMAP.has(r) ? { ...VMAP.get(r), theme: null } : verseOf(kstDate());
      const e = t => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const meta = (k, val) => { html = html.replace(new RegExp('(<meta property="' + k + '" content=")[^"]*(")'), '$1' + e(val) + '$2'); };
      meta('og:title', '📜 오늘의 암송 말씀 · ' + v.name);
      meta('og:description', v.text.length > 60 ? v.text.slice(0, 58) + '…' : v.text);
      meta('og:url', url.origin + '/verse?r=' + encodeURIComponent(v.ref));
      html = html.replace(/<title>[^<]*<\/title>/, '<title>' + e(v.name) + ' · 오늘의 암송 말씀 · 바이블허브</title>');
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
    }
    // 오늘의 성경퀴즈 전용 링크: 같은 화면을 주되, 카톡 미리보기(og)만 오늘의 성경퀴즈용으로 바꿉니다.
    if (url.pathname === '/today' || url.pathname === '/today/') {
      const page = await env.ASSETS.fetch(new Request(url.origin + '/quiz', req));
      let html = await page.text();
      const d = (url.searchParams.get('d') || '').replace(/[^0-9]/g, '');
      const label = /^\d{4}$/.test(d) ? ' · ' + (+d.slice(0, 2)) + '월 ' + (+d.slice(2)) + '일' : '';
      const meta = (k, v) => { html = html.replace(new RegExp('(<meta property="' + k + '" content=")[^"]*(")'), '$1' + v + '$2'); };
      meta('og:title', '오늘의 성경퀴즈' + label);
      meta('og:description', '매일 모두에게 같은 3문제, 하루 한 번! 해설과 함께 말씀을 배워요.');
      meta('og:url', url.origin + '/today' + (d ? '?d=' + d : ''));
      meta('og:image', url.origin + '/og-today.png?v=6');
      meta('og:image:height', '600');
      html = html.replace(/<title>[^<]*<\/title>/, '<title>오늘의 성경퀴즈' + label + ' · 바이블허브</title>');
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
    }
    return env.ASSETS.fetch(req);
  },
};
