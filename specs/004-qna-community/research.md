# Research: Q&A 커뮤니티 실제 구현

**Feature**: [spec.md](spec.md) | **Date**: 2026-12-05

기존 구조(조사한 파일): `site/api/*.js`(Vercel 함수, 파일 하나 = 경로 하나), `site/backend/lib/handlers.js`(의존성 주입형 핸들러), `site/backend/lib/http.js`(`json`·`fail`·`readJson`), `site/backend/lib/access.js`(KST 날짜·`usage` 표 카운터), `site/backend/lib/db.js`(Neon HTTP 드라이버 / 로컬 `pg`), `site/backend/test/fakes.mjs`(SQL 문자열을 맞춰 응답하는 가짜 DB), `site/scripts/dev.mjs`(로컬 서버와 경로 표), `site/scripts/deploy.mjs`(환경변수 등록).

## R1. 메일 발송: Gmail SMTP + nodemailer

- **Decision**: 앱 전용 구글 계정의 앱 비밀번호로 `smtp.gmail.com:465`(TLS)에 접속해 보낸다. 라이브러리는 `nodemailer` 하나를 추가한다. 발송은 `backend/lib/mailer.js`의 `sendCode({ to, code, lang })` 인터페이스 뒤에 두고, 테스트·로컬 가짜 모드는 가짜 발송기를 주입한다.
- **Rationale**: 사용자가 Gmail 계정으로 정했다(Clarifications). SMTP 프로토콜(TLS 협상, AUTH LOGIN, 줄 끝 처리, 오류 코드)을 직접 구현하는 것은 범위 대비 위험이 크다. nodemailer는 의존성이 없고 오래 관리된 패키지다.
- **Alternatives considered**: Gmail API(OAuth 동의 화면·토큰 갱신이 필요해 더 복잡), 직접 SMTP 구현(위험), Brevo/Resend(사용자가 Gmail 선택, Resend는 도메인 필요).
- **위험**: Vercel 서버리스에서 바깥 SMTP 연결은 허용되지만 콜드 스타트 + TLS로 1–3초 걸릴 수 있다. 함수 `maxDuration` 30초 안이다. 구글이 의심스러운 로그인으로 막으면 발송 실패 → FR-005a대로 "잠시 후 다시 시도"와 503을 돌려준다.
- **한도**: 무료 Gmail 하루 약 500통. 서버 전체 하루 인증 메일 300통을 상한으로 둔다(`usage` 표 `scope='all', kind='mail'`).

## R2. 이메일 저장: 원문 대신 HMAC

- **Decision**: 사용자 표는 이메일 원문을 저장하지 않고 `email_hash = HMAC-SHA256(AUTH_SECRET, 정규화한 이메일)`만 저장한다. 메일은 요청을 처리하는 순간에만 원문 주소로 보낸다.
- **Rationale**: FR-021·SC-004(이메일 비노출)를 저장 단계부터 보장한다. DB가 유출돼도 이메일 목록이 드러나지 않는다. 같은 이메일 → 같은 해시라 로그인 조회와 운영자 역할 지정이 가능하다.
- **Alternatives considered**: 원문 저장(유출 위험), 단순 SHA-256(학교 도메인이 고정이라 학번 목록으로 쉽게 역추적 가능 → 비밀키가 들어간 HMAC 사용).
- **주의**: `AUTH_SECRET`을 바꾸면 기존 계정을 찾지 못한다. README에 "바꾸지 말 것"을 적는다.

## R3. 이메일 정규화와 도메인 검사

- **Decision**: 앞뒤 공백 제거 → 소문자 → 정규식 `^[a-z0-9._%+-]{1,64}@kangnam\.ac\.kr$`와 전체 일치. 길이 254자 이하.
- **Rationale**: 끝까지 고정한 정규식이라 `kangnam.ac.kr.evil.com`, `kangnam-ac.kr`, `a@b@kangnam.ac.kr`가 모두 거절된다(SC-005). 순수 함수라 단위 테스트가 쉽다.

## R4. 인증 코드

- **Decision**: `crypto.randomInt(0, 1_000_000)`로 6자리(앞자리 0 포함). DB에는 `code_hash = HMAC-SHA256(AUTH_SECRET, email_hash + ':' + code)`만 저장. 비교는 `timingSafeEqual`. 행마다 `expires_at`(10분), `attempts`(최대 5), `used_at`.
- **발송 제한**: 같은 `email_hash`로 최근 1분 안에 만든 코드가 있으면 429, 최근 1시간에 5개 이상이면 429. 발송 실패 시 그 코드 행을 지워 제한에 세지 않는다(FR-005a).
- **검증**: 그 이메일의 가장 최근 미사용·미만료 코드 1개만 본다. 틀리면 `attempts + 1`(조건부 UPDATE로 원자적), 5번째에 무효. 맞으면 `used_at` 설정(조건부 UPDATE, 동시 요청 중 하나만 성공).
- **Alternatives considered**: 매직 링크(메일 앱에서 열면 다른 브라우저에서 로그인돼 혼란), 코드 원문 저장(유출 시 즉시 악용).

## R5. 로그인 상태: HttpOnly 쿠키 + DB 세션

- **Decision**: 로그인 성공 시 32바이트 무작위 토큰을 만들어 `Set-Cookie: sid=<token>; HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=2592000`. DB에는 `token_hash = SHA-256(token)`과 `expires_at`(30일)을 저장한다. 로그아웃·탈퇴 시 행 삭제.
- **CSRF**: `SameSite=Lax`로 다른 사이트의 POST에 쿠키가 실리지 않는다. 추가로 상태를 바꾸는 요청(POST/PATCH/PUT/DELETE)은 `Origin` 헤더가 있으면 요청 Host와 같아야 한다.
- **Rationale**: 토큰을 JS가 읽지 못해(HttpOnly) XSS로 탈취되지 않는다. 서버에서 세션을 지우면 즉시 로그아웃된다(FR-004).
- **Alternatives considered**: localStorage + Authorization 헤더(XSS에 노출), JWT(서버에서 즉시 무효화 어려움).
- **로컬 개발**: 브라우저는 `http://localhost`에서도 `Secure` 쿠키를 받는다(Chrome·Firefox·Edge). 문제가 되면 dev.mjs에서만 `Secure`를 뺀다.

## R6. API 모양: 기존처럼 파일 하나에 경로 하나, id는 쿼리 문자열

- **Decision**: `api/auth-code.js`, `api/auth-verify.js`, `api/logout.js`, `api/me.js`(GET·DELETE), `api/questions.js`(GET 목록/상세, POST, PATCH, DELETE), `api/answers.js`(POST, PATCH), `api/helpful.js`(PUT, DELETE). 대상 id는 `?id=`로 받는다.
- **Rationale**: 기존 `api/*.js` 패턴과 `dev.mjs` 경로 표(`'METHOD /path'`)를 그대로 쓸 수 있다. 동적 경로 파일(`[id].js`)이나 rewrite가 필요 없다.
- **Alternatives considered**: REST 동적 경로(`/api/questions/12/answers`) — Vercel 파일 구조와 dev.mjs 라우터를 바꿔야 해서 기각.

## R7. 저장소 인터페이스와 테스트

- **Decision**: `backend/lib/community-store.js`에 `createPgStore(sql)`(매개변수화된 쿼리만)를 두고, 핸들러는 `store` 메서드만 부른다. 핸들러 테스트는 `backend/test/fakes.mjs`의 `createMemoryStore()`(배열 기반, 같은 메서드)를 주입한다. 권한·표시 규칙(`canView`, `canAnswer`, `publicView`)은 `backend/lib/community-rules.js`의 순수 함수로 두고 단위 테스트한다.
- **SQL 확인**: `createPgStore`는 로컬 PostgreSQL(`npm run db:local`)이 있을 때만 도는 통합 테스트(`COMMUNITY_DB_TEST=1`)로 확인한다. 기본 `npm test`는 네트워크·DB 없이 돈다(원칙 II).
- **Rationale**: 기존 `fakes.mjs`의 "SQL 문자열 맞추기" 방식은 조건이 많은 커뮤니티 쿼리에 맞지 않는다. 헌장 원칙 IV(데이터 소스를 인터페이스 뒤에)와도 맞는다.

## R8. Neon HTTP 드라이버와 원자성

- **Decision**: 여러 단계가 필요한 작업은 한 SQL 문(CTE)으로 처리한다. 예: 탈퇴 = `WITH dq AS (DELETE FROM questions WHERE author_id=$1 AND NOT is_public) DELETE FROM users WHERE id=$1`. 나머지 정리는 외래키 규칙(`ON DELETE CASCADE / SET NULL`)이 맡는다.
- **Rationale**: Neon HTTP 드라이버는 호출마다 별도 요청이라 여러 호출을 묶는 트랜잭션이 불편하다. 한 문장은 원자적이다.

## R9. 중복 저장 방지(FR-025)와 하루 질문 제한(FR-008)

- **Decision**: 클라이언트가 작성 화면을 열 때 `requestId`(UUID)를 만들고 등록 요청에 넣는다. `questions(author_id, request_id)`에 UNIQUE를 두고 `ON CONFLICT DO NOTHING` 후 기존 행을 돌려준다. 답변도 같은 방식. 하루 10개 제한은 기존 `usage` 표(`scope='user:<id>'`, `kind='question'`)와 `incrementUsage`를 재사용하며, 중복 요청은 카운터를 올리기 전에 먼저 걸러낸다.
- **Alternatives considered**: 서버에서 제목·본문이 같으면 중복으로 보기(정상적인 재질문을 막음).

## R10. 목록·검색

- **Decision**: 공개 목록은 `id DESC`(생성 순서와 같음)로 20개씩, 커서(`before=<마지막 id>`)로 다음 페이지. 시각 커서는 PostgreSQL 마이크로초가 JS에서 잘려 행을 건너뛸 수 있어 쓰지 않는다. 검색은 제목·본문 `ILIKE '%'||$q||'%'`(`%`·`_`·`\` 이스케이프), 검색어 1–50자. 상태 필터 "답변 대기"는 답변자 전용.
- **Rationale**: 1차 규모(질문 수백 개)에서는 전문 검색 색인 없이 충분하다(SC-007·SC-008). 한국어·중국어·영어가 섞여 형태소 분석기보다 부분 일치가 예측 가능하다.

## R11. 답변자 지정

- **Decision**: `scripts/qna-role.mjs <email> <student|helper|staff>`(npm `qna:role`). 이메일을 R3로 정규화·검사하고 HMAC을 계산해 `users.role`을 바꾼다. 아직 가입 전인 이메일이면 역할이 정해진 사용자 행을 미리 만든다(첫 로그인 때 그대로 연결).
- **Rationale**: 1차에는 운영 화면이 없다(FR-018). 원문 이메일을 DB에 남기지 않고도 지정할 수 있다.

## R12. 화면

- **Decision**: `frontend/js/screens/community.js`와 `auth.js`를 실제 API로 바꾼다. `frontend/js/api.js`(fetch 공통: JSON, `credentials: 'same-origin'`, 오류 코드 → 사용자 언어 문구)를 새로 둔다. `mock.js`의 `MOCK_QUESTIONS`는 지운다(알림 `MOCK_NOTIFS`는 유지). 새 화면 문구는 `T(ko, en)` + `ZH_UI`로 넣어 기존 i18n 누락 검사 테스트가 잡게 한다.
- **작성 중 내용 보존**: 질문 작성 폼 내용은 `sessionStorage`에 임시 저장해 로그인 만료·재로그인 뒤 복원한다(Edge Case).
- **로그인 화면**: 이메일 입력 → 코드 입력 2단계. 코드 입력칸은 `inputmode="numeric" autocomplete="one-time-code"`.

## R13. 환경변수

- 새 서버 변수: `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `AUTH_SECRET`(32바이트 이상 무작위). `.env.example`과 `deploy.mjs`의 `SERVER_VARS`에 추가한다. 셋 중 하나라도 없으면 인증 API는 503 `server_misconfigured`를 돌려주고, 코드를 화면에 보여주는 대체 동작은 하지 않는다(FR-005a). 로컬 `dev.mjs --fake`에서만 콘솔 발송기를 쓴다.
