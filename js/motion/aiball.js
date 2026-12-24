// 동작 분석 — AI 공 찾기(베타): 야구공을 배운 모델(YOLO11)이 프레임마다 공을 찾는다. 켠 기기에서는 이것이 먼저, 못 찾으면 움직임으로 (브라우저 전용 · 계산은 순수 함수)
//  · 찾은 공은 autoball.js ballWatch 에 덩어리 대신 넘긴다 — 잇기 · 거르기 · 구속 · 발사각 계산은 그대로 쓴다. 못 이으면 여기서도 숫자를 만들지 않는다
//  · 손 둘레 640 × 640 한 칸만 본다(던진 공은 앞 · 뒤 영상에서 손 둘레 230px 안을 난다). 전체를 줄여 보면 8px 공이 4px 이 되어 놓친다
//  · 그래픽 칩(WebGPU · 16비트)이 있어야 돈다. 영상은 기기 안에서만 본다
//  · 모델은 114MB — GitHub 한 파일 한도(100MB) 때문에 둘로 나눠 두고 받아서 붙인다. 출처 · 조건은 vendor/README.md
export const SIDE = 640;
const BALL = 2;                // 모델의 종류 번호: 0 글러브 · 1 홈플레이트 · 2 야구공 · 3 투수판
const MIN_CONF = 0.15;         // 낮게 잡아 많이 찾고, 엉뚱한 것은 길 잇기가 거른다
const SAME_PX = 0.5;           // 가운데가 공 크기의 이만큼 안이면 같은 공
const WIDE_FROM = 1.3;         // 폭이 한 칸의 이만큼 안이면 두 칸이 거의 겹친다 → 한 칸만
const GREY = 114 / 255;        // 영상 밖(모델을 가르칠 때 쓴 빈칸 색)
export const DOWNLOAD_MB = 143;   // 처음 받는 양: 모델 114 + 돌리는 엔진(ORT) 29

const ORT = new URL('../../vendor/onnxruntime-web-1.31.1/', import.meta.url).href;
const PARTS = [0, 1].map((k) => new URL(`../../vendor/ball-finder/ball-v4-fp16.onnx.part${k}`, import.meta.url).href);
const CHECK_PICTURE = new URL('../../vendor/ball-finder/check-v1.png', import.meta.url).href;   // 코드로 그린 운동장 + 야구공 셋(640 × 640 · 300KB)
// 그 그림에 모델이 내는 답 [자리, 가운데 x, y, 폭, 높이, 야구공 확신] — PC 에서 잰 값. 그림이나 모델을 바꾸면 다시 잰다
//  · PC 끼리(인텔 GPU · CPU · 32비트 모델)는 0.5px · 확신 0.007 안에서 같았다
export const CHECK_ANSWERS = [[1783, 189.4, 180.0, 18.0, 17.8, 0.593], [2534, 429.3, 250.5, 24.0, 23.6, 0.758], [1187, 544.5, 110.0, 19.0, 19.2, 0.238]];
const CHECK_PX = 2, CHECK_CONF = 0.05;
export const BIG_FILES = [...PARTS, `${ORT}ort-wasm-simd-threaded.asyncify.wasm`];

// 손을 가운데 둔 한 칸의 왼쪽 위 — 영상 밖으로 나가지 않게 민다(영상이 한 칸보다 작으면 0)
export function tileAt({ x, y }, { width, height }) {
  const fit = (v, full) => Math.round(Math.max(0, Math.min(v - SIDE / 2, full - SIDE)));
  return { left: fit(x, width), top: fit(y, height) };
}

// 볼 칸들 — 앞 · 뒤 영상의 던진 공은 손 둘레 한 칸, 옆에서 찍은 공(wide: 타구 · 옆 투구)은 몇 장 만에 화면을 가로지르니 왼쪽 · 오른쪽 두 칸
export function tilesFor(hand, size, wide) {
  const one = tileAt(hand, size);
  return wide && size.width > WIDE_FROM * SIDE ? [{ ...one, left: 0 }, { ...one, left: size.width - SIDE }] : [one];
}

// 그림(ImageData) 한 칸 → 모델 입력(빨강 · 초록 · 파랑 판, 0~1)
export function inputOf({ data, width, height }, { left, top }) {
  const n = SIDE * SIDE, out = new Float32Array(3 * n).fill(GREY);
  for (let y = 0; y < Math.min(SIDE, height - top); y++) {
    for (let x = 0; x < Math.min(SIDE, width - left); x++) {
      const from = ((y + top) * width + x + left) * 4, to = y * SIDE + x;
      for (let c = 0; c < 3; c++) out[c * n + to] = data[from + c] / 255;
    }
  }
  return out;
}

// 모델 답([가운데 x · y · 폭 · 높이 · 종류별 확신] × 자리 수) → 공 [{ x, y, thick, long, conf }] (그림 전체 px) · 겹친 답은 확신이 큰 것만
export function ballsOf(answer, count, { left, top }) {
  const at = (row, i) => answer[row * count + i], found = [];
  for (let i = 0; i < count; i++) {
    const conf = at(4 + BALL, i);
    if (conf < MIN_CONF) continue;
    const w = at(2, i), h = at(3, i);
    found.push({ x: at(0, i) + left, y: at(1, i) + top, thick: Math.min(w, h), long: Math.max(w, h), conf });
  }
  return oneEach(found);
}

// 겹친 답은 확신이 큰 것만(한 칸 안에서도 · 겹친 두 칸 사이에서도)
export function oneEach(found) {
  const same = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) <= SAME_PX * Math.max(a.long, b.long);
  return [...found].sort((a, b) => b.conf - a.conf).reduce((kept, b) => (kept.some((k) => same(k, b)) ? kept : [...kept, b]), []);
}

// 자가 점검: 점검용 그림의 답이 PC 에서 잰 값과 같은가 — 정해 둔 자리의 값이 다르거나 없는 공이 보이면 이 기기의 계산은 못 믿는다
export function isRightAnswer(answer, count) {
  const near = CHECK_ANSWERS.every(([i, ...want]) => [0, 1, 2, 3, 4 + BALL].every((row, k) => Math.abs(answer[row * count + i] - want[k]) <= (k < 4 ? CHECK_PX : CHECK_CONF)));
  return near && ballsOf(answer, count, { left: 0, top: 0 }).length === CHECK_ANSWERS.length;
}

export async function checkPicture() {
  const res = await fetch(CHECK_PICTURE);
  if (!res.ok) throw new Error(`점검용 그림을 받지 못했다(${res.status})`);
  const g = new OffscreenCanvas(SIDE, SIDE).getContext('2d', { willReadFrequently: true });
  g.drawImage(await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' }), 0, 0);
  return g.getImageData(0, 0, SIDE, SIDE);
}

// 폰 · 태블릿인가 — AI 는 PC 에서만 켠다: 갤럭시 S22(Adreno)에서 오류 없이 틀린 답이 나왔다
//  · 아이패드는 맥이라고 말하고, 데스크톱 화면으로 바꾼 태블릿은 리눅스라고 말해 손가락이 기본인지도 본다
export function isHandheld({ userAgent, maxTouchPoints } = navigator, coarse = matchMedia('(pointer: coarse)').matches) {
  return coarse || /Android|iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

// 이 기기에서 돌 수 있나
export async function canFind() {
  if (isHandheld()) return false;
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  return Boolean(adapter && adapter.features.has('shader-f16'));
}

async function modelBytes() {
  const parts = await Promise.all(PARTS.map(async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`공 찾기 모델을 받지 못했다(${res.status})`);
    return res.arrayBuffer();
  }));
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

let loading = null;   // 한 번 만든 엔진(Promise) — 실패하면 잊어 다음에 다시 받는다

async function build() {
  const ort = await import(`${ORT}ort.webgpu.min.mjs`);
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = 1;   // GitHub Pages 는 여러 스레드(SharedArrayBuffer)를 못 쓴다
  const session = await ort.InferenceSession.create(await modelBytes(), { executionProviders: ['webgpu'] });
  const lookAt = async (image, corner, read = ballsOf) => {
    const input = new ort.Tensor('float32', inputOf(image, corner), [1, 3, SIDE, SIDE]);
    const { [session.outputNames[0]]: out } = await session.run({ [session.inputNames[0]]: input });
    const got = read(out.data, out.dims[2], corner);
    input.dispose();
    out.dispose();
    return got;
  };
  if (!await lookAt(await checkPicture(), { left: 0, top: 0 }, isRightAnswer)) {   // 오류 없이 틀린 답을 내는 그래픽 칩이 있다
    await session.release();
    throw Object.assign(new Error('자가 점검: 이 기기의 AI 답이 PC 와 다르다'), { wrongAnswer: true });
  }
  return async (image, corners) => {
    const all = [];
    for (const corner of corners) all.push(...await lookAt(image, corner));   // 엔진은 한 번에 하나만
    return oneEach(all);
  };
}

// 누르지 않아도 AI 를 써도 되나 = 새로 받을 큰 파일이 없나(지금 받는 중 · 이미 켜 둔 것 포함)
//  · 캐시가 지워졌거나 모델 파일이 바뀌었으면 false — 데이터 요금이 들 수 있어 버튼으로 다시 묻는다
export async function isSaved() {
  if (loading) return true;
  try { return (await Promise.all(BIG_FILES.map((url) => caches.match(url)))).every(Boolean); } catch { return false; }
}

// → (ImageData, 칸들) => 공들
export function loadFinder() {
  if (!loading) {
    loading = build();
    loading.catch(() => { loading = null; });
  }
  return loading;
}
