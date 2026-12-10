// 동작 분석 — AI 훈련 코치: 기기 안에서 도는 작은 언어 모델(web-llm · WebGPU)
//  · 네트워크는 모델 파일 내려받기(Hugging Face · GitHub · jsDelivr 공개 CDN)에만 쓴다. 질문 · 숫자 · 답은 기기 밖으로 나가지 않는다
//  · WebGPU 가 없거나 불러오다 실패하면 null 을 돌려주고, 화면은 「AI 없이」(규칙 결과)로 간다
const WEBLLM = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.88/+esm';   // coach-worker.js 와 같은 판을 쓴다
// web-llm 0.2.88 prebuiltAppConfig 에 있는 모델(low_resource_required · GPU 메모리 약 1.6GB). 한국어 · JSON 출력이 된다
//  · 내려받는 크기 = Hugging Face ndarray-cache.json 합계 869MB + 실행 파일 · 토크나이저 약 10MB (2026-11-28 확인)
//  · 더 작은 Qwen2.5-0.5B(285MB)는 실제로 돌려 보니 한국어 요약이 말이 안 돼(「보통의 악당이야말로…」) 쓰지 않는다
//  · bindMB = web-llm 이 GPU 에 요청하는 한 버퍼 묶음 크기(maxStorageBufferBindingSize 1024MB). 한도가 이보다 작으면 web-llm 이
//    작은 값으로 낮춰 불러온다 — 2026-12-10 갤럭시 S22(한도 128MB)에서는 880MB 를 다 받은 뒤 GPU 장치 손실로 실패했다
//    ponytail: 실제로 필요한 최소 크기는 1024MB 보다 작을 수 있다 — 128MB 와 1024MB 사이 기기가 나오면 그 기기에서 재 보고 낮출 것
export const MODEL = { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', mb: 880, bindMB: 1024 };

let lib = null, engine = null;
const load = async () => (lib ||= await import(WEBLLM));

// 기기 판정 → { ok, code, text } — AI 를 못 돌리면 왜 못 돌리는지(「과정 보기」 · 기기 점검 · 검증 기록에 남긴다)
//  · adapter 를 받아 보고, 소프트웨어 대체(fallback) adapter 와 16비트 셰이더(shader-f16)가 없는 GPU 는 뺀다(q4f16 모델이 돌지 않거나 너무 느리다)
//  · 버퍼 한도(maxStorageBufferBindingSize)가 MODEL.bindMB 보다 작은 GPU 도 뺀다 — 받기 전에 걸러 880MB 를 헛받지 않게
//  · WebGPU 는 https(또는 localhost)에서만 열린다
export const GPU_TEXT = {
  insecure: 'https 주소가 아니에요',
  no_webgpu: '브라우저에 WebGPU 가 없어요',
  no_adapter: 'GPU 를 찾지 못했어요',
  fallback: '소프트웨어 GPU 라 AI 를 돌리기엔 너무 느려요',
  no_f16: 'GPU 가 16비트 연산(shader-f16)을 지원하지 않아요',
  small_buffer: 'GPU 가 한 번에 다룰 수 있는 메모리가 작아요(폰 GPU 에서 흔해요)',
  ok: 'AI 를 돌릴 수 있어요',
};
async function gpuCode() {
  if (!globalThis.isSecureContext) return 'insecure';
  if (!navigator.gpu) return 'no_webgpu';
  let a = null;
  try { a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch (e) { a = null; }   // web-llm 이 모델을 돌릴 때 고르는 GPU 와 같게
  return adapterCode(a);
}
// adapter 한 개 판정 — 받아 둔 adapter(또는 시험용 가짜)를 넣는다
export function adapterCode(a) {
  if (!a) return 'no_adapter';
  if (a.isFallbackAdapter || (a.info && a.info.isFallbackAdapter)) return 'fallback';
  if (!a.features.has('shader-f16')) return 'no_f16';
  return a.limits.maxStorageBufferBindingSize >= MODEL.bindMB * 2 ** 20 ? 'ok' : 'small_buffer';
}
export async function gpuStatus() {
  const code = await gpuCode();
  return { ok: code === 'ok', code, text: GPU_TEXT[code] };
}
export const gpuReady = async () => (await gpuStatus()).ok;

// 모델을 이미 받아 뒀나(받아 뒀으면 동의 창 없이 바로 쓴다). web-llm 이 쓰는 Cache Storage 를 직접 본다 —
// 동의하기 전에는 web-llm 라이브러리도 받지 않으려고
export async function modelCached() {
  try {
    if (!(await caches.has('webllm/model'))) return false;
    return (await (await caches.open('webllm/model')).keys()).some((r) => r.url.includes(MODEL.id));
  } catch (e) { return false; }
}

// 불러오는 동안 남겨 두는 표시 — 메모리가 모자라 탭이 죽으면 지워지지 않고 남아, 다음에 열었을 때 기기 점검이 알려 준다
export const LOAD_MARK = 'sl_motion_ai_load';
const mark = (on) => { try { if (on) localStorage.setItem(LOAD_MARK, new Date().toISOString()); else localStorage.removeItem(LOAD_MARK); } catch (e) { /* 저장소를 못 쓰면 표시 없이 */ } };
export const loadCrashed = () => { try { return !!localStorage.getItem(LOAD_MARK); } catch (e) { return false; } };

// 모델을 불러온다 · onProgress(0~1, 글자) → 엔진 | null(실패)
//  · 불러오는 중에 또 부르면 같은 불러오기를 기다린다 — 둘이 따로 불러오면 GPU 메모리를 두 배(약 3.2GB) 써서 폰 탭이 죽는다
let loading = null;
export function loadModel(onProgress) {
  if (engine) return Promise.resolve(engine);
  return (loading ||= startLoad(onProgress).finally(() => { loading = null; }));
}
async function startLoad(onProgress) {
  mark(true);
  try {
    const w = await load();
    engine = await w.CreateWebWorkerMLCEngine(new Worker(new URL('./coach-worker.js?v=1', import.meta.url), { type: 'module' }), MODEL.id,
      { initProgressCallback: (p) => onProgress(p.progress, p.text) });
    return engine;
  } catch (e) {
    console.warn('[motion] AI 모델을 불러오지 못했어요', e);
    engine = null;
    return null;
  } finally {
    mark(false);
  }
}

// 기기 점검(검증 모드)에 쓰는 가상 타격 기록 — 지난 기록 + 이번 기록, 이름 · 영상 없음
//  · 골반 · 몸통 회전 피크와 최대 분리각이 지난 기록보다 낮아져 훈련 카드 후보가 3장 나온다(시험이 본다)
const sampleMetric = (key, label, unit, value, uncertainty, phase = null) => ({ key, label, value, unit, uncertainty, phase, ref_range: null, ref_source: null });
const sampleSession = (id, at, [pelvis, trunk, separation]) => ({
  session_id: id, recorded_at: at, motion_type: 'batting', hand: 'R', quality: 'mid', video: { fps: 120, view: null },
  phases: [{ name: 'foot_strike', time_s: 1 }, { name: 'contact', time_s: 1.3 }, { name: 'pelvis_peak', time_s: 1.1 }, { name: 'trunk_peak', time_s: 1.15 }, { name: 'hand_peak', time_s: 1.25 }],
  metrics: [
    sampleMetric('pelvis_peak_velocity', '골반 회전 피크', 'deg/s', pelvis, 10),
    sampleMetric('trunk_peak_velocity', '몸통 회전 피크', 'deg/s', trunk, 10),
    sampleMetric('max_hip_shoulder_separation', '최대 분리각', 'deg', separation, 2),
    sampleMetric('stride_length', '스트라이드 폭', 'pct_leg_length', 110, 3),
    sampleMetric('lead_knee_angle', '임팩트 앞무릎', 'deg', 160, 3, 'contact'),
    sampleMetric('trunk_tilt', '임팩트 몸통 기울기', 'deg', 20, 2, 'contact'),
    sampleMetric('head_displacement', '머리 이동', 'pct_leg_length', 8, 1),
    sampleMetric('contact_point_forward', '컨택 앞 거리', 'pct_leg_length', 15, 2, 'contact'),
    sampleMetric('contact_point_height', '컨택 높이', 'pct_leg_length', 90, 3, 'contact'),
    sampleMetric('pelvis_to_trunk_peak_gap', '골반 → 몸통 피크 간격', 'ms', 50, null),
  ],
  sequence: { order: ['pelvis', 'trunk', 'hand'], estimated: true },
});
export const DEVICE_SAMPLE = {
  player: { id: 'sample' },
  sessions: [sampleSession('sample-0', '2026-11-01T01:00:00.000Z', [600, 1000, 40]), sampleSession('sample-1', '2026-11-08T01:00:00.000Z', [500, 880, 30])],
};

// coach.js runCoach 가 부르는 llm(messages, schema) → 글자
export async function ask(messages, schema) {
  const r = await engine.chat.completions.create({ messages, temperature: 0.2, max_tokens: 320, response_format: { type: 'json_object', schema: JSON.stringify(schema) } });
  return r.choices[0].message.content;
}
