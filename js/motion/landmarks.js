// 동작 분석 — MediaPipe Pose 33개 관절 번호와 야구용 묶음 (앞/뒤 = 투수 쪽 / 포수 쪽)
//  · 우타 · 우투 는 왼쪽 몸이 앞(투수 쪽 · 내딛는 다리), 오른쪽이 뒤(던지는 팔). 좌타 · 좌투 는 반대
import { SQUAT_THIGH } from './rules.js?v=17';
export const LM = {
  NOSE: 0, L_EAR: 7, R_EAR: 8, L_SHOULDER: 11, R_SHOULDER: 12, L_ELBOW: 13, R_ELBOW: 14, L_WRIST: 15, R_WRIST: 16,
  L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26, L_ANKLE: 27, R_ANKLE: 28, L_FOOT: 31, R_FOOT: 32,
};

// 쪼그려 앉았는지(포수 자세) — 두 다리 모두 허벅지가 거의 눕는다(rules.js SQUAT_THIGH). 화면 좌표(image)로 본다
//  · 보이는 정도(visibility)는 안 본다: 뒤에서 찍힌 포수는 다리가 늘 덜 보였다(가운데 값 0.17) — 보이는 다리만 보면 포수를 못 가린다
// 발(발목 · 뒤꿈치 · 발끝)이 화면 아래로 나갔다 — 카메라 바로 앞 사람(rules.js FEET_OUT_SHARE)
export const feetOut = (lm) => [27, 28, 29, 30, 31, 32].some((i) => lm[i] && lm[i].y > 1);
// 어깨 가운데가 골반 가운데보다 아래 — 선 사람에게는 없다(엉킨 뼈대 · 등 돌려 웅크린 심판, rules.js UPSIDE_SHARE)
export const upsideDown = (lm) => lm[11].y + lm[12].y > lm[23].y + lm[24].y;
// 카메라 쪽을 본다: 코가 두 어깨 가운데보다 카메라에 가깝다(화면 깊이 z) — 등을 보인 심판 · 포수 · 중계 화면의 투수는 아니다(autopick.js behindPlate)
export const facesCamera = (lm) => lm[0].z < (lm[11].z + lm[12].z) / 2;

export function squatting(lm) {
  const legs = [[LM.L_HIP, LM.L_KNEE, LM.L_ANKLE], [LM.R_HIP, LM.R_KNEE, LM.R_ANKLE]];
  return Boolean(lm) && legs.every(([h, k, a]) => {
    if (!lm[h] || !lm[k] || !lm[a]) return false;
    const shin = lm[a].y - lm[k].y;
    return shin > 0 && lm[k].y - lm[h].y < SQUAT_THIGH * shin;
  });
}

// 화면에 그리는 뼈대(관절 번호 쌍). 골반선 · 어깨선은 색이 달라 따로 그린다(overlay.js)
export const BONES = [
  [LM.L_SHOULDER, LM.L_ELBOW], [LM.L_ELBOW, LM.L_WRIST], [LM.R_SHOULDER, LM.R_ELBOW], [LM.R_ELBOW, LM.R_WRIST],
  [LM.L_SHOULDER, LM.L_HIP], [LM.R_SHOULDER, LM.R_HIP],
  [LM.L_HIP, LM.L_KNEE], [LM.L_KNEE, LM.L_ANKLE], [LM.R_HIP, LM.R_KNEE], [LM.R_KNEE, LM.R_ANKLE],
  [LM.L_ANKLE, LM.L_FOOT], [LM.R_ANKLE, LM.R_FOOT],
];

const LEFT = { shoulder: LM.L_SHOULDER, elbow: LM.L_ELBOW, wrist: LM.L_WRIST, hip: LM.L_HIP, knee: LM.L_KNEE, ankle: LM.L_ANKLE };
const RIGHT = { shoulder: LM.R_SHOULDER, elbow: LM.R_ELBOW, wrist: LM.R_WRIST, hip: LM.R_HIP, knee: LM.R_KNEE, ankle: LM.R_ANKLE };

// hand = 'R'(우타 · 우투) | 'L'(좌타 · 좌투) → { lead, rear } 관절 번호 묶음
export function sides(hand) {
  return hand === 'L' ? { lead: RIGHT, rear: LEFT } : { lead: LEFT, rear: RIGHT };
}

// 이 값보다 덜 보이는 관절은 계산 · 그리기에서 뺀다 (MediaPipe visibility 0~1)
export const MIN_VISIBILITY = 0.5;

export function visible(landmarks, ...indexes) {
  return !!landmarks && indexes.every((i) => landmarks[i] && (landmarks[i].visibility ?? 1) >= MIN_VISIBILITY);
}
