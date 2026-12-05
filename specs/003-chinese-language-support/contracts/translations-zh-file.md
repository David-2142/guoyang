# Contract: 중국어 번역 파일 `site/backend/db/translations_zh.json`

`npm run db:setup`이 `app_data.json`, `slang_words.json`과 함께 이 파일을 읽는다. 검증에 실패하면 DB를 바꾸지 않고 종료하며, 오류 메시지 `app_data: zh <위치>: <이유>`를 남긴다.

## 형식

```json
{
  "version": 1,
  "categories": {
    "체류": "居留"
  },
  "guides": {
    "<guide id>": {
      "title": "首次申请外国人登录证",
      "action": "…",
      "show_phrase": "我想办理外国人登录。[日期]预约了。",
      "prep": ["…"],
      "steps": ["…"],
      "reviewed": false
    }
  },
  "contacts": {
    "<contact id>": {
      "name": "…",
      "service": "…",
      "hours": "…",
      "hours_as_listed": "…",
      "location_detail": "…",
      "detail": "…",
      "foreign_language_support": "…",
      "reviewed": false
    }
  },
  "slang": {
    "<word>": { "meaning": "…", "example": "…", "tip": "…", "reviewed": false }
  }
}
```

위 예시의 중국어 문장은 형식을 보이기 위한 것이다. 실제 표기는 용어집을 따른다.

## 필드 규칙

| 위치 | 필수 | 원본 대응 |
|------|------|-----------|
| `categories.<ko>` | 선택 | `category_labels_en`의 키 |
| `guides.<id>.title` / `action` / `show_phrase` | 선택(`reviewed: true`이면 `title`, `action` 필수) | `title_ko` / `action_ko` / `show_phrase_ko` |
| `guides.<id>.prep` / `steps` | 원본에 `_ko` 목록이 있을 때만 쓸 수 있음. 길이가 같아야 함 | `prep_ko` / `steps_ko` |
| `contacts.<id>.<field>` | 원본에 `<field>_ko` 또는 `<field>`(한국어)가 있을 때만 쓸 수 있음 | `name_ko`, `service_ko`, `hours`, `hours_as_listed`, `location_detail`, `detail_ko`, `foreign_language_support` |
| `slang.<word>.meaning` / `example` / `tip` | 선택 | `ko` / `ex` / `tip` |
| `*.reviewed` | 선택, 기본 false | — |

전화번호, 이메일, 우편번호, 주소, URL, 출처 id는 쓸 수 없다. 이 키가 있으면 실패한다.

## 검증 (모두 실패 처리)

1. 원본에 없는 id, 카테고리, 단어, 필드를 참조함
2. 문자열이 비었거나 공백뿐임
3. `prep`/`steps` 길이가 원본과 다름
4. `show_phrase` 빈칸 이름(`PH_ZH`로 되돌린 값)의 목록·개수가 `show_phrase_ko`와 다름
5. 필드별 숫자열(`\d[\d-]{2,}`) 집합이 원본 한국어 필드와 다름
6. 원본에 없는 `http(s)://` 주소가 있음
7. `reviewed: true`인데 가이드의 `title` 또는 `action`이 없음

용어집 일관성(`glossary_zh.json`)은 seed 검증이 아니라 `npm test`로 검사한다. 용어집이 바뀌어도 배포가 막히지 않게 하되, 병합 전 게이트에서는 확인하기 위해서다.
