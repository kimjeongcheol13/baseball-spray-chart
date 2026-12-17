/**
 * SprayLab Cloud Sync v3
 * 로그인 전에는 서버 전송 없음 + Google OAuth + 이메일 매직링크 + 자동 클라우드 동기화 + 팀 기능
 */
(function () {
  'use strict';

  /* ── 설정 ─────────────────────────────────────── */
  var SURL = 'https://bsmbrngkpsdmbwoqcrps.supabase.co';
  var SKEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJzbWJybmdrcHNkbWJ3b3FjcnBzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk0MTE1OTcsImV4cCI6MjA5NDk4NzU5N30.kVkKSvrXMtVOEtTNEELr8_9bQret60pTngFRsHgY5nk';
  var SESSION_KEY = 'sl_cloud_session';

  // innerHTML 에 넣는 값(계정 이름 · 팀 코드 등)용 HTML 이스케이프
  function _esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ── 내부 상태 ──────────────────────────────────── */
  var _sb        = null;
  var _user      = null;
  var _online    = typeof navigator !== 'undefined' ? navigator.onLine : true;
  var _debTimer  = null;   // 타구 기록 실시간 동기화(cloudAutoSyncRecord) 디바운스
  var _saveTimers = {};    // 경기 저장(cloudSave) 업로드 대기 — 경기(key)마다 따로. 예전에는 _debTimer 를 같이 써서
                           // 저장 직후 3초 안에 타구가 기록되면 그 경기 업로드가 취소됐다(다음 시작 동기화 때까지 서버에 안 올라감)
  var _pendSync  = false;
  var _startDone = false;
  var _syncBusy  = false;  // 시작 동기화가 도는 중 — 「경기 불러오기」가 다시 부를 때(cloudSyncNow) 겹쳐 돌지 않게
  var _syncAt    = 0;      // 마지막 시작 동기화를 시작한 시각(ms)
  var _team      = null;   // { id, code, name, owner_id, role: 'owner'|'member' }
  var _teamKnown = false;  // 팀 조회(_loadMyTeam)가 오류 없이 끝났거나 탈퇴·해산으로 확정됨. 모르면 upsert 에 team_id 를 싣지 않는다
  var _rtChannel = null;   // Realtime 채널

  /* ── Supabase 클라이언트 ─────────────────────────── */
  function _client() {
    if (_sb) return _sb;
    if (window.supabase && window.supabase.createClient) {
      _sb = window.supabase.createClient(SURL, SKEY, {
        auth: { persistSession: true, storageKey: SESSION_KEY, flowType: 'pkce' }
      });
    }
    return _sb;
  }

  /* ── 저장 상태 인디케이터 ────────────────────────── */
  function _setStatus(state) {
    var ind = document.getElementById('saveInd');
    if (!ind) return;
    var loggedIn = window._cloudIsLoggedIn && window._cloudIsLoggedIn();
    if (!loggedIn) {
      ind.innerHTML = '<span title="로그인하면 클라우드 저장 가능" style="color:#555;cursor:default;font-size:13px">☁</span>';
      ind.className = 'save-ind';
      return;
    }
    ind.innerHTML = '';
    switch (state) {
      case 'syncing': ind.textContent = '동기화 중...';  ind.className = 'save-ind syncing'; break;
      case 'saved':   ind.textContent = '저장됨 ✓';     ind.className = 'save-ind ok';      break;
      case 'offline': ind.textContent = '오프라인';      ind.className = 'save-ind offline'; break;
      case 'error':   ind.textContent = '클라우드 실패'; ind.className = 'save-ind fail';    break;
      case 'clear':   ind.textContent = '';              ind.className = 'save-ind';          break;
    }
  }

  /* ── 동기화 결과 알림 ─────────────────────────────
     로컬 저장은 이미 끝난 뒤에 호출되므로 여기서 로컬 저장을 막지 않는다.
     실패했는데 "저장됨 ✓" 이 뜨지 않도록 성공/실패 표시는 반드시 이 두 함수를 거친다. */
  var _failToastAt = 0;
  function _syncSaved(ms) {
    _failToastAt = 0;   // 성공하면 다음 실패는 바로 알린다
    _setStatus('saved');
    setTimeout(function () { _setStatus('clear'); }, ms);
  }
  function _notifySyncFail() {
    _setStatus('error');
    setTimeout(function () { _setStatus('clear'); }, 4000);
    var now = Date.now();
    if (now - _failToastAt < 60000) return;   // 타구마다 자동 동기화가 돌므로 토스트는 60초에 한 번만
    _failToastAt = now;
    if (typeof showToast === 'function') showToast('⚠️ 클라우드 저장 실패 · 이 기기에는 저장됨', false);
  }
  window._cloudNotifyFail = _notifySyncFail;   // core.js(팀 코드 동기화)에서도 같은 알림을 쓴다

  /* ── 경기 시각(ts) 정규화 ─────────────────────────────
     서버 games.ts 는 bigint(ms) 인데, 예전 버전이 저장한 경기는 ts 가 ko-KR 로케일 문자열('2026. 5. 17. 오후 4:28:31')이라
     그대로 올리면 400(invalid input syntax for type bigint) 이다. 전송값만 숫자로 바꾼다 — LocalStorage 원본은 건드리지 않는다.
     · 예외를 던지지 않는다. 못 읽으면 ts=0, reliable=false
     · reliable = 경기 자신의 시각을 읽은 경우(gd.ts · 저장 항목 ts · 키 속 에폭). gd.d(날짜만)로 짐작한 값은 reliable=false —
       병합(서버본이 로컬을 덮어쓸지)에는 쓰지 않는다 */
  var _TS_MIN = 946684800000;   // 2000-01-01 — 이보다 이르면 시각이 아니라고 본다
  var _TS_KO = /^(\d{4})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})\s*[.일]?\s*(?:(오전|오후|AM|PM)\s*)?(?:(\d{1,2})\s*:\s*(\d{2})(?:\s*:\s*(\d{2}))?\s*(AM|PM)?)?\s*$/i;
  function _tsOk(n) { return typeof n === 'number' && isFinite(n) && n >= _TS_MIN && n <= Date.now() + 86400000; }
  function _parseTs(v) {
    try {
      if (v == null || v === '') return null;
      if (v instanceof Date) v = v.getTime();
      if (typeof v === 'number') return _tsOk(v) ? Math.floor(v) : null;
      if (typeof v !== 'string') return null;
      var s = v.trim();
      if (!s) return null;
      if (/^\d{10,16}(\.\d+)?$/.test(s)) { var n = Math.floor(Number(s)); return _tsOk(n) ? n : null; }   // 숫자 문자열(ms)
      // ko-KR 로케일 문자열 — 환경(ICU)마다 공백이 NBSP/NNBSP 로 바뀌므로 \s 로 받는다. 기기의 로컬 시간대로 해석
      var m = _TS_KO.exec(s);
      if (m) {
        var ap = (m[4] || m[8] || '').toUpperCase();
        if (m[5] == null && ap) return null;                       // '오후' 만 있고 시각이 없음
        var h = m[5] == null ? 0 : +m[5], mi = m[6] == null ? 0 : +m[6], sc = m[7] == null ? 0 : +m[7];
        if (ap === '오후' || ap === 'PM') { if (h < 12) h += 12; }  // 오후 4시 → 16시 (12시는 그대로)
        else if (ap === '오전' || ap === 'AM') { if (h === 12) h = 0; }   // 오전 12시 → 0시
        if (h > 23 || mi > 59 || sc > 59) return null;
        var y = +m[1], mo = +m[2], d = +m[3], dt = new Date(y, mo - 1, d, h, mi, sc);
        if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;   // 2월 30일 같은 값
        var t = dt.getTime();
        return _tsOk(t) ? t : null;
      }
      // 그 밖의 로케일/ISO 문자열 — 연도(4자리)가 있을 때만 Date.parse (짧은 숫자를 엉뚱한 날짜로 읽지 않도록)
      if (/\d{4}/.test(s)) { var p = Date.parse(s); if (_tsOk(p)) return p; }
    } catch (e) { /* 아래 null */ }
    return null;
  }
  function _keyEpoch(key) {   // sl_1779530658875 · sl_rec_1779530658875 (밀리초 에폭이 키에 들어간 형식)
    var m = /^sl_(?:rec_)?(\d{12,14})$/.exec(String(key == null ? '' : key));
    return m ? _parseTs(Number(m[1])) : null;
  }
  // gd = 경기 데이터, entry = sl_saves 항목, key = 저장 키 (모두 없어도 된다)
  function _tsInfo(gd, entry, key) {
    var t = _parseTs(gd && gd.ts);
    if (t == null) t = _parseTs(entry && entry.ts);
    if (t == null) t = _keyEpoch(key != null ? key : (entry && entry.key));
    if (t != null) return { ts: t, reliable: true };
    t = _parseTs(gd && gd.d);   // 날짜만 있는 경우(자정으로 짐작): 올릴 때만 쓰는 값
    return t != null ? { ts: t, reliable: false } : { ts: 0, reliable: false };
  }
  window._slParseTs = _parseTs;   // 값 하나 → ms 숫자 | null
  window._slTsInfo = _tsInfo;     // 경기 → { ts, reliable }

  /* ── 로컬 수정 시각 (sl_cloud_mod = { 저장키: 수정한 시각(ms) }) ─────────────
     경기 ts 는 생성 시각이다 — saveGame 은 다시 저장해도 기존 ts 를 유지한다. 그래서 ts 만으로는 "로컬이 서버보다 나중에
     고쳐졌는지" 알 수 없고, 서버 updated_at(업로드 시각)이 늘 더 새롭게 보여 오프라인에서 고친 내용이 서버본에 덮인다.
     → core.js cloudSave(저장 · 타석 수정 · 가져오기 …)와 자동저장 복구가 _markMod 로 수정한 시각을 기록한다(오프라인이어도).
     로컬 수정 시각 = max(기록값, 경기 ts). 서버 user_games.updated_at 도 같은 시계(수정한 시각)로 쓴다.
     ponytail: 지운 경기의 항목은 남는다(맵이 작아 정리하지 않음) */
  var MOD_KEY = 'sl_cloud_mod';
  function _modMap() {
    try { var m = JSON.parse(localStorage.getItem(MOD_KEY) || 'null'); return m && typeof m === 'object' && !Array.isArray(m) ? m : null; } catch (e) { return null; }
  }
  function _markMod(key, ms) {
    try {
      if (typeof key !== 'string' || !key) return;
      var m = _modMap() || {};
      m[key] = ms || Date.now();
      localStorage.setItem(MOD_KEY, JSON.stringify(m));
      if (_delMap()[key]) _unmarkDel([key]);   // 지웠던 키가 로컬에 다시 쓰였다(저장 · 가져오기 · 복구) → 서버에서 지우지 않는다
    } catch (e) { /* 저장 공간 부족 등 — 기록하지 못해도 경기 저장은 막지 않는다 */ }
  }
  function _localMod(gd, entry, key) {   // → { ms, reliable }  (reliable=false: 수정 시각을 알 수 없음)
    var ti = _tsInfo(gd, entry, key), m = _modMap(), s = m ? Number(m[key]) : 0;
    var ms = Math.max(ti.reliable ? ti.ts : 0, isFinite(s) && s > 0 ? s : 0);
    return { ms: ms, reliable: ms > 0 };
  }
  window._slMarkMod = _markMod;
  // 기록이 없는 기존 경기(이 기능 이전부터 있던 것)는 ts 로만 비교한다 — 일부러 "지금"으로 기록하는 전환 처리를 두지 않는다.
  // 전환 때 지금을 찍으면 나중에 처음 열린 기기의 "지금"이 더 늦어, 오래된 기기가 새 기기의 데이터를 덮는다(기기를 여는 순서에 따라 결과가 갈림).
  // ts 만 쓰면 순서와 무관하게 더 새로운 ts 가 이기고, ts 가 같으면(다시 저장만 한 경기) 어느 쪽도 덮지 않는다.
  // 그런 경기도 그 기기에서 한 번 저장하면 수정 시각이 기록되어 그 버전이 최신이 된다.

  /* ── 삭제 대기 (sl_cloud_del = { 저장키: 지운 시각(ms) }) ─────────────
     목록에서 지운 경기는 user_games 에서도 지운다(cloudDeleteGame). 오프라인·실패로 못 지웠으면 여기 남겨 두었다가 시작 동기화가
     먼저 지우고, 지우기 전에는 내려받지 않는다 — 예전에는 user_games 를 지우지 않아 다음 시작 동기화가 지운 경기를 되살렸다. */
  var DEL_KEY = 'sl_cloud_del';
  function _delMap() {
    try { var m = JSON.parse(localStorage.getItem(DEL_KEY) || 'null'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch (e) { return {}; }
  }
  function _setDelMap(m) {
    try { if (Object.keys(m).length) localStorage.setItem(DEL_KEY, JSON.stringify(m)); else localStorage.removeItem(DEL_KEY); } catch (e) { /* 저장 공간 부족 등 */ }
  }
  function _markDel(keys) { var m = _delMap(); keys.forEach(function (k) { m[k] = Date.now(); }); _setDelMap(m); }
  function _unmarkDel(keys) { var m = _delMap(); keys.forEach(function (k) { delete m[k]; }); _setDelMap(m); }
  // 내 user_games 행을 지운다(RLS: user_id = auth.uid()). 지워진 것이 확인된 키만 대기 목록에서 뺀다 → { ok, n, failed? }
  //   RLS 는 권한이 없으면 에러 없이 0행 삭제로 끝날 수 있다 → 서버에 있는 키부터 읽고, 삭제가 돌려준 행과 비교한다.
  //   서버에 없는 키(올라간 적 없는 사본)는 지울 것이 없으니 대기 목록에서 뺀다.
  function _deleteRows(db, user, keys) {
    if (!keys.length) return Promise.resolve({ ok: true, n: 0 });
    return db.from('user_games').select('game_key').eq('user_id', user.id).in('game_key', keys).then(function (r) {
      if (r && r.error) throw r.error;
      var onServer = (r.data || []).map(function (x) { return x.game_key; });
      var absent = keys.filter(function (k) { return onServer.indexOf(k) < 0; });
      if (!onServer.length) { _unmarkDel(keys); return { ok: true, n: 0 }; }
      return db.from('user_games').delete().eq('user_id', user.id).in('game_key', onServer).select('game_key').then(function (d) {
        if (d && d.error) throw d.error;
        var gone = (d.data || []).map(function (x) { return x.game_key; });
        var failed = onServer.filter(function (k) { return gone.indexOf(k) < 0; });
        _unmarkDel(absent.concat(gone));
        return failed.length ? { ok: false, n: gone.length, failed: failed } : { ok: true, n: gone.length };
      });
    });
  }
  function _notifyDeleteFail() {
    _setStatus('error');
    setTimeout(function () { _setStatus('clear'); }, 4000);
    if (typeof showToast === 'function') showToast('⚠️ 클라우드에서 경기를 지우지 못했어요 · 이 기기에서는 지워짐 · 다음 동기화 때 다시 시도해요', false);
  }

  /* ── 같은 경기 중복 한 번 정리 ──────────────────────────
     예전 클라이언트는 새 경기의 AS.curGame 이 비어 있어 타석마다 sl_auto_<시각> 키를 새로 만들었고, 실시간 동기화(cloudAutoSyncRecord)가
     그 키마다 user_games 행을 올렸다. 그 행의 d 는 올린 날짜라 같은 경기가 날짜만 다른 행으로 쌓였고, 시작 동기화는 그 행을 전부
     목록(sl_saves)에 넣어 같은 경기가 수십 개로 보였다. 1차 정리(v1)는 홈|원정|날짜로 묶어 날짜마다 하나씩 남겨 부족했다
     → v2 는 타석 id 로 같은 경기를 가린다. v3: 묶음 대표 하나가 아니라 "남긴 것들 가운데 어느 하나"의 부분집합이면 지운다.
     계정마다 · 기기마다 한 번 정리한다(FIXED_KEY = 마친 "계정 id + FIXED_VER" 목록, 공백으로 구분).
     예전에는 마지막 계정 하나만 기억해, 한 기기에서 계정을 바꾸면 돌아온 계정에서 정리가 다시 돌았다(숨은 스냅샷이 목록 항목으로 되살아남):
       · 같은 경기 = 저장 경기 읽기와 같은 규칙(js/features/games.js groupGames): 실제 기록 시각 타석 id 가 충분히 겹치고 타자가 같은 항목들. 스냅샷(sl_auto_*)·정식 저장 모두 후보
       · 순위: 타석 많은 것 → 투구 많은 것 → 정식 저장 → 이름 붙은 키(sl_홈vs원정_…) → 먼저 만든 것(키 에폭·ts 작은 것)
       · 순위 순으로 보며, 이미 남긴 것 가운데 어느 하나의 부분집합(타석 id ⊆ · 타석 수 ≤ · 투구 수 ≤)이면 지우고 아니면 남긴다
         — 갈라진 기록(서로 부분집합 아님)은 둘 다 두고, 그 아래 똑같은 행들은 각자 가까운 쪽으로 합친다.
         지우는 건 스냅샷(sl_auto_*)뿐이다 — 정식 저장·서버 행은 내용이 비슷하다는 것만으로 자동 삭제하지 않는다
       · 남긴 것이 스냅샷이면 정식 키(sl_<시각>)로 바꿔 목록에 둔다 — 이후 스냅샷은 목록에 넣지 않으므로(시작 동기화) 그냥 두면 보이지 않는다
       · 데이터가 없는 스냅샷 목록 항목(예전 내려받기 뒤 로컬 정리로 지워진 것)은 열 수도 없으니 목록에서 뺀다
       · 목록에 없는 빈 스냅샷(타석 0 · 투구 0)은 후보에서 뺀다 — 바꾸면 빈 목록 항목만 생긴다(지우지도 않는다)
     계획(_plan)은 내려받기 전에 세워 정리 대상은 내려받지 않고, 적용(_apply)은 로컬 먼저, 서버(_push)가 실패하면 표시를 남기지 않아 다음 시작 때 다시 센다. */
  var FIXED_KEY = 'sl_cloud_auto_fixed';
  var REAL_ID = 1e11;   // 실제 기록 시각(Date.now()) id 의 최솟값 — js/features/games.js 와 같은 기준
  var FIXED_VER = ':3';
  var AUTO = 'sl_auto_';
  function _isAuto(k) { return k.indexOf(AUTO) === 0; }
  function _fixedList() { try { return String(localStorage.getItem(FIXED_KEY) || '').split(' ').filter(Boolean); } catch (e) { return []; } }
  function _fixedDone(uid) { return _fixedList().indexOf(uid + FIXED_VER) >= 0; }   // 예전 값(계정 하나)도 원소 하나짜리 목록으로 그대로 읽힌다
  function _markFixed(uid) {   // 이 계정의 예전 판 표시는 빼고 지금 판을 더한다. 다른 계정 표시는 그대로 둔다
    try {
      var list = _fixedList().filter(function (x) { return x !== uid && x.indexOf(uid + ':') !== 0; });
      list.push(uid + FIXED_VER);
      localStorage.setItem(FIXED_KEY, list.join(' '));
    } catch (e) { /* 다음 시작 때 다시 센다 */ }
  }
  function _isNamed(k) { return /^sl_[^_]+vs[^_]+_\d+_/.test(k); }   // 저장 버튼이 만드는 sl_<홈>vs<원정>_<날짜>_<난수>
  function _planAutoCleanup(user, rows, saves) {   // rows = 서버 행(game_key, data), saves = 로컬 목록 → { skip, del, conv, relink }
    var plan = { skip: {}, del: [], conv: [], relink: {} };
    try {
      if (_fixedDone(user.id)) return plan;
      var entryOf = {}; saves.forEach(function (s) { if (s && typeof s.key === 'string') entryOf[s.key] = s; });
      // 후보 모으기: 서버 행 우선, 서버에 없는 로컬 항목은 로컬 데이터로
      var cand = [], seen = {};
      var add = function (key, d) {
        if (seen[key]) return; seen[key] = true;
        if (!d || typeof d !== 'object') return;
        var ids = {}, n = 0, idN = 0, pitches = 0;
        // 실제 기록 시각 id(Date.now(), 1e11 이상)만 쓴다 — 공유 링크로 저장한 경기는 타석 id 가 0,1,2… 순번이라 서로 다른 경기끼리도 겹친다.
        // 값 = 그 타석의 타자: 지울 때 같은 id 의 타자까지 같아야 같은 기록으로 본다
        (Array.isArray(d.abs) ? d.abs : []).forEach(function (a) { n++; if (a && a.id != null && Number(a.id) >= REAL_ID) { ids[String(a.id)] = String(a.bid != null ? a.bid : (a.bname || '')); idN++; } });
        (Array.isArray(d.pitchers) ? d.pitchers : []).forEach(function (p) { pitches += (p && Array.isArray(p.pitches)) ? p.pitches.length : 0; });
        if (_isAuto(key) && !n && !pitches && !entryOf[key]) return;   // 목록에 없는 빈 스냅샷: 정식 항목으로 바꾸면 빈 항목만 생긴다 — 그대로 둔다
        var ts = _parseTs(d.ts) || 0, ep = _keyEpoch(key);
        cand.push({ key: key, data: d, ids: ids, idN: idN, n: n, pitches: pitches, ts: ts, auto: _isAuto(key), named: _isNamed(key),
          born: Math.min(ep || Infinity, ts || Infinity), fb: (d.th || '') + '|' + (d.ta || '') + '|' + (d.d || '') });
      };
      rows.forEach(function (row) { add(row.game_key, row.data); });
      saves.forEach(function (s) {
        var k = s && s.key; if (typeof k !== 'string') return;
        var d = null; try { d = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { /* 깨진 값 */ }
        if (d) add(k, d);
        else if (_isAuto(k) && !seen[k]) { seen[k] = true; plan.del.push(k); plan.skip[k] = true; }
      });
      // 같은 경기 묶기 = 저장 경기를 읽을 때와 같은 규칙 하나 (js/features/games.js groupGames — 불러오기 목록 · 분석 탭 · 팀 승패가 쓰는 함수):
      //   실제 기록 시각 타석 id(1e11 이상)가 min(3, 작은 쪽 타석 수)개 이상 겹치고 겹친 타석의 타자가 80% 이상 같으면 같은 경기.
      //   진짜 id 가 없는 항목(공유 링크 저장 등)은 타석 내용이 정확히 같을 때만, 타석이 없는 항목끼리는 투구 id 로. 팀 이름 · 날짜는 쓰지 않는다.
      //   그 함수가 아직 없으면(모듈을 못 읽음) 이번에는 정리하지 않고 마침 표시도 남기지 않는다 → 다음 시작 때 다시 센다
      var G = window.SLGames;
      if (!G || typeof G.groupGames !== 'function') { plan.deferred = true; return plan; }
      var groups = {};
      G.groupGames(cand.map(function (c) { return { key: c.key, g: c.data, ms: 0, cand: c }; })).forEach(function (gr, gi) {
        groups[gi] = gr.members.map(function (m) { return m.cand; });
      });
      // 남길 것 고르기 · 부분집합만 지우기
      var rank = function (a, b) {
        return (b.n - a.n) || (b.pitches - a.pitches) || ((a.auto ? 1 : 0) - (b.auto ? 1 : 0)) || ((b.named ? 1 : 0) - (a.named ? 1 : 0)) || (a.born - b.born) || (b.ts - a.ts);
      };
      var isSub = function (b, a) {   // b 가 a 의 부분집합인가
        if (!b.auto) return false;   // 정식 저장·서버 행은 내용이 비슷하다는 것만으로 자동 삭제하지 않는다 (지우는 건 sl_auto_* 스냅샷만)
        if (b.n > a.n || b.pitches > a.pitches) return false;
        if (!b.idN && !b.auto) return false;   // 타석 id 없는 정식 저장은 비교할 수 없으니 지우지 않는다
        if (b.n && !b.idN) return false;       // 타석은 있는데 실제 기록 시각 id 가 없다(공유 링크 저장 등) — 내용을 비교할 수 없으니 지우지 않는다
        return Object.keys(b.ids).every(function (i) { return Object.prototype.hasOwnProperty.call(a.ids, i) && a.ids[i] === b.ids[i]; });
      };
      // 남길 것 고르기(순위 순으로 보며, 이미 남긴 것 가운데 어느 하나의 부분집합이면 지운다) — 묶음 대표 하나와만 비교하면
      // 갈래(같은 타석 5개 + 다른 1개)가 대표가 될 때 나머지 똑같은 행들이 "갈라진 기록"으로 남는다(2차에서 실제로 그랬다)
      var used = {};
      Object.keys(groups).forEach(function (g) {
        var list = groups[g].slice().sort(rank), kept = [], drops = [];
        list.forEach(function (c) {
          var under = null;
          for (var i = 0; i < kept.length && !under; i++) { if (isSub(c, kept[i])) under = kept[i]; }
          if (under) drops.push({ c: c, under: under }); else kept.push(c);
        });
        var toOf = {};
        kept.forEach(function (k) {
          if (!k.auto) { toOf[k.key] = k.key; return; }
          // 남는 스냅샷은 정식 키로 (혼자 남은 스냅샷도 — 저장한 적 없는 경기가 목록에 보이도록). 그 아래 묶인 정식 저장의 이름을 이어받는다
          var t = k.ts || Date.now(), key = 'sl_' + t;
          while (used[key] || localStorage.getItem(key) !== null) key = 'sl_' + (++t);
          used[key] = true;
          var own = entryOf[k.key], lab = own && typeof own.label === 'string' && own.label;
          drops.forEach(function (x) { var e = entryOf[x.c.key]; if (!lab && x.under === k && !x.c.auto && e && typeof e.label === 'string' && e.label) lab = e.label; });
          plan.conv.push({ oldKey: k.key, key: key, data: k.data, label: lab || _gameLabel(k.data), ts: k.ts || t });
          plan.del.push(k.key); plan.skip[k.key] = true; plan.relink[k.key] = { to: key, self: true };
          toOf[k.key] = key;
        });
        drops.forEach(function (x) { plan.del.push(x.c.key); plan.skip[x.c.key] = true; plan.relink[x.c.key] = { to: toOf[x.under.key], self: false }; });
      });
    } catch (e) { console.warn('[Cloud] 중복 정리 계획 실패:', e && e.message); return { skip: {}, del: [], conv: [], relink: {} }; }
    return plan;
  }
  // 로컬 적용: 변환본 저장 → 목록·저장소에서 정리 대상 제거 → 열린 경기 연결. 변환본을 못 쓰면(용량 등) 그 경기는 지우지 않는다. 돌려주는 값 = 정리한 개수
  function _applyAutoCleanup(plan, saves) {
    if (!plan.del.length && !plan.conv.length) return 0;
    var now = Date.now(), failed = {};
    plan.conv.forEach(function (c) {
      try { localStorage.setItem(c.key, JSON.stringify(Object.assign({}, c.data, { key: c.key }))); _markMod(c.key, now); }
      catch (e) { failed[c.key] = true; console.warn('[Cloud] 스냅샷 변환 저장 실패:', c.key, e && e.message); return; }
      saves.push({ key: c.key, label: c.label, ts: c.ts });
    });
    plan.conv = plan.conv.filter(function (c) { return !failed[c.key]; });
    plan.del = plan.del.filter(function (k) { var r = plan.relink[k]; return !(r && failed[r.to]); });
    var delSet = {}; plan.del.forEach(function (k) { delSet[k] = true; });
    for (var i = saves.length - 1; i >= 0; i--) { if (saves[i] && delSet[saves[i].key]) saves.splice(i, 1); }
    plan.del.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } });
    _relinkOpenGame(plan.relink);
    return plan.del.length;
  }
  // 열려 있는 경기가 정리한 항목이었으면 저장 대상(_curSaveKey)을 남긴 항목으로 이어 준다 — 아니면 다음 「저장」이 지운 키를 되살리거나 항목을 또 만든다
  function _relinkOpenGame(relink) {
    try {
      var A = window.AS, cur = window._curSaveKey || null;
      var autoCur = A && A.curGame ? AUTO + A.curGame : null;
      if (cur && relink[cur]) {
        var r = relink[cur];
        if (r.self) window._curSaveKey = r.to;   // 남긴 항목이 바로 이 스냅샷의 변환본
        else if (window._gameSaved && typeof restoreGame === 'function') restoreGame(r.to);   // 열어 둔 뒤 바꾼 게 없으면 남긴 항목(내용이 더 많은 쪽)으로 다시 연다
        else window._curSaveKey = null;   // 바꾼 게 있으면 다음 저장은 새 항목 — 남긴 항목을 덮지 않는다
      } else if (!cur && autoCur && relink[autoCur] && relink[autoCur].self) {
        window._curSaveKey = relink[autoCur].to;   // 기록 중인 경기의 스냅샷을 정식 항목으로 바꿨다 → 다음 저장이 그 항목을 덮어쓴다
      }
    } catch (e) { console.warn('[Cloud] 열린 경기 연결 실패:', e && e.message); }
  }
  // 서버 적용: 변환본 upsert → 정리 대상 삭제 → 마침 표시. 실패하면 표시를 남기지 않는다(호출부 catch 가 실패로 알린다)
  function _pushAutoCleanup(db, user, plan) {
    var rows = plan.conv.map(function (c) {
      var ms = _localMod(c.data, null, c.key).ms || Date.now();
      return _withTeam({ user_id: user.id, game_key: c.key, team_name: (c.data.th || '') + ' vs ' + (c.data.ta || ''), date: c.data.d || null,
        data: Object.assign({}, c.data, { key: c.key }), updated_at: new Date(ms).toISOString() });
    });
    var p = rows.length
      ? db.from('user_games').upsert(rows, { onConflict: 'user_id,game_key' }).then(function (ur) { if (ur && ur.error) throw ur.error; })
      : Promise.resolve();
    return p.then(function () { return _deleteRows(db, user, plan.del); }).then(function () { if (!plan.deferred) _markFixed(user.id); });   // 같은 경기 판단 함수를 못 읽어 미룬 판은 표시하지 않는다 → 다음 시작 때 다시 센다
  }

  /* ── 인증 UI 업데이트 ────────────────────────────── */
  function _updateAuthUI() {
    var isReal = _user && !_user.is_anonymous;
    var name = isReal
      ? ((_user.user_metadata && (_user.user_metadata.full_name || _user.user_metadata.name)) || _user.email || '계정')
      : null;

    // 데스크톱 헤더 버튼
    var btn = document.getElementById('authBtn');
    if (btn) {
      if (isReal) {
        var initial = name.charAt(0).toUpperCase();
        btn.innerHTML = '<span class="auth-avatar">' + _esc(initial) + '</span> 내 계정';
        btn.title = name;
        btn.classList.add('auth-logged');
      } else {
        btn.innerHTML = '👤 로그인';
        btn.title = '로그인하면 다른 기기에서도 이어서 사용할 수 있어요';
        btn.classList.remove('auth-logged');
      }
    }

    // 모바일 액션바 계정 버튼
    var mabAuth = document.getElementById('mabAuthBtn');
    if (mabAuth) {
      if (isReal) {
        var ini = name.charAt(0).toUpperCase();
        mabAuth.innerHTML = '<span class="auth-avatar" style="width:20px;height:20px;font-size:10px">' + _esc(ini) + '</span><span class="mab-label">계정</span>';
        mabAuth.style.color = 'var(--accent)';
      } else {
        mabAuth.innerHTML = '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg><span class="mab-label">계정</span>';
        mabAuth.style.color = '';
      }
    }

    // 모바일 더보기 시트 계정 버튼
    var mobAcc = document.getElementById('mobAccountBtn');
    if (mobAcc) {
      mobAcc.textContent = isReal ? ('✅ ' + name + ' · 계정/팀 관리') : '👤 로그인 / 계정 관리';
    }

    _updateTeamUI();
  }

  /* ── 팀 UI 업데이트 ─────────────────────────────── */
  function _updateTeamUI() {
    var badge = document.getElementById('teamBadge');
    if (!badge) return;
    if (_team) {
      badge.textContent = (_team.role === 'owner' ? '팀장' : '팀원') + ' · ' + _team.name;
      badge.style.display = 'inline-flex';
    } else {
      badge.style.display = 'none';
    }

    var sec = document.getElementById('teamSection');
    if (!sec) return;
    var isReal = _user && !_user.is_anonymous;
    if (!isReal) {
      sec.innerHTML = '<p class="team-login-hint">팀 기능은 로그인 후 사용할 수 있어요</p>';
      return;
    }
    if (_team) {
      sec.innerHTML =
        '<div class="team-info">' +
          '<div class="team-code-label">팀 코드</div>' +
          '<div class="team-code-big" id="teamCodeDisplay">' + _esc(_team.code) + '</div>' +
          '<button class="btn-team-copy" onclick="window._copyTeamCode()">코드 복사</button>' +
          (_team.role === 'owner'
            ? '<button class="btn-team-copy btn-team-games" onclick="window.openTeamGames&&window.openTeamGames()">팀 경기</button>' +
              '<button class="btn-team-leave btn-team-danger" onclick="window.dissolveTeam()">팀 해산</button>'
            : '<button class="btn-team-leave" onclick="window.leaveTeam()">팀 탈퇴</button>') +
        '</div>';
    } else {
      sec.innerHTML =
        '<div class="team-actions">' +
          '<button class="btn-team-create" onclick="window.openCreateTeam()">팀 만들기</button>' +
          '<button class="btn-team-join" onclick="window.openJoinTeam()">코드로 참가</button>' +
        '</div>' +
        '<div id="teamFormArea"></div>';
    }
  }

  /* ── OAuth 리다이렉트 여부 감지 ────────────────── */
  function _isOAuthRedirect() {
    return window.location.search.indexOf('code=') !== -1 ||
           window.location.hash.indexOf('access_token=') !== -1;
  }

  /* ── 인증 확인 (로그인 전에는 서버 전송 없음) ──────── */
  function _ensureAuth() {
    return new Promise(function (resolve) {
      var db = _client();
      if (!db) { resolve(null); return; }
      db.auth.getSession().then(function (res) {
        var sess = res.data && res.data.session;
        if (sess && sess.user && sess.user.is_anonymous) {
          db.auth.signOut();
          localStorage.removeItem('sl_cloud_uid');
          resolve(null);
          return;
        }
        if (sess && sess.user) {
          _user = sess.user;
          localStorage.setItem('sl_cloud_uid', _user.id);
          resolve(_user);
          return;
        }
        // OAuth 리다이렉트 직후면 대기 — 로그인 전에는 서버 전송 없음
        if (_isOAuthRedirect()) { resolve(null); return; }
        resolve(null);
      }).catch(function () { resolve(null); });
    });
  }

  // user_games upsert 행에 team_id 를 항상 명시한다: 현재 팀 id, 팀이 없으면 null (탈퇴·강퇴·해산 뒤에 남은 옛 팀 id 를 지운다 — sql/08 WITH CHECK).
  // 팀을 아직 모르면(조회 전·실패) 싣지 않는다: null 로 덮어 팀원의 팀 태그를 지우면 안 되므로 예전 동작 그대로 둔다.
  function _withTeam(row) {
    if (_team) row.team_id = _team.id;
    else if (_teamKnown) row.team_id = null;
    return row;
  }

  /* ── 게임 단건 upsert ───────────────────────────── */
  function _upsertGame(key, gameData) {
    return _ensureAuth().then(function (user) {
      if (!user) return false;   // 로그인 전: 전송하지 않음 (실패가 아니므로 성공 표시도 하지 않는다)
      var row = {
        user_id:    user.id,
        game_key:   key,
        team_name:  (gameData.th || '') + ' vs ' + (gameData.ta || ''),
        date:       gameData.d || null,
        data:       _withLabel(gameData, _labelOf(key)),
        updated_at: new Date(_localMod(gameData, null, key).ms || Date.now()).toISOString()   // 업로드 시각이 아니라 수정한 시각
      };
      return _client().from('user_games').upsert(_withTeam(row), { onConflict: 'user_id,game_key' }).then(function (r) {
        if (r.error) { console.warn('[Cloud] upsert:', r.error.message); throw r.error; }   // 호출부 .catch 가 실패로 처리
        return true;
      });
    });
  }

  /* ── 시작 시 양방향 머지 ──────────────────────────── */
  function _startupSync() {
    if (_startDone) return;
    _startDone = true;
    if (!_online) { _setStatus('offline'); return; }
    _setStatus('syncing');
    _syncBusy = true; _syncAt = Date.now();

    _ensureAuth().then(function (user) {
      if (!user) { _setStatus('clear'); return; }
      _updateAuthUI();
      var db    = _client();
      var saves = JSON.parse(localStorage.getItem('sl_saves') || '[]');

      var upErr = null, delFail = false, sentKeys = {}, entryOf = {};
      saves.forEach(function (s) { if (s && typeof s.key === 'string') entryOf[s.key] = s; });

      // 0. 서버의 현재 updated_at 만 먼저 읽는다. 못 읽으면(네트워크·권한·5xx) 업로드하지 않고 아래 catch 가 실패로 알린다.
      //    (예전에는 로컬 전부를 무조건 올려, 오래된 기기가 로그인하면 더 새로운 클라우드본을 덮어쓸 수 있었다)
      //    그 앞에서 팀을 먼저 확인한다(실패해도 이어서 진행) — 올리는 행에 현재 team_id 를 싣기 위해서다. 예전에는 끝에서 했다.
      var pend = _delMap();   // 이 기기에서 지웠지만 아직 서버에서 못 지운 경기 — 먼저 지우고, 못 지우면 이번에는 내려받지 않는다
      return _loadMyTeam().then(function () {
        return _deleteRows(db, user, Object.keys(pend)).then(function (res) { if (res && res.ok === false) delFail = true; },
          function (e) { delFail = true; console.warn('[Cloud] 삭제 대기 처리 실패:', e && e.message); });
      }).then(function () {
        return db.from('user_games').select('game_key,updated_at').eq('user_id', user.id);
      }).then(function (r0) {
        if (r0.error) throw r0.error;
        var remoteMs = Object.create(null);
        (r0.data || []).forEach(function (x) { if (x && typeof x.game_key === 'string') remoteMs[x.game_key] = new Date(x.updated_at).getTime() || 0; });

        // 1. 올릴 경기 고르기 — 서버에 없거나, 로컬 수정 시각이 서버보다 새로운 경기만 올린다.
        //    서버가 같거나 더 새로우면 올리지 않는다(아래 내려받기가 서버본을 가져온다). 수정 시각을 알 수 없으면 양쪽 모두 두고 로그만 남긴다
        var byKey = Object.create(null), order = [], unsent = 0, held = 0;
        saves.forEach(function (s) {
          try {
            if (!s || typeof s.key !== 'string') return;
            var gd = JSON.parse(localStorage.getItem(s.key) || 'null');
            if (!gd) return;
            var lm = _localMod(gd, s, s.key), cur = byKey[s.key];
            if (!cur) order.push(s.key);
            if (!cur || lm.ms >= cur.lm.ms) byKey[s.key] = { gd: gd, lm: lm };   // 같은 키가 두 번 있으면 더 최신 항목(한 요청에 같은 행이 두 번 들어가면 서버가 거부한다)
          } catch (e) { unsent++; }   // 깨진 JSON 등 — 읽을 수 없는 경기
        });
        var rows = [];
        order.forEach(function (k) {
          var c = byKey[k];
          if (k in remoteMs) {
            if (!c.lm.reliable) { held++; return; }
            if (c.lm.ms <= remoteMs[k]) return;
          }
          sentKeys[k] = true;
          rows.push(_withTeam({ user_id: user.id, game_key: k,
            team_name: (c.gd.th||'') + ' vs ' + (c.gd.ta||''), date: c.gd.d||null,
            data: _withLabel(c.gd, entryOf[k] && entryOf[k].label), updated_at: new Date(c.lm.reliable ? c.lm.ms : Date.now()).toISOString() }));
        });
        if (unsent) console.warn('[Cloud] startup upload: 읽을 수 없어 올리지 못한 경기 ' + unsent + '개');
        if (held) console.warn('[Cloud] startup upload: 로컬 수정 시각을 읽지 못해 서버에 있는 경기 ' + held + '개는 올리지도 덮지도 않음');

        // 업로드가 실패해도 아래 내려받기는 계속 시도하되(기존 동작), 끝에서 실패로 알린다
        if (!rows.length) return;
        return db.from('user_games').upsert(rows, { onConflict: 'user_id,game_key' }).then(function (ur) {
          if (ur && ur.error) { upErr = ur.error; console.warn('[Cloud] startup upload:', ur.error.message); }
        });
      }).then(function () {
        return db.from('user_games').select('game_key,data,updated_at').eq('user_id', user.id);
      }).then(function (r) {
        if (r.error) throw r.error;
        // 위의 네트워크 왕복 동안 저장 · 이름 바꾸기 · 삭제가 sl_saves 를 바꿨을 수 있다 → 지금 목록을 다시 읽는다(이 아래 쓰기까지는 동기 실행).
        // 예전에는 처음 읽은 목록을 끝에서 그대로 써서 그 사이 저장한 경기가 빠지고, 바꾼 이름이 돌아가고, 지운 경기가 되살아났다(후속 13번).
        // 처음 목록에 있었는데 지금 없는 키 = 동기화 도중 지운 경기 → 서버 삭제가 이미 끝나 삭제 대기에 없어도 내려받지 않는다
        var now = JSON.parse(localStorage.getItem('sl_saves') || '[]'), nowHas = {}, gone = {};
        now.forEach(function (s) { if (s && typeof s.key === 'string') nowHas[s.key] = true; });
        saves.forEach(function (s) { if (s && typeof s.key === 'string' && !nowHas[s.key]) gone[s.key] = true; });
        saves = now; entryOf = {};
        saves.forEach(function (s) { if (s && typeof s.key === 'string') entryOf[s.key] = s; });
        var existMap = {};
        saves.forEach(function (s) { if (s && typeof s.key === 'string') existMap[s.key] = true; });
        var rows = (r.data || []).filter(function (row) { return !!row && typeof row.game_key === 'string' && !pend[row.game_key] && !gone[row.game_key]; });
        var plan = _planAutoCleanup(user, rows, saves);   // 같은 경기 중복(스냅샷·정식 저장) 정리 — 계정·기기마다 한 번
        var added = 0, updated = 0, relabeled = 0, openChanged = false;
        rows.forEach(function (row) {
          var k = row.game_key;
          if (plan.skip[k]) return;   // 정리 대상 스냅샷: 내려받지도 목록에 넣지도 않는다(아래에서 변환·삭제)
          var clean = _cleanRow(k, row.data);   // 공용 검증: 형식이 맞지 않는 행(설정 키 포함)은 건너뛴다
          if (!clean) return;
          if (sentKeys[k]) return;   // 방금 올린 경기
          var loc = JSON.parse(localStorage.getItem(k) || 'null');
          var remoteTs = row.updated_at ? new Date(row.updated_at).getTime() || 0 : 0;
          var lm = _localMod(loc, entryOf[k], k);   // 로컬 수정 시각을 못 읽으면(예전 형식·없음) 서버본으로 덮어쓰지 않는다
          if (!loc || (lm.reliable && remoteTs > lm.ms)) {
            localStorage.setItem(k, JSON.stringify(_noLabel(row.data)));   // 경기 이름(saveLabel)은 목록에만 쓰고 경기 데이터에는 남기지 않는다
            if (remoteTs) _markMod(k, remoteTs);   // 서버본을 받았다 → 로컬 수정 시각 = 서버 시각(같은 시계)
            if (!existMap[k] && k.indexOf(AUTO) !== 0) {   // 자동저장 스냅샷은 복구용(⏱ 임시저장 복구)으로 로컬에만 두고 목록에는 넣지 않는다
              saves.push(clean);
              added++;
            } else if (existMap[k]) {
              updated++;
              if (k === window._curSaveKey) openChanged = true;
              // 다른 기기에서 고친(이름을 바꾼) 경기 → 그 이름으로. 이름을 싣지 않은 예전 행은 이 기기의 이름을 그대로 둔다.
              // 이름을 바꾼 적 있는 경기(labelAt)는 바꾼 이름(label · label_at, 아래 _syncLabels)을 따른다 — 내용만 고친 기기가 실어 온 예전 이름으로 돌아가지 않게
              if (_rowLabel(row.data) && entryOf[k] && !entryOf[k].labelAt && entryOf[k].label !== clean.label) { entryOf[k].label = clean.label; relabeled++; }
            }
          } else if (!lm.reliable) {
            console.warn('[Cloud] 로컬 경기 시각을 읽지 못해 병합에서 제외:', k);
          }
        });
        var cleaned = _applyAutoCleanup(plan, saves);   // 로컬 먼저 반영 (서버가 실패하면 다음 시작 때 다시 센다)
        if (added || relabeled || cleaned) localStorage.setItem('sl_saves', JSON.stringify(saves));
        if (added && typeof showToast === 'function') showToast('☁️ 클라우드에서 ' + added + '개 경기 복원됨', false);
        if (cleaned && typeof showToast === 'function') showToast('🧹 같은 경기 중복 ' + cleaned + '개 정리됨', false);
        // 지금 화면에 열린 경기가 다른 기기에서 더 새로 저장됐다 — 화면은 예전 기록이라, 이대로 저장하면 그 기기의 기록을 덮는다
        if (openChanged && typeof showToast === 'function') showToast('📲 지금 열린 경기가 다른 기기에서 바뀌었어요 · 경기 불러오기에서 다시 열어 주세요', false);
        if (added || updated || cleaned) {
          var lo = document.getElementById('loadOverlay');
          if (lo && lo.classList.contains('show') && typeof openLoad === 'function') openLoad();   // 열려 있는 목록을 다시 그린다
        }
        return _pushAutoCleanup(db, user, plan).then(function () {
          return _syncLabels(db, user);   // 실패해도 경기 동기화 결과에는 넣지 않는다(다음 동기화 때 다시 맞춘다)
        }).then(function () {
          if (upErr || delFail) _notifySyncFail(); else _syncSaved(3000);
        });
      });
    }).catch(function (e) {
      console.warn('[Cloud] startup sync error:', e);
      _notifySyncFail();
    }).then(function () { _syncBusy = false; });
  }

  // 「경기 불러오기」를 열 때 다시 맞춘다(core.js openLoad). 시작 동기화는 앱을 열 때 · 로그인할 때만 돌아,
  // 켜 둔 PC 탭에는 휴대폰에서 저장한 경기가 안 보였다. 도는 중이거나 20초 안에 돌았으면 건너뛴다(목록을 열 때마다 전체를 받지 않게)
  window.cloudSyncNow = function () {
    if (!_user || _user.is_anonymous || !_online || _syncBusy || Date.now() - _syncAt < 20000) return;
    _startDone = false;
    _startupSync();
  };

  function _gameLabel(d) {
    return (d&&d.th?d.th:'홈') + ' vs ' + (d&&d.ta?d.ta:'원정') + ' ' + (d&&d.d?d.d:'');
  }

  // 클라우드 행 검증 — core.js 의 공용 검증(_cleanSaveEntry)을 쓴다.
  // 설정 키(sl_cloud_session 등)는 통과하지 못하고, 검증 함수가 아직 없으면 안전하게 건너뛴다
  function _cleanRow(key, data) {
    return typeof window._cleanSaveEntry === 'function'
      ? window._cleanSaveEntry({ key: key, label: _rowLabel(data) || _gameLabel(data), ts: (data && data.ts) || 0 }, _noLabel(data)) : null;
  }

  // 경기 이름(sl_saves 의 label)은 기기마다 따로였다 — 같은 경기가 휴대폰과 PC 에서 다른 이름으로 보였다.
  // 올릴 때 data.saveLabel 로 함께 싣고, 내려받을 때 목록 이름으로 쓴다. 로컬 경기 데이터에는 남기지 않는다.
  // 이름 바꾸기는 내용을 올리지 않으므로 따로 오간다(아래 label · label_at)
  function _entryOf(key) {
    var e = null;
    try { JSON.parse(localStorage.getItem('sl_saves') || '[]').forEach(function (s) { if (s && s.key === key) e = s; }); } catch (x) { /* 깨진 목록 */ }
    return e;
  }
  function _labelOf(key) { var e = _entryOf(key); return e && typeof e.label === 'string' ? e.label : ''; }

  /* ── 경기 이름 바꾸기 (user_games.label · label_at, sql/14) ─────────────
     이름 바꾸기(core.js renameGame)는 경기 내용을 올리지 않는다 — 내용이 오래된 기기가 서버의 더 새로운 기록을 덮지 않게(data · updated_at 은 그대로).
     이름과 바꾼 시각(sl_saves 항목의 labelAt)만 따로 올리고, 시작 동기화 끝에 서로 맞춘다: 서버 label_at 이 더 새로우면 그 이름으로,
     이 기기가 더 새로우면(로그인 전 · 오프라인 · 실패로 못 올린 이름) 올린다.
     sql/14 적용 전(열 없음)이면 조회가 실패한다 — 경고만 남기고 경기 동기화는 그대로 끝낸다 */
  function _pushLabel(db, user, s) {
    return db.from('user_games').update({ label: s.label, label_at: new Date(s.labelAt).toISOString() })
      .eq('user_id', user.id).eq('game_key', s.key).then(function (r) { if (r && r.error) throw r.error; });
  }
  function _syncLabels(db, user) {
    return db.from('user_games').select('game_key,label,label_at').eq('user_id', user.id).then(function (r) {
      if (r.error) throw r.error;
      var remote = Object.create(null), saves = JSON.parse(localStorage.getItem('sl_saves') || '[]'), got = 0, send = [];
      (r.data || []).forEach(function (x) { if (x && typeof x.game_key === 'string') remote[x.game_key] = x; });
      saves.forEach(function (s) {
        var x = s && typeof s.key === 'string' && remote[s.key];
        if (!x) return;   // 서버에 없는 경기(올리기 실패 등) — 다음 동기화 때 맞춘다
        var at = x.label_at ? new Date(x.label_at).getTime() || 0 : 0, mine = Number(s.labelAt) || 0;
        var l = typeof x.label === 'string' ? x.label.trim() : '';
        if (l && at > mine) { s.label = l; s.labelAt = at; got++; }
        else if (mine > at && typeof s.label === 'string' && s.label) send.push(s);
      });
      if (got) {
        localStorage.setItem('sl_saves', JSON.stringify(saves));
        var lo = document.getElementById('loadOverlay');
        if (lo && lo.classList.contains('show') && typeof openLoad === 'function') openLoad();   // 열려 있는 목록을 다시 그린다
      }
      return Promise.all(send.map(function (s) { return _pushLabel(db, user, s); }));
    }).catch(function (e) { console.warn('[Cloud] 경기 이름 동기화 건너뜀:', e && e.message); });
  }
  function _withLabel(gd, label) { return typeof label === 'string' && label ? Object.assign({}, gd, { saveLabel: label }) : gd; }
  function _rowLabel(d) { var l = d && d.saveLabel; return typeof l === 'string' ? l.trim() : ''; }
  function _noLabel(d) {
    if (!d || typeof d !== 'object' || !('saveLabel' in d)) return d;
    var c = Object.assign({}, d); delete c.saveLabel; return c;
  }

  /* ── 팀 정보 로드 ──────────────────────────────── */
  function _loadMyTeam() {
    if (!_user || _user.is_anonymous) return Promise.resolve();
    var db = _client();
    _teamKnown = false;   // 조회가 오류 없이 끝나야 true (아래) — 그 전·실패 때는 모르는 상태
    // 내가 팀장인 팀 확인
    return db.from('teams').select('*').eq('owner_id', _user.id).maybeSingle().then(function (r) {
      if (r.error) throw r.error;
      if (r.data) {
        _teamKnown = true;
        _team = Object.assign({}, r.data, { role: 'owner' });
        _updateTeamUI();
        _subscribeTeam(_team.id);
        return;
      }
      // 내가 멤버인 팀 확인
      return db.from('team_members').select('team_id, teams(*)').eq('user_id', _user.id).maybeSingle().then(function (r2) {
        if (r2.error) throw r2.error;
        _teamKnown = true;
        if (r2.data && r2.data.teams) {
          _team = Object.assign({}, r2.data.teams, { role: 'member' });
          _updateTeamUI();
          _subscribeTeam(_team.id);
        } else if (_team) {   // 서버에는 팀이 없는데 옛 _team 이 남아 있다(해산·강퇴 뒤 같은 페이지에서 재조회) → 비운다
          _team = null;
          if (_rtChannel) { db.removeChannel(_rtChannel); _rtChannel = null; }
          _updateTeamUI();
        }
      });
    }).catch(function (e) { console.warn('[Cloud] loadMyTeam:', e && e.message); });
  }

  /* ── Realtime 구독 ──────────────────────────────── */
  function _subscribeTeam(teamId) {
    if (_rtChannel) { _client().removeChannel(_rtChannel); _rtChannel = null; }
    var db = _client();
    if (!db) return;
    var ch = db.channel('team_games_' + teamId)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'user_games',
        filter: 'team_id=eq.' + teamId
      }, function (payload) {
        _onTeamGameUpdate(payload.new);       // 기존 동작과 가드(열린 경기 합치기 · 내 행만 localStorage)는 그대로
        _onTeamGameUpdateList(payload.new);   // 팀장 화면의 열린 목록 갱신(아래) — 별개
      });
    // 새 경기(INSERT)는 팀장 화면("팀 경기")에서만 쓴다 — 팀원의 클라이언트는 구독하지 않는다
    if (_team && _team.role === 'owner') {
      ch = ch.on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'user_games',
        filter: 'team_id=eq.' + teamId
      }, function (payload) {
        _onTeamGameInsert(payload.new);
      });
    }
    _rtChannel = ch.subscribe();
  }

  // 팀장 화면(js/features/teamgames.js)으로 넘길 뿐 localStorage 에는 쓰지 않는다. 내 경기와 검증을 통과하지 못한 행(설정 키 등)은 버린다
  function _onTeamGameInsert(row) {
    if (!row || !row.game_key || !_user || row.user_id === _user.id) return;
    if (!_cleanRow(row.game_key, row.data)) return;
    var teamId = _team && _team.id;
    var deliver = function () {
      row.display_name = _names[row.user_id] || null;
      if (typeof window._slTeamGameInsert === 'function') window._slTeamGameInsert(row);
    };
    // 목록을 연 뒤에 가입한 팀원의 첫 경기라면 이름을 한 번 더 가져온다(실패해도 경기는 이름 없이 넘긴다)
    if (!(row.user_id in _names) && teamId) _fetchMemberNames(teamId).then(deliver, deliver); else deliver();
  }

  // 팀장 화면: 열린 목록에 같은 경기(user_id + game_key)가 이미 있으면 타석(=타석 수 · AVG)만 갱신한다 — 없는 경기는 무시(새 행은 INSERT 만).
  // 팀장이 아니면 · 내 경기 · 검증을 통과하지 못한 행은 버린다. localStorage 에는 쓰지 않는다
  function _onTeamGameUpdateList(row) {
    if (!_team || _team.role !== 'owner') return;
    if (!row || !row.game_key || !_user || row.user_id === _user.id) return;
    if (!_cleanRow(row.game_key, row.data)) return;
    if (typeof window._slTeamGameUpdate === 'function') window._slTeamGameUpdate(row);
  }

  /* 팀장용 "팀 경기" 목록: 팀원의 경기만(내 경기 제외), 수정 시각 최신순 최대 50개. 읽기만 한다.
     sql/11(팀장 읽기 권한)이 없으면 RLS 때문에 팀장은 팀원 행을 읽지 못해 빈 목록이 된다.
     ponytail: data 전체(타석 포함)를 내려받아 화면에서 요약한다 — 팀이 커지면 서버 요약(RPC)으로 바꾼다 */
  window._slLoadTeamGames = function () {
    if (!_user || !_team || _team.role !== 'owner') return Promise.resolve({ team: null, rows: [] });
    var team = { id: _team.id, name: _team.name }, db = _client();
    return Promise.all([
      db.from('user_games').select('id,user_id,game_key,team_name,date,data,updated_at')
        .eq('team_id', team.id).neq('user_id', _user.id)
        .order('updated_at', { ascending: false }).limit(50),
      _fetchMemberNames(team.id)
    ]).then(function (res) {
      var r = res[0];
      if (r.error) throw r.error;
      var rows = (r.data || []).filter(function (x) { return x && x.game_key && _cleanRow(x.game_key, x.data); });
      rows.forEach(function (x) { x.display_name = _names[x.user_id] || null; });
      return { team: team, rows: rows };
    });
  };

  /* 코치 대시보드(js/features/coachdash.js)용: 팀장 본인이 기록한 팀 경기(team_id = 우리 팀)만, 수정 시각 최신순 최대 50개. 읽기만 한다.
     "팀 경기" 목록(위)은 팀원 경기만 보여주므로 따로 가져온다 — 목록 모드에서는 부르지 않는다. 행에는 mine: true 를 붙인다(대시보드가 "나(팀장)"으로 표시) */
  window._slLoadTeamOwnGames = function () {
    if (!_user || !_team || _team.role !== 'owner') return Promise.resolve({ team: null, rows: [] });
    var team = { id: _team.id, name: _team.name };
    return _client().from('user_games').select('id,user_id,game_key,team_name,date,data,updated_at')
      .eq('team_id', team.id).eq('user_id', _user.id)
      .order('updated_at', { ascending: false }).limit(50)
      .then(function (r) {
        if (r.error) throw r.error;
        var rows = (r.data || []).filter(function (x) { return x && x.game_key && _cleanRow(x.game_key, x.data); });
        rows.forEach(function (x) { x.mine = true; x.display_name = null; });
        return { team: team, rows: rows };
      });
  };

  /* 팀원이 가입할 때 정한 이름(team_members.display_name, sql/13). 팀장만 팀원 행을 읽는다(02 의 team_members_select).
     조회가 실패하거나 컬럼이 아직 없어도(13 적용 전) 목록은 막지 않는다 → 이름이 없는 것으로 보고 임시 표시를 쓴다 */
  var _names = {};   // { user_id: display_name | null }
  function _fetchMemberNames(teamId) {
    return _client().from('team_members').select('user_id,display_name').eq('team_id', teamId).then(function (m) {
      _names = {};
      if (!m.error) (m.data || []).forEach(function (x) { _names[x.user_id] = x.display_name || null; });
    }, function () { _names = {}; });
  }

  function _onTeamGameUpdate(row) {
    if (!row || !row.game_key || !row.data) return;
    if (!_cleanRow(row.game_key, row.data)) return;   // 공용 검증: 설정 키(sl_cloud_session 등) 덮어쓰기 차단
    // 현재 열려있는 경기와 같은 key면 live 업데이트
    var curKey = (window.AS && AS.curGame) ? AUTO + AS.curGame : window._autoKey;   // 내가 올리는 키(cloudAutoSyncRecord)와 같은 규칙
    if (row.game_key === curKey && window.AS) {
      // 원격 타구를 로컬에 머지 (내 타구는 덮어쓰지 않음)
      var remoteAbs = row.data.abs || [];
      var localIds = new Set((AS.abs || []).map(function (a) { return a.id; }));
      var newAbs = remoteAbs.filter(function (a) { return !localIds.has(a.id); });
      if (newAbs.length) {
        AS.abs = (AS.abs || []).concat(newAbs);
        if (typeof updateAll === 'function') updateAll();
        if (typeof showToast === 'function') showToast('🔴 팀원이 ' + newAbs.length + '개 타구 추가', false);
      }
    }
    // localStorage 업데이트 — 내 행(다른 기기에서 올린 것)만. 팀원의 경기는 내 저장 목록에 없는 채로 쌓이기만 하므로 쓰지 않는다
    // (user_id 를 모르면 쓰지 않는다). 저장이 실패해도(용량 초과·깨진 값) 콜백은 throw 하지 않고 내 저장은 그대로 둔다.
    if (!_user || row.user_id !== _user.id) return;
    if (_delMap()[row.game_key]) return;   // 이 기기에서 지운 경기 — 서버에서 아직 못 지웠어도 되살리지 않는다
    try {
      var loc = JSON.parse(localStorage.getItem(row.game_key) || 'null');
      var remoteTs = row.updated_at ? new Date(row.updated_at).getTime() || 0 : 0;
      var lm = _localMod(loc, null, row.game_key);   // 로컬 수정 시각을 못 읽으면 덮어쓰지 않는다
      if (!loc || (lm.reliable && remoteTs > lm.ms)) {
        localStorage.setItem(row.game_key, JSON.stringify(_noLabel(row.data)));
        if (remoteTs) _markMod(row.game_key, remoteTs);
      }
    } catch (e) { console.warn('[Cloud] team game local save:', e && e.message); }
  }

  /* ── 인증 상태 변경 감지 ─────────────────────────── */
  function _initAuthListener() {
    var db = _client();
    if (!db) return;
    db.auth.onAuthStateChange(function (event, session) {
      var prevAnon = !_user || _user.is_anonymous;
      _user = session ? session.user : null;
      _updateAuthUI();

      if (event === 'SIGNED_IN' && _user && !_user.is_anonymous) {
        localStorage.setItem('sl_cloud_uid', _user.id);
        // OAuth 코드 파라미터 URL에서 제거 (만료된 코드로 재교환 방지)
        if (window.location.search.indexOf('code=') !== -1) {
          var cleanUrl = window.location.pathname + window.location.hash;
          window.history.replaceState(null, '', cleanUrl);
        }
        _startDone = false;
        setTimeout(function () {
          _startupSync();
          _closeLoginModal();
          if (prevAnon && typeof showToast === 'function') {
            showToast('✅ 로그인 완료! 이제 다른 기기에서도 이어서 사용할 수 있어요', false);
          }
        }, 500);
      }
      if (event === 'SIGNED_OUT') {
        _team = null; _teamKnown = false;   // 다음 계정의 팀은 조회 전까지 모른다 → 그 사이 upsert 에 team_id 를 싣지 않는다
        if (window._slTeamGamesReset) window._slTeamGamesReset();   // 팀장 화면에 남은 팀원 경기를 지운다
        _names = {};
        if (_rtChannel) { _client().removeChannel(_rtChannel); _rtChannel = null; }
        _startDone = false;
        setTimeout(_startupSync, 300);
      }
    });
  }

  /* ── 온라인/오프라인 감지 ────────────────────────── */
  window.addEventListener('online', function () {
    _online = true;
    if (_pendSync) { _pendSync = false; _startDone = false; _startupSync(); }
    else { _setStatus('saved'); setTimeout(function () { _setStatus('clear'); }, 2000); }
  });
  window.addEventListener('offline', function () {
    _online = false;
    clearTimeout(_debTimer);
    // 올리기 전이던 저장은 연결되면 시작 동기화가 올린다 (로컬이 더 새로우면 올리는 규칙 그대로)
    var waiting = Object.keys(_saveTimers);
    waiting.forEach(function (k) { clearTimeout(_saveTimers[k]); });
    _saveTimers = {};
    if (waiting.length) _pendSync = true;
    _setStatus('offline');
  });

  /* ── 모달 헬퍼 ──────────────────────────────────── */
  function _closeLoginModal() {
    var m = document.getElementById('loginModal');
    if (m) m.classList.remove('show');
  }

  /* ═══════════════════════════════════════════════
     외부 인터페이스
  ═══════════════════════════════════════════════ */

  /* saveGame() → core.js cloudSave → _cloudSaveUser(key, data): 로그인 계정 클라우드(user_games)에 올린다
     (core.js 가 window.cloudSave 를 같은 이름으로 다시 정의하므로, core.js 는 이 함수를 _cloudSaveUser 로 부른다) */
  window.cloudSave = window._cloudSaveUser = function (key, data) {
    if (!_user || _user.is_anonymous) return;   // 로그인 전: 올리지 않는다 — 수정 시각은 core.js 가 기록했으니 로그인하면 시작 동기화가 올린다
    if (!_online) { _pendSync = true; return; }
    var uid = _user.id;
    clearTimeout(_saveTimers[key]);   // 같은 경기를 3초 안에 다시 저장하면 마지막 것만 올린다 — 다른 경기 · 실시간 기록 동기화는 건드리지 않는다
    _setStatus('syncing');
    _saveTimers[key] = setTimeout(function () {
      delete _saveTimers[key];
      if (!_user || _user.id !== uid) { _setStatus('clear'); return; }   // 그사이 로그아웃 · 다른 계정 — 그 계정의 시작 동기화가 처리한다
      _upsertGame(key, data)
        .then(function (ok) { if (ok) _syncSaved(3000); else _setStatus('clear'); })
        .catch(_notifySyncFail);
    }, 3000);
  };

  /* renameGame() → core.js cloudSave(…, labelOnly) → _cloudSaveLabel(key): 바꾼 이름과 그 시각만 올린다(경기 내용 · 수정 시각은 그대로).
     로그인 전 · 오프라인 · 실패면 시작 동기화(_syncLabels)가 이 기기의 더 새로운 이름을 올린다 */
  window._cloudSaveLabel = function (key) {
    if (!_user || _user.is_anonymous) return;
    if (!_online) { _pendSync = true; return; }
    var s = _entryOf(key);
    if (!s || !s.labelAt || typeof s.label !== 'string' || !s.label) return;
    _ensureAuth().then(function (user) {
      if (user) return _pushLabel(_client(), user, s).then(function () { _syncSaved(2000); });
    }).catch(_notifySyncFail);
  };

  /* deleteGame() → cloudDeleteGame(key): 로그인 계정 클라우드(user_games)에서도 지운다. 못 지우면 대기 목록에 남겨 시작 동기화가 처리한다.
     그 경기를 열어 둔 동안 cloudAutoSyncRecord 가 올린 실시간 스냅샷 행(sl_auto_<뒷부분>, core.js restoreGame 의 AS.curGame 규칙)도 함께 지운다 —
     목록에는 안 보이지만 서버에 남아 쌓였다. 지운 경기가 아직 화면에 열려 있으면 다음 타석 기록 때 같은 키가 다시 생기는데 이는 정상이다 */
  window.cloudDeleteGame = function (key) {
    if (typeof key !== 'string' || !key) return Promise.resolve({ ok: true, n: 0 });
    var keys = [key, AUTO + key.replace(/^sl_(?:auto_)?/, '')];   // 그 경기의 실시간 스냅샷 행도 (main)
    if (keys[1] === key) keys.pop();
    _markDel(keys);
    if (!_online) { _pendSync = true; return Promise.resolve({ ok: true, n: 0, queued: true }); }
    return _ensureAuth().then(function (user) {
      if (!user) return { ok: true, n: 0, skipped: true };   // 로그인 전: 서버에 없다(로그인하면 시작 동기화가 대기 목록을 처리한다)
      return _deleteRows(_client(), user, keys);   // 서버에 있는 것만 지우고, 있는데 못 지운 것만 실패로 센다
    }).then(function (res) {
      if (res && res.ok === false) _notifyDeleteFail();   // 0행 삭제(권한) — 대기 목록에 남아 다음 동기화 때 다시 지운다
      return res;
    }, function (e) {
      console.warn('[Cloud] delete:', e && e.message);
      _notifyDeleteFail();
      return { ok: false, n: 0, failed: keys, error: e };
    });
  };

  /* updateAll() → 타구 기록 시 디바운스 3초 자동 동기화 */
  // 공유받아 보기만 하는 경기(core.js _sharedViewActive)는 올리지 않는다 — 호출 때 한 번, 3초 뒤 올리기 직전에 한 번(그 사이 공유 경기로 바뀔 수 있다)
  function _viewingShared() { return typeof window._sharedViewActive === 'function' && window._sharedViewActive(); }
  window.cloudAutoSyncRecord = function () {
    if (!_online || !window.AS || !(AS.abs && AS.abs.length)) {
      if (!_online) _pendSync = true;
      return;
    }
    if (_viewingShared()) return;
    clearTimeout(_debTimer);
    _debTimer = setTimeout(function () {
      if (_viewingShared()) return;
      if (!AS.curGame) AS.curGame = Date.now();   // 경기마다 키 하나(core.js _doAutoSave 와 같은 규칙) — 비어 있으면 타석마다 새 행이 생겨 서버에 스냅샷이 쌓였다
      var key = AUTO + AS.curGame;
      _upsertGame(key, {
        abs: AS.abs, hs: AS.hs, as: AS.as, ts: Date.now(),
        th: (document.getElementById('tHome')||{}).value || '홈팀',
        ta: (document.getElementById('tAway')||{}).value || '원정팀',
        home_lineup: AS.home_lineup, away_lineup: AS.away_lineup,
        zoneHistory: AS.zoneHistory || {}, pitchers: AS.pitchers || [],
        d: new Date().toLocaleDateString('ko-KR')
      }).then(function (ok) {
        if (ok) _syncSaved(2000); else _setStatus('clear');
      }).catch(_notifySyncFail);
    }, 3000);
  };

  /* 로그인 모달 열기 */
  window.openLoginModal = function () {
    var isReal = _user && !_user.is_anonymous;
    if (isReal) {
      var pm = document.getElementById('profileModal');
      if (pm) {
        var nm = _user.user_metadata && (_user.user_metadata.full_name || _user.user_metadata.name);
        var em = _user.email || '';
        var el = document.getElementById('profileName');
        var ee = document.getElementById('profileEmail');
        if (el) el.textContent = nm || em || '계정';
        if (ee) ee.textContent = em;
        _updateTeamUI();
        pm.classList.add('show');
      }
    } else {
      var lm = document.getElementById('loginModal');
      if (lm) {
        var inp = document.getElementById('magicEmailInput');
        if (inp) inp.value = '';
        var msg = document.getElementById('magicMsg');
        if (msg) { msg.textContent = ''; msg.className = 'magic-msg'; }
        var th = document.getElementById('loginTeamHint');
        if (th) th.hidden = true;   // 팀 공유 진입(openTeamShare)이 아닌 일반 로그인에서는 숨김
        lm.classList.add('show');
      }
    }
  };

  /* "팀 만들기 · 팀원과 기록 공유" 진입점(그 밖의 기능 · 경기설정 탭). 이 기기 전용 로컬 팀(openTeamCreate)이 아니라 클라우드 팀으로 보낸다.
     로그인 상태면 내 계정 창을 열어 팀 영역(#teamSection)을 보여주고, 아니면 "팀 공유는 로그인이 필요해요" 안내가 붙은 로그인 창을 연다.
     열기만 한다 — 서버 요청은 로그인한 뒤 팀 만들기·참가 버튼을 눌러야 나간다 */
  window.openTeamShare = function () {
    window.openLoginModal();
    if (_user && !_user.is_anonymous) {
      var sec = document.getElementById('teamSection');
      if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: 'nearest' });
    } else {
      var th = document.getElementById('loginTeamHint');
      if (th) th.hidden = false;
    }
  };

  /* Google OAuth */
  window.signInWithGoogle = function () {
    var db = _client();
    if (!db) return;
    var redirect = window.location.href.split('?')[0].split('#')[0];
    var go = function () {
      db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect, queryParams: { prompt: 'select_account' } } });
    };
    // 서버(Supabase 프로젝트)가 일시 중지되면 로그인 페이지로 넘어가지 못하고 브라우저 오류 화면만 남으므로 먼저 연결 확인
    var msg = document.getElementById('magicMsg');
    if (msg) { msg.textContent = '연결 확인 중...'; msg.className = 'magic-msg'; }
    fetch(SURL + '/auth/v1/settings', { headers: { apikey: SKEY } }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      if (msg) { msg.textContent = ''; }
      go();
    }).catch(function () {
      var t = '서버에 연결할 수 없어요 — Supabase 프로젝트가 일시 중지됐을 수 있어요. 관리자가 대시보드에서 복구(Restore)해야 합니다';
      if (msg) { msg.textContent = t; msg.className = 'magic-msg error'; }
      else if (typeof showToast === 'function') showToast(t, false);
    });
  };

  /* 이메일 매직링크 */
  window.sendMagicLink = function () {
    var inp = document.getElementById('magicEmailInput');
    var msg = document.getElementById('magicMsg');
    if (!inp || !msg) return;
    var email = inp.value.trim();
    if (!email || !email.includes('@')) {
      msg.textContent = '올바른 이메일을 입력해 주세요';
      msg.className = 'magic-msg error';
      return;
    }
    var db = _client();
    if (!db) return;
    msg.textContent = '전송 중...';
    msg.className = 'magic-msg';
    var redirect = window.location.href.split('?')[0].split('#')[0];
    var prom;
    if (_user && _user.is_anonymous) {
      prom = db.auth.linkIdentity({ provider: 'email', email: email, options: { emailRedirectTo: redirect } });
    } else {
      prom = db.auth.signInWithOtp({ email: email, options: { shouldCreateUser: true, emailRedirectTo: redirect } });
    }
    prom.then(function (r) {
      if (r && r.error) {
        msg.textContent = '오류: ' + r.error.message;
        msg.className = 'magic-msg error';
      } else {
        msg.textContent = '📧 이메일을 확인해 주세요! 링크를 클릭하면 자동으로 로그인됩니다.';
        msg.className = 'magic-msg ok';
        inp.value = '';
      }
    }).catch(function (e) {
      msg.textContent = '오류: ' + (e && e.message || '알 수 없는 오류');
      msg.className = 'magic-msg error';
    });
  };

  /* 로그아웃 */
  window.cloudSignOut = function () {
    var pm = document.getElementById('profileModal');
    if (pm) pm.classList.remove('show');
    var db = _client();
    if (!db) return;
    db.auth.signOut().then(function () {
      _user = null;
      _team = null; _teamKnown = false;
      _updateAuthUI();
      _startDone = false;
      setTimeout(_startupSync, 300);
      if (typeof showToast === 'function') showToast('로그아웃됐습니다', false);
    });
  };

  window.closeLoginModal = _closeLoginModal;

  /* 로그인 상태 확인 (저장 방식 선택 시트에서 사용) */
  window._cloudIsLoggedIn = function () {
    return !!((_user && !_user.is_anonymous));
  };

  /* ──────────────────────────────────────────────
     팀 기능
  ────────────────────────────────────────────── */

  function _rand6() {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var code = '';
    for (var i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return code;
  }

  window.openCreateTeam = function () {
    var area = document.getElementById('teamFormArea');
    if (!area) return;
    area.innerHTML =
      '<div class="team-form">' +
        '<input id="teamNameInput" type="text" placeholder="팀 이름 입력" class="magic-input" maxlength="20">' +
        '<button class="btn-magic" onclick="window.createCloudTeam()">팀 생성</button>' +
        '<div id="teamFormMsg" class="magic-msg"></div>' +
      '</div>';
    setTimeout(function () {
      var el = document.getElementById('teamNameInput');
      if (el) el.focus();
    }, 100);
  };

  window.openJoinTeam = function () {
    var area = document.getElementById('teamFormArea');
    if (!area) return;
    area.innerHTML =
      '<div class="team-form">' +
        // id 는 cloudTeamCodeInput: index.html 의 "팀 코드로 경기 공유" 입력칸(teamCodeInput, games 용)과 겹치면 getElementById 가 그쪽을 먼저 돌려준다
        '<input id="cloudTeamCodeInput" type="text" placeholder="6자리 팀 코드 입력" class="magic-input" maxlength="6" ' +
          'style="text-transform:uppercase" oninput="this.value=this.value.toUpperCase()">' +
        // 팀에서 쓸 이름(sql/13 team_members.display_name): 팀장의 "팀 경기"에 보인다. 구글 계정 이름은 보내지 않는다(유소년 팀은 선수가 미성년자)
        '<input id="cloudTeamNameInput" type="text" placeholder="예: #7 김OO" aria-label="팀에서 쓸 이름" class="magic-input" maxlength="20">' +
        '<div class="magic-msg">팀장에게 보이는 이름이에요. 계정 이름은 팀에 공개되지 않아요</div>' +
        '<button class="btn-magic" onclick="window.joinTeam()">참가하기</button>' +
        '<div id="teamFormMsg" class="magic-msg"></div>' +
      '</div>';
    setTimeout(function () {
      var el = document.getElementById('cloudTeamCodeInput');
      if (el) el.focus();
    }, 100);
  };

  // 팀 만들기 오류 문구 — 한 사람당 팀 하나(sql/10): 이미 소유한 팀이 있으면 owner_id unique 위반(23505), 다른 팀의 팀원이면 teams_insert 거부(42501).
  // 23505 는 팀 코드 충돌일 수도 있어서 owner_id 가 걸린 위반일 때만 이 문구를 쓴다(PostgREST 는 details 에 "Key (owner_id)=..." 를 담는다)
  function _createTeamErrText(e) {
    if (e && e.code === '23505' && /owner_id/.test((e.details || '') + ' ' + (e.message || ''))) return '이미 만든 팀이 있어요. 팀은 한 사람당 하나만 만들 수 있어요';
    if (e && e.code === '42501') return '이미 다른 팀에 속해 있어서 팀을 만들 수 없어요. 탈퇴 후 다시 시도해 주세요';
    return '오류: ' + (e && e.message || '알 수 없는 오류');
  }

  window.createCloudTeam = function () {
    var nameEl = document.getElementById('teamNameInput');
    var msgEl  = document.getElementById('teamFormMsg');
    if (!nameEl || !msgEl) return;
    var name = nameEl.value.trim();
    if (!name) { msgEl.textContent = '팀 이름을 입력해 주세요'; msgEl.className = 'magic-msg error'; return; }
    if (!_user || _user.is_anonymous) { msgEl.textContent = '로그인이 필요합니다'; msgEl.className = 'magic-msg error'; return; }
    msgEl.textContent = '생성 중...'; msgEl.className = 'magic-msg';
    var db = _client();
    var code = _rand6();
    db.from('teams').insert({ code: code, owner_id: _user.id, name: name })
      .select().single()
      .then(function (r) {
        if (r.error) { msgEl.textContent = _createTeamErrText(r.error); msgEl.className = 'magic-msg error'; return; }
        _team = Object.assign({}, r.data, { role: 'owner' });
        _updateTeamUI();
        _subscribeTeam(_team.id);
        if (typeof showToast === 'function') showToast('🎉 팀 "' + name + '" 생성 완료! 코드: ' + code, false);
      }).catch(function (e) {
        msgEl.textContent = '오류: ' + (e && e.message || '알 수 없는 오류');
        msgEl.className = 'magic-msg error';
      });
  };

  window.joinTeam = function () {
    var codeEl = document.getElementById('cloudTeamCodeInput');
    var msgEl  = document.getElementById('teamFormMsg');
    if (!codeEl || !msgEl) return;
    var code = codeEl.value.trim().toUpperCase();
    if (code.length !== 6) { msgEl.textContent = '6자리 코드를 입력해 주세요'; msgEl.className = 'magic-msg error'; return; }
    var nameEl = document.getElementById('cloudTeamNameInput');
    var myName = nameEl ? nameEl.value.trim() : '';
    if (!myName) { msgEl.textContent = '팀에서 쓸 이름을 입력해 주세요'; msgEl.className = 'magic-msg error'; return; }   // 서버 요청 없음
    if (myName.length > 20) { msgEl.textContent = '이름은 20자 이하로 입력해 주세요'; msgEl.className = 'magic-msg error'; return; }
    if (!_user || _user.is_anonymous) { msgEl.textContent = '로그인이 필요합니다'; msgEl.className = 'magic-msg error'; return; }
    msgEl.textContent = '참가 중...'; msgEl.className = 'magic-msg';
    var db = _client();
    // 가입 전(비팀원)에는 RLS 때문에 teams 를 직접 읽을 수 없고, team_members 에 직접 insert 하지도 않는다(sql/09 에서 정책 삭제).
    // 코드가 정확히 일치할 때만 가입 처리하고 id / name / is_owner 를 돌려주는 RPC 사용 (sql/08_team_write_guards.sql).
    // 이미 팀원이면 같은 행을 그대로 돌려준다(예전의 23505 처리가 필요 없다)
    // 다른 팀에 속해 있으면 RPC 가 한국어 메시지로 예외(P0001)를 던진다(sql/10) — 그 메시지를 그대로 보여준다
    // 이름과 함께 부르는 2인자 오버로드(sql/13). 이름이 비었거나 20자를 넘으면 서버도 P0001 로 거부한다
    db.rpc('join_team_by_code', { p_code: code, p_name: myName }).then(function (r) {
      if (r.error) { msgEl.textContent = r.error.code === 'P0001' ? r.error.message : '오류: ' + r.error.message; msgEl.className = 'magic-msg error'; return; }
      var found = r.data && r.data[0];
      if (!found) { msgEl.textContent = '팀 코드를 찾을 수 없어요'; msgEl.className = 'magic-msg error'; return; }
      if (found.is_owner) { msgEl.textContent = '내가 만든 팀이에요'; msgEl.className = 'magic-msg error'; return; }
      _team = { id: found.id, name: found.name, code: code, role: 'member' };
      _updateTeamUI();
      _subscribeTeam(_team.id);
      if (typeof showToast === 'function') showToast('✅ "' + found.name + '" 팀에 참가했어요!', false);
    }).catch(function (e) {
      msgEl.textContent = '오류: ' + (e && e.message || '알 수 없는 오류');
      msgEl.className = 'magic-msg error';
    });
  };

  window.leaveTeam = function () {
    if (!_team || !_user) return;
    if (!confirm('팀에서 탈퇴할까요?')) return;
    var db = _client();
    db.from('team_members').delete().eq('team_id', _team.id).eq('user_id', _user.id).then(function () {
      var name = _team.name;
      _team = null; _teamKnown = true;   // 팀이 없다는 걸 안다 → 이후 upsert 는 team_id: null
      if (_rtChannel) { db.removeChannel(_rtChannel); _rtChannel = null; }
      _updateTeamUI();
      if (typeof showToast === 'function') showToast('"' + name + '" 팀에서 탈퇴했습니다', false);
    });
  };

  window.dissolveTeam = function () {
    if (!_team || !_user || _team.role !== 'owner') return;
    if (!confirm('팀을 해산할까요? 팀원 모두 탈퇴됩니다.')) return;
    var db = _client();
    db.from('teams').delete().eq('id', _team.id).then(function () {
      var name = _team.name;
      _team = null; _teamKnown = true;
      if (_rtChannel) { db.removeChannel(_rtChannel); _rtChannel = null; }
      _updateTeamUI();
      if (typeof showToast === 'function') showToast('"' + name + '" 팀이 해산됐습니다', false);
    });
  };

  window._copyTeamCode = function () {
    if (!_team) return;
    navigator.clipboard.writeText(_team.code).then(function () {
      if (typeof showToast === 'function') showToast('팀 코드 ' + _team.code + ' 복사됨!', false);
    });
  };

  /* ── 앱 시작 ─────────────────────────────────────── */
  // OAuth 리다이렉트 후 URL 해시 토큰을 즉시 감지하기 위해 클라이언트를 바로 생성
  _client();

  document.addEventListener('DOMContentLoaded', function () {
    if (!_online) _setStatus('offline');
    var db = _client();
    if (db) _initAuthListener();
    setTimeout(_startupSync, 1500);
    // 동작 분석의 「앱에서 로그인하기」(js/motion/page-sync.js) → 로그인 창을 바로 연다. 새로고침할 때마다 다시 뜨지 않게 주소에서 지운다
    if (/[?&]app=login\b/.test(location.search)) {
      history.replaceState(history.state, '', location.pathname);
      _ensureAuth().then(function () { window.openLoginModal(); });
    }
  });

})();
