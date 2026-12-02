// 동작 분석 — 읽어 둔 포즈 기억하기: 같은 영상 · 같은 구간 · 같은 선수 네모 · 같은 엔진 · 같은 fps 로 다시 읽으면 그대로 쓴다
//  · 읽기는 입력이 같으면 늘 같은 결과다(pose.js 는 seek 로만 차례대로 읽는다, #461) → 다시 읽어도 시간만 든다
//  · 이 페이지가 열려 있는 동안만 기억한다 — 영상 주소(blob:)가 열 때마다 새로 생겨 저장해도 다시 못 쓴다
//  · 많아지면 오래 안 쓴 것부터 버린다(구간 하나 = 프레임 수백 개 · 관절 33개)
export const READ_KEEP = 8;

// 다시 읽어야 하는지 가르는 것들만 모은 열쇠. 동작 종류 · 손 · 배속은 읽은 뒤 계산에만 쓰여 넣지 않는다
export const readKey = ({ src, start, end, region, model, hz }) => JSON.stringify([src, start, end, region, model, hz]);

export function makeReadCache(keep = READ_KEEP) {
  const reads = new Map();
  return {
    get(key) {
      const read = reads.get(key);
      if (read) { reads.delete(key); reads.set(key, read); }   // 방금 쓴 것을 맨 뒤로
      return read;
    },
    put(key, read) {
      reads.delete(key);
      reads.set(key, read);
      if (reads.size > keep) reads.delete(reads.keys().next().value);
    },
  };
}
