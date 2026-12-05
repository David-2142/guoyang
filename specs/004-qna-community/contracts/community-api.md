# Contract: 커뮤니티·로그인 API

기존 규칙을 따른다(`backend/lib/http.js`): JSON 본문, 응답 `Cache-Control: no-store`, 오류는 `{ "error": { "code", "message", ... } }`. `message`는 영어 기본 문구이고, 화면은 `code`로 사용자 언어 문구를 고른다.

**공통**
- 로그인 상태: 쿠키 `sid`(HttpOnly). 없거나 만료·삭제된 세션이면 비로그인으로 처리한다.
- 상태를 바꾸는 요청(POST·PATCH·PUT·DELETE)에 `Origin` 헤더가 있으면 요청 Host와 같아야 한다. 다르면 `403 bad_origin`.
- 로그인이 필요한데 없으면 `401 login_required`. 권한이 없으면 `403 forbidden`. 볼 수 없거나 없는 대상은 `404 not_found`.
- 필수 설정(`DATABASE_URL`, 인증 API는 추가로 `GMAIL_USER`·`GMAIL_APP_PASSWORD`·`AUTH_SECRET`)이 없으면 `503 server_misconfigured`. DB 오류는 `503 db_unavailable`.
- 본문 최대 크기 8,000자 → 넘으면 `413 too_large`.

## POST /api/auth-code — 인증 코드 메일 보내기 (회원가입·비밀번호 재설정에만)

요청 `{ "email": "s1234@kangnam.ac.kr", "lang": "ko" | "en" | "zh", "purpose": "signup" | "reset" }` (`purpose` 기본값 signup)

| 결과 | 응답 |
|---|---|
| 발송함 | `200 { "ok": true, "expiresInSec": 600, "resendAfterSec": 60 }` |
| 학교 이메일 아님·형식 오류 | `400 school_email_only` (코드 보내지 않음) |
| signup인데 이미 가입함 | `409 already_registered` (코드 보내지 않음) |
| reset인데 가입 안 함 | `404 not_registered` (코드 보내지 않음) |
| 1분 안에 다시 요청 | `429 resend_too_soon` + `retryAfterSec` |
| 1시간 5개 초과 | `429 too_many_codes` + `retryAfterSec` |
| 서버 하루 메일 한도 | `429 mail_limit` |
| 메일 발송 실패 | `503 mail_failed` (이번 요청은 제한에 세지 않음) |

- 메일 제목·본문은 `lang`으로 고르되 코드 숫자는 항상 같은 위치에 둔다. 메일에는 코드, 10분 유효, "요청하지 않았다면 무시하세요"만 담는다.
- 응답 어디에도 코드를 넣지 않는다(FR-005a).

## POST /api/auth-verify — 코드 확인 + 비밀번호 설정 (가입 또는 재설정) → 로그인

요청 `{ "email": "...", "code": "012345", "password": "..." }` (`code`는 숫자 6자리 문자열, 가입/재설정은 코드를 받을 때의 `purpose`로 정해짐)

| 결과 | 응답 |
|---|---|
| 성공 | `200 { "user": { "role": "student" \| "helper" \| "staff" } }` + `Set-Cookie: sid=…; HttpOnly; Secure; SameSite=Lax; Path=/api; Max-Age=2592000` |
| 틀림(남은 기회 있음) | `400 code_wrong` + `attemptsLeft` |
| 5번 틀림·만료·사용됨·없음 | `400 code_expired` (새 코드 필요) |
| 형식 오류 | `400 bad_request` |
| 비밀번호 규칙 위반(8–100자, 영문+숫자) | `400 weak_password` + `reason: short \| long \| weak` (코드 기회를 쓰지 않음) |
| 그새 이미 가입됨 / 재설정인데 계정 없음 | `409 already_registered` / `404 not_registered` |

- 가입이면 `users` 행을 만든다(운영자가 미리 역할만 만들어 둔 행이 있으면 그것에 비밀번호를 넣고 역할을 유지한다).
- 재설정이면 비밀번호를 바꾸고 그 계정의 모든 세션을 지운 뒤 새 세션을 준다.

## POST /api/login — 학교 이메일 + 비밀번호

요청 `{ "email": "...", "password": "..." }`

| 결과 | 응답 |
|---|---|
| 성공 | `200 { "user": { "role": … } }` + `Set-Cookie` (auth-verify와 같음) |
| 이메일 없음·비밀번호 틀림·형식 오류 | `401 invalid_login` (어느 쪽인지 알려주지 않음) |
| 5번 연속 틀림 / 잠긴 동안 | `429 login_locked` + `retryAfterSec` (15분) |

- 비밀번호는 scrypt(솔트 16바이트)로만 저장한다. 없는 계정도 같은 시간이 걸리게 한 번 계산한다.

## POST /api/logout

`200 { "ok": true }` + `Set-Cookie: sid=; Max-Age=0; Path=/api`. 세션 행을 지운다. 로그인이 없어도 200.

## GET /api/me

- 로그인: `200 { "user": { "role": "student" } }`
- 비로그인: `200 { "user": null }`

## DELETE /api/me — 탈퇴 (FR-005b)

요청 `{ "confirm": true }` → `200 { "ok": true }` + 쿠키 삭제. 비공개 질문과 그 답변, 내 "도움이 됐어요", 세션, 계정을 지우고 공개 질문·답변의 작성자를 비운다. 로그인 없으면 `401`.

## GET /api/questions — 목록

쿼리
- `scope`: `public`(기본) | `mine`(로그인 필요) | `waiting`(답변자만, 비공개 포함 답변 대기 질문)
- `cat`: 카테고리 한국어 이름(선택, 13개 중 하나가 아니면 `400`)
- `q`: 검색어 1–50자(선택, 제목·본문 부분 일치)
- `before`: 다음 페이지 커서(이전 응답의 `next`)

응답 `200`
```json
{
  "items": [
    { "id": 12, "title": "…", "category": "주거", "status": "waiting" | "answered" | "solved",
      "isPublic": true, "createdAt": "2026-12-05T09:00:00Z", "answerCount": 0, "mine": false }
  ],
  "next": "12" | null
}
```
- 한 번에 20개, 최신순(id 내림차순). `next`는 마지막 질문 id이고 `before=`로 넘긴다. `scope=public`에는 비공개 질문이 절대 들어가지 않는다(SC-002).

## GET /api/questions?id=12 — 상세

```json
{
  "question": { "id": 12, "title": "…", "body": "…", "category": "주거", "status": "answered",
    "isPublic": true, "createdAt": "…", "author": "student", "mine": true },
  "answers": [
    { "id": 5, "body": "…", "authorRole": "staff", "createdAt": "…", "edited": false,
      "helpfulCount": 3, "helpedByMe": false, "mine": false }
  ],
  "can": { "answer": false, "manage": true }
}
```
- 볼 수 없는 비공개 질문·삭제된 질문은 `404 not_found`.

## POST /api/questions — 질문 등록

요청 `{ "requestId": "uuid", "title": "…", "body": "…", "category": "주거", "isPublic": true }`

| 결과 | 응답 |
|---|---|
| 새로 저장 | `201 { "question": { …상세의 question… } }` |
| 같은 `requestId` 재요청 | `200` + 처음 저장한 질문(카운터 증가 없음) |
| 길이·카테고리·형식 오류 | `400 bad_request` + `field` |
| 하루 10개 초과 | `429 question_limit` + `resetsAt` |
| 비로그인 | `401 login_required` |

## PATCH /api/questions?id=12 — 해결됨·공개 전환

요청 `{ "solved": true }` 또는 `{ "isPublic": false }` (둘 다 가능). 질문자 본인만, 아니면 `403`/`404`. 응답 `200 { "question": … }`.

## DELETE /api/questions?id=12 — 삭제

질문자 본인만. `200 { "ok": true }`. 이후 그 id는 `404`.

## POST /api/answers — 답변 등록

요청 `{ "requestId": "uuid", "questionId": 12, "body": "…" }`

| 결과 | 응답 |
|---|---|
| 저장 | `201 { "answer": … }` (질문 상태가 `answered`가 됨, `solved`면 유지) |
| 같은 `requestId` | `200` + 기존 답변 |
| 답변자 아님 | `403 forbidden` (SC-003) |
| 비로그인 | `401 login_required` |
| 길이 오류 | `400 bad_request` |
| 질문 없음 | `404 not_found` |

## PATCH /api/answers?id=5 — 답변 수정

요청 `{ "body": "…" }`. 작성자 본인이고 현재도 답변자일 때만. 응답 `200 { "answer": … }`(`edited: true`).

## PUT / DELETE /api/helpful?answerId=5 — 도움이 됐어요

로그인 필요, 볼 수 있는 답변만. 응답 `200 { "helpfulCount": 4, "helpedByMe": true|false }`. 여러 번 PUT해도 1번만 센다.

## 개인정보 불변식 (자동 테스트, SC-004)

어떤 응답 JSON에도 다음 키나 값이 나타나지 않는다: `email`, `email_hash`, `emailHash`, `author_id`, `authorId`, `user_id`, `userId`, 요청에 쓴 이메일 주소 문자열.
