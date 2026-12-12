// 동작 분석 — 읽는 동안 「약 N초 남음」 계산(page-analyze.js onProgress 가 쓴다)
//  · 빠르기는 WARM_FRAMES 장째를 읽은 뒤부터 잰다 — 그 앞(파일 열기 · 앞 키프레임부터 풀기 · 엔진 첫 실행)은 느려서
//    넣으면 시작이 부푼다(노트북 투구: 「24초」 → 실제 6.3초, 2026-12-12)
//  · 읽기가 1장째부터 다시 시작하면(네모 안의 다른 사람 · 풀어 읽기 실패) WARM_FRAMES 장째에 시계를 다시 맞춘다
//    안 맞추면 앞 읽기 시간이 들어가 「16 / 193 프레임 · 약 583초 남음」 → 실제 60초(2026-12-11 폰)
export const WARM_FRAMES = 5;
const MIN_COUNTED = 5;   // 시계를 맞춘 뒤 이만큼 더 읽어야 보여 준다

// 남은 초 · 아니면 null(아직 모름) — warmAt = 이번 읽기에서 WARM_FRAMES 장째를 읽은 시각(ms)
export function secondsLeft(done, total, warmAt, now) {
  const counted = done - WARM_FRAMES;
  if (counted < MIN_COUNTED) return null;
  const msPerFrame = (now - warmAt) / counted;
  return Math.round((msPerFrame * (total - done)) / 1000);
}
