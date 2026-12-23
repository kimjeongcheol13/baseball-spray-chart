// 동작 분석 — 화면이 가려지면(다른 앱 · 다른 탭 · 화면 꺼짐) 할 수 없는 일만 쉬고, 돌아오면 이어서 한다
//  · 파일을 차례대로 푸는 읽기(decode.js)는 가려져도 계속한다 — 컴퓨터는 탭을 옮겨도 끝까지 읽는다(2026-12-21 확인)
//    선수 고르기도 가려진 동안은 그 프레임만 파일에서 푼다(pose.js findPeople)
//  · 영상을 옮기거나 재생해 읽는 일은 가려지면 화면이 다시 그려지지 않아 할 수 없다 → 그 앞에서만 untilVisible() 을 기다린다(pose.js)
//  · 폰은 가려진 동안 페이지를 멈추거나 GPU 를 끊기도 한다. 멈춘 것은 돌아오면 저절로 이어지고,
//    GPU 가 끊기면 엔진이 오류 없이 빈 답을 낼 수 있어 작은 WebGL 화면 하나를 같이 띄워 두고 그것이 끊겼는지 본다(watchGpu)
//  · 멈춘 시간 = 기다린 시간 + 페이지가 얼어 있던 시간. 가려져도 계속 읽은 시간은 멈춘 것이 아니다(2026-12-22: 가려진 시간을 다 빼서 뒤 탭에서 5분 상한이 안 걸렸다)
//    언 것은 크롬이 알려 준다(freeze · resume). 아이폰 · 절전은 말없이 멈춘다 → 가려진 동안 1초마다 뛰는 시계가 크게 건너뛰었으면 그만큼 언 것으로 본다
const BEAT_MS = 1000;
const gapLimit = (doc) => ('onfreeze' in doc ? 90000 : 10000);   // 크롬은 5분 넘게 가려진 탭의 시계를 1분에 한 번만 울린다 → 그보다 길게 건너뛴 것만
export function makePause(doc = document, now = () => performance.now(), every = setInterval, stopEvery = clearInterval) {
  let hidden = doc.hidden, changes = 0, waiting = [], tell = () => {};
  let total = 0, stops = 0, stoppedAt = null, last = now(), timer = null;
  const why = new Set();   // 지금 멈춰 있는 까닭 'wait' · 'freeze' — 겹치면 한 번으로 센다
  // 마지막으로 살아 있던 때부터 지금까지가 너무 길면 그 시간(ms), 아니면 0
  const silentMs = () => {
    const at = now(), gap = at - last;
    last = at;
    return gap < gapLimit(doc) ? 0 : gap;
  };
  const stop = (reason) => {
    if (!why.size) { total += silentMs(); stoppedAt = last; stops++; }   // 바쁠 때는 「얼었다」 신호가 풀릴 때에야 온다 → 그 앞의 조용한 시간도 넣는다
    why.add(reason);
  };
  const go = (reason) => {
    if (!why.delete(reason) || why.size) return;
    last = now();
    total += last - stoppedAt;
  };
  const beat = () => {
    const gap = silentMs();
    if (why.size || !gap) return;
    stops++;
    total += gap;
  };
  const watch = () => { last = now(); timer = every(beat, BEAT_MS); };
  if (hidden) watch();
  doc.addEventListener('freeze', () => stop('freeze'));
  doc.addEventListener('resume', () => go('freeze'));
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden === hidden) return;   // 같은 알림이 두 번 왔다
    hidden = doc.hidden;
    changes++;
    if (hidden) { watch(); return; }
    stopEvery(timer);
    beat();
    go('wait');
    const resumes = waiting;
    waiting = [];
    if (resumes.length) tell(false);
    resumes.forEach((resume) => resume());
  });
  const stoppedMs = () => total + (why.size ? now() - stoppedAt : 0);
  const wait = (resolve) => {
    if (waiting.push(resolve) > 1) return;
    stop('wait');
    tell(true);
  };
  return {
    untilVisible: () => (hidden ? new Promise(wait) : Promise.resolve()),
    onPause: (fn) => { tell = fn; },   // 정말 쉬기 시작하면 fn(true), 돌아와 이어서 하면 fn(false)
    flips: () => changes,       // 지금까지 가려지거나 돌아온 횟수 — 앞뒤로 견줘 그 사이 화면이 바뀌었는지 본다
    stops: () => stops,         // 지금까지 정말 멈춘 횟수
    stoppedMs,
    runningNow: () => now() - stoppedMs(),   // 멈춘 동안은 안 가는 시계(ms) — 다시 읽기 상한은 이것으로 잰다
  };
}
export const { untilVisible, onPause, flips, stops, stoppedMs, runningNow } = makePause();

let sentinel = null;
// 지금부터 GPU 가 끊기는지 본다(엔진을 만들 때 부른다)
export function watchGpu() {
  if (sentinel && !sentinel.isContextLost()) return;
  sentinel = document.createElement('canvas').getContext('webgl');
}
export const gpuLost = () => Boolean(sentinel && sentinel.isContextLost());
