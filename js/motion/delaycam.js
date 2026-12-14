// 동작 분석 — 지연 거울: 카메라 장면을 몇 초 늦춰 보여 주는 계산 (순수 함수 — 화면 없이 시험한다)
//  · 장면은 작은 JPEG 로 쌓는다(720p 날 그림을 쌓으면 폰 메모리가 몇 초 만에 찬다). buffer = [{ t(초), blob }] 시각 순
//  · 폰 브라우저 카메라는 초당 30장이 한도라 회전 속도는 못 잰다(분석 화면이 알아서 비운다). 위치 · 자세 · 템포는 된다

export const DELAY = {
  choices: [2, 3, 5, 8],  // 늦추는 시간(초)
  grabS: 5,               // 「방금 장면 분석하기」로 영상으로 만드는 길이(초)
  maxShort: 720,          // 쌓는 그림의 짧은 변(px)
  quality: 0.75,          // JPEG 품질
  spareS: 1,              // 필요한 것보다 이만큼 더 쌓는다
};

// 쌓아 둘 시간(초): 늦추기와 영상 만들기 중 긴 것 + 여유
export const keepSeconds = (delay, rules = DELAY) => Math.max(delay, rules.grabS) + rules.spareS;

// 오래된 장면을 버린다 → 새 배열
export function trimBuffer(buffer, now, keepS) {
  const from = now - keepS;
  let k = 0;
  while (k < buffer.length && buffer[k].t < from) k++;
  return k ? buffer.slice(k) : buffer;
}

// want 시각에 보여 줄 장면(그 시각 이전의 마지막 장면) → 번호 | -1
export function frameAt(buffer, want) {
  let lo = 0, hi = buffer.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (buffer[mid].t <= want) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}

// 끝 시각 end 앞 seconds 초의 장면들
export const grabSpan = (buffer, end, seconds) => buffer.filter((f) => f.t > end - seconds && f.t <= end);

// 쌓인 장면으로 잰 초당 장 수(장면이 2장 미만이면 0)
export function fpsOf(frames) {
  if (frames.length < 2) return 0;
  return (frames.length - 1) / (frames[frames.length - 1].t - frames[0].t);
}

// 카메라 크기 → 쌓을 그림 크기(짧은 변 maxShort 이하 · 짝수)
export function shrinkSize(w, h, maxShort = DELAY.maxShort) {
  const k = Math.min(1, maxShort / Math.min(w, h)), even = (v) => Math.max(2, Math.round(v / 2) * 2);
  return { width: even(w * k), height: even(h * k) };
}

// 화면 위 안내: 아직 늦출 만큼 쌓이지 않았으면 남은 초
export function waitText(buffer, now, delay) {
  if (!buffer.length) return `${delay}초 뒤부터 보여요`;
  const left = delay - (now - buffer[0].t);
  return left > 0 ? `${Math.ceil(left)}초 뒤부터 보여요` : '';
}
