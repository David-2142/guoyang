# Implementation Plan: 중국어(简体中文) 표시 언어 추가

**Branch**: `003-chinese-language-support` | **Date**: 2026-12-05 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/003-chinese-language-support/spec.md`

## Summary

유학생 도우미 웹앱(`site/`)에 中文(간체)을 세 번째 표시 언어로 추가한다.

- **콘텐츠**: 중국어 번역은 별도 파일 `translations_zh.json`에 id별로 둔다. seed 검증 단계에서 원본과 합치고 검사한다. DB에는 가이드·연락처의 `details` jsonb와 카테고리·신조어의 NULL 허용 칼럼으로 저장한다.
- **화면 문구**: 한국어 문구를 키로 쓰는 사전(`ZH_UI`)을 둔다. 기존 `T(ko, en)` 호출 211줄은 고치지 않는다.
- **언어 결정**: 저장된 선택 → 브라우저 `zh*` → `ko` 순서이며, 순수 함수로 테스트한다.
- **오역 방지**: 용어집 일관성, 숫자열 보존, URL 금지, 빈칸 이름 대응을 자동 검사한다. 검수 여부(`zh_reviewed`)는 화면에 표시한다.
- **범위 제외**: 아르바이트 안내는 확장하지 않는다(FR-015).

## Technical Context

**Language/Version**: JavaScript. 서버는 Node.js 20+ ESM(Vercel Node 런타임), 브라우저는 ES2017+ 모듈

**Primary Dependencies**: 기존 `@neondatabase/serverless`만 쓴다. 새 의존성은 없다(i18n 라이브러리를 쓰지 않음, R3)

**Storage**: Neon PostgreSQL. `guide_categories.name_zh`와 `slang_words`의 중국어 칼럼 4개를 추가한다. 가이드·연락처는 기존 `details` jsonb를 쓴다(R2). 원본은 `db/translations_zh.json`, `db/glossary_zh.json`이다

**Testing**: `npm test` = `node --test backend/test/`. 프런트엔드 순수 모듈(`lang-pick.js`, `i18n-zh.js`)도 같은 러너에서 import해 검사한다. 브라우저 확인은 [quickstart.md](quickstart.md) 수동 절차로 한다

**Target Platform**: Vercel(정적 + 서버리스 함수), 모바일 브라우저(iPhone Safari, Android Chrome)

**Project Type**: web-service (정적 SPA + REST API)

**Performance Goals**: 언어 전환 후 다시 그리기는 체감 즉시(기존 `render()`와 같음). `/api/content` 응답 크기는 중국어가 들어가도 +50% 이내(한국어 원문 약 6.8천 자 + 연락처·신조어)

**Constraints**:
- 새 웹폰트를 불러오지 않는다(기기 글꼴 사용, R10)
- 한국어·영어 모드 동작은 바뀌면 안 된다(FR-016)
- 사용자가 작업 중인 `app_data.json`은 수정하지 않는다(R1)

**Scale/Scope**: 가이드 62개, 연락처 21개, 카테고리 13개, 신조어 24개, 화면 문구 약 250개(`T` 리터럴 194개 + 상수 표 + `data-en` 38개), 화면 문구 수정 파일 약 10개

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 원칙 (v1.1.0) | 확인 | 결과 |
|------|------|------|
| I. MVP 단순성 | 새 의존성·계층 없음. `T` 호출부를 고치지 않는 사전 방식, 범용 번역 테이블 대신 기존 `details` 사용 | PASS |
| II. 핵심 로직 테스트 | `initialLang`, 번역 파일 검증(7규칙), 용어집·숫자열 검사, 화면 문구 누락 검사, 번역 파일이 없을 때 회귀를 `node --test`로 | PASS |
| III. 다국어·접근성 | 사용자 문구를 사전으로 관리. 언어 버튼 48px, `aria-pressed`/`aria-expanded`, `<html lang="zh-CN">`과 대체 필드 `lang="ko"`, 360px·200% 확인 | PASS |
| IV. 계층 분리 | seed 검증과 병합은 `lib/app-content.js`(순수 함수), 저장은 `syncAppContent`, 화면은 `i18n.js` 도우미만 사용 | PASS |
| V. 신뢰할 수 있는 정보 | 번역에 원문에 없는 수치·링크 추가 금지(자동 검사), 검수 전 표시, 원문 우선 안내와 원문 보기 | PASS |
| VI. 개인정보 | 저장하는 값은 언어 선택 하나(`localStorage`)뿐이고 서버로 보내지 않음 | PASS |
| 공개 웹 서비스와 서버 API | API는 필드만 추가하고 입력은 받지 않음. 스키마는 `IF NOT EXISTS` 스크립트, 번역 데이터는 저장소 파일로 재현 | PASS |

헌장 원칙 III의 "기기 언어 미지원 → 영어" 규칙은 Flutter 앱 기준이다. 웹앱의 기존 기본값(`ko`)은 이번 기능 범위에서 바꾸지 않는다. 자세한 내용은 [research.md R5](research.md)에 있다.

**설계 후 재확인**: PASS. data-model, contracts에서 새로 생긴 위반은 없다.

## Project Structure

### Documentation (this feature)

```text
specs/003-chinese-language-support/
├── spec.md
├── plan.md              # 이 파일
├── research.md          # R1–R11 결정
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── content-api.md          # GET /api/content 추가 필드
│   ├── translations-zh-file.md # 번역 파일 형식·검증
│   └── ui-language.md          # 언어 선택·표시 동작
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks 에서 생성
```

### Source Code (repository root)

```text
site/
├── backend/
│   ├── db/
│   │   ├── schema.sql              # 수정: name_zh, slang_words 중국어 칼럼
│   │   ├── setup.mjs               # 수정: translations_zh.json 읽기
│   │   ├── translations_zh.json    # 새 파일: 중국어 번역 오버레이
│   │   └── glossary_zh.json        # 새 파일: 용어집
│   ├── lib/app-content.js          # 수정: 번역 병합·검증, TABLES, loadAppContent
│   └── test/
│       ├── app-content.test.mjs    # 수정: 번역 병합·검증 규칙
│       ├── translations-zh.test.mjs # 새 파일: 실제 번역 파일의 용어집·숫자·범위 검사
│       └── i18n.test.mjs           # 새 파일: initialLang, ZH_UI 누락 검사
└── frontend/
    ├── index.html                  # 수정: 언어 메뉴, 설정 中文 버튼
    ├── css/app.css                 # 수정: 중국어 글꼴, 언어 메뉴, 검수 칩
    └── js/
        ├── lang-pick.js            # 새 파일: initialLang (DOM 없음)
        ├── i18n-zh.js              # 새 파일: ZH_UI, PH_ZH
        ├── i18n.js                 # 수정: T/pick/catLabel/applyStatic/setLang, pickInfo, fmtDate
        ├── state.js / main.js      # 수정: 시작 언어 결정
        ├── content.js              # 수정: 카테고리 name_zh
        ├── phrase.js               # 수정: PH_ZH, toKoFor(g, lang), 뜻풀이 줄
        ├── drawer.js               # 수정: 신조어 중국어, 날짜
        └── screens/                # 수정: guides, show, contacts, home(검색), pricecheck, campus-map의 'en' 분기
```

**Structure Decision**: 기존 `site/` 웹앱 구조(정적 프런트엔드 + `backend/lib` 순수 로직 + `backend/db` seed)를 그대로 쓴다. 새 파일은 데이터 2개, 프런트엔드 순수 모듈 2개, 테스트 2개뿐이다.

## 구현 단계 (tasks 생성 기준)

1. **기반(P1 공통)**: `lang-pick.js`와 테스트 → `i18n.js` 일반화(`pick`, `pickInfo`, `catLabel`, `T` 사전 조회, `fmtDate`) → 하드코딩 `'en'` 분기 12곳 정리 → 한국어·영어 회귀가 없는지 확인
2. **US2 언어 선택**: 헤더 메뉴, 설정 中文 버튼, `localStorage` 저장, `<html lang>`, 글꼴
3. **데이터 경로(US1)**: 스키마 칼럼 → 번역 파일 병합·검증과 테스트 → `loadAppContent` → 용어집 확정 → 가이드 62개 AI 초안 → 가이드 화면의 원문 우선 안내, 원문 보기, 검수 칩, 대체 표시
4. **US3 문장 카드**: `PH_ZH`, `show_phrase_zh`, 뜻풀이 줄, 빈칸 이름
5. **US4 나머지**: `ZH_UI` 작성과 누락 테스트, 연락처·카테고리·신조어 번역과 화면
6. **US5 검수**: 검수자 대조표, `reviewed` 반영, 범위 100% 검사 켜기, quickstart 수동 확인

## Complexity Tracking

이 기능에서 헌장 위반은 없다. 단순한 대안 대신 고른 선택은 다음과 같다.

| 선택 | 필요한 이유 | 더 단순한 대안을 거부한 이유 |
|------|-------------|------------------------------|
| 별도 번역 파일 + 병합 검증 | 사용자가 작업 중인 `app_data.json`을 건드리지 않고, 번역 오류를 배포 전에 막음 | `app_data.json`에 키 추가: 충돌 위험이 있고 검수자가 보기 어려움 |
| 숫자열·URL·빈칸 자동 검사 | 행정 안내의 오역(번호·조건 변경)은 사용자 피해로 이어짐(FR-014) | 사람 검수만 하기: 62개 × 여러 필드를 사람이 다 확인할 수 없음 |
