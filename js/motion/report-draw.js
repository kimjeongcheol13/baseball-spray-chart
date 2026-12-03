// 동작 분석 — 한 장 리포트 그리기(PNG 한 장, 폭 1080). 내용은 report.js 의 reportModel 그대로
//  · 기록 앱 공유 이미지와 같은 어두운 카드 · 글꼴 · 로고(js/features/imgkit.js)를 쓴다 — 두 앱 이미지가 한 브랜드로 보이게
//  · 위에서 아래로 칸을 하나씩 그리며 y 를 내려간다. 높이는 내용에 따라 달라서 넉넉한 캔버스에 그린 뒤 잘라 낸다
//  · 글 카드는 글을 먼저 쓰고 그 뒤(아래 층, destination-over)에 카드 바탕을 깐다 — 그래서 페이지 바탕도 맨 마지막에 아래 층으로 깐다
import { FONT, DARK as D, font, wordmark, drawWithFonts, dCard, dPill, dFoot } from '../features/imgkit.js?v=3';

const W = 1080, X = 48, CW = W - X * 2, IN = 36;   // 폭 · 바깥 여백 · 카드 폭 · 카드 안 여백
const MAX_H = 5000;                                 // 그리는 동안의 캔버스 높이(잘라 내기 전)
const PHOTO_MAX_H = 640;                            // 세로 영상도 사진 칸이 이보다 길어지지 않게
const GAP = 24;                                     // 카드 사이
const ROW_H = 64, RULE_UP = 44;                     // 숫자 한 줄 높이(작은 줄 없을 때) · 줄 사이 선은 다음 줄 기준선보다 이만큼 위
const POS_COLOR = { within: D.good, below: D.xbh, above: D.xbh, overlap: D.tx2 };
const TONE_COLOR = { good: D.good, warn: D.xbh, info: D.tx3 };

// 글을 maxW 안에 들어가게 줄로 나눈다. 띄어쓰기에서 먼저 끊고, 한 낱말이 너무 길면 글자에서 끊는다
export function wrap(c, text, maxW) {
  const lines = [];
  let line = '';
  for (const word of String(text).match(/\S+\s*|\s+/g) || []) {   // 낱말 + 뒤 공백 (뒤를 보는 정규식은 옛 iOS Safari 가 파일째 못 읽는다)
    if (c.measureText(line + word).width <= maxW) { line += word; continue; }
    if (line) lines.push(line.trimEnd());
    line = '';
    for (const ch of word) {
      if (line && c.measureText(line + ch).width > maxW) { lines.push(line); line = ''; }
      line += ch;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

// 여러 줄 글을 y(첫 줄 기준선)부터 쓰고 다음 기준선 y 를 돌려준다
function textBlock(c, text, x, y, maxW, size, color, weight = '500', lh = 1.5) {
  font(c, weight, size, FONT.kr); c.fillStyle = color; c.textAlign = 'left';
  for (const line of wrap(c, text, maxW)) { c.fillText(line, x, y); y += size * lh; }
  return y;
}

// 카드 안 제목 한 줄(top = 카드 위 끝). 제목 아래 첫 줄의 기준선 y 반환
function cardTitle(c, t, top) {
  font(c, '700', 24, FONT.kr); c.fillStyle = D.tx; c.textAlign = 'left';
  c.fillText(t, X + IN, top + IN + 20);
  return top + IN + 20 + 52;
}

// 이미 그린 것의 아래 층에 그린다(글 뒤 카드 바탕 · 맨 뒤 페이지 바탕)
function under(c, paint) {
  c.save(); c.globalCompositeOperation = 'destination-over'; paint(); c.restore();
}

// 글 카드: body(top) 가 내용을 그리고 내용의 아래 끝 y 를 돌려준다 → 그 높이로 카드 바탕을 내용 뒤에 깐다. 다음 칸 y 반환
function inCard(c, top, body) {
  const h = body(top) - top + IN;
  under(c, () => dCard(c, X, top, CW, h));
  return top + h + GAP;
}

function header(c, m, y) {
  wordmark(c, X, y + 26, 22, D.tx, D.acc);
  font(c, '500', 22, FONT.num); c.fillStyle = D.tx3; c.textAlign = 'right'; c.fillText(m.date, W - X, y + 26);
  font(c, '900', 52, FONT.kr); c.fillStyle = D.tx; c.textAlign = 'left'; c.fillText(m.title, X, y + 104);
  font(c, '500', 26, FONT.kr); c.fillStyle = D.tx2; c.fillText(m.who, X, y + 148);
  return y + 148 + 36;
}

// 동작 순간 사진(영상 + 뼈대). 사진이 없으면 칸을 그리지 않는다
function photoCard(c, m, photo, y) {
  if (!photo || !photo.width) return y;
  const s = Math.min(CW / photo.width, PHOTO_MAX_H / photo.height), w = photo.width * s, h = photo.height * s;
  dCard(c, X, y, CW, h, false, '#000');
  c.save(); c.beginPath(); c.rect(X, y, CW, h); c.clip();
  c.drawImage(photo, X + (CW - w) / 2, y, w, h);
  c.restore();
  dPill(c, `${m.event} 순간`, X + 20, y + 34, D.tx, 'rgba(10,12,17,0.72)', 'left', 18);
  return y + h + GAP;
}

function linesCard(c, m, y) {
  if (!m.lines.length) return y;
  return inCard(c, y, (top) => {
    let yy = cardTitle(c, '한눈에 보기', top);
    for (const l of m.lines) {
      c.fillStyle = TONE_COLOR[l.tone] || D.tx3; c.beginPath(); c.arc(X + IN + 6, yy - 8, 6, 0, Math.PI * 2); c.fill();
      yy = textBlock(c, l.text, X + IN + 24, yy, CW - IN * 2 - 24, 22, D.tx2) + 10;
    }
    return yy - 33;   // 마지막 줄 아래 여분(줄 간격 · 문단 간격)을 뺀 글 아래 끝
  });
}

// 숫자 한 줄: 왼쪽 이름 · 오른쪽 값(단위 · ±), 그 아래 참고 범위(위치 색) · 지난 기록 대비
function metricRow(c, row, y) {
  const right = X + CW - IN;
  font(c, '700', 24, FONT.kr); c.fillStyle = D.tx2; c.textAlign = 'left'; c.fillText(row.label, X + IN, y);
  const tail = ` ${row.spread ? row.spread + ' ' : ''}${row.unit}`;
  font(c, '500', 20, FONT.num); c.textAlign = 'right'; c.fillStyle = D.tx3; c.fillText(tail, right, y);
  const tw = c.measureText(tail).width;
  font(c, '600', 40, FONT.num); c.fillStyle = D.tx; c.fillText(row.value, right - tw, y);
  const sub = [row.ref && row.ref.text, row.delta].filter(Boolean);
  if (!sub.length) return y + ROW_H;
  font(c, '500', 19, FONT.kr); c.textAlign = 'left';
  let x = X + IN, sy = y + 34;
  if (row.ref) { c.fillStyle = POS_COLOR[row.ref.position] || D.tx3; c.fillText(row.ref.text, x, sy); x += c.measureText(row.ref.text).width; }
  if (row.delta) {
    let t = (row.ref ? '  ·  ' : '') + row.delta;
    if (x + c.measureText(t).width > X + CW - IN) { x = X + IN; sy += 28; t = row.delta; }   // 한 줄에 안 들어가면 다음 줄로
    c.fillStyle = D.tx3; c.fillText(t, x, sy);
  }
  return sy + ROW_H - 4;   // 작은 줄이 있으면 그만큼 더 내려간다
}

function metricsCard(c, m, y) {
  return inCard(c, y, (top) => {
    let yy = cardTitle(c, '숫자로 보기', top) + 12;
    m.rows.forEach((row, i) => {
      if (i) { c.fillStyle = D.line; c.fillRect(X + IN, yy - RULE_UP, CW - IN * 2, 1); }
      yy = metricRow(c, row, yy);
    });
    return yy - RULE_UP - 4;
  });
}

function sequenceCard(c, m, y) {
  return inCard(c, y, (top) => {
    const yy = cardTitle(c, '회전 순서 (최고 속도에 닿은 차례)', top) + 6;
    font(c, '700', 34, FONT.kr); c.fillStyle = D.tx; c.textAlign = 'left'; c.fillText(m.sequence.text, X + IN, yy);
    return textBlock(c, m.sequence.note, X + IN, yy + 46, CW - IN * 2, 20, D.tx3) - 24;
  });
}

// 선수용: 맨 위 한 줄(굵게) + 이름 · 문장 줄(화면 선수용과 같은 글, 단위 없음)
const TALK_LABEL_W = 210;   // 왼쪽 이름 칸 폭
function talkCard(c, m, y) {
  return inCard(c, y, (top) => {
    let yy = textBlock(c, m.talk.head.text, X + IN, top + IN + 34, CW - IN * 2, 38, m.talk.head.tone === 'warn' ? D.xbh : D.tx, '800', 1.4) + 30;
    m.talk.rows.forEach((row) => {
      c.fillStyle = D.line; c.fillRect(X + IN, yy - 40, CW - IN * 2, 1);
      font(c, '700', 24, FONT.kr); c.fillStyle = D.tx2; c.textAlign = 'left'; c.fillText(row.label, X + IN, yy);
      const color = row.tone === 'good' ? D.good : row.tone === 'warn' ? D.xbh : D.tx;
      yy = textBlock(c, row.text, X + IN + TALK_LABEL_W, yy, CW - IN * 2 - TALK_LABEL_W, 28, color) + 30;
    });
    return yy - 58;
  });
}

// 기록 앱 성적(같은 선수 · 이 기기에 저장된 경기). 없으면 칸을 그리지 않는다
function gameCard(c, m, y) {
  if (!m.game) return y;
  return inCard(c, y, (top) => {
    let yy = cardTitle(c, '경기 기록 (기록 앱)', top);
    for (const r of m.game.rows) {
      font(c, '700', 21, FONT.kr); c.fillStyle = D.tx2; c.textAlign = 'left'; c.fillText(r.label, X + IN, yy);
      font(c, '700', 24, FONT.kr); c.fillStyle = D.tx; c.textAlign = 'right'; c.fillText(r.value, X + CW - IN, yy);
      yy += 44;
    }
    for (const w of m.game.warnings) yy = textBlock(c, w, X + IN, yy + 4, CW - IN * 2, 18, D.xbh);
    return yy - 34;
  });
}

// 리포트를 그린 PNG 캔버스(폭 1080, 높이는 내용만큼) — photo = 동작 순간 캔버스 | null
export async function drawReport(model, photo) {
  const cv = document.createElement('canvas');
  let height = 0;
  const draw = () => {
    cv.width = W; cv.height = MAX_H;
    const c = cv.getContext('2d');
    let y = header(c, model, 44);
    y = photoCard(c, model, photo, y);
    const cards = model.audience === 'player' ? [talkCard, gameCard] : [linesCard, metricsCard, sequenceCard, gameCard];
    for (const card of cards) y = card(c, model, y);
    y = textBlock(c, model.note, X, y + 12, CW, 18, D.tx3) + 20;
    dFoot(c, W, y + 10, X);
    height = y + 48;
    under(c, () => { c.fillStyle = D.bg; c.fillRect(0, 0, W, MAX_H); });
  };
  await drawWithFonts(cv, draw);
  const out = Object.assign(document.createElement('canvas'), { width: W, height });
  out.getContext('2d').drawImage(cv, 0, 0);
  return out;
}
