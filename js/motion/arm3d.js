// 동작 분석 — 두 대 촬영 3D 로 재는 팔 세부 지표 (순수 함수). 투수 = 던지는 팔 · 타자 = 앞팔과 뒤팔
//  · 한 대 영상으로는 팔이 앞뒤로 얼마나 나갔는지 몰라 재지 않는 값들이다(그래서 폰 화면에는 없다)
//  · 몸통 기준으로 잰다: 위 = 골반 가운데 → 어깨 가운데, 옆 = 반대 어깨 → 그 팔의 어깨, 앞 = 가슴이 보는 쪽
import { LM, sides, visible } from './landmarks.js?v=10';
import { jointAngle } from './geometry.js?v=3';
import { add, cross, dot, minus, times as scaled, unit } from './linalg.js?v=1';
import { fillGaps, unwrapGaps, smooth } from './signal.js?v=7';

const DEG = 180 / Math.PI;
const SMOOTH_S = 0.008;        // 팔은 빨라서 조금만 다듬는다(초)
const NEAR_S = 0.0085;         // 한 순간의 값 = 앞뒤 이만큼의 가운데 값
const STRAIGHT_ARM = 160;      // 팔꿈치가 이보다 펴지면 아래팔 방향으로 어깨 돌림을 알 수 없다(°)
const ALONG_TRUNK = 20;        // 위팔이 몸통 선과 이보다 나란하면 어깨 돌림의 기준이 없다(°)
const LOOKBACK_S = 0.6;        // 착지를 못 찾았을 때 릴리스 · 임팩트 앞 이만큼을 본다
const vec = (p) => [p.x, p.y, p.z];
const middle = (a, b) => scaled(add(a, b), 0.5);
const median = (values) => { const s = values.filter((v) => v !== null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const clamp1 = (v) => Math.max(-1, Math.min(1, v));

// 한 프레임의 팔 각도 → { elbow, lift, forward, layback } (°, 못 재면 null)
//  · arm = { shoulder, elbow, wrist } 관절 번호 · other = 반대 어깨 번호
//  · elbow 팔꿈치(180 = 폄) · lift 위팔이 몸통에서 벌어진 각(0 = 옆구리에 붙음, 90 = 어깨 높이)
//  · forward 위팔이 어깨선보다 앞(+) · 뒤(−)로 간 각 · layback 아래팔이 뒤로 젖혀진 각(0 = 앞을 향함, 90 = 위, 180 = 뒤로 누움)
export function armAngles(world, arm, other) {
  const none = { elbow: null, lift: null, forward: null, layback: null };
  if (!visible(world, arm.shoulder, arm.elbow, other, LM.L_HIP, LM.R_HIP)) return none;
  const at = (j) => vec(world[j]), shoulder = at(arm.shoulder), opposite = at(other);
  const up = unit(minus(middle(shoulder, opposite), middle(at(LM.L_HIP), at(LM.R_HIP))));
  const across = minus(shoulder, opposite), out = unit(minus(across, scaled(up, dot(across, up))));
  // 좌표는 x 오른쪽 · y 아래 · z 안쪽. 오른팔이면 위 × 옆, 왼팔이면 옆 × 위 가 가슴이 보는 쪽이다
  const right = arm.shoulder === LM.R_SHOULDER, chest = right ? cross(up, out) : cross(out, up);
  const upper = unit(minus(at(arm.elbow), shoulder));
  const lift = Math.acos(clamp1(-dot(upper, up))) * DEG;
  const forward = Math.atan2(dot(upper, chest), dot(upper, out)) * DEG;
  if (!visible(world, arm.wrist)) return { ...none, lift, forward };
  const elbow = jointAngle(world[arm.shoulder], world[arm.elbow], world[arm.wrist]);
  return { elbow, lift, forward, layback: laybackOf({ upper, up, right, lift, elbow, fore: minus(at(arm.wrist), at(arm.elbow)) }) };
}

// 어깨 뒤로 젖힘: 위팔을 축으로 아래팔이 돌아간 각
function laybackOf({ upper, up, right, lift, elbow, fore }) {
  if (elbow === null || elbow > STRAIGHT_ARM || lift < ALONG_TRUNK || lift > 180 - ALONG_TRUNK) return null;
  const upward = unit(minus(up, scaled(upper, dot(up, upper))));
  const ahead = right ? cross(upward, upper) : cross(upper, upward);
  const angle = Math.atan2(dot(fore, upward), dot(fore, ahead)) * DEG;
  return angle < -90 ? angle + 360 : angle;
}

// 프레임마다의 팔 각도 · 손목 속도 시계열(빈 곳은 잇고 조금 다듬는다). 한 번도 못 잰 값은 null
export function armSeries(frames, times, arm, other) {
  const raw = frames.map((f) => armAngles(f.world, arm, other)), fps = (times.length - 1) / (times[times.length - 1] - times[0]);
  const sigma = Math.max(0.5, SMOOTH_S * fps);
  const line = (values) => { const filled = fillGaps(values); return filled && smooth(filled, sigma); };
  const out = {};
  for (const key of ['elbow', 'lift']) out[key] = line(raw.map((r) => r[key]));
  for (const key of ['forward', 'layback']) out[key] = line(unwrapGaps(raw.map((r) => r[key])));
  out.measured = raw;
  out.speed = wristSpeed(frames, times, arm.wrist, line);
  return out;
}

// 손목이 움직인 속도(km/h) — 골반이 나아간 것까지 더한 실제 자리로 잰다
function wristSpeed(frames, times, wrist, line) {
  const at = (k) => line(frames.map((f) => (f.root && visible(f.world, wrist) ? f.world[wrist][k] + f.root[k] : null)));
  const path = ['x', 'y', 'z'].map(at);
  if (path.some((p) => !p)) return null;
  return times.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(times.length - 1, i + 1);
    return Math.hypot(...path.map((p) => p[b] - p[a])) / (times[b] - times[a]) * 3.6;
  });
}

// ── 지표 목록 ───────────────────────────────────────────────
// at = 'plant' | 'main' | 'max' · arm = 'rear'(던지는 팔 · 뒤팔) | 'lead'(앞팔)
const PITCH = [
  { key: 'plantElbow', arm: 'rear', of: 'elbow', at: 'plant', label: '착지 때 팔꿈치', unit: '°', help: '180°가 다 편 팔이에요' },
  { key: 'plantLift', arm: 'rear', of: 'lift', at: 'plant', label: '착지 때 팔 벌림', unit: '°', help: '위팔이 몸통에서 벌어진 각 · 90°면 어깨 높이예요' },
  { key: 'plantForward', arm: 'rear', of: 'forward', at: 'plant', label: '착지 때 팔꿈치 앞뒤', unit: '°', help: '어깨선보다 앞이면 +, 뒤로 당겨져 있으면 −' },
  { key: 'plantLayback', arm: 'rear', of: 'layback', at: 'plant', label: '착지 때 팔 젖힘', unit: '°', help: '아래팔이 위를 보면 90°, 뒤로 누우면 180°' },
  { key: 'maxLayback', arm: 'rear', of: 'layback', at: 'max', label: '최대 팔 젖힘', unit: '°', help: '착지부터 릴리스까지 아래팔이 가장 뒤로 누운 각이에요' },
  { key: 'mainElbow', arm: 'rear', of: 'elbow', at: 'main', label: '릴리스 팔꿈치', unit: '°', help: '180°가 다 편 팔이에요' },
  { key: 'mainLift', arm: 'rear', of: 'lift', at: 'main', label: '릴리스 팔 벌림', unit: '°', help: '위팔이 몸통에서 벌어진 각이에요' },
  { key: 'mainForward', arm: 'rear', of: 'forward', at: 'main', label: '릴리스 팔꿈치 앞뒤', unit: '°', help: '어깨선보다 앞이면 +' },
  { key: 'wristSpeed', arm: 'rear', of: 'speed', at: 'max', label: '손목 최고 속도', unit: 'km/h', help: '손목이 움직인 속도예요. 구속이 아니에요' },
];
const BAT = [
  { key: 'plantLeadForward', arm: 'lead', of: 'forward', at: 'plant', label: '착지 때 앞팔 앞뒤', unit: '°', help: '앞 위팔이 어깨선보다 가슴 쪽으로 온 각이에요' },
  { key: 'plantRearElbow', arm: 'rear', of: 'elbow', at: 'plant', label: '착지 때 뒤 팔꿈치', unit: '°', help: '180°가 다 편 팔이에요' },
  { key: 'plantRearLift', arm: 'rear', of: 'lift', at: 'plant', label: '착지 때 뒤팔 벌림', unit: '°', help: '뒤 위팔이 몸통에서 벌어진 각이에요' },
  { key: 'mainLeadElbow', arm: 'lead', of: 'elbow', at: 'main', label: '임팩트 앞 팔꿈치', unit: '°', help: '180°가 다 편 팔이에요' },
  { key: 'mainRearElbow', arm: 'rear', of: 'elbow', at: 'main', label: '임팩트 뒤 팔꿈치', unit: '°', help: '180°가 다 편 팔이에요' },
  { key: 'mainRearLift', arm: 'rear', of: 'lift', at: 'main', label: '임팩트 뒤팔 벌림', unit: '°', help: '작을수록 뒤 팔꿈치가 옆구리에 붙은 거예요' },
  { key: 'wristSpeed', arm: 'lead', of: 'speed', at: 'max', label: '앞 손목 최고 속도', unit: 'km/h', help: '손목이 움직인 속도예요. 배트 속도가 아니에요' },
];
export const armMetricList = (mode) => (mode === 'pitch' ? PITCH : BAT);

// 프레임 k 에서 실제로 잰 값인가(빈 곳을 이어 붙인 값이 아닌가). 손목 속도는 팔꿈치 각처럼 손목까지 보여야 잰다
export const measuredAt = (series, key, k) => series.measured[k][key === 'speed' ? 'elbow' : key] !== null;

// 순간 i 의 값: 실제로 잰 프레임이 그 근처에 있을 때만(이어 붙인 값만으로는 말하지 않는다)
function valueAt(series, key, i, times) {
  if (i === null || !series[key]) return null;
  const near = times.map((t, k) => k).filter((k) => Math.abs(times[k] - times[i]) <= NEAR_S);
  return near.some((k) => measuredAt(series, key, k)) ? median(near.map((k) => series[key][k])) : null;
}

// 두 순간 사이의 가장 큰 값. 실제로 잰 프레임이 절반도 안 되면 null
function largest(series, key, from, to) {
  if (!series[key]) return null;
  const idx = []; for (let k = from; k <= to; k++) idx.push(k);
  const real = idx.filter((k) => measuredAt(series, key, k));
  return idx.length && real.length >= idx.length / 2 ? Math.max(...real.map((k) => series[key][k])) : null;
}

// 3D 프레임 + 분석이 찾은 순간(events.plant · events.main) → { values: { key: 숫자 | null }, series: { rear, lead } }
export function measureArms({ frames, times, mode, hand, events }) {
  const { lead, rear } = sides(hand), series = { rear: armSeries(frames, times, rear, lead.shoulder), lead: armSeries(frames, times, lead, rear.shoulder) };
  const main = events.main, early = times.findIndex((t) => times[main] - t <= LOOKBACK_S), plant = events.plant !== null && events.plant < main ? events.plant : null;
  const values = {};
  for (const m of armMetricList(mode)) {
    const s = series[m.arm];
    values[m.key] = m.at === 'max' ? largest(s, m.of, plant ?? early, m.of === 'speed' ? Math.min(times.length - 1, main + 2) : main) : valueAt(s, m.of, m.at === 'plant' ? plant : main, times);
  }
  return { values, series };
}

// 팔 관절에서 두 영상이 어긋난 거리(cm)의 가운데 값 — 릴리스 · 임팩트 앞 0.15초. 숫자를 얼마나 믿을지 보여 준다
export function armGapCm({ frames, times, mode, hand, main }) {
  const { lead, rear } = sides(hand), arms = mode === 'pitch' ? [rear] : [rear, lead];
  const gaps = [];
  frames.forEach((f, i) => {
    if (!f.gaps || times[i] > times[main] || times[main] - times[i] > 0.15) return;
    for (const a of arms) for (const j of [a.shoulder, a.elbow, a.wrist]) gaps.push(f.gaps[j]);
  });
  return median(gaps);
}
