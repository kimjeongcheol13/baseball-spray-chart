// 게시물 목록 — 게시 날짜는 맨 아래 DAYS(직접 적은 날) · SLOTS(매주 요일 칸)
// 숫자는 전부 data.js 의 가짜 데이터에서 계산한다. 사람 이름 대신 별명·등번호만 쓴다.
(() => {
  const { G, S, K } = window;

  // ── 등장인물 (가짜) ───────────────────────────────────
  const P1 = G.pitcher(217, {
    name: '에이스', num: 17, team: '샘플 블루스', opp: 'vs 샘플 레즈', date: '10.26', pa: 25,
    aim: { '직구': [.52, .36], '슬라이더': [.74, .7], '커브': [.48, .82], '체인지업': [.32, .72] },
    mix: c => (!c.b && !c.s) ? [['직구', 6], ['슬라이더', 1.5], ['커브', 2]] : c.s === 2 ? [['슬라이더', 6], ['직구', 2], ['커브', 1.5], ['체인지업', 1]]
      : c.b > c.s ? [['직구', 7], ['체인지업', 2], ['슬라이더', 1]] : [['직구', 4], ['슬라이더', 3], ['커브', 2], ['체인지업', 1]],
  });
  const B2 = G.batter(533, { name: '거포', num: 24, hand: 'R', pa: 110, pull: .42, gb: .42, hot: [1.5, 1.2, 1, 1.3, 1.1, .9, 1, .8, .3] });
  const B3 = G.batter(143, { name: '막내', num: 11, hand: 'L', pa: 80, pull: .5, gb: .45, hot: Array(9).fill(1), first: 1.7, firstSwing: .75 });

  const sl1 = { a: P1.share(P1.m0, '슬라이더'), b: P1.share(P1.m2, '슬라이더') };
  const sl2S = P1.ps.filter(p => p.pt === '슬라이더' && p.c.s === 2), low2S = sl2S.filter(p => p.y > .6).length, out2S = sl2S.filter(p => !(p.x > .25 && p.x < .75 && p.y > .18 && p.y < .82)).length;
  const times = (a, b) => (b / a).toFixed(1).replace(/\.0$/, '');
  const b2w = B2.grid[8], b2h = B2.grid.reduce((m, g, i) => g.v > B2.grid[m].v ? i : m, 0);
  const CELL = ['몸쪽 높은', '가운데 높은', '바깥쪽 높은', '몸쪽 가운데', '한가운데', '바깥쪽 가운데', '몸쪽 낮은', '가운데 낮은', '바깥쪽 낮은'];
  const fullPA = P1.fullK[1] || P1.fullK[0], lastP = fullPA.at(-1);

  // ── 앱 기능 소개 — 앱 화면은 shots/ (node social/gen/appshots.mjs 가 샘플 모드로 찍는다) ──
  // S.shot(이름, [x, y, w, h]) — 앱 화면은 CSS px(폭 390) 단위, 저장 이미지는 그림 픽셀 단위
  const nx = '넘겨서 더 보기 →';
  // 릴스 장면: 꼬리표 · 앱 화면 · 훑는 칸 a → b · 자막(= 음성)
  const TOUR = [
    { l: '경기 중', shot: 'rec', a: [0, 200, 390], b: [0, 300, 390], say: ['경기 중에는 타구가 떨어진 곳을', '한 번 누르면 됩니다'] },
    { l: '경기 리포트', shot: 'report', a: [0, 40, 390], b: [0, 330, 390], say: ['경기가 끝나면 리포트가 바로 나옵니다', '점수, 팀 타격, 타구 방향까지'] },
    { l: '선수 카드', shot: 'card', a: [0, 0, 1080], b: [0, 620, 1080], say: ['선수마다 카드 한 장', '단톡방에 바로 보내세요'] },
    { l: '리그 기록지', shot: 'sheet', a: [0, 0, 820], b: [0, 0, 1588], say: ['리그 기록지도 A4 한 장으로', '인쇄까지 됩니다'] },
    { l: '선수 분석', shot: 'bat', a: [0, 360, 390], b: [0, 2300, 390], say: ['기록이 쌓이면', '선수마다 시즌 성적이 정리됩니다'] },
  ];
  const SCOUT = [
    { l: '상대 타자 리포트', shot: 'scout', a: [0, 300, 390], b: [0, 340, 390], say: ['상대 타자를 고르면', '위협도와 성적이 한눈에'] },
    { l: '공략 포인트', shot: 'scout', a: [0, 600, 390], b: [0, 650, 390], say: ['공략 포인트를 먼저 알려 줍니다', '결정구, 조심할 카운트까지'] },
    { l: '코스별 결과', shot: 'scout', a: [0, 1100, 390], b: [0, 1140, 390], say: ['코스별 결과를 보고', '어디로 던질지 정하고'] },
    { l: '수비 위치', shot: 'scout', a: [0, 2540, 390], b: [0, 2640, 390], say: ['타구 방향을 보고', '수비 위치까지 정하세요'] },
  ];
  const says = (first, sc, last) => [first, ...sc.map(x => x.say.join(' ') + '.'), last];

  window.ITEMS = [
    {
      id: 'c1', format: 'carousel', theme: 'v2', type: 'F', topic: '경기 하나 기록하면 나오는 다섯 가지',
      hook: '경기 하나 기록하면 이게 다 나옵니다',
      facts: ['경기 리포트(점수 · 팀 타격 · 타구 방향 · 오늘의 선수)', '리그 기록지 A4 한 장(인쇄 가능)', '오더지(타순 · 수비 위치 · 등번호)', '선수별 시즌 분석', '선수 카드 이미지(단톡방 공유)'],
      slides: () => [
        S.app({ chip: 'SprayLab 사용법', page: '1 / 7', h1: '경기 하나 기록하면<br><em>이게 다</em> 나옵니다', sub: '리포트 · 기록지 · 오더지 · 선수 분석 · 선수 카드', vis: S.shot('report', [0, 40, 390, 306]), next: nx }),
        S.app({ chip: '① 경기 리포트', page: '2 / 7', h1: '경기가 끝나면<br>리포트가 바로', sub: '점수 · 팀 타격 · 타구 방향 · 오늘의 선수', vis: S.shot('report', [0, 355, 390, 300]), next: nx }),
        S.app({ chip: '② 리그 기록지', page: '3 / 7', h1: '종이 기록지 그대로<br>A4 한 장', sub: '타석마다 결과 · 이닝별 점수 · 인쇄까지', vis: S.shot('sheet', [0, 0, 1588, 1270]), next: nx }),
        S.app({ chip: '③ 오더지', page: '4 / 7', h1: '라인업만 넣으면<br>오더지 완성', sub: '타순 · 수비 위치 · 등번호 · 후보 선수', vis: S.shot('order', [0, 0, 1588, 1270]), next: nx }),
        S.app({ chip: '④ 선수 분석', page: '5 / 7', h1: '타자마다<br>시즌 성적이 쌓입니다', sub: '타율 · 출루율 · wOBA · 오늘 기록', vis: S.shot('bat', [0, 360, 390, 300]), next: nx }),
        S.app({ chip: '⑤ 선수 카드', page: '6 / 7', h1: '선수마다<br>카드 한 장', sub: '단톡방에 이미지로 바로 공유', vis: S.shot('card', [0, 0, 1080, 1320], 560), next: nx }),
        S.cta({ chip: 'SprayLab', page: '7 / 7', h1: '기록은 탭,<br>정리는 자동', steps: ['경기 중에 타구를 탭 한 번', '경기가 끝나면 리포트 · 기록지가 자동으로', '단톡방에 이미지로 바로 공유'] }),
      ],
    },
    {
      id: 'r1', format: 'reel', theme: 'v2', type: 'F', topic: '경기 끝나면 리포트가 자동으로 — 앱 화면 둘러보기', reel: 'app',
      hook: '경기 끝나면 리포트가 자동으로', chip: 'SprayLab 사용법', hookHtml: '경기 끝나면<br>리포트가<br><em>자동으로</em>', sub: '탭 몇 번이면 정리 끝', introShot: ['report', [0, 40, 390, 172]],
      endHtml: '기록은 탭 몇 번,<br>정리는 <em>SprayLab</em>',
      facts: ['경기 중: 타구가 떨어진 곳을 한 번 탭', '경기 리포트 · 선수 카드 · 리그 기록지 · 선수 분석이 자동으로', '음성: AI 목소리'],
      scenes: TOUR, says: says('경기 끝나면 리포트가 자동으로 나옵니다.', TOUR, '기록은 탭 몇 번, 정리는 스프레이랩. 기본 무료입니다.'),
    },
    {
      id: 'i1', format: 'image', theme: 'v2', type: 'F', topic: '경기 끝나면 선수마다 카드 한 장',
      hook: '오늘 경기, 선수마다 카드 한 장',
      facts: ['경기가 끝나면 선수별 카드 이미지(타석 · 타율 · 출루율 · 장타율 · OPS · 타구 위치 · 타석 결과)', '단톡방 · 스토리에 바로 공유'],
      slides: () => [S.app({ chip: '선수 카드', h1: '오늘 경기,<br>선수마다 <em>카드 한 장</em>', sub: '타석 결과 · 타구 위치 · 오늘 성적', vis: S.shot('card', [0, 0, 1080, 1320], 560) })],
    },
    {
      id: 'c2', format: 'carousel', theme: 'v2', type: 'F', topic: '기록 화면 한 장으로 경기 기록 끝',
      hook: '경기 기록, 화면 한 장이면 끝',
      facts: ['타구가 떨어진 곳을 탭 → 결과 선택', '점수판 · 이닝 · 안타 수 자동', '볼 · 스트라이크 · 아웃도 같은 화면'],
      slides: () => [
        S.app({ chip: 'SprayLab 사용법', page: '1 / 5', h1: '경기 기록,<br>화면 <em>한 장</em>이면 끝', sub: '점수판 · 타순 · 타구 · 볼카운트', vis: S.shot('rec', [0, 40, 390, 306]), next: nx }),
        S.app({ chip: '① 타구', page: '2 / 5', h1: '타구가 떨어진 곳을<br>한 번 누르면 끝', sub: '안타 · 장타 · 홈런 · 아웃이 차트에 쌓입니다', vis: S.shot('rec', [0, 285, 390, 306]), next: nx }),
        S.app({ chip: '② 점수판', page: '3 / 5', h1: '이닝 · 점수 · 안타는<br>알아서 올라갑니다', sub: '경기 운영을 켜면 타순 · 아웃 · 이닝도 자동', vis: S.shot('rec', [0, 50, 390, 215]), next: nx }),
        S.app({ chip: '③ 볼카운트', page: '4 / 5', h1: '볼 · 스트라이크 · 아웃도<br>같은 화면에서', sub: '타자를 고르면 이번 경기 지표도 바로', vis: S.shot('rec', [0, 590, 390, 210]), next: nx }),
        S.cta({ chip: 'SprayLab', page: '5 / 5', h1: '오늘 경기부터<br>바로 써 보세요', steps: ['타석에 선 타자를 고르고', '타구가 떨어진 곳을 탭', '결과를 고르면 나머지는 자동'] }),
      ],
    },
    {
      id: 'r2', format: 'reel', theme: 'v2', type: 'D', topic: '한 경기 → 다섯 경기 → 시즌, 기록이 쌓이는 모습',
      hook: `1경기 ${Math.round(B3.bip.length / 14)}개, 14경기면?`, reel: 'season', subject: 'B3', chip: '기록이 쌓이면',
      says: ['한 경기 타구는 몇 개 안 됩니다.', '한 경기, 다섯 경기, 그리고 시즌 열네 경기. 쌓일수록 습관이 보입니다.', '기록은 탭 몇 번, 남는 건 한 시즌. 스프레이랩.'],
      facts: [`가상의 좌타자 '막내' 시즌 ${B3.pa}타석`, `인플레이 타구 ${B3.bip.length}개가 쌓이는 과정`, '기록은 경기마다 탭 몇 번'],
    },
    {
      id: 'i2', format: 'image', theme: 'v2', type: 'C', topic: '경기 전 단톡방에 올리는 투수 리포트 한 장 (앱에서 저장한 그대로)',
      hook: '상대 투수, 이 한 장이면 정리 끝',
      facts: ['투수 분석 → 「투수 리포트 이미지로 저장」 한 번', '스트라이크% · 초구 S% · 삼진% · 볼넷% · 피안타율', '카운트별 구종 · 구종별 위치', '가상의 투수 · 예시 데이터'],
      slides: () => [`<img src="shots/pitrep.jpg" style="position:absolute;inset:0;width:1080px;height:1350px"><div class="tag" style="bottom:30px;right:auto;left:50%;transform:translateX(-50%)">예시 데이터</div>`],
    },
    {
      id: 'c3', format: 'carousel', theme: 'v2', type: 'F', topic: '분석 탭 둘러보기 — 타자 · 투수 · 팀',
      hook: '기록이 쌓이면 분석은 알아서',
      facts: ['타자: 성적을 문장으로 정리(이런 타자예요)', '투수: 분석 요약 · 구종 구성 · 결정구', '팀: 리더보드 · 경기 결과', '분석 엑셀 · 이미지 저장'],
      slides: () => [
        S.app({ chip: 'SprayLab 분석', page: '1 / 5', h1: '기록이 쌓이면<br>분석은 <em>알아서</em>', sub: '타자 · 투수 · 팀 · 비교 · 스카우트', vis: S.shot('team', [0, 320, 390, 306]), next: nx }),
        S.app({ chip: '① 타자', page: '2 / 5', h1: '이 타자는<br>어떤 타자인가', sub: '숫자를 문장으로 정리해 줍니다', vis: S.shot('bat', [0, 2300, 390, 306]), next: nx }),
        S.app({ chip: '② 투수', page: '3 / 5', h1: '제구 · 결정구 ·<br>맞으면 위험한 공', sub: '투구를 기록하면 투수 분석이 나옵니다', vis: S.shot('pit', [0, 1076, 390, 306]), next: nx }),
        S.app({ chip: '③ 팀', page: '4 / 5', h1: '팀 리더보드와<br>경기 결과', sub: 'OPS · wOBA · 타율 순위', vis: S.shot('team', [0, 1385, 390, 306]), next: nx }),
        S.cta({ chip: 'SprayLab', page: '5 / 5', h1: '분석은<br>기록만 하면 자동', steps: ['경기마다 타석 결과를 탭', '타자 · 투수 · 팀 분석이 자동으로', '분석 엑셀 · 이미지로 내보내기'] }),
      ],
    },
    {
      id: 'r3', format: 'reel', theme: 'v2', type: 'F', topic: '상대 타자 공략, 경기 전 1분 — 스카우트 탭', reel: 'app',
      hook: '상대 타자 공략, 1분이면', chip: '스카우트', hookHtml: '상대 타자<br>공략,<br><em>1분</em>이면', sub: '경기 전 준비는 스카우트 탭에서', introShot: ['scout', [0, 314, 390, 282], 740],
      endHtml: '상대 분석,<br>경기 전 <em>1분</em>',
      facts: ['스카우트 탭: 상대 타자 공략 리포트(위협도 · 성적)', '공략 포인트(결정구 후보 · 주의할 카운트)', '코스별 결과 9칸 · 구종별 · 카운트별', '타구 방향 · 수비 위치', '음성: AI 목소리'],
      scenes: SCOUT, says: says('상대 타자 공략, 경기 전에 일 분이면 됩니다.', SCOUT, '상대 분석은 스카우트 탭에서. 스프레이랩.'),
    },
    {
      id: 'c4', format: 'carousel', theme: 'v2', type: 'F', aud: '사회인', topic: '게임원 기록 그대로 가져오기',
      hook: '게임원 기록, 그대로 가져오기',
      facts: ['☰ 메뉴 → 게임원 가져오기', '박스스코어 주소(한 경기) · 팀 주소(시즌 경기 한 번에)', '앱 화면은 스크린샷으로 채우기(사진은 휴대폰 밖으로 안 나감)', '가져온 경기는 바로 분석에'],
      slides: () => [
        S.app({ chip: '게임원 가져오기', page: '1 / 5', h1: '게임원 기록,<br><em>그대로</em> 가져오기', sub: '주소만 붙여넣으면 새 경기로 저장', vis: S.shot('goimport', [0, 40, 390, 306], 920, false), next: nx }),
        S.app({ chip: '① 주소 붙여넣기', page: '2 / 5', h1: '박스스코어 주소를<br>넣고 「가져오기」', sub: '한 경기 주소도, 팀 시즌 주소도', vis: S.shot('goimport', [0, 195, 390, 170], 920, false), next: nx }),
        S.app({ chip: '② 앱 화면이라면', page: '3 / 5', h1: '휴대폰 앱 화면은<br>스크린샷으로', sub: '사진은 휴대폰 밖으로 나가지 않아요', vis: S.shot('goimport', [0, 370, 390, 172], 920, false), next: nx }),
        S.app({ chip: '③ 바로 분석', page: '4 / 5', h1: '가져온 경기는<br>바로 분석에', sub: '타자 · 투수 · 팀 성적에 그대로 쌓입니다', vis: S.shot('team', [0, 1730, 390, 306]), next: nx }),
        S.cta({ chip: 'SprayLab', page: '5 / 5', h1: '지난 경기도<br>한 번에', steps: ['☰ 메뉴 → 게임원 가져오기', '주소를 붙여넣고 「가져오기」', '시즌 경기도 한 번에 저장'] }),
      ],
    },
    {
      id: 'i3', format: 'image', theme: 'v2', type: 'B', topic: '코스별 타율 9칸 — 약점 코스',
      hook: `${CELL[8]} 공 타율 ${b2w.avg}`,
      slides: () => [S.cover({ chip: '타자 데이터 · 코스별 타율', h1: `${CELL[8]} 공<br>타율 <em>${b2w.avg}</em>`, h1Style: 'font-size:96px', sub: `가상의 우타자 '거포' · ${B2.pa}타석 · 포수 시점`, visTop: 520,
        vis: `<div style="display:flex;justify-content:center">${K.grid9(B2.grid, { s: 180, gap: 10, mark: 8 })}</div><div class="leg" style="margin-top:22px"><span>칸마다 안타/타수</span><span style="color:#4b8cf5">■ 차가움</span><span style="color:#FF5A36">■ 뜨거움</span></div>` })],
      facts: [`가상의 우타자 '거포' ${B2.pa}타석`, `${CELL[8]} 코스 타율 ${b2w.avg} (${b2w.h}/${b2w.ab})`, `가장 강한 코스: ${CELL[b2h]} ${B2.grid[b2h].avg}`, `전체 타율 ${B2.all.avg}`],
    },
    {
      id: 'r4', format: 'reel', theme: 'v2', type: 'B', topic: '풀카운트 승부 한 타석 — 공 하나씩 다시 보기',
      hook: '풀카운트, 마지막 공은?', reel: 'pa', subject: 'P1', pa: fullPA, chip: '공 하나씩 다시 보기',
      says: ['풀카운트 승부, 마지막 공은 뭐였을까요?', `공 하나씩 다시 봅니다. 마지막 공은 ${lastP.pt}, ${lastP.res === '삼진' ? '헛스윙 삼진' : lastP.res}.`, `이날 가장 많이 던진 공, ${P1.types[0].pt} ${P1.types[0].use}퍼센트.`, '공 하나씩 찍어 두면, 이 화면이 남습니다.'],
      facts: [`가상의 투수 '에이스' 풀카운트 승부 ${fullPA.length}구`, `순서: ${fullPA.map(p => `${p.pt} ${p.res}`).join(' → ')}`, `마지막은 ${lastP.pt} ${lastP.res}`],
    },
    {
      id: 'c5', format: 'carousel', theme: 'v2', type: 'B', topic: '카운트별 구종 — 2스트라이크 결정구',
      hook: '2스트라이크가 되면 던지는 공이 바뀐다',
      facts: [`가상의 투수 '에이스'(#17) 한 경기 ${P1.n}구`, `초구에 슬라이더 비율 ${sl1.a}%`, `2스트라이크에서 슬라이더 비율 ${sl1.b}% (${P1.m2.n}구 중)`, `2스트라이크 슬라이더 ${sl2S.length}구 중 삼진 ${sl2S.filter(p => p.res === '삼진').length}개`],
      slides: () => [
        S.cover({ chip: '투수 데이터 · 카운트별 구종', page: '1 / 4', h1: sl1.a ? `2스트라이크가 되면<br>슬라이더가 <em>${times(sl1.a, sl1.b)}배</em>` : `초구엔 0%,<br>2스트라이크엔 <em>${sl1.b}%</em>`,
          sub: '같은 투수, 같은 경기. 카운트만 바뀌었을 뿐인데', visTop: 600,
          vis: S.compare({ l: '초구', v: sl1.a, u: '%' }, { l: '2스트라이크', v: sl1.b, u: '%' }) + `<div style="margin-top:44px">${S.stack([{ l: '초구', d: '0-0', ...P1.m0 }, { l: '2스트라이크', d: '0-2 ~ 3-2', ...P1.m2 }], '슬라이더')}</div>`,
          next: '넘겨서 더 보기 →' }),
        S.cover({ chip: '투수 데이터 · 카운트별 구종', page: '2 / 4', h1: '카운트마다<br>섞는 공이 다릅니다', h1Style: 'font-size:92px', sub: `던지기 직전 볼-스트라이크 기준 · 전체 ${P1.n}구`, visTop: 560,
          vis: S.stack([{ l: '초구', d: '0-0', ...P1.m0 }, { l: '볼이 많을 때', d: '1-0 2-0 3-0 2-1 3-1', ...P1.mBall }, { l: '그 밖', d: '0-1 1-1', ...P1.mOther }, { l: '2스트라이크', d: '0-2 ~ 3-2', ...P1.m2 }])
            + `<div class="keys">${P1.types.map(t => `<span><i style="background:${K.ptCol(t.pt)}"></i>${t.pt}</span>`).join('')}</div>`, next: '넘겨서 더 보기 →' }),
        S.cover({ chip: '투수 데이터 · 결정구 위치', page: '3 / 4', h1: `2스트라이크 슬라이더<br><em>${sl2S.length}구 중 ${low2S}구</em>가 낮게`, h1Style: 'font-size:88px', sub: `존 밖으로 빠진 공 ${out2S}구 · 포수 시점`, visTop: 520,
          vis: `<div style="display:flex;gap:56px;align-items:center"><div>${K.zone(sl2S, { w: 470, r: 3.4, glow: true })}${S.legendPitch()}</div>
            ${S.nums([[sl2S.length, '던진 공', '구'], [sl2S.filter(p => p.res === '헛스윙' || p.res === '삼진').length, '헛스윙', ''], [sl2S.filter(p => p.res === '삼진').length, '삼진', '']]).replace('class="nums"', 'class="nums v"')}</div>`, next: '넘겨서 더 보기 →' }),
        S.cta({ chip: 'SprayLab', page: '4 / 4', steps: ['투구마다 구종과 위치를 탭', '카운트별 구종 · 위치가 자동으로', '경기 전 단톡방에 이미지로 공유'] }),
      ],
    },
    {
      id: 'c6', format: 'carousel', theme: 'v2', type: 'D', aud: '사회인', topic: '기능 총정리 + 기본 무료 안내',
      hook: '사회인야구 기록, 이거 하나로',
      facts: ['타구 · 볼카운트 기록(스프레이 차트)', '경기 리포트 · 선수 카드 이미지', '리그 기록지 · 오더지', '타자 · 투수 · 팀 분석 · 스카우트', '게임원 기록 가져오기', '기본 무료 · 설치 없이 웹에서'],
      slides: () => [
        S.app({ chip: 'SprayLab', page: '1 / 3', h1: '사회인야구 기록,<br><em>이거 하나로</em>', sub: '설치 없이 웹에서 · 기본 무료',
          vis: `<div class="mini4 app">${[['rec', [0, 285, 390, 306]], ['report', [0, 40, 390, 306]], ['bat', [0, 360, 390, 306]], ['scout', [0, 300, 390, 306]]].map(([n, c], i) => S.shot(n, c, 440, i === 3)).join('')}</div>`, next: nx }),
        S.app({ chip: '할 수 있는 것', page: '2 / 3', h1: '탭 몇 번으로<br>이만큼', sub: '경기 전 · 경기 중 · 경기 후',
          vis: `<div class="steps" style="position:static;width:100%">${['타구 · 볼카운트 기록 (스프레이 차트)', '경기 리포트 · 선수 카드 이미지', '리그 기록지 · 오더지 A4', '타자 · 투수 · 팀 분석', '상대 타자 스카우트', '게임원 기록 가져오기'].map((x, i) => `<div><b>${i + 1}</b><span>${x}</span></div>`).join('')}</div>`, next: nx }),
        S.cta({ chip: 'SprayLab', page: '3 / 3', h1: '기본 무료,<br>지금 바로', steps: ['휴대폰 브라우저로 주소 열기', '홈 화면에 추가하면 앱처럼', '샘플 데이터로 먼저 둘러보기'] }),
      ],
    },
  ];

  // ── 공감(g) · 팁(t) — story 릴스. 앱 소개만 하던 릴스가 도달 100명 · 좋아요 0 이라 (11-04) 앱은 끝에만 ──
  // 단톡방: [누구, 글] — '나' = 오른쪽, '-' = 가운데 알림, 글이 '<' 로 시작하면 그림. 뒤에서 n개가 이 장면에서 새로 뜬다
  const chat = (msgs, n, hd = '주말 야구단<small>18명</small>') => `<div class="chat"><div class="hd">${hd}</div><div class="bd">${msgs.map(([w, t], i) => {
    const rv = i >= msgs.length - n ? ' rv' : '';
    if (w === '-') return `<div class="sys${rv}">${t}</div>`;
    if (w === '나') return `<div class="msg me${rv}"><div class="bb">${t}</div></div>`;
    return `<div class="msg${rv}"><div class="av">${w[0]}</div><div><div class="nm">${w}</div><div class="bb${t[0] === '<' ? ' im' : ''}">${t}</div></div></div>`;
  }).join('')}</div></div>`;
  const rvShot = (name, c, w = 840) => `<div class="rv">${S.shot(name, c, w)}</div>`;
  const story = (x) => ({ format: 'reel', theme: 'v2', reel: 'story', ...x, says: [x.hookSay, ...x.scenes.map(s => s.say), x.endSay] });
  // 음성은 숫자를 한글로 써야 제대로 읽는다 (0~100)
  const kn = n => { const d = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구']; return n === 100 ? '백' : n < 10 ? (d[n] || '영') : (n >= 20 ? d[Math.floor(n / 10)] : '') + '십' + d[n % 10]; };
  const B4 = G.batter(611, { name: '4번', num: 30, hand: 'R', pa: 90, pull: .62, gb: .55, hot: Array(9).fill(1) });
  const pullP = B4.dirs[0].p;
  const G1 = [['총무', '오늘 9시 경기! 다들 오시죠?'], ['에이스', 'ㅇㅇ'], ['막내', '갑니다!']];
  const G1b = [...G1, ['포수형', '아 늦잠… 2회부터 갈게'], ['1번타자', '저 오늘 애 봐야 해서 ㅠㅠ']];
  const G3 = [['4번타자', '나 오늘 몇 타수 몇 안타임?'], ['1번타자', '3타수 1안타?'], ['포수형', '2안타 아니었어?']];

  window.ITEMS.push(
    story({
      id: 'g1', type: 'G', aud: '사회인', topic: '토요일 아침 단톡방 — 오늘도 9번 타자 구합니다 (공감 상황극)',
      hook: '토요일 아침 7시, 단톡방이 울린다', chip: '사회인야구 공감', hookHtml: '토요일 아침 7시,<br>단톡방이<br><em>울린다</em>', sub: '사회인야구 하면 다 아는 그 알림',
      facts: ['단톡방 대화는 지어낸 상황극', '오더지: 라인업만 넣으면 타순 · 수비 위치 · 등번호가 A4 한 장으로', '라인업이 바뀌면 다시 뽑기만 하면 됨', '음성: AI 목소리'],
      hookSay: '토요일 아침 일곱 시, 단톡방이 울립니다.',
      scenes: [
        { l: '07:02', html: chat(G1, 3), say: '오늘 경기, 다들 온다고 합니다.' },
        { l: '07:40', html: chat(G1b, 2), say: '그리고 하나둘 빠지기 시작하죠.' },
        { l: '08:15', html: chat([...G1b, ['총무', '현재 8명…'], ['총무', '9번 타자 구합니다 🙏']], 2), say: '결국 여덟 명. 오늘도 구 번 타자를 구합니다.', sub: '결국 8명. 오늘도 9번 타자를 구합니다' },
        { l: '라인업이 또 바뀌면', html: rvShot('order', [0, 0, 1588, 1270]), say: '라인업이 몇 번을 바뀌어도, 오더지는 탭 몇 번이면 다시 나옵니다.', sub: ['라인업이 몇 번을 바뀌어도', '오더지는 탭 몇 번이면 다시'] },
      ],
      endHtml: '사람은 모자라도<br>기록은 <em>SprayLab</em>', endSay: '사람은 모자라도 기록은 스프레이랩. 기본 무료입니다.',
    }),
    story({
      id: 'g2', type: 'G', aud: '사회인', topic: '타순 8번 받은 날 — 감독님이 보낸 기록 한 장 (공감 상황극)',
      hook: '타순 8번, 납득이 안 될 때', chip: '사회인야구 공감', hookHtml: '타순 <em>8번</em>,<br>납득이<br>안 될 때', sub: '감독님, 저 왜 8번이에요?',
      facts: ['단톡방 대화는 지어낸 상황극', '선수 분석: 기록이 쌓이면 선수마다 시즌 성적(타율 · 출루율 · wOBA)이 정리됨', '그림 속 기록은 예시 데이터', '음성: AI 목소리'],
      hookSay: '타순 팔 번, 납득이 안 될 때.',
      scenes: [
        { l: '경기 전날 밤', html: chat([['나', '감독님 저 왜 8번이에요?'], ['감독', '기록 보여 줄까?']], 2), say: '참다 참다 감독님께 물어봤습니다.' },
        { l: '1분 뒤', html: chat([['나', '감독님 저 왜 8번이에요?'], ['감독', '기록 보여 줄까?'], ['감독', S.shot('bat', [0, 360, 390, 400], 480)]], 1), say: '감독님이 기록 한 장을 보내 주셨습니다.' },
        { l: '3분 뒤', html: chat([['감독', S.shot('bat', [0, 360, 390, 400], 480)], ['나', '…'], ['나', '8번 좋네요 ^^'], ['감독', 'ㅋㅋㅋ 내일 보자']], 3), say: '할 말이 없더군요.' },
      ],
      endHtml: '타순에도<br><em>근거</em>가 필요합니다', endSay: '타순에도 근거가 필요합니다. 스프레이랩, 기본 무료.',
    }),
    story({
      id: 'g3', type: 'G', aud: '사회인', topic: '경기 끝나고 "나 오늘 몇 타수 몇 안타였지?" (공감 상황극)',
      hook: '오늘 나 몇 타수 몇 안타였지?', chip: '사회인야구 공감', hookHtml: '오늘 나<br><em>몇 타수<br>몇 안타</em>였지?', sub: '경기 끝나면 꼭 나오는 질문',
      facts: ['단톡방 대화는 지어낸 상황극', '타구 위치만 찍어 두면 경기 끝나고 선수마다 카드 이미지(타석 결과 · 타구 위치 · 오늘 성적)', '그림 속 기록은 예시 데이터', '음성: AI 목소리'],
      hookSay: '오늘 나, 몇 타수 몇 안타였지?',
      scenes: [
        { l: '경기 끝나고', html: chat(G3, 3), say: '경기 끝나면 꼭 나오는 질문. 아무도 정확히 모릅니다.', sub: ['경기 끝나면 꼭 나오는 질문', '아무도 정확히 모릅니다'] },
        { l: '10분 뒤', html: chat([...G3, ['4번타자', '2회에 친 거 2루타잖아'], ['에이스', '그거 실책이었는데?'], ['-', '논쟁 30분째']], 3), say: '안타였는지 실책이었는지, 기억도 다 다르죠.', sub: ['안타였는지 실책이었는지', '기억도 다 다르죠'] },
        { l: '기록해 뒀다면', html: rvShot('card', [0, 0, 1080, 1180], 700), say: '타구 위치만 찍어 두면, 경기 끝나고 선수마다 카드가 나옵니다.', sub: ['타구 위치만 찍어 두면', '경기 끝나고 선수마다 카드 한 장'] },
      ],
      endHtml: '기억 말고<br><em>기록</em>으로', endSay: '기억 말고 기록으로. 스프레이랩, 기본 무료.',
    }),
    story({
      id: 'g4', type: 'G', aud: '사회인', topic: '오늘 기록은 누가 해요? — 결국 또 총무 (공감 상황극)',
      hook: '오늘 기록은 누가 해요?', chip: '사회인야구 공감', hookHtml: '오늘 <em>기록</em>은<br>누가 해요?', sub: '매주 떠넘기기 1순위',
      facts: ['단톡방 대화는 지어낸 상황극', '기록 화면: 타구가 떨어진 곳을 탭 → 결과 선택', '리그 기록지 A4 한 장이 자동으로(인쇄 가능)', '음성: AI 목소리'],
      hookSay: '오늘 기록은 누가 해요?',
      scenes: [
        { l: '경기 30분 전', html: chat([['총무', '오늘 기록 누가 해요?'], ['-', '17명 읽음 · 답장 없음']], 2), say: '이 말에 다들 읽기만 하고 조용합니다.' },
        { l: '경기 10분 전', html: chat([['총무', '오늘 기록 누가 해요?'], ['-', '17명 읽음 · 답장 없음'], ['총무', '…'], ['총무', '제가 할게요']], 2), say: '결국 또 총무가 합니다.' },
        { l: '폰 하나면', html: rvShot('rec', [0, 200, 390, 400], 700), say: '타구 떨어진 곳을 누르기만 하면, 기록지는 알아서 채워집니다.', sub: ['타구 떨어진 곳을 누르면', '기록지는 알아서 채워집니다'] },
      ],
      endHtml: '기록 담당,<br>이제 <em>폰 하나</em>면', endSay: '기록 담당도 폰 하나면 됩니다. 스프레이랩, 기본 무료.',
    }),
    story({
      id: 't1', type: 'T', tag: '예시 숫자', topic: '타율 5할, 믿어도 될까? — 타수가 적으면 타율이 크게 흔들린다 (기록 읽는 법)',
      hook: '타율 5할, 믿어도 될까?', chip: '기록 읽는 법', hookHtml: '타율 <em>5할</em>,<br>믿어도<br>될까?', sub: '타수부터 보세요',
      facts: ['A: 10타수 5안타 = 타율 .500', 'B: 100타수 30안타 = 타율 .300', '다음 한 타석에 A는 .455~.545(9푼), B는 .297~.307(1푼) 움직임', '타율을 볼 때는 타수를 같이 볼 것', '음성: AI 목소리'],
      hookSay: '타율 오할, 믿어도 될까요?',
      scenes: [
        { l: '두 타자', html: `<div class="vs">${[['A', '10타수 5안타', '.500'], ['B', '100타수 30안타', '.300']].map(([w, l, v]) => `<div class="vc rv"><div class="who">${w}</div><div class="ln">${l}</div><div class="k">타율</div><div class="v">${v}</div></div>`).join('')}</div>`,
          say: '열 타수 다섯 안타면 오할, 백 타수 서른 안타면 삼할입니다.', sub: ['10타수 5안타면 5할', '100타수 30안타면 3할'] },
        { l: '다음 한 타석에', html: [['A · 10타수', .455, .545, '9푼'], ['B · 100타수', .297, .307, '1푼']].map(([w, a, b, d]) => `<div class="rg rv"><div class="t"><span>${w}</span><b>±${d}</b></div><div class="tr"><s style="left:${(a - .25) / .35 * 100}%;right:${100 - (b - .25) / .35 * 100}%"></s></div><div class="ax"><span>.250</span><span>${a.toFixed(3).slice(1)} ~ ${b.toFixed(3).slice(1)}</span><span>.600</span></div></div>`).join(''),
          say: '다음 한 타석에 타율이, 에이는 구 푼, 비는 일 푼 움직입니다.', sub: ['다음 한 타석에 타율이', 'A는 9푼, B는 1푼 움직입니다'] },
        { l: '그래서', html: '<div class="say2 rv" style="margin-top:160px">타율 옆에<br><em>타수</em>부터<br>보세요</div>', say: '그래서 타율을 볼 때는 타수부터 같이 보세요.', sub: ['그래서 타율을 볼 때는', '타수부터 같이 보세요'] },
      ],
      endHtml: '기록은 쌓일수록<br><em>정확</em>해집니다', endSay: '기록은 쌓일수록 정확해집니다. 스프레이랩, 기본 무료.',
    }),
    story({
      id: 't2', type: 'T', tag: '예시 숫자', topic: '타율 똑같은 두 타자, 누가 더 나을까? — 볼넷과 출루율 (기록 읽는 법)',
      hook: '타율 똑같은 두 타자, 누가 더 나을까?', chip: '기록 읽는 법', hookHtml: '타율 <em>똑같은</em><br>두 타자,<br>누가 더 나을까?', hookSize: 112, sub: '볼넷을 세면 답이 나옵니다',
      facts: ['A: 20타수 6안타 볼넷 0 → 타율 .300 · 출루율 .300', 'B: 20타수 6안타 볼넷 5 → 타율 .300 · 출루율 .440', '1루를 밟은 횟수 6번 vs 11번', '출루율 = (안타+볼넷+사구) ÷ (타수+볼넷+사구+희생플라이)', 'SprayLab 은 출루율을 자동 계산', '음성: AI 목소리'],
      hookSay: '타율 똑같은 두 타자, 누가 더 나을까요?',
      scenes: [
        { l: '두 타자', html: `<div class="vs">${['A', 'B'].map((w, i) => `<div class="vc rv"><div class="who">${w}</div><div class="ln">20타수 6안타<br>볼넷 ${i ? 5 : 0}</div><div class="k">타율</div><div class="v">.300</div></div>`).join('')}</div>`,
          say: '두 타자 모두 스무 타수 여섯 안타, 타율 삼할입니다.', sub: ['둘 다 20타수 6안타', '타율 3할'] },
        { l: '출루율', html: `<div class="vs">${[['A', 0, '.300'], ['B', 5, '.440']].map(([w, bb, v], i) => `<div class="vc rv${i ? ' hi' : ''}"><div class="who">${w}</div><div class="ln">20타수 6안타<br>볼넷 ${bb}</div><div class="k">출루율</div><div class="v">${v}</div></div>`).join('')}</div>`,
          say: '그런데 비는 볼넷이 다섯 개. 출루율은 에이 삼할, 비는 사할 사푼입니다.', sub: ['그런데 B는 볼넷 5개', '출루율 A .300 · B .440'] },
        { l: '1루를 밟은 횟수', html: `<div class="vs">${[['A', 6], ['B', 11]].map(([w, v], i) => `<div class="vc rv${i ? ' hi' : ''}"><div class="who">${w}</div><div class="v" style="font-size:200px;margin-top:30px">${v}<span style="font-size:60px">번</span></div></div>`).join('')}</div>`,
          say: '일루를 밟은 횟수로 치면, 여섯 번과 열한 번.', sub: '1루를 밟은 횟수, 6번 vs 11번' },
      ],
      endHtml: '타율만 보면<br><em>볼넷</em>이 안 보입니다', endSay: '출루율은 스프레이랩이 자동으로 계산합니다. 기본 무료.',
    }),
    story({
      id: 't3', type: 'T', tag: '예시 데이터', topic: '당겨치는 타자가 나오면 수비는 어디에? — 타구 방향 보고 수비 위치 정하기 (기록 읽는 법)',
      hook: '이 타자 나오면, 수비 어디 설까?', chip: '기록 읽는 법', hookHtml: '이 타자 나오면<br>수비 <em>어디</em><br>설까?', sub: '타구 방향에 답이 있습니다',
      facts: [`상대 4번 타자(우타, 예시 데이터) 인플레이 타구 ${B4.bip.length}개 중 당겨친 타구 ${pullP}%`, '우타자가 당겨친 타구는 3루 · 유격수 쪽', '3루수 · 유격수를 한 발씩 3루 쪽으로', '상대 타자 타구 방향은 스카우트 탭에서', '음성: AI 목소리'],
      hookSay: '이 타자 나오면, 수비는 어디 설까요?',
      scenes: [
        { l: '상대 4번 타자 · 우타', html: `<div class="rv" style="margin-top:80px">${K.field(B4.bip, { w: 840, r: 2 })}</div>`, say: '상대 사 번 타자의 타구를 모아 보면,', sub: '상대 4번 타자의 타구를 모아 보면' },
        { l: '타구 방향', html: `<div style="margin-top:40px">${K.field(B4.bip, { w: 640, r: 1.8, sectors: [[-45, -15, 'rgba(255,90,54,.22)']] })}</div><div class="dir3" style="margin-top:50px">${B4.dirs.map((d, i) => `<div class="rv"><div class="num"${i ? '' : ' style="color:var(--acc)"'}>${d.p}%</div><span>${['당겨친', '가운데', '밀어친'][i]}</span></div>`).join('')}</div>`,
          say: `당겨친 타구가 ${kn(pullP)} 퍼센트.`, sub: `당겨친 타구가 ${pullP}%` },
        { l: '그래서', html: `<div class="say2 rv" style="margin-top:60px">3루수 · 유격수<br>한 발 <em>3루 쪽</em>으로</div><div class="rv" style="margin-top:60px">${K.field(B4.bip, { w: 640, r: 1.8, sectors: [[-45, -15, 'rgba(255,90,54,.22)']] })}</div>`,
          say: '그러면 삼루수와 유격수를, 한 발씩 삼루 쪽으로.', sub: ['그러면 3루수와 유격수를', '한 발씩 3루 쪽으로'] },
      ],
      endHtml: '수비 위치도<br><em>기록</em>으로', endSay: '상대 타자 타구 방향은 스카우트 탭에서. 스프레이랩, 기본 무료.',
    }),
  );

  // ── 유소년(리틀 · 초등) · 엘리트(중 · 고 · 대학 야구부) — 코치 · 학부모 · 선수에게 (aud) ──
  const PAR = '리틀 야구단 학부모방<small>24명</small>', STAFF = '야구부 코치진<small>4명</small>';
  const CARD = S.shot('card', [0, 0, 1080, 1180], 420);
  window.ITEMS.push(
    story({
      id: 'y1', type: 'G', aud: '유소년', topic: '경기 끝나면 학부모 단톡방 "우리 애 오늘 쳤어요?" — 선수 카드로 답하기 (리틀 · 유소년, 상황극)',
      hook: '우리 애, 오늘 쳤어요?', chip: '리틀 · 유소년 야구', hookHtml: '우리 애,<br>오늘<br><em>쳤어요?</em>', sub: '경기 끝나면 학부모방에 꼭 오는 질문',
      facts: ['단톡방 대화는 지어낸 상황극', '경기 중 타구 위치만 찍으면 경기 끝나고 선수마다 카드 이미지(타석 결과 · 타구 위치 · 오늘 성적)', '단톡방에 이미지로 바로 공유', '그림 속 기록은 예시 데이터', '음성: AI 목소리'],
      hookSay: '우리 애, 오늘 쳤어요?',
      scenes: [
        { l: '경기 끝나고', html: chat([['3번 어머니', '코치님 오늘 저희 애 어땠어요?'], ['3번 어머니', '안타 쳤나요? 😊'], ['7번 아버지', '저희 애는 몇 번 나갔어요?']], 3, PAR), say: '경기가 끝나면 학부모님 질문이 쏟아집니다.', sub: ['경기가 끝나면', '학부모님 질문이 쏟아집니다'] },
        { l: '코치', html: chat([['7번 아버지', '저희 애는 몇 번 나갔어요?'], ['코치', '오늘 선수별 기록입니다!'], ['코치', CARD]], 2, PAR), say: '이제는 선수마다 카드 한 장으로 답합니다.' },
        { l: '1분 뒤', html: chat([['코치', CARD], ['3번 어머니', '와 감사합니다 코치님 ㅠㅠ'], ['7번 아버지', '할머니께도 보내 드렸어요']], 2, PAR), say: '할머니 할아버지께도 바로 보낼 수 있죠.' },
      ],
      endHtml: '경기 끝나면<br>선수마다 <em>카드 한 장</em>', endSay: '경기 끝나면 선수마다 카드 한 장. 스프레이랩, 기본 무료.',
    }),
    story({
      id: 'y2', type: 'G', aud: '엘리트', topic: '오늘 우리 투수 몇 개 던졌죠? — 투구 수 · 구종 기록 (중학 · 고교 야구부, 상황극)',
      hook: '오늘 우리 투수, 몇 개 던졌죠?', chip: '중학 · 고교 야구', hookHtml: '오늘 우리 투수,<br><em>몇 개</em><br>던졌죠?', hookSize: 112, sub: '투구 수, 감으로 세고 계신가요?',
      facts: ['코치진 단톡방 대화는 지어낸 상황극', '공 하나 누를 때마다 투구 수 · 스트라이크% · 초구 스트라이크% · 구종 비율이 쌓임', '경기 끝나면 투수 리포트 이미지 한 장(1080×1350)', '그림 속 기록은 예시 데이터', '음성: AI 목소리'],
      hookSay: '오늘 우리 투수, 몇 개 던졌죠?',
      scenes: [
        { l: '경기 끝나고', html: chat([['감독', '선발 몇 개 던졌어?'], ['코치', '대충 70개 정도요?'], ['감독', '대충?']], 3, STAFF), say: '투구 수를 물으면, 대충이라는 답이 돌아옵니다.', sub: ['투구 수를 물으면', '대충이라는 답이 돌아옵니다'] },
        { l: '공 하나씩 누르면', html: `${rvShot('pit', [0, 372, 390, 210], 840)}<div style="margin-top:28px">${rvShot('pit', [0, 1490, 390, 200], 840)}</div>`, say: '공 하나 누를 때마다, 투구 수와 구종 비율이 쌓입니다.', sub: ['공 하나 누를 때마다', '투구 수와 구종 비율이 쌓입니다'] },
        { l: '경기 끝나면', html: rvShot('pitrep', [0, 0, 1080, 1350], 760), say: '경기가 끝나면 투수 리포트 한 장으로 정리됩니다.', sub: ['경기가 끝나면', '투수 리포트 한 장으로 정리'] },
      ],
      endHtml: '투구 수,<br><em>세지 말고</em> 기록', endSay: '투구 수는 세지 말고 기록하세요. 스프레이랩, 기본 무료.',
    }),
    story({
      id: 'y3', type: 'G', aud: '엘리트', topic: '전력분석원 없어도 상대 타자 분석 — 스카우트 탭 (고교 · 대학 야구부, 상황극)',
      hook: '전력분석원 없어도 상대 분석', chip: '고교 · 대학 야구', hookHtml: '전력분석원<br>없어도<br><em>상대 분석</em>', sub: '내일 상대 4번, 어디로 쳐요?',
      facts: ['코치진 단톡방 대화는 지어낸 상황극', '경기마다 상대 타석까지 기록해 두면 스카우트 탭이 상대 타자별로 정리', '상대 타자 공략 리포트: 타율 · 출루율 · 위협도 · 공략 포인트', '코스별 결과 9칸 · 수비 위치', '그림 속 기록은 예시 데이터', '음성: AI 목소리'],
      hookSay: '전력분석원 없어도, 상대 분석 됩니다.',
      scenes: [
        { l: '경기 전날', html: chat([['감독', '내일 상대 4번 어디로 쳐?'], ['코치', '작년 영상 찾아볼게요…'], ['-', '3시간 뒤']], 3, STAFF), say: '상대 타자 하나 보려고, 영상만 몇 시간.' },
        { l: '스카우트 탭', html: rvShot('scout', [0, 310, 390, 300], 840), say: '경기마다 상대 타석까지 기록해 두면, 스카우트 탭이 정리해 줍니다.', sub: ['상대 타석까지 기록해 두면', '스카우트 탭이 정리해 줍니다'] },
        { l: '코스별 결과', html: rvShot('scout', [0, 1100, 390, 420], 760), say: '공략 포인트와 코스별 결과까지 한눈에.' },
      ],
      endHtml: '경기마다 쌓이는<br><em>우리 팀 전력분석</em>', endSay: '경기마다 쌓이는 우리 팀 전력분석. 스프레이랩, 기본 무료.',
    }),
    story({
      id: 'y4', type: 'G', aud: '엘리트', topic: '내 기록, 내가 쌓는다 — 시즌 성적 · 흐름 · 선수 카드 (엘리트 야구 선수)',
      hook: '내 기록, 내가 쌓는다', chip: '엘리트 야구', hookHtml: '내 기록,<br><em>내가</em><br>쌓는다', sub: '시즌이 끝나도 숫자는 남습니다',
      facts: ['경기마다 타석을 찍어 두면 시즌 성적(타율 · 출루율 · 장타율 · wOBA)이 자동으로', '오늘 · 최근 3경기 · 시즌 흐름 비교', '선수 카드 이미지로 저장', '그림 속 기록은 예시 데이터', '음성: AI 목소리'],
      hookSay: '내 기록, 내가 쌓습니다.',
      scenes: [
        { l: '시즌 성적', html: rvShot('bat', [0, 370, 390, 300], 840), say: '경기마다 타석을 찍어 두면, 시즌 성적이 자동으로 정리됩니다.', sub: ['경기마다 타석을 찍어 두면', '시즌 성적이 자동으로'] },
        { l: '흐름 비교', html: rvShot('bat', [0, 700, 390, 250], 840), say: '오늘, 최근 세 경기, 시즌까지 흐름이 한눈에.', sub: '오늘 · 최근 3경기 · 시즌 흐름' },
        { l: '선수 카드', html: rvShot('card', [0, 0, 1080, 1180], 640), say: '선수 카드 이미지로 저장해 두세요.' },
      ],
      endHtml: '시즌이 끝나도<br><em>기록</em>은 남습니다', endSay: '시즌이 끝나도 기록은 남습니다. 스프레이랩, 기본 무료.',
    }),
  );

  // ── 11-09 주: 기록 읽는 법 릴스(t4~t6) · 캐러셀(c7~c9) — 숫자는 손으로 정한 예시 또는 data.js 가짜 데이터 ──
  const WW = { bb: .69, hbp: .72, s1: .89, s2: 1.27, s3: 1.62, hr: 2.10 };   // js/constants.js WOBA_W 와 같은 값
  const f3 = v => v.toFixed(3).replace(/^0/, '');
  // 앱과 같은 공식 (CLAUDE.md 지표 공식 · core.js BABIP) — 타석 = 타수 + 볼넷 + 사구 + 희생플라이
  const stat = o => {
    const x = { s2: 0, s3: 0, hr: 0, bb: 0, hbp: 0, sf: 0, k: 0, ...o }, h = x.s1 + x.s2 + x.s3 + x.hr, pa = x.ab + x.bb + x.hbp + x.sf;
    const obp = (h + x.bb + x.hbp) / pa, slg = (x.s1 + 2 * x.s2 + 3 * x.s3 + 4 * x.hr) / x.ab;
    return { ...x, h, pa, tb: x.s1 + 2 * x.s2 + 3 * x.s3 + 4 * x.hr, avg: f3(h / x.ab), obp: f3(obp), slg: f3(slg), ops: f3(obp + slg),
      woba: f3((WW.bb * x.bb + WW.hbp * x.hbp + WW.s1 * x.s1 + WW.s2 * x.s2 + WW.s3 * x.s3 + WW.hr * x.hr) / pa),
      babip: f3((h - x.hr) / (x.ab - x.k - x.hr + x.sf)), kp: Math.round(x.k / pa * 100), bbp: Math.round(x.bb / pa * 100) };
  };
  const E = stat({ ab: 35, s1: 6, s2: 2, hr: 2, bb: 4, hbp: 1, k: 8 });   // 용어 정리 예시 타자
  const WA = stat({ ab: 30, s1: 9 }), WB = stat({ ab: 32, s1: 4, s2: 2, hr: 2, bb: 4 });   // wOBA 릴스 A · B
  const card = (who, ln, kv, hi = '') => `<div class="vc rv${hi}"><div class="who">${who}</div><div class="ln">${ln}</div>${kv.map(([k, v]) => `<div class="k">${k}</div><div class="v">${v}</div>`).join('')}</div>`;
  const fx = (k, f, v) => `<div class="fx"><div class="k">${k}</div><div class="f">${f}</div>${v ? `<div class="v">${v}</div>` : ''}</div>`;
  const egLine = `예시 타자 · ${E.pa}타석 ${E.ab}타수 ${E.h}안타(2루타 ${E.s2} · 홈런 ${E.hr}) · 볼넷 ${E.bb} · 사구 ${E.hbp} · 삼진 ${E.k}`;
  const term = (n, h1, sub, f, calc, v) => S.app({ chip: `용어 ${n}`, page: `${n + 1} / 7`, h1, sub, next: nx,
    vis: `<div style="width:100%;display:flex;flex-direction:column;gap:28px">${fx('공식', f)}${fx('예시 타자로 계산하면', calc, v)}<div class="egl">${egLine} · 예시 숫자</div></div>` });
  // 수비 위치 — 내야 4명 · 외야 3명 (각도, 거리)
  const FIELDERS = [[5, -33, .36], [6, -14, .47], [4, 14, .47], [3, 33, .36], [7, -28, .78], [8, 0, .84], [9, 28, .78]];   // 수비 번호 · 각도 · 거리
  const SHIFT = { 5: [-26, .38], 6: [-6, .45], 4: [21, .5] };   // 좌타자 당겨치기 → 1루 쪽으로 한 발씩
  const men = (moved, ghost) => FIELDERS.map(([n, a, d]) => {
    const to = moved && SHIFT[n], [x, y] = K.fpos(...(to || [a, d])), [x0, y0] = K.fpos(a, d);
    return (to && ghost ? `<circle cx="${x0}" cy="${y0}" r="3.2" fill="none" stroke="rgba(244,246,250,.5)" stroke-width=".45" stroke-dasharray="1 .8"/><line x1="${x0}" y1="${y0}" x2="${x}" y2="${y}" stroke="#FF5A36" stroke-width=".6"/>` : '')
      + `<circle cx="${x}" cy="${y}" r="3.4" fill="${to ? '#FF5A36' : '#F4F6FA'}"/><text x="${x}" y="${y + 1.35}" font-family="Oswald" font-size="3.8" font-weight="700" text-anchor="middle" fill="#0A0C11">${n}</text>`;
  }).join('');
  const B5 = G.batter(733, { name: '상대 3번', num: 7, hand: 'L', pa: 80, pull: .6, gb: .55, hot: Array(9).fill(1) });
  const gb5 = B5.bip.filter(p => p.t === '땅볼'), gbPull5 = G.pct(gb5.filter(p => p.side === -1).length, gb5.length);
  const B6 = G.batter(409, { name: '예시', num: 9, hand: 'R', pa: 80, pull: .55, gb: .45, hot: Array(9).fill(1) });
  const p6 = B6.dirs[0].p;
  const LSEC = [[15, 45, 'rgba(255,90,54,.22)']], RSEC = [[-45, -15, 'rgba(255,90,54,.22)']];
  // 볼카운트 — 2볼 2스트라이크 + 카운트별 타율(예시)
  const bso = (() => { const row = (l, n, of, c) => `<div style="display:flex;align-items:center;gap:18px"><b style="font:700 56px/1 Oswald;width:56px">${l}</b>${Array.from({ length: of }, (_, i) => `<i style="width:50px;height:50px;border-radius:50%;box-sizing:border-box;${i < n ? 'background:' + c : 'border:4px solid var(--mute)'}"></i>`).join('')}</div>`;
    return `<div style="width:920px"><div style="display:flex;align-items:center;justify-content:space-between;background:var(--card);border-radius:28px;padding:40px 56px;box-shadow:0 0 0 2px var(--line)"><div style="display:flex;flex-direction:column;gap:22px">${row('B', 2, 3, '#3ECF8E')}${row('S', 2, 2, '#FFB020')}${row('O', 1, 2, '#FF5A36')}</div><div style="text-align:right"><div style="font:700 170px/1 Oswald">2-2</div><div class="egl">투 볼 투 스트라이크</div></div></div>
      <div style="margin-top:48px">${S.bars([{ l: '초구', t: '.350', v: .35 / .45 }, { l: '유리한 카운트', sub: '2-0 · 3-1', t: '.410', v: .41 / .45 }, { l: '2스트라이크 뒤', t: '.180', v: .18 / .45, hi: true }])}</div>
      <div class="egl" style="margin-top:20px;text-align:right">카운트별 타율 · 예시 데이터</div></div>`; })();
  // 주자 진루 — 1루 → 3루 (내야만 크게)
  const run13 = (() => { const B = { h: [50, 74], 1: [80, 44], 2: [50, 14], 3: [20, 44] }, xy = k => B[k].join(' ');
    return `<svg viewBox="0 0 100 82" width="760" style="display:block"><path d="M${xy('h')}L${xy(1)}L${xy(2)}L${xy(3)}Z" fill="rgba(255,200,140,.06)" stroke="rgba(255,255,255,.35)" stroke-width=".6"/>
      ${[1, 2, 3, 'h'].map(k => `<rect x="${B[k][0] - 2.2}" y="${B[k][1] - 2.2}" width="4.4" height="4.4" transform="rotate(45 ${xy(k)})" fill="#E8EDF5"/>`).join('')}
      <path d="M${B[1][0] - 4} ${B[1][1] - 4}L${B[2][0] + 3} ${B[2][1] + 3}L${B[3][0] + 4} ${B[3][1] - 4}" fill="none" stroke="#FF5A36" stroke-width="1.4" stroke-dasharray="3 2"/>
      <circle cx="${B[1][0]}" cy="${B[1][1] - 7}" r="3.6" fill="none" stroke="#FF5A36" stroke-width=".8"/><circle cx="${B[3][0]}" cy="${B[3][1] - 7}" r="3.6" fill="#FF5A36"/>
      ${[[1, '1루', 8, 4], [2, '2루', 0, -6], [3, '3루', -8, 4]].map(([k, t, dx, dy]) => `<text x="${B[k][0] + dx}" y="${B[k][1] + dy + 1.4}" font-size="4" font-weight="800" text-anchor="middle" fill="rgba(244,246,250,.75)">${t}</text>`).join('')}</svg>`; })();

  window.ITEMS.push(
    {
      id: 'c7', format: 'carousel', theme: 'v2', type: 'T', topic: '세이버 용어 5개 한 장 정리 (저장용)',
      hook: '세이버 용어 5개, 이 한 장이면',
      facts: ['출루율 = (안타+볼넷+사구) ÷ (타수+볼넷+사구+희생플라이)', 'OPS = 출루율 + 장타율(루타 ÷ 타수)', 'wOBA = (볼넷 0.69 · 사구 0.72 · 단타 0.89 · 2루타 1.27 · 3루타 1.62 · 홈런 2.10 의 합) ÷ (타수+볼넷+사구+희생플라이)', 'BABIP = (안타−홈런) ÷ (타수−삼진−홈런+희생플라이)', 'K% = 삼진 ÷ 타석 · BB% = 볼넷 ÷ 타석(사구 제외)',
        `${egLine} → 출루율 ${E.obp} · OPS ${E.ops} · wOBA ${E.woba} · BABIP ${E.babip} · K% ${E.kp}% · BB% ${E.bbp}%`, 'SprayLab 은 다섯 가지 모두 자동 계산', '마지막 장은 저장용 한 장 정리'],
      slides: () => [
        S.app({ chip: '기록 읽는 법 · 저장용', page: '1 / 7', h1: '세이버 용어 5개,<br><em>이 한 장</em>이면', sub: '공식과 예시 계산까지 · 마지막 장은 저장용', next: nx,
          vis: `<div class="tg">${[['출루율', 'OBP'], ['OPS', '출루율 + 장타율'], ['wOBA', '무게를 둔 출루율'], ['BABIP', '인플레이 타구 타율'], ['K% · BB%', '삼진 · 볼넷 비율']].map(([a, b], i) => `<div><i>${i + 1}</i><b>${a}</b><span>${b}</span></div>`).join('')}</div>` }),
        term(1, '<em>출루율</em><br>얼마나 살아 나갔나', '타율과 달리 볼넷 · 사구도 셉니다', '(안타 + 볼넷 + 사구)<br>÷ (타수 + 볼넷 + 사구 + 희생플라이)', `(${E.h} + ${E.bb} + ${E.hbp}) ÷ (${E.ab} + ${E.bb} + ${E.hbp} + 0)`, E.obp),
        term(2, '<em>OPS</em><br>출루율 + 장타율', '장타율 = 루타 ÷ 타수 (단타 1 · 2루타 2 · 3루타 3 · 홈런 4)', '출루율 + 장타율', `${E.obp} + ${E.slg} (루타 ${E.tb} ÷ ${E.ab}타수)`, E.ops),
        term(3, '<em>wOBA</em><br>안타마다 무게가 다르다', '볼넷 0.69 → 단타 0.89 → 2루타 1.27 → 홈런 2.10 (3루타 1.62 · 사구 0.72)', '무게 × 개수를 모두 더해서<br>÷ (타수 + 볼넷 + 사구 + 희생플라이)', `(0.69×${E.bb} + 0.72×${E.hbp} + 0.89×${E.s1} + 1.27×${E.s2} + 2.10×${E.hr}) ÷ ${E.pa}`, E.woba),
        term(4, '<em>BABIP</em><br>앞으로 간 타구의 타율', '너무 높거나 낮으면 운이 섞였을 수 있어요', '(안타 − 홈런)<br>÷ (타수 − 삼진 − 홈런 + 희생플라이)', `(${E.h} − ${E.hr}) ÷ (${E.ab} − ${E.k} − ${E.hr} + 0)`, E.babip),
        term(5, '<em>K% · BB%</em><br>선구안을 숫자로', 'K% 는 삼진, BB% 는 볼넷을 타석으로 나눕니다 (사구는 빼고)', '삼진 ÷ 타석 · 볼넷 ÷ 타석', `${E.k} ÷ ${E.pa} · ${E.bb} ÷ ${E.pa}`, `${E.kp}% · ${E.bbp}%`),
        S.app({ chip: '한 장 정리 · 저장해 두세요', page: '7 / 7', h1: '세이버 용어 5개<br><em>한 장 정리</em>', sub: `예시 타자 ${E.pa}타석 기준 · 예시 숫자`,
          vis: `<div class="gl">${[['출루율', '(안타+볼넷+사구) ÷ (타수+볼넷+사구+희플)', E.obp], ['OPS', '출루율 + 장타율(루타 ÷ 타수)', E.ops], ['wOBA', '안타마다 무게를 둔 출루율', E.woba], ['BABIP', '(안타−홈런) ÷ (타수−삼진−홈런+희플)', E.babip], ['K% · BB%', '삼진 ÷ 타석 · 볼넷 ÷ 타석', `${E.kp}%·${E.bbp}%`]].map(([a, b, c]) => `<div><b>${a}</b><span>${b}</span><i>${c}</i></div>`).join('')}
            <p>SprayLab 은 다섯 가지 모두 <em>자동 계산</em> · kimjeongcheol13.github.io/baseball-spray-chart</p></div>` }),
      ],
    },
    {
      id: 'c8', format: 'carousel', theme: 'v2', type: 'T', topic: '타구 분포로 수비 위치 잡는 법 (코치용)',
      hook: '타구 분포 보면 수비 위치가 보입니다',
      facts: [`가상의 상대 좌타자 '3번'(예시 데이터) 인플레이 타구 ${B5.bip.length}개`, `당겨친 ${B5.dirs[0].p}% · 가운데 ${B5.dirs[1].p}% · 밀어친 ${B5.dirs[2].p}%`, `땅볼 ${gb5.length}개 중 당겨친 땅볼 ${gbPull5}%`, '좌타자가 당겨친 타구는 1루 · 2루 쪽', '3루수 · 유격수 · 2루수를 한 발씩 1루 쪽으로', '스카우트 탭 → 상대 타자 → 타구 방향 · 수비 위치'],
      slides: () => [
        S.app({ chip: '코치용 · 수비 위치', page: '1 / 6', h1: '타구 분포 보면<br>수비 위치가 <em>보입니다</em>', sub: `상대 좌타자 '3번' · 인플레이 타구 ${B5.bip.length}개 · 예시 데이터`, next: nx,
          vis: `<div>${K.field(B5.bip, { w: 900, r: 1.9 })}${S.legendRes()}</div>` }),
        S.app({ chip: '① 세 방향으로 나누기', page: '2 / 6', h1: `당겨친 타구가<br><em>${B5.dirs[0].p}%</em>`, sub: '좌타자는 오른쪽(1루 쪽)이 당겨친 방향', next: nx,
          vis: `<div>${K.field(B5.bip, { w: 700, r: 1.8, sectors: LSEC })}<div class="dir3 f">${B5.dirs.map((d, i) => `<div><div class="num"${i ? '' : ' style="color:var(--acc)"'}>${d.p}%</div><span>${['당겨친', '가운데', '밀어친'][i]}</span></div>`).join('')}</div></div>` }),
        S.app({ chip: '② 땅볼만 따로 보기', page: '3 / 6', h1: `땅볼 ${gb5.length}개 중<br>당겨친 땅볼 <em>${gbPull5}%</em>`, sub: '내야 수비는 땅볼 방향으로 정합니다', next: nx,
          vis: `<div>${K.field(gb5, { w: 900, r: 2.1, sectors: LSEC })}</div>` }),
        S.app({ chip: '③ 한 발씩 옮기기', page: '4 / 6', h1: '내야 셋을<br><em>한 발씩</em> 1루 쪽으로', sub: '3루수(5) · 유격수(6) · 2루수(4) — 점선이 원래 자리', next: nx,
          vis: `<div>${K.field(gb5.map(p => ({ ...p, col: 'rgba(200,210,225,.35)' })), { w: 900, r: 1.3, sectors: LSEC, extra: men(true, true) })}</div>` }),
        S.app({ chip: '④ 앱에서는', page: '5 / 6', h1: '상대 타자를 고르면<br>타구 방향이 <em>바로</em>', sub: '스카우트 탭 → 상대 타자 → 타구 방향 · 수비 위치', next: nx, vis: S.shot('scout', [0, 2560, 390, 440], 640) }),
        S.cta({ chip: 'SprayLab', page: '6 / 6', h1: '수비 위치도<br><em>기록</em>으로', steps: ['경기마다 상대 타석도 기록', '스카우트 탭에서 상대 타자 고르기', '타구 방향 보고 수비 위치 정하기'] }),
      ],
    },
    {
      id: 'c9', format: 'carousel', theme: 'v2', type: 'T', topic: '기록지에 꼭 적을 5가지 (기록 담당용)',
      hook: '기록지에 꼭 적을 5가지',
      facts: ['① 타구 방향 — 어디로 갔나', '② 결과 — 좌중안 · 땅볼 · 삼진처럼 짧게', '③ 볼카운트 — 몇 볼 몇 스트라이크에서', '④ 투구 수 — 투수마다 몇 개', '⑤ 주자 진루 — 누가 몇 루까지', '이 다섯 가지면 타구 방향 · 카운트별 타율 · 투구 수 관리 · 타점 득점이 남음', 'SprayLab 은 타구는 탭, 나머지는 버튼으로 기록 → 기록지 · 리포트 자동'],
      slides: () => [
        S.app({ chip: '기록 담당 필독', page: '1 / 7', h1: '기록지에<br>꼭 적을 <em>5가지</em>', sub: '이것만 남겨 두면 경기 뒤 분석이 됩니다', next: nx,
          vis: `<div class="steps" style="position:static;width:100%">${['타구 방향 — 어디로 갔나', '결과 — 어떻게 됐나', '볼카운트 — 몇 대 몇에서', '투구 수 — 투수마다 몇 개', '주자 진루 — 누가 몇 루까지'].map((x, i) => `<div><b>${i + 1}</b><span>${x}</span></div>`).join('')}</div>` }),
        S.app({ chip: '① 타구 방향', page: '2 / 7', h1: '어디로 갔나<br><em>타구 방향</em>', sub: '쌓이면 약점 코스 · 수비 위치가 보입니다', next: nx, vis: S.shot('rec', [0, 285, 390, 306]) }),
        S.app({ chip: '② 결과', page: '3 / 7', h1: '어떻게 됐나<br><em>짧게</em> 적기', sub: '좌중안 · 땅볼 · 삼진처럼 — 앱에서는 버튼 하나', next: nx, vis: S.shot('sheet', [0, 470, 800, 560]) }),
        S.app({ chip: '③ 볼카운트', page: '4 / 7', h1: '<em>볼카운트</em><br>몇 대 몇에서 쳤나', sub: '쌓이면 초구 · 2스트라이크 뒤 타율이 나옵니다', next: nx, vis: bso }),
        S.app({ chip: '④ 투구 수', page: '5 / 7', h1: '투수마다<br><em>몇 개</em> 던졌나', sub: '투구 수 알림 · 다음 등판까지 쉬는 날 계산', next: nx, vis: S.shot('pit', [0, 372, 390, 210]) }),
        S.app({ chip: '⑤ 주자 진루', page: '6 / 7', h1: '누가<br><em>몇 루까지</em> 갔나', sub: '타점 · 득점 · 도루가 맞게 남습니다', next: nx, vis: `<div>${run13}<div class="egl" style="text-align:center">1루 주자 → 안타 때 3루까지</div></div>` }),
        S.cta({ chip: 'SprayLab', page: '7 / 7', h1: '종이 대신<br><em>폰 하나</em>로', steps: ['타구 떨어진 곳을 탭', '결과 · 볼카운트 · 주자는 버튼으로', '기록지 · 리포트는 자동'] }),
      ],
    },
    story({
      id: 't4', type: 'T', tag: '예시 데이터', topic: '스프레이차트 30초 읽는 법 — 당겨치기 비율 (기록 읽는 법)',
      hook: '스프레이 차트, 30초면 읽습니다', chip: '기록 읽는 법', hookHtml: '스프레이 차트,<br><em>30초</em>면<br>읽습니다', hookSize: 112, sub: '점 · 색 · 방향, 세 가지만',
      facts: [`가상의 우타자(예시 데이터) 인플레이 타구 ${B6.bip.length}개`, '점 하나 = 타구 하나(공이 떨어진 곳)', '색 = 결과(안타 · 2루타 · 홈런 · 빈 동그라미는 아웃)', `당겨친 ${p6}% · 가운데 ${B6.dirs[1].p}% · 밀어친 ${B6.dirs[2].p}%`, '우타자는 왼쪽(3루 쪽), 좌타자는 오른쪽(1루 쪽)이 당겨친 방향', '기록 화면에서 타자를 고르면 PULL% · CENTER% · OPPO% 가 바로', '음성: AI 목소리'],
      hookSay: '스프레이 차트, 삼십 초면 읽습니다.',
      scenes: [
        { l: '① 점', html: `<div class="rv" style="margin-top:60px">${K.field(B6.bip, { w: 840, r: 2 })}</div>`, say: '점 하나가 타구 하나, 공이 떨어진 곳입니다.', sub: ['점 하나가 타구 하나', '공이 떨어진 곳입니다'] },
        { l: '② 색', html: `<div style="margin-top:60px">${K.field(B6.bip, { w: 840, r: 2 })}</div><div class="rv">${S.legendRes()}</div>`, say: '색은 결과입니다. 빈 동그라미는 아웃.', sub: ['색은 결과', '빈 동그라미는 아웃'] },
        { l: '③ 방향', html: `<div style="margin-top:40px">${K.field(B6.bip, { w: 700, r: 1.9, sectors: RSEC })}</div><div class="dir3" style="margin-top:50px">${B6.dirs.map((d, i) => `<div class="rv"><div class="num"${i ? '' : ' style="color:var(--acc)"'}>${d.p}%</div><span>${['당겨친', '가운데', '밀어친'][i]}</span></div>`).join('')}</div>`,
          say: `세 칸으로 나누면, 당겨친 타구가 ${kn(p6)} 퍼센트.`, sub: ['세 칸으로 나누면', `당겨친 타구가 ${p6}%`] },
        { l: '우타 · 좌타', html: `<div class="vs">${[['우타자', RSEC, '왼쪽(3루 쪽)'], ['좌타자', LSEC, '오른쪽(1루 쪽)']].map(([w, s, d]) => `<div class="vc rv"><div class="who">${w}</div>${K.field([], { w: 340, sectors: s })}<div class="ln">당겨친 쪽<br><b style="color:var(--acc)">${d}</b></div></div>`).join('')}</div>`,
          say: '우타자는 왼쪽, 좌타자는 오른쪽이 당겨친 쪽입니다.', sub: ['우타자는 왼쪽', '좌타자는 오른쪽이 당겨친 쪽'] },
      ],
      endHtml: '당겨친 비율은<br><em>자동</em>으로', endSay: '당겨친 비율은 스프레이랩이 자동으로 계산합니다. 기본 무료.',
    }),
    story({
      id: 't5', type: 'T', tag: '예시 숫자', topic: '타율 3할인데 wOBA는 왜 낮을까 — 안타마다 무게가 다르다 (기록 읽는 법)',
      hook: '타율 3할인데 wOBA는 왜 낮을까?', chip: '기록 읽는 법', hookHtml: '타율 <em>3할</em>인데<br>wOBA는<br>왜 낮을까?', hookSize: 112, sub: '안타에도 무게가 있습니다',
      facts: [`A: ${WA.ab}타수 ${WA.h}안타(전부 단타) 볼넷 0 → 타율 ${WA.avg} · wOBA ${WA.woba}`, `B: ${WB.ab}타수 ${WB.h}안타(단타 ${WB.s1} · 2루타 ${WB.s2} · 홈런 ${WB.hr}) 볼넷 ${WB.bb} → 타율 ${WB.avg} · wOBA ${WB.woba}`, 'wOBA 무게: 볼넷 0.69 · 사구 0.72 · 단타 0.89 · 2루타 1.27 · 3루타 1.62 · 홈런 2.10', 'wOBA = 무게 × 개수의 합 ÷ (타수+볼넷+사구+희생플라이)', 'SprayLab 은 wOBA를 자동 계산', '음성: AI 목소리'],
      hookSay: '타율 삼할인데, 더블유오바는 왜 낮을까요?',
      scenes: [
        { l: 'A 타자', html: `<div class="vs">${card('A', `${WA.ab}타수 ${WA.h}안타`, [['타율', WA.avg]])}</div>`, say: '에이 타자, 서른 타수 아홉 안타. 타율 삼할입니다.', sub: ['A 타자, 30타수 9안타', '타율 3할'] },
        { l: 'A 타자의 wOBA', html: `<div class="vs">${card('타율', `${WA.ab}타수 ${WA.h}안타`, [['', WA.avg]])}${card('wOBA', '9안타 전부 단타<br>볼넷 0', [['', WA.woba]], ' hi')}</div>`,
          say: '그런데 더블유오바는 이할 육푼 칠리. 안타 아홉 개가 전부 단타, 볼넷은 없습니다.', sub: [`그런데 wOBA는 ${WA.woba}`, '9안타 전부 단타 · 볼넷 0'] },
        { l: '무게가 다릅니다', html: `<div class="rv" style="margin-top:20px">${S.bars([['볼넷', .69], ['사구', .72], ['단타', .89], ['2루타', 1.27], ['3루타', 1.62], ['홈런', 2.10]].map(([l, w]) => ({ l, v: w / 2.1, t: w.toFixed(2), hi: w > 1 })))}</div>`,
          say: '더블유오바는 안타마다 무게가 다릅니다. 단타보다 이루타, 이루타보다 홈런이 큽니다.', sub: ['wOBA는 안타마다 무게가 다릅니다', '단타 < 2루타 < 홈런'] },
        { l: 'B 타자', html: `<div class="vs">${card('A', `${WA.ab}타수 ${WA.h}안타<br>전부 단타`, [['타율', WA.avg], ['wOBA', WA.woba]])}${card('B', `${WB.ab}타수 ${WB.h}안타<br>장타 ${WB.s2 + WB.hr} · 볼넷 ${WB.bb}`, [['타율', WB.avg], ['wOBA', WB.woba]], ' hi')}</div>`,
          say: '타율 이할 오푼인 비 타자는, 장타와 볼넷으로 더블유오바 삼할 육푼 삼리.', sub: [`타율 ${WB.avg} B 타자는`, `장타 · 볼넷으로 wOBA ${WB.woba}`] },
      ],
      endHtml: '타율 옆에<br><em>wOBA</em>도 보세요', endSay: '더블유오바는 스프레이랩이 자동으로 계산합니다. 기본 무료.',
    }),
    story({
      id: 't6', type: 'T', tag: '예시 숫자', topic: 'K% · BB%로 보는 선구안 (기록 읽는 법)',
      hook: '선구안, 숫자로 보는 법', chip: '기록 읽는 법', hookHtml: '선구안,<br><em>숫자</em>로<br>보는 법', sub: '삼진과 볼넷을 타석으로 나누세요',
      facts: ['K%(삼진 비율) = 삼진 ÷ 타석', 'BB%(볼넷 비율) = 볼넷 ÷ 타석 (사구는 넣지 않음)', '예시 타자 전반기 40타석 삼진 12 · 볼넷 2 → K% 30% · BB% 5%', '후반기 40타석 삼진 6 · 볼넷 6 → K% 15% · BB% 15%', 'SprayLab 은 K% · BB%를 자동 계산', '음성: AI 목소리'],
      hookSay: '선구안, 숫자로 보는 법.',
      scenes: [
        { l: '공식', html: `<div class="vs">${card('K%', '삼진 ÷ 타석', [])}${card('BB%', '볼넷 ÷ 타석<br>(사구는 빼고)', [])}</div>`, say: '삼진 비율은 삼진 나누기 타석, 볼넷 비율은 볼넷 나누기 타석.', sub: ['K% = 삼진 ÷ 타석', 'BB% = 볼넷 ÷ 타석'] },
        { l: '전반기 40타석', html: `<div class="vs">${card('전반기', '40타석<br>삼진 12 · 볼넷 2', [['K%', '30%'], ['BB%', '5%']])}</div>`, say: '전반기 사십 타석, 삼진 열두 개에 볼넷 두 개. 삼진 삼십 퍼센트, 볼넷 오 퍼센트.', sub: ['전반기 40타석, 삼진 12 · 볼넷 2', 'K% 30% · BB% 5%'] },
        { l: '후반기 40타석', html: `<div class="vs">${card('전반기', '40타석<br>삼진 12 · 볼넷 2', [['K%', '30%'], ['BB%', '5%']])}${card('후반기', '40타석<br>삼진 6 · 볼넷 6', [['K%', '15%'], ['BB%', '15%']], ' hi')}</div>`, say: '후반기엔 삼진 여섯 개, 볼넷 여섯 개. 삼진은 반으로, 볼넷은 세 배로.', sub: ['후반기 삼진 6 · 볼넷 6', '삼진은 반으로, 볼넷은 세 배로'] },
        { l: '그래서', html: '<div class="say2 rv" style="margin-top:160px">삼진이 줄고<br>볼넷이 늘면<br><em>선구안</em>이 좋아진 것</div>', say: '삼진이 줄고 볼넷이 늘었다면, 공을 보는 눈이 좋아진 겁니다.', sub: ['삼진이 줄고 볼넷이 늘면', '공을 보는 눈이 좋아진 것'] },
      ],
      endHtml: '선구안도<br><em>숫자</em>로 남습니다', endSay: '삼진 비율과 볼넷 비율은 스프레이랩이 자동으로 계산합니다. 기본 무료.',
    }),
  );

  // ── 11-16 주: 새 콘텐츠 — 릴스 t7 · r5(화면 녹화) · y5, 캐러셀 c10 · c11 · c12 ──
  const H1 = stat({ ab: 50, s1: 15, hr: 1, k: 10 }), HA = stat({ ab: 50, s1: 10, hr: 1, k: 10 }), HB = stat({ ab: 50, s1: 10, hr: 1, k: 20 });   // BABIP 릴스: 전반기 · 후반기 A · B
  if ([H1.avg, H1.babip, HA.avg, HA.babip, HB.babip].join() !== '.320,.385,.220,.256,.345') throw new Error('t7 음성 숫자를 고쳐야 함');   // 음성은 한글로 적어 둠
  // 화면 녹화 장면 — 녹화는 appshots.mjs rec1 (shots/rec1.mp4 · rec.js), 칸은 앱 CSS px
  const REC_SC = [
    { l: '① 지금 타자', m: 'bat', to: 'count', a: [0, 120, 390], b: [0, 120, 390], say: ['타순표에서 지금 타자를 고릅니다'] },
    { l: '② 볼카운트', m: 'count', to: 'hit', a: [0, 300, 390], b: [0, 290, 390], say: ['공마다 볼, 스트라이크 버튼을 누르고'] },
    { l: '③ 타구', m: 'hit', to: 'report', a: [0, 230, 390], b: [0, 330, 390], say: ['타구가 떨어진 곳을 누르고', '장타, 2루타를 고르면 저장 끝'] },
    { l: '④ 경기 리포트', m: 'report', to: 'end', a: [-45, 0, 480], b: [-45, 0, 480], say: ['경기 리포트는 메뉴에서 바로'] },
  ];
  const LINK = `<div style="padding:22px 28px;border-radius:8px 30px 30px 30px;background:#232A37"><div style="font:800 36px/1.3 'Noto Sans KR'">📡 SprayLab 실시간 중계</div><div style="margin-top:8px;font:500 30px/1.3 'Noto Sans KR';color:var(--tx2)">로그인 없이 바로 열려요</div></div>`;
  window.ITEMS.push(
    story({
      id: 't7', type: 'T', tag: '예시 숫자', topic: '타율이 떨어졌는데, 운일까? — BABIP와 삼진 같이 보기 (기록 읽는 법)',
      hook: '타율이 떨어졌는데, 운일까 실력일까?', chip: '기록 읽는 법', hookHtml: '타율이 <em>뚝</em>,<br>운일까<br>실력일까?', sub: 'BABIP와 삼진을 같이 보세요',
      facts: [`전반기 ${H1.ab}타수 ${H1.h}안타(홈런 ${H1.hr}) 삼진 ${H1.k} → 타율 ${H1.avg} · BABIP ${H1.babip}`, `후반기 A: ${HA.ab}타수 ${HA.h}안타(홈런 ${HA.hr}) 삼진 ${HA.k} → 타율 ${HA.avg} · BABIP ${HA.babip} — 삼진은 그대로, 운이 섞였을 수 있음`, `후반기 B: ${HB.ab}타수 ${HB.h}안타(홈런 ${HB.hr}) 삼진 ${HB.k} → 타율 ${HB.avg} · BABIP ${HB.babip} — 삼진이 두 배, 운보다 컨택 문제`, 'BABIP = (안타−홈런) ÷ (타수−삼진−홈런+희생플라이) — 앞으로 간 타구 중 안타가 된 비율', '리그 평균 같은 기준 숫자는 쓰지 않는다', 'SprayLab 은 BABIP · K% 를 자동 계산', '음성: AI 목소리'],
      hookSay: '타율이 뚝 떨어졌다. 운일까요, 실력일까요?',
      scenes: [
        { l: '타율이 떨어졌다', html: `<div class="vs">${card('전반기', `${H1.ab}타수 ${H1.h}안타`, [['타율', H1.avg]])}${card('후반기', `${HA.ab}타수 ${HA.h}안타`, [['타율', HA.avg]], ' hi')}</div>`, say: '전반기 타율 삼할 이푼, 후반기는 이할 이푼.', sub: [`전반기 ${H1.avg}`, `후반기 ${HA.avg}`] },
        { l: 'BABIP', html: `<div class="rv" style="margin-top:40px">${fx('BABIP · 앞으로 간 타구의 타율', '(안타 − 홈런)<br>÷ (타수 − 삼진 − 홈런 + 희생플라이)')}</div><div class="say2 rv" style="margin-top:90px">삼진 · 홈런은<br><em>빼고</em> 셉니다</div>`,
          say: '이럴 땐 바빕을 봅니다. 앞으로 간 타구 중 안타가 된 비율, 삼진과 홈런은 빼고 셉니다.', sub: ['이럴 땐 BABIP', '앞으로 간 타구 중 안타가 된 비율', '삼진 · 홈런은 빼고 셉니다'] },
        { l: '삼진은 그대로라면', html: `<div class="vs">${card('전반기', `${H1.ab}타수 ${H1.h}안타<br>삼진 ${H1.k}`, [['타율', H1.avg], ['BABIP', H1.babip]])}${card('후반기 A', `${HA.ab}타수 ${HA.h}안타<br>삼진 ${HA.k}`, [['타율', HA.avg], ['BABIP', HA.babip]], ' hi')}</div>`,
          say: '삼진은 열 개 그대로인데, 바빕만 삼할 팔푼 오리에서 이할 오푼 육리로. 운이 섞였을 수 있어요.', sub: ['삼진은 10개 그대로', `BABIP만 ${H1.babip} → ${HA.babip}`, '운이 섞였을 수 있어요'] },
        { l: '삼진이 늘었다면', html: `<div class="vs">${card('후반기 A', `${HA.ab}타수 ${HA.h}안타<br>삼진 ${HA.k}`, [['타율', HA.avg], ['BABIP', HA.babip]])}${card('후반기 B', `${HB.ab}타수 ${HB.h}안타<br>삼진 ${HB.k}`, [['타율', HB.avg], ['BABIP', HB.babip]], ' hi')}</div>`,
          say: '같은 이할 이푼이라도 삼진이 두 배로 늘었다면, 운보다 컨택이 문제입니다.', sub: [`같은 ${HB.avg}라도 삼진이 두 배면`, '운보다 컨택이 문제'] },
      ],
      endHtml: '타율이 떨어지면<br><em>삼진</em>부터 보세요', endSay: '바빕과 삼진 비율은 스프레이랩이 자동으로 계산합니다. 기본 무료.',
    }),
    {
      id: 'c10', format: 'carousel', theme: 'v2', type: 'F', topic: '경기 끝나면 기사 한 편 — 경기 기사 자동',
      hook: '경기 끝나면 기사 한 편이 자동으로',
      facts: ['경기 리포트(GAME REPORT) 공유 줄의 「경기 기사」 버튼', '기록된 숫자(점수 · 안타 · 홈런 · 타점 · 투구 수)만으로 짧은 기사를 씀 — 기록하지 않은 플레이는 안 들어감', 'AI · 서버 없이 앱 안에서 바로', '선수 이름은 기본으로 가림(#등번호 · 성OO) — 「선수 실명 포함」을 켤 때만 실명', '복사 · 보내기로 학부모 · 팀 단톡방에', '그림 속 기사는 샘플 경기로 만든 예시'],
      slides: () => [
        S.app({ chip: '경기 기사 · 자동', page: '1 / 5', h1: '경기 끝나면<br><em>기사 한 편</em>', sub: '기록한 숫자로 경기 기사를 바로 써 줍니다', vis: S.shot('recap', [0, 285, 390, 300]), next: nx }),
        S.app({ chip: '① 버튼 하나', page: '2 / 5', h1: '경기 리포트에서<br><em>경기 기사</em> 누르기', sub: '경기 저장 · 스토리 · 피드 · 리그 기록지 옆', vis: S.shot('recap', [0, 105, 390, 175]), next: nx }),
        S.app({ chip: '② 기록된 숫자만', page: '3 / 5', h1: '<em>기록된 숫자</em>로만<br>씁니다', sub: '점수 · 안타 · 홈런 · 투구 수 — 기록 안 한 플레이는 빼고', vis: S.shot('recap', [0, 470, 390, 220]), next: nx }),
        S.app({ chip: '③ 이름 가리고 공유', page: '4 / 5', h1: '이름은 가리고<br><em>바로 공유</em>', sub: '기본은 #등번호 · 성OO — 실명은 켤 때만', vis: S.shot('recap', [0, 690, 390, 110]), next: nx }),
        S.cta({ chip: 'SprayLab', page: '5 / 5', h1: '경기 기록이<br><em>기사</em>가 됩니다', steps: ['경기 중에 타석 기록', '경기 끝나면 경기 리포트', '경기 기사 → 복사 · 보내기'] }),
      ],
    },
    {
      id: 'c11', format: 'carousel', theme: 'v2', type: 'F', aud: '유소년', topic: '투구 수 알림 · 휴식일 — 어린 투수 어깨 지키기 (유소년 · 엘리트 코치용)',
      hook: '투구 수, 세는 것보다 알림이 먼저',
      facts: ['경기 설정 → 「투구 수 알림 · 휴식일」 켜기 (이 기기에만 저장)', '하루 최대 투구 수 · 투구 수별 쉬는 날 · 3일 연속 등판 금지를 팀이 직접 정함', '기본값 버튼(고교 · 중학 · 리틀 11~12 · 리틀 9~10)은 출발점 — 대회 요강과 다를 수 있으니 꼭 확인하고 고쳐 쓰기', '투구 기록 화면에 오늘 투구 수 · 최대 · 다음 등판 가능한 날이 한 줄로', '그림 속 숫자는 예시 — 캡션에 규정 숫자(최대 몇 구 · 며칠 휴식)는 쓰지 않는다'],
      slides: () => [
        S.app({ chip: '유소년 · 엘리트 코치용', page: '1 / 4', h1: '투구 수,<br><em>알림</em>이 먼저', sub: '경기 설정에서 켜면 하루 최대 · 쉬는 날을 앱이 계산', vis: S.shot('plcard', [0, 0, 390, 300]), next: nx }),
        S.app({ chip: '① 기본값은 출발점', page: '2 / 4', h1: '기본값은 출발점,<br><em>요강대로</em> 고치기', sub: '대회 요강과 다를 수 있어요 — 꼭 확인하고 고쳐 쓰세요', vis: S.shot('plcard', [0, 430, 390, 220]), next: nx }),
        S.app({ chip: '② 던지는 중에', page: '3 / 4', h1: '오늘 몇 구,<br><em>언제부터</em> 다시?', sub: '공 누를 때마다 투구 수 · 다음 등판 가능한 날', vis: `<div style="display:flex;flex-direction:column;gap:26px">${S.shot('plbar', [0, 245, 390, 205], 760)}${S.shot('plbar', [0, 627, 390, 24], 760, false)}</div>`, next: nx }),
        S.cta({ chip: 'SprayLab', page: '4 / 4', h1: '어린 어깨,<br><em>숫자</em>로 지키기', steps: ['경기 설정 → 투구 수 알림 켜기', '기본값을 대회 요강대로 고치기', '공 누를 때마다 투구 수 · 쉬는 날 자동'] }),
      ],
    },
    {
      id: 'r5', format: 'reel', theme: 'v2', type: 'F', topic: '한 타석 기록, 실제 화면 그대로 — 샘플 모드 화면 녹화', reel: 'screen', rec: 'rec1',
      hook: '한 타석 기록, 실제 화면 그대로', chip: '화면 녹화', hookHtml: '한 타석 기록,<br><em>실제 화면</em><br>그대로', sub: '샘플 모드에서 앱을 그대로 녹화했어요', introShot: ['rec', [0, 120, 390, 172]],
      endHtml: '폰 하나로<br><em>한 타석</em> 끝',
      facts: ['샘플 모드(앱 안의 예시 경기)에서 실제 앱 화면을 녹화 — 빨리 감기 없음', '순서: 타순표에서 지금 타자 고르기 → 볼 · 스트라이크 버튼 → 타구 떨어진 곳 탭 → 장타 → 2루타 → 바로 저장(되돌리기 가능)', '☰ 메뉴 → 경기 리포트', '화면 속 선수 이름 · 기록은 샘플 데이터', '음성: AI 목소리'],
      scenes: REC_SC, says: says('한 타석 기록, 실제 화면으로 보여 드릴게요.', REC_SC, '설치 없이 웹에서 바로. 스프레이랩, 기본 무료입니다.'),
    },
    {
      id: 'c12', format: 'carousel', theme: 'v2', type: 'F', aud: '사회인', topic: '타순 추천 — 지난 기록으로 현대식 타순',
      hook: '타순, 기록으로 짜 보면 이렇게',
      facts: ['경기 설정 → 우리 팀 라인업의 「타순 추천」 — 저장 경기 + 지금 경기 기록으로 계산', '현대식(The Book) 순서: wOBA 상위 3명 중 출루율 최고 = 1번, 나머지 둘 중 장타력(ISO) 높은 쪽 = 4번, 다른 한 명 = 2번, 4위 = 3번, 5위부터 = 5번~', '기록 10타석 미만인 선수는 기록 부족으로 뒤에', '타자마다 출루율 · 장타율 · wOBA 와 자리 이유 한 줄', '「이 순서로 적용」 한 번, 되돌리기도 한 번 — 최종 결정은 감독', '그림 속 선수 · 기록은 샘플 데이터'],
      slides: () => [
        S.app({ chip: '타순 고민될 때', page: '1 / 5', h1: '타순,<br><em>기록</em>으로 짜 보면', sub: '지난 기록으로 추천 순서를 한 번에', vis: S.shot('lineup', [0, 40, 390, 540], 490), next: nx }),
        S.app({ chip: '① 현대식 타순', page: '2 / 5', h1: '제일 잘 치는 셋은<br><em>1 · 2 · 4번</em>', sub: 'wOBA 상위 3명 기준 · 세이버메트릭스 책 「The Book」 방식', next: nx,
          vis: `<div class="steps" style="position:static;width:100%">${[['1', '상위 3명 중 출루율 최고'], ['2', '상위 3명 중 남은 한 명'], ['3', '4번째로 좋은 타자'], ['4', '상위 3명 중 장타력 최고'], ['5~', '나머지는 wOBA 순서대로']].map(([n, x]) => `<div><b>${n}</b><span>${x}</span></div>`).join('')}</div>` }),
        S.app({ chip: '② 자리마다 이유', page: '3 / 5', h1: '왜 이 자리인지<br><em>이유</em>까지', sub: '출루율 · 장타율 · wOBA 와 한 줄 설명', vis: S.shot('lineup', [0, 150, 390, 270]), next: nx }),
        S.app({ chip: '③ 적용은 한 번', page: '4 / 5', h1: '마음에 들면<br><em>이 순서로 적용</em>', sub: '되돌리기도 한 번 · 최종 결정은 감독님', vis: S.shot('lineup', [0, 600, 390, 205]), next: nx }),
        S.cta({ chip: 'SprayLab', page: '5 / 5', h1: '감 대신<br><em>기록</em>으로 타순', steps: ['경기마다 타석 기록', '경기 설정 → 타순 추천', '이 순서로 적용 · 되돌리기'] }),
      ],
    },
    story({
      id: 'y5', type: 'G', aud: '유소년', topic: '못 간 경기, 지금 몇 대 몇? — 학부모 실시간 링크 (리틀 · 유소년, 상황극)',
      hook: '못 간 경기, 지금 몇 대 몇이에요?', chip: '리틀 · 유소년 야구', hookHtml: '못 간 경기,<br>지금<br><em>몇 대 몇</em>?', sub: '학부모방에 꼭 올라오는 질문',
      facts: ['학부모방 대화는 지어낸 상황극', '기록하는 폰에서 「실시간 링크」를 만들어 보내면 받은 사람은 로그인 없이 열어 봄', '점수 · 이닝 · 최근 타석, 20초마다 저절로 새로 고침', '선수 이름은 기본으로 가림(#등번호 · 성OO) — 실명은 켤 때만', '경기가 끝나면 「경기 끝」 표시, 다음 경기도 같은 링크로', '그림 속 기록은 샘플 데이터', '음성: AI 목소리'],
      hookSay: '못 간 경기, 지금 몇 대 몇이에요?',
      scenes: [
        { l: '토요일 오전', html: chat([['5번 어머니', '오늘 경기 어떻게 되고 있어요?'], ['5번 어머니', '일이 있어서 못 갔어요 ㅠㅠ'], ['9번 아버지', '저도요… 점수라도 알고 싶네요']], 3, PAR), say: '경기 날, 못 간 학부모님은 점수가 제일 궁금합니다.', sub: ['경기 날, 못 간 학부모님은', '점수가 제일 궁금합니다'] },
        { l: '코치', html: chat([['9번 아버지', '저도요… 점수라도 알고 싶네요'], ['코치', '실시간 링크 보내 드려요!'], ['코치', LINK]], 2, PAR), say: '코치가 실시간 링크 하나를 보내면,' },
        { l: '링크를 열면', html: rvShot('live', [0, 0, 390, 400], 760), say: '로그인 없이 점수와 이닝이 바로 보입니다.', sub: ['로그인 없이', '점수와 이닝이 바로'] },
        { l: '최근 타석', html: rvShot('live', [0, 370, 390, 360], 760), say: '최근 타석은 이십 초마다 저절로 바뀌고, 이름은 등번호로 가려집니다.', sub: ['최근 타석은 20초마다 저절로', '이름은 등번호로 가려서'] },
        { l: '3분 뒤', html: chat([['코치', LINK], ['5번 어머니', '#5 2루타!! 우리 애예요 😭'], ['9번 아버지', '일하다가 소리 지를 뻔했네요']], 2, PAR), say: '경기장에 못 가도, 우리 아이 타석을 놓치지 않습니다.', sub: ['경기장에 못 가도', '우리 아이 타석을 놓치지 않아요'] },
      ],
      endHtml: '못 가는 날도<br><em>실시간</em>으로', endSay: '못 가는 날도 실시간으로. 스프레이랩, 기본 무료.',
    }),
    // 11-24 주 묶음 — 11-09 기준선: 학부모방 질문형(y1)이 이탈 최저 · 유일한 공유 → 같은 틀로 3개
    story({
      id: 'y6', type: 'G', aud: '유소년', tag: '예시 숫자', topic: '우리 애 오늘 무안타인데, 왜 칭찬받았죠? — 볼넷과 출루율 (리틀 · 유소년, 상황극)',
      hook: '우리 애 오늘 무안타인데, 왜 칭찬받았죠?', chip: '리틀 · 유소년 야구', hookHtml: '오늘 <em>무안타</em>인데,<br>왜 칭찬<br>받았죠?', hookSize: 112, sub: '안타 말고도 1루는 갑니다',
      facts: ['학부모방 대화는 지어낸 상황극', '오늘 4타석: 볼넷 · 볼넷 · 땅볼 · 볼넷 → 1타수 0안타 볼넷 3', '타율 .000 · 출루율 .750', '출루율 = (안타+볼넷+사구) ÷ (타수+볼넷+사구+희생플라이) = 3 ÷ 4', 'SprayLab 은 타석 결과만 누르면 출루율을 자동 계산', '그림 속 숫자는 예시', '음성: AI 목소리'],
      hookSay: '우리 애 오늘 무안타인데, 왜 칭찬받았죠?',
      scenes: [
        { l: '경기 끝나고', html: chat([['2번 어머니', '오늘 저희 애 못 쳤죠 ㅠㅠ'], ['2번 어머니', '네 타석 무안타래요…']], 2, PAR), say: '안타 없는 날, 학부모님 마음은 무겁습니다.', sub: ['안타 없는 날', '학부모님 마음은 무겁습니다'] },
        { l: '오늘 네 타석', html: `<div class="tg">${[['볼넷', '1루 ✓'], ['볼넷', '1루 ✓'], ['땅볼', '아웃'], ['볼넷', '1루 ✓']].map(([r, t], i) => `<div class="rv"><i>${i + 1}</i><b>${r}</b><span>${t}</span></div>`).join('')}</div>`,
          say: '그런데 네 타석을 다시 보면, 볼넷, 볼넷, 땅볼, 볼넷.', sub: ['네 타석을 다시 보면', '볼넷 · 볼넷 · 땅볼 · 볼넷'] },
        { l: '숫자로 보면', html: `<div class="vs">${[['타율', '안타 0', '.000'], ['출루율', '1루 3번', '.750']].map(([k, ln, v], i) => `<div class="vc rv${i ? ' hi' : ''}"><div class="who">오늘</div><div class="ln">${ln}</div><div class="k">${k}</div><div class="v">${v}</div></div>`).join('')}</div>`,
          say: '타율은 영이지만, 출루율은 칠할 오푼. 일루를 세 번 밟았습니다.', sub: ['타율은 0, 출루율은 .750', '1루를 세 번 밟았습니다'] },
        { l: '코치', html: chat([['2번 어머니', '네 타석 무안타래요…'], ['코치', '오늘 1루 세 번 나갔습니다 👏'], ['코치', '나쁜 공 참는 것도 실력이에요'], ['2번 어머니', '그런 거였군요 감사해요!']], 3, PAR),
          say: '나쁜 공을 참는 것도, 점수를 만드는 실력입니다.', sub: ['나쁜 공을 참는 것도', '점수를 만드는 실력입니다'] },
      ],
      endHtml: '안타가 없어도<br><em>기록</em>엔 남습니다', endSay: '안타가 없어도 기록에는 남습니다. 스프레이랩, 기본 무료.',
    }),
    story({
      id: 'y7', type: 'G', aud: '유소년', topic: '우리 애, 몇 이닝 뛰었어요? — 포지션별 수비 이닝 표 (리틀 · 유소년, 상황극)',
      hook: '우리 애, 몇 이닝 뛰었어요?', chip: '리틀 · 유소년 야구', hookHtml: '우리 애,<br><em>몇 이닝</em><br>뛰었어요?', sub: '코치도 다 기억하긴 어려운 질문',
      facts: ['학부모방 대화는 지어낸 상황극', '라인업에 수비 위치(투수 · 포수 · 유격 …)를 적으면 팀 탭 「포지션별 수비 이닝」 표에 선수마다 합계 · 경기 수 · 자리별 이닝이 쌓임', '교체 · 수비 위치 바꾸기는 경기 운영 모드로 기록한 것만 들어감', '그림 속 기록은 샘플 데이터(11경기, 경기마다 수비 위치를 한 칸씩 돌림)', '음성: AI 목소리'],
      hookSay: '우리 애, 몇 이닝 뛰었어요?',
      scenes: [
        { l: '시즌 중반', html: chat([['4번 어머니', '코치님 저희 애 이번 시즌 몇 이닝 뛰었어요?'], ['8번 아버지', '저희 애는 우익수만 한 것 같아서요 ㅠ']], 2, PAR), say: '시즌 중반이 되면 이런 질문이 옵니다.', sub: ['시즌 중반이 되면', '이런 질문이 옵니다'] },
        { l: '코치', html: chat([['8번 아버지', '저희 애는 우익수만 한 것 같아서요 ㅠ'], ['코치', '음… 확인해 보고 말씀드릴게요 😅']], 1, PAR), say: '솔직히, 코치도 다 기억하긴 어렵습니다.', sub: ['솔직히', '코치도 다 기억하긴 어렵습니다'] },
        { l: '포지션별 수비 이닝', html: rvShot('fieldinn', [0, 92, 390, 605], 640), say: '라인업에 수비 위치만 적어 두면, 선수마다 몇 이닝 뛰었는지 쌓입니다.', sub: ['라인업에 수비 위치만 적어 두면', '선수마다 몇 이닝 뛰었는지'] },
        { l: '자리마다', html: rvShot('fieldinn2', [0, 92, 390, 605], 640), say: '어느 자리에서 몇 이닝인지까지 한눈에.', sub: '어느 자리에서 몇 이닝인지까지' },
        { l: '다음 날', html: chat([['코치', S.shot('fieldinn', [0, 92, 390, 605], 420)], ['8번 아버지', '우익수만 한 게 아니었네요'], ['4번 어머니', '11경기 다 뛰었네요 😊']], 3, PAR), say: '숫자로 보여 드리면, 서운할 일이 줄어듭니다.', sub: ['숫자로 보여 드리면', '서운할 일이 줄어듭니다'] },
      ],
      endHtml: '출전 시간도<br><em>숫자</em>로', endSay: '출전 시간도 숫자로. 스프레이랩, 기본 무료.',
    }),
    story({
      id: 'y8', type: 'G', aud: '유소년', topic: '올해 우리 애, 어땠어요? — 시즌 성적 · 이런 타자예요 (리틀 · 유소년, 상황극)',
      hook: '올해 우리 애, 어땠어요?', chip: '리틀 · 유소년 야구', hookHtml: '올해<br>우리 애,<br><em>어땠어요?</em>', sub: '시즌 끝, 학부모방에 오는 질문',
      facts: ['학부모방 대화는 지어낸 상황극', '경기마다 타석을 찍어 두면 선수마다 시즌 성적(타율 · 출루율 · 장타율 · wOBA)이 자동으로', '「○○은 이런 타자예요」 — 숫자를 문장으로 정리(팀 안 순위 · 삼진 · 2스트라이크)', '화면을 캡처해 가족 단톡방에 공유', '그림 속 기록은 샘플 데이터', '음성: AI 목소리'],
      hookSay: '올해 우리 애, 어땠어요?',
      scenes: [
        { l: '납회 날', html: chat([['1번 어머니', '한 시즌 감사했습니다 🙏'], ['1번 어머니', '올해 저희 애 어땠어요?'], ['6번 아버지', '저희 애도 궁금해요!']], 3, PAR), say: '시즌이 끝나면, 학부모님은 아이의 한 해가 궁금합니다.', sub: ['시즌이 끝나면', '아이의 한 해가 궁금합니다'] },
        { l: '시즌 성적', html: rvShot('bat', [0, 370, 390, 300], 840), say: '경기마다 타석을 찍어 두면, 아이마다 시즌 성적이 쌓입니다.', sub: ['경기마다 타석을 찍어 두면', '아이마다 시즌 성적이 쌓입니다'] },
        { l: '이런 타자예요', html: rvShot('bat', [0, 2310, 390, 310], 840), say: '숫자는 문장으로. 잘하는 것과 버티는 힘까지 정리해 줍니다.', sub: ['숫자는 문장으로', '잘하는 것까지 정리해 줍니다'] },
        { l: '1분 뒤', html: chat([['코치', S.shot('bat', [0, 2310, 390, 310], 480)], ['1번 어머니', '할머니께도 보내 드렸어요'], ['6번 아버지', '삼진이 제일 적다니 ㅎㅎ 뿌듯하네요']], 3, PAR), say: '캡처 한 장이면, 할머니 할아버지께도.', sub: ['캡처 한 장이면', '할머니 할아버지께도'] },
      ],
      endHtml: '아이의 한 시즌,<br><em>숫자</em>로 남기기', endSay: '아이의 한 시즌, 숫자로 남겨 두세요. 스프레이랩, 기본 무료.',
    }),
  );

  // ── 밖에서 만든 릴스 (ext) — build.mjs 는 찍지 않는다. 영상 · 표지는 social/pool/ 에 직접 넣는다 (11-10 추가) ──
  window.ITEMS.push(
    { id: 'k1', format: 'reel', ext: true, type: 'G', aud: '사회인', seconds: 16, cover: 'k1_cover.jpg', files: ['k1.mp4'],
      topic: '너네 팀에도 꼭 있는 타자 5종류 — 타구 차트로 보는 타자 유형 (공감 · 댓글 참여)', hook: '너네 팀에도 꼭 있는 타자 5종류',
      facts: ['타자 유형 5가지: 당겨치기 원툴 · 똑딱이 장인 · 내야 땅볼 수집가 · 뜬공 제조기 · 선풍기', '유형마다 타구 차트 한 장 — 차트는 예시 그림(가상 데이터)', '선수 영상은 AI로 만든 영상 (실제 인물 · 실제 경기 아님)', '끝에 「넌 몇 번?」 — 댓글에 팀원 소환하기', '내 타구를 기록해 두면 타구 방향이 차트로 남는다', '음성: AI 목소리 · 음악: Bouncer (Of Far Different Nature, CC0)'] },
    { id: 'k2', format: 'reel', ext: true, type: 'G', aud: '사회인', seconds: 16.2, cover: 'k2_cover.jpg', files: ['k2.mp4'],
      topic: '너네 팀에도 꼭 있는 투수 5종류 — 제구 그림으로 보는 투수 유형 (공감 · 댓글 참여)', hook: '너네 팀에도 꼭 있는 투수 5종류',
      facts: ['투수 유형 5가지: 한가운데 직구맨 · 아리랑볼 장인 · 몸쪽 승부사 · 볼넷 자판기 · 1회 에이스', '유형마다 스트라이크 존 그림 한 장(포수 시점) — 예시 그림(가상 데이터)', '선수 영상은 AI로 만든 영상 (실제 인물 · 실제 경기 아님)', '끝에 「넌 몇 번?」 — 댓글에 팀원 소환하기', '투구 위치를 기록해 두면 제구가 그림으로 남는다', '음성: AI 목소리 · 음악: Bouncer (Of Far Different Nature, CC0)'] },
    { id: 'k3', format: 'reel', ext: true, type: 'D', aud: '전체', seconds: 10.1, cover: 'k3_cover.jpg', files: ['k3.mp4'],
      topic: '한 타석을 3D로 — 던지고, 치고, 뛰는 사이 타구는 차트에 남는다', hook: '던지고, 치고, 뛰는 사이',
      facts: ['투구 → 타격 → 타구 → 주루, 한 타석을 3D 장면으로', '마지막에 타구가 떨어진 자리들이 스프레이 차트로 남는다', '3D 장면 · 예시 데이터 (실제 경기 아님)', '음성: AI 목소리'] },
  );
  // ── 11-16 추가: 「5종류」 틀 릴스 4편 (ext) — 앱 화면은 실제 화면(샘플 모드 · 예시 데이터), 사람 영상은 AI ──
  window.ITEMS.push(
    { id: 'k4', format: 'reel', ext: true, type: 'G', aud: '유소년', seconds: 16, cover: 'k4_cover.jpg', files: ['k4.mp4'],
      topic: '코치님 단톡방에 꼭 오는 질문 5가지 — 학부모 질문에 앱 화면 한 장으로 답하기 (유소년 코치용 · 프로필 고정)', hook: '코치님 단톡방에 꼭 오는 질문 5가지',
      facts: ['학부모 질문 5가지: 우리 애 오늘 쳤어요? · 요즘 왜 안 맞아요? · 우리 애는 어떤 타자예요? · 연습 땐 잘 치던데요? · 왜 맨날 8번이에요?', '질문마다 답이 되는 앱 화면 한 장 — 선수 카드 · 흐름 비교 · 타자 유형 설명 · 타구 차트 · 타순 추천', '앱 화면은 실제 화면, 기록은 예시 데이터(가상)', '사람 영상은 AI로 만든 영상 (실제 인물 아님)', '끝에 「말 대신 한 장.」 — 한 경기 기록하면 나오는 화면 · 무료 · 로그인 없음', '음성: AI 목소리 · 음악: Earning Happiness (John Bartmann, CC0)'] },
    { id: 'k5', format: 'reel', ext: true, type: 'G', aud: '엘리트', seconds: 16, cover: 'k5_cover.jpg', files: ['k5.mp4'],
      topic: '면담 때 꼭 나오는 말 5가지 — 선수의 말 옆에 기록 화면 한 장 (대학 · 고교 코치용 · 프로필 고정)', hook: '면담 때 꼭 나오는 말 5가지',
      facts: ['선수가 하는 말 5가지: 저 요즘 잘 맞는데요 · 밀어치기 연습 중입니다 · 정면으로 간 것뿐이에요 · 삼진은 잘 안 당합니다 · 한 방은 있습니다', '말마다 기록 화면 한 장 — 4타수 무안타 · 타구 4개 전부 당김 · 네 번 다 같은 자리 땅볼 · 4타석 3삼진 · 외야로 나간 타구 0개', '앱 화면은 실제 화면, 기록은 예시 데이터(가상)', '사람 영상은 AI로 만든 영상 (실제 인물 아님)', '끝에 「감 대신 기록.」 — 한 경기 기록하면 나오는 화면 · 무료 · 로그인 없음', '음성: AI 목소리 · 음악: Gameshow Brazz (John Bartmann, CC0)'] },
    { id: 'k6', format: 'reel', ext: true, type: 'G', aud: '사회인', seconds: 16, cover: 'k6_cover.jpg', files: ['k6.mp4'],
      topic: '너네 팀 타자들의 변명 5종류 — 변명 옆에 기록 화면 한 장 (공감 · 단톡방 공유)', hook: '너네 팀 타자들의 변명 5종류',
      facts: ['변명 5가지: 잘 맞았는데 정면이었어 · 나 원래 밀어치는 타자야 · 심판 존이 이상해 · 오늘 컨디션이 안 좋아서 · 그래도 한 방은 있어', '변명마다 기록 화면 한 장 — 타구 4개 전부 내야 땅볼 · 당김 4 밀어친 타구 0 · 삼진 공 3개 전부 한가운데 · 시즌 타율도 .098 · 장타율 .250 장타 0개', '앱 화면은 실제 화면, 기록은 예시 데이터(가상)', '선수 영상은 AI로 만든 영상 (실제 인물 · 실제 경기 아님)', '끝에 「넌 몇 번?」 — 팀 단톡방에 보내서 물어보기', '음성: AI 목소리 · 음악: Shopping List (Komiku, CC0)'] },
    { id: 'k7', format: 'reel', ext: true, type: 'G', aud: '사회인', seconds: 16, cover: 'k7_cover.jpg', files: ['k7.mp4'],
      topic: '너네 팀에도 꼭 있는 타자 5종류 2탄 — 기록 화면으로 보는 타자 유형 (공감 · 댓글 참여)', hook: '너네 팀에도 꼭 있는 타자 5종류 2탄',
      facts: ['타자 유형 5가지: 초구 사랑꾼 · 눈야구 고수 · 밀어치기 달인 · 모 아니면 도 · 몰아치기 전문', '유형마다 기록 화면 한 장 — 4타석 전부 초구 타격 · 안타 0개 출루율 .750 · 타구 4개 전부 밀어침 · 홈런 1개 삼진 3개 · 오늘 4안타 시즌 .176', '앱 화면은 실제 화면, 기록은 예시 데이터(가상)', '선수 영상은 AI로 만든 영상 (실제 인물 · 실제 경기 아님)', '끝에 「넌 몇 번?」 — 댓글에 팀원 소환하기', '음성: AI 목소리 · 음악: Bouncer (Of Far Different Nature, CC0)'] },
  );

  // ── 12월 '모션' 콘텐츠 — 공감 상황극 릴스 m1~m5 · 글 캐러셀 mc1~mc4 (대본: social/plan/2026-12-motion.md) ──
  // 골격선은 앱 화면이 아니라 직접 그린 그림(점과 선)이다 — 장면마다 '그림 · 예시' 꼬리표를 붙인다
  const SK = {
    ideal: { head: [205, 90], neck: [200, 132], shF: [178, 150], shB: [222, 150], elF: [140, 172], elB: [170, 208], hand: [108, 190], bat: [22, 138], hip: [205, 268], hipF: [190, 268], hipB: [222, 270], knF: [160, 352], anF: [132, 438], knB: [248, 352], anB: [278, 438] },
    stiff: { head: [200, 92], neck: [200, 134], shF: [178, 152], shB: [222, 152], elF: [165, 215], elB: [235, 215], hand: [200, 178], bat: [212, 36], hip: [205, 270], hipF: [194, 270], hipB: [216, 270], knF: [196, 360], anF: [190, 440], knB: [214, 360], anB: [222, 440] },
    follow: { head: [190, 92], neck: [196, 134], shF: [176, 152], shB: [220, 150], elF: [190, 100], elB: [250, 115], hand: [225, 62], bat: [330, 128], hip: [205, 268], hipF: [198, 268], hipB: [214, 270], knF: [185, 350], anF: [170, 440], knB: [240, 360], anB: [258, 440] },
  };
  const BONES = [['neck', 'shF'], ['neck', 'shB'], ['shF', 'elF'], ['elF', 'hand'], ['shB', 'elB'], ['elB', 'hand'], ['neck', 'hip'], ['hipF', 'hipB'], ['hip', 'hipF'], ['hip', 'hipB'], ['hipF', 'knF'], ['knF', 'anF'], ['hipB', 'knB'], ['knB', 'anB']];
  const LOW = ['hip', 'hipF', 'hipB', 'knF', 'anF', 'knB', 'anB'];
  const ln = (a, b, w, c, op = 1) => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" style="stroke:${c};stroke-width:${w};stroke-linecap:round;opacity:${op}"/>`;
  // pose · o: sil(몸 윤곽) bones(골격선) hi('lower' = 하체만 강조) face(놀란 얼굴) vb(확대 칸) w h
  const skel = (pose, o = {}) => {
    const P = SK[pose], bones = o.bones !== false, W = o.w || 640, H = o.h || 768;
    let s = `<svg viewBox="${o.vb || '0 0 400 480'}" width="${W}" height="${H}" style="display:block;overflow:visible">`;
    if (o.sil) s += BONES.map(([a, b]) => ln(P[a], P[b], 34, 'rgba(255,255,255,.1)')).join('') + `<circle cx="${P.head[0]}" cy="${P.head[1]}" r="32" style="fill:rgba(255,255,255,.1)"/>` + ln(P.hand, P.bat, 14, 'rgba(255,255,255,.1)');
    if (bones) {
      s += ln(P.hand, P.bat, 9, 'var(--tx2)');
      s += BONES.map(([a, b]) => { const dim = o.hi === 'lower' && !(LOW.includes(a) && LOW.includes(b)); return ln(P[a], P[b], dim ? 5 : 7, dim ? 'var(--tx3)' : 'var(--acc)'); }).join('');
      s += `<circle cx="${P.head[0]}" cy="${P.head[1]}" r="26" style="fill:none;stroke:${o.hi === 'lower' ? 'var(--tx3)' : 'var(--acc)'};stroke-width:6"/>`;
      s += Object.entries(P).filter(([k]) => k !== 'bat' && k !== 'hip' && k !== 'head').map(([k, [x, y]]) => { const dim = o.hi === 'lower' && !LOW.includes(k), r = o.hi === 'lower' && !dim ? 13 : 8; return `<circle cx="${x}" cy="${y}" r="${r}" style="fill:${dim ? 'var(--tx3)' : '#fff'}"/>`; }).join('');
    }
    if (o.face) s += `<circle cx="${P.head[0] - 9}" cy="${P.head[1] - 5}" r="4" style="fill:#fff"/><circle cx="${P.head[0] + 9}" cy="${P.head[1] - 5}" r="4" style="fill:#fff"/><ellipse cx="${P.head[0]}" cy="${P.head[1] + 11}" rx="5" ry="7" style="fill:none;stroke:#fff;stroke-width:3"/>`;
    return s + '</svg>';
  };
  const play = (r = 80) => `<svg width="${r * 2}" height="${r * 2}" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" style="fill:rgba(255,255,255,.1);stroke:rgba(255,255,255,.5);stroke-width:3"/><path d="M40 30L70 50L40 70Z" style="fill:#fff"/></svg>`;
  const fing = (x, y) => `<i style="position:absolute;left:${x}px;top:${y}px;width:110px;height:110px;margin:-55px 0 0 -55px;border-radius:50%;border:6px solid #fff;background:rgba(255,255,255,.28);box-shadow:0 0 0 3px rgba(255,90,54,.7)"></i>`;
  // 폰 영상 화면 한 장 — body(안쪽 그림) · bar(재생 막대 0~1) · tag(꼬리표)
  const vcard = (W, H, body, o = {}) => `<div class="ph" style="width:${W}px;height:${H}px;background:linear-gradient(#10141d,#0a0d14)">${body}${o.bar == null ? '' : `<div style="position:absolute;left:40px;right:40px;bottom:46px;height:12px;border-radius:6px;background:var(--mute)"><s style="display:block;width:${o.bar * 100}%;height:100%;border-radius:6px;background:var(--acc)"></s><i style="position:absolute;left:${o.bar * 100}%;top:-9px;width:30px;height:30px;margin-left:-15px;border-radius:50%;background:#fff"></i></div>`}${o.tag === false ? '' : `<div class="tag">${o.tag || '그림 · 예시'}</div>`}</div>`;
  const ctr = (inner, w = 640, h = 768) => `<div style="position:absolute;left:50%;top:44px;margin-left:${-w / 2}px;width:${w}px;height:${h}px">${inner}</div>`;
  const R = [840, 960];
  const vsk = (pose, o = {}, bar) => vcard(R[0], R[1], ctr(skel(pose, o)), { bar, tag: o.tag });
  const big = (t) => `<div style="position:absolute;right:60px;top:40px;font:700 220px/1 Oswald;color:var(--tx3);opacity:.5">${t}</div>`;
  const NOTI = `<div style="display:flex;align-items:center;gap:22px;padding:26px 32px;border-radius:26px;background:var(--card);box-shadow:0 0 0 2px var(--line)"><div style="flex:none;width:84px;height:84px;border-radius:50%;background:#2A3140;display:flex;align-items:center;justify-content:center;font-size:38px;font-weight:800;color:var(--tx2)">총</div><div><div style="font-size:28px;font-weight:700;color:var(--tx3)">총무</div><div style="font-size:44px;font-weight:700;color:var(--tx)">경기 영상 올립니다</div></div></div>`;
  const track = (n) => `<svg viewBox="0 0 800 240" width="800" style="display:block"><rect x="0" y="100" width="800" height="40" rx="10" style="fill:var(--mute)"/>${Array.from({ length: 39 }, (_, i) => `<line x1="${20 + i * 20}" y1="108" x2="${20 + i * 20}" y2="132" style="stroke:var(--tx3);stroke-width:2"/>`).join('')}<rect x="500" y="92" width="90" height="56" rx="10" style="fill:none;stroke:var(--acc);stroke-width:6"/><line x1="${n}" y1="40" x2="${n}" y2="200" style="stroke:#fff;stroke-width:6"/><circle cx="${n}" cy="40" r="14" style="fill:#fff"/></svg>`;
  const MCTA = '<div style="width:100%"><div class="ctabox" style="position:static;text-align:left">' + `${K.mark(72)}<div class="url" style="font-size:44px;letter-spacing:.08em">YOUR SWING, VISUALIZED</div></div></div>`;
  const mfacts = (kind) => ['모션은 베타 기능이다', '폰으로 찍은 스윙 · 투구 영상을 골격선으로 본다', "댓글에 '스윙'을 남기면 무료 분석 1건을 안내한다", ...(kind === true ? ['지어낸 상황극', '영상 속 골격선은 예시 그림 (실제 분석 결과 아님)'] : kind === 'pic' ? ['그림 속 골격선은 예시 그림 (실제 분석 결과 아님)'] : [])];
  const endH = `<span style="font-size:88px">댓글에 <em>'스윙'</em><br>남겨. 무료 분석<br>1건 안내해 줄게</span>`;
  const endF = `${K.mark(100)}<div style="margin-top:30px;font:600 50px/1.3 Oswald;letter-spacing:.08em;color:var(--tx)">YOUR SWING, VISUALIZED</div>`;
  const CTAS = '댓글에 스윙 남겨. 무료 분석 일 건 안내해 줄게.';
  const mst = (x) => story({ type: 'G', aud: '사회인', chip: '사회인야구 공감', facts: mfacts(true), endHtml: endH, endFoot: endF, endSay: CTAS, ...x, scenes: x.scenes.map(s => ({ ...s, sub: s.sub || s.say.replace(/\.$/, '') })) });
  const tg = '<div class="tag">그림 · 예시</div>';
  const mapp = (o) => S.app({ chip: '사회인야구 공감', next: nx, ...o });
  const gal = (hiIdx) => `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px;width:100%">${Array.from({ length: 6 }, (_, i) => `<div style="position:relative;height:300px;border-radius:22px;background:linear-gradient(#10141d,#0a0d14);box-shadow:0 0 0 ${hiIdx === i ? '5px var(--acc)' : '2px var(--line)'};opacity:${hiIdx == null || hiIdx === i ? 1 : .45};display:flex;align-items:center;justify-content:center">${play(46)}</div>`).join('')}</div>`;
  // 글만 있는 장 — 글 묶음을 세로 가운데 근처에 놓는다 (label = 큰 글씨 위의 흰 상황 줄)
  const txtSlide = (o) => { const sz = o.size || 132, n = o.h1.split('<br>').length, lab = o.label ? `<span style="display:block;font-size:${Math.round(sz / 2)}px;font-weight:700;color:#fff;letter-spacing:-.02em;margin-bottom:18px">${o.label}</span>` : '', h = n * sz * 1.16 + (o.label ? sz * .5 * 1.3 + 18 : 0);
    return mapp({ ...o, vis: '', h1: lab + o.h1, h1Style: `font-size:${sz}px;top:${Math.round(690 - h / 2)}px` }); };
  // 마지막 장(댓글 안내) — 제목 · 안내 줄 · 로고 상자 묶음을 가운데 근처로
  const ctaSlide = (o) => { const sz = o.size, h = o.h1.split('<br>').length * sz * 1.16, top = Math.round(690 - (h + 20 + 44 + 30 + 190) / 2), st = Math.round(top + h + 20);
    return mapp({ page: o.page, next: '', h1: o.h1, h1Style: `font-size:${sz}px;top:${top}px`, sub: '무료 분석 1건 안내해 줄게.', subStyle: `top:${st}px`, visStyle: `top:${st + 74}px`, vis: MCTA }); };

  window.ITEMS.push(
    mst({
      id: 'm1', topic: '방금 건 완벽했는데, 영상 틀기 전까지는 (모션 · 공감 상황극)', hook: '방금 건 완벽했다',
      hookHtml: '방금 건<br><em>완벽했다</em>', sub: '', hookSay: '방금 건 완벽했다.', durs: [3, 4, 5, 2, 4],
      scenes: [
        { l: '방금 찍은 영상', html: vcard(840, 960, `<div style="position:absolute;left:0;right:0;top:300px;display:flex;justify-content:center">${play(110)}</div>`, { bar: 0, tag: '그림' }), say: '영상 보기 전까진.' },
        { l: '영상을 보는 중', html: vcard(840, 960, ctr(skel('follow', { sil: true, bones: false })) + big('?'), { bar: .4, tag: '그림' }), say: '어... 이건 누구지.', sub: '어... 이건 누구지' },
        { l: '내 스윙', html: vsk('ideal', { sil: true }, .4), say: '처음으로 내 스윙이 보였다.' },
      ],
    }),
    mst({
      id: 'm2', topic: '"하체로 쳐"라는데 그게 어딘데 (모션 · 공감 상황극)', hook: '하체로 쳐? 어디를?',
      hookHtml: '하체로 쳐?<br><em>어디를?</em>', sub: '"하체로 쳐!"', hookSay: '하체로 쳐? 어디를?', durs: [3, 4, 4, 2, 4],
      scenes: [
        { l: '다시 스윙', html: vcard(840, 960, ctr(skel('ideal', { sil: true, bones: false })) + big('?'), { tag: '그림' }), say: '힘 빼라는데 힘을 어떻게 빼.' },
        { l: '하체를 내려다본다', html: vcard(840, 960, ctr(skel('ideal', { sil: true, bones: false, vb: '90 230 230 230', w: 640, h: 640 }), 640, 640), { tag: '그림' }), say: '그래서 지금 내가 쓰고 있긴 한 건가.' },
        { l: '내 하체', html: vsk('ideal', { sil: true, hi: 'lower' }), say: '아, 내 하체는 이렇게 움직이고 있었다.' },
      ],
    }),
    mst({
      id: 'm3', topic: '영상 100번 돌려봐도 모르겠다 (모션 · 공감 상황극)', hook: '100번 봤는데 모르겠다',
      hookHtml: '이 영상<br>벌써 <em>100번째</em>', sub: '', hookSay: '이 영상 벌써 백 번째.', durs: [3, 4, 4, 2, 4],
      scenes: [
        { l: '되감기', html: vcard(840, 960, ctr(skel('follow', { sil: true, bones: false })) + `<div style="position:absolute;left:60px;top:40px;font:700 120px/1 Oswald;color:var(--tx3)">◀◀</div>`, { bar: .35, tag: '그림' }), say: '봐도 모르겠다.' },
        { l: '확대해서 본다', html: vcard(840, 960, ctr(skel('follow', { sil: true, bones: false, vb: '110 20 260 260', w: 700, h: 700 }), 700, 700) + fing(250, 300) + fing(600, 560), { tag: '그림' }), say: '뭐가 문젠지가 안 보임.' },
        { l: '내 스윙', html: vsk('follow', { sil: true }, .35), say: '처음 보이는 내 스윙.' },
      ],
    }),
    mst({
      id: 'm4', topic: '단톡방에 경기 영상 올라왔다 (모션 · 공감 상황극)', hook: '단톡방에 영상 올라옴',
      hookHtml: '단톡방에<br>영상 <em>올라옴</em>', sub: NOTI, hookSay: '단톡방에 영상 올라옴.', durs: [3, 4, 3, 3, 4],
      scenes: [
        { l: '영상 타임라인', html: vcard(840, 960, `<div style="position:absolute;left:20px;top:300px">${track(300)}</div>`, { tag: '그림' }), say: '일단 내 타석부터 찾는다.' },
        { l: '내 타석 직전', html: vcard(840, 960, `<div style="position:absolute;left:20px;top:300px">${track(490)}</div>${fing(510, 460)}`, { tag: '그림' }), say: '근데 보기는 싫다.' },
        { l: '내 타석', html: vsk('ideal', { sil: true }, .6), say: '그래도 내 스윙이 어떤지는 궁금하다.' },
      ],
    }),
    mst({
      id: 'm5', topic: '시즌 마지막 경기 4타수 무안타, 아직도 생각난다 (모션 · 공감 상황극)', hook: '시즌 마지막 경기 4타수 무안타',
      hookHtml: '시즌 마지막 경기<br><em>4타수 무안타</em>,<br>아직도 생각난다', hookSize: 96, sub: '', hookSay: '시즌 마지막 경기 사 타수 무안타, 아직도 생각난다.', durs: [3, 4, 4, 2, 4],
      scenes: [
        { l: '소파에 누워', html: vcard(840, 960, `<svg viewBox="0 0 800 900" width="800" height="900" style="position:absolute;left:20px;top:20px"><rect x="300" y="40" width="200" height="30" rx="8" style="fill:var(--mute)"/><path d="M110 760 A340 340 0 0 1 690 520" style="fill:none;stroke:var(--acc);stroke-width:12;stroke-dasharray:26 20;stroke-linecap:round"/>${ln([690, 520], [760, 380], 16, 'var(--tx2)')}</svg>`, { tag: '그림' }), say: '복기는 아직 안 끝났다.' },
        { l: '출근길 지하철', html: vcard(840, 960, `<svg viewBox="0 0 800 900" width="800" height="900" style="position:absolute;left:20px;top:20px">${[0, 1, 2].map(i => `<rect x="${30 + i * 255}" y="60" width="230" height="400" rx="16" style="fill:#16202f;stroke:var(--line);stroke-width:3"/>`).join('')}<rect x="30" y="500" width="740" height="10" style="fill:var(--tx3)"/><rect x="290" y="580" width="220" height="300" rx="30" style="fill:#0a0d14;stroke:#fff;stroke-width:5"/><path d="M370 700L430 740L370 780Z" style="fill:#fff"/></svg>`, { tag: '그림' }), say: '출근길에도 하고 있다.' },
        { l: '내 스윙', html: vsk('ideal', { sil: true }), say: '이번엔 눈으로 본다.' },
      ],
    }),
    // 캐러셀 — 글 슬라이드. 앱 화면 소개 장은 없다
    { id: 'mc1', format: 'carousel', theme: 'v2', type: 'G', aud: '사회인', topic: '내 머릿속 스윙 vs 영상 속 스윙 (모션 · 공감)', hook: '내 머릿속 스윙 vs 영상 속 스윙',
      facts: mfacts('pic'), slides: () => [
        mapp({ page: '1 / 7', h1: '내 머릿속 스윙<br><em>vs</em><br>영상 속 스윙', h1Style: 'font-size:104px', vis: `<div class="vs" style="width:100%;margin-top:150px"><div class="vc" style="text-align:center"><div class="who">머릿속</div>${skel('ideal', { sil: true, w: 300, h: 360 })}</div><div class="vc" style="text-align:center"><div class="who">영상 속</div>${skel('stiff', { sil: true, w: 300, h: 360 })}</div></div>` }) + tg,
        mapp({ page: '2 / 7', h1: '<em>머릿속</em><br>하체 먼저 나가고<br>배트는 뒤에서 부드럽게', h1Style: 'font-size:70px', vis: vsk('ideal', { sil: true, w: 560, h: 672 }).replace('width:840px;height:960px', 'width:920px;height:720px') }) + tg,
        mapp({ page: '3 / 7', h1: '<em>영상 속</em><br>어... 이게 맞나', vis: vsk('stiff', { sil: true, w: 560, h: 672 }).replace('width:840px;height:960px', 'width:920px;height:720px') }) + tg,
        mapp({ page: '4 / 7', h1: '<em>머릿속</em><br>타격 후 폼까지 완벽', vis: vsk('follow', { sil: true, w: 560, h: 672 }).replace('width:840px;height:960px', 'width:920px;height:720px') }) + tg,
        mapp({ page: '5 / 7', h1: '<em>영상 속</em><br>폼보다 표정이 더 놀람', vis: vsk('stiff', { sil: true, face: true, w: 560, h: 672 }).replace('width:840px;height:960px', 'width:920px;height:720px') }) + tg,
        txtSlide({ page: '6 / 7', h1: '근데 내 스윙,<br>제대로 본<br>적은 있나?', next: nx }),
        ctaSlide({ page: '7 / 7', h1: "내 스윙이 궁금하면<br>댓글에 <em>'스윙'</em>", size: 84 }),
      ] },
    { id: 'mc2', format: 'carousel', theme: 'v2', type: 'G', aud: '사회인', topic: '시즌 마지막 경기 4타수 무안타, 아직도 생각난다 (모션 · 공감)', hook: '시즌 마지막 경기 4타수 무안타',
      facts: mfacts(), slides: () => [
        txtSlide({ page: '1 / 6', h1: '시즌 마지막 경기<br><em>4타수 무안타</em>,<br>아직도 생각난다', size: 118 }),
        txtSlide({ page: '2 / 6', h1: '그날 배트가<br>안 맞았다' }),
        txtSlide({ page: '3 / 6', h1: '공이 그날따라<br>안 좋았다' }),
        txtSlide({ page: '4 / 6', h1: '컨디션이<br>별로였다' }),
        txtSlide({ page: '5 / 6', h1: '...근데<br>내 스윙은<br><em>어땠지?</em>' }),
        ctaSlide({ page: '6 / 6', h1: "눈으로 보고 싶으면<br>댓글에 <em>'스윙'</em>", size: 84 }),
      ] },
    { id: 'mc3', format: 'carousel', theme: 'v2', type: 'G', aud: '사회인', topic: '"느낌 좋았는데" 모음 (모션 · 공감)', hook: '"느낌 좋았는데" 모음',
      facts: mfacts(), slides: () => [
        txtSlide({ page: '1 / 6', h1: "'느낌 좋았는데'<br><em>모음</em>", size: 110 }),
        txtSlide({ page: '2 / 6', label: '타석 들어갈 때', h1: '<em>느낌 좋다</em>' }),
        txtSlide({ page: '3 / 6', label: '삼진 먹고', h1: '<em>느낌은<br>좋았는데</em>' }),
        txtSlide({ page: '4 / 6', label: '플라이 치고', h1: '<em>방금 거<br>맞았는데</em>' }),
        txtSlide({ page: '5 / 6', h1: '느낌은<br><em>믿을 수<br>있을까</em>' }),
        ctaSlide({ page: '6 / 6', h1: "내 스윙을 직접 보고 싶으면<br>댓글에 <em>'스윙'</em>", size: 70 }),
      ] },
    { id: 'mc4', format: 'carousel', theme: 'v2', type: 'G', aud: '사회인', topic: '비시즌 폰 갤러리 정리 못 하는 이유 (모션 · 공감)', hook: '비시즌 폰 갤러리 정리 못 하는 이유',
      facts: mfacts(), slides: () => [
        txtSlide({ page: '1 / 6', h1: '비시즌<br>폰 갤러리<br><em>정리 못 하는 이유</em>', size: 100 }),
        mapp({ page: '2 / 6', h1: '배팅장에서 찍은<br>내 스윙 영상 <em>여러 개</em>', vis: gal() }) + tg,
        mapp({ page: '3 / 6', h1: '다시 본 건<br><em>하나</em>', vis: gal(1) }) + tg,
        txtSlide({ page: '4 / 6', h1: '지우자니<br><em>아깝고</em>' }),
        txtSlide({ page: '5 / 6', h1: '다시 보자니<br>뭘 봐야 할지<br><em>모르겠고</em>' }),
        ctaSlide({ page: '6 / 6', h1: "그 영상, 내 스윙을<br>눈으로 보고 싶으면<br>댓글에 <em>'스윙'</em>", size: 76 }),
      ] },
  );

  // 게시 날짜표 (KST) — 11-15 까지는 날짜를 직접 적는다. 11-06~08 은 옛 순서로 이미 올라간 것(기록 — 다시 안 올림)
  window.DAYS = {
    '2026-11-06': ['r1'], '2026-11-07': ['g1'], '2026-11-08': ['y1'],
    '2026-11-09': ['t2'], '2026-11-10': ['t4', 'c7'], '2026-11-11': ['g3'], '2026-11-12': ['c8'], '2026-11-13': ['t5', 'c9'], '2026-11-14': ['k1', 'c2'], '2026-11-15': ['t6'],
    // 11-10 결정: 새 릴스 k1 · k2 · k3 를 토요일 3칸에 넣고, 그 자리에 있던 y2 · t1 · r2 는 12월 첫 주 빈 릴스 칸으로 (요일 칸 구간이어도 직접 적은 날이 먼저다)
    '2026-11-21': ['k2', 'c3'], '2026-11-28': ['k3', 'c4'], '2026-12-01': ['y2'],
    // 11-16 결정: 새 릴스 k4 ~ k7 을 11-17 · 11-19 · 11-24 · 12-05 에 (그날 릴스 칸은 이것으로 채우고, 원래 그 칸에 올 릴스는 다음 릴스 칸으로 밀린다)
    '2026-11-17': ['k4'], '2026-11-19': ['k5'], '2026-11-24': ['k6'],
    // 12-01 결정: 12월 2~8일은 모션 주제(m · mc)만. 원래 있던 t3 t1 c5 r2 r4 y7 y8 c6 k7 은 일정에서만 뺀다(정의 · 풀 파일은 그대로)
    '2026-12-02': ['m1'], '2026-12-03': ['mc1'], '2026-12-04': ['m3', 'mc3'], '2026-12-05': ['m4', 'mc4'], '2026-12-06': ['m5'], '2026-12-07': ['m2'], '2026-12-08': ['mc2'],
  };
  // 11-16 부터는 매주 같은 요일 칸 — build.mjs 가 날짜표로 펼친다 (한 날 = 적힌 순서, 릴스 → 캐러셀)
  //   pool = 기존 풀을 순서대로, 다 떨어지면 새 콘텐츠 · new = 새 콘텐츠를 추가된 순서대로 · 이미 올린 것은 건너뜀 · 채울 게 없으면 빈 칸(gaps)
  window.SLOTS = {
    from: '2026-11-16', weeks: 8,
    week: [['reel/pool'], ['reel/new', 'carousel/new'], ['reel/pool'], ['carousel/new'], ['reel/new', 'carousel/new'], ['reel/pool', 'carousel/pool'], ['reel/new']],   // 월 … 일
    pool: ['r1', 'g1', 'y1', 't2', 'c2', 'g3', 'y2', 'r3', 'g2', 'y3', 'c3', 'g4', 'y4', 'c4'],   // 기존 풀 (#343 순서)
    new: ['t4', 'c7', 'c8', 't5', 'c9', 't6', 't7', 'c10', 'c11', 'r5', 'c12', 'y5', 'y6'],   // 새 콘텐츠 — 만들면 뒤에 붙인다
  };
  // 사전등록 줄 — 목 · 토 캐러셀 캡션에만 (폼 = 소개 페이지 「업데이트 소식 받기」, 개인정보처리방침상 만 14세 미만 불가)
  window.PREREG = { text: '사전등록(새 기능 소식 받기 · 만 14세 이상)', url: 'https://forms.gle/SXjKaEDBpHqoa2s88', weekdays: [3, 5] };
  // 날짜표 · 칸에 없는 것(c1 · i1~i3 등)은 off — 풀 파일만 남기고 manifest 에는 안 넣는다
  const ON = [...new Set([...Object.values(window.DAYS).flat(), ...window.SLOTS.pool, ...window.SLOTS.new])];
  window.ITEMS = [...ON.map(id => window.ITEMS.find(x => x.id === id)), ...window.ITEMS.filter(x => !ON.includes(x.id)).map(x => ({ ...x, off: true }))];
  window.SUBJ = { P1, B2, B3, CELL };
})();
