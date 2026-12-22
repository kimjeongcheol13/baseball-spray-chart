// 동작 분석 — 다시 읽기에 횟수 · 시간 상한을 둔다(page-analyze.js 가 분석 한 번마다 새로 만든다)
//  · 다시 읽기는 여러 규칙(릴리스 · 임팩트 앞뒤 · 반대 손 · 다른 타자 · 투수로)이 이어 부른다. 겹치면 끝이 없어 보였다
//  · 처음 읽기는 세지 않는다. 시간도 처음 읽기가 끝난 때부터 잰다(처음 읽기는 「중단」으로만 멈춘다)
//  · 상한에 걸리면 LimitError 를 던진다 → 부르는 쪽이 그때까지 읽은 것을 쓴다
export const MAX_REREADS = 12;
export const MAX_REREAD_MS = 300000;

export class LimitError extends Error {}

// 상한에 걸려 그때까지 읽은 것(limited)으로 계산했으면 신뢰도 「높음」을 「보통」으로 낮춘다. 이미 보통 · 낮음이면 그대로
export const capQuality = (quality, limited) => (limited && quality.level === 'high' ? { ...quality, level: 'mid' } : quality);

export function makeLimit(now = () => performance.now()) {
  let reads = 0, reading = false, firstDone = null, why = null;
  const spent = () => (firstDone === null ? 0 : now() - firstDone);
  const timeUp = () => {
    if (spent() < MAX_REREAD_MS) return false;
    why = why || 'time';
    return true;
  };
  return {
    // 선수 찾기 · 읽기를 하나 더 해도 되나 — 안 되면 던진다
    check() {
      if (reads > MAX_REREADS) why = why || 'count';
      if (why || timeUp()) throw new LimitError(`다시 읽기 상한(${why})`);
    },
    begin() { this.check(); reads++; reading = true; },   // 구간 하나를 엔진으로 읽기 시작한다
    end() { reading = false; if (firstDone === null) firstDone = now(); },
    timeUp,
    get rereads() { return Math.max(0, reads - 1); },   // 다시 읽은 횟수
    get current() { return firstDone === null || reading ? this.rereads : reads; },   // 몇 번째 다시 읽기인가 — 읽을 선수를 찾는 동안도 그 읽기로 센다(0 = 처음 읽기)
    get seconds() { return spent() / 1000; },
    get why() { return why; },   // 'count' | 'time' | null(안 걸림)
  };
}
