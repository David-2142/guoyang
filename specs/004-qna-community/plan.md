# Implementation Plan: Q&A 커뮤니티 실제 구현

**Branch**: `004-qna-community` (작업 폴더 기준, git 브랜치는 `master`) | **Date**: 2026-12-05 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/004-qna-community/spec.md`

## Summary

목업이던 커뮤니티를 실제 저장·조회되는 Q&A로 바꾼다. 학교 이메일(@kangnam.ac.kr)로 받은 6자리 코드로 로그인하고(Gmail SMTP로 발송, 비밀번호 없음), 학생은 질문을, 운영자가 지정한 직원·학생 도우미는 답변을 단다. 서버는 기존 Vercel 함수 + Neon 구조에 API 7개(`auth-code`, `auth-verify`, `logout`, `me`, `questions`, `answers`, `helpful`)와 표 6개(`users`, `auth_codes`, `sessions`, `questions`, `answers`, `helpful`)를 더한다. 이메일은 HMAC만 저장하고, 로그인 상태는 HttpOnly 쿠키 + DB 세션으로 둔다. 화면은 `community.js`·`auth.js`를 실제 API로 바꾸고 새 문구는 3개 언어로 넣는다.

## Technical Context

**Language/Version**: JavaScript (ES modules). 서버 Node.js 20+ (Vercel 서버리스, Web 표준 `Request`/`Response`), 화면은 빌드 없는 브라우저 JS

**Primary Dependencies**: `@neondatabase/serverless`(기존), `nodemailer`(새로 추가, Gmail SMTP — Complexity Tracking 참고), Node 내장 `crypto`. 개발 전용: `pg`, `embedded-postgres`(기존)

**Storage**: Neon PostgreSQL. 새 표 `users`, `auth_codes`, `sessions`, `questions`, `answers`, `helpful`. 기존 `usage` 표의 `kind`에 `question`, `mail` 추가 ([data-model.md](data-model.md))

**Testing**: `npm test` = `node --test backend/test/` (네트워크·DB 없음). 저장소는 메모리 구현으로 대체, 메일은 가짜 발송기. 선택: `COMMUNITY_DB_TEST=1`이면 로컬 PostgreSQL로 SQL 통합 테스트

**Target Platform**: Vercel(Production) + 모바일 브라우저 웹앱. 로컬은 `scripts/dev.mjs`

**Project Type**: 웹 서비스(정적 프론트엔드 + 서버리스 API)

**Performance Goals**: 공개 목록·검색 2초 이내(SC-007), 인증 코드 요청 응답 5초 이내(SMTP 포함)

**Constraints**: 이메일 원문 미저장, 코드·토큰은 해시로만 저장, 응답에 내부 id·이메일 없음, Gmail 하루 약 500통(서버 상한 300통), Neon HTTP 드라이버라 여러 단계 작업은 한 SQL 문으로

**Scale/Scope**: 1차 사용자 수십–수백 명, 질문 수백 개, 답변자 10명 이하. 화면 4개(목록·상세·작성·로그인) + 내 정보 일부

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

헌장 v1.1.0 기준. Flutter 관련 항목(원칙 IV의 Flutter 계층, `flutter analyze`)은 이번 변경이 웹앱(`site/`)만 다루므로 웹 계층 분리 규칙으로 읽는다(헌장 1.1.0 Sync Report: "원칙 IV 웹 클라이언트·서버 API에도 계층 분리 적용").

| 원칙 | 확인 | 결과 |
|---|---|---|
| I. MVP 우선의 단순성 | 사용자가 정한 1차 범위만. 신고·알림·번역·도우미 신청 화면 제외. 새 의존성은 nodemailer 1개(정당화 아래). 프레임워크·ORM·인증 라이브러리 추가 없음 | ✅ (Complexity Tracking 1건) |
| II. 핵심 로직 테스트 | 이메일 검사, 코드 생성·검증·제한, 세션, 입력 검증, 보기 권한 규칙, 탈퇴 정리를 `node --test`로. 메일·DB는 가짜로 대체해 네트워크 없이 | ✅ |
| III. 다국어·접근성 | 새 고정 문구 전부 `T`+`ZH_UI`(기존 누락 검사 테스트가 강제), 사용자 글은 원문 유지, 48px 터치, 360px·200% 확인 | ✅ |
| IV. 계층 분리 | 화면 → `frontend/js/api.js` → `/api/*` → `handlers` → `community-store`(DB) / `mailer`(SMTP). 규칙은 순수 함수(`community-rules.js`, `auth.js`). 화면이 DB·메일을 직접 부르지 않음 | ✅ |
| V. 신뢰할 수 있는 정보 | 시세 기능 변경 없음. 아르바이트·취업 질문에 앱이 자체 안내를 만들지 않고 1345 확인 안내만(FR-019) | ✅ |
| VI. 개인정보 보호 | 이메일은 HMAC만 저장, 코드·세션 토큰은 해시, 응답에 내부 id 없음(자동 테스트), 탈퇴 즉시 삭제, 비밀값은 `.env`·Vercel 환경변수에만 | ✅ |
| 공개 웹 서비스와 서버 API | 모든 입력 서버 검증 + 4xx JSON 이유, 매개변수화 쿼리만(태그드 템플릿), 스키마는 `schema.sql`로 재현, 메일 발송량 서버 한도(하루 300), 코드 요청 제한 | ✅ |

**Post-design re-check (Phase 1 이후)**: 위 표 그대로 통과. 데이터 모델에서 이메일 원문 열을 없애 원칙 VI를 강화했고, 계약에 개인정보 불변식 테스트를 명시했다.

## Project Structure

### Documentation (this feature)

```text
specs/004-qna-community/
├── plan.md              # 이 파일
├── research.md          # Phase 0: 결정 R1–R13
├── data-model.md        # Phase 1: 표·권한 규칙
├── quickstart.md        # Phase 1: 확인 절차
├── contracts/
│   ├── community-api.md # API 7개 요청·응답·오류 코드
│   └── community-ui.md  # 화면 4개 + 내 정보 동작
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks 에서 생성
```

### Source Code (repository root)

```text
site/
├── api/
│   ├── auth-code.js        # 새로: POST
│   ├── auth-verify.js      # 새로: POST
│   ├── logout.js           # 새로: POST
│   ├── me.js               # 새로: GET, DELETE
│   ├── questions.js        # 새로: GET, POST, PATCH, DELETE
│   ├── answers.js          # 새로: POST, PATCH
│   └── helpful.js          # 새로: PUT, DELETE
├── backend/
│   ├── db/schema.sql       # 표 6개 추가, usage.kind 확장
│   ├── lib/
│   │   ├── auth.js             # 새로: 이메일 정규화·검사, 코드 생성·해시, 세션 토큰, 쿠키 읽기/쓰기 (순수 함수)
│   │   ├── community-rules.js  # 새로: 입력 검증, 상태 계산, 보기·수정 권한, 응답 모양(publicView)
│   │   ├── community-store.js  # 새로: createPgStore(sql) — 모든 SQL
│   │   ├── mailer.js           # 새로: createGmailMailer(env), 메일 문구(ko/en/zh)
│   │   ├── community-handlers.js # 새로: 위 모듈을 엮는 HTTP 핸들러 (deps: store, mailer, env, now)
│   │   ├── app.js              # 실제 연결에 store·mailer 추가
│   │   ├── access.js           # LIMITS에 question·mail 추가
│   │   └── http.js             # 쿠키 헤더 도우미, Origin 검사 추가
│   └── test/
│       ├── auth.test.mjs               # 새로
│       ├── community-rules.test.mjs    # 새로
│       ├── community-handlers.test.mjs # 새로 (메모리 store + 가짜 mailer)
│       ├── community-store.test.mjs    # 새로 (COMMUNITY_DB_TEST=1 일 때만)
│       └── fakes.mjs                   # createMemoryStore, createFakeMailer 추가
├── frontend/
│   ├── index.html          # 로그인 화면(이메일→코드), 질문하기 폼(공개/비공개 안내·개인정보 경고), 탈퇴 버튼
│   ├── css/app.css         # 상태 칩·배지·코드 입력 등 소량
│   └── js/
│       ├── api.js              # 새로: fetch 공통 + 오류 코드 → 3개 언어 문구
│       ├── screens/auth.js     # 실제 로그인·로그아웃·탈퇴
│       ├── screens/community.js# 실제 목록·상세·작성·답변·도움이 됐어요
│       ├── state.js            # S.user, 목록 캐시/커서, 작성 임시 저장
│       ├── mock.js             # MOCK_QUESTIONS 삭제 (MOCK_NOTIFS 유지)
│       └── i18n-zh.js          # 새 문구 중국어
├── scripts/
│   ├── dev.mjs             # 새 경로 7개, --fake 에서 메모리 store + 콘솔 mailer
│   ├── deploy.mjs          # SERVER_VARS에 GMAIL_USER, GMAIL_APP_PASSWORD, AUTH_SECRET
│   └── qna-role.mjs        # 새로: 답변자 지정 (npm run qna:role)
├── .env.example            # 새 변수 3개 설명
├── package.json            # nodemailer, qna:role 스크립트
└── README.md               # 로그인·답변자 지정·Gmail 설정 절차
```

**Structure Decision**: 기존 `site/` 웹앱 구조(api 파일 = 경로, `backend/lib` 로직, `backend/test` 테스트, `frontend/js/screens` 화면)를 그대로 따른다. 커뮤니티 핸들러는 기존 `handlers.js`가 커지지 않게 `community-handlers.js`로 분리하고, `app.js`와 `dev.mjs`에서 두 핸들러 묶음을 함께 연결한다.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| 새 의존성 `nodemailer` | 사용자가 Gmail 앱 비밀번호로 실제 메일 발송을 정함(Clarifications). Gmail은 SMTP(TLS·AUTH)로만 앱 비밀번호를 받는다 | SMTP 직접 구현은 TLS 협상·인증·오류 처리 버그 위험이 큼. Gmail API는 OAuth 설정·토큰 갱신이 더 복잡. 메일 없는 시연 모드는 사용자가 기각 |
| 새 표 6개 | 계정·코드·세션·질문·답변·반응은 각각 생명주기와 삭제 규칙이 달라 합칠 수 없음 | JSON 한 열에 몰아넣기는 권한 조회·중복 방지·탈퇴 정리를 원자적으로 할 수 없음 |
