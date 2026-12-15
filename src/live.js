// 실시간 성경퀴즈 대회 (Cloudflare Durable Object + WebSocket)
//   POST /api/live/new   대회 방 만들기 → { code, token }
//   GET  /api/live/info  출제 범위(책 목록)
//   GET  /api/live/ws?code=  사회자·참가자 연결(WebSocket)
// 방 하나 = Durable Object 하나(이름 = 6자리 방 번호). 방은 8시간 뒤 저절로 지워집니다.
// 점수는 정답 개수. 같은 점수면 더 빨리 맞힌 사람이 앞(한 문제씩: 정답까지 걸린 시간 합, 전체 제한시간: 제출 시각).

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const txt = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
const rnd = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(x => (x % 36).toString(36)).join(''); };
const LIFE = 8 * 3600 * 1000, MAX_PLAYERS = 300, GRACE = 1500;

export async function live(req, url, env, bank) {
  const p = url.pathname;
  if (!env.LIVE) return json({ ok: false, error: 'no_live' }, 503);
  if (p === '/api/live/info') return json(bank.info());
  if (p === '/api/live/ws') {
    const code = String(url.searchParams.get('code') || '');
    if (!/^\d{6}$/.test(code)) return json({ ok: false, error: 'code' }, 400);
    if (req.headers.get('Upgrade') !== 'websocket') return json({ ok: false, error: 'upgrade' }, 426);
    return env.LIVE.get(env.LIVE.idFromName(code)).fetch(new Request('https://room/ws', req));
  }
  if (p === '/api/live/new' && req.method === 'POST') {
    let b; try { b = await req.json(); } catch (_) { return json({ ok: false, error: 'bad_request' }, 400); }
    const scope = ['all', 'ot', 'nt', 'book', 'books'].includes(b.scope) ? b.scope : 'all';
    const level = ['all', 'easy', 'mid', 'hard'].includes(b.level) ? b.level : 'all';
    const n = Math.max(3, Math.min(50, Math.round(+b.n) || 10));
    const book = scope === 'books' ? (Array.isArray(b.books) ? b.books : []).map(x => txt(x, 20)).filter(Boolean).slice(0, 66) : txt(b.book, 20);
    if (scope === 'books' && !book.length) return json({ ok: false, error: 'empty' }, 400);
    const qs = bank.pick(scope, book, level, n);
    if (!qs.length) return json({ ok: false, error: 'empty' }, 400);
    const teams = b.team ? (Array.isArray(b.teams) ? b.teams : []).map(t => txt(t, 16)).filter(Boolean).filter((t, i, a) => a.indexOf(t) === i).slice(0, 20) : [];
    if (b.team && teams.length < 2) return json({ ok: false, error: 'teams' }, 400);
    const cfg = {
      title: txt(b.title, 30) || '성경퀴즈 대회',
      scopeLabel: txt(b.scopeLabel, 60),
      levelLabel: txt(b.levelLabel, 10),
      mode: b.mode === 'all' ? 'all' : 'one',
      sec: Math.max(5, Math.min(120, Math.round(+b.sec) || 20)),
      min: Math.max(1, Math.min(90, Math.round(+b.min) || 10)),
      team: teams.length >= 2, teams,
    };
    const token = rnd(20);
    for (let i = 0; i < 8; i++) {
      const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      const r = await env.LIVE.get(env.LIVE.idFromName(code)).fetch('https://room/init', { method: 'POST', body: JSON.stringify({ code, token, cfg, qs }) });
      if (r.ok) return json({ ok: true, code, token, n: qs.length });
    }
    return json({ ok: false, error: 'busy' }, 503);
  }
  return json({ ok: false, error: 'not_found' }, 404);
}

export class LiveRoom {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.s = undefined;
    // 연결 유지용 ping은 방을 깨우지 않고 바로 pong으로 답합니다.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async load() { if (this.s === undefined) this.s = (await this.ctx.storage.get('s')) || null; return this.s; }
  async save() { await this.ctx.storage.put('s', this.s); }
  async schedule() {
    const s = this.s; if (!s) return;
    await this.ctx.storage.setAlarm((s.phase === 'q' || s.phase === 'run') && s.deadline ? s.deadline + GRACE : s.created + LIFE);
  }

  async fetch(req) {
    const path = new URL(req.url).pathname;
    await this.load();
    if (path === '/init') {
      if (this.s && Date.now() - this.s.created < LIFE) return json({ ok: false, error: 'busy' }, 409);
      const b = await req.json();
      this.s = { code: b.code, token: b.token, cfg: b.cfg, qs: b.qs, created: Date.now(), phase: 'lobby', qi: -1, qStart: 0, deadline: 0, players: {}, endedAt: 0 };
      await this.save(); await this.schedule();
      return json({ ok: true });
    }
    if (path === '/ws') {
      if (!this.s) return json({ ok: false, error: 'no_room' }, 404);
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({ role: 'guest' });
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return json({ ok: false }, 404);
  }

  // ---------- 계산 ----------
  ranking() {
    const s = this.s, list = Object.entries(s.players).map(([pid, p]) => {
      let score = 0, time = 0;
      s.qs.forEach((q, i) => { const a = p.ans[i]; if (a && a[0] === q.ans) { score++; if (s.cfg.mode === 'one') time += a[1]; } });
      if (s.cfg.mode === 'all') time = p.done || (s.endedAt ? s.endedAt - s.qStart : 0) || 9e9;
      return { pid, nick: p.nick, team: p.team, score, time, answered: Object.keys(p.ans).length };
    });
    list.sort((a, b) => b.score - a.score || a.time - b.time || a.nick.localeCompare(b.nick));
    let r = 0; list.forEach((x, i) => { if (!i || x.score !== list[i - 1].score || x.time !== list[i - 1].time) r = i + 1; x.rank = r; });
    return list;
  }
  teamRanking(list) {
    const s = this.s; if (!s.cfg.team) return [];
    const t = s.cfg.teams.map(name => { const m = list.filter(x => x.team === name), tot = m.reduce((a, x) => a + x.score, 0); return { name, members: m.length, total: tot, avg: m.length ? Math.round(tot / m.length * 10) / 10 : 0 }; });
    t.sort((a, b) => b.avg - a.avg || b.total - a.total);
    return t;
  }
  pubQ(i, withAns) { const q = this.s.qs[i]; if (!q) return null; const o = { i, q: q.q, opts: q.opts, lv: q.lv }; if (withAns) { o.ans = q.ans; o.ref = q.ref; } return o; }
  online() { const set = new Set(); for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment(); if (a && a.pid) set.add(a.pid); } return set; }

  hostView() {
    const s = this.s, list = this.ranking(), on = this.online(), base = { t: 'state', role: 'host', now: Date.now(), code: s.code, cfg: s.cfg, phase: s.phase, qi: s.qi, n: s.qs.length, deadline: s.deadline };
    base.players = list.map(x => ({ nick: x.nick, team: x.team, on: on.has(x.pid), answered: x.answered, done: !!s.players[x.pid].done }));
    base.total = list.length;
    if (s.phase === 'q' || s.phase === 'reveal') {
      const reveal = s.phase === 'reveal';
      base.q = this.pubQ(s.qi, reveal);
      base.answeredNow = list.filter(x => s.players[x.pid].ans[s.qi]).length;
      if (reveal) { const c = [0, 0, 0, 0]; for (const p of Object.values(s.players)) { const a = p.ans[s.qi]; if (a) c[a[0]]++; } base.counts = c; }
    }
    if (s.phase === 'reveal' || s.phase === 'final') { base.rank = list.map(x => ({ nick: x.nick, team: x.team, score: x.score, rank: x.rank })); base.teams = this.teamRanking(list); }
    if (s.phase === 'final') base.qs = s.qs.map((q, i) => { const c = [0, 0, 0, 0]; for (const p of Object.values(s.players)) { const a = p.ans[i]; if (a) c[a[0]]++; } return { q: q.q, opts: q.opts, ans: q.ans, ref: q.ref, counts: c }; });
    return base;
  }
  playerView(pid) {
    const s = this.s, p = pid && s.players[pid];
    const v = { t: 'state', role: 'player', now: Date.now(), code: s.code, title: s.cfg.title, mode: s.cfg.mode, team: s.cfg.team, teams: s.cfg.teams, phase: s.phase, qi: s.qi, n: s.qs.length, deadline: s.deadline, joined: !!p };
    if (!p) return v;
    v.me = { nick: p.nick, team: p.team };
    if (s.phase === 'q' || s.phase === 'reveal') {
      const reveal = s.phase === 'reveal';
      v.q = this.pubQ(s.qi, reveal);
      const a = p.ans[s.qi]; v.my = a ? a[0] : null;
    }
    if (s.phase === 'run') { v.qs = s.qs.map((q, i) => this.pubQ(i, false)); v.mine = s.qs.map((q, i) => p.ans[i] ? p.ans[i][0] : null); v.done = !!p.done; }
    if (s.phase === 'reveal' || s.phase === 'final') {
      const list = this.ranking(), me = list.find(x => x.pid === pid);
      v.me.score = me.score; v.me.rank = me.rank; v.total = list.length;
      v.top = list.slice(0, 10).map(x => ({ nick: x.nick, team: x.team, score: x.score, rank: x.rank }));
      v.teams = this.teamRanking(list);
      if (s.phase === 'final') v.review = s.qs.map((q, i) => ({ q: q.q, opts: q.opts, ans: q.ans, ref: q.ref, my: p.ans[i] ? p.ans[i][0] : null }));
    }
    return v;
  }

  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch (_) {} }
  sendTo(ws) { const a = ws.deserializeAttachment() || {}; if (a.role === 'host') this.send(ws, this.hostView()); else if (a.role === 'player') this.send(ws, this.playerView(a.pid)); else this.send(ws, this.playerView(null)); }
  broadcast() {
    const hv = JSON.stringify(this.hostView());
    for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment() || {}; if (a.role === 'host') { try { ws.send(hv); } catch (_) {} } else this.sendTo(ws); }
  }
  toHosts() { const hv = JSON.stringify(this.hostView()); for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment() || {}; if (a.role === 'host') { try { ws.send(hv); } catch (_) {} } } }

  // ---------- 진행 ----------
  startQ(i) { const s = this.s; s.phase = 'q'; s.qi = i; s.qStart = Date.now(); s.deadline = s.qStart + s.cfg.sec * 1000; }
  reveal() { const s = this.s; if (s.phase !== 'q') return; s.phase = 'reveal'; s.deadline = 0; }
  finish() { const s = this.s; if (s.phase === 'final') return; s.phase = 'final'; s.deadline = 0; s.endedAt = Date.now(); }

  async webSocketMessage(ws, raw) {
    await this.load(); const s = this.s; if (!s) { ws.close(1011, 'no_room'); return; }
    let m; try { m = JSON.parse(raw); } catch (_) { return; }
    const at = ws.deserializeAttachment() || {}, now = Date.now();
    if (m.t === 'ping') { this.send(ws, { t: 'pong', now }); return; }
    if (m.t === 'hello') { // 사회자 또는 이미 참가한 사람의 다시 연결
      if (m.token && m.token === s.token) { ws.serializeAttachment({ role: 'host' }); this.send(ws, this.hostView()); return; }
      const pid = txt(m.pid, 24);
      if (pid && s.players[pid]) { ws.serializeAttachment({ role: 'player', pid }); this.send(ws, this.playerView(pid)); this.toHosts(); return; }
      this.send(ws, this.playerView(null)); return;
    }
    if (m.t === 'join') {
      const pid = txt(m.pid, 24); if (!pid) return;
      if (!s.players[pid]) {
        if (s.phase === 'final') { this.send(ws, { t: 'err', msg: '대회가 이미 끝났습니다.' }); return; }
        if (Object.keys(s.players).length >= MAX_PLAYERS) { this.send(ws, { t: 'err', msg: '참가 인원이 가득 찼습니다.' }); return; }
        let nick = txt(m.nick, 12) || '참가자'; const used = new Set(Object.values(s.players).map(p => p.nick));
        if (used.has(nick)) { let k = 2; while (used.has(nick + k)) k++; nick = nick + k; }
        const team = s.cfg.team ? (s.cfg.teams.includes(m.team) ? m.team : s.cfg.teams[0]) : '';
        s.players[pid] = { nick, team, ans: {}, done: 0, joined: now };
        await this.save();
      }
      ws.serializeAttachment({ role: 'player', pid }); this.send(ws, this.playerView(pid)); this.toHosts(); return;
    }
    if (at.role === 'player' && m.t === 'ans') {
      const p = s.players[at.pid], i = Math.floor(+m.qi), c = Math.floor(+m.c);
      if (!p || !(c >= 0 && c <= 3)) return;
      if (s.cfg.mode === 'one') {
        if (s.phase !== 'q' || i !== s.qi || p.ans[i] || now > s.deadline + GRACE) return;
        p.ans[i] = [c, now - s.qStart];
        // 들어와 있는 사람이 모두 답하면 바로 정답 공개
        const on = this.online(); let all = true; for (const id of on) if (s.players[id] && !s.players[id].ans[i]) { all = false; break; }
        if (all) { this.reveal(); await this.save(); await this.schedule(); this.broadcast(); return; }
      } else {
        if (s.phase !== 'run' || p.done || !(i >= 0 && i < s.qs.length) || now > s.deadline + GRACE) return;
        p.ans[i] = [c, now - s.qStart];
      }
      await this.save(); this.send(ws, this.playerView(at.pid)); this.toHosts(); return;
    }
    if (at.role === 'player' && m.t === 'done' && s.phase === 'run') {
      const p = s.players[at.pid]; if (!p || p.done) return;
      p.done = now - s.qStart;
      const on = this.online(); let all = true; for (const id of on) if (s.players[id] && !s.players[id].done) { all = false; break; }
      if (all) { this.finish(); await this.save(); await this.schedule(); this.broadcast(); return; }
      await this.save(); this.send(ws, this.playerView(at.pid)); this.toHosts(); return;
    }
    if (at.role === 'host') {
      if (m.t === 'start' && s.phase === 'lobby') {
        if (s.cfg.mode === 'one') this.startQ(0);
        else { s.phase = 'run'; s.qStart = now; s.deadline = now + s.cfg.min * 60000; }
      } else if (m.t === 'reveal' && s.phase === 'q') this.reveal();
      else if (m.t === 'next' && s.phase === 'reveal') { if (s.qi + 1 < s.qs.length) this.startQ(s.qi + 1); else this.finish(); }
      else if (m.t === 'end' && s.phase !== 'final') this.finish();
      else if (m.t === 'kick' && s.phase === 'lobby') { for (const [pid, p] of Object.entries(s.players)) if (p.nick === m.nick) delete s.players[pid]; }
      else return;
      await this.save(); await this.schedule(); this.broadcast();
    }
  }

  async webSocketClose(ws) { await this.load(); if (this.s) this.toHosts(); }
  async webSocketError(ws) { await this.load(); if (this.s) this.toHosts(); }

  async alarm() {
    await this.load(); const s = this.s; if (!s) return;
    const now = Date.now();
    if (now - s.created >= LIFE) { for (const ws of this.ctx.getWebSockets()) { try { ws.close(1000, 'expired'); } catch (_) {} } await this.ctx.storage.deleteAll(); this.s = null; return; }
    if (s.phase === 'q' && s.deadline && now >= s.deadline) this.reveal();
    else if (s.phase === 'run' && s.deadline && now >= s.deadline) this.finish();
    else { await this.schedule(); return; }
    await this.save(); await this.schedule(); this.broadcast();
  }
}
