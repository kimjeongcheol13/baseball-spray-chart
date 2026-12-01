// 동작 분석 — 릴리스 지점 · 컨택 포인트 흩어짐: 같은 선수 · 같은 종류 기록의 손 위치(앞 거리 · 높이)를 한 그림에 찍는다 (SVG)
//  · 투수는 매번 같은 자리에서 놓는지(릴리스 지점이 일정한지), 타자는 어디서 맞히는지 · 얼마나 들쭉날쭉한지를 본다
//  · 값은 다리 길이 대비 %(analyze.js handSpot). 가로 · 세로를 같은 눈금으로 그려야 흩어진 모양이 그대로 보인다
import { COLOR } from './overlay.js?v=7';
import { groupKey } from './trend.js?v=3';

const NS = 'http://www.w3.org/2000/svg';
const H = 240, MIN_W = 280, DEFAULT_W = 640, PAD = { l: 44, r: 14, t: 28, b: 34 };
export const SPOT = {
  pitch: { front: 'releaseFront', height: 'releaseHeight', name: '릴리스 지점', toward: '타자 쪽', color: COLOR.rear },
  bat: { front: 'contactFront', height: 'contactHeight', name: '컨택 포인트', toward: '투수 쪽', color: COLOR.lead },
};
// 그림 위 설명(page-records.js 가 쓴다)
export const SPOT_HELP = {
  pitch: '공을 놓은 손목 위치를 기록마다 한 점씩 찍어요. 점이 한데 모일수록 매번 같은 자리에서 던진 거예요. '
    + '손목 위치는 추정이라 같은 자리 · 같은 높이에서 찍은 영상끼리 보세요.',
  bat: '임팩트 때 두 손 위치를 기록마다 한 점씩 찍어요(배트 끝이 아니라 손이에요). '
    + '앞발 선보다 오른쪽이면 앞에서, 왼쪽이면 뒤에서 맞힌 거예요. 코스마다 달라지니 같은 코스끼리 보세요.',
};
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// 한 묶음의 기록 → 날짜순 점 [{ at, x(앞 거리), y(높이), quality }] (둘 중 하나라도 없는 기록은 뺀다)
export function spotPoints(entries, key, mode, player) {
  const s = SPOT[mode];
  if (!s) return [];
  return entries
    .filter((e) => groupKey(e, player) === key && e.metrics && num(e.metrics[s.front]) && num(e.metrics[s.height]))
    .map((e) => ({ at: e.at, x: e.metrics[s.front], y: e.metrics[s.height], quality: e.quality }))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

// 평균과 표준편차(흩어짐)
function meanSd(xs) {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return { mean: m, sd: Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length) };
}

// 한 줄 요약 · 신뢰도 낮은 기록은 뺀다(그림에는 옅게 남긴다)
export function spotSummary(points, mode) {
  const usable = points.filter((p) => p.quality !== 'low'), s = SPOT[mode];
  if (!s) return '';
  if (usable.length < 2) return `신뢰도 보통 이상인 기록이 2개 이상 쌓이면 ${s.name}가 얼마나 흩어지는지 알려 드려요.`;
  const x = meanSd(usable.map((p) => p.x)), y = meanSd(usable.map((p) => p.y)), r = Math.round;
  return `${usable.length}개 기록 · 앞 거리 평균 ${r(x.mean)}% (흩어짐 ±${r(x.sd)}) · 높이 평균 ${r(y.mean)}% (흩어짐 ±${r(y.sd)}). 흩어짐이 작을수록 매번 같은 자리예요.`;
}

function el(name, attrs, text) {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text !== undefined) e.textContent = text;
  return e;
}
const shortDate = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}.${d.getDate()}`; };
const pointTitle = (p, last) => [`${shortDate(p.at)}`, `앞 거리 ${Math.round(p.x)}%`, `높이 ${Math.round(p.y)}%`,
  p.quality === 'low' ? '신뢰도 낮음' : '', last ? '최근' : ''].filter(Boolean).join(' · ');

// 가로 · 세로 같은 눈금: 점을 모두 담는 범위(여유 10%) + 앞발 선(0)도 보이게. 화면 비율에 맞춰 좁은 쪽을 넓힌다
export function spotRange(points, iw, ih) {
  const xs = points.map((p) => p.x).concat(0), ys = points.map((p) => p.y);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = Math.max(5, (x1 - x0) * 0.1, (y1 - y0) * 0.1);
  x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  const per = Math.max((x1 - x0) / iw, (y1 - y0) / ih), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return { x0: cx - (per * iw) / 2, x1: cx + (per * iw) / 2, y0: cy - (per * ih) / 2, y1: cy + (per * ih) / 2 };
}

// points 를 SVG 하나로 → <svg>. 가로 = 앞 거리(오른쪽이 투수 · 타자 쪽), 세로 = 높이. 최근 기록일수록 진하게, 맨 마지막은 크게
export function drawSpot(points, mode, width = DEFAULT_W) {
  const s = SPOT[mode] || SPOT.bat, W = Math.max(MIN_W, Math.round(width) || DEFAULT_W);
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'mo-trend-svg', role: 'img', 'aria-label': `${s.name} 흩어짐 기록 ${points.length}개` });
  if (!points.length) return svg;
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b, R = spotRange(points, iw, ih);
  const x = (v) => PAD.l + ((v - R.x0) / (R.x1 - R.x0)) * iw, y = (v) => PAD.t + ih - ((v - R.y0) / (R.y1 - R.y0)) * ih;
  for (let k = 0; k <= 3; k++) {
    const v = R.y0 + ((R.y1 - R.y0) * k) / 3, yy = y(v);
    svg.append(el('line', { x1: PAD.l, x2: W - PAD.r, y1: yy, y2: yy, class: 'mo-ch-grid' }), el('text', { x: PAD.l - 6, y: yy + 4, 'text-anchor': 'end', class: 'mo-ch-tick' }, String(Math.round(v))));
  }
  const zero = x(0), label = (attrs, text) => el('text', { class: 'mo-ch-label', ...attrs }, text);
  svg.append(
    el('line', { x1: zero, x2: zero, y1: PAD.t, y2: PAD.t + ih, class: 'mo-ch-zero' }),
    label({ x: zero, y: H - 18, 'text-anchor': 'middle' }, '앞발'),
    label({ x: W - PAD.r, y: H - 4, 'text-anchor': 'end' }, `앞 거리(%) → ${s.toward}`),
    label({ x: PAD.l, y: 14 }, '↑ 높이(%)'),
  );
  points.forEach((p, i) => {
    const last = i === points.length - 1, fade = p.quality === 'low' ? 0.3 : 0.35 + (0.65 * (i + 1)) / points.length;
    const g = el('g', { opacity: fade.toFixed(2) });
    g.append(el('circle', { cx: x(p.x), cy: y(p.y), r: last ? 7 : 4.5, fill: s.color, class: 'mo-ch-dot' }),
      el('title', {}, pointTitle(p, last)));
    svg.append(g);
  });
  return svg;
}
