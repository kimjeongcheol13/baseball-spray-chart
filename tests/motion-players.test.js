// 동작 분석 — 같은 선수 묶음 (js/motion/players.js): 묶기 · 풀기 · 대표 이름 · 버튼 순서 · 저장소
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var P;
  var store = function () { var m = {}; return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); } }; };
  var STL = '세인트루이스 시절 오승환', Y23 = '오승환 2023', SS = '20110605 삼성 시절 오승환';

  test('(준비) 같은 선수 모듈을 불러온다', async function () {
    P = await import('/js/motion/players.js?v=1');
    ok(P.linkNames && P.unlinkName && P.namesOf && P.rootOf && P.samePerson && P.splitByWord && P.readPlayers && P.writePlayers, '모듈 로드');
  });

  test('묶기: 한 번 묶으면 이름이 달라도 같은 선수 · 셋째 이름을 묶으면 묶음끼리 합친다', async function () {
    eq([P.rootOf({}, ' 오승환 '), P.namesOf({}, Y23), P.samePerson({}, Y23, STL)], ['오승환', [Y23], false], '묶기 전: 이름 글자 그대로');
    var a = P.linkNames({}, Y23, STL);
    eq(a, { '오승환 2023': STL }, '대표 = 눌러서 고른 쪽(지난 기록) 이름 · 대표 자신은 적지 않는다');
    eq([P.samePerson(a, Y23, STL), P.namesOf(a, STL), P.namesOf(a, ' ' + Y23)], [true, [STL, Y23], [STL, Y23]], '어느 이름으로 찾아도 같은 묶음');
    var b = P.linkNames(a, Y23, SS);
    eq([P.namesOf(b, STL).sort(), P.rootOf(b, Y23)], [[STL, Y23, SS].sort(), SS], '묶음째 합친다');
    eq(P.linkNames(b, STL, Y23), b, '이미 같은 묶음이면 그대로');
    eq([P.linkNames({}, '', STL), P.linkNames({}, STL, ' ')], [{}, {}], '빈 이름은 묶지 않는다');
    eq([P.rootOf({}, 'constructor'), P.namesOf({}, 'toString')], ['constructor', ['toString']], 'Object 기본 칸 이름도 보통 이름');
  });

  test('풀기: 그 이름만 빠지고, 대표를 풀면 남은 이름 중 첫째가 대표가 된다', async function () {
    var g = P.linkNames(P.linkNames({}, Y23, STL), SS, STL);   // 대표 STL · Y23 · SS
    var noY = P.unlinkName(g, Y23);
    eq([P.namesOf(noY, Y23), P.namesOf(noY, SS)], [[Y23], [STL, SS]], '묶인 이름 하나 풀기');
    var noRoot = P.unlinkName(g, STL);
    eq([P.namesOf(noRoot, STL), P.namesOf(noRoot, Y23), P.samePerson(noRoot, Y23, SS)], [[STL], [Y23, SS], true], '대표 풀기 — 나머지는 계속 같은 선수');
    eq(P.unlinkName({}, Y23), {}, '묶지 않은 이름은 그대로');
  });

  test('버튼 순서: 같은 한글 낱말(2글자 이상)이 든 이름 먼저', async function () {
    eq(P.splitByWord(Y23, [SS, '나성범', STL, '오 승환']), { shared: [SS, STL], rest: ['나성범', '오 승환'] }, '「오승환」이 든 이름 먼저 · 띄어 쓴 한 글자 낱말은 안 친다');
    eq(P.splitByWord('', [SS]), { shared: [], rest: [SS] }, '빈 이름');
  });

  test('저장소: sl_ 키에 쓰고 읽는다 · 깨진 값은 빈 묶음', async function () {
    var s = store();
    ok(P.writePlayers(P.linkNames({}, Y23, STL), s), '저장');
    eq([P.PLAYERS_KEY, P.readPlayers(s)], ['sl_motion_players', { '오승환 2023': STL }], '읽기');
    s.setItem('sl_motion_players', '{깨짐');
    eq(P.readPlayers(s), {}, '깨진 값');
    var full = { getItem: function () { return null; }, setItem: function () { throw new Error('꽉 참'); } };
    eq(P.writePlayers({}, full), false, '저장 못 하면 false');
  });
})();
