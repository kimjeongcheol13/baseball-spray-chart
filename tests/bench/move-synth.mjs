// 무브먼트 벤치마크용 합성 공 — 정답을 아는 공을 카메라 세 자리에서 찍은 화면 자리로 바꿔 앱의 계산 함수(movement)에 넣는다
//  · 그림은 그리지 않는다. 공 자리는 정확하고 「시작 · 끝이 몇 장 어긋났나」만 바꾼다. 하나도 안 어긋나도(0장) 앱의 어림식 때문에 오차가 조금 있다
import { GRAVITY, PLATE_WIDTH_M, RUBBER_WIDTH_M, SNAP_ERR_PX, aheadAt, fitQuadratic, moveGeo, movement } from '../../js/motion/experiments.js';
import { AIR, FLIGHT_M, PITCHES, WORLD, ballAt, throwBall } from './pitch-synth.mjs';

export const SIZE = { width: 1920, height: 1080 };
const PLATE_FRONT_Z = WORLD.plateZ - PLATE_WIDTH_M;   // 홈플레이트 앞 모서리(앱은 카메라 거리를 여기까지로 본다)
const TARGET = { x: 0, y: 1.1, z: 10 };              // 카메라가 보는 곳

// 카메라 자리: at = 놓인 곳(m) · focalPx = 배율 · app = 화면에서 고르는 「카메라 자리」 · 거리(투수 뒤 폰은 10걸음을 맞게 넣은 때, 중계는 비워 둔 때)
export const CAMERAS = {
  catcher: { name: '포수 뒤 폰', at: { x: 0.5, y: 1.5, z: PLATE_FRONT_Z + 5 }, focalPx: 1425, app: { view: 'catcher', cameraM: 5 } },
  phone: { name: '투수 뒤 폰', at: { x: 0, y: 1.5, z: -7.5 }, focalPx: 1425, app: { view: 'center', broadcast: false, cameraM: PLATE_FRONT_Z + 7.5, cameraErrM: 1 } },
  broadcast: { name: '투수 뒤 중계', at: { x: -5, y: 8, z: PLATE_FRONT_Z - 135 }, focalPx: 23000, app: { view: 'center' } },
};

const minus = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (a) => { const n = Math.hypot(a.x, a.y, a.z); return { x: a.x / n, y: a.y / n, z: a.z / n }; };

// 세상 점(m) → 화면 점(0~1)과 공 반지름(영상 폭 비율)
function projector({ at, focalPx }) {
  const ahead = unit(minus(TARGET, at)), right = unit(cross({ x: 0, y: 1, z: 0 }, ahead)), up = cross(ahead, right);
  return (p) => {
    const d = minus(p, at), depth = dot(d, ahead);
    return {
      x: 0.5 + focalPx * dot(d, right) / depth / SIZE.width, y: 0.5 - focalPx * dot(d, up) / depth / SIZE.height,
      rw: focalPx * AIR.radiusM / depth / SIZE.width,
    };
  };
}

// 구속 벤치의 구종은 옆 힘이 오른손 투수와 거꾸로다(구속에는 상관없다) → 여기서는 뒤집어 직구는 팔 쪽, 커브는 글러브 쪽으로 휘게 한다
const rightHanded = (key) => ({ ...PITCHES[key], sideMs2: -PITCHES[key].sideMs2 });

// 공 하나를 카메라 하나로 찍은 장면
export function shoot(kmh, pitch, cameraKey) {
  const flight = throwBall(kmh, pitch, rightHanded(pitch)), camera = CAMERAS[cameraKey], see = projector(camera);
  const ends = (z, w) => ({ p: see({ x: -w / 2, y: 0, z }), q: see({ x: w / 2, y: 0, z }) });
  return {
    camera, T: flight.flightS,
    ball: (t) => ({ t, err: SNAP_ERR_PX, ...see(ballAt(flight, Math.min(t, flight.hit.t))) }),
    setup: { ...camera.app, size: SIZE, flightM: FLIGHT_M, slow: 1, plate: ends(PLATE_FRONT_Z, PLATE_WIDTH_M), rubber: ends(0, RUBBER_WIDTH_M.pro) },
    // 정답: 회전이 만든 휨(cm, 앱과 같은 방향 — 가로는 포수가 볼 때 오른쪽 +) · 날아간 평균(km/h)
    truth: { hb: -100 * (flight.hit.x - flight.straight.x), ivb: 100 * (flight.hit.y - flight.straight.y), kmh: flight.avgKmh },
  };
}

// 앱의 답 − 정답
export const errorOf = (r, { hb, ivb, kmh }) => ({ hb: r.hb.cm - hb, ivb: r.ivb.cm - ivb, kmh: r.avgKmh - kmh });

// 시작이 late 장 늦고 끝이 early 장 이른 공들(정확히 그만큼): 시작 · 끝 + 그 사이 모든 프레임
export function shiftedBalls(scene, fps, late, early) {
  const from = late / fps, to = scene.T - early / fps, balls = [scene.ball(from)];
  for (let i = late + 1; i / fps < to - 1e-9; i++) balls.push(scene.ball(i / fps));
  return [...balls, scene.ball(to)];
}

export const measure = (scene, balls, fps, more = {}) => movement({ ...scene.setup, balls, fps, ...more });

// ── 고칠 후보: 공 자리는 그대로 두고, 놓은 시각 t1 · 도착 시각 t2 를 따로 받는다(구속 칸의 ① · ②) ──
// 앱의 movement 는 첫 공 = 놓는 순간, 끝 공 = 홈으로 고정돼 있어 못 해 본다 → 같은 식을 여기 옮겼다(t1 · t2 가 첫 · 끝 공 시각이면 movement 와 같은 값 — move-bench.mjs 가 돌 때마다 확인한다)
const DRAG_R = 0.05;   // experiments.js DRAG_R
// 기준(홈플레이트 · 투수판)이 화면에서 기운 만큼 되돌린 자리(화면 가운데에서 px)
function leveler({ p, q }, { width, height }) {
  const [left, right] = p.x < q.x ? [p, q] : [q, p], roll = Math.atan2((right.y - left.y) * height, (right.x - left.x) * width);
  const c = Math.cos(roll), s = Math.sin(roll);
  return (b) => {
    const x = (b.x - 0.5) * width, y = (b.y - 0.5) * height;
    return { x: c * x + s * y, y: c * y - s * x };
  };
}
export function measureWithTimes({ setup }, balls, { t1, t2 }) {
  const { geo, ref } = moveGeo(setup), { size, flightM, slow } = setup, T = (t2 - t1) / slow;
  const us = balls.map((b) => (b.t - t1) / slow / T), level = leveler(ref, size), mirror = geo.dir < 0 ? -1 : 1;
  const pts = balls.map((b) => {
    const ahead = aheadAt(b.t, { t: t1 }, { t: t2 }, flightM), p = level(b);
    const mPerPx = geo.mPerPx * (geo.cameraM + geo.dir * ahead) / (geo.cameraM + geo.dir * geo.refAhead);
    return { x: mirror * p.x * mPerPx, y: -p.y * mPerPx };
  });
  const spin = (key) => { const c = fitQuadratic(us, pts.map((p) => p[key])); return c[2] + DRAG_R * c[1]; };
  const cm = (m) => ({ cm: Math.round(100 * m) });
  return { hb: cm(spin('x')), ivb: cm(spin('y') + GRAVITY / 2 * T * T), avgKmh: Math.round(flightM / T * 3.6) };
}
