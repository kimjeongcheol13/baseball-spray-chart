// 동작 분석 — 같은 그림이 두 장씩 든 영상 알아채기 (순수 함수)
//  · 유튜브 등에서 받은 「60fps」 파일 중에는 30fps 영상을 같은 프레임 두 장씩 넣어 늘린 것이 있다.
//    재생 시각(estimateFps)으로는 60 으로 나와서, 그대로 읽으면 같은 그림을 두 번 읽고 시간 간격도 반으로 잘못 잡는다
//  · 포즈를 읽을 때 이미 재는 화면 차이(pose.js cutWatcher, 32×18)로 가른다. 두 번째 장은 바로 앞 장과 거의 같다
//  · 실제 영상(2026-12-03, ffmpeg 32×18): KBO 유튜브 「60fps」는 0.0036 · 0.0003 · 0.0031 · 0.0001 … 처럼 한 칸 건너 작았고
//    (작은 쪽이 이웃의 0.24배 이하), 진짜 60fps 중계 · 직캠은 0.0007~0.0014 로 고르게 이어졌다(이웃의 0.6배 이상)
//  · 움직임이 적은 중계 영상(2026-12-07, 정우주 pitch3: 차이 중앙값 0.0014)은 겹치지 않은 쪽 홀짝도 0.40 이 「같은 그림」처럼 보인다.
//    그래서 반대쪽이 낮은지가 아니라 양쪽 차이(gap)로 가른다. 실측: pitch1 0.98/0.00 · pitch2 0.00/1.00 · pitch3 0.96/0.40 · 스윙 0.00/0.00
export const DOUBLE_RULES = {
  small: 0.4,      // 차이가 양 이웃 중 작은 쪽의 이 배수보다 작으면 「앞 장과 같은 그림」
  floor: 0.001,    // 이웃 차이가 이보다 작으면(선수가 가만히 있음) 가르지 않는다 — 압축 잡음끼리 견주게 된다
  minCount: 6,     // 가른 칸이 이보다 적으면 판단하지 않는다
  share: 0.8,      // 한쪽 홀짝 칸의 이 비율 넘게 「같은 그림」이고
  gap: 0.4,        // 반대쪽 홀짝보다 이만큼 더 「같은 그림」일 때만 두 장씩 든 영상으로 본다
  samePose: 0.25,  // 좌표로 가릴 때: 견줄 수 있는 쌍의 이 비율 넘게 좌표가 똑같으면 두 장씩 든 영상(두 장씩이면 절반쯤)
};

// diffs[k] = k 번째 프레임과 바로 앞 프레임의 화면 차이(0~1, k = 0 은 없음)
//  → 두 장씩 든 영상이면 두 번째 장(앞 장과 같은 그림)의 홀짝 0 | 1, 아니면 null
export function doubledParity(diffs, rules = DOUBLE_RULES) {
  const { seen, same } = judge(diffs, rules);
  if (seen.length < rules.minCount) return null;
  const count = (list, p) => list.filter((k) => k % 2 === p).length;
  const rate = (p) => (count(seen, p) ? count(same, p) / count(seen, p) : 0);
  //  · 고르는 쪽 홀짝의 표본이 minCount 는 돼야 한다. 총합만 세면 한쪽 칸 1개로 비율 1.00 이 나와
  //    진짜 60fps 영상을 절반으로 만든다(반대쪽 표본이 0 인 영상은 정상이다 — 실측 pitch2 가 0/64)
  for (const p of [0, 1]) {
    if (count(seen, p) < rules.minCount) continue;
    if (rate(p) >= rules.share && rate(p) - rate(1 - p) >= rules.gap) return p;
  }
  return null;
}

// 양 이웃이 바닥값 넘게 움직인 칸(seen)과 그중 「앞 장과 같은 그림」인 칸(same)
//  · 선수가 가만히 있는 구간은 가리지 않는다 — 압축 잡음끼리 견주게 되므로
function judge(diffs, rules) {
  const seen = [], same = [];
  for (let k = 1; k < diffs.length - 1; k++) {
    const near = nearOf(diffs, k);
    if (!(near >= rules.floor) || typeof diffs[k] !== 'number') continue;
    seen.push(k);
    if (diffs[k] < near * rules.small) same.push(k);
  }
  return { seen, same };
}

const nearOf = (diffs, k) => Math.min(diffs[k - 1] ?? 0, diffs[k + 1] ?? 0);

// diffs → 「앞 장과 같은 그림」인 칸이 true 인 목록. 두 장씩 든 영상이 아니면 null
export function repeatMask(diffs, rules = DOUBLE_RULES) {
  const p = doubledParity(diffs, rules);
  return p === null ? null : diffs.map((_, k) => k % 2 === p);
}

// 저장한 좌표만으로 「앞 장과 같은 그림」 칸을 가린다 → 칸마다 true | false · 두 장씩 든 영상이 아니면 null
//  · 영상 없이 저장한 기록을 다시 계산할 때 쓴다 — 화면 픽셀을 다시 볼 수 없으니 관절 좌표로 본다
//  · 같은 그림을 두 번 읽으면 포즈 엔진이 같은 숫자를 내므로 좌표가 한 자리도 다르지 않다.
//    다른 그림이 좌표까지 똑같이 나오는 일은 없다(float 33개 × 3축)
//  · 사람을 못 찾은 칸(world = null)은 서로 견주지 않는다 — 둘 다 「없음」이라 전부 같아 보인다
export function repeatBySamePose(frames, rules = DOUBLE_RULES) {
  const flags = frames.map(() => false);
  let pairs = 0, same = 0;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1].world, b = frames[i].world;
    if (!a || !b) continue;
    pairs++;
    if (samePoints(a, b)) { flags[i] = true; same++; }
  }
  return pairs >= rules.minCount && same / pairs >= rules.samePose ? flags : null;
}
const samePoints = (a, b) => a.length === b.length && a.every((p, k) => p.x === b[k].x && p.y === b[k].y && p.z === b[k].z);

// 같은 그림을 쓴 칸 빼기 → { frames, times, keep(남긴 칸의 원래 번호 — 칸 번호를 쓰는 값은 이것으로 옮긴다) } · times = 칸마다의 시각(초) · repeat = repeatMask 의 목록 | null
//  · 시각이 같으면 한 프레임을 두 칸이 읽은 것이고(decode.js shownAt), repeat 가 true 면 그림이 앞 장과 같다
//  · 차례대로 풀어 읽었을 때만 쓸 수 있다. 픽셀로 추측하는 doubledParity 와 달리 어느 칸이 같은 그림인지 정확히 안다
//  · 두 가지는 서로를 메운다: 시각으로 빼는 쪽은 홀짝과 무관하고(어긋나도 된다), repeat 는 시각이 다 다른 영상에서 그림을 본다
export function dropSame(frames, times, repeat) {
  const keep = [];
  for (let i = 0; i < frames.length; i++) {
    const prev = keep[keep.length - 1];
    if (prev !== undefined && (times[i] === times[prev] || (repeat && repeat[i]))) continue;
    keep.push(i);
  }
  return { frames: keep.map((i) => frames[i]), times: keep.map((i) => times[i]), keep };
}

