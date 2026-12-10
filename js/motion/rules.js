// 동작 분석 — 여러 파일이 같이 쓰는 판정 기준. 값은 여기에만 둔다(analyze · framing · metrics · coach · insight · cards-print 가 읽는다)

// 초당 이보다 적은 영상은 회전 속도가 낮게 나온다 — 가상 시험에서 30fps 는 11~18% 낮고 흔들림 폭(±)이 60fps 의 약 1.6배였다
//  · 240fps 슬로모션 투구 5개로 다시 잼(2026-12-10): 같은 읽기를 30fps 로 솎으면 골반 · 몸통 20~45% 낮다 → 이보다 느리면 회전 속도를 비운다(analyze.js)
//  · coach.js · framing.js 가 쓰던 값이다. analyze.js 의 「느린 영상」(lowFps)만 60 을 따로 써서, 50fps 영상은 신뢰도에선 느리다고 하고 코치는 그대로 썼다
//  · 잰 fps 는 보통 24 · 25 · 30 · 50 · 60 중 하나로 맞춰지지만(signal.js fpsFromMediaTimes),
//    프레임 간격이 고르지 않은 영상은 실제 간격의 평균이 그대로 쓰인다(page-analyze.js rateOf — 예: 30.2 · 41.6)
//  · 촬영 안내 문장의 「60프레임 이상으로 찍으세요」는 권하는 값이라 이것과 다르다
export const MIN_FPS = 50;

// 지난 기록과 이 비율(5%) 이상 달라야 「달라졌다」고 본다(흔들림 폭 합보다도 커야 한다)
export const MIN_CHANGE = 0.05;
export const MIN_CHANGE_PCT = Math.round(MIN_CHANGE * 100);

// 손이 가장 빠른 순간 후보가 둘: 다른 봉우리가 이 비율 이상 빠르고 이 시간(초) 이상 떨어짐 (analyze.js 투구 릴리스 · spread.js 「후보가 둘」 알림)
//  · 같은 영상에서 두 봉우리 비율이 0.86~0.98 이었고, 분석마다 임팩트로 고른 프레임이 62 · 23 으로 바뀌었다
export const RIVAL_RATIO = 0.8, RIVAL_GAP_S = 0.3;
