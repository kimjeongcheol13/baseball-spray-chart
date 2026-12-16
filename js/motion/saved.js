// 동작 분석(컴퓨터 · motion-pc.html) — 「기록」에 저장한 영상을 찾고 꺼낸다
//  · 읽기만 한다. 저장 · 지우기 · 다른 기기로 보내기는 motion.html(page-records.js · page-sync.js)이 한다
import { getClip, getVideo, videoSigs } from './db.js?v=1';
import { loadLog } from './store.js?v=4';
import { brokenCloudVideo, connect, fetchClip, fetchRows, fetchVideo, planSync, signedIn } from './sync.js?v=7';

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

// 목록의 기록 하나 → { blob, slow(촬영 속도 · 남아 있지 않으면 1) }
export async function openSaved(e) {
  const blob = e.local ? (await getVideo(e.video.sig)).blob : await fetchVideo(e.cloudVideo);
  const clip = await getClip(e.id) || (signedIn() ? await fetchClip(e.id) : null);
  return { blob, slow: clip ? clip.slow : 1 };
}
