---

description: "Task list for 003-chinese-language-support"
---

# Tasks: 중국어(简体中文) 표시 언어 추가

**Input**: Design documents from `/specs/003-chinese-language-support/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: 포함한다. 헌장 원칙 II는 UI가 아닌 모든 로직(언어 결정, 번역 검증, 병합)에 자동 테스트를 요구한다(MUST). quickstart.md §1이 검사 목록이다. 테스트는 구현 전에 작성하고, 먼저 실패하는지 확인한다.

**Organization**: 사용자 스토리별로 묶었다. US1·US2는 둘 다 P1이고 함께 MVP를 이룬다.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 다른 파일이고 미완료 작업에 의존하지 않아 병렬로 할 수 있음
- **[Story]**: US1–US5 (spec.md 사용자 스토리)
- 모든 경로는 저장소 루트 기준이다. 명령은 `site/`에서 실행한다(`npm test`, `npm run db:setup`)

## 작업 전 공통 주의

- `site/backend/db/app_data.json`은 사용자가 커밋하지 않은 수정 중이므로 **수정하지 않는다**(research R1). 중국어는 `translations_zh.json`에만 쓴다.
- 아르바이트·시간제취업 안내를 새로 만들거나 원문보다 자세히 쓰지 않는다(FR-015). 해당 가이드는 원문 의미 그대로만 번역한다.
- 한국어·English 모드의 화면과 동작은 바뀌면 안 된다(FR-016). 매 Phase 끝에 `npm test`와 ko/en 화면을 확인한다.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 새 파일 뼈대와 기준선 확인

- [X] T001 `site/`에서 `npm test`를 실행해 현재 통과 상태를 기록한다. 실패하는 테스트가 있으면 이 기능과 무관한지 확인하고 tasks.md 맨 아래 Notes에 적는다
- [X] T002 [P] 빈 번역 파일 `site/backend/db/translations_zh.json`을 만든다. 내용은 `{"version":1,"categories":{},"guides":{},"contacts":{},"slang":{}}`이고, 형식은 contracts/translations-zh-file.md를 따른다
- [X] T003 [P] 용어집 파일 `site/backend/db/glossary_zh.json`을 만든다. 형식은 `[{ "ko", "zh", "keep_original", "note" }]`이고, FR-011 필수 9개 항목을 넣는다: 외국인등록증, 체류자격, 체류기간 연장, 출입국·외국인청, 하이코리아, 1345, 건강보험, 본인인증, 재학증명서. `1345`와 `HiKorea`/`하이코리아`처럼 원문 표기를 그대로 둘 항목은 `keep_original: true`로 표시한다. 중국어 표기는 중국 본토 공식·통용 표현으로 정하고, `note`에 "검수 필요"를 적는다
- [X] T004 [P] 중국어 화면 문구 사전 모듈 `site/frontend/js/i18n-zh.js`를 만든다. 처음에는 빈 상태로 `export const ZH_UI = {}`와 `export const PH_ZH = {}`만 둔다. 설명 주석은 "키 = 한국어 문구, 운영자 화면 제외"로 적는다

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 3개 언어를 다루는 언어 결정·선택 도우미. 모든 스토리가 이 단계를 먼저 필요로 한다.

**⚠️ CRITICAL**: 이 Phase가 끝나기 전에는 스토리 작업을 시작하지 않는다

### Tests

- [X] T005 [P] `site/backend/test/i18n.test.mjs`에 `initialLang(stored, navLangs)` 테스트를 작성한다(처음에는 실패해야 함). 확인할 경우는 다음과 같다:
  - `('en', ['zh-CN']) → 'en'` (저장값 우선)
  - `(null, ['zh-CN']) → 'zh'`
  - `(null, ['zh-TW']) → 'zh'`
  - `(null, ['zh-HK','en']) → 'zh'`
  - `(null, ['en-US','zh-CN']) → 'zh'`
  - `(null, ['en-US']) → 'ko'`
  - `('xx', ['ja']) → 'ko'` (잘못된 저장값은 무시)
  - `(undefined, undefined) → 'ko'`
- [X] T006 [P] `site/backend/test/app-content.test.mjs`에 회귀 테스트를 추가한다: `appContentFromSeed(app, slang)`를 세 번째 인자 없이 호출한 결과가, 빈 번역 파일 `{version:1,categories:{},guides:{},contacts:{},slang:{}}`을 준 결과와 같아야 한다(FR-016)

### Implementation

- [X] T007 [P] `site/frontend/js/lang-pick.js`(DOM 없음)에 다음 export를 구현한다(research R5):
  - `LANGS = ['ko','en','zh']`
  - `initialLang(stored, navLangs)`: 저장값이 LANGS 중 하나면 그 값 → `navLangs` 중 `zh`로 시작하는 값이 있으면 `'zh'` → `'ko'`
  - `htmlLang(l)`: `ko`/`en`/`zh-CN`을 돌려준다
  - T005를 통과시킨다
- [X] T008 `site/frontend/js/i18n.js`를 일반화한다(research R3·R4):
  - `T(ko,en)`: `zh` 모드이면 `ZH_UI[ko] ?? ko`. 사전에 없는 키는 `location.hostname`이 `localhost`일 때만 키마다 한 번 `console.warn`
  - `pick(o, base)`: `o[base+'_'+lang] ?? o[base+'_ko'] ?? o[base]`. 한국어 원문 필드가 `_ko` 없이 `hours`, `location_detail`처럼 저장되는 연락처도 고려한다
  - 새 `pickInfo(o, base) → {text, fallback}`
  - `pickList(o, key)`: 목록 전체를 한 단위로 대체하고, 기존 `guides.js`의 지역 함수를 옮겨 온다
  - `catLabel`: `zh`이면 `CAT_LABEL_ZH`
  - 새 `fmtDate(d, {year?})`: ko는 `YYYY년 M월 D일`, en은 `en-US` short, zh는 `zh-CN`
  - `scopeLabel`의 중국어는 `T`로 처리한다
  - `S.showOriginal`이 true이면 `pick` 계열이 한국어를 돌려준다
- [X] T009 `site/frontend/js/i18n.js`의 `applyStatic()`을 수정한다. `zh` 모드에서 `data-en` 요소는 `ZH_UI[el.dataset.ko] ?? el.dataset.ko`, `data-en-ph` 요소는 `ZH_UI[el.dataset.koPh] ?? el.dataset.koPh`를 쓴다. `document.documentElement.lang = htmlLang(S.lang)`로 바꾼다
- [X] T010 하드코딩된 `S.lang === 'en'` 분기 12곳을 T008 도우미로 바꾸고, ko/en 결과는 이전과 같게 유지한다:
  - `site/frontend/js/drawer.js:19` 날짜 → `fmtDate`
  - `site/frontend/js/phrase.js:52` → T026에서 처리하므로 여기서는 손대지 않는다
  - `site/frontend/js/screens/guides.js:29,47,68` → `pickInfo`/`pickList`
  - `site/frontend/js/screens/pricecheck.js:35,37,38,39,145,242`: 날짜는 `fmtDate`. `zh`이면 품목명은 한국어, 보조 표기는 영어(research R9). 브랜드명은 `zh`이면 한국어, 출처 제목은 `zh`이면 한국어 `title`
  - `site/frontend/js/screens/campus-map.js:62`: `zh`이면 한국어 장소명
- [X] T011 `site/frontend/js/content.js`에 `CAT_LABEL_ZH`를 추가한다. 카테고리를 불러올 때 `c.name_zh`가 있으면 채운다
- [X] T012 `site/frontend/js/state.js`와 `site/frontend/js/main.js`를 수정한다. 시작할 때 `S.lang = initialLang(safeGet('lang'), navigator.languages)`로 정한다. `localStorage` 접근은 try/catch로 감싸고, 실패하면 `null`로 처리한다. `S.showOriginal:false`를 추가하고, 화면을 옮길 때(`nav.js`의 `go`) false로 되돌린다

**Checkpoint**: `npm test`가 통과하고, ko/en 화면이 이전과 같다. 브라우저 콘솔에서 `S.lang='zh'`로 바꾸면 사전이 비어 있어도 한국어로 정상 표시된다.

---

## Phase 3: User Story 2 - 언어 선택과 유지 (Priority: P1) 🎯 MVP

**Goal**: 모든 화면에서 한국어/English/中文 중 하나를 고르고, 다시 방문해도 유지된다. 중국어 브라우저 사용자는 中文으로 시작한다.

**Independent Test**: quickstart.md §2의 1·2·9번. `zh-CN` 브라우저로 처음 방문하면 中文으로 시작하고, English를 고른 뒤 새로고침해도 English가 유지되며, 화면 읽기 프로그램이 현재 언어를 읽는다.

US2를 US1보다 먼저 두었다. 中文 모드에 들어갈 방법이 있어야 US1을 브라우저에서 확인할 수 있기 때문이다.

### Implementation for User Story 2

- [X] T013 [US2] `site/frontend/index.html` 헤더의 `#langToggle`을 언어 메뉴 버튼으로 바꾼다(contracts/ui-language.md):
  - 버튼은 현재 언어 약칭 `한`/`EN`/`中`을 보여주고, `aria-haspopup="true"`, `aria-expanded`를 단다
  - 버튼 아래 목록에는 `data-act="lang"` 버튼 3개(`data-lang="ko|en|zh"`, 표시명은 `한국어`/`English`/`中文`, `lang` 속성은 각 언어)를 둔다
  - 설정 화면 `.langseg`에 `<button type="button" data-act="lang" data-lang="zh" aria-pressed="false" lang="zh-CN">中文</button>`을 추가한다
- [X] T014 [US2] `site/frontend/js/i18n.js`의 `setLang`과 `langActions`를 수정한다:
  - `setLang(l)`: LANGS에 없는 값은 무시한다. 고른 값을 `localStorage['lang']`에 저장한다(try/catch). 모든 `[data-act="lang"]`의 `aria-pressed`와 헤더 약칭을 갱신하고, 메뉴를 닫고(`aria-expanded="false"`), `applyStatic()`과 `render()`를 실행한다
  - 토스트 문구: ko `한국어로 보고 있어요` / en 기존 문구 / zh `已切换为中文（社区问答内容保持原文）`
  - `langtoggle` 액션은 메뉴 열기·닫기로 바꾼다. 바깥을 누르거나 Esc를 누르면 닫힌다
- [X] T015 [P] [US2] `site/frontend/css/app.css`를 수정한다:
  - `body` 글꼴 목록에 `'Noto Sans SC','PingFang SC','Microsoft YaHei'`를 `'Noto Sans KR'` 뒤, `system-ui` 앞에 추가한다
  - `:lang(zh-CN)`에서는 `'Noto Sans SC'`를 맨 앞에 둔다
  - 언어 메뉴 스타일: 항목 높이 48px 이상, 포커스 표시, 명암비 AA
  - 360px 너비에서 헤더가 넘치지 않게 한다
- [X] T016 [US2] 시작 흐름을 연결한다. `site/frontend/js/main.js`에서 콘텐츠를 불러오기 전에 `applyStatic()`과 헤더 약칭·`aria-pressed`를 시작 언어에 맞춘다. 첫 화면이 한국어로 그려졌다가 바뀌는 깜빡임이 없어야 한다

**Checkpoint**: quickstart §2의 1·2·8·9번이 통과한다. 中文을 골라도 아직 대부분 한국어로 보이는 것이 정상이다(사전·번역은 이후 단계).

---

## Phase 4: User Story 1 - 중국어로 생활 가이드 읽기 (Priority: P1) 🎯 MVP

**Goal**: 가이드 62개의 제목·할 일·준비물·단계·카테고리가 중국어로 보인다. 기관명·전화번호·URL은 원래 표기다. 원문 우선 안내, 원문 보기, 검수 전 표시, 대체 표시를 제공한다.

**Independent Test**: quickstart.md §2의 3·4번과 §1의 번역 파일 검증·용어집 검사.

### Tests for User Story 1 ⚠️ (먼저 작성하고 실패를 확인)

- [X] T017 [P] [US1] `site/backend/test/app-content.test.mjs`에 번역 병합 테스트를 추가한다(contracts/translations-zh-file.md, 작은 가짜 seed 사용):
  - (a) 가이드 `title`/`action`/`prep`/`steps`/`reviewed`가 각각 `title_zh`/`action_zh`/`prep_zh`/`steps_zh`/`zh_reviewed`로 `details`에 들어간다
  - (b) `categories`가 `guide_categories` 행의 `name_zh`가 된다
  - (c) 번역이 없는 카테고리는 `name_zh: null`이다
  - (d) `zh_reviewed`는 중국어 필드가 있을 때 기본값이 false다
- [X] T018 [P] [US1] 같은 파일에 거절 테스트 7개를 추가한다. 각각 `app_data: zh`로 시작하는 오류를 던져야 한다:
  1. 없는 guide id나 카테고리
  2. 빈 문자열이나 공백뿐인 문자열
  3. `prep`/`steps` 길이가 원본 `_ko`와 다름, 또는 원본에 목록이 없는데 번역에 목록이 있음
  4. `show_phrase` 빈칸 이름을 `PH_ZH`로 되돌린 목록·개수가 `show_phrase_ko`와 다름
  5. 숫자열(`/\d[\d-]{2,}/g`) 집합이 원본 한국어 필드와 다름. 예: 원문 `1345`, 번역 `1354`
  6. 원본에 없는 `http(s)://` 주소가 있음
  7. `reviewed: true`인데 `title` 또는 `action`이 없음
  - 추가로, 번역할 수 없는 키(`phone`, `alternate_phone`, `email`, `postal_code`, `address_ko`, `source_ids`, `url`, `id`)가 들어 있으면 실패해야 한다
- [X] T019 [P] [US1] `site/backend/test/translations-zh.test.mjs`를 만든다. 실제 파일 `db/app_data.json`, `db/translations_zh.json`, `db/glossary_zh.json`을 읽어 다음을 검사한다:
  - (a) `appContentFromSeed`가 실제 파일로 통과한다
  - (b) 용어집 일관성(SC-004): 번역이 있는 모든 필드에서, 한국어 원문에 `g.ko`가 들어 있으면 번역에 `g.zh`가 들어 있어야 한다. `keep_original`인 항목은 원문 문자열이 그대로 들어 있어야 한다. 실패하면 메시지에 guide id, 필드, 용어를 적는다
  - (c) 번역 범위 100% 검사(SC-001): 환경변수 `ZH_COVERAGE=1`일 때만 실행해, 가이드·연락처·카테고리 전부에 중국어가 있는지 확인한다. 아니면 `test.skip`으로 둔다

### Implementation for User Story 1

- [X] T020 [US1] `site/backend/db/schema.sql` 끝의 가이드 콘텐츠 영역에 다음을 추가한다:
  - `ALTER TABLE guide_categories ADD COLUMN IF NOT EXISTS name_zh text;`
  - `ALTER TABLE slang_words ADD COLUMN IF NOT EXISTS meaning_zh text, ADD COLUMN IF NOT EXISTS example_zh text, ADD COLUMN IF NOT EXISTS tip_zh text, ADD COLUMN IF NOT EXISTS zh_reviewed boolean NOT NULL DEFAULT false;`
  - 주석에 "중국어는 db/translations_zh.json, guides·contacts 의 중국어는 details 에"를 적는다
- [X] T021 [US1] `site/backend/lib/app-content.js`에 번역 병합을 구현한다:
  - `appContentFromSeed(app, slang = [], zh = null)`에서 `zh`를 검증하고 합친다. 규칙은 data-model.md §2 표와 T018 7개 규칙이다
  - 오류 형식은 `fail('zh <위치>: <이유>')`
  - `PH_ZH`는 `site/frontend/js/i18n-zh.js`에서 import한다. 백엔드가 프런트엔드 순수 모듈을 import하는 구조이므로 상대 경로를 주석으로 남긴다
  - 가이드는 `details`에 `title_zh`, `action_zh`, `show_phrase_zh`, `prep_zh`, `steps_zh`, `zh_reviewed`를 넣는다. 연락처는 `details`에 `<field>_zh`와 `zh_reviewed`를 넣는다
  - `guide_categories` 행에 `name_zh`를, `slang_words` 행에 `meaning_zh`, `example_zh`, `tip_zh`, `zh_reviewed`를 넣는다
  - `TABLES` 칼럼 정의에 `guide_categories.name_zh: 'text'`와 `slang_words`의 위 4개 칼럼을 추가한다
  - T006, T017, T018을 통과시킨다
- [X] T022 [US1] `site/backend/lib/app-content.js`의 `loadAppContent`를 수정한다. 카테고리 SELECT에 `name_zh`를, 신조어 SELECT에 `meaning_zh, example_zh, tip_zh, zh_reviewed`를 추가한다. 가이드·연락처는 기존처럼 `details`를 펼치므로 그대로 둔다(contracts/content-api.md)
- [X] T023 [US1] `site/backend/db/setup.mjs:81`에서 `translations_zh.json`을 읽어 세 번째 인자로 넘긴다. 파일이 없으면 `null`을 넘긴다(`existsSync`). `site/backend/test/fakes.mjs`와 `handlers.test.mjs`의 `/api/content` 기대값이 깨지면 새 필드를 반영한다
- [X] T024 [US1] 가이드 62개의 중국어 초안을 `site/backend/db/translations_zh.json`의 `categories`(13개)와 `guides`에 작성한다:
  - 모두 `"reviewed": false`
  - 규칙: 용어집 표기를 쓴다. 전화번호·URL·기관 고유명은 원문 그대로 둔다(고유명 뒤에 중국어 설명을 괄호로 붙이는 것은 허용). 원문에 없는 조건·수치·연락처를 추가하지 않는다(FR-014)
  - `체류`의 "알바·인턴 시작 전 허가 확인"과 `진로` 3개는 원문 문장 의미만 옮긴다(FR-015)
  - `show_phrase`는 US3에서 채우므로 여기서는 비워 둔다
  - 작성 후 `npm test`(T019 b 포함)가 통과해야 한다
- [X] T025 [US1] `site/frontend/js/screens/guides.js`와 `site/frontend/js/screens/home.js`를 수정한다(contracts/ui-language.md):
  - 中文 모드의 가이드 상세 위쪽에 원문 우선 안내(`本内容为译文，如有出入以韩文原文为准`)와 `查看韩文原文`/`查看中文译文` 전환 버튼(`data-act="toggleoriginal"`, `S.showOriginal` 전환 후 `render()`)을 둔다
  - `g.zh_reviewed !== true`이고 중국어 필드가 있으면 칩 `检查前译文`을 단다
  - `pickInfo`의 `fallback`인 필드는 `lang="ko"`를 달고, 화면마다 `该部分暂无中文翻译，显示韩文原文` 안내를 한 번 띄운다(기존 영어 안내 줄 29와 같은 방식으로 언어별 처리)
  - 가이드 목록 항목(`guideItem`)의 제목에 `pick`을 쓴다
  - `home.js`의 검색 대상 문자열에 `g.title_zh`, `g.action_zh`, `CAT_LABEL_ZH[g.category]`를 추가한다

**Checkpoint**: quickstart §2의 3·4번이 통과한다. 中文 모드에서 가이드 62개 전부가 중국어로 보이고 검수 전 칩이 달려 있다. ko/en은 변화가 없다.

---

## Phase 5: User Story 3 - 직원에게 보여주는 문장의 뜻 (Priority: P2)

**Goal**: 문장은 항상 한국어로 보이고, 中文 모드에서 뜻풀이와 빈칸 이름이 중국어로 보인다.

**Independent Test**: quickstart.md §2의 5번.

### Tests for User Story 3 ⚠️

- [X] T026 [P] [US3] `site/backend/test/app-content.test.mjs`에 `show_phrase` 빈칸 테스트를 추가한다:
  - `show_phrase_ko: '[날짜]에 [금액]을 냈어요. [금액]이 맞나요?'`와 `show_phrase: '我在[日期]付了[金额]。[金额]对吗？'`처럼 이름과 개수가 대응하면 통과한다
  - 이름이 하나 빠지거나 개수가 다르면 실패한다
  - `PH_ZH`에 없는 이름이 쓰이면 실패한다

### Implementation for User Story 3

- [X] T027 [US3] `site/frontend/js/i18n-zh.js`의 `PH_ZH`를 채운다. 대상은 `site/frontend/js/phrase.js`의 `PH_EN` 키 30개 전부이며, 예는 `'날짜':'日期'`, `'금액':'金额'`, `'여권/외국인등록증':'护照/外国人登录证'`(용어집과 일치)다. T026을 통과시킨다
- [X] T028 [US3] `site/frontend/js/phrase.js`를 수정한다:
  - `enToKoFor(g)`를 `toKoFor(g, lang)`로 일반화한다. en은 `PH_EN`, zh는 `PH_ZH`의 역방향 표를 쓴다
  - `phLabel`: zh이면 `PH_ZH[t.name] ?? t.name`
  - `updatePhrasePreview`: 뜻풀이 줄은 현재 언어의 `show_phrase_<lang>`를 쓰고, 접두어는 en `Meaning: `, zh `意思：`
  - 호출부 `site/frontend/js/screens/guides.js:47`과 `site/frontend/js/screens/show.js:36`도 같은 규칙으로 바꾼다. `#phKo`와 show 화면의 큰 한국어 문장은 바꾸지 않는다(FR-008)
- [X] T029 [US3] `site/backend/db/translations_zh.json`에서 `show_phrase`가 있는 가이드마다 `show_phrase`(중국어 뜻풀이, 빈칸 이름은 `PH_ZH` 중국어)를 작성한다. 이어서 `npm test`가 통과해야 한다

**Checkpoint**: quickstart §2의 5번이 통과한다. ko/en의 문장 카드는 변화가 없다.

---

## Phase 6: User Story 4 - 연락처·단어장·화면 문구 (Priority: P2)

**Goal**: 中文 모드의 주요 화면 6개에 번역되지 않은 화면 고정 문구가 없다. 연락처 설명과 MZ 단어 뜻도 중국어다.

**Independent Test**: quickstart.md §2의 6번과 §1의 화면 문구 누락 검사.

### Tests for User Story 4 ⚠️

- [X] T030 [P] [US4] `site/backend/test/i18n.test.mjs`에 화면 문구 누락 검사를 추가한다:
  - `site/frontend/js/**/*.js`(단, `screens/admin.js` 제외)에서 정규식으로 `T('…'`·`T("…"`의 첫 인자 리터럴을 모은다
  - `site/frontend/index.html`에서 `data-en`이 달린 요소의 한국어 텍스트와 `data-en-ph` 요소의 `placeholder`를 모은다
  - `T(`에 변수로 넘기는 상수 표(`cards.js`의 `OPT`/`CARD_INFO`, `home.js`의 방문 카드 `ko`, `campus-map.js`의 `QUICK_PLACES`)는 해당 모듈을 import하거나 정규식으로 한국어 값을 모은다
  - 모은 문구가 모두 `ZH_UI`에 있어야 한다. 실패하면 메시지에 빠진 문구 목록을 출력한다
- [X] T031 [P] [US4] `site/backend/test/app-content.test.mjs`에 연락처·신조어 병합 테스트를 추가한다:
  - 연락처 `name`, `service`, `hours`, `location_detail`, `detail`, `foreign_language_support`가 `details`의 `<field>_zh`로 들어간다
  - 원본에 없는 필드(예: `hours`가 없는 연락처에 `hours` 번역)는 실패한다
  - `phone` 키가 있으면 실패한다
  - 신조어 `meaning`/`example`/`tip`/`reviewed`가 `meaning_zh`/`example_zh`/`tip_zh`/`zh_reviewed`로 들어간다

### Implementation for User Story 4

- [X] T032 [US4] `site/frontend/js/i18n-zh.js`의 `ZH_UI`를 채워 T030을 통과시킨다(약 250개). 규칙은 다음과 같다:
  - 행정 용어는 용어집을 따른다
  - 전화번호(112, 119, 1345)는 그대로 둔다
  - 자연스러운 간체 중국어로 쓰고, 버튼은 짧게 한다
  - 커뮤니티 안내 중 "질문·답변 본문은 원문 그대로"라는 뜻은 유지한다
- [X] T033 [US4] `site/backend/db/translations_zh.json`의 `contacts`(21개)와 `slang`(24개)을 작성한다:
  - 모두 `reviewed:false`
  - 연락처 `name`은 기관 고유명이므로 원문 표기에 중국어 설명을 괄호로 붙인다(FR-007)
  - `phone`·주소는 쓰지 않는다
  - `npm test`가 통과해야 한다
- [X] T034 [US4] `site/frontend/js/screens/contacts.js`를 수정한다:
  - 이름·서비스·운영시간·위치 설명·외국어 응대 정보에 `pick`/`pickInfo`를 쓴다. 대체된 필드에는 `lang="ko"`를 단다
  - T025와 같은 원문 우선 안내, 원문 보기, 검수 전 칩을 단다. 공통 도우미가 필요하면 `site/frontend/js/i18n.js`에 `zhNoticeHtml(item)`로 추가하고 `guides.js`와 함께 쓴다
  - 전화번호·주소는 바꾸지 않는다
- [X] T035 [P] [US4] `site/frontend/js/drawer.js`의 MZ 단어 카드를 수정한다:
  - 뜻 줄은 `pick(w,'meaning')`, 예문 번역 줄은 `pick(w,'example')`을 쓰되, 한국어 예문 원문 줄은 그대로 둔다
  - 팁은 `pick(w,'tip')`을 쓴다
  - 각 `<p>`/`<span>`의 `lang` 속성은 현재 언어에 맞춘다(`zh-CN`)
- [X] T036 [P] [US4] `T()`를 거치지 않는 하드코딩 문구를 정리한다:
  - `site/frontend/js/main.js:58` 설정 토글 토스트(`'을 켰어요'`/`'을 껐어요'`)를 `T`로 바꾼다
  - `index.html`의 `data-msg` 목업 토스트에는 `data-en-msg`/중국어 사전 조회를 적용하거나, `T`를 거치게 한다
  - `site/frontend/js/mock.js`의 화면 고정 문구(사용자 글 본문 제외)도 `T`로 바꾼다
  - 바꾼 문구는 T032 사전에 추가한다

**Checkpoint**: quickstart §2의 6번이 통과한다. T030 누락 검사가 통과한다.

---

## Phase 7: User Story 5 - 번역 검수 상태 관리 (Priority: P3)

**Goal**: 검수 여부가 기록·표시되고, 용어집이 검수된다. 중국어 모국어 학생 1명 이상이 가이드 10개 이상을 검수한다.

**Independent Test**: quickstart.md §3. 검수한 항목은 칩이 사라지고, 원문 우선 안내는 계속 보인다.

### Implementation for User Story 5

- [ ] T037 [P] [US5] 검수용 대조표 생성 스크립트 `site/scripts/zh-review-sheet.mjs`를 만든다:
  - `app_data.json`과 `translations_zh.json`을 읽어 `specs/003-chinese-language-support/review/zh-review.md`에 가이드별 "한국어 | 중국어 | 검수 의견" 표를 쓴다
  - 맨 앞에 용어집 표를 둔다
  - 아르바이트·인턴 관련 4개 가이드(`체류` "알바·인턴 시작 전 허가 확인", `진로` 3개)를 가장 앞에 둔다
  - `package.json`의 scripts에 `"zh:review": "node scripts/zh-review-sheet.mjs"`를 추가한다
- [ ] T038 [US5] (사람 작업) 중국어 모국어 학생 1명 이상에게 대조표를 전달한다. 용어집 전체와 가이드 10개 이상(아르바이트·인턴 관련 4개 포함)을 검수받는다. 받은 의견은 `specs/003-chinese-language-support/review/` 아래에 날짜를 붙여 보관한다
- [ ] T039 [US5] 검수 의견을 반영한다:
  - `site/backend/db/glossary_zh.json`의 표기를 확정하고 `note`의 "검수 필요"를 지운다
  - `translations_zh.json`을 수정하고, 검수를 마친 항목만 `"reviewed": true`로 바꾼다
  - 카테고리 이름과 `ZH_UI`는 용어집 검수와 함께 확인한 것으로 기록한다(research R8)
  - `npm test`와 `npm run db:setup`을 실행한다

**Checkpoint**: quickstart §2의 3번에서 검수한 가이드는 칩이 없고, 나머지에는 칩이 있다.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [ ] T040 `ZH_COVERAGE=1 npm test`를 실행해 SC-001(가이드·연락처·카테고리 100%)을 확인한다. 통과하면 공개 전 검사 명령을 추가한다. `site/scripts/test-release.mjs`가 `ZH_COVERAGE=1`을 설정한 뒤 `node --test backend/test/`를 자식 프로세스로 실행하고, `site/package.json`에 `"test:release": "node scripts/test-release.mjs"`를 등록한다. Windows와 Vercel에서 모두 동작해야 한다
- [ ] T041 [P] 접근성·레이아웃 확인(SC-006): 360px 너비와 글자 크기 200%에서 中文 모드 주요 화면 6개를 확인한다. 잘림이 있으면 `site/frontend/css/app.css`를 고친다
- [ ] T042 [P] `site/README.md`에 다음을 추가한다: 중국어 번역 파일, 용어집, 검수 절차(`npm run zh:review`), 번역 규칙(전화번호·URL 원문 유지, 원문에 없는 내용 추가 금지, 아르바이트 안내 확장 금지)
- [ ] T043 quickstart.md §2 수동 확인 1–9번을 모두 실행하고, 결과를 tasks.md Notes에 기록한다
- [ ] T044 최종 회귀를 확인한다(SC-008, FR-016). `npm test` 전체를 실행하고, ko·en 모드로 주요 화면 6개를 Phase 1 시점과 비교한다

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)** → **Foundational (Phase 2)**: Phase 2가 모든 스토리를 막는다
- **US2 (Phase 3)**: Phase 2 이후. 中文 모드에 들어가는 UI이므로 US1의 브라우저 확인보다 먼저 한다
- **US1 (Phase 4)**: Phase 2 이후. 백엔드 작업(T017–T024)은 US2와 병렬로 할 수 있고, T025 화면 확인에는 US2가 필요하다
- **US3 (Phase 5)**: T021(병합·`PH_ZH` import)과 T024(가이드 번역 파일)에 의존한다
- **US4 (Phase 6)**: Phase 2 이후. 연락처 병합은 T021에 의존하고, T034는 T025의 안내 도우미를 다시 쓴다
- **US5 (Phase 7)**: US1(가이드 번역)이 끝나야 대조표를 만들 수 있다. 연락처·신조어 검수는 US4 이후
- **Polish (Phase 8)**: 모든 스토리 이후

### Within Each Story

테스트 작성·실패 확인 → 스키마·병합(백엔드) → 번역 데이터 → 화면

### Parallel Opportunities

- Phase 1: T002, T003, T004는 서로 다른 파일이라 병렬로 할 수 있다
- Phase 2: T005, T006(테스트)과 T007(lang-pick)을 병렬로 할 수 있다. T008→T009→T010은 같은 파일이거나 서로 의존하므로 순서대로 한다
- US2와 US1 백엔드(T017–T024)는 병렬로 할 수 있다
- US1: T017, T018, T019는 병렬로 할 수 있다. 두 테스트 파일이 다르지만 T017과 T018은 같은 파일이므로 한 번에 작성한다
- US4: T030, T031, T035, T036은 병렬로 할 수 있다
- US5: T037은 US1 이후 언제든 할 수 있다

---

## Parallel Example: User Story 1

```text
# 테스트를 동시에 작성:
Task: "T017/T018 번역 병합·거절 테스트 in site/backend/test/app-content.test.mjs"
Task: "T019 실제 번역 파일 검사 in site/backend/test/translations-zh.test.mjs"

# US2 화면 작업과 동시에 진행:
Task: "T020 schema.sql 중국어 칼럼"  →  "T021 app-content.js 병합"  →  "T024 가이드 번역"
Task: "T013–T016 언어 메뉴 (US2)"
```

---

## Implementation Strategy

### MVP First (US2 + US1)

1. Phase 1 Setup → Phase 2 Foundational(ko/en 회귀 없음 확인)
2. Phase 3 US2: 언어 선택과 유지
3. Phase 4 US1: 가이드 62개 중국어(검수 전 표시)
4. **STOP and VALIDATE**: quickstart §2의 1–4·8번과 `npm test`
5. 시연·배포. 화면 문구 일부가 한국어로 보이는 것은 MVP에서 허용하되, 사용자에게 안내한다

### Incremental Delivery

1. MVP(US2+US1) → 2. US3 문장 카드 → 3. US4 연락처·단어장·화면 문구(여기서 SC-002 달성) → 4. US5 검수(SC-007) → 5. Polish(SC-001 공개 검사, SC-006)

---

## Notes

- [P] = 다른 파일이고 의존성 없음. [USn] = spec.md 사용자 스토리
- T038은 사람이 해야 하는 작업이다. 검수자를 섭외하기 전에는 US5를 마칠 수 없다
- 번역 데이터 작업(T024, T029, T033)이 끝날 때마다 `npm test`를 통과시킨 뒤 커밋한다
- (T001, T043 결과 기록란)
