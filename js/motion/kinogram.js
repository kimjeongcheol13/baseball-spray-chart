// 동작 분석 — 연속 사진 한 장(키노그램): 동작의 여러 순간을 한 장에 늘어놓는 계산 (순수 함수 — 화면 없이 시험한다)

export const KINO = {
  count: 8,       // 사진 수
  cols: 4,        // 한 줄에 사진 수
  width: 1080,    // 그림 너비(px) — 인스타 · 카톡에 맞춘다
  gap: 6,         // 사진 사이 틈(px)
  head: 64,       // 위 제목 줄 높이(px)
  minRatio: 0.45, // 사진 가로/세로가 이보다 좁으면 이만큼으로(너무 길쭉해지지 않게)
  maxRatio: 1.8,
};

// from ~ to 사이를 n 개로 고르게 나눈 번호들(양 끝 포함, 겹치지 않게)
export function spreadIndexes(from, to, n = KINO.count) {
  const span = to - from;
  if (span <= 0) return [from];
  const count = Math.min(n, span + 1), out = [];
  for (let k = 0; k < count; k++) out.push(from + Math.round((span * k) / (count - 1)));
  return [...new Set(out)];
}

// 고른 번호들 중 main 에 가장 가까운 것을 main 으로 바꾼다(임팩트 · 릴리스 장면이 꼭 들어가게)
export function withMoment(indexes, main) {
  if (main === null || main === undefined || indexes.includes(main)) return indexes;
  let k = 0;
  indexes.forEach((i, j) => { if (Math.abs(i - main) < Math.abs(indexes[k] - main)) k = j; });
  return indexes.map((i, j) => (j === k ? main : i)).sort((a, b) => a - b);
}

// from ~ to 초 사이를 n 개로 고르게 나눈 시각들(분석하지 않은 영상)
export function spreadTimes(from, to, n = KINO.count) {
  if (!(to > from)) return [from];
  return Array.from({ length: n }, (_, k) => from + ((to - from) * k) / (n - 1));
}

// 사진 칸 크기 · 그림 전체 크기. ratio = 사진 가로/세로(px)
export function gridOf(n, ratio, rules = KINO) {
  const r = Math.max(rules.minRatio, Math.min(rules.maxRatio, ratio || 1));
  const cols = Math.min(rules.cols, n), rows = Math.ceil(n / cols);
  const cellW = Math.floor((rules.width - rules.gap * (cols + 1)) / cols), cellH = Math.round(cellW / r);
  return { cols, rows, cellW, cellH, width: rules.width, height: rules.head + rows * cellH + (rows + 1) * rules.gap, ratio: r };
}

// k 번째 사진의 왼쪽 위 자리
export function cellAt(k, grid, rules = KINO) {
  const col = k % grid.cols, row = Math.floor(k / grid.cols);
  return { x: rules.gap + col * (grid.cellW + rules.gap), y: rules.head + rules.gap + row * (grid.cellH + rules.gap) };
}

// 사진 밑 글자: 분석한 영상이면 임팩트 · 릴리스 기준 실제 시간, 아니면 영상 시각
export function kinoLabel(offsetS, event) {
  if (offsetS === null) return '';
  if (Math.abs(offsetS) < 0.0005) return event;
  return `${offsetS > 0 ? '+' : '−'}${Math.abs(offsetS).toFixed(2)}초`;
}
