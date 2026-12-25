// 동작 분석(컴퓨터 · motion-pc.html) — 저장한 영상 목록(js/motion/saved.js): 내 계정 기록 합치기 · 영상을 꺼낼 수 있는 기록만 남기기
(function () {
  var T = window.__T, eq = T.eq, test = T.test;
  var ids = function (list) { return list.map(function (e) { return e.id; }); };
  var entry = function (id, o) { return Object.assign({ id: id, at: '2026-12-0' + id + 'T00:00:00Z', mode: 'pitch', hand: 'R', metrics: {}, hasData: true, video: null }, o || {}); };
  var row = function (id, o, deleted) { return { entry_id: String(id), entry: entry(id, o), deleted: Boolean(deleted), has_clip: 1 }; };
  var cloud = function (path, size) { return { path: path, size: size || 50000 }; };

  test('저장한 영상: 다른 기기 기록을 더하고 · 지운 기록을 빼고 · 최신이 앞에 온다', async function () {
    var S = await import('/js/motion/saved.js?v=18');
    var log = [entry(5), entry(2), entry(1)];
    var list = S.mergeRows(log, [row(5), row(2, { cloudVideo: cloud('me/2.mp4') }), row(1, {}, true), row(4, { cloudVideo: cloud('me/4.mp4') })]);
    eq(ids(list), [5, 4, 2], '1 은 지움 · 4 는 새로 옴');
    eq(list[2].cloudVideo.path, 'me/2.mp4', '나중에 올라온 영상 표시를 붙인다');
    eq([log.length, log[1].cloudVideo], [3, undefined], '이 기기 기록은 고치지 않는다');
  });

  test('저장한 영상: 이 기기에 있거나 계정에서 받을 수 있는 것만 · 빈 파일은 뺀다', async function () {
    var S = await import('/js/motion/saved.js?v=18');
    var here = entry(1, { video: { sig: 'a', size: 50000 } }), gone = entry(2, { video: { sig: 'b', size: 50000 } });
    var sent = entry(3, { cloudVideo: cloud('me/3.mp4') }), empty = entry(4, { cloudVideo: cloud('me/4.webm', 110) });
    var blank = entry(6, { video: { sig: 'c', size: 110 } }), list = [here, gone, sent, empty, blank, entry(5)];
    eq(ids(S.withVideo(list, ['a', 'c'], false)), [1], '로그인 안 함');
    eq(S.withVideo(list, ['a', 'c'], true).map(function (e) { return [e.id, e.local]; }), [[1, true], [3, false]], '로그인함');
  });
})();
