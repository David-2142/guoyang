-- 유학생 도우미 · 사진 가격 확인 DB 스키마 (Neon PostgreSQL)
-- 재실행해도 안전하다 (IF NOT EXISTS). data-model.md 와 같다.

CREATE TABLE IF NOT EXISTS price_sources (
  id      text PRIMARY KEY,
  title   text NOT NULL,
  title_en text NOT NULL,
  url     text NOT NULL,
  as_of   text NOT NULL,
  note    text NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id            text PRIMARY KEY CHECK (id ~ '^[a-z0-9_]+$'),
  name_en       text NOT NULL CHECK (length(trim(name_en)) > 0),
  name_ko       text NOT NULL CHECK (length(trim(name_ko)) > 0),
  category      text NOT NULL CHECK (category IN ('snack', 'korean', 'chinese', 'western', 'drink')),
  unit_en       text NOT NULL,
  unit_ko       text NOT NULL,
  ref_min       integer NOT NULL CHECK (ref_min > 0),
  ref_max       integer NOT NULL,
  comparable    boolean NOT NULL,
  official      jsonb,
  local_samples jsonb NOT NULL DEFAULT '[]'::jsonb,
  retrieved_on  date NOT NULL,
  CHECK (ref_max >= ref_min)
);

-- 프랜차이즈 표준가격: 브랜드별 공식 메뉴 가격의 출처 (가격 자체는 items.brand_prices)
CREATE TABLE IF NOT EXISTS brands (
  id          text PRIMARY KEY CHECK (id ~ '^[a-z0-9_]+$'),
  name_ko     text NOT NULL,
  name_en     text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('cafe', 'chicken')),
  price_type  text NOT NULL CHECK (price_type IN ('list', 'recommended')),  -- 정가 / 권장소비자가
  url         text NOT NULL,
  source_type text NOT NULL,
  as_of       text NOT NULL,
  note        text NOT NULL DEFAULT ''
);

-- [{ brand, menu, size, price }] — 기존 DB에도 안전하게 추가된다
ALTER TABLE items ADD COLUMN IF NOT EXISTS brand_prices jsonb NOT NULL DEFAULT '[]'::jsonb;
-- 프랜차이즈 메뉴(커피·치킨 등): 브랜드마다 가격이 달라 참고 범위로 높음/낮음을 판정하지 않는다
ALTER TABLE items ADD COLUMN IF NOT EXISTS franchise boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS price_reports (
  id         bigserial PRIMARY KEY,
  item_id    text NOT NULL REFERENCES items (id),
  price_krw  integer NOT NULL CHECK (price_krw BETWEEN 100 AND 500000),
  shop_name  text CHECK (shop_name IS NULL OR length(shop_name) BETWEEN 1 AND 40),
  area       text CHECK (area IS NULL OR length(area) BETWEEN 1 AND 20),
  code_hash  text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS price_reports_item_time ON price_reports (item_id, created_at DESC);

CREATE TABLE IF NOT EXISTS usage (
  day   date NOT NULL,
  scope text NOT NULL,
  kind  text NOT NULL CHECK (kind IN ('recognize', 'report')),
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (day, scope, kind)
);

-- ===== 생활 가이드 콘텐츠 =====
-- 원본은 db/app_data.json, db/slang_words.json 이고 db:setup 이 그대로 반영한다 (lib/app-content.js).
-- 웹앱은 GET /api/content 로 이 테이블들을 읽는다 (lib/app-content.js loadAppContent).

-- 가이드·연락처의 근거 자료. 메뉴 가격 출처(price_sources)와 별개
CREATE TABLE IF NOT EXISTS info_sources (
  id            text PRIMARY KEY,
  title         text NOT NULL,
  title_en      text NOT NULL,
  url           text NOT NULL,
  source_type   text NOT NULL,
  researched_on date NOT NULL
);

CREATE TABLE IF NOT EXISTS guide_categories (
  name_ko    text PRIMARY KEY,
  name_en    text NOT NULL,
  sort_order integer NOT NULL
);

CREATE TABLE IF NOT EXISTS guides (
  id             text PRIMARY KEY CHECK (id ~ '^[a-z0-9_]+[.][a-z0-9_]+$'),
  category       text NOT NULL REFERENCES guide_categories (name_ko),
  title_ko       text NOT NULL,
  title_en       text NOT NULL,
  action_ko      text NOT NULL,
  action_en      text NOT NULL,
  show_phrase_ko text NOT NULL,
  show_phrase_en text NOT NULL,
  source_ids     text[] NOT NULL DEFAULT '{}',
  scope          text NOT NULL CHECK (scope IN ('south_korea', 'kangnam_yongin')),
  reviewed_on    date NOT NULL,
  sort_order     integer NOT NULL
);
-- 선택 항목: 준비물·단계 목록 (prep_ko/prep_en/steps_ko/steps_en, 각각 문자열 배열). 없으면 {}.
ALTER TABLE guides ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 기관 연락처와 캠퍼스 장소. foreign_language_support 가 NULL 이면 미확인 (지원 안 함이 아니다).
-- 일부 항목에만 있는 값(주소·운영시간·이메일 등)은 details 에 원래 키 그대로 둔다.
CREATE TABLE IF NOT EXISTS contacts (
  id                       text PRIMARY KEY CHECK (id ~ '^(contact|place)[.][a-z0-9_]+$'),
  name_ko                  text NOT NULL,
  name_en                  text NOT NULL,
  phone                    text,
  foreign_language_support text,
  source_ids               text[] NOT NULL DEFAULT '{}',
  reviewed_on              date NOT NULL,
  details                  jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order               integer NOT NULL
);

-- 동네 가게 메뉴가 표본. needs_business_confirmation 은 관리자 검수 전이라 현재가로 보여주지 않는다.
CREATE TABLE IF NOT EXISTS price_samples (
  id                text PRIMARY KEY,
  business_ko       text NOT NULL,
  address_ko        text NOT NULL,
  menu_ko           text NOT NULL,
  menu_en           text NOT NULL,
  amount_krw        integer NOT NULL CHECK (amount_krw > 0),
  source_ids        text[] NOT NULL DEFAULT '{}',
  source_data_as_of date NOT NULL,
  status            text NOT NULL
);

-- 같은 뜻의 검색어 묶음 (예: 외국인등록증 / Residence Card / ARC)
CREATE TABLE IF NOT EXISTS search_terms (
  group_no integer PRIMARY KEY,
  terms    text[] NOT NULL CHECK (cardinality(terms) > 0)
);

-- 아직 수집하지 못한 현장 조사 계획
CREATE TABLE IF NOT EXISTS fieldwork (
  id                   integer PRIMARY KEY,
  target               text NOT NULL,
  fields_ko            text NOT NULL,
  collection_method_ko text NOT NULL,
  status               text NOT NULL
);

-- 신조어 카드
CREATE TABLE IF NOT EXISTS slang_words (
  word       text PRIMARY KEY,
  full_form  text,
  meaning_ko text NOT NULL,
  meaning_en text NOT NULL,
  example_ko text,
  example_en text,
  tip_ko     text,
  tip_en     text,
  sort_order integer NOT NULL
);

-- 중국어(简体中文): 원본은 db/translations_zh.json. guides·contacts 의 중국어는 details 에(title_zh, …, zh_reviewed),
-- 카테고리·신조어는 아래 칼럼에 둔다. NULL 이면 번역 없음 → 화면은 한국어로 대체한다.
ALTER TABLE guide_categories ADD COLUMN IF NOT EXISTS name_zh text;
ALTER TABLE slang_words
  ADD COLUMN IF NOT EXISTS meaning_zh text,
  ADD COLUMN IF NOT EXISTS example_zh text,
  ADD COLUMN IF NOT EXISTS tip_zh text,
  ADD COLUMN IF NOT EXISTS zh_reviewed boolean NOT NULL DEFAULT false;

-- ===== Q&A 커뮤니티 (specs/004-qna-community/data-model.md) =====
-- 이메일 원문은 저장하지 않는다: email_hash = HMAC-SHA256(AUTH_SECRET, 정규화한 이메일).
-- 인증 코드와 세션 토큰도 해시로만 저장한다.

ALTER TABLE usage DROP CONSTRAINT IF EXISTS usage_kind_check;
-- board_post / board_comment: 자유게시판 하루 글·댓글 수 (specs/005). 값을 더할 때는 이 줄을 고친다 (두 번째 DROP/ADD 를 덧붙이면 재실행이 깨진다)
ALTER TABLE usage ADD CONSTRAINT usage_kind_check CHECK (kind IN ('recognize', 'report', 'question', 'mail', 'board_post', 'board_comment'));

CREATE TABLE IF NOT EXISTS users (
  id            bigserial PRIMARY KEY,
  email_hash    text NOT NULL UNIQUE,
  role          text NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'helper', 'staff', 'admin')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS auth_codes (
  id         bigserial PRIMARY KEY,
  email_hash text NOT NULL,
  code_hash  text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  attempts   smallint NOT NULL DEFAULT 0,
  used_at    timestamptz
);
CREATE INDEX IF NOT EXISTS auth_codes_email_time ON auth_codes (email_hash, created_at DESC);

-- 회원가입 + 비밀번호 로그인: 메일 코드는 가입(signup)과 비밀번호 재설정(reset)에만 쓴다
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_logins smallint NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until timestamptz;
ALTER TABLE auth_codes ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'signup';
ALTER TABLE auth_codes DROP CONSTRAINT IF EXISTS auth_codes_purpose_check;
ALTER TABLE auth_codes ADD CONSTRAINT auth_codes_purpose_check CHECK (purpose IN ('signup', 'reset'));

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS questions (
  id         bigserial PRIMARY KEY,
  author_id  bigint REFERENCES users (id) ON DELETE SET NULL,
  request_id uuid NOT NULL,
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  category   text NOT NULL REFERENCES guide_categories (name_ko),
  is_public  boolean NOT NULL,
  solved     boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (author_id, request_id)
);
CREATE INDEX IF NOT EXISTS questions_public_time ON questions (is_public, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS questions_author ON questions (author_id);

CREATE TABLE IF NOT EXISTS answers (
  id          bigserial PRIMARY KEY,
  question_id bigint NOT NULL REFERENCES questions (id) ON DELETE CASCADE,
  author_id   bigint REFERENCES users (id) ON DELETE SET NULL,
  author_role text NOT NULL CHECK (author_role IN ('helper', 'staff', 'admin')),
  request_id  uuid NOT NULL,
  body        text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 3000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  edited_at   timestamptz,
  UNIQUE (author_id, request_id)
);
CREATE INDEX IF NOT EXISTS answers_question ON answers (question_id, created_at);

CREATE TABLE IF NOT EXISTS helpful (
  answer_id  bigint NOT NULL REFERENCES answers (id) ON DELETE CASCADE,
  user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (answer_id, user_id)
);

-- 관리자(admin) 역할 (specs/007): 직원(staff)의 모든 권한 + 직원·관리자 역할 지정. 이미 만든 DB 는 제약을 바꿔 끼운다
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('student', 'helper', 'staff', 'admin'));
ALTER TABLE answers DROP CONSTRAINT IF EXISTS answers_author_role_check;
ALTER TABLE answers ADD CONSTRAINT answers_author_role_check CHECK (author_role IN ('helper', 'staff', 'admin'));

-- ===== 자유게시판 (specs/005-free-board/plan.md) =====
-- 로그인한 학생끼리 글·댓글·좋아요·신고. 작성자는 화면에 '유학생'으로만 보인다.
-- hidden_at 이 있으면 작성자와 운영자(helper/staff)만 본다. hidden_by: reports(신고 누적 자동) | staff
-- 기존 테이블은 건드리지 않는다 (재실행 안전: IF NOT EXISTS)

CREATE TABLE IF NOT EXISTS board_posts (
  id         bigserial PRIMARY KEY,
  author_id  bigint REFERENCES users (id) ON DELETE SET NULL,
  request_id uuid NOT NULL,
  category   text NOT NULL CHECK (category IN ('info', 'market', 'meetup', 'life', 'etc')),
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 3000),
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at  timestamptz,
  hidden_at  timestamptz,
  hidden_by  text CHECK (hidden_by IN ('reports', 'staff')),
  UNIQUE (author_id, request_id)
);
CREATE INDEX IF NOT EXISTS board_posts_author ON board_posts (author_id);
CREATE INDEX IF NOT EXISTS board_posts_cat ON board_posts (category, id DESC);

CREATE TABLE IF NOT EXISTS board_comments (
  id         bigserial PRIMARY KEY,
  post_id    bigint NOT NULL REFERENCES board_posts (id) ON DELETE CASCADE,
  parent_comment_id bigint,
  author_id  bigint REFERENCES users (id) ON DELETE SET NULL,
  request_id uuid NOT NULL,
  body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  edited_at  timestamptz,
  hidden_at  timestamptz,
  hidden_by  text CHECK (hidden_by IN ('reports', 'staff')),
  deleted_at timestamptz,
  UNIQUE (author_id, request_id)
);
CREATE INDEX IF NOT EXISTS board_comments_post ON board_comments (post_id, id);
ALTER TABLE board_comments ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE board_comments ADD COLUMN IF NOT EXISTS parent_comment_id bigint;
CREATE UNIQUE INDEX IF NOT EXISTS board_comments_post_id_unique ON board_comments (post_id, id);
ALTER TABLE board_comments DROP CONSTRAINT IF EXISTS board_comments_parent_fk;
ALTER TABLE board_comments ADD CONSTRAINT board_comments_parent_fk
  FOREIGN KEY (post_id, parent_comment_id) REFERENCES board_comments (post_id, id) ON DELETE CASCADE;
ALTER TABLE board_comments DROP CONSTRAINT IF EXISTS board_comments_parent_not_self;
ALTER TABLE board_comments ADD CONSTRAINT board_comments_parent_not_self
  CHECK (parent_comment_id IS NULL OR parent_comment_id <> id);
CREATE INDEX IF NOT EXISTS board_comments_parent ON board_comments (post_id, parent_comment_id, id) WHERE parent_comment_id IS NOT NULL;

-- 댓글 작성자 익명 번호 (글마다 유학생1, 유학생2 …). 그 글에 처음 댓글을 달 때 정해져 계속 간다:
-- 댓글을 지우거나 탈퇴해도 다른 사람 번호가 밀리지 않는다. 탈퇴하면 user_id 만 NULL (번호는 남아 재사용되지 않음)
CREATE TABLE IF NOT EXISTS board_post_aliases (
  post_id  bigint NOT NULL REFERENCES board_posts (id) ON DELETE CASCADE,
  user_id  bigint REFERENCES users (id) ON DELETE SET NULL,
  alias_no integer NOT NULL CHECK (alias_no >= 1),
  UNIQUE (post_id, alias_no),
  UNIQUE (post_id, user_id)
);
-- author_no: 0 = 글쓴이, n = 유학생n. 댓글 행에도 저장해 탈퇴 뒤(author_id NULL)에도 같은 이름으로 보인다
ALTER TABLE board_comments ADD COLUMN IF NOT EXISTS author_no integer CHECK (author_no >= 0);
-- 이미 있던 댓글 채우기 (재실행 안전: 번호가 없는 글/행만)
INSERT INTO board_post_aliases (post_id, user_id, alias_no)
SELECT s.post_id, s.author_id, row_number() OVER (PARTITION BY s.post_id ORDER BY s.first_id)
FROM (
  SELECT c.post_id, c.author_id, min(c.id) AS first_id
  FROM board_comments c JOIN board_posts p ON p.id = c.post_id
  WHERE c.author_id IS NOT NULL AND c.author_id IS DISTINCT FROM p.author_id
  GROUP BY c.post_id, c.author_id
) s
WHERE NOT EXISTS (SELECT 1 FROM board_post_aliases a WHERE a.post_id = s.post_id)
ON CONFLICT DO NOTHING;
UPDATE board_comments c SET author_no = 0
  FROM board_posts p WHERE p.id = c.post_id AND c.author_no IS NULL AND c.author_id IS NOT NULL AND c.author_id = p.author_id;
UPDATE board_comments c SET author_no = a.alias_no
  FROM board_post_aliases a WHERE a.post_id = c.post_id AND a.user_id = c.author_id AND c.author_no IS NULL;

CREATE TABLE IF NOT EXISTS board_likes (
  post_id    bigint NOT NULL REFERENCES board_posts (id) ON DELETE CASCADE,
  user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

-- comment_id 가 NULL 이면 글 자체에 대한 신고. 같은 사람은 한 대상에 한 번만
CREATE TABLE IF NOT EXISTS board_reports (
  id         bigserial PRIMARY KEY,
  post_id    bigint NOT NULL REFERENCES board_posts (id) ON DELETE CASCADE,
  comment_id bigint REFERENCES board_comments (id) ON DELETE CASCADE,
  user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  reason     text NOT NULL CHECK (reason IN ('spam', 'abuse', 'personal', 'illegal', 'other')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS board_reports_post_once ON board_reports (post_id, user_id) WHERE comment_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS board_reports_comment_once ON board_reports (comment_id, user_id) WHERE comment_id IS NOT NULL;

-- ===== 관리자: 학생 도우미 신청 (specs/007-admin) =====
-- 학생이 My 화면에서 신청하고, 직원(staff)이 관리자 화면에서 승인(→ users.role = helper) 또는 거절한다.
-- 이메일은 여기에도 저장하지 않는다. 한 사람은 대기 중 신청을 하나만 가질 수 있다. 신청 취소 = 대기 행 삭제
CREATE TABLE IF NOT EXISTS helper_applications (
  id         bigserial PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  languages  text NOT NULL CHECK (char_length(languages) BETWEEN 1 AND 100),
  intro      text NOT NULL CHECK (char_length(intro) BETWEEN 1 AND 500),
  status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by bigint REFERENCES users (id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS helper_applications_one_pending ON helper_applications (user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS helper_applications_status ON helper_applications (status, id DESC);

-- ===== 관리자: 화면에서 고친 가이드 (specs/007-admin, lib/guide-edits.js) =====
-- guides 테이블은 db:setup 이 app_data.json 과 똑같이 맞추므로, 화면 편집은 여기에 따로 둔다 (db:setup 은 손대지 않음).
-- 원본 id: 바꾼 내용(guide) 또는 삭제 표시(deleted). custom.* id: 새로 추가한 가이드. 행을 지우면 원본으로 돌아간다
CREATE TABLE IF NOT EXISTS guide_edits (
  id         text PRIMARY KEY CHECK (char_length(id) BETWEEN 1 AND 100),
  deleted    boolean NOT NULL DEFAULT false,
  guide      jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by bigint REFERENCES users (id) ON DELETE SET NULL,
  CHECK (deleted OR guide IS NOT NULL)
);

-- 문서 단위 값 (schema_version, researched_on, publication_rules_ko, review_submission_schema 등)
CREATE TABLE IF NOT EXISTS app_meta (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);
