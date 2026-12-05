# Data Model: 사진으로 한국 현장 시세 확인

**Feature**: [spec.md](spec.md) | **Date**: 2026-11-30

모든 모델은 순수 Dart 불변 클래스다(헌장 IV). 저장소는 앱 자산(시세), 보안 저장소(API 키),
환경설정(통화)뿐이며 조회 기록은 저장하지 않는다(FR-019).

## MenuItem (품목)

| 필드 | 타입 | 규칙 |
|------|------|------|
| id | String | 소문자 스네이크 케이스, 고유 (예: `gimbap`) |
| nameEn | String | 비어 있으면 안 됨 |
| nameKo | String | 비어 있으면 안 됨 |
| category | String | `snack`(분식), `korean`(한식), `chicken`, `drink` 중 하나 |
| unitEn | String | 시세 단위 (예: `1 roll`, `1 serving`, `1 cup`, `1 whole chicken`) |

## PriceRange (시세)

| 필드 | 타입 | 규칙 |
|------|------|------|
| itemId | String | MenuItem.id를 참조, 품목당 1개 |
| minKrw | int | > 0 |
| maxKrw | int | ≥ minKrw |
| source | String | 목업: `Web search–based estimate` |
| collectedOn | DateTime(날짜) | 기준 시점 |
| region | String | 목업: `Nationwide` |

파생 규칙:
- `isStale(now)`: `now - collectedOn > 183일`이면 true → 오래된 정보 경고(FR-013).

## PriceComparison (가격 비교 결과)

값: `below` / `within` / `above` / `unitMismatch` / `noPrice` / `noData`

규칙 (FR-011, FR-006a):
- 시세 없음 → `noData`
- 읽은 가격 없음 → `noPrice`
- 단위 불일치 → `unitMismatch`
- `price < minKrw` → `below`, `minKrw ≤ price ≤ maxKrw` → `within`, `price > maxKrw` → `above`

## RecognitionResult (인식 결과)

여러 형태 중 하나(sealed class):

| 형태 | 내용 | 화면 동작 |
|------|------|-----------|
| SingleItem | candidates: List<Candidate> (1–3개, 신뢰도 내림차순) | 신뢰도 ≥ 0.7인 첫 후보는 바로 시세 표시, 아니면 "불확실" + 후보 선택(FR-004) |
| MenuBoard | lines: List<MenuLine> | 목록 + 행별 시세·비교(FR-006, FR-006a) |
| UnsupportedFood | dishNameEn: String | "시세 정보 없음"(FR-012) |
| NotFood | — | "지원하지 않는 품목"(FR-023) |
| Unreadable | — | 다시 찍기 안내(FR-017) |

- **Candidate**: `itemId`(지원 목록 ID), `confidence`(0.0–1.0)
- **MenuLine**: `textKo`(메뉴판 표기), `nameEn`, `itemId`(nullable, 목록에 없으면 null),
  `priceKrw`(nullable), `unitMatches`(bool)

## RecognitionFailure (인식 실패)

`noApiKey` / `invalidApiKey` / `network` / `timeout`(15초) / `serviceError` / `badResponse`
→ 모두 안내 문구 + 재시도(FR-018). 가짜 결과로 대체하지 않는다.

## ExchangeRates (환율)

| 필드 | 타입 | 규칙 |
|------|------|------|
| ratesFromKrw | Map<Currency, double> | 1 KRW당 외화 |
| updatedAt | DateTime | 기준 시점 |

- **Currency**: `usd`, `cny`, `jpy`, `eur`
- 기본 통화: 기기 locale의 통화가 4개 중 하나면 그것, 아니면 `usd`(FR-009)
- 환산 표시 반올림: USD·EUR·CNY 소수 2자리, JPY 정수

## 상태 흐름 (조회 화면)

```text
idle → picking → processing → (success: result | failure: error)
failure --재시도--> processing
success(SingleItem, 불확실) --후보 선택/검색--> success(SingleItem, 확정)
success --"Wrong item?" → 검색 선택--> success(SingleItem, 확정)
```
