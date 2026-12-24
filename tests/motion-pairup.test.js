// 동작 분석(컴퓨터 · motion-pc.html) — 두 영상을 알아서 맞추기: 같은 공 짝짓기(pairup.js) · 고르는 차례(pairball.js) · 소리로 시작 차이 재기(soundsync.js) · 같은 파일 알아채기 · 저장한 기록의 순간(saved.js markOf)
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var load = function () { return import('/js/motion/pairup.js?v=1'); };
  var two = function (p) { return p && [Math.round(p.a * 100) / 100, Math.round(p.b * 100) / 100]; };

  test('같은 공 짝짓기: 공이 하나씩이면 그대로 · 여러 개면 간격이 맞는 공끼리', async function () {
    var P = await load();
    eq(two(P.pairMoments([2.1], [7.4])), [2.1, 7.4], '하나씩');
    // 영상 2 가 12초 먼저 켜졌고 첫 공은 영상 1 에 없다. 찾은 시각은 0.1~0.2초씩 흔들린다
    eq(two(P.pairMoments([3, 21.2, 38], [4.5, 15.1, 33, 50.2])), [3, 15.1], '앞이 잘린 영상');
    eq(two(P.pairMoments([5, 20, 47], [2, 29])), [20, 2], '영상 1 의 첫 공이 영상 2 에 없음');
  });

  test('같은 공 짝짓기: 어느 공인지 알 수 없으면 고르지 않는다', async function () {
    var P = await load();
    eq(P.pairMoments([3], [4, 20, 35]), null, '한 번 대 세 번');
    eq(P.pairMoments([10, 20, 30], [5, 15]), null, '공 사이 간격이 똑같아 두 가지로 맞음');
    eq(P.pairMoments([], [4]), null, '한쪽에서 못 찾음');
  });

  test('같은 공 짝짓기: 사용자가 정한 순간은 그대로 두고 다른 영상을 맞춘다', async function () {
    var P = await load(), a = [3, 21.2, 38], b = [15, 33, 50.2];
    eq(two(P.pairMoments(a, b, 21, null)), [21, 33], '영상 1 의 둘째 공');
    eq(two(P.pairMoments(a, b, null, 50)), [38, 50], '영상 2 의 셋째 공');
    eq(two(P.pairMoments(a, [15, 50.2], 21.2, null)), [21.2, 33.2], '영상 2 에서 놓친 공도 시작 차이로 안다');
    eq(two(P.pairMoments([3, 20, 35], [7], 20, null)), [20, 7], '다른 영상에 공이 하나뿐');
    eq(P.pairMoments([], [4, 20, 35], 3, null), null, '한쪽만 정했는데 다른 쪽은 여러 개');
  });

  test('같은 공 짝짓기: 간격이 두 공 이상에서 맞아야 확인한 것이다 · 영상 밖의 시각을 알아챈다', async function () {
    var P = await load();
    eq(P.pairMoments([3, 21.2, 38], [4.5, 15.1, 33, 50.2]).sure, true, '세 공의 간격이 맞음');
    eq(P.pairMoments([35], [4]).sure, false, '하나씩이면 다른 공일 수 있다');
    eq(P.pairMoments([3, 20, 35], [4], 35, null).sure, false, '정한 공과 하나뿐인 공');
    var past = P.pairMoments([20, 35], [5, 20], 60, null), before = P.pairMoments([20, 36], [3, 19], 5, null);
    eq(two(past), [60, 45], '30초짜리 영상 2 의 끝을 넘음');
    eq([P.bothInside(past, 70, 30), P.bothInside(before, 70, 30), P.bothInside({ a: 20, b: 5 }, 70, 30)], [false, false, true], '영상 안인지');
  });

  test('소리로 시작 차이를 알 때: 두 영상에서 모두 찾은 공을 먼저 · 없으면 한쪽에서만 찾은 공 · 함께 찍힌 공이 없으면 고르지 않는다', async function () {
    var P = await load();
    eq(two(P.pairBySound([5, 12, 30], [4.5, 23.05], -7, 60, 50)), [30, 23], '가장 잘 맞는 공 — 영상 2 의 시각은 소리로 맞춘 것');
    eq(two(P.pairBySound([5, 12], [], -7, 60, 50)), [12, 5], '영상 1 에서만 찾음 — 5초 공은 영상 2 를 켜기 전이라 건너뛴다');
    eq(two(P.pairBySound([], [3], -7, 60, 50)), [10, 3], '영상 2 에서만 찾음');
    eq(P.pairBySound([5], [], -7, 60, 50), null, '영상 2 에는 없는 공');
    eq(two(P.pairBySound([7.1, 20], [], -7, 60, 50)), [20, 13], '영상 2 를 켜자마자 던진 공보다 앞이 다 찍힌 공');
    eq(two(P.pairBySound([7.1], [], -7, 60, 50)), [7.1, 0.1], '그 공뿐이면 그것');
    eq([P.pairBySound([12], [], -7, 60, 50).from, P.pairBySound([], [3], -7, 60, 50).from], [0, 1], '공을 찾은 영상');
  });

  test('소리: 음색 · 크기 · 잡음이 달라도 시작 차이를 되찾고, 서로 다른 소리는 고르지 않는다', async function () {
    var S = await import('/js/motion/soundsync.js?v=1'), seconds = 14, late = 2.37;
    var first = sound(1, seconds), second = muffled(first.subarray(Math.round(late * 8000)));
    var got = S.soundShift(first, second);
    ok(got !== null && Math.abs(got + late) <= 0.02, '기대 ' + -late + ', 실제 ' + got);
    eq(S.soundShift(first, muffled(sound(2, seconds))), null, '다른 소리');
    eq(S.soundShift(first, new Float32Array(seconds * 8000)), null, '소리가 비어 있음');
    eq(S.soundShift(first, first.subarray(0, 4000)), null, '너무 짧음');
  });

  test('소리: 조용한 곳에서 「탁」 소리가 한두 번뿐인 다른 영상 둘을 같은 때로 보지 않는다', async function () {
    var S = await import('/js/motion/soundsync.js?v=1'), wrong = [];
    for (var k = 1; k <= 12; k++) {
      for (var pops = 1; pops <= 3; pops++) {
        var got = S.soundShift(sound(k * 7 + 3, 8, pops, 0.002), sound(k * 13 + 1001, 8, pops, 0.002));
        if (got !== null) wrong.push(k + '번 · ' + pops + '번 탁 → ' + got);
      }
    }
    eq(wrong, [], '잘못 맞춘 것');
  });

  test('고르는 차례: 소리가 맞으면 공을 찾은 영상을 다듬고 다른 영상은 시작 차이만큼 옮긴다', async function () {
    var got = await pick([{ marks: [] }, { marks: [3] }], { settle: 0.2 });
    eq(got.read, ['다듬기 2: 3', '그대로 1: 5.57'], '영상 2 에서만 찾음');
    eq([got.out.ok, got.out.sure, got.out.rough, got.out.balls], [true, true, false, 1]);
    got = await pick([{ marks: [5] }, { marks: [] }], { settle: -0.1 });
    eq(got.read, ['다듬기 1: 5', '그대로 2: 2.53'], '영상 1 에서만 찾음');
    got = await pick([{ marks: [5] }, { marks: [2.6] }]);
    eq([got.looked, got.out.rough], [[1, 2], false], '두 영상에서 찾은 순간이 같음');
    got = await pick([{ marks: [5] }, { marks: [8] }]);
    eq([got.read, got.out.sure, got.out.rough], [['다듬기 1: 5', '그대로 2: 2.63'], true, true], '서로 다르면 어느 한쪽이 틀린 것이라 알린다');
  });

  test('고르는 차례: 저장한 기록 둘이 다른 공이면 소리로 같은 공에 맞춘다 · 둘 다 직접 정했으면 소리를 듣지 않는다', async function () {
    var got = await pick([{ given: 5 }, { given: 9 }]);
    eq([got.read, got.out.sure], [['그대로 1: 5', '그대로 2: 2.63'], true], '저장한 기록 둘');
    got = await pick([{ given: 5 }, { given: 9, picked: true }]);
    eq(got.read, ['그대로 2: 9', '그대로 1: 11.37'], '직접 정한 쪽을 따른다');
    got = await pick([{ given: 5, picked: true }, { given: 9, picked: true }]);
    eq([got.read, got.heard, got.out.sure], [['그대로 1: 5', '그대로 2: 9'], 0, true], '둘 다 직접 정함');
    eq((await pick([{ given: 1, picked: true }, {}])).out, { ok: false, reason: 'alone' }, '영상 2 를 켜기 전의 공');
  });

  test('고르는 차례: 소리로 알 수 없으면 순간으로 맞추고, 확인하지 못한 것은 알린다', async function () {
    var mute = { mute: true }, got = await pick([{ marks: [5] }, { marks: [9] }], mute);
    eq([got.read, got.out.sure], [['다듬기 1: 5', '다듬기 2: 9'], false], '하나씩');
    got = await pick([{ given: 5 }, { given: 9 }], mute);
    eq([got.read, got.out.sure], [['그대로 1: 5', '그대로 2: 9'], false], '저장한 기록 둘');
    eq((await pick([{ marks: [2, 6], given: 13, picked: true }, { marks: [4, 8] }], mute)).out, { ok: false, reason: 'alone' }, '영상 2 가 끝난 뒤의 공');
    eq((await pick([{ marks: [5] }, { marks: [] }], mute)).out, { ok: false, reason: 'none', at: 1 }, '영상 2 에서 못 찾음');
    eq((await pick([{ marks: [5] }, { marks: [1, 4, 9] }], mute)).out, { ok: false, reason: 'many' }, '어느 공인지 모름');
    eq((await pick([{ marks: [5] }, { marks: null }], mute)).out, { ok: false, reason: 'stopped' }, '그만두기');
  });

  test('고르는 차례: 느리게 늘린 영상은 소리를 듣지 않고, 시각은 실제 초로 견준 뒤 영상 초로 읽는다', async function () {
    // 영상 1 은 4배 · 영상 2 는 8배 느린 영상. 실제 2 · 8초와 3 · 9초의 공
    var got = await pick([{ marks: [8, 32], slow: 4, length: 56 }, { marks: [24, 72], slow: 8, length: 93 }]);
    eq([got.read, got.heard, got.out.sure], [['다듬기 1: 8', '다듬기 2: 24'], 0, true]);
  });

  test('같은 영상: 이름이 달라도 내용이 같으면 알아챈다', async function () {
    var P = await load(), bytes = new Uint8Array(700000).map(function (v, i) { return (i * 31) % 251; });
    var file = function (list, name) { return new File([list], name); }, other = bytes.slice();
    other[699999] ^= 1;
    ok(await P.sameFile(file(bytes, 'a.mp4'), file(bytes, '복사본.mp4')), '내용이 같음');
    ok(!await P.sameFile(file(bytes, 'a.mp4'), file(other, 'a.mp4')), '끝이 다름');
    ok(!await P.sameFile(file(bytes, 'a.mp4'), file(bytes.slice(1), 'a.mp4')), '길이가 다름');
  });

  test('저장한 기록의 순간: 직접 정한 프레임의 영상 시각 · 다른 기기에서 받은 영상은 잘린 앞만큼 뺀다', async function () {
    var S = await import('/js/motion/saved.js?v=15'), L = await import('/js/motion/library.js?v=30');
    var clip = Object.assign(L.packFrames(standing(60)), { hz: 30, start: 10, aspect: 16 / 9, slow: 1, eventIndex: 45 });
    var at = function (e) { return Math.round(S.markOf(Object.assign({ mode: 'pitch', hand: 'R' }, e), clip) * 100) / 100; };
    eq(at({ local: true, video: {} }), 11.52, '이 기기의 영상 — 46번째 장의 가운데');
    eq(at({ local: false, cloudVideo: { offset: 8 } }), 3.52, '앞 8초를 자르고 보낸 영상');
    var slowed = Object.assign({}, clip, { slow: 4 });
    eq(Math.round(S.markOf({ mode: 'pitch', hand: 'R', local: true, video: {} }, slowed) * 100) / 100, 11.52, '4배 느린 영상도 영상 시각 그대로');
    // 앱이 옮겨 둔 임팩트를 그대로 확인해 저장한 타격도 정한 그 프레임이다(옮기기 전 칸이 아니라)
    [45, 46, 47, 48].forEach(function (k) { eq(Math.round((S.markOf({ mode: 'bat', hand: 'R', local: true, video: {} }, Object.assign({}, clip, { eventIndex: k })) - 10) * 30 - 0.5), k, '타격 ' + k); });
    eq(S.markOf({ mode: 'pitch', hand: 'R', local: true, video: {} }, Object.assign({}, clip, L.packFrames([{ world: null, image: null }]), { eventIndex: null })), null, '관절이 없음');
  });

  // 씨앗이 같으면 늘 같은 수(0~1)
  function random(seed) {
    var s = seed * 48271 % 2147483647;
    return function () { s = s * 48271 % 2147483647; return s / 2147483647; };
  }
  // pairball.js 를 엔진 없이 돌린다. cams = 영상마다 { marks(찾을 순간들 | null = 그만두기), given, picked, slow, length }
  //  · 영상 2 는 영상 1 보다 2.37초 늦게 켰다. mute = 소리 없음 · settle = 다듬으면 순간이 이만큼 옮겨진다
  async function pick(cams, how) {
    var B = await import('/js/motion/pairball.js?v=24'), first = sound(1, 14), pcm = [first, muffled(first.subarray(Math.round(2.37 * 8000)))];
    var log = { read: [], looked: [], heard: 0 }, set = how || {}, round = function (t) { return Math.round(t * 100) / 100; };
    var views = cams.map(function (cam, i) {
      var source = { at: i, blob: { at: i, size: 1 }, slow: cam.slow || 1, video: { duration: cam.length || pcm[i].length / 8000 } };
      return { source: source, given: cam.given === undefined ? null : cam.given, picked: Boolean(cam.picked), cache: {}, hooks: {} };
    });
    log.out = await B.readSameBall(views, {}, function () {}, {
      loadSound: async function (blob) { log.heard++; return set.mute ? null : pcm[blob.at]; },
      findMarks: async function (source) { log.looked.push(source.at + 1); return cams[source.at].marks && { marks: cams[source.at].marks, whole: null }; },
      readFixed: async function (source, opt, mark) { log.read.push('그대로 ' + (source.at + 1) + ': ' + round(mark)); return { read: {}, mark: mark }; },
      readMark: async function (source, opt, mark) { log.read.push('다듬기 ' + (source.at + 1) + ': ' + round(mark)); return { read: {}, mark: mark + (set.settle || 0) }; },
    });
    return log;
  }

  // 초당 8000칸 · 잡음(hiss) 위에 「탁」 소리가 제멋대로 pops 번(안 적으면 1초에 두 번쯤) 난다
  function sound(seed, seconds, pops, hiss) {
    var rnd = random(seed), out = new Float32Array(seconds * 8000).map(function () { return (rnd() - 0.5) * (hiss || 0.02); });
    for (var k = 0; k < (pops || seconds * 2); k++) {
      var at = Math.floor(rnd() * (out.length - 800)), loud = 0.2 + rnd() * 0.6;
      for (var j = 0; j < 800; j++) out[at + j] += (rnd() - 0.5) * loud * Math.exp(-j / 150);
    }
    return out;
  }
  // 다른 폰으로 녹음한 것처럼: 높은 소리를 깎고 · 작게 · 울림과 다른 잡음을 더한다
  function muffled(pcm) {
    var rnd = random(99), low = 0;
    return pcm.map(function (v, i) { low += 0.5 * (v - low); return low * 0.3 + (i > 400 ? pcm[i - 400] * 0.1 : 0) + (rnd() - 0.5) * 0.01; });
  }
  // 손을 조금씩 흔들며 서 있는 사람 n 장
  function standing(n) {
    var spots = { 0: [0, -0.7], 11: [0.2, -0.5], 12: [-0.2, -0.5], 13: [0.3, -0.25], 14: [-0.3, -0.25], 15: [0.3, 0], 16: [-0.3, 0], 23: [0.12, 0], 24: [-0.12, 0], 25: [0.12, 0.4], 26: [-0.12, 0.4], 27: [0.12, 0.8], 28: [-0.12, 0.8] };
    return Array.from({ length: n }, function (_, i) {
      var world = Array.from({ length: 33 }, function (_, j) {
        var p = spots[j] || spots[0], sway = j === 15 || j === 16 ? 0.05 * Math.sin(i / 5) : 0;
        return { x: p[0] + sway, y: p[1], z: 0, visibility: 1 };
      });
      return { world: world, image: world.map(function (p) { return { x: 0.5 + p.x * 0.2, y: 0.5 + p.y * 0.3, z: 0, visibility: 1 }; }) };
    });
  }
})();
