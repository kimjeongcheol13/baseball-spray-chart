// 구위 · 타구 점수(베타): js/motion/stuff.js — 잰 공 숫자를 공개된 같은 나이 평균과 견준다(100 = 평균)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var S;
  var ball = function (value) { return { value: value }; };

  test('(준비) 구위 점수 모듈을 불러온다', async function () {
    S = await import('/js/motion/stuff.js?v=12');
    ok(S.pitchCompare && S.batCompare && S.ballValue, '모듈 로드');
  });

  test('투수: 14세 오른손 평균과 같으면 100 (72 mph = 116 km/h · 1795 rpm)', async function () {
    var r = S.pitchCompare({ speed: ball({ kmh: 116 }), spin: ball({ rpm: 1795 }) }, '14', 'R');
    eq(r.rows.map(function (x) { return [x.key, x.avg, x.plus]; }), [['speed', 116, 100], ['spin', 1795, 100]], '줄');
    eq(r.score, 100, '점수');
    eq(S.pitchCompare({ speed: ball({ kmh: 127.6 }) }, '14', 'R').score, 110, '10% 빠르면 110');
  });

  test('투수: 휨은 점수에 안 넣고 평균과의 차이만 — 왼손은 팔 쪽 + 로 뒤집는다', async function () {
    var r = S.pitchCompare({ move: ball({ arm: 15, ivb: 30 }) }, '14', 'L');
    eq(r.rows.map(function (x) { return [x.key, x.avg, x.plus, x.diff]; }), [['arm', 13.7, null, 1.3], ['ivb', 36.8, null, -6.8]], '왼손 14세 -5.4in · 14.5in');
    eq(r.score, null, '속도 · 회전수 없으면 점수 없음');
    eq(S.pitchCompare({}, 'nope', 'R'), null, '모르는 나이');
  });

  test('저장한 구속: 표시가 있으면 그대로 · 12월 19일(한국 시각)까지는 환산 · 그 뒤 표시 없음은 그대로 두고 알린다', async function () {
    var at = function (when, more) { return Object.assign({ at: when, value: { kmh: 136, low: 131, high: 141 } }, more); };
    var old = at('2026-12-19T14:59:59.999Z'), unknown = at('2026-12-19T15:00:00.000Z');
    eq(S.savedSpeed(old), { kmh: 143, note: '이전 계산 136' }, '19일 23:59:59');
    eq(S.savedSpeed(unknown), { kmh: 136, note: '계산 방식 미확인' }, '20일 0시');
    eq(S.savedSpeed(at(undefined)), { kmh: 136, note: '계산 방식 미확인' }, '때를 모르면 환산하지 않는다');
    eq(S.savedSpeed(at('2027-01-01T00:00:00Z', { basis: 'release', how: 'hand' })), { kmh: 136, note: '' }, '새 기록');
    eq(S.savedSpeed(at('2026-12-01T00:00:00Z', { basis: 'release', how: 'hand' })), { kmh: 136, note: '' }, '기기 시계가 틀려도 표시가 이긴다');
    eq(old.value, { kmh: 136, low: 131, high: 141 }, '저장된 값은 그대로');
    var score = function (e) { var r = S.pitchCompare({ speed: e }, '18', 'R'); return [r.rows[0].mine, r.rows[0].note, r.score]; };
    eq([score(old), score(unknown)], [[143, '이전 계산 136', 106], [136, '계산 방식 미확인', 101]], '점수도 같은 기준');
  });

  test('타자: 중학 평균 타구 속도면 100, 발사각은 차이 · 스위트 스팟', async function () {
    var r = S.batCompare({ launch: ball({ deg: 20, kmh: 103.5 }) }, 'jhs');
    eq([r.score, r.sweet, r.rows[1].diff, r.rows[0].sd], [100, true, -2.3, 10.6], '점수 · 스위트 · 차이 · 표준편차');
    var noSpeed = S.batCompare({ launch: ball({ deg: 40, kmh: null }) }, 'hs');
    eq([noSpeed.score, noSpeed.sweet, noSpeed.rows.length], [null, false, 1], '속도 없음 · 40° 는 밖');
    eq(S.batCompare({}, 'jhs'), null, '저장한 타구 없음');
  });

  test('저장할 값: 이상한 결과는 null · 휨은 팔 쪽 + 로', async function () {
    eq(S.ballValue('speed', { kmh: 120, low: 118, high: 122, sane: true }), { kmh: 120, low: 118, high: 122 }, '구속');
    eq(S.ballValue('speed', { kmh: 300, sane: false }), null, '이상한 구속');
    eq(S.ballValue('spin', { rpm: 2000, sane: true, tooFast: true }), null, '회전을 놓쳤을 수 있음');
    eq(S.ballValue('launch', { deg: 95, kmh: null, sane: true, saneDeg: false }), null, '이상한 각도');
    eq(S.ballValue('launch', { deg: 20, kmh: 400, sane: false, saneDeg: true }), { deg: 20, kmh: null }, '속도만 이상하면 각도만');
    var mv = S.ballValue('move', { sane: true, hb: { cm: -10, low: -14, high: -6 }, ivb: { cm: 40, low: 35, high: 45 } }, 'R');
    eq(mv, { arm: 10, armLow: 6, armHigh: 14, ivb: 40, ivbLow: 35, ivbHigh: 45 }, '오른손: 화면 왼쪽 휨 = 팔 쪽');
    eq(S.ballValue('move', null, 'R'), null, '결과 없음');
  });
})();
