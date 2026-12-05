# Contract: 시세 자산 파일과 환율 응답

## `assets/data/prices.json`

```json
{
  "source": "Web search–based estimate",
  "collectedOn": "2026-11-30",
  "region": "Nationwide",
  "items": [
    {
      "id": "gimbap",
      "nameEn": "Gimbap (seaweed rice roll)",
      "nameKo": "김밥",
      "category": "snack",
      "unitEn": "1 roll",
      "minKrw": 3000,
      "maxKrw": 5000
    }
  ]
}
```

규칙: `id` 고유, 품목 8–12개, `0 < minKrw ≤ maxKrw`. 위반 시 로딩 단계에서 예외(테스트로 검증).

## 환율: `GET https://open.er-api.com/v6/latest/KRW`

앱이 사용하는 필드만:

```json
{
  "result": "success",
  "time_last_update_utc": "Sun, 30 Nov 2026 00:02:31 +0000",
  "rates": { "USD": 0.00068, "CNY": 0.0049, "JPY": 0.105, "EUR": 0.00064 }
}
```

- `result != "success"` 또는 필요한 통화 누락 → 환율 없음(원화만 표시).
- 시간 제한 10초.
