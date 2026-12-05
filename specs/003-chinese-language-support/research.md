# Research: 중국어(简体中文) 표시 언어 추가

**Feature**: [spec.md](spec.md) | **Date**: 2026-12-05

현재 코드(2026-12-05 작업 트리)를 기준으로 설계를 결정했다. 기술 맥락의 미확정 사항은 모두 아래에서 정했다.

## 현재 구조 조사 결과

| 영역 | 현재 방식 | 위치 |
|------|-----------|------|
| 언어 상태 | `S.lang` = `'ko'`/`'en'`. 저장하지 않으며 새로고침하면 `ko` | `site/frontend/js/state.js` |
| 화면 문구 | `T(ko, en)` 호출 211줄(첫 인자가 문자열 리터럴인 줄 194개, 나머지는 상수 표의 한국어 값) | `site/frontend/js/**` |
| HTML 고정 문구 | `data-en` 37개, `data-en-ph` 1개를 `applyStatic()`이 바꿈 | `site/frontend/index.html`, `i18n.js` |
| 콘텐츠 선택 | `pick(o, base)`: `en`이면 `base_en`, 아니면 `base_ko` | `i18n.js` |
| 직접 분기 | `S.lang === 'en'` 하드코딩 12곳(i18n.js 제외: 날짜 형식, 목록, 메뉴 이름, 뜻풀이 등) | `guides.js`, `phrase.js`, `drawer.js`, `pricecheck.js`, `campus-map.js`, `show.js` |
| 언어 UI | 헤더 `EN/한국어` 토글, 설정 화면 2칸 버튼 | `index.html` |
| 콘텐츠 원본 | `db/app_data.json`(가이드 62, 연락처 21, 카테고리 13), `db/slang_words.json`(24) → `appContentFromSeed` 검증 → DB → `GET /api/content` | `site/backend/lib/app-content.js` |
| 선택 필드 저장 | 가이드 준비물·단계와 연락처의 선택 키는 `details` jsonb에 둠 | `schema.sql` |
| 글꼴 | `'Noto Sans KR', system-ui, sans-serif` | `site/frontend/css/app.css` |
| 테스트 | `npm test` = `node --test backend/test/` | `site/package.json` |

## R1. 중국어 콘텐츠를 어디에 둘까

- **Decision**: 별도 오버레이 파일 `site/backend/db/translations_zh.json`에 id별로 중국어만 둔다. `appContentFromSeed(app, slang, zh)`가 원본과 합치면서 검증한다.
- **Rationale**:
  - `app_data.json`에는 아직 커밋하지 않은 사용자 수정이 있다. 오버레이 파일을 쓰면 그 파일을 건드리지 않는다.
  - 번역자와 검수자는 파일 하나만 보면 된다.
  - 언어별 파일로 나누면 나중에 러시아어를 추가하기도 쉽다.
  - 신조어를 별도 파일(`slang_words.json`)로 둔 기존 방식과도 같다.
- **Alternatives considered**:
  - `app_data.json`에 `title_zh` 같은 키를 나란히 추가: 원본이 커지고, 사용자 작업 중인 파일과 충돌한다.
  - DB에서 직접 편집: 저장소 스크립트로 재현할 수 없어 헌장(공개 웹 서비스: 스키마·초기 데이터 재현)에 어긋난다.

## R2. DB 저장 형태

- **Decision**:
  - 가이드·연락처의 중국어 필드와 `zh_reviewed`는 기존 `details` jsonb에 넣는다. 스키마는 바꾸지 않는다.
  - 카테고리는 `guide_categories.name_zh text` 칼럼을 추가한다(NULL 허용).
  - 신조어는 `slang_words`에 `meaning_zh`, `example_zh`, `tip_zh`(NULL 허용)와 `zh_reviewed boolean NOT NULL DEFAULT false` 칼럼을 추가한다.
  - 모두 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`로 추가해, 다시 실행해도 안전하게 한다.
- **Rationale**:
  - `loadAppContent`는 `details` 키를 최상위로 펼친다. 그래서 프런트엔드는 `g.title_zh`를 `g.title_en`과 같은 방식으로 읽는다.
  - `details`는 원래 "선택 항목"을 두는 곳이라, NULL 허용인 중국어 필드와 성격이 맞다.
  - 카테고리와 신조어 테이블에는 `details`가 없어 칼럼을 추가한다.
- **Alternatives considered**:
  - 별도 `translations(lang, table, id, field, text)` 테이블: 범용적이지만 조인과 조회 코드가 늘어난다. 지금 언어 하나를 추가하는 데는 과하다(원칙 I).
  - 가이드에도 `title_zh` 칼럼을 추가: NOT NULL인 ko/en 칼럼과 섞이고, 칼럼이 6개 넘게 늘어난다.

## R3. 화면 문구 번역 방식

- **Decision**: 한국어 문구를 키로 쓰는 사전 `site/frontend/js/i18n-zh.js`(`ZH_UI = { '한국어 문구': '中文' }`)를 둔다.
  - `T(ko, en)`은 `zh` 모드일 때 `ZH_UI[ko]`를 돌려주고, 없으면 `ko`를 돌려준다.
  - `applyStatic()`도 `zh` 모드에서 `ZH_UI[el.dataset.ko]`를 쓴다.
  - 기존 `T` 호출 211줄은 고치지 않는다.
- **Rationale**:
  - 호출부 211줄에 세 번째 인자를 붙이는 방식보다 바뀌는 코드가 훨씬 적고, 한국어·영어 동작에 영향이 없다(FR-016).
  - 상수 표(`cards.js` 선택지, `CARD_INFO`, `QUICK_PLACES` 등)에서 오는 한국어 값도 같은 사전으로 처리된다.
- **Alternatives considered**:
  - `T(ko, en, zh)`: 호출부를 모두 고쳐야 해서 diff가 크고 빠뜨리기 쉽다.
  - 키 기반 i18n 라이브러리: 새 의존성과 전면 재작성이 필요해 원칙 I에 어긋난다.
- **누락 방지**: 새 테스트를 추가한다.
  - 프런트엔드 소스의 `T('…'` 첫 리터럴, `index.html`의 `data-en` 요소 한국어 텍스트, 지정한 상수 표의 한국어 값을 모은다.
  - 이 목록이 모두 `ZH_UI`에 있는지 확인한다(SC-002).
  - 실행 중에 사전에 없는 키를 만나면 개발 모드에서만 `console.warn`을 한 번 낸다.

## R4. 콘텐츠 선택과 대체 규칙

- **Decision**:
  - `pick(o, base)`를 `o[base + '_' + lang] ?? o[base + '_ko'] ?? o[base]`로 일반화한다.
  - 대체가 일어났는지 알려주는 `pickInfo(o, base) → { text, fallback }`을 함께 둔다.
  - `S.lang === 'en'`이 하드코딩된 12곳은 `lang()`/`pick()`/`fmtDate()` 도우미로 바꾼다.
  - 중국어가 없으면 영어가 아니라 한국어로 대체한다(spec 가정).
- **Rationale**: 대체 여부를 알아야 "번역 준비 중" 안내를 띄울 수 있다(FR-006).
- **필드 단위 대체**: 준비물·단계 같은 목록은 목록 전체를 한 단위로 대체한다. 항목별로 섞으면 순서와 의미가 깨진다.

## R5. 첫 언어 결정과 저장

- **Decision**: DOM이 없는 순수 모듈 `site/frontend/js/lang-pick.js`에 `initialLang(stored, navigatorLanguages)`를 둔다.
  - 규칙: 저장된 값이 `ko|en|zh`이면 그 값을 쓴다.
  - 아니면 `navigator.languages`에 `zh`로 시작하는 값이 있을 때 `zh`를 쓴다.
  - 그 밖에는 `ko`(현재 기본값)를 쓴다.
  - 사용자가 언어를 고르면 `localStorage['lang']`에 저장한다. 저장소를 쓸 수 없으면(사생활 보호 모드 등) 저장만 건너뛴다.
- **Rationale**:
  - 브라우저 언어보다 사용자 선택이 우선한다(FR-002, FR-003).
  - 순수 함수로 두면 `node --test`에서 바로 테스트할 수 있다(원칙 II).
  - zh-TW, zh-HK도 `zh`로 처리한다(spec 가정: 간체만 제공).
- **헌장 원칙 III 대조**: 원칙 III의 "기기 언어 미지원 → 영어"는 Flutter 앱을 위한 규칙이다. 웹앱은 기존 기본값 `ko`를 그대로 둔다(spec FR-003의 "지금의 기본 언어 규칙 유지"). 이번 기능이 새로 만드는 위반은 없다.

## R6. 언어 선택 UI

- **Decision**:
  - 헤더 토글 버튼을 3개 선택지 메뉴로 바꾼다.
    - 버튼에는 현재 언어 약칭(`한`/`EN`/`中`)이 보인다.
    - 누르면 `한국어 / English / 中文` 목록이 뜬다.
    - 버튼 크기는 48×48px 이상이고, `aria-haspopup`과 `aria-pressed`(현재 언어)를 단다.
  - 설정 화면의 `.langseg`에는 `中文` 버튼을 추가한다.
  - `document.documentElement.lang`은 `zh`일 때 `zh-CN`으로 둔다.
- **Rationale**:
  - 지금의 토글은 두 언어 사이만 오가므로, 세 언어 중 바로 고를 수 없다(FR-001).
  - 브라우저 기본 `<select>`도 검토했지만, 기존 헤더 버튼 스타일과 터치 크기를 맞추기 어려웠다. 그래서 기존 `drawer`/버튼 패턴을 다시 쓰는 작은 목록으로 정했다.
- **Alternatives considered**:
  - 버튼을 누를 때마다 ko→en→zh로 순환: 원하는 언어까지 최대 두 번 눌러야 하고, 무엇이 다음 언어인지 알 수 없다.

## R7. 직원에게 보여주는 문장(빈칸 포함)

- **Decision**:
  - `show_phrase_zh`는 빈칸 이름을 중국어로 쓴다(예: `[日期]`).
  - `phrase.js`에 `PH_ZH`(한국어 빈칸 이름 → 중국어) 표를 추가한다.
  - `enToKoFor`를 `toKoFor(g, lang)`로 일반화한다.
  - `phLabel`은 `zh`에서 `PH_ZH`를 쓴다.
  - 화면에 보이는 문장 자체는 항상 `show_phrase_ko`다(FR-008).
- **검증**: `show_phrase_zh`의 빈칸 이름을 `PH_ZH`로 되돌린 목록이 `show_phrase_ko`의 빈칸 목록(이름과 개수)과 같아야 한다. 다르면 seed 검증에서 실패한다.
- **Alternatives considered**: 중국어 뜻풀이에도 빈칸 이름을 한국어로 두기. 중국어 사용자가 빈칸이 무엇인지 읽을 수 없다.

## R8. 오역 방지 장치 (FR-011~FR-014, SC-004, SC-005)

- **Decision**: 자동 검사 세 가지를 seed 검증과 테스트로 강제한다.
  1. **용어집**: `site/backend/db/glossary_zh.json` `[{ ko, zh, keep_original, note }]`. 테스트 규칙: 한국어 원문에 `ko`가 들어 있는 항목은 중국어 번역에 해당 `zh`가 반드시 들어 있어야 한다. `keep_original`이면 원문 그대로 들어 있어야 한다.
  2. **숫자 보존**: 각 필드에서 숫자열(`\d[\d\-]{2,}`, 예: 1345, 02-123-4567)의 집합이 한국어 원문과 중국어 번역에서 같아야 한다. 이 검사로 전화번호 변경(SC-005)과 원문에 없는 수치 추가(FR-014)를 함께 잡는다.
  3. **URL**: 중국어 필드에 원문에 없는 `http` 링크가 있으면 안 된다. 출처 링크는 `info_sources`를 그대로 쓰므로 번역 대상이 아니다.
- **Rationale**: 사람의 검수(SC-007)는 의미를 확인하고, 기계적으로 확인할 수 있는 실수는 테스트가 막는다.
- **검수 표시**: 가이드·연락처·신조어마다 `zh_reviewed`(기본 false)를 둔다. 카테고리 이름과 화면 문구는 짧은 고정 표현이라 항목별 표시 대신 용어집 검수와 같이 한 번에 검수한다. 이 결정은 plan의 범위 결정으로 기록한다.

## R9. 가격 확인 화면의 품목 이름

- **Decision**: `zh` 모드에서는 품목 이름을 한국어 이름(현장 메뉴판과 같은 표기)으로 보여주고, 보조 표기로 영어 이름을 단다. 날짜는 `zh-CN` 형식으로 쓴다. 품목 이름은 중국어로 번역하지 않는다.
- **Rationale**: spec은 가격 확인의 외부 응답을 범위에서 뺐다. 품목 데이터(`items`)는 FR-005 목록에 없다. 한국어 이름은 메뉴판 대조에 오히려 유용하다.

## R10. 글꼴

- **Decision**: `font-family`에 `'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei'`를 `'Noto Sans KR'` 뒤, `system-ui` 앞에 추가한다. `:lang(zh-CN)`일 때는 `'Noto Sans SC'`를 앞에 둔다. 웹폰트 파일은 새로 불러오지 않고, 기기에 있는 글꼴을 쓴다.
- **Rationale**: 같은 한자라도 한국 글꼴로 그리면 간체 자형이 어색하거나 빠진다. 기기 글꼴만으로 충분하고 용량도 늘지 않는다.

## R11. 번역 생산 절차

- **Decision**: 용어집 확정 → AI 초안(`zh_reviewed: false`) → 자동 검사 통과 → 중국어 모국어 학생 검수(가이드 10개 이상, SC-007) → 검수한 항목만 `zh_reviewed: true`로 바꾼다.
- 아르바이트·인턴 관련 가이드(`체류` 카테고리의 "알바·인턴 시작 전 허가 확인", `진로` 3개)는 원문 문장을 그대로 옮기고, 설명을 덧붙이지 않는다(FR-015). 검수 우선 대상에 넣는다.
