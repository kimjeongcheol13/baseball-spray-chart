// 동작 분석 화면 — 「한 장 리포트 저장」 버튼: 지금 분석을 투수판 · 타자판 리포트 PNG 한 장으로 내려받는다
//  · 내용 = report.js, 그리기 = report-draw.js. 이 파일은 화면 상태에서 재료를 모으고 내려받기만 한다
//  · 서버로는 아무것도 보내지 않는다
import { track } from './usage.js?v=1';
import { drawOverlay } from './overlay.js?v=7';
import { loadLog } from './store.js?v=4';
import { summarize } from './metrics.js?v=5';
import { readPlayers, rootOf, namesOf } from './players.js?v=1';
import { readGames, gameStats } from './gamelink.js?v=1';
import { reportModel, reportFileName, pickRecords } from './report.js?v=4';
import { drawReport } from './report-draw.js?v=1';
import { cautionOf } from './page-results.js?v=10';
import { seekToFrame } from './page-core.js?v=6';
import { el, state, sideText } from './page.js?v=8';

const SEEK_WAIT_MS = 2000;   // 동작 순간으로 옮긴 영상이 그 장면을 그릴 때까지 기다리는 최대 시간
const STILL_H = 720;         // 영상이 없을 때(다른 기기에서 온 기록) 뼈대만 그리는 사진 높이

// 지금 분석의 저장 기록 · 같은 선수의 지난 기록 (규칙은 report.js pickRecords)
function records(r, name) {
  const c = state.clip, links = readPlayers();
  const cur = { mode: r.mode, hand: r.hand, metrics: summarize(r), range: { start: c.start, end: c.start + c.frames.length / c.hz } };
  return { ...pickRecords(loadLog(), cur, name, links), links };
}

// 기록 앱의 같은 선수 성적 | null (이름이 없거나 못 읽으면 칸을 뺀다)
function gameOf(r, name, links) {
  if (!name) return null;
  try { return gameStats(readGames(), namesOf(links, rootOf(links, name)), r.mode); } catch (e) { console.warn('[motion] 리포트: 기록 앱 경기를 읽지 못했어요', e); return null; }
}

// 영상이 frame 장면을 그릴 때까지 기다린다(이미 그 자리면 바로)
function waitSeek(video) {
  return new Promise((done) => {
    const t = setTimeout(done, SEEK_WAIT_MS);
    video.addEventListener('seeked', () => { clearTimeout(t); done(); }, { once: true });
  });
}

// 임팩트 · 릴리스 순간 사진(영상 + 뼈대) 캔버스 | null. 영상이 없거나 그 장면으로 못 옮겼으면 뼈대만(다른 장면에 뼈대를 겹치지 않게)
async function eventPhoto(r) {
  const c = state.clip, i = r.events.main, frame = c && i !== null ? c.frames[i] : null;
  if (!frame) return null;
  const v = el.video;
  let hasVideo = !!v.videoWidth;
  if (hasVideo) {
    v.pause();   // 「동작 재생」 중이면 옮긴 뒤에도 영상이 흘러간다
    const wait = waitSeek(v);
    seekToFrame(i);
    await wait;
    hasVideo = Math.abs(v.currentTime - (c.start + (i + 0.5) / c.hz)) < 0.5 / c.hz;
  } else seekToFrame(i);
  const h = hasVideo ? v.videoHeight : STILL_H, w = hasVideo ? v.videoWidth : Math.round(STILL_H * c.aspect);
  const out = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const layer = Object.assign(document.createElement('canvas'), { width: w, height: h });
  drawOverlay(layer.getContext('2d'), w, h, { frame, hand: r.hand });
  const o = out.getContext('2d');
  if (hasVideo) o.drawImage(v, 0, 0, w, h);
  o.drawImage(layer, 0, 0);
  return out;
}

function download(canvas, fileName) {
  return new Promise((done, fail) => canvas.toBlob((blob) => {
    if (!blob) { fail(new Error('toBlob')); return; }
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    done();
  }, 'image/png'));
}

export async function saveReport() {
  const r = state.result;
  if (!r) return;
  track('motion_report');
  el.report.disabled = true;
  el.saveMsg.textContent = '리포트를 만들고 있어요…';
  try {
    const name = el.player.value.trim(), { self, prev, links } = records(r, name);
    const at = self ? new Date(self.at) : new Date();
    const model = reportModel({ result: r, spread: state.spread, prev, caution: cautionOf(r), name, side: sideText(r.mode, r.hand), at, stats: gameOf(r, name, links) });
    await download(await drawReport(model, await eventPhoto(r)), reportFileName(r.mode, at));
    el.saveMsg.textContent = '리포트 이미지를 내려받았어요.';
  } catch (err) {
    console.warn('[motion] 리포트를 만들지 못했어요', err);
    el.saveMsg.textContent = '리포트를 만들지 못했어요.';
  } finally {
    el.report.disabled = false;
  }
}
