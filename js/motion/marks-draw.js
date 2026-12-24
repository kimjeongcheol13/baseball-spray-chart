// 동작 분석 — 손으로 그은 표시 · 자동 손 자취를 캔버스에 그린다
//  · 화면(영상 위 겹 캔버스)과 「선 그린 영상 저장」 · 「연속 사진 한 장」이 같은 함수를 쓴다
//  · 계산은 marks.js(순수 함수)에서 하고, 여기서는 그리기만 한다
import { markAlpha, angleAt, lineTilt, lineLength, cmOf, refOf, chronoSeconds, chronoText, pathUntil, memosAt, trailPieces } from './marks.js?v=11';

export const MARK_COLOR = { line: '#FF5A36', angle: '#2dd4a0', path: '#c084fc', trail: '#facc15', draft: '#ffffff' };
const FONT = "-apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif";
const CASING = 'rgba(11,13,18,.85)';

// 화면 크기에 맞춘 굵기 단위(짧은 변 360px 일 때 1)
export const unitOf = (w, h) => Math.max(1, Math.min(w, h) / 360);

// scene = { marks, t(영상 시각), always(장면에 붙은 표시도 늘 보이기), aspect(영상 가로/세로), slow(슬로 배수),
//           trail([{ i, x, y }] 자동 손 자취 · 없으면 null), trailNow(지금 프레임 번호 | null), draft({ kind, pts } 긋는 중 | null) }
export function drawMarks(ctx, w, h, scene) {
  const u = unitOf(w, h), P = (p) => [p.x * w, p.y * h];
  const ref = refOf(scene.marks, scene.aspect);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (scene.trail) drawTrail(ctx, scene.trail, scene.trailNow, P, u);
  for (const m of scene.marks) drawOne(ctx, m, scene, ref, P, u);
  if (scene.draft) drawDraft(ctx, scene.draft, P, u);
  drawMemos(ctx, w, h, memosAt(scene.marks, scene.t, scene.always), scene, u);
  ctx.restore();
}

function drawOne(ctx, m, scene, ref, P, u) {
  if (m.kind === 'path') { drawPath(ctx, pathUntil(m, scene.t), P, u); return; }
  if (m.kind === 'chrono') { drawChrono(ctx, m, scene, u); return; }
  if (m.kind !== 'line' && m.kind !== 'angle') return;
  const alpha = markAlpha(m.t, scene.t, scene.always);
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  if (m.kind === 'line') drawLine(ctx, m, scene.aspect, ref, P, u);
  else drawAngle(ctx, m, scene.aspect, P, u);
  ctx.globalAlpha = 1;
}

// 어두운 테두리 + 색 선(밝은 영상 · 어두운 영상 모두에서 보이게)
function stroke(ctx, pts, color, width, u) {
  for (const [c, wd] of [[CASING, width + 3 * u], [color, width]]) {
    ctx.strokeStyle = c; ctx.lineWidth = wd;
    ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
  }
}

function dot(ctx, [x, y], color, r) {
  ctx.fillStyle = CASING; ctx.beginPath(); ctx.arc(x, y, r + 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

// 글자를 어두운 알약 위에 쓴다
function pill(ctx, text, x, y, color, u) {
  ctx.font = `700 ${13 * u}px ${FONT}`;
  const pad = 6 * u, tw = ctx.measureText(text).width, bh = 20 * u;
  ctx.fillStyle = CASING;
  ctx.beginPath(); ctx.roundRect(x - tw / 2 - pad, y - bh / 2, tw + pad * 2, bh, bh / 2); ctx.fill();
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + u * 0.5);
}

function drawLine(ctx, m, aspect, ref, P, u) {
  const a = P(m.a), b = P(m.b);
  stroke(ctx, [a, b], MARK_COLOR.line, 3 * u, u);
  dot(ctx, a, MARK_COLOR.line, 3 * u); dot(ctx, b, MARK_COLOR.line, 3 * u);
  const parts = [`${Math.round(lineTilt(m.a, m.b, aspect))}°`];
  const cm = m.cm > 0 ? m.cm : cmOf(lineLength(m.a, m.b, aspect), ref);
  if (cm) parts.push(`${Math.round(cm)}cm${m.cm > 0 ? ' 기준' : ''}`);
  pill(ctx, parts.join(' · '), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 16 * u, MARK_COLOR.line, u);
}

function drawAngle(ctx, m, aspect, P, u) {
  const a = P(m.a), o = P(m.o), b = P(m.b);
  stroke(ctx, [a, o, b], MARK_COLOR.angle, 3 * u, u);
  for (const p of [a, o, b]) dot(ctx, p, MARK_COLOR.angle, 3 * u);
  // 꼭짓점에 작은 호
  const r = 18 * u, s = Math.atan2(a[1] - o[1], a[0] - o[0]), e = Math.atan2(b[1] - o[1], b[0] - o[0]);
  let d = e - s;
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  ctx.strokeStyle = MARK_COLOR.angle; ctx.lineWidth = 2 * u;
  ctx.beginPath(); ctx.arc(o[0], o[1], r, s, s + d, d < 0); ctx.stroke();
  pill(ctx, `${Math.round(angleAt(m.a, m.o, m.b, aspect))}°`, o[0], o[1] - r - 14 * u, MARK_COLOR.angle, u);
}

function drawPath(ctx, pts, P, u) {
  if (!pts.length) return;
  const xy = pts.map(P);
  if (xy.length > 1) stroke(ctx, xy, MARK_COLOR.path, 3 * u, u);
  xy.forEach((p, k) => dot(ctx, p, MARK_COLOR.path, (k === xy.length - 1 ? 4.5 : 2.5) * u));
}

// 자동 손 자취: 지나온 길만 그린다(앞으로 갈 길까지 그리면 지금 장면과 섞여 헷갈린다), 지금 자리는 큰 점
//  · 손이 안 보인 구간은 끊고, 프레임마다 떨리는 손목 위치는 앞뒤와 평균 낸다(marks.js trailPieces)
function drawTrail(ctx, trail, now, P, u) {
  const done = now === null ? trail : trail.filter((p) => p.i <= now);
  const pieces = trailPieces(done);
  for (const piece of pieces) if (piece.length > 1) stroke(ctx, piece.map(P), MARK_COLOR.trail, 3 * u, u);
  const tip = pieces.length ? pieces[pieces.length - 1] : [];
  if (now !== null && tip.length && now - tip[tip.length - 1].i <= 3) dot(ctx, P(tip[tip.length - 1]), MARK_COLOR.trail, 4.5 * u);
}

// 초시계: 화면 왼쪽 위에 쌓는다(오른쪽 위는 분석 숫자판 자리). 끝을 아직 안 찍었으면 지금 장면까지 흐른 시간
//  · 시작 장면 앞에서는 안 보이고, 끝 장면을 지나면 끝에서 멈춘 시간을 보여 준다
function drawChrono(ctx, m, scene, u) {
  if (scene.t < m.t0) return;
  const end = m.t1 === null ? scene.t : Math.min(m.t1, scene.t);
  const text = `⏱ ${chronoText(chronoSeconds(m.t0, end, scene.slow))}`;
  const k = scene.marks.filter((x) => x.kind === 'chrono').indexOf(m);
  ctx.font = `700 ${13 * u}px ${FONT}`;
  const tw = ctx.measureText(text).width;
  pill(ctx, text, tw / 2 + 16 * u, 18 * u + k * 26 * u, '#ffffff', u);
}

// 메모: 화면 아래 가운데에 쌓는다
function drawMemos(ctx, w, h, memos, scene, u) {
  memos.forEach((m, k) => {
    ctx.globalAlpha = markAlpha(m.t, scene.t, scene.always);
    pill(ctx, m.text, w / 2, h - 18 * u - k * 26 * u, '#ffffff', u);
  });
  ctx.globalAlpha = 1;
}

// 긋는 중인 도형: 찍은 점과 그 사이 선(점선)
function drawDraft(ctx, draft, P, u) {
  const xy = draft.pts.map(P);
  ctx.setLineDash([6 * u, 5 * u]);
  if (xy.length > 1) stroke(ctx, xy, MARK_COLOR.draft, 2 * u, u);
  ctx.setLineDash([]);
  for (const p of xy) dot(ctx, p, MARK_COLOR.draft, 3.5 * u);
}
