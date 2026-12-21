// 동작 분석 — 구속 칸 「미트 프레임 고르기」 확대 화면의 규칙 (순수 함수 — 화면 없이 시험한다)
//  · 공 = page-experiments.js 의 칸 모양 { t(영상 시각, 초), x, y(0~1, 그 프레임에 보인 자리), rw(반지름 ÷ 영상 폭, 잰 것만) } — 시각 순서

const FIELD_BALLS = 22;      // 확대 화면 한 변 = 공 지름의 이만큼(약 1.6m) — 공이 보이면서 미트 · 포수 팔까지 들어온다
const FIELD_PART = 1 / 5;    // 공 크기를 못 쟀을 때: 영상 짧은 변의 이만큼
const MIN_FIELD_PX = 64;     // 이보다 좁게 자르면 크게 늘려도 얼룩만 보인다
const SIZE_BALLS = 3;        // 공 크기는 끝에서 잰 공 이만큼의 가운데값(한 개가 얼룩이어도 덜 흔들린다)
const AHEAD_BALLS = 4;       // 끝 공 뒤 자리는 끝 공까지 이만큼 걸음의 빠르기로 곧게 잇는다
const AHEAD_S = 0.2;         // 그렇게 잇는 것은 실제 시간 이만큼까지 — 그 뒤엔 공이 미트에 있다

// 추천 프레임: 그 시각 뒤 첫 프레임(「닿은 첫 프레임」과 같은 뜻). 영상이 먼저 끝나면 마지막 프레임(last)
export const firstFrameAfter = (t, fps, last) => Math.min(Math.ceil(t * fps - 1e-6), last);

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

// 확대 화면 한 변(영상 픽셀)
function fieldPx(balls, { width, height }) {
  const short = Math.min(width, height);
  const sizes = balls.filter((b) => b.rw > 0).slice(-SIZE_BALLS).map((b) => b.rw * width).sort((p, q) => p - q);
  const px = sizes.length ? FIELD_BALLS * 2 * sizes[sizes.length >> 1] : FIELD_PART * short;
  return Math.max(Math.min(MIN_FIELD_PX, short), Math.min(short, px));
}

// t 의 프레임에서 잘라 보일 정사각형 { x, y, w, h }(0~1). 가운데 = 공이 있을 자리, 화면 밖으로는 안 나간다
export function zoomBox(balls, t, size, slow = 1) {
  const px = fieldPx(balls, size), w = px / size.width, h = px / size.height, at = ballAt(balls, t, slow);
  return { x: inside(at.x, w), y: inside(at.y, h), w, h };
}

// 확대 화면 밑 글자: 추천한 프레임에서 몇 장 떨어졌나
export function offsetFromFirst(frame, first) {
  if (frame === first) return '앱이 추천한 프레임';
  return `추천보다 ${Math.abs(frame - first)}장 ${frame < first ? '앞' : '뒤'}`;
}
