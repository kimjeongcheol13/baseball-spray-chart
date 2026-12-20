#!/usr/bin/env python3
"""배포 전 최소 검사 (의존성 없음, python3 + node만 사용).

실패(배포 중단): JS 문법 오류 / HTML이 잘렸거나 script·style·주석이 안 닫힘 / index.html이 참조하는 로컬 파일 없음
경고(배포 계속): HTML 태그 짝 불일치(브라우저가 보정하므로) / js·css가 바뀌었는데 그것을 불러오는 html·js 의 ?v= 가 그대로 (CLAUDE.md 규칙)

사용: python3 .github/scripts/predeploy_check.py [이전커밋SHA]
"""
import glob, os, re, subprocess, sys
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.chdir(ROOT)
errors, warnings = [], []
in_gha = os.environ.get('GITHUB_ACTIONS') == 'true'


def err(msg, path=None):
    errors.append(msg)
    print(f"::error file={path}::{msg}" if in_gha and path else f"ERROR: {msg}")


def warn(msg, path=None):
    warnings.append(msg)
    print(f"::warning file={path}::{msg}" if in_gha and path else f"WARN: {msg}")


# ── 1. 모든 .js 문법 검사 ────────────────────────────────
MODULE_RE = re.compile(r'^\s*(import\s[^(]|export\s)', re.M)
js_files = sorted(p for p in glob.glob('**/*.js', recursive=True) if not p.startswith(('.git/', 'node_modules/')))
for path in js_files:
    src = open(path, encoding='utf-8').read()
    # ES 모듈(import/export)은 stdin + --input-type=module, 나머지는 일반 스크립트로 검사
    if MODULE_RE.search(src):
        cmd, kw = ['node', '--input-type=module', '--check'], {'input': src.encode('utf-8')}
    else:
        cmd, kw = ['node', '--check', path], {}
    r = subprocess.run(cmd, capture_output=True, **kw)
    if r.returncode != 0:
        err(f"JS 문법 오류: {path}\n{r.stderr.decode('utf-8', 'replace').strip()}", path)
print(f"[1/4] JS 문법: {len(js_files)}개 검사")

# ── 2. HTML 파싱 (태그 짝 검사) ──────────────────────────
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'}
RAW = {'script', 'style'}


class Balance(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.problems = [], []

    def handle_starttag(self, tag, attrs):
        if tag not in VOID:
            self.stack.append((tag, self.getpos()[0]))

    def handle_startendtag(self, tag, attrs):
        pass

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        if self.stack and self.stack[-1][0] == tag:
            self.stack.pop()
        elif any(t == tag for t, _ in self.stack):
            while self.stack and self.stack[-1][0] != tag:
                t, ln = self.stack.pop()
                self.problems.append(f"<{t}> (줄 {ln}) 가 닫히지 않음")
            self.stack.pop()
        else:
            self.problems.append(f"</{tag}> (줄 {self.getpos()[0]}) 에 짝이 되는 여는 태그 없음")


html_files = sorted(glob.glob('*.html'))
for path in html_files:
    text = open(path, encoding='utf-8').read()
    p = Balance()
    try:
        p.feed(text)
        p.close()
    except Exception as e:  # noqa: BLE001
        err(f"HTML 파싱 실패: {path}: {e}", path)
        continue
    # 치명적: 문서가 잘렸거나 raw-text 영역이 안 닫혀 뒤쪽이 통째로 삼켜지는 경우
    if '</html>' not in text.lower():
        err(f"HTML이 잘렸거나 </html> 이 없음: {path}", path)
    if re.search(r'<!--(?:(?!-->).)*\Z', re.sub(r'<!--.*?-->', '', text, flags=re.S), re.S):
        err(f"닫히지 않은 HTML 주석: {path}", path)
    for t, ln in p.stack:
        if t in RAW:
            err(f"<{t}> (줄 {ln}) 가 닫히지 않음: {path}", path)
    # 경고: 일반 태그 짝 불일치 (브라우저가 보정해 렌더링하므로 배포는 막지 않음)
    for t, ln in p.stack:
        if t not in RAW:
            p.problems.append(f"<{t}> (줄 {ln}) 가 닫히지 않음")
    if p.problems:
        warn(f"HTML 태그 짝 불일치 {path}: " + " / ".join(p.problems[:5]), path)
print(f"[2/4] HTML 파싱: {len(html_files)}개 검사")

# ── 3. index.html이 참조하는 로컬 js/css 존재 확인 ───────
index = open('index.html', encoding='utf-8').read()
REF_RE = re.compile(r'<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"', re.I)
refs = []
for ref in REF_RE.findall(index):
    if re.match(r'^(?:[a-z][a-z0-9+.-]*:|//|#)', ref, re.I):
        continue  # 외부 URL, data:, 앵커
    refs.append(ref)
    path = ref.split('?')[0].split('#')[0]
    if not os.path.isfile(path):
        err(f"index.html이 참조하는 파일이 없음: {path}", 'index.html')
print(f"[3/4] index.html 로컬 참조: {len(refs)}개 확인")

# ── 4. ?v= 경고 ─────────────────────────────────────────
# 바뀐 js/css 를 불러오는 곳(루트 *.html 의 src/href · js 의 import · 'js/...?v=' 문자열)은 ?v= 가 이전과 달라야 한다.
# 불러오는 파일도 그래서 바뀌므로 같은 검사가 위로 이어진다(motion.html → js/motion/app.js → … 까지).
VREF_RE = re.compile(r"""["']([A-Za-z0-9_./-]+\.(?:js|mjs|css))\?v=([^"'&#]+)["']""")


def vrefs(path, text):
    """text 안의 ?v= 참조 → {(대상 경로, 버전)}. ./ ../ 는 path 기준, 나머지는 사이트 루트(페이지) 기준."""
    out = set()
    for ref, v in VREF_RE.findall(text):
        base = os.path.dirname(path) if ref.startswith(('./', '../')) else ''
        out.add((os.path.normpath(os.path.join(base, ref)).replace(os.sep, '/'), v))
    return out


before = sys.argv[1] if len(sys.argv) > 1 else ''
if not before or set(before) == {'0'}:
    print("[4/4] ?v= 검사 건너뜀 (비교할 이전 커밋 없음)")
else:
    def git(*a):
        return subprocess.run(['git', *a], capture_output=True, text=True, encoding='utf-8', errors='replace')

    changed = git('diff', '--name-only', before, 'HEAD')
    if changed.returncode != 0:
        print("[4/4] ?v= 검사 건너뜀 (이전 커밋을 읽을 수 없음)")
    else:
        targets = {f for f in changed.stdout.split() if re.match(r'^(js|css|vendor)/.*\.(js|mjs|css)$', f)}
        # 불러오는 곳 = 루트 *.html · 배포되는 js/ · sw.js (tests/ 같은 곳의 'js/x.js?v=' 문자열은 빼야 헛경고가 안 난다)
        loaders = html_files + [p for p in (q.replace(os.sep, '/') for q in js_files) if p.startswith('js/')] + ['sw.js']
        n, versioned = 0, set()
        for path in loaders:
            refs = vrefs(path, open(path, encoding='utf-8').read())
            versioned |= {f for f, _ in refs}
            now = {r for r in refs if r[0] in targets}
            if not now:
                continue
            old = git('show', f'{before}:{path}')
            if old.returncode != 0:
                continue  # 새로 생긴 파일은 처음 불러오는 것이라 캐시 걱정이 없다
            n += len(now)
            for f, v in sorted(now & vrefs(path, old.stdout)):
                warn(f"{f} 이(가) 바뀌었는데 {path} 의 ?v={v} 가 그대로입니다 (CLAUDE.md ?v= 규칙)", path)
        # ?v= 없이 불러오는 파일(예: '../constants.js')은 sw.js 캐시 이름을 올려야 새로 받는다
        if 'sw.js' not in changed.stdout.split():
            for f in sorted(f for f in targets - versioned if os.path.isfile(f)):  # 지운 파일은 빼고
                if not f.startswith('vendor/'):  # vendor 는 폴더 이름에 버전이 있다
                    warn(f"{f} 이(가) 바뀌었는데 ?v= 없이 불러오는 파일입니다 — sw.js CACHE_NAME 을 올렸는지 확인", f)
        print(f"[4/4] ?v= 검사: 바뀐 js/css {len(targets)}개 · 불러오는 참조 {n}개 확인")

print(f"\n결과: 오류 {len(errors)}건, 경고 {len(warnings)}건")
sys.exit(1 if errors else 0)
