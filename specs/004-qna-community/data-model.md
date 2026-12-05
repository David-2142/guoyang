# Data Model: Q&A 커뮤니티

**Feature**: [spec.md](spec.md) | 저장소: Neon PostgreSQL (`site/backend/db/schema.sql`에 추가)

모든 시각은 `timestamptz`. 하루 단위 제한은 한국 시간(KST) 날짜 기준(`access.js`의 `kstDay`).

## users — 계정

| 열 | 형식 | 규칙 |
|---|---|---|
| id | bigserial PK | |
| email_hash | text UNIQUE NOT NULL | HMAC-SHA256(AUTH_SECRET, 정규화한 이메일), hex 64자. 이메일 원문은 저장하지 않는다 |
| role | text NOT NULL DEFAULT 'student' | `student` \| `helper` \| `staff` (CHECK) |
| created_at | timestamptz NOT NULL DEFAULT now() | |
| last_login_at | timestamptz | 첫 로그인 전(운영자가 역할만 먼저 지정)에는 NULL |

- 답변자 = `role IN ('helper','staff')`. 역할 변경은 `npm run qna:role`로만(FR-018).
- 탈퇴: 한 문장 `WITH dq AS (DELETE FROM questions WHERE author_id=$1 AND NOT is_public) DELETE FROM users WHERE id=$1`. 나머지는 아래 외래키 규칙으로 정리된다(FR-005b).

## auth_codes — 인증 코드 요청

| 열 | 형식 | 규칙 |
|---|---|---|
| id | bigserial PK | |
| email_hash | text NOT NULL | INDEX (email_hash, created_at DESC) |
| code_hash | text NOT NULL | HMAC-SHA256(AUTH_SECRET, email_hash + ':' + code) |
| created_at | timestamptz NOT NULL DEFAULT now() | 발송 제한 계산(1분 1개, 1시간 5개) |
| expires_at | timestamptz NOT NULL | created_at + 10분 |
| attempts | smallint NOT NULL DEFAULT 0 | 0–5. 5가 되면 무효 |
| used_at | timestamptz | 성공 시 설정. 설정된 코드는 다시 쓸 수 없다 |

- 유효 = `used_at IS NULL AND attempts < 5 AND expires_at > now()`, 그중 가장 최근 1개만 검증 대상.
- 정리: 코드 요청 처리 때 `created_at < now() - interval '1 day'` 행을 지운다.

## sessions — 로그인 상태

| 열 | 형식 | 규칙 |
|---|---|---|
| token_hash | text PK | SHA-256(쿠키 토큰) hex |
| user_id | bigint NOT NULL REFERENCES users ON DELETE CASCADE | |
| created_at | timestamptz NOT NULL DEFAULT now() | |
| expires_at | timestamptz NOT NULL | created_at + 30일 (연장하지 않음) |

- 로그아웃 = 그 행 삭제. 만료된 행은 로그인 성공 때 그 사용자 것부터 정리.

## questions — 질문

| 열 | 형식 | 규칙 |
|---|---|---|
| id | bigserial PK | |
| author_id | bigint REFERENCES users ON DELETE SET NULL | 탈퇴 후 NULL(공개 질문만 남음) |
| request_id | uuid NOT NULL | 중복 등록 방지. UNIQUE (author_id, request_id) |
| title | text NOT NULL | 공백 제거 후 1–100자 |
| body | text NOT NULL | 공백 제거 후 1–2,000자 |
| category | text NOT NULL REFERENCES guide_categories(name_ko) | 가이드 카테고리 13개 중 하나 |
| is_public | boolean NOT NULL | |
| solved | boolean NOT NULL DEFAULT false | 질문자만 바꿈 |
| created_at | timestamptz NOT NULL DEFAULT now() | INDEX (is_public, created_at DESC, id DESC) |

- **상태(계산 값)**: `solved` → `solved`(해결됨); 아니고 답변 ≥ 1 → `answered`(답변 완료); 아니면 `waiting`(답변 대기). 저장하지 않고 조회 때 계산한다(FR-012).
- **삭제**: 질문자가 지우면 행을 실제로 삭제한다(답변·도움이 됐어요는 CASCADE). 화면·응답 어디에도 남지 않는다(FR-013).
- 본문 수정은 1차 범위 밖(spec Assumptions).

## answers — 답변

| 열 | 형식 | 규칙 |
|---|---|---|
| id | bigserial PK | |
| question_id | bigint NOT NULL REFERENCES questions ON DELETE CASCADE | INDEX |
| author_id | bigint REFERENCES users ON DELETE SET NULL | 탈퇴 후 NULL |
| author_role | text NOT NULL | 작성 당시 `helper` \| `staff`. 탈퇴·역할 해제 뒤에도 표시 유지 |
| request_id | uuid NOT NULL | UNIQUE (author_id, request_id) |
| body | text NOT NULL | 공백 제거 후 1–3,000자 |
| created_at | timestamptz NOT NULL DEFAULT now() | |
| edited_at | timestamptz | 수정 시 설정 → "수정됨" 표시 |

- 등록: 현재 `role IN ('helper','staff')`인 사용자만(FR-015). 수정: 작성자 본인이고 **현재도** 답변자일 때만(FR-017, Edge Case).

## helpful — 도움이 됐어요

| 열 | 형식 | 규칙 |
|---|---|---|
| answer_id | bigint REFERENCES answers ON DELETE CASCADE | PK (answer_id, user_id) |
| user_id | bigint REFERENCES users ON DELETE CASCADE | |
| created_at | timestamptz NOT NULL DEFAULT now() | |

- 누르기 = `INSERT … ON CONFLICT DO NOTHING`, 취소 = DELETE. 숫자는 `COUNT(*)`(FR-020).
- 공개 질문의 답변, 또는 볼 수 있는 질문(본인·답변자)의 답변에만 누를 수 있다.

## usage — 기존 표 재사용

- `kind` CHECK에 `'question'`, `'mail'`을 추가한다.
  - `scope='user:<id>', kind='question'`: 하루 질문 10개(FR-008).
  - `scope='all', kind='mail'`: 하루 인증 메일 300통(Gmail 한도 보호, research R1).

## 보기 권한 규칙 (`community-rules.js`, 순수 함수)

| 대상 | 비로그인 | 학생(남의 글) | 질문자 본인 | 답변자(helper·staff) |
|---|---|---|---|---|
| 공개 질문·답변 보기 | ✅ | ✅ | ✅ | ✅ |
| 비공개 질문·답변 보기 | ❌ | ❌ | ✅ | ✅ |
| 질문 등록 | ❌ | ✅ | ✅ | ✅ |
| 해결됨·공개 전환·삭제 | ❌ | ❌ | ✅ | ❌(본인 글이 아니면) |
| 답변 등록 | ❌ | ❌ | ❌(학생이면) | ✅ |
| 답변 수정 | ❌ | ❌ | ❌ | 본인 답변만 |
| 도움이 됐어요 | ❌ | 볼 수 있는 답변 | 볼 수 있는 답변 | 볼 수 있는 답변 |

- 볼 수 없는 질문은 존재 여부를 숨기기 위해 없는 질문과 같은 404를 돌려준다.

## 응답에 담는 작성자 정보 (FR-021)

- 질문: `author: "student"`(항상), `mine: true|false`(요청한 사람 기준). `author_id`, 이메일, 해시는 어떤 응답에도 넣지 않는다.
- 답변: `authorRole: "staff"|"helper"`, `mine`, `helpfulCount`, `helpedByMe`, `edited`.
