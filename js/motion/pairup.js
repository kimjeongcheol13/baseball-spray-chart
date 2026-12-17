// 동작 분석(컴퓨터) — 두 영상에서 같은 공 하나를 짝짓는다 (순수 함수 · 화면 · 엔진을 모른다)
//  · 짝 = { a, b(영상마다의 순간 · 실제 초), sure(같은 공인지 확인했나), from(0 | 1 · 소리로 맞출 때 공을 찾은 영상),
//      rough(두 영상에서 찾은 순간이 서로 다르다) }

const SAME_S = 0.35;        // 시작 차이를 맞춘 뒤 두 순간이 이 안(실제 초)이면 같은 공이다. 3D 맞추기(twocam.js)는 0.3초까지 어긋나도 되찾았다
const ROOM_S = [1, 0.3];    // 공 앞 · 뒤로 이만큼은 찍혀 있는 공을 먼저 고른다
const EDGE_BYTES = 262144;  // 같은 파일인지 볼 때 앞뒤로 이만큼만 견준다(긴 영상을 통째로 메모리에 올리지 않게)

// 두 영상에서 찾은 순간들(실제 초 · 시각 순) → 짝 | null(어느 것끼리 같은 공인지 알 수 없다)
//  · 폰마다 녹화를 시작한 때가 달라 시각은 다르지만 공과 공 사이의 간격은 같다 → 순간이 가장 많이 겹치는 시작 차이를 고른다
//  · 가장 많이 겹치는 차이가 둘 이상이면(한쪽은 한 번 · 한쪽은 여러 번 등) 고르지 않는다 — 다른 공끼리 합치지 않게
//  · 간격이 두 공 이상에서 맞아야 확인한 것이다(sure). 하나씩만 찾았으면 서로 다른 공일 수 있다
//  · fixA · fixB = 이미 정한 순간 | null. 정한 쪽은 그대로 두고 다른 쪽을 맞춘다. 맞춘 시각이 영상 밖일 수 있다(bothInside 로 본다)
export function pairMoments(listA, listB, fixA = null, fixB = null) {
  if (fixA !== null && listB.length === 1) return { a: fixA, b: listB[0], sure: false };   // 다른 영상에서 찾은 공이 하나뿐이면 그것으로 본다
  if (fixB !== null && listA.length === 1) return { a: listA[0], b: fixB, sure: false };
  const as = withFixed(listA, fixA), bs = withFixed(listB, fixB), best = bestShift(as, bs);
  if (!best) return null;
  const { shift } = best, sure = best.hits > 1;
  if (fixA !== null) return { a: fixA, b: closest(bs, fixA + shift) ?? fixA + shift, sure };
  if (fixB !== null) return { a: closest(as, fixB - shift) ?? fixB - shift, b: fixB, sure };
  const a = as.find((t) => closest(bs, t + shift) !== null);
  return { a, b: closest(bs, a + shift), sure };
}

// 소리로 시작 차이 shift(B − A)를 알 때 → 짝 | null(두 영상에 함께 찍힌 공이 없다)
//  · 두 영상에서 모두 찾은 공 중 가장 잘 맞는 것 → 없으면 한쪽에서만 찾은 첫 공. B 의 시각은 늘 소리로 맞춘다
//  · 두 영상 모두에서 찾았는데 맞는 것이 없으면 어느 한쪽이 틀린 것이다(rough)
export function pairBySound(listA, listB, shift, endA, endB) {
  const inBoth = listA.map((a) => ({ a, b: a + shift, gap: Math.min(...listB.map((b) => Math.abs(b - a - shift))) })).filter((p) => p.gap <= SAME_S);
  if (inBoth.length) return { ...inBoth.reduce((x, y) => (y.gap < x.gap ? y : x)), sure: true, from: 0 };
  const one = [...listA.map((a) => ({ a, b: a + shift, from: 0 })), ...listB.map((b) => ({ a: b - shift, b, from: 1 }))];
  const pair = one.find((p) => bothInside(p, endA, endB, ROOM_S)) || one.find((p) => bothInside(p, endA, endB));
  return pair ? { ...pair, sure: true, rough: listA.length > 0 && listB.length > 0 } : null;
}

// 짝의 두 순간이 모두 영상 안인가(앞뒤로 room 초씩 남기고). end = 영상 길이
export function bothInside({ a, b }, endA, endB, [before, after] = [0, 0]) {
  return Math.min(a, b) >= before && a <= endA - after && b <= endB - after;
}

// 정한 순간도 짝을 셀 때 쓴다(찾은 것 중 같은 순간이 있으면 그것을 대신한다)
function withFixed(list, fixed) {
  return fixed === null ? list : [...list.filter((t) => Math.abs(t - fixed) > SAME_S), fixed].sort((x, y) => x - y);
}

// t 와 같은 공으로 볼 만큼 가까운 순간 | null
function closest(list, t) {
  const near = list.filter((v) => Math.abs(v - t) <= SAME_S);
  return near.length ? near.reduce((best, v) => (Math.abs(v - t) < Math.abs(best - t) ? v : best)) : null;
}

// 순간이 가장 많이 겹치는 시작 차이 { shift(B − A), hits(겹친 공의 수) } | null(없거나, 똑같이 많이 겹치는 다른 차이가 있다)
function bestShift(as, bs) {
  const tries = as.flatMap((a) => bs.map((b) => b - a))
    .map((shift) => ({ shift, hits: as.filter((a) => closest(bs, a + shift) !== null).length }));
  if (!tries.length) return null;
  const best = tries.reduce((x, y) => (y.hits > x.hits ? y : x));
  const rival = tries.some((t) => t.hits === best.hits && Math.abs(t.shift - best.shift) > 2 * SAME_S);
  return rival ? null : best;
}

// 같은 영상 파일인가(이름은 달라도 내용이 같으면 같다)
export async function sameFile(a, b) {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  const bytes = async (blob, from, to) => new Uint8Array(await blob.slice(from, to).arrayBuffer());
  const same = (x, y) => x.every((v, i) => v === y[i]);
  const tail = Math.max(0, a.size - EDGE_BYTES);
  return same(await bytes(a, 0, EDGE_BYTES), await bytes(b, 0, EDGE_BYTES)) && same(await bytes(a, tail, a.size), await bytes(b, tail, b.size));
}
