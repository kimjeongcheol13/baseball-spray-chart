// 동작 분석 — AI 훈련 코치 (js/motion/coach.js 순수 함수 · assets/motion/drills_*.json · evidence.json · evidence.js)
//  · 카드 · 근거 목록 짝 맞춤 · 1단계 측정 점검(회전 순서 120fps · 피크 시각) · 2단계 비교(참고 범위로는 고르지 않음 · 2프레임 기준) · 후보 카드
//  · 4단계 검사(글자 수 · 금지 표현 · 후보 밖 카드) · 규칙 결과 · AI 되돌림 → 규칙으로 바꾸기 · 기다리는 한도 초과 · 근거 화면
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var C, X, E, bat, pitch, ev;
  var metric = function (key, value, o) { return Object.assign({ key: key, label: key, value: value, unit: 'deg/s', uncertainty: 10, phase: null, ref_range: null, ref_source: null }, o); };
  var phases = function (pelvis, trunk, hand) { return [{ name: 'foot_strike', time_s: 1 }, { name: 'contact', time_s: 1.3 }, { name: 'pelvis_peak', time_s: pelvis }, { name: 'trunk_peak', time_s: trunk }, { name: 'hand_peak', time_s: hand }]; };
  var session = function (o) {
    return Object.assign({ session_id: 's1', recorded_at: '2026-11-20T01:00:00.000Z', motion_type: 'batting', quality: 'mid', video: { fps: 120, view: null },
      phases: phases(1.1, 1.15, 1.25),
      metrics: [metric('pelvis_peak_velocity', 500, { ref_range: [593, 693] }), metric('trunk_peak_velocity', 900, { ref_range: [726, 1222] }),
        metric('max_hip_shoulder_separation', 33, { unit: 'deg', uncertainty: 3 }), metric('head_displacement', 10, { unit: 'pct_leg_length', uncertainty: 1 }),
        metric('pelvis_to_trunk_peak_gap', 50, { unit: 'ms', uncertainty: 5 })],
      sequence: { order: ['pelvis', 'trunk', 'hand'], estimated: true } }, o);
  };
  var prevSession = function (o) { return session(Object.assign({ session_id: 's0', recorded_at: '2026-11-10T01:00:00.000Z', metrics: [metric('pelvis_peak_velocity', 600)] }, o)); };
  var ENDS = /요\.(\s*\([^)]*\))?$|요\s*\([^)]*\)\.$/; // 「~요.」 · 끝에 괄호 덧붙임 허용(「~요(…).」 · 「~요. (…)」)
  var stepOf = function (r, n) { return r.steps.filter(function (s) { return s.n === n; })[0]; };
  // 처방: 카드 하나 · 숫자 하나 (head_displacement 가 높아진 게 문제였던 처방 — 이번 session() 값은 10 ± 1)
  var plan = function (cardId, target, o) {
    return Object.assign({ at: '2026-11-15T02:00:00.000Z', player_id: 'P-1', motion_type: 'batting', session_id: 's-old', session_at: '2026-11-15T01:00:00.000Z',
      cards: [{ card_id: cardId, targets: [target], same_count: 0 }] }, o);
  };
  var headTarget = function (value) { return { key: 'head_displacement', is: 'higher_than_last', value: value, uncertainty: 1 }; };

  test('(준비) 코치 모듈 · 카드 파일 · 근거 목록을 불러온다', async function () {
    C = await import('/js/motion/coach.js?v=39');
    X = await import('/js/motion/export.js?v=36');
    E = await import('/js/motion/evidence.js?v=2');
    bat = (await (await fetch('/assets/motion/drills_batting.json?v=3')).json()).cards;
    pitch = (await (await fetch('/assets/motion/drills_pitching.json?v=3')).json()).cards;
    ev = await E.loadEvidence();
    ok(C.runCoach && bat.length === 5 && pitch.length === 5 && ev.papers.length > 0, '모듈 · 카드 · 근거 로드');
  });

  test('카드: 앱이 재는 숫자만 · 지난 기록 · 순서 조건만 · 전부 초안 · 근거 수준 · refs 가 근거 목록과 맞음', function () {
    var keys = Object.values(X.EXPORT_KEYS).concat([C.SEQUENCE_KEY]), IS = ['lower_than_last', 'higher_than_last', 'sequence_off'];
    var byId = {}; ev.papers.forEach(function (p) { byId[p.id] = p; });
    bat.concat(pitch).forEach(function (c) {
      ok(c.id && c.title && c.why && c.caution && Array.isArray(c.when) && c.when.length, c.id + ' 칸');
      c.when.forEach(function (w) { ok(keys.indexOf(w.metric) >= 0 && IS.indexOf(w.is) >= 0, c.id + ' 조건 ' + w.metric + ' ' + w.is); });
      ok(c.how.length >= 2 && c.how.length <= 4, c.id + ' 단계 수');
      eq(c.evidence.status, 'draft', c.id + ' 초안');
      ok(Object.keys(C.EVIDENCE_LEVEL).indexOf(c.evidence.level) >= 0, c.id + ' 근거 수준 ' + c.evidence.level);
      ok(ENDS.test(c.evidence.summary), c.id + ' 요약은 「요.」로 끝남');
      ok(Array.isArray(c.evidence.refs) && c.evidence.refs.length >= 1, c.id + ' refs 1개 이상');
      c.evidence.refs.forEach(function (id) { ok(byId[id] && byId[id].cards.indexOf(c.id) >= 0, c.id + ' ↔ ' + id); });
      ok(!C.FORBIDDEN.test(c.why + c.title + c.how.join('')), c.id + ' 금지 표현 없음');
    });
    var cards = {}; bat.concat(pitch).forEach(function (c) { cards[c.id] = c; });
    ev.papers.forEach(function (p) { p.cards.forEach(function (id) { ok(cards[id] && cards[id].evidence.refs.indexOf(p.id) >= 0, p.id + ' → ' + id + ' 카드 refs 에도 있음'); }); });
    eq(C.EVIDENCE_LEVEL, ev.levels, 'EVIDENCE_LEVEL 글자 = evidence.json levels');
    pitch.forEach(function (c) { c.when.forEach(function (w) { ok(!/elbow|arm|wrist/.test(w.metric), c.id + ' 팔 지표 금지'); }); });
    eq(bat.concat(pitch).filter(C.draftCard).length, bat.length + pitch.length, '아직 다 초안 — 화면에 「초안」이 붙는다');
    ok(!C.draftCard({ evidence: { status: 'coach_approved' } }), '승인 카드는 초안 아님');
    ok(C.draftCard({}) && C.draftCard(null), '근거 칸이 없으면 초안으로 본다');
    ok(/초안/.test(C.DRAFT_NOTE), '초안 안내 문구');
  });

  test('회전 순서 기준은 결과 화면과 같다(rules.js SEQ_MIN_FPS)', async function () {
    var RU = await import('/js/motion/rules.js?v=20');
    eq([C.COACH_RULES.seqMinFps, RU.SEQ_MIN_FPS], [120, 120], '코치 · 화면 모두 120');
  });

  test('evidence.json: id 겹침 없음 · 필수 칸 · 라벨 표 · https 주소', function () {
    var ids = ev.papers.map(function (p) { return p.id; });
    eq(ids.length, new Set(ids).size, 'id 겹침 없음');
    ev.papers.forEach(function (p) {
      ['short', 'citation', 'url', 'kind', 'type', 'direction', 'finding', 'limits'].forEach(function (k) { ok(typeof p[k] === 'string' && p[k].length > 0, p.id + ' ' + k); });
      ok(ev.kinds[p.kind] && ev.types[p.type] && ev.directions[p.direction] && ev.sports[p.sport], p.id + ' 라벨');
      ok(/^https:\/\//.test(p.url), p.id + ' https');
      ok(Array.isArray(p.cards), p.id + ' cards');
    });
    ok(ev.measurement_notes.can_say.length && ev.measurement_notes.cannot_say.length, '말해도 되는 것 · 안 되는 것');
  });

  test('evidenceText: 승인 · 논문 검토 초안 · 근거 없음', function () {
    eq(C.evidenceText({ evidence: { status: 'draft', level: 'mixed', refs: ['a'] } }), '논문 검토 초안 · 연구 결과 엇갈림', 'draft + refs');
    eq(C.evidenceText({ evidence: { status: 'coach_approved', level: 'supported', refs: ['a'] } }), '코치 확인 · 뒷받침하는 연구 있음', '승인');
    eq(C.evidenceText({ evidence: { status: 'draft', level: 'weak', refs: [] } }), '초안 · 근거 확인 필요', 'refs 없음');
    eq(C.evidenceText({ evidence: { status: 'draft', source: '참고 범위: 옛날 문구' } }), '초안 · 근거 확인 필요', 'source 는 더 읽지 않는다');
  });

  test('1단계: 낮은 fps · 큰 흔들림 · 못 찾은 순간 · 순서는 120fps · 피크 시각이 있어야, 숫자가 모자라면 멈춘다', function () {
    var ch = C.checkMeasurements(session());
    eq(ch.stop, null, '좋은 영상은 진행');
    ok(ch.usable.indexOf('rotation_sequence') >= 0 && ch.usable.length === 6, 'fps 120 · 순서 정상 → 6개 사용');
    ch = C.checkMeasurements(session({ video: { fps: 30, view: null } }));
    ok(ch.usable.indexOf('pelvis_peak_velocity') < 0 && ch.usable.indexOf('pelvis_to_trunk_peak_gap') < 0, '30fps → 회전 속도 제외');
    var seqWhy = function (c) { var x = c.excluded.filter(function (e) { return e.key === 'rotation_sequence'; })[0]; return x ? x.why : null; };
    ch = C.checkMeasurements(session({ video: { fps: 60, view: null } }));
    ok(ch.usable.indexOf('rotation_sequence') < 0 && /120/.test(seqWhy(ch)), 'fps 60 → 순서 제외: ' + seqWhy(ch));
    ok(ch.usable.indexOf('pelvis_peak_velocity') >= 0, 'fps 60 이면 회전 속도는 그대로');
    ch = C.checkMeasurements(session({ video: { fps: null, view: null } }));
    ok(/몰라/.test(seqWhy(ch)), 'fps 모름 → 순서 제외: ' + seqWhy(ch));
    ch = C.checkMeasurements(session({ phases: [] }));
    ok(ch.usable.indexOf('rotation_sequence') < 0 && /시각이 없어/.test(seqWhy(ch)), 'phases: [] → 순서 제외: ' + seqWhy(ch));
    ch = C.checkMeasurements(session({ metrics: [metric('pelvis_peak_velocity', 100, { uncertainty: 40 })] }));
    ok(ch.excluded.some(function (x) { return x.key === 'pelvis_peak_velocity'; }), '흔들림 40% 제외');
    ch = C.checkMeasurements(session({ phases: [{ name: 'contact', time_s: null }, { name: 'pelvis_peak', time_s: 1 }, { name: 'trunk_peak', time_s: 1 }, { name: 'hand_peak', time_s: 1 }],
      metrics: [metric('lead_knee_angle', 150, { unit: 'deg', phase: 'contact' }), metric('pelvis_peak_velocity', 600)] }));
    ok(ch.excluded.some(function (x) { return x.key === 'lead_knee_angle'; }), '임팩트 못 찾음 → 무릎 제외');
    ok(ch.stop && /2개/.test(ch.stop), '2개뿐이면 멈춤');
    ok(C.checkMeasurements(session({ quality: 'low' })).stop, '신뢰도 낮음 → 멈춤');
  });

  test('2단계: 참고 범위로는 고르지 않음 · 지난 기록(흔들림 합 · 5% 넘게) · 회전 순서는 2프레임 이상 → 후보 카드 정렬', function () {
    var cur = session(), use = C.checkMeasurements(cur).usable;
    eq(C.compareSession(cur, null, use), [], '참고 범위 밖(500 < 593)이어도 지난 기록 없으면 findings 0');
    var prev = session({ metrics: [metric('pelvis_peak_velocity', 600), metric('trunk_peak_velocity', 1000), metric('max_hip_shoulder_separation', 34, { unit: 'deg', uncertainty: 3 }), metric('head_displacement', 7, { unit: 'pct_leg_length', uncertainty: 1 })] });
    var f = C.compareSession(cur, prev, use);
    ok(f.every(function (x) { return x.is !== 'below_ref' && x.is !== 'above_ref'; }), '참고 범위 판정 없음');
    ok(f.some(function (x) { return x.key === 'trunk_peak_velocity' && x.is === 'lower_than_last' && x.last === 1000; }), '몸통 1000 → 900 낮아짐');
    ok(!f.some(function (x) { return x.key === 'max_hip_shoulder_separation'; }), '34 → 33 은 흔들림 안');
    ok(f.some(function (x) { return x.key === 'head_displacement' && x.is === 'higher_than_last'; }), '머리 7 → 10');
    var seqOff = function (s) { return C.compareSession(s, null, C.checkMeasurements(s).usable).some(function (x) { return x.is === 'sequence_off'; }); };
    var order = { order: ['trunk', 'pelvis', 'hand'], estimated: true };
    ok(!seqOff(session({ sequence: order, phases: phases(1.1, 1.1 - 1 / 120, 1.25) })), '몸통이 1프레임 먼저 → 어긋남 아님(재는 오차)');
    ok(seqOff(session({ sequence: order, phases: phases(1.1, 1.1 - 2 / 120, 1.25) })), '2프레임 먼저 → 어긋남');
    ok(seqOff(session({ sequence: order, phases: phases(1.1, 1.1 - 3 / 120, 1.25) })), '3프레임 먼저 → 어긋남');
    ok(seqOff(session({ phases: phases(1.1, 1.15, 1.15 - 3 / 120) })), '손이 몸통보다 3프레임 먼저 → 어긋남');
    ok(!seqOff(session({ sequence: order, video: { fps: 60, view: null }, phases: phases(1.1, 1.0, 1.25) })), 'fps 60 은 순서를 보지 않는다');
    var cand = C.candidatesFor(f, bat);
    eq(cand[0].card.id, 'bat_head_still', '차이 큰 카드가 먼저(머리 7 → 10 = 43% > 골반 600 → 500 = 17%)');
    ok(cand.some(function (c) { return c.card.id === 'bat_head_still'; }) && cand.some(function (c) { return c.card.id === 'bat_trunk_turn'; }), '머리 · 몸통 카드 후보');
    var shown = C.promptCandidates(cand);  // runCoach 가 보내는 그대로 — 자르지 않은 목록을 주면 글자 수가 실제보다 커진다
    var msgs = C.buildMessages(f, shown), sys = msgs[0].content, input = JSON.parse(msgs[1].content);
    ok(/연구 · 논문 · 근거[^\n]*쓰지 않는다/.test(sys) && !/참고 범위/.test(sys), 'AI 지시: 근거 · 연구 · 논문 말 금지(금지 줄 그대로)');
    ok(/"reason":"head_displacement가 지난 기록보다 높아져서 이 연습을 추천해요\."/.test(sys) && cand.slice(0, 2).every(function (c) { return sys.indexOf('"card_id":"' + c.card.id + '"') > 0; }) && sys.indexOf('"card_id":"' + cand[2].card.id + '"') < 0, '예시는 후보 카드마다 그 카드의 숫자 · 방향 — 고정 예시 「낮아져서」나 다른 카드의 숫자를 베끼지 않게');
    var candKeys = {}; input.cards.forEach(function (c) { c.numbers.forEach(function (n) { candKeys[n.key] = 1; }); });
    eq(Object.keys(input), ['cards'], 'AI 입력은 카드 · 숫자뿐 — 제목 · findings 글 · last_plan 은 글자 한도에 맞춰 뺐다(2026-12-11)');
    var byCard = {}; cand.forEach(function (c) { byCard[c.card.id] = c.findings.map(function (x) { return x.key; }).sort(); });
    eq(input.cards.map(function (c) { return [c.id, c.numbers.map(function (n) { return n.key; }).sort()]; }), input.cards.map(function (c) { return [c.id, byCard[c.id]]; }),
      'AI 에게는 카드마다 그 카드를 고르게 한 숫자만 보여 준다(다른 카드 · 다른 지표 섞이면 실패)');
    ok(!input.cards.some(function (c) { return c.id === 'bat_hip_turn' && c.numbers.some(function (n) { return n.key === 'head_displacement'; }); }), '골반 카드에 머리 숫자가 끼지 않는다');
    ok(C.promptChars(msgs) <= C.PROMPT_MAX, '프롬프트가 글자 한도 안(폰 GPU 실측: 980자 통과 · 1470자 죽음) — ' + C.promptChars(msgs) + '자 / ' + C.PROMPT_MAX);
    ok(sys.indexOf('후보 ' + shown.length + '장 중 ' + Math.min(C.COACH_RULES.maxPick, shown.length) + '장만') > 0,
      '장수 규칙은 그 자리의 숫자로 — 0.2.79 문법 엔진은 maxItems 를 강제하지 않아 글로 막는다(2026-12-11 폰 ④)');
    var five = [{ card: { id: 'a' } }, { card: { id: 'b' } }, { card: { id: 'c' } }, { card: { id: 'd' } }, { card: { id: 'e' }, plan: { decision: 'keep' } }];
    eq(C.promptCandidates(five).map(function (c) { return c.card.id; }), ['a', 'b', 'c', 'e'], '후보 5장 → 앞 maxPick + 1 장 + 꼭 넣을 카드만 AI 에게(뒤쪽은 글자만 먹는다)');
    eq(C.promptCandidates(five, Object.assign({}, C.COACH_RULES, { maxPick: 1 })).map(function (c) { return c.card.id; }), ['a', 'b', 'e'], 'maxPick 을 바꾸면 그대로 따른다');
    ok(/골반 회전이 지난 기록보다 낮아져서/.test(C.buildMessages([], [])[0].content), '후보가 없으면 고정 예시');
    ok(!/골랐어요/.test(sys), '예시를 「골랐어요」로 끝내지 않는다 — 1.5B 모델이 「곩니다」 같은 깨진 글자로 미끄러졌다');
    ok(/카드 제목을 되풀이하지 않는다/.test(sys), 'AI 지시: 이유 앞에 카드 제목을 되풀이하지 않는다');
    ok(/한자 · 일본어 글자/.test(sys) && /처음 받는 훈련 방향이다/.test(sys) && !/summary/.test(sys), 'AI 지시: 한자 · 일본어 금지 · 처음이면 지난번 훈련 금지 · 요약은 쓰지 않음');
    ok(!('usable_keys' in input), 'AI 입력에 쓸 수 있는 숫자 전체 목록이 없다');
    var head = input.cards.filter(function (c) { return c.id === 'bat_head_still'; })[0];
    eq(head.numbers, [{ key: 'head_displacement', name: 'head_displacement', change: '높아짐' }], '후보 카드마다 근거 숫자의 이름표 · 방향 낱말(화면 낱말보다 짧게)');
    var schema = C.outputSchema(cand, use);
    eq(schema.required, ['picked'], '출력 모양에 요약 없음');
    eq(schema.properties.picked.items.properties.numbers_used.items.enum.slice().sort(), ['head_displacement', 'pelvis_peak_velocity', 'trunk_peak_velocity'], 'numbers_used 는 후보 카드의 근거 숫자만');
    eq(Object.keys(schema.properties.picked.items.properties.reason), ['type'], '이유에 글자 수 한도를 걸지 않는다(출력 틀 만드는 데만 252초 → 1.2초, 글자 수는 4단계가 본다)');
  });

  // 보여 주지 않은 카드를 출력 모양이 허용하면, AI 가 그 카드를 골라 숫자를 지어내고 4단계가 되돌린다(폰에서는 되돌림 한 번에 수십 초)
  test('후보가 4장이면 AI 에게 보여 준 카드 · 출력 모양 · 4단계가 같은 3장을 쓴다', async function () {
    var prev = session({ session_id: 's0', recorded_at: '2026-11-10T01:00:00.000Z',
      metrics: [metric('pelvis_peak_velocity', 600), metric('trunk_peak_velocity', 1000),
        metric('max_hip_shoulder_separation', 40, { unit: 'deg', uncertainty: 3 }), metric('head_displacement', 7, { unit: 'pct_leg_length', uncertainty: 1 })] });
    var snap = { sessions: [prev, session()] }, seen = [];
    var llm = async function (messages, schema) {
      seen.push({ cards: JSON.parse(messages[1].content).cards.map(function (c) { return c.id; }), enum: schema.properties.picked.items.properties.card_id.enum });
      return '{"picked":[{"card_id":"' + seen[0].cards[0] + '","reason":"머리가 지난 기록보다 더 움직여서 이 연습을 해 봐요.","numbers_used":["head_displacement"]}]}';
    };
    var r = await C.runCoach({ snapshot: snap, cards: bat, llm: llm });
    var all = C.prepareCoach({ snapshot: snap, cards: bat }).candidates;
    eq(all.length, 4, '후보 4장인 입력: ' + all.map(function (c) { return c.card.id; }).join(', '));
    eq(seen.length, 1, 'AI 를 한 번만 부른다(되돌림 없음)');
    eq(seen[0].enum.slice().sort(), seen[0].cards.slice().sort(), '출력 모양이 허용하는 카드 = AI 에게 보여 준 카드');
    eq(seen[0].cards.length, 3, '보여 준 카드 3장');
    eq(r.source, 'ai', '보여 준 카드로 고르면 AI 결과');
  });

  test('4단계 검사: 후보 밖 카드 · 숫자 · 글자 수 · 금지 표현(근거 주장 포함)을 잡는다', function () {
    var low = { key: 'pelvis_peak_velocity', label: '골반 회전 피크', is: 'lower_than_last' };
    var cand = [{ card: { id: 'a' }, findings: [low] }, { card: { id: 'b' }, findings: [] }], use = ['pelvis_peak_velocity'];
    var good = { picked: [{ card_id: 'a', reason: '골반 회전이 낮게 나와 골랐어요.', numbers_used: ['pelvis_peak_velocity'] }] };
    eq(C.validatePick(good, cand, use), [], '통과');
    var bad = function (o) { return C.validatePick(Object.assign({}, good, o), cand, use).length > 0; };
    var reason = function (t) { return { picked: [{ card_id: 'a', reason: t, numbers_used: ['pelvis_peak_velocity'] }] }; };
    ok(bad({ picked: [{ card_id: 'z', reason: '이유', numbers_used: ['pelvis_peak_velocity'] }] }), '후보 밖 카드');
    ok(bad({ picked: [{ card_id: 'a', reason: '이유', numbers_used: ['trunk_tilt'] }] }), '못 쓰는 숫자');
    ok(bad(reason(new Array(62).join('가'))), '이유 61자');
    ok(bad(reason('낮아요.')), '이유 4자 — 10자 이상이어야 한다(출력 모양이 아니라 4단계가 본다)');
    ['부상 예방에 좋아요.', '정확하게 나왔어요.', '프로 선수처럼 해요.', '국가대표 수준이에요.', '치료가 필요해요.'].forEach(function (t) { ok(bad(reason(t)), '금지: ' + t); });
    ok(bad(reason('연구에서 좋다고 나와 골랐어요.')), '이유에 「연구」');
    ok(bad(reason('구속이 오르는 연습이라 골랐어요.')), '이유에 「구속」');
    ['논문대로 연습해요.', '효과가 있는 연습이에요.', '배트 속도가 빨라져요.', '타구속도가 올라가요.'].forEach(function (t) { ok(bad(reason(t)), '금지: ' + t); });
    ok(!bad(reason('이 프로그램대로 연습해요')), '「프로그램」은 괜찮음');
    ok(bad(reason('골반 회전을 먼저 연습하면 도움이 될 수')), '잘린 이유');
    ok(bad(reason('골반 회전을 먼저 연습하는 것이 중요하다.')), '「~다」체');
    ok(bad(reason('골반 피크 velocity 가 낮아요.')), '영어 낱말');
    ok(!bad(reason('골반 회전이 430°/s 로 낮아요.')), '단위 °/s 는 괜찮음');
    ok(bad(reason('어깨를 잠깐닫')), '잘린 이유');
    ok(bad({ picked: [good.picked[0], good.picked[0], good.picked[0]] }), '3장');
    ok(!bad({ summary: '부상 예방에 좋아요' }), 'AI 가 요약을 내도 검사하지 않는다(쓰지 않는다)');
    ok(C.validatePick(null, cand, use).length === 1, 'JSON 아님');
  });

  test('4단계 글자: 상용 한글 2,350자 · 숫자 · 정한 부호만', function () {
    var ks = C.ksHangul();
    eq([ks.size, ks.has('가'), ks.has('힝'), ks.has('곩'), ks.has('똠')], [2350, true, true, false, false], '2,350자 · 「가」 있음 · 「곩」 · 「똠」 없음');
    eq(C.badChars('골반 회전 피크가 600 → 500°/s(±10)로 낮아졌어요. 「하체」 · 50ms, 12%~!?'), [], '정상 문장 · 단위 · 부호');
    eq(C.badChars('곩자처럼 漢字 ひらがな カナ ㄱㅏ 👍'), ['곩', '漢', '字', 'ひ', 'ら', 'が', 'な', 'カ', 'ナ', 'ㄱ', 'ㅏ', '👍'], '깨진 음절 · 한자 · 가나 · 자모 · 이모지');
  });

  test('4단계 정상 문장 오탐 0: 카드 글 · 지표 이름표 · 코드 문장 · 카드 why 를 이유로 써도 통과', async function () {
    var M = await import('/js/motion/metrics.js?v=33'), wide = Object.assign({}, C.COACH_RULES, { reasonMax: 300 });
    var texts = [];
    // 근거 요약(evidence.summary)은 넣지 않는다 — AI 가 쓰지도, AI 에게 주지도 않는 근거 파일 글이고 통계 표기(r=0.29 · m/s)가 있다
    bat.concat(pitch).forEach(function (c) { texts.push(c.title, c.why, c.caution); texts.push.apply(texts, c.how); });
    ['bat', 'pitch'].forEach(function (m) { M.metricList(m).forEach(function (x) { texts.push(x.label); }); });
    var cur = session({ metrics: session().metrics.map(function (m) { return Object.assign({}, m, { label: m.key === 'pelvis_peak_velocity' ? '골반 회전 피크' : m.label }); }) });
    var snap = { player: { id: 'P-1' }, sessions: [prevSession(), cur] };
    var codeTexts = [C.RETAKE, C.findingText({ label: '골반 회전 피크', is: 'lower_than_last', last: 600, value: 500, unit: 'deg/s' }),
      C.findingText({ label: '골반 → 몸통 피크 간격', is: 'higher_than_last', last: -5, value: 12.5, unit: 'ms' }), C.findingText({ label: '회전 순서', is: 'sequence_off', value: '몸통 → 골반 → 손' })];
    texts.push.apply(texts, codeTexts);
    texts.push((await C.runCoach({ snapshot: snap, cards: bat })).summary);
    var hits = texts.filter(function (t) { return C.badChars(t).length; });
    eq(hits, [], '글자 검사에 걸린 정상 문장 없음(' + texts.length + '개)');
    // 카드 why 를 그 카드의 이유로: 방향 · 다른 숫자 이름 · 지난번 훈련(처음) 검사까지
    var realLabels = { pelvis_peak_velocity: '골반 회전 피크', trunk_peak_velocity: '몸통 회전 피크', max_hip_shoulder_separation: '최대 분리각', stride_length: '스트라이드 폭',
      lead_knee_angle: '임팩트 앞무릎', trunk_tilt: '임팩트 몸통 기울기', head_displacement: '머리 이동', rotation_sequence: '회전 순서', pelvis_to_trunk_peak_gap: '골반 → 몸통 피크 간격' };
    bat.concat(pitch).forEach(function (c) {
      var w = c.when[0], cand = [{ card: c, findings: [{ key: w.metric, label: realLabels[w.metric], is: w.is }] }];
      var out = { picked: [{ card_id: c.id, reason: c.why, numbers_used: [w.metric] }] };
      eq(C.validatePick(out, cand, [w.metric], wide, [], { labels: realLabels, firstTime: true }), [], c.id + ' why 가 이유 검사 통과');
    });
  });

  // ── 2026-12-06 배포본(검증 모드 · PC 크롬)에서 「과정 보기」 통과로 나온 나쁜 답 ①②③ + 일부러 틀린 답
  test('검사를 통과했던 나쁜 답 ①②③: ①은 4단계에서 되돌림, ②③ AI 요약은 결과에 쓰이지 않는다', async function () {
    var headUp = session({ session_id: 's0', recorded_at: '2026-11-10T01:00:00.000Z', metrics: [metric('pelvis_peak_velocity', 600), metric('head_displacement', 7, { unit: 'pct_leg_length', uncertainty: 1, label: '머리 이동' })] });
    var cur = withMetric('head_displacement', { label: '머리 이동' });
    var snap = { player: { id: 'P-1' }, sessions: [headUp, cur] };
    var one = '머리 움직임이 지난 기록보다 낮아져서 곩자처럼 높아져서 곩자처럼 골랐어요.';
    var two = '이번 훈련은 이전 훈련과 견주어 몸통 기울기, 임팩트 무릎, 그리고 땅바닥 이동량을 개선하는 연습이었어요.';
    var prep = C.prepareCoach({ snapshot: snap, cards: bat });
    var errs = C.validatePick({ picked: [{ card_id: 'bat_head_still', reason: one, numbers_used: ['head_displacement'] }], summary: two }, prep.candidates, prep.check.usable, C.COACH_RULES, [], { labels: C.labelsOf(cur), firstTime: true });
    ok(errs.some(function (e) { return /쓸 수 없는 글자가 있어요: 「곩」/.test(e); }), '① 「곩」: ' + errs.join(' / '));
    var calls = 0, aiOne = async function () { calls++; return JSON.stringify({ picked: [{ card_id: 'bat_head_still', reason: one, numbers_used: ['head_displacement'] }], summary: two }); };
    var r = await C.runCoach({ snapshot: snap, cards: bat, llm: aiOne });
    eq([r.source, calls], ['rules', 3], '① 3번 모두 되돌려 규칙 결과');
    ok(stepOf(r, 4).lines[0].indexOf('곩') >= 0, '① 되돌림 이유가 「과정 보기」 4단계에 남는다');
    var oneFixedChars = one.replace(/곩자처럼 /g, '');
    var dirErr = C.validatePick({ picked: [{ card_id: 'bat_head_still', reason: oneFixedChars, numbers_used: ['head_displacement'] }] }, prep.candidates, prep.check.usable, C.COACH_RULES, [], { labels: C.labelsOf(cur), firstTime: true });
    ok(dirErr.some(function (e) { return /방향이 숫자와 반대예요: 「낮아」/.test(e); }), '① 「곩」을 빼도 「낮아져서」(머리 이동은 높아짐)로 걸린다: ' + dirErr.join(' / '));

    var aiTwo = async function () { return JSON.stringify({ picked: [{ card_id: 'bat_hip_turn', reason: '골반 회전이 지난 기록보다 낮아져서 골랐어요.', numbers_used: ['pelvis_peak_velocity'] }], summary: two }); };
    r = await C.runCoach({ snapshot: snap, cards: bat, llm: aiTwo });
    eq([r.source, r.summary], ['ai', C.rulePick([prep.candidates.filter(function (c) { return c.card.id === 'bat_hip_turn'; })[0]]).summary], '② AI 요약 대신 규칙과 같은 코드 문장');
    ok(r.summary !== two && /낮아졌어요\.$/.test(r.summary), '② 요약 = 가장 크게 달라진 숫자: ' + r.summary);
    ok(/요약은 AI 가 아니라 앱이 정한 문장이에요/.test(stepOf(r, 4).lines.join(' ')) && /글자\(상용 한글/.test(stepOf(r, 4).lines.join(' ')) && /방향/.test(stepOf(r, 4).lines.join(' ')) && /다른 숫자 이름/.test(stepOf(r, 4).lines.join(' ')), '4단계 문장에 새 검사 항목');

    // ②-2 이유 앞머리의 카드 제목 떼기 — 2026-12-08 기기 점검에서 AI 가 제목을 되풀이했다
    //  · 떼고 남는 글이 10자보다 짧으면 그대로 둔다(4단계를 통과한 글을 짧게 만들지 않게)
    var heads = [
      ['전체 제목 + 조사', '하체부터 돌리기 — 골반 회전이 지난 기록보다 낮아져 이 연습을 추천해요.', '골반 회전이 지난 기록보다 낮아져 이 연습을 추천해요.'],
      ['전체 제목 + 구분 기호', '하체부터 돌리기 — 골반 회전: 골반이 도는 속도가 낮아졌어요.', '골반이 도는 속도가 낮아졌어요.'],
      ['앞토막 제목 + 하이픈', '하체부터 돌리기 - 골반이 도는 속도가 지난 기록보다 낮아졌어요.', '골반이 도는 속도가 지난 기록보다 낮아졌어요.'],
      ['남는 글이 10자보다 짧으면 그대로', '하체부터 돌리기 — 낮아졌어요.', '하체부터 돌리기 — 낮아졌어요.'],
      ['제목을 안 되풀이한 글은 그대로', '골반 회전이 지난 기록보다 낮아져서 이 연습을 추천해요.', '골반 회전이 지난 기록보다 낮아져서 이 연습을 추천해요.'],
    ];
    for (var h = 0; h < heads.length; h++) {
      var dup = heads[h][1];
      var aiDup = async function () { return JSON.stringify({ picked: [{ card_id: 'bat_hip_turn', reason: dup, numbers_used: ['pelvis_peak_velocity'] }] }); };
      r = await C.runCoach({ snapshot: snap, cards: bat, llm: aiDup });
      eq([r.source, r.picked[0].reason], ['ai', heads[h][2]], '②-2 ' + heads[h][0]);
    }

    var stride = function (v) { return metric('stride_length', v, { unit: 'pct_leg_length', uncertainty: 2, label: '스트라이드 폭' }); };
    var pSnap = { player: { id: 'P-2' }, sessions: [session({ session_id: 'p0', recorded_at: '2026-11-10T01:00:00.000Z', motion_type: 'pitching', metrics: [stride(100)] }),
      session({ motion_type: 'pitching', metrics: session().metrics.concat([stride(80)]) })] };
    var three = '앞발 내딛기 폭이 높아져요.';
    var aiThree = async function () { return JSON.stringify({ picked: [{ card_id: 'pitch_stride', reason: '스트라이드 폭이 지난 기록보다 줄어 골랐어요.', numbers_used: ['stride_length'] }], summary: three }); };
    r = await C.runCoach({ snapshot: pSnap, cards: pitch, llm: aiThree });
    eq([r.source, r.picked[0].card.id], ['ai', 'pitch_stride'], '③ AI 결과');
    eq(r.summary, '스트라이드 폭이 지난 기록 100% → 이번 80%로 낮아졌어요.', '③ 요약은 「높아져요」가 아니라 코드 문장');
  });

  test('일부러 틀린 답 7개를 4단계가 모두 잡는다', function () {
    var cur = session({ metrics: [metric('pelvis_peak_velocity', 500, { label: '골반 회전 피크' }), metric('trunk_peak_velocity', 900, { label: '몸통 회전 피크' }),
      metric('max_hip_shoulder_separation', 33, { unit: 'deg', uncertainty: 3, label: '최대 분리각' }), metric('head_displacement', 10, { unit: 'pct_leg_length', uncertainty: 1, label: '머리 이동' })] });
    var prev = session({ session_id: 's0', recorded_at: '2026-11-10T01:00:00.000Z', metrics: [metric('pelvis_peak_velocity', 600), metric('trunk_peak_velocity', 900), metric('max_hip_shoulder_separation', 33, { unit: 'deg', uncertainty: 3 }), metric('head_displacement', 10, { unit: 'pct_leg_length', uncertainty: 1 })] });
    var prep = C.prepareCoach({ snapshot: { player: { id: 'P-1' }, sessions: [prev, cur] }, cards: bat });
    eq(prep.candidates.map(function (c) { return c.card.id; }), ['bat_hip_turn'], '후보 = 골반 카드');
    var check = function (reason, nums) {
      return C.validatePick({ picked: [{ card_id: 'bat_hip_turn', reason: reason, numbers_used: nums || ['pelvis_peak_velocity'] }] }, prep.candidates, prep.check.usable, C.COACH_RULES, [], { labels: C.labelsOf(cur), firstTime: true });
    };
    eq(check('골반 회전이 지난 기록보다 낮아져서 골랐어요.'), [], '바른 답은 통과');
    var wrong = [
      ['한자 섞임', '골반 回轉이 지난 기록보다 낮아져서 골랐어요.', /쓸 수 없는 글자/],
      ['가나', '골반 회전이 낮아져서の 골랐어요.', /쓸 수 없는 글자/],
      ['자모 낱자', '골반 회전이 ㄴ낮아져서 골랐어요.', /쓸 수 없는 글자/],
      ['방향 반대', '골반 회전이 지난 기록보다 높아져서 골랐어요.', /방향이 숫자와 반대/],
      ['다른 숫자 이름', '골반 회전과 최대 분리각이 낮아져서 골랐어요.', /최대 분리각/],
      ['카드와 무관한 숫자', '골반 회전이 지난 기록보다 낮아져서 골랐어요.', /고르게 한 숫자가 아니에요/, ['pelvis_peak_velocity', 'max_hip_shoulder_separation']],
      ['없는 지난번 훈련', '지난번 훈련 뒤로 골반 회전이 낮아져 골랐어요.', /없는 지난번 훈련/],
    ];
    var caught = wrong.filter(function (w) { var e = check(w[1], w[3]); return e.some(function (x) { return w[2].test(x); }); });
    eq(caught.map(function (w) { return w[0]; }), wrong.map(function (w) { return w[0]; }), '7개 모두 잡음');
    eq(C.validatePick({ picked: [{ card_id: 'bat_hip_turn', reason: '지난번 훈련 뒤로 골반 회전이 낮아져 골랐어요.', numbers_used: ['pelvis_peak_velocity'] }] }, prep.candidates, prep.check.usable, C.COACH_RULES, [], { labels: C.labelsOf(cur), firstTime: false }), [], '지난번 훈련이 있으면 「지난번 훈련」은 괜찮다');
  });

  test('기기 점검 가상 기록: 이름 · 영상 없이 후보 카드 3장', async function () {
    var L = await import('/js/motion/coach-llm.js?v=4');
    var s = L.DEVICE_SAMPLE;
    ok(!/name|video_url|frames/.test(JSON.stringify(s.player)) && s.sessions.every(function (x) { return !x.name && !x.video.url; }), '이름 · 영상 없음');
    var prep = C.prepareCoach({ snapshot: s, cards: bat });
    eq([prep.check.stop, prep.candidates.length], [null, 3], '멈추지 않고 후보 3장: ' + prep.candidates.map(function (c) { return c.card.id; }).join(', '));
    eq(Object.keys(L.GPU_TEXT).sort(), ['fallback', 'insecure', 'no_adapter', 'no_f16', 'no_webgpu', 'ok'], '기기 판정 이유 6가지');
    var gpu = function (bind, f16) { return { features: new Set(f16 === false ? [] : ['shader-f16']), limits: { maxStorageBufferBindingSize: bind } }; };
    eq([gpu(128 * 2 ** 20), gpu(2 ** 30), gpu(2 ** 30, false), null].map(L.adapterCode), ['ok', 'ok', 'no_f16', 'no_adapter'], '버퍼 한도로는 거르지 않는다 — 한도 128MB(WebGPU 최소값) 갤럭시 S22 가 실제로 돌았다(2026-12-11)');
    eq(L.LOAD_MARK, 'sl_motion_ai_load', '불러오기 표시 키');
  });

  test('규칙 결과 · AI 되돌림 2번 뒤 규칙 · 한도 초과 · 다시 찍기 · 지난 기록 없음', async function () {
    var snap = { player: { id: 'P-1' }, sessions: [prevSession(), session()] };
    var r = await C.runCoach({ snapshot: snap, cards: bat });
    eq([r.status, r.source, r.picked[0].card.id], ['ok', 'rules', 'bat_hip_turn'], 'AI 없이(골반 600 → 500)');
    eq(r.picked[0].reason, r.picked[0].card.why, '설명 = 카드 why');
    eq(r.steps.map(function (s) { return s.n; }), [0, 1, 2, 3, 4], '과정 0~4단계');
    eq(stepOf(r, 2).lines[0], '지난 기록(2026-11-10)과 견줬어요. 연구실 참고 범위로는 고르지 않아요.', '2단계 첫 줄');

    var calls = 0, aiGood = async function () { calls++; return '```json\n{"picked":[{"card_id":"bat_hip_turn","reason":"골반 회전이 지난 기록보다 낮아 골랐어요.","numbers_used":["pelvis_peak_velocity"]}],"summary":"골반부터 돌리는 연습을 해 봐요."}\n```'; };
    r = await C.runCoach({ snapshot: snap, cards: bat, llm: aiGood });
    eq([r.source, calls, r.picked[0].reason], ['ai', 1, '골반 회전이 지난 기록보다 낮아 골랐어요.'], 'AI 통과');

    calls = 0;
    var msgs = [], aiBad = async function (m) { calls++; msgs.push(m); return '{"picked":[{"card_id":"bat_hip_turn","reason":"부상 예방에 좋아요","numbers_used":["pelvis_peak_velocity"]}],"summary":"좋아요"}'; };
    r = await C.runCoach({ snapshot: snap, cards: bat, llm: aiBad });
    eq([r.source, calls], ['rules', 3], '처음 + 다시 2번 → 규칙');
    ok(/부상/.test(msgs[1][msgs[1].length - 1].content), '되돌린 이유를 AI 에 알려 준다');
    ok(r.steps.find(function (s) { return s.n === 4; }).lines.some(function (l) { return /규칙 결과로/.test(l); }), '과정에 남김');

    var never = function () { return new Promise(function () {}); };
    r = await C.runCoach({ snapshot: snap, cards: bat, llm: never, timeout: function () { return Promise.resolve(); } });
    ok(r.source === 'rules' && r.steps.find(function (s) { return s.n === 3; }).lines.some(function (l) { return l.indexOf(Math.round(C.COACH_RULES.timeoutMs / 1000) + '초 안에') === 0; }), '한도 초과 → 규칙(한도는 COACH_RULES.timeoutMs 하나로)');

    r = await C.runCoach({ snapshot: { player: { id: 'P-1' }, sessions: [session({ quality: 'low' })] }, cards: bat, llm: aiGood });
    ok(r.status === 'retake' && /다시 찍어/.test(r.summary) && !r.picked.length, '다시 찍기 안내');

    calls = 0;
    r = await C.runCoach({ snapshot: { player: { id: 'P-1' }, sessions: [session()] }, cards: bat, llm: aiGood });
    ok(r.status === 'none' && /첫 기록이라 오늘 숫자를 기준으로/.test(r.summary) && /연구실 평균과는/.test(r.summary) && !r.findings.length && calls === 0, '참고 범위 밖 값만 · 지난 기록 없음 → none: ' + r.summary);
    eq(stepOf(r, 2).lines.slice(0, 2), ['지난 기록이 없어 회전 순서만 봤어요.', '지난 기록과 흔들림 폭(±)보다 크게, 5% 넘게 달라진 숫자가 없어요.'], '2단계 문장');
    r = await C.runCoach({ snapshot: { player: { id: 'P-1' }, sessions: [prevSession({ metrics: [metric('pelvis_peak_velocity', 505)] }), session()] }, cards: bat });
    ok(r.status === 'none' && /권할 훈련이 없어요/.test(r.summary), '지난 기록 있고 차이 없음 → 기존 문장');
  });

  test('근거 화면: 「근거 자세히」 refs 수만큼 링크 · 「이 앱이 참고한 연구」 타격 / 투구 묶음', function () {
    var card = bat[0], d = E.evidenceDetails(card, ev), links = d.querySelectorAll('a');
    ok(d.tagName === 'DETAILS' && d.classList.contains('mo-evidence') && d.querySelector('summary').textContent === '근거 자세히', 'details · summary');
    eq(links.length, card.evidence.refs.length, '논문 링크 = refs 수');
    ok([].every.call(links, function (a) { return a.target === '_blank' && a.rel === 'noopener noreferrer' && /^https:/.test(a.href); }), '새 창 · noopener noreferrer');
    ok(d.textContent.indexOf(card.evidence.summary) >= 0, '카드 요약');
    ok(/학회 발표/.test(d.textContent), '학술지 논문이 아니면 종류 배지(sinclair2017)');
    eq(E.evidenceDetails(card, { papers: [] }).querySelectorAll('a').length, 0, '근거 목록을 못 읽으면 링크 없이 요약만');
    var count = function (s) { return ev.papers.filter(function (p) { return p.sport === s; }).length; };
    var b = E.referenceList('bat', ev), p = E.referenceList('pitch', ev);
    eq(b.querySelector('summary').textContent, '이 앱이 참고한 연구 (' + (count('batting') + count('measurement')) + '편 · ' + ev.version + ' 기준)', '타격 = 타격 + 측정 정확도');
    eq(p.querySelectorAll('a').length, count('pitching') + count('measurement'), '투구 = 투구 + 측정 정확도');
    ok(b.textContent.indexOf(ev.measurement_notes.can_say[0]) >= 0 && b.textContent.indexOf(ev.measurement_notes.cannot_say[0]) >= 0, '말해도 되는 것 · 안 되는 것');
    eq(E.referenceList('bat', { papers: [] }), null, '빈 목록이면 그리지 않는다');
  });
test('지난 기록을 못 찾은 이유 — 이름 칸 빔 · 첫 기록을 열었음 · 이름이 다름', function () {
    ok(/이름 칸이 비어/.test(C.noPrevReason({ name: '', motion: '투구' })), '이름 칸이 비면 그 이유');
    ok(/첫 투구 기록/.test(C.noPrevReason({ name: '오승환', later: 1, motion: '투구' })), '나중 기록이 있으면 첫 기록을 열었다고');
    var t = C.noPrevReason({ name: '오승환', others: ['오승환 삼성', '오승환(세인트루이스)'], motion: '투구' });
    ok(/「오승환」 이름으로 저장한 다른 투구 기록이 없어요/.test(t) && t.indexOf('「오승환 삼성」, 「오승환(세인트루이스)」') >= 0, '다른 이름 목록');
    ok(!/저장된 다른 이름/.test(C.noPrevReason({ name: '오승환', motion: '투구' })), '다른 이름이 없으면 목록 줄 없음');
    eq(C.noPrevReason({ name: 'a', others: ['b', 'c', 'd', 'e', 'f', 'g'] }).split('「').length - 2, 5, '이름은 5개까지');
    ok([C.noPrevReason({ name: '' }), C.noPrevReason({ name: 'a', later: 2 }), C.noPrevReason({ name: 'a', others: ['b'] })].every(function (x) { return ENDS.test(x) || /」$/.test(x); }), '문장 끝');
  });

  // ── 0단계 · 지난번 훈련 확인
  var pelvisTarget = function (value) { return { key: 'pelvis_peak_velocity', is: 'lower_than_last', value: value, uncertainty: 10 }; };
  var withMetric = function (key, o) { return session({ metrics: session().metrics.map(function (m) { return m.key === key ? Object.assign({}, m, o) : m; }) }); };
  var ids = function (r) { return r.picked.map(function (p) { return p.card.id; }); };

  test('0단계 숫자 판정: 나아짐 · 그대로 · 나빠짐 · 잴 수 없음 · 회전 순서', function () {
    var cur = session(), use = C.checkMeasurements(cur).usable;
    var judge = function (t, findings) { return C.judgeTarget(t, cur, use, findings || []); };
    eq(judge(pelvisTarget(450)), 'better', '낮아진 게 문제 · 450 → 500(흔들림 합 20 · 5% 22.5 넘음) → 나아짐');
    eq(judge(pelvisTarget(490)), 'same', '490 → 500 은 흔들림 합 안 → 그대로');
    eq(judge(pelvisTarget(560)), 'worse', '560 → 500 → 나빠짐');
    eq(judge(headTarget(13)), 'better', '높아진 게 문제 · 13 → 10 → 나아짐(내려가야 나아짐)');
    eq(judge(headTarget(7)), 'worse', '7 → 10 → 나빠짐');
    var slow = session({ video: { fps: 30, view: null } });
    eq(C.judgeTarget(pelvisTarget(450), slow, C.checkMeasurements(slow).usable, []), 'unknown', '30fps 라 1단계에서 빠진 숫자 → 잴 수 없음');
    var seq = { key: 'rotation_sequence', is: 'sequence_off', value: '몸통 → 골반 → 손', uncertainty: null };
    eq(judge(seq), 'better', '이번에 어긋남 없음 → 나아짐');
    eq(judge(seq, [{ key: 'rotation_sequence', is: 'sequence_off' }]), 'same', '이번에도 어긋남 → 그대로');
  });

  test('0단계 카드 결정: 계속 · 한 주 더 · 2번 연속 그대로 → 바꾸기 · 나빠짐 → 바꾸기 · 잴 수 없음 → 판단 보류 · 문장', function () {
    eq(C.decide('better', 1), { decision: 'keep', same_count: 0 }, '나아짐 → 계속');
    eq(C.decide('same', 0), { decision: 'more', same_count: 1 }, '처음 그대로 → 한 주 더');
    eq(C.decide('same', 1), { decision: 'change', same_count: 0 }, '두 번째 그대로 → 바꾸기');
    eq(C.decide('worse', 0), { decision: 'change', same_count: 0 }, '나빠짐 → 바꾸기');
    eq(C.decide('unknown', 1), { decision: 'hold', same_count: 1 }, '잴 수 없음 → 판단 보류(횟수 그대로)');

    var cur = withMetric('pelvis_peak_velocity', { label: '골반 회전 피크' }), use = C.checkMeasurements(cur).usable;
    var v = C.judgePlan(plan('bat_hip_turn', pelvisTarget(450)), cur, use, [], bat);
    eq(v.lines, ['지난번 훈련(2026-11-15 기록)을 이번 숫자로 확인했어요.', '지난번 훈련 「하체부터 돌리기」: 골반 회전 피크 450 → 500°/s, 나아졌어요 → 계속해요.'], '코드가 쓰는 문장');

    var twice = plan('bat_head_still', headTarget(10));
    twice.cards[0].same_count = 1;
    var c = C.judgePlan(twice, cur, use, [], bat).cards[0];
    ok(c.decision === 'change' && /2번 연속 그대로라 다른 훈련으로 바꿔요\.$/.test(c.text), '두 번째 그대로 → 바꾸기: ' + c.text);

    var both = plan('bat_hip_turn', pelvisTarget(450));
    both.cards[0].targets.push(headTarget(7));
    eq(C.judgePlan(both, cur, use, [], bat).cards[0].result, 'worse', '숫자 하나라도 나빠지면 카드는 나빠짐');
    var cardResult = function (targets) { var p = plan('bat_hip_turn', targets[0]); p.cards[0].targets = targets; return C.judgePlan(p, cur, use, [], bat).cards[0].result; };
    eq(cardResult([pelvisTarget(450), headTarget(10)]), 'better', '나아짐 + 그대로 → 나아짐');
    eq(cardResult([pelvisTarget(450), { key: 'stride_length', is: 'lower_than_last', value: 80, uncertainty: 2 }]), 'better', '나아짐 + 잴 수 없음 → 나아짐');

    var slow = session({ video: { fps: 30, view: null } });
    c = C.judgePlan(plan('bat_hip_turn', pelvisTarget(450)), slow, C.checkMeasurements(slow).usable, [], bat).cards[0];
    ok(c.decision === 'hold' && /카드는 그대로 둬요\. 이 숫자가 잡히게 다시 찍어 주세요\.$/.test(c.text), '잴 수 없음 → 판단 보류 + 짧은 다시 찍기 안내: ' + c.text);
    ok(c.text.split('잴 수 없').length === 2, '「잴 수 없」을 한 번만 말한다: ' + c.text);
    eq(C.judgePlan(plan('no_such_card', pelvisTarget(450)), cur, use, [], bat).cards, [], '지금 쓸 수 없는 카드는 건너뛴다');
  });

  test('2~4단계 반영: 이어가는 카드 먼저 · 바꾸기 카드는 빠짐 · 2번 연속 그대로 → 다음엔 바꾸기 · 판단 보류는 숫자 그대로', async function () {
    var snap = { player: { id: 'P-1' }, sessions: [prevSession(), session()] };   // 골반 600 → 500 → bat_hip_turn 새 후보
    var r1 = await C.runCoach({ snapshot: snap, cards: bat, plan: plan('bat_head_still', headTarget(10)) });
    eq(ids(r1), ['bat_head_still', 'bat_hip_turn'], 'AI 없이: 이어가는 카드(이번 finding 없음) 먼저, 남는 칸은 새 후보');
    eq(r1.plan_check.cards[0].decision, 'more', '머리 10 → 10 그대로 → 한 주 더');
    eq(stepOf(r1, 0).lines[1], r1.plan_check.cards[0].text, '「과정 보기」 0단계 = 판정 문장');

    var rec = C.planRecord({ res: r1, snapshot: snap, at: '2026-11-20T02:00:00.000Z' });
    eq([rec.player_id, rec.motion_type, rec.session_id, rec.session_at], ['P-1', 'batting', 's1', '2026-11-20T01:00:00.000Z'], '처방 기록 머리');
    eq(rec.cards[0], { card_id: 'bat_head_still', targets: [headTarget(10)], same_count: 1 }, '이어가는 카드: 숫자는 이번 값 · 연속 그대로 1번');
    eq(rec.cards[1], { card_id: 'bat_hip_turn', targets: [pelvisTarget(500)], same_count: 0 }, '새 카드: 이번 finding 값 · 흔들림 폭');

    // 「다음 기록」 대신 같은 기록을 다시 쓴다 — runCoach 는 받은 처방만 보므로 판정은 같다(실제로는 lastPlan 이 다음 기록에 이 처방을 준다)
    var r2 = await C.runCoach({ snapshot: snap, cards: bat, plan: rec });
    eq(r2.plan_check.cards.map(function (v) { return v.decision; }), ['change', 'more'], '머리는 2번 연속 그대로 → 바꾸기, 골반 500 → 500 은 처음 그대로 → 한 주 더');
    eq(ids(r2), ['bat_hip_turn'], '바꾸기 카드는 후보에서 빠진다');
    ok(stepOf(r2, 2).lines.some(function (l) { return /바꾸기로 한 카드는 뺐어요: 「머리 움직임 확인하기」/.test(l); }), '2단계에 뺀 카드');

    var noHead = { player: { id: 'P-1' }, sessions: [prevSession(), withMetric('head_displacement', { value: null })] };
    var held = await C.runCoach({ snapshot: noHead, cards: bat, plan: plan('bat_head_still', headTarget(13)) });
    eq([held.plan_check.cards[0].decision, ids(held)[0]], ['hold', 'bat_head_still'], '머리를 못 잰 기록 → 판단 보류, 카드는 유지');
    eq(C.planRecord({ res: held, snapshot: noHead }).cards[0].targets, [headTarget(13)], '판단 보류 카드의 숫자는 그때 값 그대로');
    eq(C.planRecord({ res: { status: 'none', plan_check: { plan: null } }, snapshot: snap }), null, '지난번 훈련도 없고 고른 카드도 없으면 남기지 않는다');

    var low = { player: { id: 'P-1' }, sessions: [prevSession(), session({ quality: 'low' })] };
    var retake = await C.runCoach({ snapshot: low, cards: bat, plan: plan('bat_hip_turn', pelvisTarget(450)) });
    eq([retake.status, retake.plan_check.cards[0].decision, C.planRecord({ res: retake, snapshot: low })], ['retake', 'hold', null], '다시 찍기: 처방은 판단 보류, 새 처방은 남기지 않는다(다시 찍은 기록이 확인해야 한다)');
    eq(retake.summary.split(C.RETAKE).length - 1, 1, '다시 찍기 긴 안내는 요약에 한 번만');

    var flat = { player: { id: 'P-1' }, sessions: [session({ session_id: 's0', recorded_at: '2026-11-10T01:00:00.000Z' }), session()] };   // 달라진 숫자 없음
    var dropped = await C.runCoach({ snapshot: flat, cards: bat, plan: plan('bat_hip_turn', pelvisTarget(560)) });
    eq([dropped.status, dropped.plan_check.cards[0].decision], ['none', 'change'], '처방 카드를 다 바꾸기로 하고 새 후보도 없음 → none');
    var empty = C.planRecord({ res: dropped, snapshot: flat });
    eq([empty.session_id, empty.cards], ['s1', []], '빈 처방을 남긴다 — 다음 기록이 옛 처방과 다시 견줘져 그만둔 카드가 되살아나지 않게');
    eq(C.judgePlan(empty, session(), C.checkMeasurements(session()).usable, [], bat).lines[1], '지난번 훈련에서 이어갈 카드가 없어요.', '빈 처방을 확인하면');

    var lone = C.rulePick([{ card: bat[4], findings: [], plan: { targets: [{ key: 'head_displacement', result: 'same' }] } }]);
    eq([lone.picked[0].numbers_used, lone.summary], [['head_displacement'], '지난번 「머리 움직임 확인하기」 훈련을 이어서 해요.'], '이어가는 카드뿐이면: 근거 숫자는 처방 숫자, 요약은 이어간다는 문장');
  });

  test('4단계 검사: 이어가는 카드가 빠지거나 바꾸기 카드가 들어가면 되돌림 · AI 입력에 지난번 훈련', async function () {
    var low = { key: 'pelvis_peak_velocity', label: '골반 회전 피크', is: 'lower_than_last' };
    var cand = [{ card: { id: 'a' }, findings: [], plan: { targets: [] } }, { card: { id: 'b' }, findings: [low] }], use = ['pelvis_peak_velocity'];
    var out = function (cardIds) {
      return { picked: cardIds.map(function (id) { return { card_id: id, reason: '골반 회전이 낮게 나와 골랐어요.', numbers_used: ['pelvis_peak_velocity'] }; }), summary: '골반 회전을 먼저 연습해요.' };
    };
    var errs = function (cardIds) { return C.validatePick(out(cardIds), cand, use, C.COACH_RULES, ['c']); };
    eq(errs(['a', 'b']), [], '이어가는 카드 a 가 있으면 통과');
    var junk = out(['a', 'b']);
    junk.picked[0].reason = 'velocity 곪예니'; junk.summary = 'summary';
    eq(C.validatePick(junk, cand, use, C.COACH_RULES, ['c']), [], '이어가는 카드의 이유 · 요약은 앱이 바꿔 쓰므로 검사하지 않는다(버릴 글로 다시 묻지 않게)');
    junk.picked[1].reason = '골반 velocity 가 낮아 골랐어요.';
    ok(C.validatePick(junk, cand, use, C.COACH_RULES, ['c']).some(function (e) { return /b 이유에 영어 낱말/.test(e); }), '새 카드의 이유는 그대로 검사');
    ok(errs(['b']).some(function (e) { return /이어가기로 한 카드가 빠졌어요: a/.test(e); }), '이어가는 카드가 빠지면 되돌림');
    ok(errs(['a', 'c']).some(function (e) { return /바꾸기로 한 카드예요: c/.test(e); }), '바꾸기 카드가 들어가면 되돌림');
    var picked = C.outputSchema(cand, use).properties.picked;
    eq(picked.items.properties.card_id.enum, ['a', 'b'], '출력 모양: 후보만(바꾸기 카드 없음)');
    var twoKept = [cand[0], { card: { id: 'b' }, findings: [], plan: { targets: [] } }];
    eq(C.outputSchema(twoKept, use).properties.picked.minItems, 2, '출력 모양: 이어가는 카드가 2장이면 2장 이상');

    var snap = { player: { id: 'P-1' }, sessions: [prevSession(), session()] }, calls = 0, msgs = [];
    var onlyHip = async function (m) {
      calls++; msgs.push(m);
      return '{"picked":[{"card_id":"bat_hip_turn","reason":"골반 회전이 지난 기록보다 낮아 골랐어요.","numbers_used":["pelvis_peak_velocity"]}],"summary":"골반부터 돌리는 연습을 해 봐요."}';
    };
    var r = await C.runCoach({ snapshot: snap, cards: bat, llm: onlyHip, plan: plan('bat_head_still', headTarget(10)) });
    eq([r.source, calls, ids(r)], ['rules', 3, ['bat_head_still', 'bat_hip_turn']], '이어가는 카드를 3번 다 빼먹으면 규칙 결과(이어가는 카드 먼저)');
    var hip = bat.filter(function (c) { return c.id === 'bat_hip_turn'; })[0], hipShort = hip.title.split(' — ')[0];
    var mixed = '지난번 「머리 움직임 확인하기」 훈련을 이어서 해요. 「' + hipShort + '」 훈련도 더해요.';
    eq([r.picked[0].reason, r.picked[1].reason, r.summary], ['지난번 훈련 뒤 숫자가 그대로라 한 주 더 해요.', hip.why, mixed], '규칙 결과: 이어가는 카드의 이유 · 요약은 코드 문장, 새 카드는 카드 설명');
    var input = JSON.parse(msgs[0][1].content);
    eq([input.must_include, input.must_not, 'last_plan' in input], [['bat_head_still'], undefined, false], 'AI 입력: 꼭 넣을 카드만, 뺄 카드가 없으면 그 칸도 없다');
    ok(/must_include 는 꼭 넣고/.test(msgs[0][0].content) && C.promptChars(msgs[0]) <= C.PROMPT_MAX, '꼭 넣을 카드가 있으면 그 지시를 넣고, 그래도 글자 한도 안 — ' + C.promptChars(msgs[0]) + '자');
    ok(!/처방/.test(msgs[0][0].content + msgs[0][1].content), 'AI 입력에 「처방」 낱말 없음(금지 표현이라 AI 가 따라 쓰면 되돌려진다)');

    var both = async function () {
      return '{"picked":[{"card_id":"bat_head_still","reason":"머리 움직임을 한 주 더 확인해요.","numbers_used":["pelvis_peak_velocity"]},'
        + '{"card_id":"bat_hip_turn","reason":"골반 회전이 지난 기록보다 낮아 골랐어요.","numbers_used":["pelvis_peak_velocity"]}],"summary":"골반부터 돌리는 연습을 해 봐요."}';
    };
    r = await C.runCoach({ snapshot: snap, cards: bat, llm: both, plan: plan('bat_head_still', headTarget(10)) });
    eq([r.source, ids(r)], ['ai', ['bat_head_still', 'bat_hip_turn']], '이어가는 카드를 넣으면 AI 결과 통과');
    eq([r.picked[0].reason, r.picked[1].reason, r.summary], ['지난번 훈련 뒤 숫자가 그대로라 한 주 더 해요.', '골반 회전이 지난 기록보다 낮아 골랐어요.', mixed],
      'AI 결과: 이어가는 카드의 이유와 요약은 AI 글(「머리 움직임을 한 주 더…」 · 「골반부터…」) 대신 코드 문장, 새 카드 이유는 AI 글');
    ok(/앱이 정한 문장으로 바꿨어요/.test(stepOf(r, 4).lines.join(' ')), '4단계에 바꿨다고 남김');
    ok(/지난번 훈련\(이어갈 카드 · 바꿀 카드\)을 확인했어요 — 통과/.test(stepOf(r, 4).lines.join(' ')), '4단계에 지난번 훈련 검사 남김');
    eq(r.picked[0].numbers_used, ['head_displacement'], '이어가는 카드의 근거 숫자는 AI 가 고른 것이 아니라 그 카드의 처방 숫자');

    var noHead = { player: { id: 'P-1' }, sessions: [prevSession(), withMetric('head_displacement', { value: null })] };
    r = await C.runCoach({ snapshot: noHead, cards: bat, llm: both, plan: plan('bat_head_still', headTarget(13)) });
    eq([r.source, r.picked[0].numbers_used], ['ai', []], '판단 보류 카드에는 상관없는 숫자를 붙이지 않는다');
    eq(r.picked[0].reason, '이번에 숫자를 잴 수 없어 지난번 훈련을 그대로 둬요.', '판단 보류 카드의 이유');

    var better = { player: { id: 'P-1' }, sessions: [prevSession(), session()] }, hipOnly = async function () {
      return '{"picked":[{"card_id":"bat_head_still","reason":"머리 움직임이 지난 기록보다 높아져서 곪예니 골랐어요.","numbers_used":["head_displacement"]}],"summary":"머리 움직임을 늘려야 해요."}';
    };
    r = await C.runCoach({ snapshot: better, cards: bat, llm: hipOnly, plan: plan('bat_head_still', headTarget(14)) });
    eq([r.plan_check.cards[0].decision, r.picked.length, r.picked[0].reason, r.summary], ['keep', 1, '지난번 훈련 뒤 숫자가 나아져서 이어서 해요.', '지난번 「머리 움직임 확인하기」 훈련을 이어서 해요.'],
      '나아져 계속하는 카드: AI 가 판정과 어긋나거나 깨진 문장을 써도 화면에는 코드 문장');
  });

  // 계산 규칙(ANALYSIS_V)을 올리면 예전 처방은 기준 숫자가 그대로일 때만 쓴다
  test('예전 규칙으로 남긴 처방: 기준 숫자가 지금 기록과 같으면 쓰고, 달라졌으면 버린다', function () {
    var rec = session({ session_id: 's-old' });                       // head_displacement = 10
    var sessions = [rec, session()];
    ok(C.planStillFits(plan('a', headTarget(10)), sessions), '기준 숫자가 그대로면 쓴다');
    eq(C.planStillFits(plan('a', headTarget(9)), sessions), false, '숫자가 달라졌으면 버린다(다시 계산되어 바뀐 기록)');
    eq(C.planStillFits(plan('a', { key: 'gone_metric', is: 'higher_than_last', value: 3, uncertainty: 1 }), sessions), false,
       '그 기록에서 더는 못 재는 숫자면 버린다 — 달라졌는지 알 수 없다');
    eq(C.planStillFits(plan('a', headTarget(10), { session_id: 'no-such' }), sessions), false, '기준 기록이 없으면 버린다');
    // 카드를 다 바꾸기로 한 빈 처방은 기준 숫자가 없다 → 규칙이 바뀌어도 그대로 쓴다(안 쓰면 그만둔 카드가 되살아난다)
    ok(C.planStillFits({ session_id: 's-old', cards: [] }, sessions), '빈 처방은 그대로 쓴다');
    ok(C.planStillFits(plan('a', { key: 'rotation_sequence', is: 'sequence_off', value: '골반 → 몸통 → 손', uncertainty: null }), sessions),
       '회전 순서처럼 글자인 기준값은 세지 않는다');
  });

  test('지난번 훈련 없음 · 처방 찾기(앞선 기록 · 같은 선수 · 같은 동작) · 쌓기(덮어쓰기 · 20개)', async function () {
    var r = await C.runCoach({ snapshot: { player: { id: 'P-1' }, sessions: [prevSession(), session()] }, cards: bat });
    eq([stepOf(r, 0).lines, r.plan_check.cards], [['처음 받는 훈련 방향이에요.'], []], '지난번 훈련이 없으면');

    var at = function (day) { return '2026-11-' + day + 'T00:00:00.000Z'; };
    var plans = [
      plan('a', headTarget(1), { session_id: 'x1', session_at: at(10) }),
      plan('b', headTarget(1), { session_id: 'x2', session_at: at(12) }),
      plan('c', headTarget(1), { session_id: 'x3', session_at: at(25) }),                     // 지금 기록보다 뒤
      plan('d', headTarget(1), { session_id: 'x4', session_at: at(14), player_id: 'P-2' }),   // 묶기 전 다른 이름(ID)으로 받은 처방
      plan('e', headTarget(1), { session_id: 'x5', session_at: at(14), motion_type: 'pitching' }),
      plan('f', headTarget(1), { session_id: 's1', session_at: at(19) }),                     // 지금 기록 자신
    ];
    var find = function (sessionIds) {
      var p = C.lastPlan(plans, { sessionIds: sessionIds, motionType: 'batting', sessionId: 's1', before: '2026-11-20T01:00:00.000Z' });
      return p && p.cards[0].card_id;
    };
    var mine = ['x1', 'x2', 'x3', 'x5', 's1'];   // 이 선수의 저장 기록(x4 는 아직 묶지 않은 다른 이름의 기록)
    eq(find(mine), 'b', '앞선 기록 중 가장 최근(뒤 기록 · 다른 선수 · 다른 동작 · 지금 기록 자신은 뺀다)');
    eq(find(mine.concat('x4')), 'd', '다른 이름을 묶으면 그 이름 기록에서 받은 처방도 본다(익명 ID 가 달라도)');
    eq(find(['zz']), null, '처방이 없으면 null');

    var list = [];
    for (var i = 1; i <= 25; i++) list = C.mergePlans(list, plan('a', headTarget(i), { session_id: 'n' + i, session_at: at(String(i).padStart(2, '0')) }));
    eq(list.length, 20, '선수당 · 동작당 20개');
    ok(!list.some(function (p) { return p.session_id === 'n5'; }) && list.some(function (p) { return p.session_id === 'n6'; }), '오래된 것부터 지운다');
    list = C.mergePlans(list, plan('z', headTarget(0), { session_id: 'n25', session_at: at(25) }));
    eq(list.filter(function (p) { return p.session_id === 'n25'; }).map(function (p) { return p.cards[0].card_id; }), ['z'], '같은 session_id 는 덮어쓴다');
    eq(C.mergePlans(list, plan('q', headTarget(0), { player_id: 'P-2', session_id: 'n1' })).length, 21, '다른 선수는 따로 센다');
    var relinked = C.mergePlans(list, plan('r', headTarget(0), { player_id: 'P-2', session_id: 'n25', session_at: at(25) }));
    eq(relinked.filter(function (p) { return p.session_id === 'n25'; }).map(function (p) { return [p.player_id, p.cards[0].card_id]; }), [['P-2', 'r']], '같은 기록을 묶은 뒤(익명 ID 가 바뀜) 다시 받으면 옛 처방을 지운다');
  });
  // 평범한 주소에서 카드가 0장이던 버그는 page-coach.js 에 있었고, 예전 테스트는 그걸 「맞는 동작」으로 못 박고 있었다.
  //  화면을 띄우는 테스트는 없으니(하네스 페이지는 index.html) 글로 본다 — 되돌리면 이 테스트가 깨진다
  test('page-coach.js: 승인 여부로 카드를 걸러내지 않고, 검증 모드 칸은 지금 주소로 가린다', async function () {
    var src = await (await fetch('/js/motion/page-coach.js')).text();
    ok(src.indexOf('coach_approved') < 0 && src.indexOf('usableCards') < 0, '승인 여부로 카드를 거르지 않는다');
    ok(/cards = await cardsFor\(/.test(src), '카드는 받은 그대로 쓴다');
    ok(/showVerify = \(saved\) => !!saved\.verify && verifyMode\(\)/.test(src), '검증 모드 칸은 저장값 + 지금 주소 둘 다 봐야 보인다');
    ok(src.indexOf('if (saved.verify)') < 0, '저장값만 보고 검증 모드 칸을 열지 않는다');
    var shown = src.match(/showVerify\(saved\)/g) || [];
    eq(shown.length, 2, '지도자 확인 줄 · 검증 기록 칸 두 곳');
  });
  test('「AI 가 틀리면?」 시연: 틀린 답 세 개를 4단계가 모두 되돌리고 규칙으로 바꾼다', async function () {
    var L = await import('/js/motion/coach-llm.js?v=4');
    var W = await import('/js/motion/wrong-answers.js?v=2');
    var all = bat.concat(pitch).map(function (c) { return c.id; });
    ok(all.indexOf(W.MADE_UP_CARD) < 0, '지어낸 카드 id 는 카드 파일에 없다');
    var log = [], r = await C.runCoach({ snapshot: L.DEVICE_SAMPLE, cards: bat, llm: W.scriptedLlm(W.WRONG_ANSWERS, log) });
    var back = stepOf(r, 4).lines.filter(function (l) { return l.indexOf('되돌림') === 0; });
    eq([log.length, back.length, r.source], [3, 3, 'rules'], '세 번 묻고 세 번 되돌린 뒤 규칙');
    ok(/방향이 숫자와 반대/.test(back[0]), '1번 방향: ' + back[0]);
    ok(/쓰면 안 되는 표현/.test(back[1]), '2번 금지 표현: ' + back[1]);
    ok(/후보에 없는 카드/.test(back[2]), '3번 없는 카드: ' + back[2]);
    ok(r.picked.every(function (p) { return all.indexOf(p.card.id) >= 0; }), '화면에 나간 카드는 진짜 카드');
    var shown = back.map(function (l) { return W.koreanIds(l, bat); }).join(' / ');
    ok(!/[a-z]+_[a-z]+/.test(shown) && shown.indexOf('「' + W.MADE_UP_TITLE + '」') > 0, '화면 글에 영어 카드 id 가 없다: ' + shown);
  });
})();
