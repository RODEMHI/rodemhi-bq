// 스레드(@biblehubro) 자동 게시: 매일 아침 오늘의 성경퀴즈 '쉬움' 문제 1개를 올리고, 첫 댓글로 사이트 링크를 답니다.
// 필요한 비밀값(Cloudflare → Settings → Variables and Secrets):
//   THREADS_TOKEN       스레드 액세스 토큰 (처음 한 번 넣으면, 이후 갱신한 토큰은 D1에 저장해 씁니다)
//   THREADS_APP_SECRET  (선택) 짧은 토큰(1시간짜리)을 넣었을 때 60일 토큰으로 바꾸는 데 씁니다
// 관리자 확인: /api/threads?key=관리자키&action=preview | status | post
const API = 'https://graph.threads.net';
const SITE = 'https://www.biblehub.co.kr';
const NUM = ['①', '②', '③', '④'];

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const kv = async (db, k, v) => {
  await db.prepare('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)').run();
  if (v === undefined) return (await db.prepare('SELECT v FROM kv WHERE k = ?1').bind(k).first())?.v ?? null;
  await db.prepare('INSERT INTO kv (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?2').bind(k, String(v)).run();
};
const call = async (path, params, method = 'POST') => {
  const u = new URL(API + path);
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u, { method });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status);
  return j;
};

// 섞인 보기 순서는 날짜마다 고정(같은 날 다시 만들어도 같은 글)
function shuffled(opts, seed) {
  const a = opts.map((t, i) => [t, i]); let s = seed >>> 0 || 1;
  for (let i = a.length - 1; i > 0; i--) { s = (s * 1103515245 + 12345) >>> 0; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a.map(x => x[0]);
}

export function composePost(d) {
  const it = d.items[0], [y, m, dd] = d.date.split('-').map(Number);
  const opts = shuffled(it.opts, y * 10000 + m * 100 + dd);
  const head = d.theme ? `${d.theme.emoji} ${d.theme.name} · 오늘의 성경퀴즈 (${m}월 ${dd}일)` : `📖 오늘의 성경퀴즈 (${m}월 ${dd}일)`;
  const text = `${head}\n\n${it.q}\n\n` + opts.map((o, i) => `${NUM[i]} ${o}`).join('\n') + '\n\n정답이라고 생각하는 번호를 댓글로 남겨 주세요 👇';
  const reply = `정답과 해설, 그리고 오늘의 나머지 2문제는 여기서 풀어 보세요 🙌\n${SITE}/today?from=threads`;
  return { text: text.slice(0, 500), reply };
}

async function token(env) {
  const db = env.DB;
  let t = await kv(db, 'threads_token'), at = Number(await kv(db, 'threads_token_at')) || 0;
  // Cloudflare에 새 토큰을 넣으면(값이 바뀌면) 저장해 둔 토큰 대신 새 토큰으로 다시 시작합니다.
  const seed = env.THREADS_TOKEN ? String(env.THREADS_TOKEN).trim().slice(-12) : '';
  if (seed && seed !== (await kv(db, 'threads_seed'))) { t = null; await kv(db, 'threads_seed', seed); }
  if (!t) {
    t = String(env.THREADS_TOKEN || '').trim();
    if (!t) throw new Error('THREADS_TOKEN 비밀값이 없습니다');
    // 짧은 토큰이면 60일 토큰으로 바꿉니다(앱 시크릿이 있을 때).
    if (env.THREADS_APP_SECRET) {
      try { t = (await call('/access_token', { grant_type: 'th_exchange_token', client_secret: env.THREADS_APP_SECRET, access_token: t }, 'GET')).access_token || t; } catch (_) {}
    }
    at = Date.now(); await kv(db, 'threads_token', t); await kv(db, 'threads_token_at', at);
  }
  // 7일마다 갱신(갱신하면 다시 60일 유효)
  if (Date.now() - at > 7 * 86400000) {
    try { const j = await call('/refresh_access_token', { grant_type: 'th_refresh_token', access_token: t }, 'GET'); t = j.access_token || t; await kv(db, 'threads_token', t); await kv(db, 'threads_token_at', Date.now()); }
    catch (e) { await kv(db, 'threads_last_error', '토큰 갱신 실패: ' + e.message); }
  }
  return t;
}

async function publish(t, params) {
  const c = await call('/v1.0/me/threads', { media_type: 'TEXT', access_token: t, ...params });
  // 컨테이너가 준비될 때까지 잠깐 기다립니다.
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r, i ? 3000 : 1500));
    try { const s = await call('/v1.0/' + c.id, { fields: 'status', access_token: t }, 'GET'); if (s.status === 'FINISHED' || !s.status) break; if (s.status === 'ERROR') throw new Error('게시 준비 실패'); } catch (e) { if (i === 5) throw e; }
  }
  return (await call('/v1.0/me/threads_publish', { creation_id: c.id, access_token: t })).id;
}

export async function postDaily(env, daily, date, force = false) {
  const db = env.DB;
  if (!force && (await kv(db, 'threads_last_date')) === date) return { ok: true, skipped: '이미 올림', date };
  try {
    const t = await token(env), p = composePost(daily(date));
    const id = await publish(t, { text: p.text });
    let rid = null;
    try { rid = await publish(t, { text: p.reply, reply_to_id: id }); } catch (e) { await kv(db, 'threads_last_error', '링크 댓글 실패: ' + e.message); }
    await kv(db, 'threads_last_date', date); await kv(db, 'threads_last_id', id);
    return { ok: true, date, id, reply: rid };
  } catch (e) {
    await kv(db, 'threads_last_error', date + ' ' + e.message);
    return { ok: false, date, error: e.message };
  }
}

export async function threadsAdmin(req, url, env, daily, today) {
  const key = (url.searchParams.get('key') || '').trim();
  if (!env.ADMIN_KEY) return json({ ok: false, error: 'nokey' }, 403);
  if (key !== String(env.ADMIN_KEY).trim()) return json({ ok: false, error: 'key' }, 403);
  const a = url.searchParams.get('action') || 'preview', date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') || '') ? url.searchParams.get('date') : today();
  if (a === 'preview') return json({ ok: true, date, ...composePost(daily(date)) });
  if (a === 'status') return json({ ok: true, hasToken: !!(env.THREADS_TOKEN || await kv(env.DB, 'threads_token')), lastDate: await kv(env.DB, 'threads_last_date'), lastId: await kv(env.DB, 'threads_last_id'), lastError: await kv(env.DB, 'threads_last_error'), tokenAt: Number(await kv(env.DB, 'threads_token_at')) || null });
  if (a === 'post') return json(await postDaily(env, daily, date, url.searchParams.get('force') === '1'));
  return json({ ok: false, error: 'action' }, 400);
}
