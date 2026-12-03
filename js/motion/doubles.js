// 동작 분석 — 같은 그림이 두 장씩 든 영상 알아채기 (순수 함수)
//  · 유튜브 등에서 받은 「60fps」 파일 중에는 30fps 영상을 같은 프레임 두 장씩 넣어 늘린 것이 있다.
//    재생 시각(estimateFps)으로는 60 으로 나와서, 그대로 읽으면 같은 그림을 두 번 읽고 시간 간격도 반으로 잘못 잡는다
//  · 포즈를 읽을 때 이미 재는 화면 차이(pose.js cutWatcher, 32×18)로 가른다. 두 번째 장은 바로 앞 장과 거의 같다
//  · 실제 영상(2026-12-03, ffmpeg 32×18): KBO 유튜브 「60fps」는 0.0036 · 0.0003 · 0.0031 · 0.0001 … 처럼 한 칸 건너 작았고
//    (작은 쪽이 이웃의 0.24배 이하), 진짜 60fps 중계 · 직캠은 0.0007~0.0014 로 고르게 이어졌다(이웃의 0.6배 이상)
export const DOUBLE_RULES = {
  small: 0.4,      // 차이가 양 이웃 중 작은 쪽의 이 배수보다 작으면 「앞 장과 같은 그림」
  floor: 0.001,    // 이웃 차이가 이보다 작으면(선수가 가만히 있음) 가르지 않는다 — 압축 잡음끼리 견주게 된다
  minCount: 6,     // 가른 칸이 이보다 적으면 판단하지 않는다
  share: 0.8,      // 한쪽 홀짝 칸의 이 비율 넘게 「같은 그림」이고
  other: 0.2,      // 다른 쪽 홀짝은 이 비율 이하일 때만 두 장씩 든 영상으로 본다
};

// diffs[k] = k 번째 프레임과 바로 앞 프레임의 화면 차이(0~1, k = 0 은 없음)
//  → 두 장씩 든 영상이면 두 번째 장(앞 장과 같은 그림)의 홀짝 0 | 1, 아니면 null
export function doubledParity(diffs, rules = DOUBLE_RULES) {
  const same = [0, 0], seen = [0, 0];
  for (let k = 1; k < diffs.length - 1; k++) {
    const near = Math.min(diffs[k - 1] ?? 0, diffs[k + 1] ?? 0);
    if (!(near >= rules.floor) || typeof diffs[k] !== 'number') continue;
    seen[k % 2] += 1;
    if (diffs[k] < near * rules.small) same[k % 2] += 1;
  }
  if (seen[0] + seen[1] < rules.minCount) return null;
  const rate = (p) => (seen[p] ? same[p] / seen[p] : 0);
  for (const p of [0, 1]) if (rate(p) >= rules.share && rate(1 - p) <= rules.other) return p;
  return null;
}

// 같은 그림인 두 번째 장들을 뺀다 → { frames, skip(앞에서 건너뛴 장 수 0 | 1) }
//  · from = frames[0] 의 원래 번호(diffs 와 같은 번호), dup = doubledParity 결과. 남은 프레임 간격은 두 배가 된다
export function dropDoubles(frames, from, dup) {
  return { frames: frames.filter((_, j) => (from + j) % 2 !== dup), skip: from % 2 === dup ? 1 : 0 };
}
