// 동작 분석 테스트가 같이 쓰는 가짜 영상 파일과 화면 — import('/tests/fake-video.js')
const source = async (path) => (await fetch(path)).text();
const urlIn = (code, name) => code.match(new RegExp(name.replace('.', '\\.') + '\\?v=\\d+'))[0];

// 메모리에서 바로 읽는 Blob: 진짜 Blob 은 읽기를 다른 프로세스에 맡기는데, 그 사이 가상 시계가 수십 초씩 앞서가 GitHub 에서 예산(600초)을 다 썼다
function bytesOf(part) { return part instanceof MemoryBlob ? part.bytes : part; }
export function MemoryBlob(parts, options) {
  this.bytes = new Uint8Array(parts.reduce(function (n, part) { return n + bytesOf(part).length; }, 0));
  parts.reduce(function (at, part) { this.bytes.set(bytesOf(part), at); return at + bytesOf(part).length; }.bind(this), 0);
  this.size = this.bytes.length;
  this.type = (options && options.type) || '';
}
MemoryBlob.prototype.slice = function (from, to) { return new MemoryBlob([this.bytes.slice(from, to)]); };
MemoryBlob.prototype.arrayBuffer = async function () { return this.bytes.slice().buffer; };
// ── 영상 파일 만들기 ──
export function u16(n) { return [(n >> 8) & 255, n & 255]; }
function u32(n) { return u16(n >>> 16).concat(u16(n & 65535)); }
function zeros(n) { return new Array(n).fill(0); }
function text(s) { return s.split('').map(function (c) { return c.charCodeAt(0); }); }
function box(type, parts) { var body = [].concat.apply([], parts); return u32(8 + body.length).concat(text(type), body); }
// 화면 행렬: [a, b, c, d] 로 돌린다
function matrix(m) { return [].concat(u32(m[0] * 65536), u32(m[1] * 65536), u32(0), u32(m[2] * 65536), u32(m[3] * 65536), zeros(12), u32(0x40000000)); }
var FLAT = matrix([1, 0, 0, 1]);
function keyBox(count, every) {
  var keys = [];
  for (var n = 1; n <= count; n += every) keys.push(u32(n));
  return box('stss', [u32(0), u32(keys.length)].concat(keys));
}
// 프레임 그림은 없고 목록만 있는 mp4: 1초에 fps 장, count 장 · 그때의 window.Blob 으로 만든다 · keyEvery 장마다 키프레임(없으면 모두 키프레임) · turned = 돌림 표시 [a, b, c, d]
export function mp4(fps, count, keyEvery, turned) {
  var avcC = box('avcC', [[1, 0x42, 0, 0x1e, 0xff, 0xe1], u16(4), [0x67, 0x42, 0, 0x1e], [1], u16(2), [0x68, 0xce]]);
  var avc1 = box('avc1', [zeros(6), u16(1), zeros(16), u16(320), u16(240), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(24), [255, 255], avcC]);
  var stbl = box('stbl', [
    box('stsd', [u32(0), u32(1), avc1]), box('stts', [u32(0), u32(1), u32(count), u32(1000)]),
    box('stsc', [u32(0), u32(1), u32(1), u32(count), u32(1)]), box('stsz', [u32(0), u32(1), u32(count)]), box('stco', [u32(0), u32(1), u32(0)]),
    keyEvery ? keyBox(count, keyEvery) : [],
  ]);
  var dinf = box('dinf', [box('dref', [u32(0), u32(1), box('url ', [u32(1)])])]);
  var mdia = box('mdia', [
    box('mdhd', [u32(0), u32(0), u32(0), u32(fps * 1000), u32(count * 1000), u16(0x55c4), u16(0)]),
    box('hdlr', [u32(0), u32(0), text('vide'), zeros(12), [0]]), box('minf', [box('vmhd', [u32(1), zeros(8)]), dinf, stbl]),
  ]);
  var tkhd = box('tkhd', [u32(3), u32(0), u32(0), u32(1), u32(0), u32(1000), zeros(16), turned ? matrix(turned) : FLAT, u32(320 << 16), u32(240 << 16)]);
  var mvhd = box('mvhd', [u32(0), u32(0), u32(0), u32(1000), u32(1000), u32(65536), u16(256), zeros(10), FLAT, zeros(24), u32(2)]);
  return new Blob([new Uint8Array([].concat(box('ftyp', [text('isom'), u32(0), text('isom')]), box('moov', [mvhd, box('trak', [tkhd, mdia])])))], { type: 'video/mp4' });
}

// ── 화면 ──
// motion.html 을 넣은 틀 → { win, load(파일 이름) }. base = 모듈을 부를 곳 · stubs = { 주소: 그 대신 쓸 모듈 코드 }
export async function openPage(base, stubs = {}) {
  var frame = document.createElement('iframe');
  var loaded = new Promise(function (r) { frame.addEventListener('load', r); });
  var imports = {};
  Object.keys(stubs).forEach(function (url) { imports[location.origin + url] = 'data:text/javascript,' + encodeURIComponent(stubs[url]); });
  var head = '<base href="/"><script type="importmap">' + JSON.stringify({ imports: imports }) + '</script>';
  frame.srcdoc = (await source('/motion.html')).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<head[^>]*>/, function (tag) { return tag + head; });
  document.body.append(frame);
  await loaded;
  var win = frame.contentWindow, app = await source('/js/motion/app.js');
  win.Blob = MemoryBlob;
  return { frame: frame, win: win, load: function (name) { return win.eval('import("' + base + urlIn(app, name) + '")'); } };
}
export function giveVideo(page, blob) {
  Object.defineProperty(page.el.video, 'videoWidth', { value: 320 });
  Object.defineProperty(page.el.video, 'videoHeight', { value: 240 });
  page.state.file = { blob: blob, name: 'a.mp4', size: blob.size, sig: 'a' };
  page.state.range = { start: 0, end: 0.2 };
}

// ── 멈추는 디코더 ──
// 가짜 VideoDecoder 를 만든다. plan = 디코더를 새로 만들 때마다 앞에서 하나씩 꺼내 쓰는 말썽(마지막 것은 되풀이한다)
//  · { stallAfter: n } n장을 내놓고 영영 조용하다 · { breakAfter: n } n장 뒤에 오류를 낸다 · { drop: n } n번째(0부터) 장을 빼먹는다 · {} 멀쩡하다
//  · paint(시각 µs) = 그 프레임의 그림(없으면 그림 없이 시각만) — 설정의 rotation 만큼 돌려 보이는 프레임으로 내놓는다
//  · deaf = rotation 을 모르는 브라우저(사파리 등)처럼: 그 값을 무시하고 누운 채 내놓는다
export function fakeDecoder(plan, paint, deaf) {
  class Fake extends EventTarget {
    static async isConfigSupported({ rotation = 0, ...config }) { return { supported: true, config: deaf ? config : { ...config, rotation } }; }
    constructor({ output, error }) {
      super();
      this.act = plan.length > 1 ? plan.shift() : plan[0];
      Object.assign(this, { output, error, state: 'unconfigured', decodeQueueSize: 0, given: 0, line: Promise.resolve() });
      Fake.made++;
    }
    configure({ rotation = 0 }) { this.state = 'configured'; this.rotation = deaf ? 0 : rotation; }
    close() { this.state = 'closed'; }
    get silent() { return this.given >= (this.act.stallAfter ?? Infinity) || this.state === 'closed'; }
    decode({ timestamp, type }) {
      if (!this.fed && type !== 'key') throw new DOMException('A key frame is required', 'DataError');   // 진짜 장치처럼 키프레임부터만 받는다
      this.fed = true;
      this.line = this.line.then(() => this.give(timestamp));
    }
    give(timestamp) {
      if (this.silent) return;
      if (this.given === this.act.breakAfter) { this.close(); this.error(new DOMException('Decoder failure', 'EncodingError')); return; }
      if (this.given++ === this.act.drop) return;
      const size = { displayWidth: 320, displayHeight: 240 };
      this.output(paint ? new VideoFrame(paint(timestamp), { timestamp, rotation: this.rotation }) : { timestamp, ...size, close() {} });
    }
    flush() { return this.line.then(() => (this.silent ? new Promise(() => {}) : undefined)); }
  }
  Fake.made = 0;
  return Fake;
}
