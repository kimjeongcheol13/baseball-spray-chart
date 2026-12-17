// 동작 분석(컴퓨터) — 두 폰에 같이 녹음된 소리로 녹화를 시작한 시각의 차이를 찾는다
//  · 왜: 공을 여러 개 찍은 긴 영상은 움직임으로 찾은 순간이 두 영상에서 서로 달라 짝을 못 지었다(2026-12-17, 60초 · 38초 영상)
//  · 폰마다 마이크 · 크기가 달라 소리 모양은 다르다 → 「갑자기 커지는 때」(미트 · 방망이 · 말소리)만 견준다

const RATE = 8000;       // 소리를 이만큼만 남기고 푼다(초당 칸)
const HOP = 80;          // 한 칸 = 0.01초
const MIN_OVERLAP = 200; // 겹치는 길이가 이보다(칸) 짧은 자리는 보지 않는다
const MIN_SCORE = 12;    // 맞물린 정도가 이보다 낮으면 같은 소리가 아니다
const LEAD = 1.5;        // 다른 자리보다 이만큼(배) 뚜렷해야 한다
const MIN_REST = 3;      // 가장 크게 맞은 두 곳을 빼고도 남아야 하는 점수 — 「탁」 소리 하나가 우연히 맞은 것은 1 이하, 같은 소리는 모두 4 이상이었다
const QUIET = 0.1;       // 평소 세기의 이만큼보다 조용한 곳은 모두 같은 조용함으로 본다
const MAX_JUMP = 2;      // 한 칸에 이보다(로그 세기) 크게 튀면 이만큼으로 본다
const SAME_PLACE = 30;   // 이 안(칸)은 같은 자리로 본다

// 영상 파일 → 소리(초당 RATE 칸) | null(소리가 없거나 풀지 못함)
export async function loadSound(blob) {
  try {
    const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
    return buffer.getChannelData(0);
  } catch {
    return null;
  }
}

// 두 소리 → 시작 차이(B 의 시각 − A 의 시각 · 초) | null(같은 소리인지 알 수 없다)
export function soundShift(a, b) {
  const jumpsA = onsets(a), jumpsB = onsets(b), scores = matchAll(jumpsA, jumpsB);
  if (!scores.length) return null;
  const best = scores.reduce((x, y) => (y.score > x.score ? y : x));
  const rival = scores.reduce((top, s) => (Math.abs(s.lag - best.lag) > SAME_PLACE ? Math.max(top, s.score) : top), 0);
  const clear = best.score >= MIN_SCORE && best.score >= rival * LEAD && restScore(jumpsA, jumpsB, best.lag) >= MIN_REST;
  return clear ? (best.lag * HOP) / RATE : null;
}

// 시작 차이 lag 에서 맞물린 정도를 SAME_PLACE 칸씩 나눠, 가장 큰 두 곳을 뺀 나머지의 점수
function restScore(a, b, lag) {
  const [from, to] = overlap(a, b, lag), parts = [];
  for (let i = from; i < to; i++) {
    const k = Math.floor((i - from) / SAME_PLACE);
    parts[k] = (parts[k] || 0) + a[i] * b[i + lag];
  }
  return parts.sort((x, y) => y - x).slice(2).reduce((sum, v) => sum + v, 0) / Math.sqrt(to - from);
}

// 시작 차이 lag 에서 두 소리가 겹치는 자리(a 의 칸) [처음, 끝)
const overlap = (a, b, lag) => [Math.max(0, -lag), Math.min(a.length, b.length - lag)];

// 칸마다 소리가 얼마나 갑자기 커졌는지(평균 0 · 퍼짐 1)
function onsets(pcm) {
  const loud = loudness(pcm), usual = loud.slice().sort()[loud.length >> 1];
  // 아주 조용한 곳의 작은 변화와 한 번의 큰 튐(무음이 끝나는 자리 등)이 점수를 좌우하지 않게 양 끝을 자른다
  const level = loud.map((v) => Math.log(v + usual * QUIET + 1e-12));
  const jump = level.map((v, i) => (i < 2 ? 0 : Math.min(MAX_JUMP, Math.max(0, v - level[i - 2]))));
  const mean = average(jump), spread = Math.sqrt(average(jump.map((v) => (v - mean) ** 2)));
  return jump.map((v) => (spread ? (v - mean) / spread : 0));
}

const average = (list) => list.reduce((sum, v) => sum + v, 0) / (list.length || 1);

// 칸마다의 세기. 앞뒤 차이로 재서 바람 · 웅웅거림 같은 낮은 소리를 줄인다
function loudness(pcm) {
  const out = new Float32Array(Math.max(0, Math.floor((pcm.length - 1) / HOP)));
  for (let i = 0; i < out.length; i++) {
    for (let j = i * HOP + 1; j <= (i + 1) * HOP; j++) out[i] += (pcm[j] - pcm[j - 1]) ** 2;
  }
  return out;
}

// 모든 시작 차이에서 맞물린 정도. 서로 상관없는 소리면 길이와 상관없이 1 안팎이 나온다
//  ponytail: 자리마다 다 곱한다 — 100초 영상 둘에 0.2초쯤. 10분 넘는 영상을 쓰게 되면 FFT 로 바꾼다
function matchAll(a, b) {
  const out = [];
  for (let lag = MIN_OVERLAP - a.length; lag <= b.length - MIN_OVERLAP; lag++) {
    const [from, to] = overlap(a, b, lag);
    let sum = 0;
    for (let i = from; i < to; i++) sum += a[i] * b[i + lag];
    out.push({ lag, score: sum / Math.sqrt(to - from) });
  }
  return out;
}
