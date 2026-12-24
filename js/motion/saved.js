// 동작 분석(컴퓨터 · motion-pc.html) — 「기록」에 저장한 영상을 찾고 꺼낸다
//  · 읽기만 한다. 저장 · 지우기 · 다른 기기로 보내기는 motion.html(page-records.js · page-sync.js)이 한다
import { analyzeMotion } from './analyze.js?v=54';
import { getClip, getVideo, videoSigs } from './db.js?v=1';
import { unpackFrames } from './library.js?v=30';
import { loadLog } from './store.js?v=4';
import { brokenCloudVideo, connect, fetchClip, fetchRows, fetchVideo, planSync, signedIn } from './sync.js?v=7';
import { frameTime } from './timeaxis.js?v=1';

// 이 기기 기록 + 내 계정의 기록 행 → 둘을 합친 목록(최신이 앞). 다른 기기에서 지운 기록은 뺀다
export function mergeRows(log, rows) {
  const { add, remove, patch } = planSync(log, rows), sent = new Map(patch.map((p) => [p.id, p]));
  const mine = log.filter((e) => !remove.includes(e.id)).map((e) => {
    const p = sent.get(e.id);
    return p ? { ...e, cloudVideo: p.cloudVideo, video: p.dropVideo ? null : e.video } : e;
  });
  return mine.concat(add).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

// 영상을 꺼낼 수 있는 기록만 남긴다 · sigs = 이 기기에 있는 영상 표식들 · online = 계정에서 받을 수 있는가
export function withVideo(list, sigs, online) {
  const here = new Set(sigs);
  return list
    .map((e) => ({ ...e, local: Boolean(e.video && here.has(e.video.sig) && !brokenCloudVideo(e.video)) }))
    .filter((e) => e.local || (online && e.cloudVideo && !brokenCloudVideo(e.cloudVideo)));
}

// 이 기기에 저장한 영상
export const localVideos = async () => withVideo(loadLog(), await videoSigs(), false);

// 이 기기 + 내 계정(다른 기기에서 보낸 것) 영상 | null(로그인 안 함)
export async function accountVideos() {
  if (!await connect()) return null;
  return withVideo(mergeRows(loadLog(), await fetchRows()), await videoSigs(), true);
}

// 목록의 기록 하나 → { blob, slow(촬영 속도 · 남아 있지 않으면 1), mark(공을 놓는 · 맞히는 순간 · 영상 초 | null) }
export async function openSaved(e) {
  const blob = e.local ? (await getVideo(e.video.sig)).blob : await fetchVideo(e.cloudVideo);
  const clip = await getClip(e.id) || (signedIn() ? await fetchClip(e.id) : null);
  return { blob, slow: clip ? clip.slow : 1, mark: clip ? markOrNull(e, clip) : null };
}

function markOrNull(e, clip) {
  try {
    return markOf(e, clip);
  } catch (error) {
    console.warn('[motion-pc] 저장한 기록의 순간을 되찾지 못함 — 영상에서 찾는다', error);
    return null;
  }
}

// 저장한 관절로 되찾은 순간(직접 정해 저장했으면 그 순간) | null(관절로 못 찾음)
//  · 두 영상을 맞추는 데 쓴다 → 앱이 고른 순간이면 pairfind.js eventIn 처럼 임팩트를 뒤로 옮기기 전 칸으로
//  · 다른 기기에서 받은 영상은 앞이 offset 초만큼 잘려 있다
export function markOf(e, clip) {
  const times = clip.times ? clip.times.map((t) => t / clip.slow) : null, { aspect, eventIndex = null } = clip;
  const found = analyzeMotion({ frames: unpackFrames(clip), mode: e.mode, hand: e.hand, fps: clip.hz * clip.slow, times, aspect, eventIndex });
  const { offset = 0 } = (e.local ? e.video : e.cloudVideo) || {};
  return found.ok ? frameTime(clip, eventIndex ?? found.events.unshifted) - offset : null;
}
