# Contract: `GET /api/content` 변경 (하위 호환 추가만)

기존 필드는 이름·타입·의미가 모두 그대로다. 중국어 필드는 **번역이 있을 때만** 응답에 나타난다. 프런트엔드는 필드가 없으면 한국어로 대체한다.

## 추가 필드

```text
categories[]:  name_zh?            string | null

guides[]:      title_zh?           string
               action_zh?          string
               show_phrase_zh?     string      // 빈칸 이름은 중국어, 예: [日期]
               prep_zh?            string[]    // 길이 = prep_ko
               steps_zh?           string[]    // 길이 = steps_ko
               zh_reviewed?        boolean     // 중국어 필드가 하나라도 있으면 항상 포함

contacts[]:    name_zh?, service_zh?, hours_zh?, hours_as_listed_zh?,
               location_detail_zh?, detail_zh?, foreign_language_support_zh?   string
               zh_reviewed?        boolean

slang_words[]: meaning_zh          string | null
               example_zh          string | null
               tip_zh              string | null
               zh_reviewed         boolean
```

## 예시 (일부)

```json
{
  "categories": [{ "name_ko": "체류", "name_en": "Residence", "name_zh": "居留" }],
  "guides": [{
    "id": "stay.arc_first", "category": "체류",
    "title_ko": "외국인등록 처음 신청", "title_en": "…", "title_zh": "…",
    "action_ko": "…", "action_en": "…", "action_zh": "…",
    "show_phrase_ko": "…", "show_phrase_en": "…", "show_phrase_zh": "…",
    "zh_reviewed": false, "source_ids": ["…"], "scope": "south_korea", "reviewed_on": "2026-11-30"
  }]
}
```

`id` 값과 본문은 예시다.

## 바뀌지 않는 것

- 엔드포인트, 메서드, 인증 방식, 캐시 정책, 오류 형식
- 한국어·영어 필드 (FR-016)
- 가격 확인 API(`/api/items`, `/api/recognize`, `/api/reports`)는 이 기능에서 바꾸지 않는다
