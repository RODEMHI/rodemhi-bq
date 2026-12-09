/**
 * BQ 성경지수 측정기 - 결과 저장용 구글 Apps Script
 * 이 스크립트가 붙어 있는 구글 시트의 "results" 탭에 응시 기록을 한 줄씩 쌓습니다.
 * 관리자 키는 프로젝트 설정 > 스크립트 속성에 ADMIN_KEY 로 저장해 주세요.
 */
const SHEET = 'results';
const MODES = ['beg', 'mid', 'adv', 'all', 'grp']; // grp: 함께 풀기(단체)
const SAVE_MODES = MODES.concat(['daily']); // daily: 오늘의 성경퀴즈(기록만, 순위표 없음)
const HEAD = ['시각', '응시ID', '기기', '닉네임', '단계', '방식', '점수', '정답수', '문항수', '순위공개', '응답', '유입', '공식'];

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(SHEET);
  if (!s) {
    s = ss.insertSheet(SHEET);
    s.appendRow(HEAD);
    s.setFrozenRows(1);
  }
  // 예전에 만든 시트에도 새 제목 칸(예: 유입)을 채워 줍니다.
  const top = s.getRange(1, 1, 1, HEAD.length).getValues()[0];
  if (top.some(function (v, i) { return v !== HEAD[i]; })) s.getRange(1, 1, 1, HEAD.length).setValues([HEAD]);
  return s;
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// 시트에서 수식으로 해석되지 않도록 텍스트를 정리합니다.
function text_(v, max, fallback) {
  let t = String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
  if (!t) t = fallback || '';
  if (/^[=+\-@]/.test(t)) t = "'" + t;
  return t;
}

function key_(dev) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(dev), Utilities.Charset.UTF_8);
  return bytes.slice(0, 4).map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

function rows_() {
  const s = sheet_();
  const last = s.getLastRow();
  return last < 2 ? [] : s.getRange(2, 1, last - 1, HEAD.length).getValues();
}

// ---- 문제 오류 신고 ----
const REPORT = '오류신고';
const REPORT_SUM = '신고요약';
const REPORT_HEAD = ['시각', '기기', '문제ID', '문제', '정답', '장절', '내 답', '사유', '메모', '닉네임', '처리'];

function reportSheet_() {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(REPORT);
  if (!s) {
    s = ss.insertSheet(REPORT);
    s.appendRow(REPORT_HEAD);
    s.setFrozenRows(1);
  }
  return s;
}

function report_(b) {
  const id = String(b.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 16);
  const dev = text_(b.dev, 40, 'unknown');
  if (!id) return { ok: false, error: 'id' };
  const s = reportSheet_();
  const last = s.getLastRow();
  if (last > 1) {
    const dupe = s.getRange(2, 2, last - 1, 2).getValues().some(function (r) { return String(r[0]) === dev && String(r[1]) === id; });
    if (dupe) return { ok: true, dup: true };
    // 한 기기에서 하루 30건까지만 받습니다(장난 방지).
    const since = Date.now() - 24 * 3600 * 1000;
    const recent = s.getRange(Math.max(2, last - 499), 1, Math.min(500, last - 1), 2).getValues()
      .filter(function (r) { return String(r[1]) === dev && new Date(r[0]).getTime() > since; }).length;
    if (recent >= 30) return { ok: false, error: 'limit' };
  }
  s.appendRow([new Date(), dev, id, text_(b.q, 300, ''), text_(b.ans, 120, ''), text_(b.ref, 60, ''),
    text_(b.choice, 120, ''), text_(b.why, 30, '기타'), text_(b.memo, 200, ''), text_(b.nick, 20, ''), '']);
  reportSummary();
  return { ok: true };
}

// "신고요약" 탭을 다시 만듭니다: '처리' 칸이 비어 있는 신고만 문제별로 세어 많은 순으로.
// 고친 문제는 오류신고 탭의 '처리' 칸에 '완료' 등을 적은 뒤, 시트 메뉴 [BQ 관리 > 신고요약 새로고침]을 누르세요.
function reportSummary() {
  const ss = SpreadsheetApp.getActive();
  const s = reportSheet_();
  let t = ss.getSheetByName(REPORT_SUM);
  if (!t) t = ss.insertSheet(REPORT_SUM);
  const last = s.getLastRow();
  const rows = last > 1 ? s.getRange(2, 1, last - 1, REPORT_HEAD.length).getValues() : [];
  const g = {};
  rows.forEach(function (r) {
    if (String(r[10]).trim()) return;
    const id = String(r[2]);
    if (!g[id]) g[id] = { id: id, q: r[3], ans: r[4], ref: r[5], n: 0, why: {}, memo: [] };
    g[id].n++;
    g[id].why[r[7]] = (g[id].why[r[7]] || 0) + 1;
    if (String(r[8]).trim()) g[id].memo.push(String(r[8]).replace(/^'/, ''));
  });
  const out = Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.n - a.n; })
    .map(function (x) {
      const why = Object.keys(x.why).map(function (w) { return w + ' ' + x.why[w]; }).join(', ');
      return [x.id, x.q, x.ans, x.ref, x.n, why, x.memo.slice(0, 5).join(' / ')];
    });
  t.clearContents();
  t.getRange(1, 1, 1, 7).setValues([['문제ID', '문제', '정답', '장절', '신고수', '사유', '메모']]).setFontWeight('bold');
  if (out.length) t.getRange(2, 1, out.length, 7).setValues(out);
  t.setFrozenRows(1);
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('BQ 관리').addItem('신고요약 새로고침', 'reportSummary').addToUi();
}

// 응시 결과 저장
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const b = JSON.parse(e.postData.contents);
    // 닉네임 변경: 같은 기기(dev)로 저장된 이전 기록의 닉네임을 모두 바꿉니다.
    if (b.action === 'rename') {
      const dev = text_(b.dev, 40, '');
      const nick = text_(b.nick, 20, '참가자');
      if (!dev) return out_({ ok: false, error: 'dev' });
      const sh = sheet_();
      const last = sh.getLastRow();
      let updated = 0;
      if (last > 1) {
        const rng = sh.getRange(2, 3, last - 1, 2);
        const vals = rng.getValues();
        vals.forEach(function (r) { if (String(r[0]) === dev) { r[1] = nick; updated++; } });
        if (updated) rng.setValues(vals);
      }
      CacheService.getScriptCache().remove('board');
      return out_({ ok: true, updated: updated });
    }
    // 문제 오류 신고: "오류신고" 탭에 한 줄씩 쌓고, "신고요약" 탭에서 문제별 건수를 봅니다.
    if (b.action === 'report') return out_(report_(b));
    const mode = String(b.mode);
    if (SAVE_MODES.indexOf(mode) < 0) return out_({ ok: false, error: 'mode' });
    const r = (Array.isArray(b.r) ? b.r : []).slice(0, 60).map(function (x) {
      return [String(x && x[0]).replace(/[^a-z0-9]/gi, '').slice(0, 16), x && x[1] ? 1 : 0];
    });
    if (!r.length) return out_({ ok: false, error: 'empty' });
    const right = r.filter(function (x) { return x[1]; }).length;
    let score = Math.round(Number(b.score)) || 0;
    score = mode === 'all' ? Math.max(40, Math.min(160, score)) : Math.round(right / r.length * 100);
    const runId = text_(b.id, 24, '');
    const s = sheet_();
    if (runId) {
      const last = s.getLastRow();
      if (last > 1 && s.getRange(2, 2, last - 1, 1).getValues().some(function (v) { return v[0] === runId; })) {
        return out_({ ok: true, dup: true });
      }
    }
    // 종합은 기기별로 하루(한국 시간) 한 번만 공식: 이미 오늘 공식 기록이 있으면 연습으로 저장
    let official = mode === 'all' && b.official !== false;
    if (official) {
      const dev0 = text_(b.dev, 40, 'unknown'), day = Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
      const last0 = s.getLastRow();
      if (last0 > 1) {
        const rows0 = s.getRange(Math.max(2, last0 - 1999), 1, Math.min(2000, last0 - 1), HEAD.length).getValues();
        official = !rows0.some(function (r) {
          return String(r[2]) === dev0 && String(r[4]) === 'all' && r[12] !== 'N' &&
            Utilities.formatDate(new Date(r[0]), 'Asia/Seoul', 'yyyy-MM-dd') === day;
        });
      }
    }
    s.appendRow([new Date(), runId, text_(b.dev, 40, 'unknown'), text_(b.nick, 20, '참가자'), mode,
      text_(b.form, 8, ''), score, right, r.length, b.pub === false ? 'N' : 'Y', JSON.stringify(r),
      text_(b.from, 20, '').replace(/[^a-z0-9_-]/gi, '') || 'direct', mode === 'all' ? (official ? 'Y' : 'N') : '']);
    CacheService.getScriptCache().remove('board');
    return out_({ ok: true, official: official });
  } catch (err) {
    return out_({ ok: false, error: 'bad_request' });
  } finally {
    lock.releaseLock();
  }
}

// 순위표(board)와 관리자 문항 통계(items)
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'items') {
    const adminKey = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
    if (!adminKey || p.key !== adminKey) return out_({ ok: false, error: 'key' });
    const st = {};
    const data = rows_();
    data.forEach(function (row) {
      let r = [];
      try { r = JSON.parse(row[10]); } catch (_) {}
      r.forEach(function (x) {
        const id = String(x[0]);
        if (!st[id]) st[id] = [id, 0, 0];
        st[id][1]++;
        if (x[1]) st[id][2]++;
      });
    });
    return out_({ ok: true, runs: data.length, items: Object.keys(st).map(function (k) { return st[k]; }) });
  }

  const cache = CacheService.getScriptCache();
  const hit = cache.get('board');
  if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);

  const data = rows_();
  const devs = {};
  let sumAll = 0, nAll = 0;
  const best = {};
  MODES.forEach(function (m) { best[m] = {}; });
  const lastNick = {}; // 기기별 가장 최근 닉네임
  data.forEach(function (row) {
    const dev = String(row[2]), mode = String(row[4]), score = Number(row[6]);
    devs[dev] = 1;
    lastNick[dev] = String(row[3]).replace(/^'/, '');
    if (mode === 'all') {
      if (row[12] === 'N') return; // 연습 기록은 공식 BQ·순위에 넣지 않음
      sumAll += score; nAll++;
      if (row[9] === 'N') return;
      const a = best.all[dev] || (best.all[dev] = { sum: 0, n: 0, form: 'adapt', dev: dev });
      a.sum += score; a.n++; a.score = Math.round(a.sum / a.n);
      return;
    }
    if (!best[mode] || row[9] === 'N') return;
    const prev = best[mode][dev];
    // 같은 점수면 더 최근 기록으로 바꿉니다.
    if (!prev || score >= prev.score) best[mode][dev] = { score: score, form: String(row[5]), dev: dev };
  });
  const boards = {};
  MODES.forEach(function (m) {
    boards[m] = Object.keys(best[m]).map(function (d) { return best[m][d]; })
      .sort(function (a, b) { return b.score - a.score; }).slice(0, 10)
      .map(function (x) { return { nick: lastNick[x.dev] || '참가자', score: x.score, form: x.form, k: key_(x.dev) }; });
  });
  const json = JSON.stringify({ ok: true, people: Object.keys(devs).length, runs: data.length,
    avgAll: nAll ? sumAll / nAll : null, boards: boards });
  cache.put('board', json, 30);
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}
