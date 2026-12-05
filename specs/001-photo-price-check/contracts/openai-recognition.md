# Contract: OpenAI 인식 요청/응답

## 요청

`POST https://api.openai.com/v1/chat/completions`

- 헤더: `Authorization: Bearer <사용자 입력 키>`, `Content-Type: application/json`
- 시간 제한: 15초
- 본문 요점:
  - `model`: 설정값 (기본 `gpt-4.1-mini`)
  - `messages[0]` (system): 한국 음식 인식 지시 + 지원 품목 목록(`id: nameEn / nameKo / unitEn`)
  - `messages[1]` (user): `image_url` = `data:image/jpeg;base64,<EXIF 제거된 JPEG>`
  - `response_format`: `{ "type": "json_schema", "json_schema": { "name": "recognition", "strict": true, "schema": <아래> } }`
  - `temperature`: 0

## 응답 스키마 (`choices[0].message.content`를 JSON으로 파싱)

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["kind", "candidates", "dishNameEn", "menuLines"],
  "properties": {
    "kind": { "enum": ["single", "menu", "unsupported_food", "not_food", "unreadable"] },
    "candidates": {
      "type": "array",
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["itemId", "confidence"],
        "properties": { "itemId": { "type": "string" }, "confidence": { "type": "number" } }
      }
    },
    "dishNameEn": { "type": ["string", "null"] },
    "menuLines": {
      "type": "array",
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["textKo", "nameEn", "itemId", "priceKrw", "unitMatches"],
        "properties": {
          "textKo": { "type": "string" },
          "nameEn": { "type": "string" },
          "itemId": { "type": ["string", "null"] },
          "priceKrw": { "type": ["integer", "null"] },
          "unitMatches": { "type": "boolean" }
        }
      }
    }
  }
}
```

## 앱 측 검증 (파서 책임)

- 지원 목록에 없는 `itemId`는 버린다(candidates) 또는 null로 바꾼다(menuLines).
- `kind = single`인데 유효 후보가 없고 `dishNameEn`이 있으면 → UnsupportedFood.
- candidates는 신뢰도 내림차순, 최대 3개로 자른다. confidence는 0–1로 제한한다.
- `priceKrw ≤ 0`은 null로 취급한다.
- JSON 파싱 실패, 필수 필드 누락 → `badResponse` 실패.

## HTTP 오류 대응

| 상태 | 실패 유형 |
|------|-----------|
| 401 | invalidApiKey |
| 429, 5xx, 기타 | serviceError |
| 시간 초과 | timeout |
| 소켓·연결 오류 | network |
