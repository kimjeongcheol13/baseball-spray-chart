// 동작 분석 화면 — 진단 정보: 영상 열기 · 분석 한 번에 무슨 일이 있었는지 모아 두고, 실패하면 「진단 정보 복사」로 글로 넘긴다
//  · 계산은 하지 않는다. 각 단계가 diagVideo · diagNote 로 적기만 한다(콘솔에도 같은 내용을 남긴다)
//  · 영상 정보(diagVideo)는 다른 영상을 열 때까지 남고, 분석 기록(diagNote)은 「분석 시작」마다 새로 쓴다
//  · 개인정보는 넣지 않는다: 파일 이름(선수 이름이 들어가기 쉽다) 대신 확장자 · 형식 · 크기만 적는다
const LOG = '[motion][진단]';
const COPY_LABEL = '진단 정보 복사';
const LABEL_BACK_MS = 2000;

const video = new Map();   // 단계 → 값(다른 영상을 열 때까지)
let run = [];              // 이번 분석에 일어난 일(차례대로)
let runStart = performance.now();

// ── 적기 ───────────────────────────────────────────────────────
// 영상을 내렸다 — 앞 영상 · 앞 분석의 기록을 지운다
export function diagClear() {
  video.clear();
  run = [];
}

// 새 영상을 올렸다 · ref = page.js fileRef 모양 { blob, name, size }
export function diagNewVideo(ref) {
  diagClear();
  diagVideo('file', { type: ref.blob.type || '(없음)', ext: extOf(ref.name), mb: ref.size / 1e6 });
}

// 영상에 딸린 정보(같은 단계는 새 값으로 바꾼다 — 분석할 때마다 다시 재도 한 줄만 남는다)
export function diagVideo(stage, data) {
  video.set(stage, tidy(data));
  console.info(LOG, stage, data);
}

// 「분석 시작」 — 이번 분석의 기록을 새로 쓴다
export function diagNewRun(data) {
  run = [];
  runStart = performance.now();
  diagNote('start', data);
}

export function diagNote(stage, data) {
  run.push(tidy({ stage, s: secondsIn(), ...data }));
  console.info(LOG, stage, data);
}

// 실패 — 에러 전문(이름 · 메시지 · 호출 위치)을 남긴다
export function diagError(stage, err, data = {}) {
  run.push(tidy({ stage, s: secondsIn(), ...data, error: errorText(err), stack: (err && err.stack) || '' }));
  console.error(LOG, stage, data, err);
}

const extOf = (name = '') => (/\.([a-z0-9]{1,5})$/i.exec(name) || [])[1] || '(없음)';
const secondsIn = () => (performance.now() - runStart) / 1000;
const errorText = (err) => (err && err.message ? `${err.name || 'Error'}: ${err.message}` : String(err));
const round = (v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v);
const tidy = (data) => Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined).map(([k, v]) => [k, round(v)]));

// ── 글로 만들기 ─────────────────────────────────────────────────
export function diagText() {
  return [
    `SprayLab Motion 진단 정보 · ${new Date().toISOString()}`,
    `브라우저: ${navigator.userAgent}`,
    '',
    '[영상]',
    ...[...video].map(([stage, data]) => lineOf(stage, data)),
    '',
    '[이번 분석]',
    passSummary(),
    ...run.map(({ stage, ...data }) => lineOf(stage, data)),
  ].join('\n');
}

const lineOf = (stage, data) => `${stage}: ${Object.entries(data).map(([k, v]) => `${k}=${v}`).join(' · ')}`;

// 읽기 횟수: 엔진으로 구간을 한 번 훑을 때마다 pass 한 줄(pose.js) — 처음 읽기 + 다시 읽기
function passSummary() {
  const passes = run.filter((e) => e.stage === 'pass');
  const by = (how) => passes.filter((e) => e.how === how).length;
  return `읽기 ${passes.length}번 (차례대로 풀기 ${by('decode')} · 옮겨 읽기 ${by('seek')})`;
}

// ── 버튼 ───────────────────────────────────────────────────────
// data-diag-copy 가 붙은 버튼을 누르면 진단 정보를 클립보드에 넣는다
export function startDiag() {
  for (const btn of document.querySelectorAll('[data-diag-copy]')) btn.addEventListener('click', () => copyDiag(btn));
}

export function showDiag(id, on) {
  const btn = document.getElementById(id);
  if (btn) btn.hidden = !on;
}

async function copyDiag(btn) {
  btn.textContent = (await copyText(diagText())) ? '복사했어요' : '복사하지 못했어요';
  setTimeout(() => { btn.textContent = COPY_LABEL; }, LABEL_BACK_MS);
}

// 클립보드 권한이 없는 브라우저(오래된 사파리 · http)는 글 칸을 골라 복사한다
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}
