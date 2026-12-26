// 동작 분석 — 구위 점수 · 타구 점수(베타): 실험 측정으로 잰 공 숫자를 공개된 나이대 평균과 견준다. 규칙은 이 파일 한 곳
//  · 점수 = 내 값 ÷ 같은 나이(수준) 평균 × 100 (100 = 평균 · 110 = 평균보다 10% 높다). 퍼센트 순위 · 등급이 아니다
//    (투수 기준표는 평균만 실려 있고 퍼짐 · 인원이 없어 순위를 낼 수 없다)
//  · 구위 점수 = 구속 점수 · 회전수 점수의 평균(잰 것만). 휨은 점수에 넣지 않고 평균과의 차이(cm)만 보여 준다
//    — 휨은 같은 회전으로도 구종 · 팔 각도에 따라 크게 다르고, 평균이 회전으로 계산한 값이라 앱(실제 길)과 뜻이 조금 다르다
//  · 숫자는 원문 표에서 그대로 옮겼다(단위도 원문대로: mph · inch, 2026-12-02 원문 PDF 와 대조). 출처 없이 숫자를 넣지 않는다
import { armSide, releaseSpeed } from './experiments.js?v=12';

const MPH = 1.609344, INCH = 2.54;

// Rapsodo 「Baseball Pitching Averages by Age」 — 4심 직구, [구속 mph, 회전수 rpm, H. Break in(투수 쪽에서 오른쪽 +), V. Break in]
const FASTBALL = {
  10: { R: [54, 1368, 4.0, 11.6], L: [54, 1269, -3.0, 8.4] },
  11: { R: [61, 1514, 5.0, 11.2], L: [60, 1480, -5.1, 12.0] },
  12: { R: [63, 1588, 6.1, 12.0], L: [62, 1555, -5.5, 13.2] },
  13: { R: [67, 1674, 7.9, 13.7], L: [67, 1696, -5.8, 12.7] },
  14: { R: [72, 1795, 8.2, 14.2], L: [71, 1792, -5.4, 14.5] },
  15: { R: [76, 1893, 7.9, 15.2], L: [75, 1865, -5.3, 15.0] },
  16: { R: [79, 1954, 7.2, 15.7], L: [78, 1924, -5.7, 15.8] },
  17: { R: [81, 2011, 6.8, 15.4], L: [80, 1963, -5.5, 15.7] },
  18: { R: [84, 2049, 6.7, 16.2], L: [82, 2006, -5.5, 16.5] },
  college: { R: [85, 2055, 8.1, 15.9], L: [83, 2005, -7.3, 16.0] },
  pro: { R: [89, 2168, 8.7, 16.0], L: [88, 2143, -7.6, 16.4] },
};

// 오노 외 2022 표 2 — 일본 학생, 티 배팅 10번 중 가장 멀리 간 타구(Rapsodo Hitting 2.0), 평균 ± 표준편차
const BATTED = {
  es: { n: 14, kmh: [76.2, 10.2], deg: [20.9, 8.3] },
  jhs: { n: 21, kmh: [103.5, 10.6], deg: [22.3, 7.5] },
  hs: { n: 52, kmh: [131.1, 8.1], deg: [14.1, 5.2] },
};
export const SWEET_SPOT = [8, 32];   // Statcast 「스위트 스팟」 발사각(°)

export const PITCH_LEVELS = [10, 11, 12, 13, 14, 15, 16, 17, 18].map((a) => [String(a), `${a}세`]).concat([['college', '대학'], ['pro', '프로']]);
export const BAT_LEVELS = [['es', '초등(4학년 이상)'], ['jhs', '중학'], ['hs', '고교']];

export const STUFF_SOURCES = {
  pitch: [{ label: 'Rapsodo — Baseball Pitching Averages by Age (4심 직구)', url: 'https://rapsodo.com/wp-content/uploads/2021/04/Rapsodo-Baseball_Pitching-Averages-by-Age-Guide.pdf' }],
  bat: [
    { label: '오노 외 2022 — 育成年代における打球の飛距離 (국사관대)', url: 'https://kokushikan.repo.nii.ac.jp/record/2000128/files/0389_2247_041_04.pdf' },
    { label: 'MLB Statcast — Sweet Spot', url: 'https://www.mlb.com/glossary/statcast/sweet-spot' },
  ],
};
export const STUFF_NOTE = {
  pitch: 'Rapsodo 장비로 잰 수많은 공의 나이별 평균이에요(인원 · 퍼짐은 안 나와 있어요). 직구로 잰 숫자만 견줘요. '
    + '기준 구속도 우리 구속도 공을 놓는 순간 속도예요. 「이전 계산」은 날아간 동안 평균으로 저장한 구속이라 새 기준으로 바꿔 견줘요. 「계산 방식 미확인」은 어느 쪽인지 몰라 저장한 값 그대로 견줘요(평균이었다면 약 5% 낮아요). '
    + '폰 영상으로 잰 우리 값은 추정이라 범위가 있어요 — 등급이 아니라 참고로 보고, 내 지난 숫자와 견줘 주세요.',
  bat: '일본 학생들이 티 배팅을 10번 해서 가장 멀리 간 타구를 잰 평균이에요(살아 있는 공이 아니에요). '
    + '우리 발사각 · 타구 속도는 공식 측정값과 견주어 보지 않은 미검증 값이에요 — 등급이 아니라 참고로 보고, 내 지난 숫자와 견줘 주세요.',
};

// ballValue 가 null 을 내는 까닭(진단 정보용) — 결과가 있을 때만. ballValue 를 고치면 여기도 같은 차례로 고친다
export function ballBlocked(kind, r) {
  if (kind === 'launch') return '발사각이 범위 밖';
  if (!r.sane) return '값이 범위 밖';
  if (kind === 'spin' && r.tooFast) return '한 바퀴 프레임이 너무 적음(tooFast)';   // 기준은 experiments.js MIN_FRAMES_PER_TURN
  return '저장할 수 없는 값';
}

// 실험 결과 → 저장할 값 | null(이상한 결과는 저장하지 않는다). 가로 휨은 팔 쪽 + 로 바꿔 둔다(왼손 · 오른손을 같은 뜻으로 견주려고)
//  · 타구는 속도가 이상해도 각도가 맞으면 각도만 저장한다
export function ballValue(kind, r, hand) {
  if (!r) return null;
  if (kind === 'launch') return r.saneDeg ? { deg: r.deg, kmh: r.sane ? r.kmh : null } : null;
  if (!r.sane) return null;
  if (kind === 'speed') return { kmh: r.kmh, low: r.low, high: r.high };
  if (kind === 'spin') return r.tooFast ? null : { rpm: r.rpm, low: r.low, high: r.high };
  if (kind !== 'move') return null;
  const a = armSide(r.hb, hand);
  return { arm: a.cm, armLow: a.low, armHigh: a.high, ivb: r.ivb.cm, ivbLow: r.ivb.low, ivbHigh: r.ivb.high };
}

// 저장한 구속 기록 → { kmh, note(알릴 말 | '') } — 점수 · 목록이 함께 쓴다. 저장된 값은 바꾸지 않고 보여 줄 때만 환산한다
//  · 표시(basis)가 있으면 놓는 순간 속도. 없으면 저장한 때로 가른다: 자동 측정(#537)이 나가기 전에는 모두 날아간 평균이었고,
//    그 뒤로는 평균(손)과 놓는 순간 속도(자동 · AI)가 섞여 알 수 없다 — 환산하면 이미 맞는 값이 5% 커지므로 그대로 둔다
const AVERAGE_UNTIL = Date.parse('2026-12-20T00:00:00+09:00');
export function savedSpeed(e) {
  const { kmh } = e.value;
  if (e.basis === 'release') return { kmh, note: '' };
  if (Date.parse(e.at) < AVERAGE_UNTIL) return { kmh: releaseSpeed(e.value).kmh, note: `이전 계산 ${kmh}` };
  return { kmh, note: '계산 방식 미확인' };
}

const plus = (mine, avg) => Math.round(mine / avg * 100);
const round1 = (n) => Math.round(n * 10) / 10;

// 투수: latest = { speed, spin, move }(ballbook 기록, 직구로 잰 것) · level · hand → { rows, score } | null(기준 없음)
//  · rows = [{ key, label, mine, avg, unit, plus(없으면 null), diff(휨만), note(구속만 — savedSpeed) }] · score = 구속 · 회전수 점수 평균(둘 다 없으면 null)
export function pitchCompare(latest, level, hand) {
  const row = FASTBALL[level] && FASTBALL[level][hand === 'L' ? 'L' : 'R'];
  if (!row) return null;
  const [mph, rpm, hbIn, vbIn] = row, rows = [];
  if (latest.speed) {
    const { kmh, note } = savedSpeed(latest.speed);
    rows.push({ key: 'speed', label: '구속', mine: kmh, avg: Math.round(mph * MPH), unit: 'km/h', note });
  }
  if (latest.spin) rows.push({ key: 'spin', label: '회전수', mine: latest.spin.value.rpm, avg: rpm, unit: 'rpm' });
  for (const r of rows) r.plus = plus(r.mine, r.avg);
  if (latest.move) {
    const armAvg = round1((hand === 'L' ? -hbIn : hbIn) * INCH), ivbAvg = round1(vbIn * INCH), v = latest.move.value;
    rows.push({ key: 'arm', label: '가로 휨(팔 쪽 +)', mine: v.arm, avg: armAvg, unit: 'cm', plus: null, diff: round1(v.arm - armAvg) });
    rows.push({ key: 'ivb', label: '떠오름', mine: v.ivb, avg: ivbAvg, unit: 'cm', plus: null, diff: round1(v.ivb - ivbAvg) });
  }
  const scored = rows.filter((r) => r.plus !== null);
  return { rows, score: scored.length ? Math.round(scored.reduce((s, r) => s + r.plus, 0) / scored.length) : null };
}

// 타자: latest = { launch } · level → { rows, score(타구 속도 점수 | null), sweet(발사각이 스위트 스팟 안인가) } | null
export function batCompare(latest, level) {
  const ref = BATTED[level];
  if (!ref || !latest.launch) return null;
  const v = latest.launch.value, rows = [];
  if (v.kmh !== null && v.kmh !== undefined) rows.push({ key: 'kmh', label: '타구 속도', mine: v.kmh, avg: ref.kmh[0], sd: ref.kmh[1], unit: 'km/h', plus: plus(v.kmh, ref.kmh[0]) });
  rows.push({ key: 'deg', label: '발사각', mine: v.deg, avg: ref.deg[0], sd: ref.deg[1], unit: '°', plus: null, diff: round1(v.deg - ref.deg[0]) });
  const speed = rows.find((r) => r.key === 'kmh');
  return { rows, score: speed ? speed.plus : null, sweet: v.deg >= SWEET_SPOT[0] && v.deg <= SWEET_SPOT[1] };
}
