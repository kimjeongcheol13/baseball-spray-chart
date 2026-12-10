// 동작 분석 — 릴리스 · 임팩트 확인 띠 (js/motion/strip-frames.js): 띠에 넣을 프레임 번호 · 그림 밑 글자
(function () {
  var T = window.__T, ok = T.ok, eq = T.eq, test = T.test;
  var S;

  test('(준비) 확인 띠 모듈을 불러온다', async function () {
    S = await import('/js/motion/strip-frames.js?v=1');
    ok(typeof S.stripIndexes === 'function', '모듈 로드');
  });

  test('가운데 앞뒤 3장씩, 클립 끝에서는 안쪽으로 민다', function () {
    eq(S.stripIndexes(10, 30).join(','), '7,8,9,10,11,12,13', '가운데');
    eq(S.stripIndexes(1, 30).join(','), '0,1,2,3,4,5,6', '앞 끝');
    eq(S.stripIndexes(29, 30).join(','), '23,24,25,26,27,28,29', '뒤 끝');
    eq(S.stripIndexes(2, 4).join(','), '0,1,2,3', '7장보다 짧은 클립');
  });

  test('그림 밑 글자: 고른 순간 · 앞은 −, 뒤는 +', function () {
    eq(S.offsetText(10, 10), '고른 순간');
    eq(S.offsetText(8, 10), '−2');
    eq(S.offsetText(13, 10), '+3');
  });

  test('그림 밑 시간: 1000분의 1초 · 앞은 −, 뒤는 +', function () {
    eq(S.secondsText(0), '0초');
    eq(S.secondsText(-0.0667), '−0.067초');
    eq(S.secondsText(0.1), '+0.100초');
  });
})();
