---
description: "Task list for 002-public-deploy"
---

# Tasks: 공개 배포와 사진 가격 확인 완성도 높이기

**Input**: `/specs/002-public-deploy/` (spec, plan, research, data-model, contracts/api.md)

**Tests**: 헌장 II에 따라 서버 로직·핸들러 테스트 필수(`npm test`).

## Phase 1: Setup

- [X] T001 `site/package.json`(type module, scripts test/db:setup, 의존성 @neondatabase/serverless), `site/vercel.json`(outputDirectory public, functions maxDuration 30), `site/.gitignore`(node_modules, .vercel, .env*)
- [X] T002 [P] `site/db/schema.sql` (items, price_reports, usage — data-model.md의 CHECK·FK·인덱스 그대로)
- [X] T003 [P] `site/db/items.json` 메뉴 30개 (research R6: 참가격 8개 + 추정 22개, 수집일 2026-12-03)
- [X] T004 `site/db/setup.mjs` 스키마 적용 + items upsert (DATABASE_URL)

## Phase 2: Foundational

- [X] T005 [P] `site/lib/http.js` json(), error(), readJson() (본문 크기 제한)
- [X] T006 [P] `site/lib/access.js` parseCodes, findCode(timing-safe), codeScope(hash16), kstDay, nextKstMidnight, incrementUsage(원자적, 한도), decrementUsage
- [X] T007 [P] `site/lib/db.js` getSql() (DATABASE_URL 없으면 null)
- [X] T008 [P] `site/lib/items.js` loadItems(sql), rowToItem, 제보 요약 결합
- [X] T009 [P] 테스트 `site/test/access.test.mjs` (코드 확인, KST 날짜 경계, 한도 증가·초과·되돌리기)

## Phase 3: User Story 1 - 공개 URL에서 사진으로 가격 확인 (P1) 🎯

- [X] T010 [P] [US1] `site/lib/recognition.js` buildSystemPrompt, RESPONSE_SCHEMA, normalizeResult(001 규칙), callOpenAI(15초, 오류 매핑)
- [X] T011 [P] [US1] 테스트 `site/test/recognition.test.mjs` (정리 규칙, 깨진 응답, 시간 초과, 401/500 매핑)
- [X] T012 [US1] `site/api/recognize.js` createRecognizeHandler({sql, fetch, env, now}) — 처리 순서·상태 코드는 contracts/api.md
- [X] T013 [US1] `site/api/items.js`, `site/api/health.js`
- [X] T014 [US1] 테스트 `site/test/handlers.test.mjs` (코드 없음 → 401 & OpenAI 미호출, 413, 400, 한도 429, 성공 200, items 200/503)
- [X] T015 [US1] `site/public/index.html` 프로토타입 이전 + 가격 확인을 /api/items·/api/recognize로 전환, 접속 코드 입력·변경, 실패 유형별 안내

## Phase 4: User Story 2 - 가격 제보 (P2)

- [X] T016 [P] [US2] `site/lib/reports.js` validateReport, summarize 규칙
- [X] T017 [US2] `site/api/reports.js` createReportsHandler
- [X] T018 [US2] 테스트 `site/test/reports.test.mjs` (검증 경계값, 한도, 201 응답)
- [X] T019 [US2] `site/public/index.html` 제보 폼 + "학생 제보" 요약 표시(3건 미만은 건수만)

## Phase 5: User Story 3 - 메뉴 30개와 검색 (P3)

- [X] T020 [US3] 검색·메뉴판이 /api/items 30개를 쓰는지 확인, 단위 표시(unitKo/unitEn)

## Phase 6: 배포와 검증

- [X] T021 `npm test` 전체 통과
- [ ] T022 Neon에 `npm run db:setup`
- [ ] T023 Vercel 프로젝트 생성·환경변수 등록·`vercel deploy --prod`
- [ ] T024 배포 URL에서 quickstart.md 1–6 확인 (브라우저 E2E는 가짜 OpenAI로, 실제 인식은 1회)

## Dependencies

Setup → Foundational → US1 → US2 → US3 → 배포. T015·T019는 같은 파일이라 순서대로.
