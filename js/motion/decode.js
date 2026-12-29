// 동작 분석 — 영상을 앞에서부터 차례대로 풀어 정해진 시각의 프레임을 꺼낸다(WebCodecs · 브라우저 전용)
//  · 왜: 위치를 옮겨 한 장씩 읽으면(pose.js seekTo) 브라우저가 칸마다 앞 키프레임부터 다시 푼다.
//    인터넷에서 받은 중계 영상(키프레임 5.5초 간격, 720p 60fps)은 3초 구간에 31~43초 걸렸고
//    그중 20~29초가 옮기기였다(2026-12-02 측정)
//  · 화면의 영상 요소가 그 시각에 보여 주는 프레임(시각 t 이하에서 가장 늦게 시작하는 프레임)을 똑같이 고른다
//  · 보통 mp4 와 조각난 mp4(유튜브 등에서 받은 영상: 프레임 위치표가 조각마다 있다)를 읽는다
//  · 못 쓰는 경우는 false → 옮겨 읽기로 돌아간다:
//    WebCodecs 없음 · mp4 가 아님 · 돌려 찍은 영상인데 브라우저가 돌려 풀기를 모름 · 뒤집거나 늘린 영상 · 크기가 다름 · 못 푸는 코덱 ·
//    읽을 데이터가 너무 큼
//  · 12-02 확인: 영상 5개(보통 1 · 조각난 4) 3초 구간에서 옮겨 읽은 프레임과 픽셀까지 같았고,
//    선수 네모 있음 · 없음 모두 관절 좌표가 같았다
//  · mp4 상자 읽기는 mp4box.js(BSD-3-Clause). 쓸 때만 받는다. 버전은 고정한다
import { diagNote, diagVideo } from './diaglog.js?v=1';
import { flips, gpuLost, untilVisible } from './pause.js?v=2';
import { isWebm, webmFps } from './webmfps.js?v=1';

// 저장소 vendor/ 에 넣은 mp4box.js(BSD-3-Clause) — 같은 사이트에서 받는다(vendor/README.md)
const MP4BOX = new URL('../../vendor/mp4box-2.4.1/mp4box.all.mjs', import.meta.url).href;
// mp4box.all.mjs 가 부르는 파일들(vendor/ 를 새 판으로 바꾸면 같이 바꾼다 — tests/motion-fps-sure.test.js 가 견준다)
export const MP4BOX_PARTS = ['styp-9TIZZDLN.mjs', 'rolldown-runtime-w6R9maHv.mjs'];
// 풀기는 이 안에 못 받으면(인터넷 없음 등) 옮겨 읽기로
const LIB_TIMEOUT_MS = 10000;
// 받기: 한 번에 이만큼 기다려 보고, 안 오면 앞의 것도 계속 받으면서 새로 한 번 더 받아 본다
const LIB_TRIES = 3;
const LIB_TRY_MS = 20000;
const LIB_PAUSE_MS = 1000;
// 엔진이 따라올 때까지 디코더에 미리 넣어 두는 조각 수
const FEED_AHEAD = 6;
// 아직 엔진에 안 넣은 풀린 프레임을 이만큼까지만 들고 있는다(프레임을 오래 쥐면 디코더가 멈춘다)
const HOLD_MAX = 3;
// 디코더가 이만큼 아무것도 안 내놓으면 멈춘 것으로 본다
const STALL_MS = 4000;
// 한 번 읽는 동안 디코더를 이만큼까지 써 본다(처음 1 + 새로 3). 새 디코더는 멈춘 칸부터 이어서 푼다
const DECODER_TRIES = 4;
const RETRY_PAUSE_MS = 500;   // 오류는 바로 나므로 잠깐 쉬었다가 새로 만든다(멈춘 것은 이미 STALL_MS 기다렸다)
// 잇달아 이만큼 실패한 파일만 포기한다 — 기기가 잠깐 바빠 한 번 멈춘 것으로 포기하면 남은 영상을 모두 재생하며 읽게 되고,
//  그러다 20초 구간이 통째로 빠져 투구를 놓쳤다(v2 107.7초, 2026-12-07)
const GIVE_UP_AFTER = 4;
// 한 번에 읽을 영상 데이터 상한(키프레임이 아주 드문 큰 파일에서 메모리가 터지지 않게)
const MAX_SPAN_BYTES = 200 * 1024 * 1024;
const IDENTITY = [65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000];
// 폰을 세워 찍으면 그림은 누운 채 저장되고 「돌려서 보여라」만 행렬로 적힌다. 적힌 a, b, c, d → 시계 방향으로 돌릴 각도
const TURNS = { '0,1,-1,0': 90, '-1,0,0,-1': 180, '0,-1,1,0': 270 };

const withTimeout = (promise, ms, why) => Promise.race([
  promise,
  new Promise((_, no) => setTimeout(() => no(new Error(why)), ms)),
]);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// mp4box.js 를 못 받았다 — 영상은 멀쩡할 수 있으니 「못 읽는 영상」과 가른다(pose.js estimateFps)
export class LibError extends Error {}

// 새 디코더로도 멈춘다 → 옮겨 읽지 않고 멈춘다. message 를 그대로 화면에 보여 준다
//  · 옮겨 읽으면 바로 옆 그림이 들어가 같은 영상의 숫자가 알림 없이 달라졌다(240fps 투구 몸통 1136 → 1395°/s, 2026-12-24 · #577)
const STALL_TEXT = '영상을 푸는 장치가 멈춰서 끝까지 읽지 못했어요. 틀린 숫자가 나올 수 있어 여기서 멈췄어요. 다른 앱이나 탭을 닫고 다시 눌러 주세요.';
export class StallError extends Error {
  constructor() { super(STALL_TEXT); }
}

// 파일을 fetch 로 다 받은 뒤에 부른다: import 는 한 번 실패하면 새로고침 전까지 다시 안 받는 브라우저가 있다
async function importLib() {
  const urls = [MP4BOX, ...MP4BOX_PARTS.map((name) => new URL(name, MP4BOX).href)];
  await Promise.all(urls.map(async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    await res.arrayBuffer();
  }));
  return import(MP4BOX);
}

async function tryLib() {
  const tries = [];
  while (tries.length < LIB_TRIES) {
    if (tries.length) await sleep(LIB_PAUSE_MS);
    tries.push(importLib());
    try {
      return await withTimeout(Promise.any(tries), LIB_TRY_MS, '시간 초과');
    } catch (e) {
      const last = e.errors ? e.errors[e.errors.length - 1] : e;
      diagVideo('mp4box', { failed: tries.length, error: last.message });
    }
  }
  throw new LibError('mp4box.js 를 못 받았다');
}
let lib = null;
const loadLib = () => (lib ||= tryLib().catch((e) => { lib = null; throw e; }));
// 화면을 열 때 미리 받아 둔다(app.js · page-pc.js) — 영상을 고르기 전에 받아 두면 인터넷이 느려도 초당 장수를 읽는다
export const warmLib = () => { loadLib().catch((e) => console.warn('[motion] mp4box 를 미리 못 받았다 — 쓸 때 다시 받는다', e)); };

// ── 순수 계산(테스트 가능) ─────────────────────────────────────
// 맨 위 상자 머리 하나: bytes = 상자 시작부터 16바이트 → { type, size }(size 0 = 파일 끝까지)
export function boxHeader(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const type = String.fromCharCode(...bytes.subarray(4, 8));
  const small = v.getUint32(0);
  const size = small === 1 ? Number(v.getBigUint64(8)) : small;
  return { type, size };
}

// 프레임마다 화면에 나오기 시작하는 시각(초): 편집 목록(edts)의 앞 빈칸 · 잘라 낸 앞부분을 반영한다
export function presentTimes(samples, { timescale, movieTimescale, edits = [] }) {
  let shift = 0, mediaStart = 0;
  for (const e of edits) {
    if (e.media_time === -1) { shift += e.segment_duration / movieTimescale; continue; }
    mediaStart = e.media_time / timescale;
    break;
  }
  return samples.map((s) => s.cts / timescale - mediaStart + shift);
}

// 시각마다 그때 화면에 나오는 프레임의 번호: t 이하에서 가장 늦게 시작하는 프레임, 없으면 가장 먼저 나오는 프레임
export function framesAt(times, starts) {
  const order = starts.map((_, i) => i).sort((a, b) => starts[a] - starts[b]);
  let j = 0;
  return times.map((t) => {
    while (j + 1 < order.length && starts[order[j + 1]] <= t + 1e-6) j++;
    return order[j];
  });
}

// 풀어야 할 범위(풀기 순서 번호): 필요한 프레임 중 가장 앞의 것 이전 키프레임부터 가장 뒤의 것까지
//  · 열린 GOP: 고른 프레임이 그 키프레임보다 먼저 화면에 나오면 앞 GOP 를 참조하므로 앞 키프레임부터 푼다
export function decodeSpan(picks, isSync, starts) {
  let first = Infinity, last = -1, earliest = Infinity;
  for (const p of picks) {
    first = Math.min(first, p);
    last = Math.max(last, p);
    earliest = Math.min(earliest, starts[p]);
  }
  const syncAtOrBefore = (i) => { while (i > 0 && !isSync[i]) i--; return i; };
  first = syncAtOrBefore(first);
  while (first > 0 && starts[first] > earliest) first = syncAtOrBefore(first - 1);
  return { first, last };
}

// 상자 안의 하위 상자들 → [{ type, body(내용 시작), end }]
function children(bytes, from, to) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = [];
  for (let at = from; at + 8 <= to;) {
    let size = v.getUint32(at), body = at + 8;
    if (size === 1) { size = Number(v.getBigUint64(at + 8)); body += 8; }
    if (size === 0) size = to - at;
    if (size < 8) break;
    out.push({ type: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), body, end: at + size });
    at += size;
  }
  return out;
}

// 조각(moof) 하나에서 한 트랙의 프레임들
//  → { samples: [{ offset, size, dts, cts, duration, is_sync }], dts(다음 조각이 이어 갈 시각) }
//  · 유튜브 등에서 받은 영상은 프레임 위치표가 moov 가 아니라 조각마다 있다(tfhd · tfdt · trun)
//  · bytes = moof 상자 전체, moofStart = 파일 안 moof 위치, trex = 트랙 기본값
//  · dts = 앞 조각에서 이어 온 시각(tfdt 가 있으면 그것)
export function fragmentSamples(bytes, moofStart, trackId, trex, dts = 0) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), samples = [];
  const moof = children(bytes, 0, bytes.length)[0];
  const trafs = children(bytes, moof.body, moof.end).filter((b) => b.type === 'traf');
  for (const [n, traf] of trafs.entries()) {
    const boxes = children(bytes, traf.body, traf.end), tfhd = boxes.find((b) => b.type === 'tfhd');
    if (!tfhd || v.getUint32(tfhd.body + 4) !== trackId) continue;
    // 기준 위치가 없고 moof 기준도 아니면 앞 traf 데이터 끝이 기준이다
    //  — 드물어서 읽지 않고 던진다(옮겨 읽기로)
    if (n > 0 && !(v.getUint32(tfhd.body) & 0x20001)) throw new Error('조각의 데이터 기준 위치를 모른다');
    const def = trackDefaults(v, tfhd, moofStart, trex), tfdt = boxes.find((b) => b.type === 'tfdt');
    if (tfdt) dts = readTfdt(v, tfdt);
    let cursor = def.base;
    for (const trun of boxes.filter((b) => b.type === 'trun')) {
      ({ cursor, dts } = readTrun(v, trun, def, cursor, dts, samples));
    }
  }
  return { samples, dts };
}

// tfdt: 이 조각 첫 프레임의 풀기 시각(버전 1 이면 64비트)
const readTfdt = (v, tfdt) => (v.getUint8(tfdt.body) === 1
  ? Number(v.getBigUint64(tfdt.body + 4))
  : v.getUint32(tfdt.body + 4));

// tfhd: 데이터 기준 위치 · 프레임 기본 길이 · 크기 · 성질(없으면 trex 값)
function trackDefaults(v, tfhd, moofStart, trex) {
  const flags = v.getUint32(tfhd.body) & 0xffffff;
  let p = tfhd.body + 8, base = moofStart;
  if (flags & 0x1) { base = Number(v.getBigUint64(p)); p += 8; }
  if (flags & 0x2) p += 4;
  const take = (bit, fallback) => {
    if (!(flags & bit)) return fallback;
    const x = v.getUint32(p);
    p += 4;
    return x;
  };
  const duration = take(0x8, trex.default_sample_duration);
  const size = take(0x10, trex.default_sample_size);
  return { base, duration, size, flags: take(0x20, trex.default_sample_flags) };
}

// trun 하나의 프레임들을 samples 에 더한다 → 다음 프레임의 데이터 위치 · 시각
function readTrun(v, trun, def, cursor, dts, samples) {
  const version = v.getUint8(trun.body), flags = v.getUint32(trun.body) & 0xffffff;
  const count = v.getUint32(trun.body + 4);
  let p = trun.body + 8, firstFlags = null;
  const take = (bit, fallback, signed = false) => {
    if (!(flags & bit)) return fallback;
    const x = signed ? v.getInt32(p) : v.getUint32(p);
    p += 4;
    return x;
  };
  if (flags & 0x1) cursor = def.base + take(0x1, 0, true);
  firstFlags = take(0x4, null);
  for (let i = 0; i < count; i++) {
    const duration = take(0x100, def.duration), size = take(0x200, def.size);
    const own = take(0x400, def.flags), shift = take(0x800, 0, version === 1);
    const sampleFlags = i === 0 && firstFlags !== null ? firstFlags : own;
    const is_sync = !((sampleFlags >> 16) & 1);   // sample_is_non_sync_sample 비트
    samples.push({ offset: cursor, size, dts, cts: dts + shift, duration, is_sync });
    cursor += size;
    dts += duration;
  }
  return { cursor, dts };
}

// ── 파일 읽기 ─────────────────────────────────────────────────
const readBytes = async (blob, start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer());

// 맨 위 상자들을 훑어 ftyp · moov · moof(조각들) 위치를 찾는다(영상 데이터는 읽지 않는다)
//  → { ftyp, moov, moofs } 각 { start, size }, moov 가 없으면 null
async function findBoxes(blob) {
  const found = { moofs: [] };
  for (let at = 0; at + 8 <= blob.size;) {
    const { type, size } = boxHeader(await readBytes(blob, at, Math.min(blob.size, at + 16)));
    if (!/^[ -~]{4}$/.test(type)) break;   // mp4 상자가 아니다(webm 등 · 파일 끝에 붙은 빈 바이트)
    const length = size === 0 ? blob.size - at : size;
    if (type === 'ftyp' || type === 'moov') found[type] = { start: at, size: length };
    if (type === 'moof') found.moofs.push({ start: at, size: length });
    if (length < 8) break;
    at += length;
  }
  return found.moov ? found : null;
}

// moov(와 조각들의 moof)만 읽어 영상 트랙을 꺼낸다 → { track, trak, samples(풀기 순서) } 또는 null
//  · loading = mp4box.js 받기(얼마나 기다릴지는 부르는 쪽이 정한다)
async function openTrack(blob, loading) {
  const boxes = await findBoxes(blob);
  if (!boxes) return null;
  // ftyp · moov 만 이어 붙여 파일 맨 앞인 것처럼 넣는다(프레임 위치표 stco 는 파일 기준 절대 위치라 그대로 맞다)
  //  · 라이브러리를 기다리기 전에 읽는다: 기다리는 동안 폰이 고른 파일을 더 못 읽게 될 수 있다
  const parts = [boxes.ftyp, boxes.moov].filter(Boolean);
  const slices = parts.map((b) => blob.slice(b.start, b.start + b.size));
  const head = new Uint8Array(await new Blob(slices).arrayBuffer());
  const { createFile, MP4BoxBuffer } = await loading();
  const file = createFile();
  let info = null;
  file.onReady = (i) => { info = i; };
  file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(head.buffer, 0));
  file.flush();
  const track = info && info.videoTracks[0];
  if (!track) return null;
  const trak = file.getTrackById(track.id), own = trak.samples || [];
  // 드물다 — 조각 시각을 이어 붙일 기준이 애매하다
  if (own.length && boxes.moofs.length) throw new Error('moov 프레임과 조각이 섞인 영상');
  const samples = own.length ? own : await fragmentsOf(blob, boxes.moofs, file, track.id);
  return { track, trak, samples };
}

// 조각난 mp4: moof 들만 읽어 프레임 위치표를 잇는다(조각이 없으면 빈 목록)
async function fragmentsOf(blob, moofs, file, trackId) {
  const trex = file.moov.mvex && file.moov.mvex.trexs.find((t) => t.track_id === trackId);
  if (!trex || !moofs.length) return [];
  const out = [];
  let dts = 0;
  for (const m of moofs) {
    const bytes = await readBytes(blob, m.start, m.start + m.size);
    const got = fragmentSamples(bytes, m.start, trackId, trex, dts);
    out.push(...got.samples);
    dts = got.dts;
  }
  return out;
}

// WebM(화면 녹화 등)은 앞부분만 읽어 안다
const WEBM_HEAD_BYTES = 16 * 1024 * 1024;
async function webmFileFps(blob) {
  if (!isWebm(await readBytes(blob, 0, 4))) return null;
  return webmFps(await readBytes(blob, 0, WEBM_HEAD_BYTES));
}

// 파일에 적힌 초당 프레임(프레임 길이의 가운데 값) → 숫자 또는 null(못 읽는 영상). mp4box.js 를 못 받았으면 LibError 를 던진다
//  · 재생하며 재면 화면이 그리는 만큼(60)까지만 보이고 바쁘면 더 작게 나온다. 폰 슬로모션 원본(120 · 240fps)은 이것으로 안다
export async function fileFps(blob) {
  const opened = await openTrack(blob, loadLib).catch((e) => {
    diagVideo('fileFps', { error: `${e && e.name}: ${e && e.message}` });
    if (e instanceof LibError) throw e;
    return null;
  });
  if (!opened) return webmFileFps(blob).catch(() => null);
  const lengths = opened.samples.map((x) => x.duration).filter((d) => d > 0).sort((a, b) => a - b);
  if (lengths.length < 10) {
    diagVideo('fileFps', { error: `프레임 길이 ${lengths.length}개뿐` });
    return null;
  }
  return opened.track.timescale / lengths[lengths.length >> 1];
}

// 디코더 설정에 넣을 코덱 정보(avcC · hvcC …)
function description(trak, DataStream, Endianness) {
  for (const entry of trak.mdia.minf.stbl.stsd.entries) {
    const box = entry.avcC || entry.hvcC || entry.av1C;
    if (!box) continue;
    const stream = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
    box.write(stream);
    return new Uint8Array(stream.buffer, 8);
  }
  return undefined;
}

// 못 쓰는 까닭을 진단 정보(콘솔에도)에 남기고 null(옮겨 읽기로 읽는다)
const skip = (why) => { diagVideo('decode', { used: '아니오', why }); return null; };

// 트랙의 화면 행렬(tkhd) → 돌릴 각도 0 · 90 · 180 · 270, 돌리기만이 아니면(뒤집기 · 늘리기 · 밀기) null
export function turnOf(matrix) {
  if (!matrix || IDENTITY.every((x, i) => matrix[i] === x)) return 0;
  const abcd = [0, 1, 3, 4].map((i) => (matrix[i] | 0) / 65536);   // | 0 = 음수를 부호 없는 수로 읽었어도 되돌린다
  return TURNS[abcd.join()] || null;
}

// 이 영상을 차례대로 풀 수 있는지 보고 준비한다 → 준비물 또는 null
//  · 돌려 찍은 영상은 디코더가 프레임을 세워서 내놓게 한다(rotation) — 자세 · 화면 숫자 · 신뢰도가 돌림 표시 없는 같은 영상과 같았다(22개, #602)
async function prepare(blob, video) {
  if (typeof VideoDecoder === 'undefined' || typeof EncodedVideoChunk === 'undefined') return skip('WebCodecs 없음');
  const opened = await openTrack(blob, () => withTimeout(loadLib(), LIB_TIMEOUT_MS, 'mp4box.js 를 아직 못 받았다'));
  if (!opened) return skip('mp4 영상 트랙을 못 찾음');
  const { track, trak, samples } = opened;
  const turn = turnOf(trak.tkhd.matrix);
  const { width, height } = track.video || {};
  const [w, h] = turn === 90 || turn === 270 ? [height, width] : [width, height];   // 세운 뒤의 크기
  const sameSize = w === video.videoWidth && h === video.videoHeight;
  diagVideo('track', {
    codec: track.codec, coded: `${width}x${height}`, shown: `${video.videoWidth}x${video.videoHeight}`,
    rotated: turn === null ? '돌리기만이 아님' : turn, samples: samples.length,
  });
  if (!samples.length) return skip('프레임 위치표가 없음');
  if (turn === null) return skip('뒤집거나 늘리거나 민 영상');
  if (!sameSize) return skip(`크기가 다름 ${width}x${height}`);
  const { DataStream, Endianness } = await loadLib();
  const config = {
    codec: track.codec, codedWidth: width, codedHeight: height,
    description: description(trak, DataStream, Endianness),
    rotation: turn,
  };
  const support = await VideoDecoder.isConfigSupported(config).catch(() => null);
  if (!support || !support.supported) return skip('못 푸는 코덱 ' + track.codec);
  // rotation 을 모르는 브라우저(사파리 · 파이어폭스 · 크롬 137 이하)는 돌려주는 설정에 그 값이 없다 → 누운 그림이 나오므로 쓰지 않는다
  if (turn && support.config.rotation !== turn) return skip('돌려 풀기를 못 하는 브라우저');
  const { timescale, movie_timescale: movieTimescale, edits } = track;
  const starts = presentTimes(samples, { timescale, movieTimescale, edits });
  diagVideo('decode', { used: '예' });
  return { config, samples, starts, timescale, width: w, height: h };
}

// 파일마다 준비는 한 번만(분석 · 다시 읽기마다 moof 를 다시 훑지 않게)
//  · 준비가 실패하면(mp4box.js 를 못 받음 등) 다음 읽기에서 다시 해 본다
//    — 한 번 못 받았다고 그 영상을 끝까지 옮겨 읽으면 찾기가 15초 → 50초, 7곳 분석은 100초 → 9분 넘게 걸렸다(33초 60fps, 2026-12-09)
//  · 잇달아 GIVE_UP_AFTER 번 실패한 파일은 다음부터 바로 옮겨 읽기로(그 전에 풀기가 끝까지 되면 다시 센다).
//    준비에서 포기한 파일은 영상을 다시 열 때까지 옮겨 읽는다 — 신호가 약하면 처음 4번은 10초씩 기다린다
const prepared = new WeakMap();
function prepareOnce(blob, video) {
  if (!blob) return Promise.resolve(skip('파일 없음'));
  if (!prepared.has(blob)) {
    prepared.set(blob, prepare(blob, video).catch((e) => {
      prepared.delete(blob);
      countFail(blob);
      return skip('준비 실패 ' + e.message);
    }));
  }
  return prepared.get(blob);
}
const fails = new WeakMap();
function countFail(blob) {
  const n = (fails.get(blob) || 0) + 1;
  fails.set(blob, n);
  if (n >= GIVE_UP_AFTER) prepared.set(blob, Promise.resolve(null));
}

// ── 풀기 ──────────────────────────────────────────────────────
// times(초, 오름차순) 마다 그 시각의 프레임으로 each(k, frame, shownAt) 을 차례대로 부른다
//  · shownAt = 그 칸에 실제로 쓰인 프레임이 화면에 나오기 시작하는 시각(초). 두 칸이 같은 값이면 같은 그림이다
//  · each 가 끝나면 프레임을 닫는다
//  · 못 쓰는 영상 · 브라우저면 each 를 한 번도 부르지 않고 false
//  · 끝까지 했으면 true, shouldStop 으로 멈췄으면 'stopped'
//  · 도중에 디코더가 멈추거나 깨지면 새 디코더로 다음 칸부터 이어서 푼다 — each 는 칸마다 한 번, 같은 그림을 받는다(숫자가 같다)
//  · 새 디코더로도 멈추면 StallError 를 던진다(부른 쪽은 옮겨 읽지 말고 알린다)
//  · 새 디코더로도 깨지면(오류) 그 오류를 던진다 — 못 푸는 파일이라 언제 읽어도 같다(부른 쪽이 옮겨 읽기로 처음부터 다시 읽는다)
export async function decodeAt(blob, video, times, each, { shouldStop } = {}) {
  const prep = await prepareOnce(blob, video);
  if (!prep || !times.length || !planOf(prep, times)) return false;
  const before = flips();
  try {
    const result = await decodeOn(blob, prep, times, each, shouldStop);
    fails.delete(blob);
    return result;
  } catch (e) {
    const fileFault = !(e instanceof StallError) && flips() === before;   // 멈췄거나 화면이 가려져 끊긴 것은 파일 탓이 아니다
    if (fileFault) countFail(blob);
    throw e;
  }
}

// 디코더가 멈추거나 깨지면 새 디코더로 이어 가며 끝까지 푼다 → decodeAt 의 결과
async function decodeOn(blob, prep, times, each, shouldStop) {
  const order = { lastK: -1 };   // 엔진에 넘긴 마지막 칸 — 새 디코더는 그다음 칸부터
  let stalled = false;           // 한 번이라도 멈췄나 — 그러면 그 뒤 무엇 때문에 안 되든 옮겨 읽지 않는다
  for (let tries = 1; ; tries++) {
    try {
      return await runDecoder(blob, prep, planOf(prep, times, order.lastK + 1), each, order, shouldStop);
    } catch (e) {
      const gpuGone = Boolean(e.decoder) && gpuLost();   // 디코더도 같이 끊겼다
      stalled = stalled || Boolean(e.stalled) || gpuGone;
      const failure = stalled ? new StallError() : e;
      if (!e.decoder || gpuGone) throw failure;   // each(엔진) 가 던진 것 · GPU 가 끊긴 것은 디코더를 바꿔도 소용없다
      diagNote('decodeRetry', { tries, done: order.lastK + 1, total: times.length, error: e.message });
      if (order.lastK + 1 === times.length) return true;   // 다 넘긴 뒤에 멈췄다
      if (tries === DECODER_TRIES) throw failure;
      await untilVisible();   // 폰은 가려진 동안 디코더를 안 줄 수 있다
      if (!e.stalled) await sleep(RETRY_PAUSE_MS);
    }
  }
}

// 무엇을 풀지: 칸마다 고른 프레임 · 풀 범위 · 읽을 바이트 범위 → 계획 또는 null(너무 크면). from = 이 칸부터(앞 칸은 이미 넘겼다)
function planOf({ samples, starts }, times, from = 0) {
  const picks = framesAt(times, starts);
  const { first, last } = decodeSpan(picks.slice(from), samples.map((s) => s.is_sync), starts);
  let base = Infinity, end = 0;
  for (let i = first; i <= last; i++) {
    base = Math.min(base, samples[i].offset);
    end = Math.max(end, samples[i].offset + samples[i].size);
  }
  if (end - base > MAX_SPAN_BYTES) return skip(`읽을 데이터가 너무 큼 ${Math.round((end - base) / 1e6)}MB`);
  const wanted = new Map();
  picks.forEach((i, k) => { if (k >= from) wanted.set(i, [...(wanted.get(i) || []), k]); });
  const stamp = (i) => Math.round(starts[i] * 1e6);
  const byStamp = new Map();
  for (let i = first; i <= last; i++) byStamp.set(stamp(i), i);
  const shownAt = picks.map((i) => starts[i]);   // 칸마다 실제로 쓰인 프레임의 시각
  return { first, last, base, end, wanted, stamp, byStamp, shownAt, total: times.length - from };
}

async function runDecoder(blob, prep, plan, each, order, shouldStop) {
  const bytes = await readBytes(blob, plan.base, plan.end);
  const io = openDecoder(prep, plan);
  let next = plan.first, done = 0;
  try {
    io.decoder.addEventListener('dequeue', io.nudge);
    io.decoder.configure(prep.config);
    for (;;) {
      if (io.failed) throw io.failed;
      if (shouldStop && shouldStop()) return 'stopped';
      next = feed(io, next, plan, prep, bytes);
      if (io.held.length) {
        done += await handOver(io.held.shift(), plan, each, order);
        continue;
      }
      if (io.flushed === 'done') break;
      await io.wait();
    }
  } finally {
    io.held.forEach((h) => h.frame.close());
    if (io.decoder.state !== 'closed') io.decoder.close();
  }
  if (done !== plan.total) throw new Error(`차례대로 풀어 ${done}/${plan.total} 칸만 읽었다`);
  return true;
}

// 디코더와 그 출력: 풀린 프레임 중 쓸 것만 held 에 모은다
//  · wait() 는 무슨 일이 생기면 끝나고, STALL_MS 동안 아무 일도 없으면 던진다
//  · 디코더 탓인 오류에는 decoder 표시를 단다(멈춘 것은 stalled 도) → decodeOn 이 새 디코더로 이어 간다
function openDecoder({ config, width, height }, { byStamp, wanted }) {
  const io = { held: [], failed: null, flushed: false, wake: () => {} };
  io.nudge = () => { const w = io.wake; io.wake = () => {}; w(); };
  io.fail = (e) => { io.failed = io.failed || e; io.nudge(); };
  io.broke = (e) => io.fail(Object.assign(new Error(`디코더 오류 ${e.name}: ${e.message}`), { decoder: true }));
  const output = (frame) => {
    const i = byStamp.get(frame.timestamp);
    const sameSize = frame.displayWidth === width && frame.displayHeight === height;
    const upright = (frame.rotation || 0) === config.rotation;   // 180도는 크기로 못 가린다
    if (!sameSize || !upright) io.fail(new Error('풀린 프레임의 크기나 방향이 영상과 다르다'));
    if (wanted.has(i) && !io.failed) io.held.push({ i, frame }); else frame.close();
    io.nudge();
  };
  io.decoder = new VideoDecoder({ output, error: io.broke });
  io.wait = () => new Promise((resolve, reject) => {
    const stall = () => reject(Object.assign(new Error('디코더가 멈췄다'), { decoder: true, stalled: true }));
    const timer = setTimeout(stall, STALL_MS);
    io.wake = () => { clearTimeout(timer); resolve(); };
  });
  return io;
}

// 디코더에 조각을 미리 넣어 둔다(엔진이 따라올 만큼만) → 다음에 넣을 번호
//  · 다 넣었으면 남은 프레임을 내보내게 한다
function feed(io, next, { last, base, stamp }, { samples, timescale }, bytes) {
  const room = () => io.decoder.decodeQueueSize < FEED_AHEAD && io.held.length < HOLD_MAX;
  for (; next <= last && room(); next++) {
    io.decoder.decode(chunkOf(samples[next], stamp(next), timescale, bytes, base));
  }
  if (next > last && !io.flushed) {
    io.flushed = true;
    io.decoder.flush().then(() => { io.flushed = 'done'; io.nudge(); }, io.broke);
  }
  return next;
}

const chunkOf = (s, timestamp, timescale, bytes, base) => new EncodedVideoChunk({
  type: s.is_sync ? 'key' : 'delta',
  timestamp,
  duration: Math.round((s.duration / timescale) * 1e6),
  data: bytes.subarray(s.offset - base, s.offset - base + s.size),
});

// 풀린 프레임 하나를 그 프레임을 쓰는 칸들에 차례대로 넘기고 닫는다 → 넘긴 칸 수
//  · 엔진은 앞 칸의 추적을 이어 받으므로 칸이 거꾸로 오거나 하나라도 빠지면 던진다(옮겨 읽기로)
async function handOver({ i, frame }, plan, each, order) {
  try {
    const ks = plan.wanted.get(i);
    if (ks[0] !== order.lastK + 1) throw new Error('풀린 프레임 순서가 어긋났다');
    for (const k of ks) {
      await each(k, frame, plan.shownAt[k]);
    }
    order.lastK = ks[ks.length - 1];
    return ks.length;
  } finally {
    frame.close();
  }
}
