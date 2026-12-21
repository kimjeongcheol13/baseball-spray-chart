// 동작 분석 — 화면이 가려지면(다른 앱 · 다른 탭 · 화면 꺼짐) 할 수 없는 일만 쉬고, 돌아오면 이어서 한다
//  · 파일을 차례대로 푸는 읽기(decode.js)는 가려져도 계속한다 — 컴퓨터는 탭을 옮겨도 끝까지 읽는다(2026-12-21 확인)
//    선수 고르기도 가려진 동안은 그 프레임만 파일에서 푼다(pose.js findPeople)
//  · 영상을 옮기거나 재생해 읽는 일은 가려지면 화면이 다시 그려지지 않아 할 수 없다 → 그 앞에서만 untilVisible() 을 기다린다(pose.js)
//  · 폰은 가려진 동안 페이지를 멈추거나 GPU 를 끊기도 한다. 멈춘 것은 돌아오면 저절로 이어지고,
//    GPU 가 끊기면 엔진이 오류 없이 빈 답을 낼 수 있어 작은 WebGL 화면 하나를 같이 띄워 두고 그것이 끊겼는지 본다(watchGpu)
export function makePause(doc = document, now = () => performance.now()) {
  let hiddenAt = doc.hidden ? now() : null, total = 0, changes = 0, waiting = [], tell = () => {};
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden === (hiddenAt !== null)) return;   // 같은 알림이 두 번 왔다
    changes++;
    if (doc.hidden) { hiddenAt = now(); return; }
    total += now() - hiddenAt;
    hiddenAt = null;
    const go = waiting;
    waiting = [];
    if (go.length) tell(false);
    go.forEach((resume) => resume());
  });
  const hiddenMs = () => total + (hiddenAt === null ? 0 : now() - hiddenAt);
  return {
    untilVisible: () => (hiddenAt === null ? Promise.resolve() : new Promise((resolve) => { if (waiting.push(resolve) === 1) tell(true); })),
    onPause: (fn) => { tell = fn; },   // 정말 쉬기 시작하면 fn(true), 돌아와 이어서 하면 fn(false)
    flips: () => changes,       // 지금까지 가려지거나 돌아온 횟수 — 앞뒤로 견줘 그 사이 화면이 바뀌었는지 본다
    hiddenMs,
    seenNow: () => now() - hiddenMs(),   // 화면이 보인 시간만 가는 시계(ms) — 다시 읽기 상한은 이것으로 잰다
  };
}
export const { untilVisible, onPause, flips, hiddenMs, seenNow } = makePause();

let sentinel = null;
// 지금부터 GPU 가 끊기는지 본다(엔진을 만들 때 부른다)
export function watchGpu() {
  if (sentinel && !sentinel.isContextLost()) return;
  sentinel = document.createElement('canvas').getContext('webgl');
}
export const gpuLost = () => Boolean(sentinel && sentinel.isContextLost());
