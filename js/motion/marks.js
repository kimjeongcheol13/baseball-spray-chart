// 동작 분석 — 영상 위에 손으로 긋는 표시(선 · 각도 · 점 자취 · 초시계 · 메모)와 자동 손 자취의 계산 (순수 함수 — 화면 없이 시험한다)
//  · 좌표는 영상 기준 비율(0~1), 시각은 영상 시각(초). 화면 크기가 바뀌어도 표시가 그 자리에 남는다
//  · 선 · 각도 · 메모는 그은 장면(t)에 붙는다: 그 장면 앞뒤 HOLD 초는 또렷하고, FADE 초 동안 흐려진다(Kinovea 의 「주요 장면」 방식)
//  · 점 자취 · 초시계는 장면에 붙지 않고 영상 내내 보인다
import { sides, visible, LM } from './landmarks.js?v=15';

export const MARK_RULES = {
  hold: 0.2,        // 그은 장면 앞뒤 이만큼(영상 초)은 또렷하게
  fade: 0.3,        // 그 뒤 이만큼 동안 흐려져 사라진다
  keepSites: 20,    // 이만큼의 영상까지 표시를 기억한다(오래된 영상부터 잊는다)
  sameFrameS: 0.02, // 이보다 가까운 두 장면은 같은 장면으로 묶는다(주요 장면 목록)
  trailSmooth: 2,   // 손 자취: 앞뒤 이만큼의 프레임과 평균 낸다(엔진의 손목 위치가 프레임마다 떨린다)
  trailGap: 3,      // 손 자취: 손이 이보다 많은 프레임 동안 안 보이면 선을 끊는다(빈 곳을 곧은 선으로 잇지 않게)
};

const KINDS = ['line', 'angle', 'path', 'chrono', 'memo'];
const isPoint = (p) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

// 도구마다 눌러야 하는 점 수(점 자취 · 초시계 · 메모는 따로 다룬다)
export const TOOL_POINTS = { line: 2, angle: 3 };

const DEG = 180 / Math.PI;

// 영상 비율 좌표 → 가로 · 세로 같은 눈금(세로 1 = 영상 높이). aspect = 영상 가로 / 세로
const flat = (p, aspect) => ({ x: p.x * aspect, y: p.y });

// 그은 장면에서 t 만큼 떨어졌을 때 표시의 진하기(0~1). always 면 언제나 1
export function markAlpha(markT, t, always = false, rules = MARK_RULES) {
  if (always) return 1;
  const d = Math.abs(t - markT);
  if (d <= rules.hold) return 1;
  if (d >= rules.hold + rules.fade) return 0;
  return 1 - (d - rules.hold) / rules.fade;
}

// 꼭짓점 o 에서 a · b 로 벌어진 각(0~180°)
export function angleAt(a, o, b, aspect) {
  const A = flat(a, aspect), O = flat(o, aspect), B = flat(b, aspect);
  const v1 = Math.atan2(A.y - O.y, A.x - O.x), v2 = Math.atan2(B.y - O.y, B.x - O.x);
  const d = Math.abs(v1 - v2) * DEG;
  return d > 180 ? 360 - d : d;
}

// 선이 수평에서 기운 각(0~90°) — 어깨선 · 배트 기울기
export function lineTilt(a, b, aspect) {
  const A = flat(a, aspect), B = flat(b, aspect);
  const d = Math.abs(Math.atan2(B.y - A.y, B.x - A.x)) * DEG;
  return d > 90 ? 180 - d : d;
}

// 선 길이(영상 높이 = 1)
export function lineLength(a, b, aspect) {
  const A = flat(a, aspect), B = flat(b, aspect);
  return Math.hypot(B.x - A.x, B.y - A.y);
}

// 기준 선(길이를 cm 로 적은 선)으로 다른 선의 길이를 cm 로. 기준이 없으면 null
//  · 카메라와 같은 거리 · 같은 평면에 있는 것끼리만 맞다(화면에 안내한다)
export function cmOf(len, ref) {
  if (!ref || !(ref.len > 0) || !(ref.cm > 0)) return null;
  return (len / ref.len) * ref.cm;
}

// 표시 목록에서 기준 선 → { len, cm } | null
export function refOf(marks, aspect) {
  const m = marks.find((k) => k.kind === 'line' && k.cm > 0);
  return m ? { len: lineLength(m.a, m.b, aspect), cm: m.cm } : null;
}

// 초시계: 영상 시각 두 개 → 실제 흐른 시간(초). slow = 슬로모션 배수(일반 1)
export const chronoSeconds = (t0, t1, slow = 1) => Math.abs(t1 - t0) / Math.max(1, slow);
export const chronoText = (seconds) => `${seconds.toFixed(3)}초`;

// 점 자취에서 t 까지 찍은 점들(시각 순)
export function pathUntil(path, t) {
  return path.pts.filter((p) => p.t <= t + MARK_RULES.sameFrameS).sort((a, b) => a.t - b.t);
}

// 점 자취에 점을 더한다 — 같은 장면에 다시 찍으면 그 점을 바꾼다(되돌려 고치기)
export function addPathPoint(path, p) {
  const pts = path.pts.filter((q) => Math.abs(q.t - p.t) > MARK_RULES.sameFrameS);
  return { ...path, pts: [...pts, p].sort((a, b) => a.t - b.t) };
}

// 자동 손 자취: 분석한 프레임들에서 손 위치 → [{ i, x, y }]
//  · 투수는 던지는 손(뒤쪽 손목), 타자는 두 손목 가운데(배트를 쥔 자리). 보이지 않는 프레임은 건너뛴다
//  · 배트 끝은 엔진이 잡지 못한다 → 「점 자취」로 사람이 찍는다
export function handTrail(frames, hand, mode, from = 0, to = frames.length - 1) {
  const rear = sides(hand).rear.wrist, out = [];
  for (let i = Math.max(0, from); i <= Math.min(frames.length - 1, to); i++) {
    const p = handPoint(frames[i] && frames[i].image, rear, mode);
    if (p) out.push({ i, ...p });
  }
  return out;
}

function handPoint(lm, rear, mode) {
  if (mode === 'pitch') return visible(lm, rear) ? { x: lm[rear].x, y: lm[rear].y } : null;
  if (!visible(lm, LM.L_WRIST, LM.R_WRIST)) return null;
  return { x: (lm[LM.L_WRIST].x + lm[LM.R_WRIST].x) / 2, y: (lm[LM.L_WRIST].y + lm[LM.R_WRIST].y) / 2 };
}

// 손 자취를 끊긴 곳마다 나누고(조각 = [{ i, x, y }]), 조각 안에서 앞뒤 프레임과 평균 내 떨림을 줄인다
export function trailPieces(trail, rules = MARK_RULES) {
  const pieces = [];
  for (const p of trail) {
    const last = pieces[pieces.length - 1];
    if (last && p.i - last[last.length - 1].i <= rules.trailGap) last.push(p); else pieces.push([p]);
  }
  return pieces.map((piece) => smooth(piece, rules.trailSmooth));
}

function smooth(piece, k) {
  return piece.map((p, j) => {
    const near = piece.slice(Math.max(0, j - k), j + k + 1);
    return { i: p.i, x: near.reduce((a, q) => a + q.x, 0) / near.length, y: near.reduce((a, q) => a + q.y, 0) / near.length };
  });
}

// 기억해 둔 표시 중 모양이 맞는 것만 남긴다(망가진 저장 값 하나가 그리기를 멈추지 않게)
export function cleanMarks(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((m) => m && KINDS.includes(m.kind) && validMark(m));
}

function validMark(m) {
  if (m.kind === 'line') return Number.isFinite(m.t) && isPoint(m.a) && isPoint(m.b);
  if (m.kind === 'angle') return Number.isFinite(m.t) && isPoint(m.a) && isPoint(m.o) && isPoint(m.b);
  if (m.kind === 'path') return Array.isArray(m.pts) && m.pts.every((p) => isPoint(p) && Number.isFinite(p.t));
  if (m.kind === 'chrono') return Number.isFinite(m.t0) && (m.t1 === null || Number.isFinite(m.t1));
  return Number.isFinite(m.t) && typeof m.text === 'string';
}

// 장면에 붙는 표시(선 · 각도 · 메모)의 장면 목록 → [{ t, lines, angles, memos }] 시각 순
export function keyMoments(marks, rules = MARK_RULES) {
  const out = [];
  const timed = marks.filter((m) => m.kind === 'line' || m.kind === 'angle' || m.kind === 'memo').sort((a, b) => a.t - b.t);
  for (const m of timed) {
    let k = out.find((x) => Math.abs(x.t - m.t) <= rules.sameFrameS);
    if (!k) { k = { t: m.t, lines: 0, angles: 0, memos: 0 }; out.push(k); }
    k[`${m.kind}s`]++;
  }
  return out;
}

// 장면 목록 글자: 「0.42초 · 각도 1 · 메모 1」
export function momentText(k) {
  const parts = [`${k.t.toFixed(2)}초`];
  if (k.lines) parts.push(`선 ${k.lines}`);
  if (k.angles) parts.push(`각도 ${k.angles}`);
  if (k.memos) parts.push(`메모 ${k.memos}`);
  return parts.join(' · ');
}

// 지금 장면(t)에 보이는 메모들
export const memosAt = (marks, t, always = false) => marks.filter((m) => m.kind === 'memo' && markAlpha(m.t, t, always) > 0);

// 저장 묶음 { [영상 열쇠]: { at, marks } } 에 한 영상을 넣고, 오래된 영상을 잊는다
export function putSite(store, key, marks, now, keep = MARK_RULES.keepSites) {
  const next = { ...store };
  if (marks.length) next[key] = { at: now, marks }; else delete next[key];
  const keys = Object.keys(next).sort((a, b) => next[b].at - next[a].at);
  for (const k of keys.slice(keep)) delete next[k];
  return next;
}
