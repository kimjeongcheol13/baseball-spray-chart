// 동작 분석(컴퓨터) — 두 대 촬영 결과 화면: 3D 뼈대 · 팔 세부 지표 · 온몸 지표 · 엑셀
import { armMetricList, measuredAt } from './arm3d.js?v=12';
import { eventName, formatValue, metricList } from './metrics.js?v=33';
import { createSkeleton3D } from './skeleton3d.js?v=22';
import { downloadXlsx } from './xlsx.js?v=1';

const $ = (id) => document.getElementById(id);
const PLAY_MS = 40;                  // 재생할 때 한 장을 보여 주는 시간
const GOOD_GAP_CM = 3;               // 두 영상이 이보다 어긋나면 촬영 · 짝이 맞는지 확인하게 한다
const IN_ARMS = ['elbowAtPlant'];    // 팔 지표에 이미 있는 값은 온몸 지표에서 뺀다
const ROUGH = ['pelvisPeak', 'trunkPeak', 'maxSeparation'];   // 두 대로 찍어도 오차가 큰 값
const VIEWS = { side: [0, 0], front: [90, 0], top: [0, 90] };

let shown = null;   // { out, opt, onFrame } 지금 보여 주는 결과
let view = null, timer = null;

function node(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function tile(metric, value) {
  const box = node('div', 'mo-tile'), number = node('div', 'mo-tile-value', value === null ? '잴 수 없음' : formatValue(value));
  if (value === null) box.classList.add('pc-none'); else number.append(node('small', '', metric.unit));
  box.append(node('div', 'mo-tile-label', metric.label), number, node('div', 'mo-tile-help', metric.help));
  return box;
}

const bodyMetrics = (mode) => metricList(mode).filter((m) => !IN_ARMS.includes(m.key));
const shareOf = (m) => (ROUGH.includes(m.key) ? { ...m, help: `${m.help} · 두 대로 찍어도 오차가 큰 값이에요` } : m);

function drawFacts({ solved, armGap }) {
  const good = solved.gapCm <= GOOD_GAP_CM;
  $('pcFacts').textContent = `두 폰 사이 각 ${Math.round(solved.angle)}° · 두 영상의 관절이 어긋난 거리 ${solved.gapCm.toFixed(1)}cm`
    + (armGap === null ? '' : ` (팔 ${armGap.toFixed(1)}cm)`);
  $('pcWarn').hidden = good;
  $('pcWarn').textContent = good ? '' : '두 영상이 잘 맞지 않아요. 같은 공을 찍은 영상인지, 두 영상에서 같은 선수가 잡혔는지 확인해 주세요.';
}

// out = twocam-run.js measurePair 결과 · opt = { mode, hand } · onFrame(i) = 프레임이 바뀔 때(두 영상을 따라 옮긴다)
export function showResult(out, opt, onFrame) {
  stopPlaying();
  shown = { out, opt, onFrame };
  $('pcResult').hidden = false;
  view ||= createSkeleton3D($('pcView'));
  drawFacts(out);
  $('pcArms').replaceChildren(...armMetricList(opt.mode).map((m) => tile(m, out.arms.values[m.key])));
  $('pcBody').replaceChildren(...bodyMetrics(opt.mode).map((m) => tile(shareOf(m), out.analysis.metrics[m.key])));
  const slider = $('pcFrame'), { from, to } = out.analysis.window;
  Object.assign(slider, { min: from, max: to, value: out.main });
  showFrame(out.main);
}

export function hideResult() {
  stopPlaying();
  shown = null;
  $('pcResult').hidden = true;
}

function showFrame(i) {
  const { out, opt, onFrame } = shown, ms = Math.round((out.solved.times[i] - out.solved.times[out.main]) * 1000);
  view.setFrame(out.solved.frames[i], opt.hand);
  $('pcFrame').value = i;
  $('pcTime').textContent = ms === 0 ? eventName(opt.mode) : `${eventName(opt.mode)} ${ms > 0 ? '+' : '−'}${Math.abs(ms)}ms`;
  onFrame(i);
}

function stopPlaying() {
  clearInterval(timer);
  timer = null;
  $('pcPlay').textContent = '동작 재생';
}

function togglePlay() {
  if (timer) { stopPlaying(); return; }
  const slider = $('pcFrame');
  $('pcPlay').textContent = '멈춤';
  timer = setInterval(() => showFrame(Number(slider.value) >= Number(slider.max) ? Number(slider.min) : Number(slider.value) + 1), PLAY_MS);
}

// 엑셀: 지표 시트 + 프레임마다의 팔 각도 시트
function saveXlsx() {
  const { out, opt } = shown, { series, values } = out.arms, { times } = out.solved, t0 = times[out.main];
  const metricRow = (value) => (m) => [m.label, value(m.key) === null ? '잴 수 없음' : Math.round(value(m.key)), m.unit, m.help];
  const metrics = [['지표', '값', '단위', '설명'], ...armMetricList(opt.mode).map(metricRow((k) => values[k])),
    ...bodyMetrics(opt.mode).map(shareOf).map(metricRow((k) => out.analysis.metrics[k] ?? null))];
  const arms = opt.mode === 'pitch' ? [['던지는 팔', series.rear]] : [['앞팔', series.lead], ['뒤팔', series.rear]];
  const columns = [['팔꿈치 °', 'elbow'], ['벌림 °', 'lift'], ['앞뒤 °', 'forward'], ['젖힘 °', 'layback'], ['손목 속도 km/h', 'speed']];
  const cell = (s, key, i) => (!s[key] || !measuredAt(s, key, i) ? null : Math.round(s[key][i] * 10) / 10);
  const frames = [['시각 ms', ...arms.flatMap(([name]) => columns.map(([c]) => `${name} ${c}`))]];
  for (let i = out.analysis.window.from; i <= out.analysis.window.to; i++) {
    frames.push([Math.round((times[i] - t0) * 1000), ...arms.flatMap(([, s]) => columns.map(([, key]) => cell(s, key, i)))]);
  }
  const name = downloadXlsx(`두대3D_${opt.mode === 'pitch' ? '투수' : '타자'}`, [['지표', metrics], ['프레임별 팔', frames]]);
  $('pcSaved').textContent = `엑셀로 저장했어요(${name}).`;
}

$('pcFrame').addEventListener('input', (e) => { stopPlaying(); showFrame(Number(e.target.value)); });
$('pcPlay').addEventListener('click', togglePlay);
$('pcXlsx').addEventListener('click', saveXlsx);
for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => view.setView(...VIEWS[button.dataset.view]));
