// 동작 분석 — 긴 영상에서 스윙 · 투구 순간 찾기
//  · 자세 인식 없이 빠르게: 영상을 숨긴 채 빨리 재생하며 아주 작게 줄인 화면끼리 견줘 「움직임이 확 커지는 순간」을 찾는다
//  · 화면이 바뀐 곳(카메라 전환)으로 장면을 나누고 장면 안에서만 찾는다. 화면 전체가 고르게 움직이면(카메라가 따라감) 뺀다
//  · 순수 계산(findMoments)과 영상 읽기(scanVideo)를 나눠, 계산은 테스트로 확인한다
import { frameDiff, isCut } from './track.js?v=16';
import { LM, visible } from './landmarks.js?v=14';
import { decodeAt, StallError } from './decode.js?v=14';

const SCAN_W = 64, SCAN_H = 36;             // 견줄 화면 크기(픽셀)
const SCAN_RATE = 4;                        // 재생 배속
const MAX_RATE = 16;                        // 브라우저가 받아 주는 가장 빠른 재생 배속
// 차례대로 풀어 훑을 때 견줄 간격(초) — 4배속 재생이 60Hz 화면에서 넘겨주던 간격과 같다
const SCAN_DT = 1 / 15;
// 차례대로 풀 때 한 번에 푸는 길이(초) — 긴 영상 파일을 통째로 메모리에 올리지 않게 나눠 푼다
const SCAN_CHUNK_S = 20;
const BASE_DT = 1 / 30;                     // 움직임을 이 시간 간격(초)당 값으로 맞춘다
const SMOOTH_S = 0.25;                      // 움직임 곡선을 이만큼(초) 평균 내 다듬는다
const MIN_GAP_S = 2.0;                      // 후보끼리 이만큼은 떨어져야 다른 동작으로 본다
const BEFORE_S = 1.6, AFTER_S = 1.0;        // 후보 구간: 움직임이 가장 큰 순간 앞 · 뒤로 이만큼
const MIN_SHOT_S = 0.8;                     // 이보다 짧은 장면(영상 초)은 보지 않는다
const PROBE_BEFORE_S = 1.2, PROBE_AFTER_S = 0.4;   // 후보를 확인할 때 봉우리 앞 · 뒤로 보는 시간
export const PROBE_STEP_S = 0.15;                  // 확인할 때 이 간격으로 자세를 찾는다
// 후보 수: 움직임으로 넉넉히 뽑고 자세 확인(verifyMoment)으로 거른다. 긴 영상일수록 더 뽑는다(실제 시간 1분에 CANDIDATES_PER_MIN 개)
//  · 16개로 묶었더니 중계 4분 36초 영상(투구 10개)에서 화면 전환 · 리플레이가 자리를 차지해 투구는 4개만 남았다(정우주, 2026-12-03)
//  · 확인은 뽑은 후보 전부, 보여 주는 것도 확인을 통과한 것 전부(시각 순)
//  · ponytail: 위로는 MAX_CANDIDATES 에서 멈춘다(10분 넘는 경기 통째 영상도 확인이 몇 분 안에 끝나게). 경기 전체를 넣는 일이 잦으면 나눠 찾기로
const MIN_CANDIDATES = 16, CANDIDATES_PER_MIN = 6, MAX_CANDIDATES = 60;
export const candidateCap = (duration, slow = 1) => {
  const perLength = Math.ceil(duration / slow / 60 * CANDIDATES_PER_MIN);
  return Math.min(MAX_CANDIDATES, Math.max(MIN_CANDIDATES, perLength));
};
const LOCAL_S = 3;                          // 「평소」를 잴 때 앞뒤로 보는 시간(초)
// 기준값 — 실제 영상 두 개로 정했다(아래 findMoments 주석). 값을 바꾸면 테스트 · 실제 영상으로 다시 확인한다
export const SCAN_RULES = { rise: 2.2, minLevel: 0.0012, quiet: 0.0008, focusLow: 0.3, focusHigh: 0.6 };
//  · rise: 앞뒤 3초의 평소 움직임(하위 10%)보다 이 배수 이상 솟아야 후보
//  · minLevel: 그래도 이보다 작은 움직임은 보지 않는다(정지 화면의 잡음) · quiet: 평소 움직임을 이보다 작게 보지 않는다(0 으로 나누지 않게)
//  · focusLow ~ focusHigh: 움직임이 화면 일부에 몰린 정도. focusLow 이하는 거의 버리고(카메라가 움직임), focusHigh 이상은 그대로 쓴다

// 작게 줄인 두 화면에서 움직임이 몰린 정도 → 0(화면 전체가 고르게) ~ 1(한 곳에만)
//  · 바뀐 양이 큰 순서로 위 10% 칸이 전체 바뀐 양에서 차지하는 몫
export function focusOf(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  const cells = [];
  for (let i = 0; i < a.length; i += 4) cells.push(Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]));
  const total = cells.reduce((s, v) => s + v, 0);
  if (!total) return 0;
  cells.sort((x, y) => y - x);
  return cells.slice(0, Math.max(1, Math.round(cells.length * 0.1))).reduce((s, v) => s + v, 0) / total;
}

const quantile = (xs, q) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) * q)] : 0; };
// 몰린 정도 → 움직임에 곱할 무게(0.1 ~ 1)
const focusWeight = (f, r) => Math.max(0.1, Math.min(1, (f - r.focusLow) / (r.focusHigh - r.focusLow)));

// 촬영 속도 — 고른 값이 없거나(칸이 빔 · 예전 기록에 없는 값) 숫자가 아니면 일반 영상(1)으로 본다.
// 0 이 되면 찾기가 훑는 간격(1/15초 × 촬영 속도)이 0 이라 영상 끝에 닿지 못하고 끝없이 돈다
export const slowOf = (v) => (Number(v) > 0 ? Number(v) : 1);

// samples = [{ t(영상 시각), level(시간당 움직임), focus, cut(이 샘플에서 화면이 바뀜) }] → 후보 [{ peak, start, end, score, shotFrom, shotTo }] (시각 순)
//  · slow = 촬영 속도. 다듬기 · 평소 · 간격 · 구간은 실제 초라 영상 시간으로 slow 배 넓힌다(scanVideo 도 slow 배 띄엄띄엄 견준다)
//  · 장면마다: 움직임에 몰림 무게를 곱해 0.25초로 다듬고, 앞뒤 3초의 평소(하위 10%)보다 rise 배 넘게 솟은 봉우리를 고른다
//  · 실제 영상(2026-11-23): 야구장 연습 영상은 스윙 때 평소의 3~4배로 솟았고, 중계 영상의 투구 장면은 움직임이 작지만 몰림이 0.58~0.86,
//    클로즈업 · 카메라가 따라가는 장면은 움직임이 크지만 몰림이 0.34~0.41 이었다
export function findMoments(samples, duration, slow = 1, rules = SCAN_RULES) {
  const smooth = SMOOTH_S * slow, local = LOCAL_S * slow;
  const shots = [];
  let cur = [];
  for (const s of samples) {
    if (s.cut && cur.length) { shots.push(cur); cur = []; }
    if (!s.cut) cur.push(s);
  }
  if (cur.length) shots.push(cur);
  const found = [];
  for (const shot of shots) {
    const from = shot[0].t, to = shot[shot.length - 1].t;
    if (to - from < MIN_SHOT_S) continue;
    const lv = shot.map((s) => s.level * focusWeight(s.focus, rules));
    const sm = shot.map((s) => { let sum = 0, n = 0; shot.forEach((o, j) => { if (Math.abs(o.t - s.t) <= smooth / 2) { sum += lv[j]; n += 1; } }); return sum / n; });
    const peaks = [];
    sm.forEach((v, i) => {
      if (v < rules.minLevel || (i > 0 && sm[i - 1] > v) || (i < sm.length - 1 && sm[i + 1] >= v)) return;
      const near = sm.filter((_, j) => Math.abs(shot[j].t - shot[i].t) <= local), score = v / Math.max(rules.quiet, quantile(near, 0.1));
      if (score >= rules.rise) peaks.push({ i, score });
    });
    // 높은 것부터 고르고, 이미 고른 것과 너무 가까우면 버린다
    peaks.sort((a, b) => b.score - a.score);
    for (const p of keepApart(peaks, slow, (x) => shot[x.i].t)) {
      const peak = shot[p.i].t;
      const start = Math.max(0, from, peak - BEFORE_S * slow);
      const end = Math.min(duration, to, peak + AFTER_S * slow);
      // focus: 봉우리 근처(±0.25초)에서 움직임이 몰린 정도 — 확인할 순서를 정하는 데 쓴다
      const around = shot.filter((o) => Math.abs(o.t - peak) <= smooth), focus = around.reduce((a, o) => a + o.focus, 0) / around.length;
      if (end - start >= MIN_SHOT_S) found.push({ peak, start, end, score: p.score, focus, shotFrom: from, shotTo: to });
    }
  }
  // 자를 때도 확인할 순서(checkOrder — 움직임이 한곳에 몰린 것부터)로 자른다. 솟은 크기로만 자르면 중계의 넓은 투구 장면(몰림 0.85~0.90,
  // 솟음 4~5배)이 카메라 이동 · 리플레이(솟음 5~18배)에 밀려 후보에서 빠졌다(정우주 24.8 · 115 · 155 · 180초, 2026-12-03)
  return checkOrder(found).slice(0, candidateCap(duration, slow)).sort((a, b) => a.peak - b.peak);
}

// 앞에서부터(먼저 넣은 것이 이긴다) 이미 고른 것과 MIN_GAP_S(실제 초) 안에 있으면 뺀다 · at = 시각을 꺼내는 함수
//  · 간격을 영상 시간으로 재면 슬로 영상의 봉우리가 실제 2초 안에 여럿 남아, 확인 구간이 겹친 이웃 후보 둘이
//    같은 순간을 골랐다(Conforto 4배 3.37초 × 2 · Bauer 8배 10.27 · 10.87초, 2026-12-03)
export function keepApart(list, slow, at) {
  const kept = [];
  for (const x of list) if (kept.every((k) => Math.abs(at(k) - at(x)) >= MIN_GAP_S * slow)) kept.push(x);
  return kept;
}

// ── 후보 확인: 사람이 온전히 보이고 손이 빠르게 움직였나 ─────────────
//  · 움직임만으로 고른 후보에는 클로즈업 · 공이 날아가는 화면 · 카메라 앞을 지나가는 사람이 섞인다(실제 영상 17개 중 9개)
//  · 후보마다 앞뒤 몇 장면에서 자세를 찾아, 몸통(어깨 · 골반)이 보이는 사람이 있고 손목이 몸통 길이에 견줘 빠르게 움직였는지 본다
export const VERIFY_RULES = { minFrames: 3, minSpeed: 4, minSize: 0.05, maxSize: 0.28 };
//  · minFrames: 몸통(어깨 · 골반)이 보인 장면 수 · minSpeed: 손목 빠르기(몸통 길이/초)
//  · minSize ~ maxSize: 몸통 길이(화면 높이 대비). 너무 작으면 잡음이 크고, 너무 크면 선수 클로즈업이다
//  · 실제 영상 17개 순간(2026-11-23): 스윙 · 투구는 빠르기 5~24 · 크기 0.13~0.25, 클로즈업은 크기 0.31~0.38,
//    카메라 앞을 지나간 사람 · 공이 날아가는 화면은 몸통이 3장면 미만으로 보였다
//  · 한 사람을 고정 카메라로 찍은 영상은 잘 맞았다(스윙 4/4 통과 · 아닌 장면 5/5 탈락). 여러 사람이 나오는 중계 영상은 엔진이 그때그때
//    다른 사람을 잡아 투구 4곳 중 2곳만 통과했다 → 선수를 고른 네모(region)로 다시 찾게 안내한다
const PAIR_S = 0.31;   // 손 빠르기를 잴 때 견주는 두 장면의 최대 간격(실제 초)
const torsoLength = (p, aspect) => Math.hypot(((p[LM.L_SHOULDER].x + p[LM.R_SHOULDER].x) / 2 - (p[LM.L_HIP].x + p[LM.R_HIP].x) / 2) * aspect, (p[LM.L_SHOULDER].y + p[LM.R_SHOULDER].y) / 2 - (p[LM.L_HIP].y + p[LM.R_HIP].y) / 2);

// frames = [{ t, image }] (화면 비율 좌표) · aspect = 영상 가로/세로
//  → { ok, speed(몸통 길이/초), seen(몸통이 보인 장면 수), size(몸통 길이 · 화면 높이 대비), at(손이 가장 빨랐던 두 장면 중 뒤 장면 시각) }
//  · at 을 두 장면의 가운데로 잡으면 맞히기 0.1초쯤 앞(내딛기 · 배트 올림)으로 가서, 찾은 순간을 누르면 스윙 직전 자세가 나왔다(폰 확인 2026-12-03)
//  · slow = 슬로모션 배수(촬영 속도). 시간은 모두 실제 시간으로 본다(실제 시간 = 영상 시간 / slow, experiments.js 와 같은 규칙)
//    슬로 영상을 영상 시간으로 재면 투구가 느려 보여 탈락했다(deGrom 슬로 투구 3.3~3.5 < 4, 2026-12-02)
export function verifyMoment(frames, aspect, rules = VERIFY_RULES, slow = 1) {
  const seen = (frames || []).filter((f) => f.image && visible(f.image, LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP));
  if (seen.length < rules.minFrames) return { ok: false, speed: 0, seen: seen.length, size: 0, at: null };
  const L = seen.map((f) => torsoLength(f.image, aspect)).sort((a, b) => a - b)[Math.floor(seen.length / 2)] || 1;
  // 손 빠르기: 0.3초 안의 두 장면 사이 손목 이동 / 시간. 바로 옆 장면끼리만 보면 빠른 팔이 두 장면 사이에 지나가 버릴 때 작게 나온다
  let speed = 0, at = null;
  for (let i = 0; i < seen.length; i++) for (let k = i + 1; k < seen.length && seen[k].t - seen[i].t <= PAIR_S * slow; k++) {
    const a = seen[i], b = seen[k], dt = Math.max(1e-3, b.t - a.t);
    for (const w of [LM.L_WRIST, LM.R_WRIST]) {
      if (!visible(a.image, w) || !visible(b.image, w)) continue;
      const v = (Math.hypot((b.image[w].x - a.image[w].x) * aspect, b.image[w].y - a.image[w].y) / dt / L) * slow;
      if (v > speed) { speed = v; at = b.t; }
    }
  }
  return { ok: speed >= rules.minSpeed && L >= rules.minSize && L <= rules.maxSize, speed, seen: seen.length, size: L, at };
}

// 확인할 순서: 움직임이 한곳에 몰린 후보(스윙 · 투구 장면)부터, 같으면 더 크게 솟은 것부터
//  · 움직임 크기만으로 순서를 매기면 클로즈업 · 카메라 이동처럼 크게 움직인 장면이 앞서서, 중계 영상의 투구 장면(몰림 0.86)이 확인 순서에서 빠졌다
export const checkOrder = (moments) => moments.slice().sort((a, b) => (b.focus >= FOCUS_FIRST) - (a.focus >= FOCUS_FIRST) || b.score - a.score);
const FOCUS_FIRST = 0.5;

// 아래 구간 · 간격은 모두 실제 초다. 슬로 영상(slow 배)이면 영상 시간으로 slow 배 넓힌다
//  · deGrom 2.5~3배 슬로 투구: 넓히지 않으면 확인 구간(봉우리 뒤 0.4초)이 공을 놓는 순간(0.5초 뒤) 앞에서 끝났다(2026-12-02)
// 후보 하나를 확인할 구간(움직임 봉우리 앞을 넓게 — 봉우리가 공을 친 뒤 움직임에 잡히는 일이 있다)
export const probeWindow = (m, slow = 1) => ({
  from: Math.max(m.shotFrom, m.peak - PROBE_BEFORE_S * slow),
  to: Math.min(m.shotTo, m.peak + PROBE_AFTER_S * slow),
});
// 확인된 순간 → 분석 구간(그 장면 안에서 손이 가장 빨랐던 순간 앞 1.6초 · 뒤 1초). 길이는 maxLen(영상 초)까지만 넓힌다
export const rangeAround = (m, at, slow = 1, maxLen = Infinity) => {
  const k = Math.min(slow, maxLen / (BEFORE_S + AFTER_S));
  return { start: Math.max(m.shotFrom, at - BEFORE_S * k), end: Math.min(m.shotTo, at + AFTER_S * k) };
};

// 영상 하나를 숨겨 둔 영상 요소로 훑어 샘플을 모은다 → { samples, duration } · 중단하면 null
//  · url: 같은 영상의 주소(화면의 영상 요소는 건드리지 않는다) · region: 선수를 고른 네모(있으면 그 부분만 본다)
//  · blob(영상 파일)을 주면 먼저 차례대로 풀어 SCAN_DT 간격으로 훑는다(decode.js). 못 쓰면 빨리 재생하며 훑는다
//    재생하며 훑으면 기기 · 그때 바쁜 정도에 따라 넘어오는 프레임이 달라, 같은 영상에서 찾을 때마다 후보가 달랐다
//    (Yamamoto 33초 영상 4번: 찾은 순간 3 · 5 · 3 · 5곳, 시각도 매번 다름, 2026-12-02)
//  · slow = 촬영 속도. 실제 시간 간격이 같게 slow 배 띄엄띄엄 견주고, 움직임도 실제 시간당 값으로 맞춘다
//    영상 시간으로 견주면 느린 스윙은 장면마다 조금씩만 바뀌어 봉우리가 서지 않았다(Conforto 슬로 다시보기, 2026-12-03)
export async function scanVideo(url, { region = null, blob = null, slow = 1, onProgress, shouldStop } = {}) {
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: url });
  const canvas = Object.assign(document.createElement('canvas'), { width: SCAN_W, height: SCAN_H }), ctx = canvas.getContext('2d', { willReadFrequently: true });
  await new Promise((resolve, reject) => { video.addEventListener('loadeddata', resolve, { once: true }); video.addEventListener('error', () => reject(new Error('영상을 읽지 못함')), { once: true }); });
  const duration = video.duration, samples = [];
  const grab = (img) => {
    const w = video.videoWidth, h = video.videoHeight, r = region || { x: 0, y: 0, w: 1, h: 1 };
    ctx.drawImage(img, r.x * w, r.y * h, r.w * w, r.h * h, 0, 0, SCAN_W, SCAN_H);
    return ctx.getImageData(0, 0, SCAN_W, SCAN_H).data;
  };
  let prev = null, prevT = null;
  const take = (t, img = video) => {
    const now = grab(img);
    if (prev) {
      const diff = frameDiff(prev, now), dt = Math.max((t - prevT) / slow, 1e-3);
      samples.push({ t, level: (diff * BASE_DT) / dt, focus: focusOf(prev, now), cut: isCut(diff) });
    }
    prev = now; prevT = t;
    if (onProgress) onProgress(Math.min(1, t / duration));
  };
  try {
    if (blob && Number.isFinite(duration)) {
      const result = await scanDecoded(blob, video, duration, SCAN_DT * slow, take, shouldStop);
      if (result === 'stopped') return null;
      if (result === true) return { samples, duration };
      samples.length = 0;   // 못 썼거나 도중에 실패 → 처음부터 재생하며 훑는다
      prev = null;
    }
    if (typeof video.requestVideoFrameCallback === 'function' && Number.isFinite(duration)) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; video.pause(); resolve(); } };
        const onFrame = (_, meta) => {
          if (done) return;
          if (shouldStop && shouldStop()) { finish(); return; }
          take(meta.mediaTime);
          video.requestVideoFrameCallback(onFrame);
        };
        video.addEventListener('ended', finish, { once: true });
        video.playbackRate = Math.min(MAX_RATE, SCAN_RATE * slow);
        video.requestVideoFrameCallback(onFrame);
        video.play().catch(finish);
      });
    }
    if (shouldStop && shouldStop()) return null;
    return { samples, duration };
  } finally {
    video.removeAttribute('src'); video.load();
  }
}

// 차례대로 풀어 0 · step · 2×step … 초의 프레임을 take(t, frame) 에 넘긴다
//  → true(끝까지) · 'stopped' · false(이 영상 · 브라우저에서 못 씀, 도중 실패 포함)
//  · SCAN_CHUNK_S 초씩 나눠 푼다(조각마다 앞 키프레임부터 다시 풀지만, 읽는 데이터가 조각만큼으로 줄어든다)
async function scanDecoded(blob, video, duration, step, take, shouldStop) {
  const times = [];
  for (let k = 0; k * step < duration; k++) times.push(k * step);
  const per = Math.max(1, Math.round(SCAN_CHUNK_S / step));
  try {
    for (let from = 0; from < times.length; from += per) {
      const part = times.slice(from, from + per);
      const result = await decodeAt(blob, video, part, (k, frame) => take(part[k], frame), { shouldStop });
      if (result !== true) return result;
    }
    return true;
  } catch (e) {
    if (e instanceof StallError) throw e;   // 재생하며 훑으면 찾은 순간이 달라진다
    console.warn('[motion] 차례대로 풀어 훑다 실패해 재생하며 훑는다', e);
    return false;
  }
}
