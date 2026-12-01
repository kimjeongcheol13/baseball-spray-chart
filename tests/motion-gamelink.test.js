// 동작 분석 ↔ 기록 앱 잇기 (js/motion/gamelink.js): 같은 이름의 타석 · 투구를 기록 앱과 같은 계산으로 · 묶은 이름 · 저장 경기 읽기
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var GL;
  var P = 1e12;   // 진짜 기록 시각 id(games.js REAL_ID 이상)
  // 투구(v2): 1타석 루킹 · 헛스윙 · 헛스윙 → 삼진, 2타석 볼 · 타격됨 → 안타
  var pitches = function () {
    return [
      { id: P, v: 2, pa: P, bid: 1, pr: '루킹' }, { id: P + 1, v: 2, pa: P, bid: 1, pr: '헛스윙' }, { id: P + 2, v: 2, pa: P, bid: 1, pr: '헛스윙', end: '삼진' },
      { id: P + 3, v: 2, pa: P + 3, bid: 2, pr: '볼' }, { id: P + 4, v: 2, pa: P + 3, bid: 2, pr: '타격됨', end: '안타' },
    ];
  };
  var games = function () {
    return [
      { abs: [{ bname: '김타자', res: '안타' }, { bname: '김타자', res: '볼넷' }, { bname: '이타자', res: '홈런' }], pitchers: [{ name: '박투수', pitches: pitches() }] },
      { abs: [{ bname: '김타자', res: '삼진' }, { bname: ' 김타자 ', res: '2루타' }], pitchers: [{ name: '최투수', pitches: [] }] },
    ];
  };

  test('(준비) 잇기 모듈을 불러온다', async function () {
    GL = await import('/js/motion/gamelink.js?v=1');
    ok(GL.gameStats && GL.linkedPlayers && GL.readGames && GL.GAME_ROWS.bat && GL.GAME_ROWS.pitch, '모듈 로드');
  });

  test('타자: 같은 이름의 타석만(기록 앱처럼 글자 그대로 · 동작 쪽 이름만 공백을 뗀다) · 기록 앱 calcStats · 글자 모양 그대로', async function () {
    var s = GL.gameStats(games(), [' 김타자'], 'bat');
    eq([s.games, s.pa, s.ab, s.h, s.bb, s.k], [2, 3, 2, 1, 1, 1], '경기 · 타석 · 타수 · 안타 · 볼넷 · 삼진 (「 김타자 」의 2루타는 다른 선수)');
    var text = GL.GAME_ROWS.bat.map(function (r) { return r[1](s); });
    eq(text, ['2경기 · 3타석', '.500 / .667 / .500', '1.167', '1 · 0 · 0', '33% · 33%'], '보이는 글자');
    eq(GL.gameStats(games(), [' 김타자 '], 'bat').pa, 3, '동작 쪽 이름의 공백은 뗀다');
    eq(GL.gameStats(games(), ['없는 선수'], 'bat'), null, '타석이 없으면 null');
    eq(GL.gameStats(games(), ['', '  '], 'bat'), null, '빈 이름');
  });

  test('투수: 같은 이름의 등판 투구만 · 기록 앱 calcPitching 그대로 · 투구 없는 등판은 뺀다', async function () {
    var s = GL.gameStats(games(), ['박투수'], 'pitch');
    eq([s.games, s.n, s.strikes, s.pa, s.k, s.h, s.outs], [1, 5, 4, 2, 1, 1, 1], '경기 · 투구 · 스트라이크 · 타석 · 삼진 · 피안타 · 아웃');
    eq(GL.GAME_ROWS.pitch.map(function (r) { return r[1](s); }), ['1경기 · 5구', '0 1/3이닝 · 2타석', '80% · 50%', '50% · 0%', '.500 · 3.00'], '보이는 글자');
    eq(GL.gameStats(games(), ['최투수'], 'pitch'), null, '투구가 없으면 null');
    eq(GL.gameWarnings(s, 'pitch'), [], '경고 없음');
    var w = GL.gameWarnings({ newer: false, unrec: [{}], abnormal: [] }, 'pitch');
    ok(w.length === 1 && w[0].indexOf('결과 미기록 1타석') === 0, '기록 앱과 같은 경고 문구: ' + w);
    eq(GL.gameWarnings(s, 'bat'), [], '타자는 경고 없음');
  });

  test('묶기: 동작 기록의 선수 · 종류마다 하나 · 묶은 다른 이름도 같은 선수 · 성적이 없으면 뺀다', async function () {
    var list = [{ name: '김타자', mode: 'bat' }, { name: '김타자', mode: 'bat' }, { name: '박투수 2026', mode: 'pitch' }, { name: '김타자', mode: 'pitch' }, { name: '', mode: 'bat' }];
    var links = { '박투수 2026': '박투수' };   // players.js: 저장 이름 → 대표 이름
    var got = GL.linkedPlayers(list, games(), links);
    eq(got.map(function (p) { return [p.key, p.stats.games]; }), [['bat|김타자', 2], ['pitch|박투수', 1]], '선수 · 종류');
    eq(GL.linkedPlayers(list, games(), {}).map(function (p) { return p.key; }), ['bat|김타자'], '묶지 않으면 다른 이름은 못 찾는다');
  });

  test('기록 앱이 부르는 버전과 같다: 계산 모듈 ?v= 가 다르면 서비스 워커가 옛 계산을 줄 수 있다', async function () {
    var text = async function (u) { return (await fetch(u + '?t=' + Date.now())).text(); };
    var mine = await text('/js/motion/gamelink.js'), pitcher = await text('/js/features/pitcher.js'), batdata = await text('/js/features/batdata.js');
    var v = function (src, name) { var m = new RegExp('[/.]' + name + '\\.js\\?v=(\\d+)').exec(src); ok(m, name + ' 주소를 못 찾음'); return m[1]; };
    eq([v(mine, 'batdata'), v(mine, 'pitchcalc'), v(mine, 'games')], [v(pitcher, 'batdata'), v(pitcher, 'pitchcalc'), v(batdata, 'games')], 'batdata · pitchcalc · games');
  });

  test('저장 경기 읽기: 기록 앱 저장값(sl_saves)을 그대로 읽고, 같은 경기 사본은 하나로', async function () {
    var keys = ['sl_saves', 'sl_t1', 'sl_t2'], old = keys.map(function (k) { return localStorage.getItem(k); });
    try {
      var abs = [{ id: P, bname: '김타자', res: '안타' }, { id: P + 1, bname: '김타자', res: '삼진' }, { id: P + 2, bname: '김타자', res: '볼넷' }];
      localStorage.setItem('sl_saves', JSON.stringify([{ key: 'sl_t1', ts: 1 }, { key: 'sl_t2', ts: 2 }]));
      localStorage.setItem('sl_t1', JSON.stringify({ ts: 1, abs: abs.slice(0, 2) }));
      localStorage.setItem('sl_t2', JSON.stringify({ ts: 2, abs: abs }));
      var g = GL.readGames();
      eq([g.length, g[0].abs.length], [1, 3], '사본 두 개 → 경기 하나(마지막 저장본)');
      eq(GL.gameStats(g, ['김타자'], 'bat').pa, 3, '타석');
    } finally {
      keys.forEach(function (k, i) { if (old[i] === null) localStorage.removeItem(k); else localStorage.setItem(k, old[i]); });
    }
  });
})();
