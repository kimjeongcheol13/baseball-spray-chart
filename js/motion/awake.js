// 동작 분석 — 분석 · 찾기 동안 화면이 저절로 꺼지지 않게 한다(화면 꺼짐 막기, Screen Wake Lock)
//  · 화면이 꺼지면 안드로이드가 크롬의 GPU 과정을 끝내, 분석 중이던 페이지가 멈추거나 빈 페이지로 다시 열렸다
//    (갤럭시 S22, 2026-12-04: 「분석할 선수를 찾는 중…」에서 멈춘 두 번 모두 화면이 저절로 꺼진 순간)
//  · 다른 앱으로 바꾸거나 직접 끄는 것은 막지 못한다. 막을 수 없는 브라우저면 아무 일도 하지 않는다
//  · 화면이 꺼졌다 돌아오면 브라우저가 잠금을 풀어 두므로, 아직 바쁘면 다시 건다
export function makeAwake(api = globalThis.navigator && navigator.wakeLock) {
  let lock = null, want = false;
  const take = () => {
    if (!api || !want || (lock && !lock.released)) return;
    const slot = { released: false };   // 받는 동안 또 부르지 않게 자리를 잡아 둔다
    lock = slot;
    api.request('screen').then((got) => {
      if (lock === slot) { lock = got; return; }
      got.release().catch(() => {});   // 받기 전에 끝났다(set(false) 가 자리를 비웠다)
    }, () => { if (lock === slot) lock = null; });
  };
  const release = () => {
    const held = lock;
    lock = null;
    if (held && held.release) held.release().catch(() => {});
  };
  return {
    set(on) { want = on; if (on) take(); else release(); },
    resume() { take(); },   // 화면이 다시 보일 때
  };
}
