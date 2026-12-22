// 투구 · 구간에서 투수 찾기 — 어떤 조각으로 어떤 차례로 볼지만 정한다(고르는 규칙은 autopick.js). 화면은 모른다
//  · 동작 분석(page-analyze.js)과 2대 촬영(pairfind.js)이 함께 쓴다(타격은 findbatter.js)
//  · 크게 움직인 사람(pickMover). 못 골랐고 멀리서 찍은 영상이면 작은 조각으로도 본다(shotFromFar)
//  · 포수 뒤에서 찍은 경기 영상이면(behindPlate) 작은 조각으로 더 보고 멀리서 카메라를 보고 선 투수를 고른다(farPitcher) — 못 찾으면 처음 고른 사람
import { behindPlate, farPitcher, pickMover, shotFromFar } from './autopick.js?v=18';
import { BIG_TILES, TINY_TILES } from './pose.js?v=51';

// lookAll(조각들) = 구간의 시각마다 찾은 사람들 → { region } | null(못 고름 → 화면 전체로 읽는다)
export async function findPitcher(lookAll, aspect) {
  const looks = await lookAll(BIG_TILES), found = pickMover(looks, aspect);
  const far = !found && shotFromFar(looks, aspect);
  const behind = (found || far) && behindPlate(looks, aspect);
  if (!far && !behind) return found;
  const closer = await lookAll(TINY_TILES);
  const pitcher = behind && farPitcher(looks, closer, aspect);
  return pitcher || found || pickMover(closer.map((people, i) => [...people, ...(looks[i] || [])]), aspect);
}
