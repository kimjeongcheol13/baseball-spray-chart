// 동작 분석 — 화면이 가려지면(다른 앱 · 다른 탭 · 화면 꺼짐) 읽기를 쉬고, 돌아오면 이어서 한다
//  · 가려진 동안은 화면을 다시 그리지 않아 requestAnimationFrame 이 오지 않고, 안드로이드는 GPU 를 끊기도 한다
//    → 읽는 쪽(decode.js · pose.js)이 한 장마다 untilVisible() 을 기다린다. 쉬는 시간은 상한 · 남은 시간에서 뺀다(activeNow)
//  · GPU 가 끊기면 엔진은 오류 없이 빈 답을 낼 수 있다 → 작은 WebGL 화면 하나를 같이 띄워 두고 그것이 끊겼는지 본다(watchGpu)
export function makePause(doc = document, now = () => performance.now()) {
  let hiddenAt = doc.hidden ? now() : null, total = 0, count = 0, waiting = [];
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden) {
      if (hiddenAt === null) { hiddenAt = now(); count++; }
      return;
    }
    if (hiddenAt !== null) total += now() - hiddenAt;
    hiddenAt = null;
    const go = waiting;
    waiting = [];
    go.forEach((resume) => resume());
  });
  const pausedMs = () => total + (hiddenAt === null ? 0 : now() - hiddenAt);
  return {
    untilVisible: () => (hiddenAt === null ? Promise.resolve() : new Promise((resolve) => waiting.push(resolve))),
    pauses: () => count,         // 지금까지 가려진 횟수 — 앞뒤로 견줘 그 사이 가려졌는지 본다
    pausedMs,
    activeNow: () => now() - pausedMs(),   // 쉰 시간을 뺀 시계(ms)
  };
}
export const { untilVisible, pauses, pausedMs, activeNow } = makePause();

let sentinel = null;
// 지금부터 GPU 가 끊기는지 본다(엔진을 만들 때 부른다)
export function watchGpu() {
  if (sentinel && !sentinel.isContextLost()) return;
  sentinel = document.createElement('canvas').getContext('webgl');
}
export const gpuLost = () => Boolean(sentinel && sentinel.isContextLost());
