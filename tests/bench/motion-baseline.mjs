#!/usr/bin/env node
// 동작 분석 160개 비교 — 코드를 고친 뒤 같은 영상의 숫자가 그대로인지 실제 화면에서 본다. CI 테스트가 아니다(영상이 저장소 밖에 있다)
//  재기:   node tests/bench/motion-baseline.mjs run <이름> [--site <다른 앱 폴더>] [--chromes 2]
//          중간에 멈춰도 된다 — 같은 명령을 다시 치면 빠진 것과 못 끝낸 것만 잰다
//  견주기: node tests/bench/motion-baseline.mjs compare <이름> [<이름2>]
//          기준과 견준다. 둘을 주면 둘끼리도. 끝난 영상이 160개가 아니거나 하나라도 다르면 종료 코드 1
//  영상 목록 · 기준 · 잰 것은 저장소 밖 <홈>/spraylab-baseline 에 둔다(SPRAYLAB_BASELINE 환경 변수로 바꾼다). 설명: docs/MOTION_BASELINE.md
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CLIPS, finished, judge, keyOf, parseRun } from './motion-diff.mjs';
import { runClips, serve } from './motion-run.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HOME = process.env.SPRAYLAB_BASELINE || path.join(os.homedir(), 'spraylab-baseline');
const LIST = path.join(HOME, 'all160.txt');              // 한 줄에 하나: 「bat|영상 경로」 또는 「pitch|영상 경로」
const BASELINE = path.join(HOME, 'baseline160.jsonl');
const runFile = (name) => path.join(HOME, 'runs', `${name}.jsonl`);

const readRun = (file) => {
  if (!fs.existsSync(file)) throw new Error(`파일이 없다: ${file}`);
  return parseRun(fs.readFileSync(file, 'utf8'));
};

function readList() {
  const jobs = fs.readFileSync(LIST, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => {
    const cut = line.indexOf('|');
    return { mode: line.slice(0, cut), clip: line.slice(cut + 1) };
  });
  const missing = jobs.filter((j) => !fs.existsSync(j.clip));
  if (jobs.length !== CLIPS) throw new Error(`영상 목록이 ${CLIPS}개가 아니라 ${jobs.length}개다: ${LIST}`);
  if (missing.length) throw new Error(`영상 파일 ${missing.length}개가 없다. 첫째: ${missing[0].clip}`);
  return jobs;
}

// 잰 코드의 지문 — 이어서 하다가 다른 코드로 잰 것이 한 파일에 섞이지 않게 한다
function codeOf(site) {
  const dir = path.join(site, 'js/motion'), h = createHash('sha256');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js')).sort()) h.update(f).update(fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r/g, ''));
  return h.digest('hex').slice(0, 12);
}

async function run(name, site, chromes) {
  const jobs = readList(), file = runFile(name), code = codeOf(site);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const before = fs.existsSync(file) ? readRun(file) : new Map();
  if ([...before.values()].some((r) => r.code !== code)) throw new Error(`「${name}」에는 다른 코드로 잰 것이 있다 — 다른 이름을 쓴다`);
  const left = jobs.filter((j) => { const r = before.get(keyOf(j)); return !r || !finished(r); });
  console.log(`${site} · 코드 ${code} · 잴 영상 ${left.length}/${jobs.length} · 크롬 ${chromes}개`);
  let done = 0;
  const save = (r) => {
    fs.appendFileSync(file, `${JSON.stringify({ ...r, code })}\n`);
    console.log(`  ${++done}/${left.length} ${path.basename(r.clip)} ${Math.round(r.ms / 1000)}초${finished(r) ? '' : ' ✘ 못 끝냄'}`);
  };
  const server = await serve(site);
  try { await runClips({ port: server.port, jobs: left, chromes, save }); } finally { server.close(); }
  const got = [...readRun(file).values()].filter(finished).length;
  console.log(`${got === CLIPS ? '✔' : '✘'} 끝난 영상 ${got}/${CLIPS}${got === CLIPS ? '' : ' — 같은 명령을 다시 치면 빠진 것만 잰다'}`);
  return got === CLIPS;
}

function compare(names) {
  const { ok, lines } = judge([['기준', readRun(BASELINE)], ...names.map((name) => [name, readRun(runFile(name))])]);
  console.log(lines.join('\n'));
  return ok;
}

async function main() {
  const { values, positionals: [command, ...names] } = parseArgs({ allowPositionals: true, options: { site: { type: 'string', default: ROOT }, chromes: { type: 'string', default: '1' } } });
  const chromes = Number(values.chromes);
  if (command === 'run' && names.length === 1 && Number.isInteger(chromes) && chromes > 0) return run(names[0], path.resolve(values.site), chromes);
  if (command === 'compare' && (names.length === 1 || names.length === 2)) return compare(names);
  console.error('사용법: motion-baseline.mjs run <이름> [--site <앱 폴더>] [--chromes 2]  |  compare <이름> [<이름2>]');
  return false;
}

try { process.exitCode = (await main()) ? 0 : 1; } catch (e) { console.error(`✘ ${e.message}`); process.exitCode = 1; }
