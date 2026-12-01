// 동작 분석 화면 — 「실험 측정(베타)」: 영상을 한 프레임씩 넘기며 찍어서 구속 · 회전수(투수), 타구 발사각 · 속도(타자)를 잰다
//  · 계산 규칙은 experiments.js 한 곳. 이 파일은 찍은 시각 · 자리를 모아 넘기고 글로 보여 주기만 한다
//  · 찍은 것은 이 화면에만 둔다(저장 · 전송 없음). 영상을 바꾸면 지운다
//  · page.js 의 state 는 읽기만 한다(분석했으면 그때 잰 fps 를 쓴다). 화면의 영상은 넘기기 · 찍기 말고는 건드리지 않는다
import { track } from './usage.js?v=1';
import { estimateFps } from './pose.js?v=10';
import { FPS_CHOICES, DEFAULT_FLIGHT_M, pitchSpeed, spinRate, launch } from './experiments.js?v=1';
import { $, el, state, node, options, setStatus } from './page.js?v=8';

// 잴 것 — steps: 찍을 차례(tap = 영상에서 공 · 끝점을 누른다, 아니면 지금 프레임 시각만 · place = 자리만 쓰고 시각은 안 쓴다), input: 같이 적을 숫자 칸
const KINDS = {
  speed: {
    mode: 'pitch', label: '구속',
    steps: [{ key: 'a', text: '공이 손을 떠난 첫 프레임' }, { key: 'b', text: '공이 포수 미트에 닿은 첫 프레임' }],
    input: { label: '공이 날아간 거리 (m)', value: DEFAULT_FLIGHT_M, step: '0.01' },
    notes: [
      '날아간 거리 = 투구 거리(정식 18.44m · 리틀 14.02m)에서 공을 놓는 곳이 투수판보다 앞선 만큼(보통 1.5m 안팎)을 뺀 값이에요.',
      '구속계는 공을 놓는 순간의 가장 빠른 속도를 재요. 여기는 날아간 동안의 평균이라 조금 낮게 나와요.',
      '투수부터 포수까지 한 화면에 들어오게 옆에서 찍어요. 프레임이 많을수록(슬로모션) 범위가 좁아져요.',
    ],
  },
  spin: {
    mode: 'pitch', label: '회전수',
    steps: [{ key: 'a', text: '실밥 모양을 정할 프레임' }, { key: 'b', text: '같은 모양이 다시 보인 프레임' }],
    input: { label: '그 사이 돈 바퀴 수', value: 1, step: '1' },
    notes: [
      '공이 크게 보이게 240fps 슬로모션으로 찍어야 잴 수 있어요. 일반 영상은 한 프레임 사이에 공이 여러 바퀴 돌아 못 재요.',
      '같은 모양이 다시 보이기 전에 실제로 몇 바퀴 돌았는지 영상에서 확인하지 못하면 틀린 값이 나올 수 있어요.',
    ],
  },
  launch: {
    mode: 'bat', label: '타구 발사각 · 속도',
    steps: [
      { key: 'p', text: '길이를 아는 것의 한쪽 끝', tap: true, place: true }, { key: 'q', text: '그 다른 쪽 끝', tap: true, place: true },
      { key: 'a', text: '맞은 직후의 공', tap: true }, { key: 'b', text: '2~5프레임 뒤의 공', tap: true },
    ],
    input: { label: '두 끝 사이 실제 길이 (cm) — 예: 선수 키, 배트 길이', value: '', step: '1' },
    notes: [
      '공이 날아가는 방향의 옆에서, 폰을 수평으로 고정해 찍어야 맞아요. 공이 카메라 쪽이나 먼 쪽으로 가면 각도도 속도도 작게 나와요.',
      '길이를 아는 것은 공과 비슷한 거리에 있는 것으로 골라요(타자 키 · 배트). 안 찍으면 발사각만 나와요.',
    ],
  },
};

// probed = fps 를 잰(재는 중인) 영상 주소 · picked = 사람이 fps 를 직접 골랐다(잰 값으로 덮지 않는다)
const exp = { kind: null, marks: {}, armed: null, probed: null, picked: false, tracked: new Set() };

const kindsFor = (mode) => Object.keys(KINDS).filter((k) => KINDS[k].mode === mode);
const kind = () => KINDS[exp.kind];
const fps = () => Number($('expFps').value);
const frameOf = (t) => Math.floor(t * fps() + 1e-6);
// 프레임 가운데 시각(경계에 서면 브라우저마다 앞 · 뒤 프레임이 갈린다)
// ponytail: 고른 fps 의 고른 간격으로 본다 — 29.97 · 가변 fps 영상은 수 초 뒤 한 프레임씩 어긋날 수 있다. 문제되면 rVFC mediaTime 으로 실제 프레임에 맞출 것
const frameCenter = (i) => (i + 0.5) / fps();
const timeText = (t) => `${frameOf(t)}번째 프레임 · ${t.toFixed(3)}초`;
const fmt = (n) => n.toLocaleString('ko-KR');

// ── 영상 fps ─────────────────────────────────────────────────
// 숨긴 영상으로 잰다(page-input.js checkOpen 과 같은 방법) — 화면의 영상을 재생 · 이동하면 보던 프레임 · 분석이 흐트러진다
async function measureFps(url) {
  const probe = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: url });
  try {
    await new Promise((resolve, reject) => {
      probe.addEventListener('loadeddata', resolve, { once: true });
      probe.addEventListener('error', reject, { once: true });
    });
    return await estimateFps(probe);
  } finally {
    probe.removeAttribute('src'); probe.load();
  }
}

// 분석했으면 그때 잰 값, 아니면 숨긴 영상으로 잰다(60 넘는 영상은 60 으로 나와서 직접 골라야 한다). 영상마다 한 번
async function probeFps() {
  const url = state.url;
  if (!url || exp.probed === url) return;
  exp.probed = url;
  try {
    const measured = state.clip ? state.clip.hz : await measureFps(url);
    if (url === state.url && !exp.picked) setFps(measured);
  } catch (err) {
    console.warn('[motion] 실험 측정: 초당 프레임을 재지 못했어요', err);
  }
}

const FPS_NOTE = '120 · 240fps 로 찍어 보통 빠르기로 재생되는 파일이면 여기서 직접 골라 주세요(자동으로는 60까지만 재요). '
  + '느리게 재생되는 슬로모션 파일이면 여기는 그대로 두고 위 「촬영 속도」에서 배수만 골라요 — 둘 다 바꾸면 두 번 계산돼요.';

function setFps(measured) {
  const pick = FPS_CHOICES.reduce((best, f) => (Math.abs(f - measured) < Math.abs(best - measured) ? f : best));
  $('expFpsNote').textContent = `자동으로 잰 값은 초당 ${Math.round(measured)}프레임이에요. ${FPS_NOTE}`;
  if ($('expFps').value !== String(pick)) { $('expFps').value = String(pick); clearMarks(); }
}

// 찍은 시각은 그때 fps 의 프레임 가운데라, fps 를 바꾸면 범위가 틀어진다 → 처음부터 다시 찍는다
function onFpsPicked() {
  exp.picked = true;
  clearMarks();
}

// ── 프레임 넘기기 · 찍기 ──────────────────────────────────────
function step(dir) {
  const v = el.video;
  if (!v.videoWidth) return;
  v.pause();
  v.currentTime = Math.max(0, Math.min(v.duration, frameCenter(frameOf(v.currentTime) + dir)));
}

function markTime(key) {
  exp.marks[key] = { t: frameCenter(frameOf(el.video.currentTime)) };
  render();
}

// 영상에서 누를 차례를 켠다(다시 누르면 끈다). 폰에서는 영상이 위로 밀려나 있으니 보이게 올린다
function arm(key) {
  el.video.pause();
  exp.armed = exp.armed === key ? null : key;
  if (exp.armed) {
    el.stage.scrollIntoView({ block: 'nearest' });
    setStatus(`영상에서 「${kind().steps.find((s) => s.key === key).text}」을(를) 눌러 주세요.`);
  }
  render();
}

// 영상 위를 누른 자리(0~1)를 지금 프레임 시각과 함께 찍는다
function onTap(e) {
  if (!exp.armed) return;
  const r = $('expMarks').getBoundingClientRect();
  const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
  exp.marks[exp.armed] = { t: frameCenter(frameOf(el.video.currentTime)), x, y };
  exp.armed = null;
  setStatus('찍었어요. 아래 「실험 측정」에서 다음 차례를 이어 가요.');
  render();
}

function clearMarks() {
  exp.marks = {};
  exp.armed = null;
  render();
}

// ── 계산 · 글 ────────────────────────────────────────────────
const inputValue = () => Number($('expInput').value);

function compute() {
  const m = exp.marks, base = { fps: fps(), slow: options().slow };
  if (!m.a || !m.b) return null;
  if (exp.kind === 'speed') return pitchSpeed({ ...base, t1: m.a.t, t2: m.b.t, distance: inputValue() });
  if (exp.kind === 'spin') return spinRate({ ...base, t1: m.a.t, t2: m.b.t, turns: inputValue() });
  const ruler = m.p && m.q ? { p: m.p, q: m.q, meters: inputValue() / 100 } : null;
  return launch({ ...base, a: m.a, b: m.b, ruler, size: { width: el.video.videoWidth, height: el.video.videoHeight } });
}

// 결과 → [본문, 덧붙일 주의들]
function resultText(r) {
  const check = '찍은 프레임 · 거리 · 촬영 속도를 다시 확인해 주세요.';
  if (exp.kind === 'speed') return [`약 ${fmt(r.kmh)} km/h (범위 ${fmt(r.low)}~${fmt(r.high)}) · ${r.frames}프레임 사이`, r.sane ? [] : [check]];
  if (exp.kind === 'spin') {
    const warn = [r.tooFast && '한 바퀴가 4프레임도 안 걸려요. 이 영상으로는 실제 회전을 놓쳤을 수 있어요.', !r.sane && check].filter(Boolean);
    return [`약 ${fmt(r.rpm)} rpm (범위 ${fmt(r.low)}~${fmt(r.high)}) · ${r.frames}프레임 사이`, warn];
  }
  const speed = r.kmh === null ? '타구 속도는 길이를 아는 두 끝과 실제 길이를 넣으면 나와요' : `타구 속도 약 ${fmt(r.kmh)} km/h`;
  return [`발사각 약 ${r.deg}° · ${speed} · ${r.frames}프레임 사이`, [!r.saneDeg && '각도가 이상해요. 공 두 개를 순서대로 찍었는지 확인해 주세요.', !r.sane && check].filter(Boolean)];
}

function renderResult() {
  const r = compute(), out = $('expResult'), m = exp.marks;
  if (!r) {
    out.textContent = m.a && m.b ? '두 프레임이 너무 가깝거나 순서가 바뀌었어요. 뒤 프레임을 2프레임 이상 뒤에서 찍어 주세요.' : '';
    return [];
  }
  const [text, warn] = resultText(r);
  out.textContent = `추정 · ${text}`;
  if (!exp.tracked.has(exp.kind)) { exp.tracked.add(exp.kind); track('motion_experiment', { kind: exp.kind }); }
  return warn;
}

// ── 그리기 ───────────────────────────────────────────────────
function renderKinds() {
  const box = $('expKinds'), list = kindsFor(options().mode);
  if (!list.includes(exp.kind)) { exp.kind = list[0]; exp.marks = {}; exp.armed = null; resetInput(); }
  box.replaceChildren(...list.map((k) => {
    const b = node('button', 'mo-btn' + (k === exp.kind ? ' primary' : ''), KINDS[k].label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(k === exp.kind));
    b.addEventListener('click', () => { exp.kind = k; clearMarks(); resetInput(); render(); });
    return b;
  }));
  $('expTitle').textContent = '· ' + list.map((k) => KINDS[k].label).join(' · ');
}

function resetInput() {
  const k = kind(), input = $('expInput');
  $('expInputLabel').textContent = k.input.label;
  input.step = k.input.step;
  input.value = String(k.input.value);
}

function stepRow(s) {
  const li = node('li'), mark = exp.marks[s.key];
  li.append(node('span', 'mo-exp-what', s.text));
  const armed = exp.armed === s.key;
  const b = node('button', 'mo-btn' + (armed ? ' primary' : ''), s.tap ? (armed ? '영상에서 누르세요 · 취소' : '영상에서 누르기') : '지금 프레임');
  b.type = 'button';
  b.addEventListener('click', () => (s.tap ? arm(s.key) : markTime(s.key)));
  li.append(b, node('span', 'mo-exp-got', !mark ? '' : s.place ? '✓ 찍음' : '✓ ' + timeText(mark.t)));
  return li;
}

// 찍은 점: 길이 기준(흰 점선) · 공(노란 선). 점은 길이 0 인 선에 둥근 끝(늘려 그려도 동그랗게)
function renderMarks() {
  const svg = $('expMarks'), m = exp.marks, parts = [];
  const pt = (p) => `x1="${p.x * 1000}" y1="${p.y * 1000}"`;
  const seg = (p, q, cls) => `<line class="${cls}" ${pt(p)} x2="${q.x * 1000}" y2="${q.y * 1000}"/>`;
  const dot = (p, cls) => `<line class="${cls} dot" ${pt(p)} x2="${p.x * 1000 + 0.01}" y2="${p.y * 1000}"/>`;   // 길이 0 은 옛 WebKit 이 안 그린다
  if (m.p && m.q) parts.push(seg(m.p, m.q, 'ruler'));
  if (m.a && m.b && m.a.x !== undefined && m.b.x !== undefined) parts.push(seg(m.a, m.b, 'ball'));
  for (const [key, cls] of [['p', 'ruler'], ['q', 'ruler'], ['a', 'ball'], ['b', 'ball']]) if (m[key] && m[key].x !== undefined) parts.push(dot(m[key], cls));
  const open = $('expBox').open;
  svg.innerHTML = open ? parts.join('') : '';
  svg.classList.toggle('on', !!exp.armed && open);   // 닫힌 상자의 보이지 않는 층이 영상 누르기(선수 고르기)를 막지 않게
}

// 찍을 차례 버튼까지 다시 그린다(찍은 것 · 차례 · 잴 것이 바뀔 때)
function render() {
  if (!exp.kind) return;
  $('expSteps').replaceChildren(...kind().steps.map(stepRow));
  renderLive();
}

// 시각 · 결과 · 점만(프레임을 넘길 때 · 숫자를 고칠 때) — 버튼은 그대로 둬야 넘기자마자 누른 손가락이 헛돌지 않는다
function renderLive() {
  if (!exp.kind) return;
  const k = kind(), hasVideo = !!el.video.videoWidth;
  $('expTime').textContent = hasVideo ? timeText(el.video.currentTime) : '영상이 있어야 잴 수 있어요';
  const warn = hasVideo ? renderResult() : [];
  $('expNotes').replaceChildren(...[...warn.map((w) => node('li', 'warn', w)), ...k.notes.map((n) => node('li', '', n))]);
  renderMarks();
}

// 새 영상(저장 기록 열기 포함 — 동작 칸이 이벤트 없이 바뀐다): 찍은 것 · 잰 fps 를 잊는다
function onNewVideo() {
  exp.probed = null;
  exp.picked = false;
  $('expFps').value = '30';   // 재기 전 기본(가장 흔한 폰 영상)
  $('expFpsNote').textContent = '';
  renderKinds();
  clearMarks();
  if ($('expBox').open) probeFps();
}

function onToggle() {
  if ($('expBox').open) probeFps(); else exp.armed = null;
  render();
}

export function startExperiments() {
  renderKinds();
  resetInput();
  $('expBox').addEventListener('toggle', onToggle);
  $('expPrev').addEventListener('click', () => step(-1));
  $('expNext').addEventListener('click', () => step(1));
  $('expFps').replaceChildren(...FPS_CHOICES.map((f) => { const o = node('option', '', `${f}fps`); o.value = String(f); return o; }));
  $('expFps').value = '30';
  $('expFps').addEventListener('change', onFpsPicked);
  $('expInput').addEventListener('input', renderLive);
  $('expClear').addEventListener('click', clearMarks);
  $('expMarks').addEventListener('pointerup', onTap);
  el.setup.addEventListener('change', () => { renderKinds(); render(); });
  el.video.addEventListener('loadedmetadata', onNewVideo);
  el.video.addEventListener('seeked', () => { if ($('expBox').open) renderLive(); });
  render();
}
