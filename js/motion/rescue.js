// 동작 분석 — 버려진 확대 읽기 살리기 (page-analyze.js 가 쓴다)
//  · 처음 읽기에서 몇 장만, 그것도 엉뚱한 뼈대로 잡히면 확대해 다시 읽은 쪽이 끝까지 찾았어도 「같은 사람이 아니다」며 버렸다(boost.js keepZoomed)
//  · 그 때문에 분석에 실패했을 때만 확대한 쪽을 쓴다 — 통과하던 영상은 이 길로 오지 않는다. 다른 사람일 수 있어 신뢰도는 「낮음」이다
import { MIN_VALID_RATIO, TORSO } from './analyze.js?v=54';
import { visible } from './landmarks.js?v=14';

export const torsoSeen = (frames) => frames.filter((f) => f && visible(f.world, ...TORSO)).length;
const enough = ({ frames }) => torsoSeen(frames) >= frames.length * MIN_VALID_RATIO;

// 처음 읽은 것(first)으로는 분석할 수 없고 버린 확대 읽기(zoomed)로는 할 수 있나
//  · 네모 안에 다른 사람만 있던 읽기(others)는 살리지 않는다 — 감싼 선수 대신 그 사람을 분석하게 된다
export const canRescue = (first, zoomed, region) => Boolean(zoomed) && !enough(first) && enough(zoomed) && !(region && first.others > 0);

// 읽는다(read). 분석할 수 없고(failed) 살릴 확대 읽기가 있으면(able) 살리기로 하고(begin) 한 번 더 읽는다 → 쓸 것 | null(중단)
//  · 살려도 안 되거나 도중에 실패하면 처음 것으로 되돌린다(giveUp) · fatal(e) = 되돌리지 않고 알려야 하는 오류
export async function withRescue({ read, failed, able, begin, fatal, giveUp }) {
  const got = await read();
  if (!got || !failed(got) || !able()) return got;
  begin();
  let saved, why = '살려도 분석 못 함';
  try {
    saved = await read();
    if (!saved || !failed(saved)) return saved;
  } catch (e) {
    if (fatal(e)) throw e;
    why = String((e && e.message) || e);
  }
  giveUp(got, why);
  return got;
}

// 살린 읽기로 표시한다. 읽어 둔 것(readcache.js)과 같은 clip 이라 베낀 것에 적는다 — 그 구간을 그냥 읽은 다른 분석까지 「낮음」이 되지 않게
export function markRescued(out) {
  out.read = { ...out.read, clip: { ...out.read.clip, rescued: true } };
}

// 살린 읽기면 「낮음」 + 안내(metrics.js NOTE_TEXT.rescued)
export const rescuedQuality = (quality, rescued) => (rescued ? { ...quality, level: 'low', notes: ['rescued', ...quality.notes] } : quality);
