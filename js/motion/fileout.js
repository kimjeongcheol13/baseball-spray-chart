// 동작 분석 — 만든 파일(영상 · 그림)을 내려받고, 폰이면 카톡 등으로 바로 보낼 수 있게 한다
//  · 공유 창(navigator.share)은 사용자가 막 누른 직후에만 열린다. 영상은 만드는 데 몇 초 걸리므로
//    다 만든 뒤에는 내려받기만 하고, 「보내기」 단추를 따로 보여 주어 한 번 더 누르게 한다

export function download(blob, name) {
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// 공유할 파일. 녹화 형식 뒤의 코덱 표시(';codecs=vp9')는 뺀다 — 안드로이드 크롬은 그대로 두면
// canShare 는 true 인데 share 에서 NotAllowedError 를 낸다(갤럭시 S22 에서 확인)
export const shareFile = (blob, name) => new File([blob], name, { type: (blob.type || '').split(';')[0] });

// 이 기기에서 파일을 공유 창으로 보낼 수 있나
export function canSend(blob, name, nav = navigator) {
  if (!nav.canShare) return false;
  try { return nav.canShare({ files: [shareFile(blob, name)] }); } catch { return false; }
}

// 공유 창을 연다(사용자가 누른 단추에서 불러야 한다). 사용자가 닫으면 조용히 끝낸다
export async function send(blob, name) {
  try { await navigator.share({ files: [shareFile(blob, name)] }); }
  catch (e) { if (e.name !== 'AbortError') throw e; }
}

const two = (n) => String(n).padStart(2, '0');
// 파일 이름: spraylab-<무엇>-20261214-153045.<확장자>
export function stampName(what, ext, date = new Date()) {
  const day = `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}`;
  return `spraylab-${what}-${day}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}.${ext}`;
}

// 보낼 영상 형식: 아이폰 · 카톡에서도 열리게 H.264 MP4 를 먼저 쓰고, 안 되는 브라우저면 fallback(WebM 등)
const SHARE_MIME = ['video/mp4;codecs=avc1', 'video/mp4'];
export const shareMime = (isSupported, fallback) => SHARE_MIME.find((m) => isSupported(m)) || fallback(isSupported);

// 녹화 형식 → 확장자
export const extOf = (mime) => ((mime || '').startsWith('video/mp4') ? 'mp4' : 'webm');
