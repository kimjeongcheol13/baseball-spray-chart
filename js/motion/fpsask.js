// 실험 측정(구속 · 회전수)에 쓸 촬영 fps — 파일에 적힌 값, 못 읽으면 사람이 고른 값
//  · 재생 속도(최대 60)로 어림하지 않는다: 240fps 파일을 30 으로 계산하면 구속 범위가 8배 넓고 회전수는 저장이 막혔다(2026-12-19)
//  · 파일이 없으면(blob 없음) 묻지 않는다
import { fileFpsOnce } from './pose.js?v=55';
import { diagVideo } from './diaglog.js?v=1';

export const ASK_FPS = [30, 60, 120, 240];

const picked = new WeakMap();   // blob → 사람이 고른 fps

// 파일에 적힌 fps | null(못 읽음) — 분석과 같은 캐시(pose.js fileFpsOnce: 한 번만 읽고, 못 읽은 것은 다음에 다시 읽는다)
export const filedFps = (blob) => fileFpsOnce(blob);

export const pickedFps = (blob) => (blob && picked.get(blob)) || null;

// 물어야 하나: 파일이 있는데 fps 를 못 읽었고 아직 안 골랐다
//  · 읽는 데 필요한 파일(mp4box)을 못 받았으면 던진다 — 영상 탓이 아니니 사람에게 묻지 않는다
export async function needsFps(blob) {
  if (!blob || picked.has(blob)) return false;
  if (await filedFps(blob)) return false;
  diagVideo('expFps', { file: '(못 읽음)', from: '묻는 중' });
  return true;
}

export function pickFps(blob, fps) {
  if (!blob) return;
  picked.set(blob, fps);
  diagVideo('expFps', { fps, from: '사용자선택' });
}
