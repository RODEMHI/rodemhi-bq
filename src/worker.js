// 성경 퀴즈 서버(Cloudflare Worker)
// 문제은행(data/questions.json)은 서버 안에만 두고, 시험 한 번에 필요한 문제만 내줍니다.
// 그 밖의 요청(화면, 이미지)은 site 폴더의 파일을 그대로 보냅니다.
import RAW from '../data/questions.json';

const hash = s => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return h; };
const DOMS = ['구약', '신약', '인물', '말씀', '교리'], TRIV = 0.15;
const CORE = ['하나님은 어떤 분이신가', '예수님은 누구신가', '하나님이 내게 바라시는 것', '사도신경', '주기도문', '십계명', '기본 교리', '꼭 알아야 할 성경의 숫자'];
const MODES = {
  beg: { mix: { 1: 12, 2: 8 } },
  mid: { mix: { 2: 8, 3: 9, 4: 3 } },
  adv: { mix: { 4: 12, 5: 8 }, triv: 0.35 },
  study: { n: 20 },
};

const BANK = (RAW.items || []).filter(x => Array.isArray(x) && [1, 2, 3, 4, 5].includes(x[0]) && typeof x[2] === 'string' && Array.isArray(x[3]) && x[3].length === 4)
  .map(([lv, dom, q, opts, ref, book, t]) => ({ id: 'q' + hash(q).toString(36), lv, dom: dom === '지리·역사' ? '구약' : dom, triv: t === 1, ess: t === 2, q, opts: opts.map(String), ref: String(ref || ''), book: String(book || '') }));
const BYID = new Map(BANK.map(b => [b.id, b]));
const isCore = b => b.ess || CORE.includes(b.book);
const FIXED = [1, 2, 3, 4, 5].flatMap(lv => {
  const pool = BANK.filter(b => b.lv === lv && !b.triv).sort((a, b) => hash(a.id + 'f') - hash(b.id + 'f'));
  const out = []; let d = 0;
  while (out.length < 4 && pool.length) { const k = pool.findIndex(b => b.dom === DOMS[d % 5]); out.push(pool.splice(k < 0 ? 0 : k, 1)[0]); d++; }
  return out;
});
const BOOKS = (() => { const m = new Map(); for (const b of BANK) if (b.book) m.set(b.book, (m.get(b.book) || 0) + 1); return [...m]; })();

const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pub = b => ({ id: b.id, lv: b.lv, dom: b.dom, q: b.q, opts: b.opts, ref: b.ref, book: b.book });
const ids = (v, max) => new Set((Array.isArray(v) ? v : []).slice(0, max).map(x => String(x).slice(0, 16)));
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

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
  const take = (pool, n) => { let c = 0; while (c < n && pool.length) { const k = pool.findIndex(b => b.dom === domOrder[d % 5]); out.push(pool.splice(k < 0 ? 0 : k, 1)[0]); d++; c++; } return c; };
  const draw = (cand, n) => {
    if (key === 'study') return take(order(cand), n);
    const t = Math.floor(n * (M.triv ?? TRIV) + Math.random()), core = order(cand.filter(b => !b.triv)), tri = order(cand.filter(b => b.triv));
    const got = take(core, n - t); take(tri, n - got);
  };
  if (M.mix) Object.entries(M.mix).forEach(([lv, n]) => draw(BANK.filter(b => b.lv === +lv), n));
  else draw(BANK.filter(b => !book || b.book === book), M.n);
  return out.sort((a, b) => a.lv - b.lv);
}

// 종합(적응형): 다음 한 문제
function pickNext(used, seen, target, dom) {
  let pool = BANK.filter(b => !used.has(b.id)); const inDom = pool.filter(b => b.dom === dom); if (inDom.length) pool = inDom;
  let best = null, bd = Infinity;
  for (const b of pool) {
    const d = Math.abs(b.lv - 3 - target) + Math.random() * 0.4 + (seen.has(b.id) ? 0.8 : 0) + (b.triv ? 1.2 : 0) - (isCore(b) && !seen.has(b.id) ? 0.4 : 0);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

async function api(req, url) {
  const p = url.pathname;
  if (p === '/api/meta') return json({ ok: true, total: BANK.length, fixedN: FIXED.length, books: BOOKS });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  let b; try { b = await req.json(); } catch (_) { return json({ ok: false, error: 'bad_request' }, 400); }
  if (p === '/api/set') {
    const items = drawSet(String(b.mode || ''), String(b.book || '').slice(0, 30), ids(b.seen, 800), Array.isArray(b.domOrder) ? b.domOrder.map(String) : []);
    return items ? json({ ok: true, items: items.map(pub) }) : json({ ok: false, error: 'mode' }, 400);
  }
  if (p === '/api/next') {
    const t = Math.max(-4, Math.min(4, Number(b.target) || 0));
    const it = pickNext(ids(b.used, 60), ids(b.seen, 800), t, DOMS.includes(b.dom) ? b.dom : DOMS[0]);
    return json({ ok: true, item: it ? pub(it) : null });
  }
  if (p === '/api/items') { // 관리자 통계·검토용: 한 번에 60문항까지
    return json({ ok: true, items: [...ids(b.ids, 60)].map(id => BYID.get(id)).filter(Boolean).map(pub) });
  }
  return json({ ok: false, error: 'not_found' }, 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) return api(req, url);
    return env.ASSETS.fetch(req);
  },
};
