// 동작 분석 — WebM 파일(화면 녹화 등)의 초당 장수를 파일에 적힌 프레임 시각으로 읽는다(순수 계산)
//  · mp4 는 decode.js 가 읽는다. WebM 은 초당 장수가 안 적힌 파일이 많아(크롬 화면 녹화) 프레임마다 적힌 시각의 간격으로 안다
import { fpsFromMediaTimes } from './signal.js?v=7';

export const isWebm = (bytes) => [0x1a, 0x45, 0xdf, 0xa3].every((x, i) => bytes[i] === x);

const MIN_FRAMES = 10;   // 프레임이 이보다 적으면 초당 장수를 말할 수 없다(mp4 와 같은 기준 — decode.js fileFps)
const MAX_FRAMES = 600;  // 이만큼만 본다(긴 녹화에서 화면이 굳지 않게)
const SCREEN_FPS = 60;   // 화면 녹화의 가장 빠른 초당 장수(capture.js)
// 안으로 들어가 읽는 상자(나머지는 크기만큼 건너뛴다)
const INSIDE = new Set([0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0x1f43b675, 0xa0]);   // Segment · Info · Tracks · TrackEntry · Cluster · BlockGroup
const ID = { scale: 0x2ad7b1, trackNumber: 0xd7, trackType: 0x83, clusterTime: 0xe7, block: 0xa1, simpleBlock: 0xa3 };
const VIDEO = 1;

// 길이가 1~8바이트인 수 하나 → { value, next } | null(파일이 여기서 끊겼다). keepMark = 이름(ID)은 길이 표시까지 값이다
//  · 값의 비트가 모두 1 이면 「크기를 모른다」(녹화 중에 쓴 파일)
function readNumber(bytes, at, keepMark = false) {
  const first = bytes[at], length = Math.clz32(first) - 23;
  if (!first || at + length > bytes.length) return null;
  const mask = 0xff >> length, own = first & mask;
  let value = keepMark ? first : own, unknown = own === mask;
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[at + i];
    unknown = unknown && bytes[at + i] === 0xff;
  }
  return { value: unknown && !keepMark ? Infinity : value, next: at + length };
}

const uint = (bytes, from, to) => bytes.subarray(from, to).reduce((sum, x) => sum * 256 + x, 0);

// 파일 앞부분 bytes 의 영상 프레임 시각들(초, 오름차순)
export function webmTimes(bytes) {
  const times = [];
  let scale = 1e6, cluster = 0, track = {}, video = null;   // scale = 시각 1 이 몇 나노초인가
  for (let at = 0; at < bytes.length;) {
    const id = readNumber(bytes, at, true), size = id && readNumber(bytes, id.next);
    if (!size) break;
    const from = size.next, to = from + size.value;
    if (id.value === 0xae) track = {};
    if (INSIDE.has(id.value)) { at = from; continue; }
    if (to > bytes.length) break;   // 읽어 온 앞부분이 여기서 끝난다
    if (id.value === ID.scale) scale = uint(bytes, from, to);
    if (id.value === ID.clusterTime) cluster = uint(bytes, from, to);
    if (id.value === ID.trackNumber) track.number = uint(bytes, from, to);
    if (id.value === ID.trackType) track.type = uint(bytes, from, to);
    if (video === null && track.type === VIDEO && track.number) video = track.number;
    if (id.value === ID.block || id.value === ID.simpleBlock) {
      const owner = readNumber(bytes, from);
      const shift = ((bytes[owner.next] << 8 | bytes[owner.next + 1]) << 16) >> 16;   // 묶음 시각에서 얼마나 뒤인가(음수도 있다)
      if (owner.value === video) times.push((cluster + shift) * scale / 1e9);
    }
    at = to;
  }
  return times.sort((a, b) => a - b);
}

// 초당 장수 | null(못 읽음)
//  · 화면 녹화는 프레임 간격이 흔들려, 짧은 간격만 보면 60 이 75 로 나온다 → 60 을 넘는다는 값은 간격의 가운데 값도 그럴 때만 믿는다
export function webmFps(bytes) {
  const times = webmTimes(bytes).slice(0, MAX_FRAMES);
  if (times.length < MIN_FRAMES) return null;
  const fps = fpsFromMediaTimes(times), gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
  return fps > SCREEN_FPS && 1 / gaps[gaps.length >> 1] < SCREEN_FPS * 1.1 ? SCREEN_FPS : fps;
}
