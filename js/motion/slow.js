// 동작 분석 — 「촬영 속도」(슬로 배수) 칸 다루기
//  · 칸은 일반 · 2 · 4 · 8배만 고를 수 있다. 중계 리플레이는 배속이 정해져 있지 않아, 구속으로 거꾸로 잰 배수(6.3배 등)를 넣을 수 있게 한다
//  · 없는 값을 select 에 넣으면 칸이 비어 버린다(저장 기록을 열 때도 같다) → 목록에 없으면 더하고 고른다

// select = 「촬영 속도」 칸, n = 배수(숫자)
export function setSlow(select, n) {
  const value = String(n);
  if (![...select.options].some((o) => o.value === value)) select.add(new Option(`슬로모션 · ${value}배 느림`, value));
  select.value = value;
}
