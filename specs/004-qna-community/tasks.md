# Tasks: Q&A 커뮤니티 실제 구현

**Input**: `specs/004-qna-community/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)
**Tests**: 포함 (헌장 원칙 II — 핵심 로직 테스트 필수). 모든 명령은 `site/`에서.
**Format**: `[ID] [P?] [Story] 설명` — [P]는 다른 파일이라 병렬 가능.

## Phase 1: Setup

- [X] T001 `site/package.json`에 의존성 `nodemailer`와 스크립트 `"qna:role": "node scripts/qna-role.mjs"`를 추가하고 `npm install`을 실행한다
- [X] T002 [P] `site/.env.example`에 `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `AUTH_SECRET`(생성 명령 포함, "바꾸지 말 것")을 설명과 함께 추가한다
- [X] T003 [P] `site/scripts/deploy.mjs`의 `SERVER_VARS`에 `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `AUTH_SECRET`을 추가한다

## Phase 2: Foundational (모든 스토리의 전제)

- [X] T004 `site/backend/db/schema.sql`에 data-model.md의 표 `users`, `auth_codes`, `sessions`, `questions`, `answers`, `helpful`을 `CREATE TABLE IF NOT EXISTS`로 추가하고, `usage.kind` CHECK를 `('recognize','report','question','mail')`로 바꾼다(`ALTER TABLE … DROP CONSTRAINT IF EXISTS usage_kind_check; ADD CONSTRAINT …`). 규칙: `users.role IN ('student','helper','staff')`, `answers.author_role IN ('helper','staff')`, `questions.category REFERENCES guide_categories(name_ko)`, UNIQUE `(author_id, request_id)`, 외래키 `ON DELETE CASCADE / SET NULL`은 data-model.md 그대로
- [X] T005 [P] `site/backend/test/auth.test.mjs`를 먼저 작성한다(실패해야 함): `normalizeSchoolEmail` 통과·거절 사례(research R3, SC-005), `newCode`가 6자리 문자열, `hashCode`/`checkCode` 일치·불일치, `emailHash`가 비밀키에 따라 달라짐, `newSessionToken` 길이·고유성, `parseCookies`, `sessionCookie`/`clearCookie` 속성(HttpOnly·Secure·SameSite=Lax·Path=/api·Max-Age)
- [X] T006 [P] `site/backend/lib/auth.js`를 구현한다: `normalizeSchoolEmail(raw) → string|null`, `emailHash(secret, email)`, `newCode()`(`crypto.randomInt`), `hashCode(secret, emailHash, code)`, `checkCode(secret, emailHash, code, storedHash)`(timingSafeEqual), `newSessionToken()`, `tokenHash(token)`, `parseCookies(header)`, `sessionCookie(token, {secure})`, `clearCookie({secure})`, 상수 `CODE_TTL_MS=600000`, `CODE_MAX_ATTEMPTS=5`, `SESSION_TTL_MS=30일`, `RESEND_MS=60000`, `HOURLY_CODES=5`
- [X] T007 [P] `site/backend/test/community-rules.test.mjs`를 먼저 작성한다: 질문 입력 검증(제목 1–100, 본문 1–2,000, 카테고리 목록, isPublic boolean, requestId UUID), 답변 검증(1–3,000), 검색어 1–50자·LIKE 이스케이프, 상태 계산(solved/answered/waiting), data-model.md 권한표 전 칸(`canView`, `canManage`, `canAnswer`, `canEditAnswer`), `questionView`/`answerView`가 내부 id·이메일을 넣지 않음
- [X] T008 [P] `site/backend/lib/community-rules.js`를 구현한다(순수 함수, T007 통과)
- [X] T009 `site/backend/lib/access.js`의 `LIMITS`에 `question: { user: 10 }`, `mail: { all: 300 }`을 추가한다
- [X] T010 `site/backend/lib/community-store.js`에 `createPgStore(sql)`를 구현한다(매개변수화 쿼리만). 메서드: `findUserByHash`, `upsertUserOnLogin`, `setRole`, `deleteUser`(CTE 한 문장), `recentCodes`, `insertCode`, `deleteCode`, `latestActiveCode`, `bumpAttempt`, `markCodeUsed`, `pruneCodes`, `insertSession`, `findSession`, `deleteSession`, `pruneSessions`, `listQuestions`, `getQuestion`, `insertQuestion`(ON CONFLICT → 기존 반환), `updateQuestion`, `deleteQuestion`, `listAnswers`, `insertAnswer`, `updateAnswer`, `getAnswer`, `setHelpful`, `helpfulState`, `categoryExists`
- [X] T011 `site/backend/test/fakes.mjs`에 같은 메서드를 가진 `createMemoryStore()`와 `createFakeMailer({ fail })`(보낸 메일을 배열에 저장)를 추가한다
- [X] T012 [P] `site/backend/lib/mailer.js`: `createGmailMailer({ user, pass })`(nodemailer, `smtp.gmail.com:465`, 타임아웃 10초) → `sendCode({ to, code, lang })`, 메일 제목·본문 ko/en/zh(`mailText(lang, code)` 순수 함수), `createConsoleMailer()`(로컬 가짜 모드 전용)
- [X] T013 `site/backend/lib/http.js`에 `badOrigin(request)`(Origin이 있고 Host와 다르면 true)와 `withCookie(response, cookie)`를 추가한다
- [X] T014 `site/backend/lib/community-handlers.js`에 `createCommunityHandlers({ store, mailer, env, now, secureCookie })`의 뼈대를 만든다: 설정 검사(503), 세션 읽기(`currentUser`), Origin 검사, 오류 응답 공통

## Phase 3: User Story 2 — 학교 이메일 로그인 (P1)

**Goal**: 학교 이메일 + 6자리 코드로 로그인·로그아웃. **Independent Test**: auth 핸들러 테스트 + quickstart 2절 1–3.

- [X] T015 [US2] `site/backend/test/community-handlers.test.mjs`에 로그인 테스트를 먼저 작성한다: 비학교 메일 400(메일 0통), 정상 발송 200(응답에 코드 없음), 1분 내 재요청 429, 1시간 6번째 429, 발송 실패 503이고 제한에 안 셈, 맞는 코드 → Set-Cookie와 role, 틀린 코드 `attemptsLeft` 감소, 5번 틀린 뒤 정답도 `code_expired`, 10분 지난 코드 `code_expired`, 사용한 코드 재사용 불가, 로그아웃 후 `/api/me`가 null, 하루 메일 한도 429, 설정 누락 503, 다른 Origin 403
- [X] T016 [US2] `community-handlers.js`에 `authCode`, `authVerify`, `logout`, `me`(GET)를 구현한다(contracts/community-api.md)
- [X] T017 [P] [US2] `site/api/auth-code.js`, `site/api/auth-verify.js`, `site/api/logout.js`, `site/api/me.js`를 만들고 `site/backend/lib/app.js`에서 Neon store + Gmail mailer로 연결한다
- [X] T018 [US2] `site/scripts/dev.mjs`에 새 경로를 등록한다. `--fake`는 메모리 store + 콘솔 mailer, `staff*`/`helper*@kangnam.ac.kr` 주소는 해당 역할로 만든다(가짜 모드 전용). 실제 모드에서 Gmail 설정이 없으면 콘솔 mailer를 쓰지 않고 503 그대로
- [X] T019 [US2] `site/frontend/js/api.js`를 만든다: `api(method, path, body)` → `{ ok, status, data, error }`, `credentials:'same-origin'`, 오류 코드 → 3개 언어 문구 `errorText(code, extra)`
- [X] T020 [US2] `site/frontend/index.html` 로그인 화면을 이메일 단계 / 코드 단계로 바꾸고 비밀번호·목업 가입 버튼을 없앤다(contracts/community-ui.md)
- [X] T021 [US2] `site/frontend/js/screens/auth.js`를 실제 API로 바꾼다: 시작 시 `/api/me`로 `S.user`, 코드 요청·60초 재전송 카운트다운·코드 확인·로그아웃, `requireLogin` 유지, `S.loggedIn`은 `!!S.user`

## Phase 4: User Story 1 — 공개 질문 둘러보기·검색 (P1)

**Goal**: 로그인 없이 공개 목록·필터·검색·상세. **Independent Test**: 핸들러 테스트 + quickstart 2절 1, 8.

- [X] T022 [US1] 테스트를 먼저 추가한다: 공개 목록에 비공개 없음, 카테고리 필터, 검색(비공개 제외, `%`·`_` 이스케이프), 커서 페이지(20개), 상세 응답 모양, 남의 비공개 상세 404, 응답 전체에 `email`·`authorId`·이메일 문자열 없음(SC-002·SC-004), 알 수 없는 카테고리 400
- [X] T023 [US1] `community-handlers.js`에 `questions` GET(목록·상세)을 구현하고 `site/api/questions.js`를 만든다
- [X] T024 [US1] `site/frontend/js/screens/community.js` 목록·상세를 실제 API로 바꾼다: 탭(전체/내 질문/답변 대기), 카테고리 select, 검색 300ms 지연, 더 보기, 빈 상태·오류·다시 시도, 상태 칩, `fmtDate`. `site/frontend/index.html` 목록 화면에 카테고리 select와 "답변 대기" 탭을 추가한다
- [X] T025 [US1] `site/frontend/js/mock.js`에서 `MOCK_QUESTIONS`를 지우고 `site/frontend/js/state.js`를 정리한다(`questions` 제거, `user`, `qList`, `qDetail` 상태 추가). `site/frontend/js/screens/admin.js`의 답변 대기 목업은 "커뮤니티 답변 대기 탭에서 답변" 안내로 바꾼다

## Phase 5: User Story 2 (계속) — 질문 작성·내 질문

- [X] T026 [US2] 테스트를 먼저 추가한다: 비로그인 401, 질문 등록 201, 같은 requestId 재요청 200 + 1개만 저장 + 카운터 그대로, 하루 11번째 429, 길이·카테고리 오류 400, `scope=mine`에 공개·비공개 모두
- [X] T027 [US2] `questions` POST와 `scope=mine`을 구현한다
- [X] T028 [US2] `site/frontend/index.html` 질문하기 폼을 고친다(제목 maxlength 100, 본문 2,000, 남은 글자 수, 공개/비공개 안내 문구 FR-010, 번역 안내 문구 삭제). `community.js`의 제출을 API로 바꾸고 `requestId`·`sessionStorage` 임시 저장·실패 시 유지

## Phase 6: User Story 3 — 직원·도우미 답변 (P1)

**Goal**: 지정된 답변자만 답변·수정. **Independent Test**: 핸들러 테스트 + quickstart 2절 5–6.

- [X] T029 [US3] 테스트를 먼저 추가한다: 비로그인 401·학생 403(SC-003), helper·staff 201과 `authorRole`, 질문 상태 answered, 같은 requestId 중복 없음, 남의 답변 수정 403, 역할 해제 후 수정 403, `scope=waiting`은 답변자만(학생 403)이고 비공개 포함, 답변자가 비공개 상세를 볼 수 있음
- [X] T030 [US3] `answers` POST·PATCH와 `scope=waiting`을 구현하고 `site/api/answers.js`를 만든다
- [X] T031 [US3] `community.js` 상세에 답변 입력칸(FR-019 안내 포함)·자기 답변 수정·"수정됨"·역할 배지를 추가한다
- [X] T032 [P] [US3] `site/scripts/qna-role.mjs`를 만든다: `<email> <student|helper|staff>`, `normalizeSchoolEmail` 검사, `AUTH_SECRET`으로 해시, `setRole`(없으면 행 생성), 결과 출력(이메일 원문은 저장하지 않음)

## Phase 7: User Story 4 — 해결됨·공개 전환·삭제·도움이 됐어요·탈퇴 (P2)

- [X] T033 [US4] 테스트를 먼저 추가한다: 질문자만 solved·isPublic 변경(남 403/404), 비공개 전환 즉시 목록에서 사라짐, 삭제 후 404, helpful PUT 두 번 = 1개, DELETE로 취소, 비로그인 401, 볼 수 없는 답변 404, 탈퇴: 비공개 질문 삭제·공개 질문 남고 `mine:false`·같은 이메일 재가입 시 새 계정(이전 질문 `mine:false`)·내 helpful 삭제·세션 무효
- [X] T034 [US4] `questions` PATCH·DELETE, `helpful` PUT·DELETE, `me` DELETE를 구현하고 `site/api/helpful.js`를 만든다
- [X] T035 [US4] `community.js` 상세에 해결됨/해결 취소, 공개·비공개 전환, 삭제(확인), 도움이 됐어요 토글을 실제 API로 연결한다
- [X] T036 [US4] `site/frontend/js/screens/my.js`에 로그인 상태(역할 배지), 로그아웃, 탈퇴(확인 대화상자)를 추가한다

## Phase 8: Polish

- [X] T037 새 화면 문구를 `site/frontend/js/i18n-zh.js` `ZH_UI`에 추가해 `i18n.test.mjs`를 통과시킨다(SC-006). 목업 전용으로 쓰던 `Z()` 문구 중 지운 것은 정리한다
- [X] T038 [P] `site/frontend/css/app.css`: 역할 배지, 코드 입력칸, 글자 수 표시, 360px 확인
- [X] T039 [P] `site/backend/test/community-store.test.mjs`: `COMMUNITY_DB_TEST=1`이고 `DATABASE_URL`이 로컬일 때만 실제 SQL로 핵심 흐름(가입·질문·답변·helpful·탈퇴)을 확인, 아니면 skip
- [X] T040 [P] `site/README.md`에 Gmail 앱 비밀번호 설정, `AUTH_SECRET`, `npm run qna:role`, 가짜 모드 로그인 방법을 추가한다
- [X] T041 `npm test` 전체 통과 확인, `npm run db:setup`(로컬)로 스키마 적용 확인
- [ ] T042 quickstart.md 2절 1–9 수동 확인(가짜 모드) — 브라우저 확인은 사용자와 함께

## Dependencies

- Phase 1 → Phase 2 → US2 로그인(Phase 3) → US1·US2 작성(Phase 4·5) → US3(Phase 6) → US4(Phase 7) → Polish
- T005→T006, T007→T008, T010·T011은 T008 이후, 각 스토리의 테스트 작업이 구현 작업보다 먼저
- 같은 파일(`community-handlers.js`, `community.js`, `index.html`)을 고치는 작업은 순서대로

## Parallel Examples

- Phase 2: T005+T007+T012 동시 작성 → T006+T008 동시 구현
- Phase 3: T017(api 파일)과 T019(api.js)는 다른 파일이라 병렬

## Implementation Strategy

- MVP: Phase 1–4 (로그인 + 공개 목록·상세) → Phase 5 (질문 작성) → Phase 6 (답변)까지가 사용 가능한 최소 단위. Phase 7은 그 위에 더한다.
- Gmail 계정이 없어도 전 과정을 가짜 모드(`npm run dev -- --fake`)와 `npm test`로 개발·검증할 수 있다.
