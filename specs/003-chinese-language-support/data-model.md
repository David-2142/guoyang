# Data Model: 중국어(简体中文) 표시 언어 추가

**Feature**: [spec.md](spec.md) | **Research**: [research.md](research.md)

## 1. 표시 언어 (클라이언트 상태)

| 필드 | 값 | 규칙 |
|------|----|------|
| `S.lang` | `'ko' \| 'en' \| 'zh'` | 앱 시작 시 `initialLang(localStorage.lang, navigator.languages)`로 정한다 |
| `localStorage['lang']` | `'ko' \| 'en' \| 'zh'` | 사용자가 직접 고를 때만 쓴다. 이 세 값이 아니면 무시한다 |
| `S.showOriginal` | `boolean` | 中文 모드에서 "한국어 원문 보기"를 누르면 true가 된다. 화면을 옮기면 false로 돌아간다 |

결정 순서(R5): 저장된 값(유효할 때) → 브라우저 언어 중 `zh*`가 있으면 `zh` → `ko`.
`<html lang>` 값은 `ko`, `en`, `zh-CN`이다.

## 2. 중국어 번역 파일 `site/backend/db/translations_zh.json`

원본 콘텐츠(`app_data.json`, `slang_words.json`)는 바꾸지 않는다. 중국어 번역만 원본 id에 맞춰 붙인다. 정확한 형식은 [contracts/translations-zh-file.md](contracts/translations-zh-file.md)에 있다.

```text
{
  version: 1,
  categories: { <카테고리 한국어 이름>: <중국어 이름> },
  guides:     { <guide id>:  { title, action, show_phrase, prep?, steps?, reviewed } },
  contacts:   { <contact id>: { name?, service?, hours?, hours_as_listed?, location_detail?, detail?, foreign_language_support?, reviewed } },
  slang:      { <word>: { meaning, example?, tip?, reviewed } }
}
```

### 검증 규칙 (`appContentFromSeed`가 실패로 처리)

| 규칙 | 근거 |
|------|------|
| 원본에 없는 id, 카테고리, 단어를 참조하면 실패 | 오타 번역이 조용히 사라지지 않게 |
| 문자열 필드는 공백이 아닌 문자열이어야 함 | FR-006: 빈칸 금지 |
| `prep`, `steps` 길이가 원본 `_ko` 목록 길이와 같아야 함 | 단계 순서 보존 |
| `show_phrase` 빈칸 이름을 `PH_ZH`로 되돌린 목록이 원본 `show_phrase_ko` 빈칸 목록과 같아야 함 | R7, FR-008 |
| 각 필드의 숫자열 집합이 원본 한국어 필드와 같아야 함 | R8, FR-014, SC-005 |
| 원본에 없는 URL이 들어 있으면 실패 | R8 |
| `reviewed`는 boolean(없으면 false). `reviewed: true`이면 가이드의 `title`, `action`이 있어야 함 | FR-012 |
| 번역 파일이 없으면 중국어 없이 정상 동작 | FR-016 |

번역하지 않는 필드: `phone`, `alternate_phone`, `email`, `postal_code`, `address_ko`, `source_ids`, URL, `id`. 이 필드는 번역 파일에 쓸 수 없다(쓰면 실패).

## 3. DB 변경 (`site/backend/db/schema.sql`, 다시 실행해도 안전)

| 테이블 | 변경 | 비고 |
|--------|------|------|
| `guides` | 없음 | `details`에 `title_zh`, `action_zh`, `show_phrase_zh`, `prep_zh`, `steps_zh`, `zh_reviewed`를 넣는다 |
| `contacts` | 없음 | `details`에 `name_zh`, `service_zh`, `hours_zh`, `hours_as_listed_zh`, `location_detail_zh`, `detail_zh`, `foreign_language_support_zh`, `zh_reviewed`를 넣는다 |
| `guide_categories` | `ADD COLUMN IF NOT EXISTS name_zh text` | NULL이면 한국어 이름으로 대체 |
| `slang_words` | `ADD COLUMN IF NOT EXISTS meaning_zh text, example_zh text, tip_zh text, zh_reviewed boolean NOT NULL DEFAULT false` | |

`app-content.js`의 `TABLES` 칼럼 정의와 `loadAppContent` SELECT에 위 칼럼을 추가한다. `syncAppContent`는 지금처럼 seed와 DB를 정확히 일치시킨다. 번역을 지우면 DB에서도 지워진다.

## 4. 용어집 `site/backend/db/glossary_zh.json`

| 필드 | 타입 | 의미 |
|------|------|------|
| `ko` | string | 한국어 용어(원문에서 찾을 문자열) |
| `zh` | string | 반드시 써야 하는 중국어 표기 |
| `keep_original` | boolean | true면 번역하지 않고 원문 표기를 그대로 둔다(예: `1345`, `HiKorea`) |
| `note` | string? | 검수자용 메모 |

처음에 반드시 넣을 항목(FR-011): 외국인등록증, 체류자격, 체류기간 연장, 출입국·외국인청, 하이코리아, 1345, 건강보험, 본인인증, 재학증명서. 정확한 중국어 표기는 구현의 첫 작업에서 정하고 검수자가 확인한다.

## 5. 화면 문구 사전 `site/frontend/js/i18n-zh.js`

```text
export const ZH_UI = { '<한국어 문구>': '<中文>' , ... }
```

- 키는 `T(ko, en)`의 첫 인자, `data-en` 요소의 한국어 텍스트, `data-en-ph` 요소의 한국어 placeholder다.
- 상수 표(`cards.js` 선택지, `CARD_INFO`, `QUICK_PLACES`, 카드 선택지 등)의 한국어 값도 키로 쓴다.
- 운영자 화면(`screens/admin.js`)의 문구는 대상이 아니다. 누락 검사에서도 뺀다.

## 6. 화면에 보이는 상태

| 조건 (中文 모드) | 표시 |
|------------------|------|
| 항목의 중국어 번역이 있고 `zh_reviewed: true` | 중국어 + 원문 우선 안내 |
| 항목의 중국어 번역이 있고 `zh_reviewed: false` | 중국어 + "检查前译文"(검수 전 번역) 표시 + 원문 우선 안내 |
| 일부 필드만 번역 없음 | 그 필드만 한국어(`lang="ko"`) + "번역 준비 중" 안내 한 번 |
| `S.showOriginal` | 그 화면의 모든 콘텐츠 필드를 한국어 원문으로 표시 |
| 직원에게 보여주는 문장 | 항상 한국어. 아래에 중국어 뜻풀이 |
