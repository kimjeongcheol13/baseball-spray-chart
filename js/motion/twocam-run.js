// 동작 분석(컴퓨터) — 영상 두 개를 읽고(pose.js) 3D 로 합쳐(twocam.js) 지표를 낸다. 화면은 모른다
import { analyzeMotion } from './analyze.js?v=52';
import { armGapCm, measureArms } from './arm3d.js?v=11';
import { dropSame } from './doubles.js?v=3';
import { sides } from './landmarks.js?v=13';
import { estimateFps, loadLandmarker, samplePoses } from './pose.js?v=59';
import { meanRate, risingTimes } from './timeaxis.js?v=1';
import { dropStrays } from './track.js?v=15';
import { solveTwoCams } from './twocam.js?v=11';

export const MAX_RANGE_S = 24;   // 한 번에 읽는 최대 길이(영상 시간) — 8배 슬로모션도 동작 앞뒤가 들어간다

// 영상 하나에서 구간 range({ start, end } · 영상 초)의 관절을 읽는다 · range.maxHz = 초당 이만큼까지만 읽는다(없으면 영상 그대로)
//  → { frames, times(실제 초), aspect, others(사람은 있었지만 감싼 선수가 아니었던 장 수) } | null(그만두기)
//  · source = { video, blob, region(선수를 감싼 네모 | null), slow(몇 배 느린 영상) }
//  · 엔진이 시각을 이어서 쓰므로 두 영상은 하나씩 차례로 읽는다
export async function readView(source, { start, end, maxHz = Infinity }, { onProgress, shouldStop }) {
  const { video, blob, region, slow } = source;
  const landmarker = await loadLandmarker('full'), hz = Math.min(maxHz, await estimateFps(blob));
  const read = await samplePoses(video, landmarker, { start, end, hz, region, blob, onProgress, shouldStop });
  if (read.stopped) return null;
  const aspect = video.videoWidth / video.videoHeight;
  const shown = risingTimes(read.shownAt, read.frames.length) || read.frames.map((_, i) => start + i / hz);
  const one = dropSame(dropStrays(read.frames, aspect).frames, shown, read.repeat);
  return { frames: one.frames, times: one.times.map((t) => t / slow), aspect, others: read.others || 0 };
}

// 시각 t 에 가장 가까운 프레임 번호
export const nearest = (times, t) => times.reduce((best, v, i) => (Math.abs(v - t) < Math.abs(times[best] - t) ? i : best), 0);

// 두 영상의 관절 → { ok: true, solved, main, analysis, arms, armGap } | { ok: false, reason, … }(twocam.js)
//  · markA · markB = 같은 순간의 실제 시각(초). 그 칸을 그대로 쓴다(handIndex — 한 대로 찍은 영상처럼 임팩트를 옮긴 칸으로 보지 않는다)
export function measurePair({ a, b, markA, markB, mode, hand, heightCm }) {
  const solved = solveTwoCams({ a, b, eventA: markA, eventB: markB, side: sides(hand), heightCm });
  if (!solved.ok) return solved;
  const { frames, times } = solved, main = nearest(times, markA);
  const analysis = analyzeMotion({ frames, mode, hand, fps: meanRate(times), times, aspect: 1, eventIndex: main, handIndex: main });
  if (!analysis.ok) return { ok: false, reason: 'shared' };
  const arms = measureArms({ frames, times, mode, hand, events: analysis.events });
  return { ok: true, solved, main, analysis, arms, armGap: armGapCm({ frames, times, mode, hand, main }) };
}
