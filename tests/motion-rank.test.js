// 순위(베타): js/motion/rank.js — 켠 기기만 숫자를 익명으로 보태고, 같은 나이 안의 자리를 묻는다(sql/21_motion_rank.sql)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var R;
  var box = function () {
    var mem = {};
    return { mem: mem, getItem: function (k) { return k in mem ? mem[k] : null; }, setItem: function (k, v) { mem[k] = v; } };
  };
  // 서버 대신: 부른 주소 · 보낸 몸을 적어 두고 정한 답을 준다
  var fakeFetch = function (status, json) {
    var calls = [];
    var fn = function (url, init) {
      calls.push({ name: url.split('/rpc/')[1], body: JSON.parse(init.body), key: init.headers.apikey });
      return Promise.resolve({ ok: status < 300, status: status, json: function () { return Promise.resolve(json); } });
    };
    fn.calls = calls;
    return fn;
  };

  test('(준비) 순위 모듈을 불러온다', async function () {
    R = await import('/js/motion/rank.js?v=2');
    ok(R.rankSample && R.rankText && R.shareSample && R.askRank && R.forgetMine, '모듈 로드');
  });

  test('순위를 매기는 숫자: 구속 · 회전수 · 타구 속도만 (무브먼트 · 속도 없는 타구는 빼기)', async function () {
    eq(R.rankSample({ kind: 'speed', value: { kmh: 120 } }), { kind: 'speed', value: 120 }, '구속');
    eq(R.rankSample({ kind: 'spin', value: { rpm: 2100 } }), { kind: 'spin', value: 2100 }, '회전수');
    eq(R.rankSample({ kind: 'launch', value: { deg: 20, kmh: 110 } }), { kind: 'exit', value: 110 }, '타구 속도');
    eq(R.rankSample({ kind: 'launch', value: { deg: 20, kmh: null } }), null, '속도 없는 타구');
    eq(R.rankSample({ kind: 'move', value: { arm: 10, ivb: 30 } }), null, '무브먼트');
    eq(R.rankSamples({ move: { kind: 'move', value: {} }, spin: { kind: 'spin', value: { rpm: 2000 } } }), [{ kind: 'spin', value: 2000 }], '최근 기록들');
  });

  test('글: 30대 전에는 모인 수만 · 그 뒤 낮은 기기 % · 못 물으면 안내', async function () {
    eq(R.rankText('speed', { n: 12, pct: null }), '구속: 같은 나이에서 숫자를 보탠 기기가 12대예요. 30대가 모이면 순위가 보여요.', '모이는 중');
    eq(R.rankText('exit', { n: 40, pct: 70 }), '타구 속도: 같은 나이 40대 중 내 숫자보다 낮은 기기 70~80%', '순위(10% 단위)');
    ok(R.rankText('spin', null).indexOf('불러오지 못했어요') > 0, '실패');
  });

  test('배포 주소 · 사람 브라우저에서만 보낸다', async function () {
    ok(R.canSend({ hostname: 'kimjeongcheol13.github.io' }, { webdriver: false }), '배포 주소');
    ok(!R.canSend({ hostname: 'localhost' }, { webdriver: false }), '내 컴퓨터');
    ok(!R.canSend({ hostname: 'kimjeongcheol13.github.io' }, { webdriver: true }), '자동화 브라우저');
  });

  test('순위 묻기는 웹 주소면 어디서나(읽기만), 자동화 브라우저 · 파일로 연 화면은 안 묻는다', function () {
    ok(R.canAsk({ protocol: 'https:', hostname: 'kimjeongcheol13.github.io' }, { webdriver: false }), '배포 주소');
    ok(R.canAsk({ protocol: 'http:', hostname: 'localhost' }, { webdriver: false }), '내 컴퓨터');
    ok(!R.canAsk({ protocol: 'file:', hostname: '' }, { webdriver: false }), '파일로 연 화면');
    ok(!R.canAsk({ protocol: 'https:', hostname: 'localhost' }, { webdriver: true }), '자동화 브라우저');
  });

  test('기기 번호는 한 번 만들어 계속 쓰고, 저장소를 못 쓰면 보내지 않는다', async function () {
    var s = box(), a = R.rankId(s), b = R.rankId(s);
    ok(/^[0-9a-f-]{36}$/.test(a) && a === b, '같은 번호');
    var f = fakeFetch(204);
    await R.shareSample('14', { kind: 'speed', value: 120 }, f, { getItem: function () { throw new Error('막힘'); } });
    eq(f.calls.length, 0, '번호 없으면 안 보냄');
  });

  test('보내기 · 묻기 · 지우기: 함수 이름과 보낸 값', async function () {
    var s = box(), f = fakeFetch(204);
    await R.shareSample('14', { kind: 'speed', value: 120 }, f, s);
    eq(f.calls[0].name, 'motion_rank_add', '보태기');
    eq(f.calls[0].body, { p_rid: R.rankId(s), p_kind: 'speed', p_level: '14', p_value: 120 }, '보낸 값(이름 · 손 없음)');
    ok(f.calls[0].key.length > 20, '공개 열쇠');
    var g = fakeFetch(200, [{ n: 31, pct: 30 }]);
    eq(await R.askRank('hs', { kind: 'exit', value: 130 }, g), { n: 31, pct: 30 }, '묻기 답');
    eq(g.calls[0].body, { p_kind: 'exit', p_level: 'hs', p_value: 130 }, '묻기에는 번호를 안 보냄');
    var h = fakeFetch(204);
    await R.forgetMine(h, box());
    eq(h.calls.length, 0, '보낸 적 없는 기기는 지울 것도 없음');
    await R.forgetMine(h, s);
    eq([h.calls[0].name, h.calls[0].body.p_rid], ['motion_rank_forget', R.rankId(s)], '지우기');
    var bad = fakeFetch(404);
    var err = await R.askRank('hs', { kind: 'exit', value: 130 }, bad).then(function () { return null; }, function (e) { return e.message; });
    eq(err, 'motion_rank_get 404', '서버에 함수가 없으면 오류');
  });
})();
