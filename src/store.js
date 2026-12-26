// 응시 기록·순위표·오류 신고 저장소 (Cloudflare D1)
// 예전 구글 Apps Script(apps-script/Code.gs)와 같은 요청·응답 모양을 그대로 받습니다.
//   POST /api/store  {mode, ...}            응시 결과 저장
//   POST /api/store  {action:'rename', ...} 닉네임 변경
//   POST /api/store  {action:'report', ...} 문제 오류 신고
//   GET  /api/store?action=board            순위표
//   GET  /api/store?action=items&key=       관리자: 문항별 응답·정답 수
//   GET  /api/store?action=stats&key=            관리자: 참여 현황
//   GET  /api/store?action=export&what=runs|reports&key=   관리자: CSV 내려받기
// 쓰기 줄 수를 아끼려고, 응시 한 번에 runs 1줄 + devices·best·counters 몇 줄만 씁니다.

const MODES = ['beg', 'mid', 'adv', 'all', 'grp'];
const SAVE_MODES = MODES.concat(['daily']);

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, ts INTEGER, kday TEXT, dev TEXT, nick TEXT, mode TEXT, form TEXT, score INTEGER, right_n INTEGER, n INTEGER, pub INTEGER, r TEXT, src TEXT, official INTEGER)`,
  `CREATE INDEX IF NOT EXISTS runs_dev ON runs(dev, mode, kday)`,
  `CREATE INDEX IF NOT EXISTS runs_ts ON runs(ts)`,
  `CREATE TABLE IF NOT EXISTS devices (dev TEXT PRIMARY KEY, nick TEXT, first_ts INTEGER, last_ts INTEGER)`,
  `CREATE TABLE IF NOT EXISTS best (mode TEXT, dev TEXT, score INTEGER, sum INTEGER, cnt INTEGER, form TEXT, ts INTEGER, PRIMARY KEY (mode, dev))`,
  `CREATE INDEX IF NOT EXISTS best_rank ON best(mode, score DESC, ts DESC)`,
  `CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, v REAL)`,
  `CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, dev TEXT, qid TEXT, q TEXT, ans TEXT, ref TEXT, choice TEXT, why TEXT, memo TEXT, nick TEXT, done INTEGER DEFAULT 0, UNIQUE (dev, qid))`,
  `CREATE INDEX IF NOT EXISTS reports_dev ON reports(dev, ts)`,
  // 메뉴별 이용: 기기·날짜·메뉴·활동마다 한 줄(cnt = 그날 횟수)
  `CREATE TABLE IF NOT EXISTS ev (kday TEXT, p TEXT, a TEXT, x TEXT, dev TEXT, src TEXT, cnt INTEGER, PRIMARY KEY (kday, p, a, x, dev))`,
  `CREATE INDEX IF NOT EXISTS ev_p ON ev(p, a, kday)`,
];
let ready = null;
const init = db => ready || (ready = db.batch(SCHEMA.map(s => db.prepare(s))).catch(e => { ready = null; throw e; }));

const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
const text = (v, max, fb = '') => { const t = String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, max); return t || fb; };
const kday = ts => new Date(ts + 9 * 3600 * 1000).toISOString().slice(0, 10);
async function key(dev) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(dev)));
  return [...new Uint8Array(d).slice(0, 4)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const bump = (db, k, v) => db.prepare('INSERT INTO counters (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = v + ?2').bind(k, v);

async function saveRun(db, b) {
  const mode = String(b.mode);
  if (!SAVE_MODES.includes(mode)) return { ok: false, error: 'mode' };
  const r = (Array.isArray(b.r) ? b.r : []).slice(0, 60).map(x => [String(x && x[0]).replace(/[^a-z0-9]/gi, '').slice(0, 16), x && x[1] ? 1 : 0]);
  if (!r.length) return { ok: false, error: 'empty' };
  const right = r.filter(x => x[1]).length;
  let score = Math.round(Number(b.score)) || 0;
  score = mode === 'all' ? Math.max(40, Math.min(160, score)) : Math.round(right / r.length * 100);
  const ts = Date.now(), day = kday(ts);
  const dev = text(b.dev, 40, 'unknown'), nick = text(b.nick, 20, '참가자');
  const id = text(b.id, 24, '') || (ts.toString(36) + Math.random().toString(36).slice(2, 8));
  const pub = b.pub === false ? 0 : 1, form = text(b.form, 8, ''), src = text(b.from, 20, '').replace(/[^a-z0-9_-]/gi, '') || 'direct';
  // 종합은 기기별로 하루(한국 날짜) 한 번만 공식
  let official = mode === 'all' && b.official !== false;
  if (official) official = !(await db.prepare("SELECT 1 FROM runs WHERE dev = ?1 AND mode = 'all' AND kday = ?2 AND official = 1 LIMIT 1").bind(dev, day).first());
  const ins = await db.prepare('INSERT OR IGNORE INTO runs (id, ts, kday, dev, nick, mode, form, score, right_n, n, pub, r, src, official) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)')
    .bind(id, ts, day, dev, nick, mode, form, score, right, r.length, pub, JSON.stringify(r), src, mode === 'all' ? (official ? 1 : 0) : null).run();
  if (!ins.meta.changes) return { ok: true, dup: true };
  const newDev = (await db.prepare('INSERT OR IGNORE INTO devices (dev, nick, first_ts, last_ts) VALUES (?1, ?2, ?3, ?3)').bind(dev, nick, ts).run()).meta.changes;
  const st = [bump(db, 'runs', 1)];
  if (newDev) st.push(bump(db, 'people', 1));
  else st.push(db.prepare('UPDATE devices SET nick = ?2, last_ts = ?3 WHERE dev = ?1').bind(dev, nick, ts));
  if (mode === 'all' && official) {
    st.push(bump(db, 'sumAll', score), bump(db, 'nAll', 1));
    if (pub) st.push(db.prepare("INSERT INTO best (mode, dev, score, sum, cnt, form, ts) VALUES ('all', ?1, ?2, ?2, 1, 'adapt', ?3) ON CONFLICT(mode, dev) DO UPDATE SET sum = sum + ?2, cnt = cnt + 1, score = CAST(ROUND((sum + ?2) * 1.0 / (cnt + 1)) AS INTEGER), ts = ?3").bind(dev, score, ts));
  } else if (MODES.includes(mode) && mode !== 'all' && pub) {
    // 같은 점수면 더 최근 기록으로
    st.push(db.prepare('INSERT INTO best (mode, dev, score, sum, cnt, form, ts) VALUES (?1, ?2, ?3, ?3, 1, ?4, ?5) ON CONFLICT(mode, dev) DO UPDATE SET score = ?3, form = ?4, ts = ?5 WHERE ?3 >= best.score').bind(mode, dev, score, form, ts));
  }
  await db.batch(st);
  return { ok: true, official };
}

const EV_P = ['main', 'quiz', 'today', 'verse', 'live', 'basics', 'school', 'meditate'];
const EV_A = ['view', 'done', 'share', 'listen', 'host', 'join', 'study'];
async function ev(db, b) {
  const p = String(b.p), a = String(b.a);
  if (!EV_P.includes(p) || !EV_A.includes(a)) return { ok: false, error: 'ev' };
  const x = String(b.x == null ? '' : b.x).replace(/[^a-z0-9]/gi, '').slice(0, 8);
  const dev = text(b.dev, 40, ''); if (!dev) return { ok: false, error: 'dev' };
  const src = text(b.src, 20, '').replace(/[^a-z0-9_-]/gi, '') || 'direct';
  await db.prepare('INSERT INTO ev (kday, p, a, x, dev, src, cnt) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1) ON CONFLICT(kday, p, a, x, dev) DO UPDATE SET cnt = MIN(cnt + 1, 500)')
    .bind(kday(Date.now()), p, a, x, dev, src).run();
  return { ok: true };
}

async function rename(db, b) {
  const dev = text(b.dev, 40, ''), nick = text(b.nick, 20, '참가자');
  if (!dev) return { ok: false, error: 'dev' };
  const [, u] = await db.batch([
    db.prepare('UPDATE devices SET nick = ?2 WHERE dev = ?1').bind(dev, nick),
    db.prepare('UPDATE runs SET nick = ?2 WHERE dev = ?1').bind(dev, nick),
  ]);
  return { ok: true, updated: u.meta.changes };
}

async function report(db, b) {
  const qid = String(b.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 16), dev = text(b.dev, 40, 'unknown');
  if (!qid) return { ok: false, error: 'id' };
  const ts = Date.now();
  const recent = await db.prepare('SELECT COUNT(*) AS c FROM reports WHERE dev = ?1 AND ts > ?2').bind(dev, ts - 86400000).first();
  if (recent && recent.c >= 30) return { ok: false, error: 'limit' }; // 한 기기 하루 30건까지(장난 방지)
  const ins = await db.prepare('INSERT OR IGNORE INTO reports (ts, dev, qid, q, ans, ref, choice, why, memo, nick) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)')
    .bind(ts, dev, qid, text(b.q, 300), text(b.ans, 120), text(b.ref, 60), text(b.choice, 120), text(b.why, 30, '기타'), text(b.memo, 200), text(b.nick, 20)).run();
  return ins.meta.changes ? { ok: true } : { ok: true, dup: true };
}

async function board(db) {
  const cs = await db.prepare('SELECT k, v FROM counters').all();
  const c = Object.fromEntries(cs.results.map(x => [x.k, x.v]));
  const boards = {};
  for (const m of MODES) {
    const rows = await db.prepare('SELECT b.dev, b.score, b.form, d.nick FROM best b LEFT JOIN devices d ON d.dev = b.dev WHERE b.mode = ?1 ORDER BY b.score DESC, b.ts DESC LIMIT 10').bind(m).all();
    boards[m] = await Promise.all(rows.results.map(async x => ({ nick: x.nick || '참가자', score: x.score, form: x.form, k: await key(x.dev) })));
  }
  return { ok: true, people: c.people || 0, runs: c.runs || 0, avgAll: c.nAll ? c.sumAll / c.nAll : null, boards };
}

async function items(db) {
  const st = {}; let runs = 0;
  const rows = await db.prepare('SELECT r FROM runs').all();
  for (const row of rows.results) {
    runs++;
    let r = []; try { r = JSON.parse(row.r); } catch (_) {}
    for (const [id, ok] of r) { const s = st[id] || (st[id] = [id, 0, 0]); s[1]++; if (ok) s[2]++; }
  }
  return { ok: true, runs, items: Object.values(st) };
}

// 관리자 현황: 신규·재방문, 날짜별 추이, 유입 경로, 단계별 정답률
const KD = "date((first_ts / 1000) + 32400, 'unixepoch')";
async function stats(db) {
  const today = kday(Date.now()), since = Date.now() - 30 * 86400000;
  const q = (sql, ...a) => db.prepare(sql).bind(...a);
  const d7 = kday(Date.now() - 6 * 86400000), d30 = kday(Date.now() - 29 * 86400000);
  const [tot, rep, td, daily, src, first, mode, pg, pgRet, pgSrc, bsPart] = await db.batch([
    q('SELECT COUNT(*) runs, COUNT(DISTINCT dev) people, ROUND(AVG(right_n * 100.0 / n), 1) acc FROM runs'),
    q('SELECT COUNT(*) n FROM (SELECT dev FROM runs GROUP BY dev HAVING COUNT(DISTINCT kday) >= 2)'),
    q(`SELECT COUNT(*) runs, COUNT(DISTINCT r.dev) people, COUNT(DISTINCT CASE WHEN ${KD} = ?1 THEN r.dev END) new FROM runs r JOIN devices v ON v.dev = r.dev WHERE r.kday = ?1`, today),
    q(`SELECT r.kday d, COUNT(*) runs, COUNT(DISTINCT r.dev) people, COUNT(DISTINCT CASE WHEN ${KD} = r.kday THEN r.dev END) new, ROUND(AVG(r.right_n * 100.0 / r.n), 1) acc FROM runs r JOIN devices v ON v.dev = r.dev WHERE r.ts >= ?1 GROUP BY r.kday ORDER BY r.kday DESC`, since),
    q('SELECT src s, COUNT(*) runs, COUNT(DISTINCT dev) people, ROUND(AVG(right_n * 100.0 / n), 1) acc, SUM(CASE WHEN kday = ?1 THEN 1 ELSE 0 END) truns, COUNT(DISTINCT CASE WHEN kday = ?1 THEN dev END) tpeople FROM runs GROUP BY src ORDER BY people DESC, runs DESC', today),
    q('SELECT s, COUNT(*) people, SUM(CASE WHEN d = ?1 THEN 1 ELSE 0 END) today FROM (SELECT src s, kday d, ROW_NUMBER() OVER (PARTITION BY dev ORDER BY ts) rn FROM runs) WHERE rn = 1 GROUP BY s ORDER BY people DESC', today),
    q("SELECT mode m, COUNT(*) runs, COUNT(DISTINCT dev) people, SUM(CASE WHEN kday = ?1 THEN 1 ELSE 0 END) truns, COUNT(DISTINCT CASE WHEN kday = ?1 THEN dev END) tpeople, ROUND(AVG(CASE WHEN kday = ?1 THEN right_n * 100.0 / n END), 1) tacc, ROUND(AVG(CASE WHEN kday = ?1 AND mode = 'all' AND official = 1 THEN score END), 1) tbq, MAX(CASE WHEN kday = ?1 AND mode = 'all' AND official = 1 THEN score END) tbqmax, MIN(CASE WHEN kday = ?1 AND mode = 'all' AND official = 1 THEN score END) tbqmin, ROUND(MAX(CASE WHEN kday = ?1 THEN right_n * 100.0 / n END)) taccmax, ROUND(MIN(CASE WHEN kday = ?1 THEN right_n * 100.0 / n END)) taccmin, ROUND(AVG(right_n * 100.0 / n), 1) acc, ROUND(AVG(CASE WHEN mode = 'all' AND official = 1 THEN score END), 1) bq, MAX(CASE WHEN mode = 'all' AND official = 1 THEN score END) bqmax, MIN(CASE WHEN mode = 'all' AND official = 1 THEN score END) bqmin, ROUND(MAX(right_n * 100.0 / n)) accmax, ROUND(MIN(right_n * 100.0 / n)) accmin FROM runs GROUP BY mode ORDER BY runs DESC", today),
    q('SELECT p, a, COUNT(DISTINCT CASE WHEN kday = ?1 THEN dev END) td, COUNT(DISTINCT CASE WHEN kday >= ?2 THEN dev END) w, COUNT(DISTINCT CASE WHEN kday >= ?3 THEN dev END) m, COUNT(DISTINCT dev) people, SUM(cnt) n FROM ev GROUP BY p, a', today, d7, d30),
    q("SELECT p, COUNT(*) n FROM (SELECT p, dev FROM ev WHERE a = 'view' GROUP BY p, dev HAVING COUNT(DISTINCT kday) >= 2) GROUP BY p"),
    q("SELECT p, src s, COUNT(DISTINCT dev) people FROM ev WHERE a = 'view' AND kday >= ?1 GROUP BY p, src ORDER BY people DESC", d30),
    q("SELECT x, COUNT(DISTINCT dev) people, SUM(cnt) n FROM ev WHERE p = 'basics' AND a = 'done' GROUP BY x ORDER BY CAST(x AS INTEGER)"),
  ]);
  const one = r => r.results[0] || {};
  const firstBy = Object.fromEntries(first.results.map(x => [x.s, x])); 
  return {
    ok: true, today, total: { ...one(tot), returning: one(rep).n || 0 }, todayStat: one(td),
    daily: daily.results, src: src.results.map(x => ({ ...x, first: (firstBy[x.s] || {}).people || 0, tfirst: (firstBy[x.s] || {}).today || 0 })), mode: mode.results,
    pages: pg.results, pageRet: Object.fromEntries(pgRet.results.map(x => [x.p, x.n])), pageSrc: pgSrc.results, basicsParts: bsPart.results,
  };
}

// 엑셀에서 수식으로 읽히지 않게 막고, 쉼표·따옴표를 감쌉니다.
const cell = v => { let t = v == null ? '' : String(v); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
const kst = ts => new Date(ts + 9 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
async function exportCsv(db, what) {
  let head, rows;
  if (what === 'reports') {
    head = ['시각', '기기', '문제ID', '문제', '정답', '장절', '내 답', '사유', '메모', '닉네임'];
    rows = (await db.prepare('SELECT * FROM reports ORDER BY ts DESC').all()).results.map(x => [kst(x.ts), x.dev, x.qid, x.q, x.ans, x.ref, x.choice, x.why, x.memo, x.nick]);
  } else {
    head = ['시각', '응시ID', '기기', '닉네임', '단계', '방식', '점수', '정답수', '문항수', '순위공개', '유입', '공식'];
    rows = (await db.prepare('SELECT * FROM runs ORDER BY ts DESC').all()).results.map(x => [kst(x.ts), x.id, x.dev, x.nick, x.mode, x.form, x.score, x.right_n, x.n, x.pub ? 'Y' : 'N', x.src, x.official == null ? '' : x.official ? 'Y' : 'N']);
  }
  const csv = '﻿' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
  return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="bq_${what === 'reports' ? 'reports' : 'runs'}_${kday(Date.now())}.csv"`, 'cache-control': 'no-store' } });
}

export async function store(req, url, env, ctx) {
  const db = env.DB;
  if (!db) return json({ ok: false, error: 'no_db' }, 503);
  await init(db);
  if (req.method === 'POST') {
    let b; try { b = JSON.parse(await req.text()); } catch (_) { return json({ ok: false, error: 'bad_request' }, 400); }
    try {
      if (b.action === 'rename') return json(await rename(db, b));
      if (b.action === 'ev') return json(await ev(db, b));
      if (b.action === 'report') return json(await report(db, b));
      return json(await saveRun(db, b));
    } catch (e) { return json({ ok: false, error: 'db' }, 500); }
  }
  const action = url.searchParams.get('action');
  if (action === 'items' || action === 'export' || action === 'stats') {
    if (!env.ADMIN_KEY) return json({ ok: false, error: 'nokey' }, 403);
    if (String(url.searchParams.get('key') || '').trim() !== String(env.ADMIN_KEY).trim()) return json({ ok: false, error: 'key' }, 403);
    if (action === 'stats') return json(await stats(db));
    return action === 'items' ? json(await items(db)) : exportCsv(db, url.searchParams.get('what'));
  }
  // 순위표는 30초 동안 저장해 두고 씁니다(읽기 줄 수 절약).
  const cache = caches.default, ck = new Request(url.origin + '/api/store?action=board');
  const hit = await cache.match(ck);
  if (hit) return hit;
  const res = json(await board(db), 200, { 'cache-control': 'public, max-age=30' });
  ctx.waitUntil(cache.put(ck, res.clone()));
  return res;
}
