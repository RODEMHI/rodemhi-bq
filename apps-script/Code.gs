/**
 * BQ 성경지수 측정기 - 결과 저장용 구글 Apps Script
 * 이 스크립트가 붙어 있는 구글 시트의 "results" 탭에 응시 기록을 한 줄씩 쌓습니다.
 * 관리자 키는 프로젝트 설정 > 스크립트 속성에 ADMIN_KEY 로 저장해 주세요.
 */
const SHEET = 'results';
const MODES = ['beg', 'mid', 'adv', 'all', 'grp']; // grp: 함께 풀기(단체)
const HEAD = ['시각', '응시ID', '기기', '닉네임', '단계', '방식', '점수', '정답수', '문항수', '순위공개', '응답'];

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(SHEET);
  if (!s) {
    s = ss.insertSheet(SHEET);
    s.appendRow(HEAD);
    s.setFrozenRows(1);
  }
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
    const mode = String(b.mode);
    if (MODES.indexOf(mode) < 0) return out_({ ok: false, error: 'mode' });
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
    s.appendRow([new Date(), runId, text_(b.dev, 40, 'unknown'), text_(b.nick, 20, '참가자'), mode,
      text_(b.form, 8, ''), score, right, r.length, b.pub === false ? 'N' : 'Y', JSON.stringify(r)]);
    CacheService.getScriptCache().remove('board');
    return out_({ ok: true });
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
  data.forEach(function (row) {
    const dev = String(row[2]), mode = String(row[4]), score = Number(row[6]);
    devs[dev] = 1;
    if (mode === 'all') { sumAll += score; nAll++; }
    if (!best[mode] || row[9] === 'N') return;
    const prev = best[mode][dev];
    if (!prev || score > prev.score) best[mode][dev] = { nick: String(row[3]).replace(/^'/, ''), score: score, form: String(row[5]), dev: dev };
  });
  const boards = {};
  MODES.forEach(function (m) {
    boards[m] = Object.keys(best[m]).map(function (d) { return best[m][d]; })
      .sort(function (a, b) { return b.score - a.score; }).slice(0, 10)
      .map(function (x) { return { nick: x.nick, score: x.score, form: x.form, k: key_(x.dev) }; });
  });
  const json = JSON.stringify({ ok: true, people: Object.keys(devs).length, runs: data.length,
    avgAll: nAll ? sumAll / nAll : null, boards: boards });
  cache.put('board', json, 30);
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}
