# Data Model: 공개 배포와 사진 가격 확인 완성도 높이기

**Feature**: [spec.md](spec.md) | **Date**: 2026-12-03 | DB: Neon PostgreSQL

## price_sources (가격 출처) — 2026-12-04 개정

| 컬럼 | 타입 | 내용 |
|------|------|------|
| id | text PK | `official`(한국소비자원 참가격), `local`(행정안전부 착한가격업소·기흥구) |
| title / title_en | text | 출처 이름 |
| url | text | 원문 링크 |
| as_of | text | 자료 기준일 (`2026-10`, `2026-09-30`) |
| note | text | 해석 시 주의점 |

## items (메뉴와 참고 가격) — 2026-12-04 개정

| 컬럼 | 타입 | 규칙 |
|------|------|------|
| id | text PK | 소문자·숫자·밑줄 (예: `kimchi_jjigae`) |
| name_en / name_ko | text NOT NULL | 비어 있지 않음 |
| category | text NOT NULL | `snack` · `korean` · `chinese` · `western` · `drink` |
| unit_en / unit_ko | text NOT NULL | 예: `1 bowl`/`1그릇`, `200 g`/`200g` |
| official | jsonb NULL | 참가격: `{ gyeonggi, seoul, regionMin, regionMax, regionCount }` (8개 메뉴만) |
| local_samples | jsonb NOT NULL | 착한가격업소: `[{ shop, dong, menu, price }]` |
| ref_min / ref_max | integer NOT NULL | 강남대 주변 참고 범위 = min/max(local 가격 ∪ {경기 평균}), `ref_max ≥ ref_min` |
| comparable | boolean NOT NULL | `official 있음` 또는 `local 3곳 이상` |
| retrieved_on | date NOT NULL | 수집일 (2026-12-04) |

규칙: official과 local_samples 중 하나는 반드시 있어야 한다(근거 없는 메뉴 금지).
초기 데이터: `site/db/items.json` (22개: 참가격 8개 + 착한가격업소 근거 14개), `npm run db:setup`이 upsert.

메뉴판 비교: `comparable`인 메뉴만, `price < ref_min × 0.9` → 낮음, `price > ref_max × 1.1` → 높음, 그 사이 → 범위 안.

## price_reports (학생 가격 제보)

| 컬럼 | 타입 | 규칙 |
|------|------|------|
| id | bigserial PK | |
| item_id | text NOT NULL FK → items.id | 지원 메뉴만 |
| price_krw | integer NOT NULL | 100 ≤ x ≤ 500,000 (CHECK) |
| shop_name | text NULL | 1–40자 (앞뒤 공백 제거, 빈 문자열은 NULL) |
| area | text NULL | 1–20자 |
| code_hash | text NOT NULL | 접속 코드 SHA-256 앞 16자 (비공개) |
| created_at | timestamptz NOT NULL DEFAULT now() | |

인덱스: `(item_id, created_at DESC)`.

제보 요약(메뉴별, 최근 90일):
- `count`: 건수
- `count ≥ 3`일 때만 `median`(percentile_cont 0.5, 원 단위 반올림), `min`, `max`

## usage (사용량 카운터)

| 컬럼 | 타입 | 규칙 |
|------|------|------|
| day | date | 한국 시간 기준 날짜 |
| scope | text | `code:<hash16>` 또는 `all` |
| kind | text | `recognize` · `report` |
| count | integer NOT NULL DEFAULT 0 | |
| PK | (day, scope, kind) | |

한도: recognize — code 50, all 300 / report — code 30.

## API 응답 객체 (요약)

- **Item**: `{ id, nameEn, nameKo, category, unitEn, unitKo, refMin, refMax, comparable, official|null, local: [{shop, dong, menu, price}], retrievedOn, reports: { count, median?, min?, max? } }`
- **Sources** (`/api/items` 최상위 `sources`): `{ official: {title, titleEn, url, asOf, note}, local: {...} }`
- **RecognitionResult** (001과 같은 다섯 종류):
  - `{ kind: "single", candidates: [{ itemId, confidence }] }` (1–3개, 신뢰도 내림차순)
  - `{ kind: "menu", lines: [{ textKo, nameEn, itemId|null, priceKrw|null, unitMatches }] }`
  - `{ kind: "unsupported", dishNameEn|null }` · `{ kind: "not_food" }` · `{ kind: "unreadable" }`
- **Usage**: `{ used, limit, resetsAt }` (resetsAt = 다음 한국 시간 자정, ISO 8601)
- **Error**: `{ error: { code, message } }` — code: `bad_request`, `too_large`, `invalid_code`,
  `limit_code`, `limit_global`, `upstream_error`, `upstream_timeout`, `server_misconfigured`, `db_unavailable`
