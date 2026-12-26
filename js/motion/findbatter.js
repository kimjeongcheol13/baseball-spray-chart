// 타격 · 첫 프레임에서 타자 찾기 — 어떤 조각으로 어떤 차례로 볼지만 정한다(고르는 규칙은 autopick.js). 화면은 모른다
//  · 동작 분석(page-analyze.js)과 2대 촬영(pairfind.js)이 함께 쓴다 — 따로 적어 두었더니 멀리 찍힌 타자 찾기가 한쪽에만 들어갔다(2026-12-18)
//  · 가장 크게 찍힌 사람(방망이를 쥔 사람 먼저). 구간이 다른 장면(클로즈업 · 다시 보기)으로 시작하면 그 장면에서 고른다 → 그럴 땐 「선수 고르기」로 직접 감싼다
//  · 고른 사람(한 사람뿐이면 그 사람)이 방망이를 안 쥐었으면(심판 · 코치) 중간 · 큰 조각으로 다시 보고, 그와 다른 자리에 방망이를 쥔 사람이 잡히면 그 사람(notBatter)
//  · 멀리서 찍은 영상이면 작은 타자에게도 네모를 정한다(farBatter). 고를 사람이 없을 때만 아주 작은 조각으로 다시 본다
import { autoRegion, batterRegion, farBatter, notBatter, shotFromFar } from './autopick.js?v=23';
import { LARGE_TILES, MID_TILES, SMALL_TILES, TINY_TILES } from './pose.js?v=61';

// look(조각들) = 그 프레임에서 찾은 사람들, stopped() = 그만두기를 눌렀나 → { region, index } | null(못 고름 → 화면 전체로 읽는다)
export async function findBatter(look, aspect, stopped) {
  const people = await look(SMALL_TILES);
  const found = autoRegion(people, aspect), first = notBatter(people, aspect);
  if ((found && !first) || stopped()) return found;
  const again = first ? await look([...MID_TILES, ...LARGE_TILES]) : [];
  const batter = first && batterRegion(again, aspect, first);
  if (batter || stopped() || !shotFromFar([[...people, ...again]], aspect)) return batter || found;
  return farBatter(people, aspect) || found || farBatter(await look(TINY_TILES), aspect);
}
