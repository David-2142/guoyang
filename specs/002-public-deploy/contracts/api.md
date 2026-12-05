# Contract: 서버 API (`/api/*`)

모든 응답은 `application/json; charset=utf-8`. 오류는 `{ "error": { "code": "...", "message": "..." } }`.
`message`는 사용자에게 보여줄 수 있는 문장이며 비밀값·스택을 담지 않는다.

## GET /api/health

200 `{ "ok": true, "db": true|false, "openai": true|false, "codes": <설정된 코드 수> }` — 설정 확인용(값은 노출 안 함).

## GET /api/items

200 `{ "items": [Item, ...], "sources": { "official": Source, "local": Source }, "brands": { <brandId>: Brand } }` — Item·Source 형식은
data-model.md. 메뉴 순서는 category, name_en. 헤더 `Cache-Control: public, s-maxage=30`.
503 `db_unavailable`.

- Item에 `brand: [{ brand, menu, size|null, price }]`가 추가됐다(프랜차이즈 표준가격). 이 배열이 비어 있지 않은 메뉴는
  `comparable: false`이며, 참고 범위(refMin–refMax)에는 브랜드 가격도 들어간다.
- Brand: `{ nameKo, nameEn, kind: "cafe"|"chicken", url, sourceType, asOf, note }` — url은 브랜드 공식 메뉴(출처).

## POST /api/recognize

- 헤더: `X-Access-Code: <코드>`, `Content-Type: application/json`
- 본문: `{ "image": "<base64 JPEG, data URL 접두어 없이>" }`
- 처리 순서: 코드 확인 → 입력 검증 → 사용량 증가(코드 → 전체) → 메뉴 목록 조회 → OpenAI 호출(15초) → 응답 정리

| 상태 | code | 경우 |
|------|------|------|
| 200 | — | `{ "result": RecognitionResult, "usage": Usage }` |
| 400 | bad_request | 본문 JSON 아님, image 없음/문자열 아님/base64 아님 |
| 401 | invalid_code | 코드 없음 또는 목록에 없음 (OpenAI 호출 없음) |
| 413 | too_large | image 길이 > 2,800,000 |
| 429 | limit_code / limit_global | 하루 한도 초과, `resetsAt` 포함 |
| 502 | upstream_error | OpenAI 오류 응답 또는 형식이 맞지 않는 응답 |
| 503 | server_misconfigured / db_unavailable | 키·코드 미설정, DB 오류 |
| 504 | upstream_timeout | OpenAI 15초 초과 |

OpenAI 요청: `POST https://api.openai.com/v1/chat/completions`, model `gpt-4.1-mini`, temperature 0,
`response_format: json_schema (strict)` — 스키마와 지시문은 001 contracts/openai-recognition.md와 같고,
최상위에 `brand: string|null`이 추가됐다. 지시문은 브랜드 목록을 주고 로고·상호가 **보일 때만** 고르게 한다.

RecognitionResult의 `single`·`menu`에는 `brand`(브랜드 id 또는 null)가 붙는다. 목록에 없는 값은 서버가 null로 바꾼다.

프랜차이즈 메뉴 판정(화면): 브랜드를 알아보면 그 브랜드 정가와의 차액("정가와 같아요 / ₩300 높아요"),
알아보지 못하면 비교하지 않고 브랜드별 표준가격 목록만 보여준다.

## POST /api/reports

- 헤더: `X-Access-Code`
- 본문: `{ "itemId": "tteokbokki", "priceKrw": 5000, "shopName": "선택", "area": "선택" }`

| 상태 | code | 경우 |
|------|------|------|
| 201 | — | `{ "ok": true, "reports": { count, median?, min?, max? }, "usage": Usage }` |
| 400 | bad_request | itemId 없음/미지원, 금액이 정수 아님·범위 밖, 문자열 길이 초과 |
| 401 | invalid_code | |
| 429 | limit_code | 코드당 하루 30건 초과 |
| 503 | db_unavailable / server_misconfigured | |

## 405

정의되지 않은 메서드는 405 `{ error: { code: "method_not_allowed" } }`.
