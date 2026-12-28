// 동작 분석 — 구속 칸 「놓는 · 미트 프레임 고르기」 확대 화면의 규칙 (순수 함수 — 화면 없이 시험한다)
//  · 공 = page-experiments.js 의 칸 모양 { t(영상 시각, 초), x, y(0~1, 그 프레임에 보인 자리), rw(반지름 ÷ 영상 폭, 잰 것만) } — 시각 순서

const FIELD_BALLS = 22;      // 확대 화면 한 변 = 공 지름의 이만큼(약 1.6m) — 공이 보이면서 미트 · 포수 팔까지 들어온다
const FIELD_PART = 1 / 5;    // 공 크기를 못 쟀을 때: 영상 짧은 변의 이만큼
const MIN_FIELD_PX = 64;     // 「더 크게」로 봐도 이보다 좁게는 안 자른다 — 크게 늘려도 얼룩만 보인다
const SIZE_BALLS = 3;        // 공 크기는 그 순간에 가까운 잰 공 이만큼의 가운데값(한 개가 얼룩이어도 덜 흔들린다)
const AHEAD_BALLS = 4;       // 끝 공 뒤 자리는 끝 공까지 이만큼 걸음의 빠르기로 곧게 잇는다
const AHEAD_S = 0.2;         // 그렇게 잇는 것은 실제 시간 이만큼까지 — 그 뒤엔 공이 미트에 있다

// 추천 프레임: 그 시각 뒤 첫 프레임(「닿은 첫 프레임」과 같은 뜻). 영상이 먼저 끝나면 마지막 프레임(last)
export const firstFrameAfter = (t, fps, last) => Math.min(Math.ceil(t * fps - 1e-6), last);

// 공을 끝 무렵에 놓쳤다 다시 이었나: 마지막 공 넷 사이에서 잇달아 LOST_SHOTS 장 이상 못 봤다 → 미트 추천이 불확실하다
//  · balls = 본 공만(거꾸로 이은 놓는 순간은 빼고) · stepS = 공을 본 간격(영상 시각, 초)
//  · 끝 무렵만 본다: 날아가는 중간에 투수 다리에 가린 공은 놓쳤어도 추천이 맞았다
//    (실제 12개: 2장 이상은 크게 틀린 745506 하나, 맞은 것은 1장까지 · 합성 288개: 괜한 알림 0)
//  · 1~3장 늦은 추천은 매끈하게 이어져 여기 안 걸린다 — 알림이 없다고 맞는 것은 아니다
const END_GAPS = 3, LOST_SHOTS = 2;
export const lostNearEnd = (balls, stepS) => balls.slice(1).map((b, i) => Math.round((b.t - balls[i].t) / stepS) - 1).slice(-END_GAPS).some((lost) => lost >= LOST_SHOTS);

const inside = (center, size) => Math.max(0, Math.min(center - size / 2, 1 - size));   // 네모의 시작 자리 — 화면 밖으로 안 나가게
const between = (a, b, t) => {
  const u = (t - a.t) / (b.t - a.t);
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
};

// t 에 공이 있을 자리 { x, y }: 찾은 공 사이는 잇고, 끝 공 뒤는 가던 대로 늘린다
export function ballAt(balls, t, slow = 1) {
  const last = balls[balls.length - 1];
  if (t <= balls[0].t) return { x: balls[0].x, y: balls[0].y };
  if (t < last.t) {
    const k = balls.findIndex((b) => b.t > t);
    return between(balls[k - 1], balls[k], t);
  }
  const before = balls[Math.max(0, balls.length - 1 - AHEAD_BALLS)];
  return between(before, last, Math.min(t, last.t + AHEAD_S * slow));
}

// 확대 화면 한 변(영상 픽셀) · near = 그 순간에 가까운 잰 공(없으면 영상 크기로)
const measured = (balls) => balls.filter((b) => b.rw > 0);
function fieldPx(near, { width, height }) {
  const short = Math.min(width, height);
  const sizes = near.map((b) => b.rw * width).sort((p, q) => p - q);
  return sizes.length ? FIELD_BALLS * 2 * sizes[sizes.length >> 1] : FIELD_PART * short;
}

// 잘라 보일 정사각형 { x, y, w, h }(0~1). 가운데 = 사람이 누른 자리(look.at) 아니면 공 자리(ball), 화면 밖으로는 안 나간다
//  · look = 사람이 바꾼 보기 { at: { x, y } | null, big: 「더 크게」 }
const BIG = 2;
function boxAround(ball, px, size, { at, big }) {
  const short = Math.min(size.width, size.height), side = Math.min(short, Math.max(MIN_FIELD_PX, big ? px / BIG : px));
  const center = at || ball, w = side / size.width, h = side / size.height;
  return { x: inside(center.x, w), y: inside(center.y, h), w, h };
}

// 확대 화면에서 누른 자리(그림 안 0~1) → 영상에서의 자리(0~1)
export const pointInBox = (box, u, v) => ({ x: box.x + box.w * u, y: box.y + box.h * v });

const AS_IS = { at: null, big: false };

// 미트 프레임: 가운데 = t 에 공이 있을 자리(공을 따라간다)
export const zoomBox = (balls, t, size, slow = 1, look = AS_IS) => boxAround(ballAt(balls, t, slow), fieldPx(measured(balls).slice(-SIZE_BALLS), size), size, look);

// 놓는 프레임: 가운데 = 공이 손을 떠나는 자리(첫 공). 넘겨도 안 움직인다 — 공이 손에서 멀어지는 게 보이게
export const releaseBox = (balls, size, look = AS_IS) => boxAround(balls[0], fieldPx(measured(balls).slice(0, SIZE_BALLS), size), size, look);

// 앱이 공을 못 찾아 사람이 자리를 잡을 때: 누르기 전에는 영상 전체(정사각형이라 위아래나 양옆이 영상 밖으로 나간다),
// 누른 뒤에는 그 자리 — 두 차례가 같다
export function handBox(size, look) {
  if (look.at) return boxAround(look.at, fieldPx([], size), size, look);
  const side = Math.max(size.width, size.height), w = side / size.width, h = side / size.height;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

// 프레임 순서를 말하는 낱말은 여기 한 곳에: 「…보다 N장 전 | 후」
const framesFrom = (name, gap) => `${name}보다 ${Math.abs(gap)}장 ${gap < 0 ? '전' : '후'}`;

// 확대 화면 밑 글자: 추천한 프레임에서 몇 장 떨어졌나
export const offsetFromFirst = (frame, first) => (frame === first ? '앱이 추천한 프레임' : framesFrom('추천', frame - first));

// ── ① 놓는 프레임: 그림 밑 글자 · 많이 다르게 골랐다는 알림 ──
//  · fps = 실제 1초에 찍은 장 수(파일 fps × 촬영 속도 배수) — 느리게 재생되는 파일도 같은 실제 시간으로 잰다
//  · first = 앱이 본 놓는 순간(firstFrameAfter)
const FAR_LATE_S = 1 / 30;   // 이보다 더 늦게 고르면 알린다 — 합성 벤치에서 정답이 거기 있던 투구는 750번 중 13번(docs/SPEED_BENCH.md)
const FAR_EARLY_S = 2 / 30;  // 이보다 더 일찍 고르면 알린다 — 750번 중 2번
const SLIP = 1e-6;           // 셈 오차로 한 장 오르내리지 않게

const SEEN = '앱이 본 놓는 순간';

// 확대 화면 밑 글자: 앱이 본 놓는 순간에서 몇 장 떨어졌나
export const offsetFromRelease = (frame, first) => (frame === first ? SEEN : framesFrom(SEEN, frame - first));

// 고른 ① 이 앱이 본 놓는 순간과 많이 다르면 알릴 글 | null
export function farPickText(frame, first, fps) {
  const gap = frame - first;
  if (gap <= FAR_LATE_S * fps + SLIP && gap >= -FAR_EARLY_S * fps - SLIP) return null;
  return `${SEEN}보다 ${Math.abs(gap)}장 ${gap < 0 ? '일찍' : '늦게'} 골랐어요. 공이 손을 떠난 첫 프레임이 맞는지 한 번 더 봐 주세요.`;
}
