// 동작 분석 — 표를 엑셀(.xlsx)로 내려받는다. 파일 묶기는 기록 앱의 분석 엑셀(features/xlsxreport.js buildXlsx)을 그대로 쓴다(외부 라이브러리 없음)
//  · 여기서는 글자 · 숫자만 있는 시트를 만든다: 머리글 줄 · 첫 칸 고정, 거르기 단추, 칸 너비
import { buildXlsx } from '../features/xlsxreport.js?v=30';

const BAD = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;   // XML 에 넣을 수 없는 글자
const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const escape = (s) => String(s).replace(BAD, '').replace(/[&<>]/g, (c) => ENTITY[c]);
const colName = (c) => (c < 26 ? '' : String.fromCharCode(64 + Math.floor(c / 26))) + String.fromCharCode(65 + (c % 26));   // ponytail: ZZ(702칸)까지

function cellXml(v, r, c) {
  if (v === null || v === undefined || v === '') return '';
  const ref = `${colName(c)}${r + 1}`;
  return typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escape(v)}</t></is></c>`;
}

// 칸 너비(글자 수): 한글은 두 칸을 차지한다
const wide = (v) => [...String(v ?? '')].reduce((n, ch) => n + (ch > 'ÿ' ? 2 : 1), 0);
const widthOf = (cells, c) => Math.min(40, Math.max(8, wide(cells[0][c]), ...cells.slice(1).map((row) => wide(row[c]))) + 2);

// cells = [머리글, ...줄](글자 · 숫자 · null) → buildXlsx 가 읽는 시트 모양
function plainSheet(name, cells) {
  const cols = cells[0].map((_, c) => `<col min="${c + 1}" max="${c + 1}" width="${widthOf(cells, c)}" customWidth="1"/>`).join('');
  const rows = cells.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cellXml(v, r, c)).join('')}</row>`).join('');
  const pane = '<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>';
  return {
    name, charts: [], images: [], filter: [0, 0, cells.length - 1, cells[0].length - 1],
    xml: () => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><cols>${cols}</cols><sheetData>${rows}</sheetData>`
      + `<autoFilter ref="A1:${colName(cells[0].length - 1)}${cells.length}"/></worksheet>`,
  };
}

// sheets = [[시트 이름, cells]] → Blob
export const xlsxBlob = (sheets) => buildXlsx(sheets.map(([name, cells]) => plainSheet(name, cells)));

// SprayLab_모션_{이름}_{YYYYMMDD}.xlsx 로 내려받는다 → 파일 이름
export function downloadXlsx(title, sheets, now = new Date()) {
  const day = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const name = `SprayLab_모션_${title.replace(/[\\/:*?"<>|\s]+/g, '_')}_${day}.xlsx`;
  const url = URL.createObjectURL(xlsxBlob(sheets));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);   // 기록 앱 엑셀 저장(xlsxreport.js)과 같은 시간
  return name;
}
