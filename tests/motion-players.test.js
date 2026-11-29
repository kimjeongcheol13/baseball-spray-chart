// 동작 분석 — 같은 선수 묶음 (js/motion/players.js): 묶기 · 풀기 · 대표 이름 · 버튼 순서 · 저장소
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var P;
  var store = function () { var m = {}; return { getItem: function (k) { return k in m ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } }; };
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

  test('예전 「견주기」 묶음 옮기기: 결과를 만든 기록의 이름 + alias · 처음 한 번만 · 새 결과 · 저장 전 기록은 건너뜀', async function () {
    var log = [{ id: 3, name: Y23 }, { id: 2, name: STL }, { id: 1, name: SS }];
    // 예전 결과 모양: snapshot.sessions 의 마지막 = 결과를 만든 기록(session_id 는 기록 번호 글자), alias = 같이 견준 이름
    var old = function (sessionId, alias) { return { at: 'x', snapshot: { sessions: [{ session_id: 'p' }, { session_id: sessionId }] }, alias: alias }; };
    var results = [
      old('3', [STL]),                                   // 「오승환 2023」에서 세인트루이스와 견줌
      old('2', [SS]),                                    // 「세인트루이스」에서 2011 삼성과 견줌
      old('unsaved', ['나성범']),                         // 저장 전 기록 — 이름을 알 수 없음
      old('99', ['이도윤']),                              // 지운 기록
      old('3', []),                                      // 견주기 없이 받은 결과
      { name: Y23, alias: ['최동원'], snapshot: { sessions: [{ session_id: '3' }] } },   // 새 결과(이미 묶음으로 만든 것)
    ];
    eq(P.oldLinkPairs(results, log), [[Y23, STL], [STL, SS]], '옮길 쌍');
    var s = store();
    eq(P.migrateOldLinks(results, log, s), 2, '처음엔 옮긴다');
    var links = P.readPlayers(s);
    eq([P.namesOf(links, Y23).sort(), s.getItem(P.MIGRATED_KEY)], [[STL, Y23, SS].sort(), '1'], '셋이 한 선수 · 옮겼다는 표시(sl_ 키)');
    P.writePlayers(P.unlinkName(links, Y23), s);
    eq([P.migrateOldLinks(results, log, s), P.samePerson(P.readPlayers(s), Y23, STL)], [0, false], '두 번째부터는 안 옮긴다 — 사용자가 푼 묶음이 되살아나지 않게');
    var e = store();
    eq([P.migrateOldLinks([old('unsaved', [STL])], log, e), e.getItem(P.MIGRATED_KEY), e.getItem(P.PLAYERS_KEY)], [0, '1', null], '옮길 것이 없어도 표시만 남긴다');
    var broken = { getItem: function () { return null; }, setItem: function () { throw new Error('꽉 참'); } };
    eq(P.migrateOldLinks(results, log, broken), 0, '저장 못 하면 0(표시도 못 남겨 다음에 다시)');
    var noLinks = store(), set = noLinks.setItem;
    noLinks.setItem = function (k, v) { if (k === P.PLAYERS_KEY) throw new Error('꽉 참'); set(k, v); };
    eq([P.migrateOldLinks(results, log, noLinks), noLinks.getItem(P.MIGRATED_KEY)], [0, null], '묶음을 못 쓰면 표시를 지워 다음에 다시');
  });
})();
