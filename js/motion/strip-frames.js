// 동작 분석 — 확인 띠(release-strip.js)에 넣을 프레임 번호 · 그림 밑 글자 (순수 함수 — 화면 없이 시험한다)

export const SIDE = 3;   // 가운데 앞뒤로 보여 줄 프레임 수

// 띠에 넣을 프레임 번호들(클립 양 끝에서는 안쪽으로 민다)
export function stripIndexes(center, count) {
  const first = Math.max(0, Math.min(count - 1 - 2 * SIDE, center - SIDE));
  const out = [];
  for (let i = first; i <= first + 2 * SIDE && i < count; i++) out.push(i);
  return out;
}

// 고른 순간에서 몇 프레임 떨어졌나 → 그림 밑 글자
export const offsetText = (i, main) => (i === main ? '고른 순간' : `${i < main ? '−' : '+'}${Math.abs(i - main)}`);
