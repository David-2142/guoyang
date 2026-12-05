---

description: "Task list for 001-photo-price-check"
---

# Tasks: 사진으로 한국 현장 시세 확인

**Input**: Design documents from `/specs/001-photo-price-check/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: 헌장 원칙 II에 따라 UI가 아닌 핵심 로직의 단위 테스트는 필수다. 위젯 테스트는 핵심
흐름에만 둔다.

**Organization**: 사용자 스토리별로 묶었다. 모든 경로는 저장소 루트 기준이며 Flutter 앱은 `app/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 병렬 가능(다른 파일, 미완료 작업 의존 없음)
- **[Story]**: US1, US2, US3

---

## Phase 1: Setup

- [X] T001 Flutter 프로젝트 생성: `flutter create --org com.mockup --project-name price_lens --platforms android,ios app`
- [X] T002 `app/pubspec.yaml`에 의존성 추가: http, image_picker, image, flutter_secure_storage, shared_preferences, flutter_localizations(sdk), intl; `flutter: generate: true`; 자산 `assets/data/prices.json` 등록
- [X] T003 [P] `app/l10n.yaml`(arb-dir: lib/l10n, template-arb-file: app_en.arb, output-localization-file: app_localizations.dart, synthetic-package 미사용)과 빈 `app/lib/l10n/app_en.arb` 생성
- [X] T004 [P] `app/analysis_options.yaml`에 flutter_lints 포함 + `prefer_const_constructors`, `always_declare_return_types` 활성화
- [X] T005 [P] `app/android/gradle.properties`에 `android.overridePathCheck=true` 추가(research R9); `app/android/app/src/main/AndroidManifest.xml`에 INTERNET·CAMERA 권한, `app/ios/Runner/Info.plist`에 NSCameraUsageDescription·NSPhotoLibraryUsageDescription 추가; minSdk 24
- [X] T006 [P] 저장소 루트 `.gitignore`에 Flutter 빌드 산출물과 `*.env`, `secrets*` 추가

---

## Phase 2: Foundational (모든 스토리의 선행 조건)

- [X] T007 [P] `app/lib/domain/menu_item.dart`: MenuItem(id, nameEn, nameKo, category ∈ {snack, korean, chicken, drink}, unitEn), 이름 비어 있으면 ArgumentError
- [X] T008 [P] `app/lib/domain/price_range.dart`: PriceRange(itemId, minKrw > 0, maxKrw ≥ minKrw, source, collectedOn, region) + `isStale(now)`(183일 초과)
- [X] T009 [P] `app/lib/domain/currency.dart`: Currency enum(usd, cny, jpy, eur) + `defaultFor(countryCode)`(US→usd, CN→cny, JP→jpy, 유로존 국가→eur, 그 외 usd) + 표시 포맷(USD·EUR·CNY 소수 2자리, JPY 정수)
- [X] T010 [P] `app/lib/domain/exchange_rates.dart`: ExchangeRates(ratesFromKrw, updatedAt) + `convert(krw, currency)`
- [X] T011 [P] `app/lib/domain/price_comparison.dart`: compare(range?, priceKrw?, unitMatches) → below/within/above/unitMismatch/noPrice/noData (data-model 규칙 그대로)
- [X] T012 [P] `app/lib/domain/recognition.dart`: sealed RecognitionResult(SingleItem, MenuBoard, UnsupportedFood, NotFood, Unreadable), Candidate, MenuLine, RecognitionFailure(noApiKey, invalidApiKey, network, timeout, serviceError, badResponse), `kConfidenceThreshold = 0.7`
- [X] T013 웹 검색으로 대표 메뉴 10개 가격 범위를 모아 `app/assets/data/prices.json` 작성(contracts/price-data.md 형식, source "Web search–based estimate", collectedOn 2026-11-30, region "Nationwide")
- [X] T014 `app/lib/data/price_repository.dart`: 자산 JSON 로딩·검증(id 고유, 품목 8–12개, 0 < min ≤ max, 위반 시 FormatException), `itemById`, `rangeFor`, `search(query)`(영어·한국어 부분 일치, 대소문자 무시)
- [X] T015 [P] `app/lib/data/settings_store.dart`: 인터페이스 + 구현(API 키 = flutter_secure_storage, 통화 = shared_preferences)
- [X] T016 [P] `app/lib/data/exchange_rate_service.dart`: 인터페이스 + open.er-api 구현(10초 제한, 실패 시 null, 메모리 캐시)
- [X] T017 [P] `app/lib/data/image_preparer.dart`: 디코드 → 긴 변 1280px 축소 → EXIF 비우기 → JPEG 85 인코딩(순수 함수 + 파일 읽기 래퍼)
- [X] T018 `app/lib/l10n/app_en.arb`에 전체 화면 문구 작성(contracts/ui-screens.md 기준)
- [X] T019 `app/lib/app.dart`, `app/lib/main.dart`: MaterialApp(locale en 고정, Material 3 테마, AppLocalizations), 의존성 생성 후 HomeScreen 주입
- [X] T020 [P] 단위 테스트 `app/test/domain/domain_test.dart`: PriceRange 검증·isStale, 비교 6가지 경우, Currency 기본값·포맷, ExchangeRates 환산
- [X] T021 [P] 단위 테스트 `app/test/data/price_repository_test.dart`: 실제 자산 로딩 성공, 잘못된 JSON(중복 id, min > max) 거부, 검색
- [X] T022 [P] 단위 테스트 `app/test/data/image_preparer_test.dart`: GPS EXIF가 있는 이미지 → 결과에 EXIF 없음, 긴 변 ≤ 1280
- [X] T023 [P] 단위 테스트 `app/test/data/exchange_rate_service_test.dart`: MockClient로 성공·실패·통화 누락

**Checkpoint**: 모델·데이터 계층 완료, `flutter test` 통과

---

## Phase 3: User Story 1 - 사진을 찍어 시세 범위 보기 (P1) 🎯 MVP

**Goal**: 음식 사진 1장 → 품목명 + 시세 범위 + 환산 + 출처, 불확실/정보 없음/미지원/실패 처리
**Independent Test**: 김밥 사진으로 이름·KRW 범위·환산·출처·수집일·Nationwide 표시 확인

- [X] T024 [P] [US1] `app/lib/data/recognition_service.dart`: `abstract class RecognitionService { Future<RecognitionResult> recognize(Uint8List jpeg); }` + `RecognitionException(RecognitionFailure)`
- [X] T025 [P] [US1] `app/lib/data/recognition_parser.dart`: contracts/openai-recognition.md의 "앱 측 검증" 규칙 구현(지원 목록에 없는 id 제거, 최대 3개, 0–1 제한, priceKrw ≤ 0 → null, 파싱 실패 → badResponse)
- [X] T026 [US1] `app/lib/data/openai_recognition_service.dart`: 요청 본문(system 프롬프트에 지원 품목 목록, data URL 이미지, json_schema strict, temperature 0), 15초 제한, HTTP 상태 → 실패 유형 대응
- [X] T027 [P] [US1] 단위 테스트 `app/test/data/recognition_parser_test.dart`: single/menu/unsupported/not_food/unreadable, 잘못된 id, 깨진 JSON
- [X] T028 [P] [US1] 단위 테스트 `app/test/data/openai_recognition_service_test.dart`: MockClient로 요청 헤더·본문 확인, 401/429/500/시간 초과/소켓 오류 대응, 키 없음
- [X] T029 [US1] `app/lib/ui/lookup_controller.dart`: ChangeNotifier, 상태(idle/processing/success/failure), `lookup(bytes)`, `retry()`, `selectItem(id)`, 환율 로드
- [X] T030 [US1] 단위 테스트 `app/test/ui/lookup_controller_test.dart`: 가짜 서비스로 성공·실패·재시도·후보 선택·환율 실패 시 KRW만
- [X] T031 [P] [US1] `app/lib/ui/widgets/price_card.dart`: 이름(영어 + 한국어), 범위, 환산 + 환율 시점, 출처·수집일·Nationwide, 오래된 정보 경고
- [X] T032 [US1] `app/lib/ui/result_view.dart`: SingleItem(확정/불확실 후보), UnsupportedFood, NotFood, Unreadable, 실패(재시도) 표시
- [X] T033 [US1] `app/lib/ui/home_screen.dart`: 촬영·갤러리 버튼(image_picker), API 키 없음 배너, 처리 중 표시, ResultView
- [X] T034 [P] [US1] `app/lib/ui/settings_controller.dart` + `app/lib/ui/settings_screen.dart`: API 키 입력(obscure), 통화 선택
- [X] T035 [US1] 위젯 테스트 `app/test/ui/home_flow_test.dart`: 가짜 서비스로 단일 품목 결과 카드 표시, 실패 시 Retry 표시

**Checkpoint**: US1 단독 시연 가능

---

## Phase 4: User Story 2 - 인식 결과 직접 고치기 (P2)

**Goal**: "Wrong item?" / "Search instead" → 검색 → 선택한 품목 시세 표시
**Independent Test**: 결과를 떡볶이로 바꾸면 시세가 바뀐다

- [X] T036 [US2] `app/lib/ui/item_search_screen.dart`: 검색 입력 + PriceRepository.search 결과 목록, 선택 시 itemId 반환
- [X] T037 [US2] `app/lib/ui/result_view.dart`에 "Wrong item?"(확정)·"Search instead"(불확실) 버튼 연결 → LookupController.selectItem
- [X] T038 [US2] 위젯 테스트 `app/test/ui/item_search_test.dart`: "tteok" 검색 → Tteokbokki 선택 → 결과 변경

---

## Phase 5: User Story 3 - 메뉴판 여러 품목 (P3)

**Goal**: 메뉴판 사진 → 행별 시세 + 비교 배지
**Independent Test**: 가격 적힌 메뉴판 → Below/Within/Above, 목록 외 메뉴 "No price data"

- [X] T039 [P] [US3] `app/lib/ui/widgets/comparison_badge.dart`: 6가지 비교 결과의 중립 문구·색·아이콘(색만으로 구분하지 않음)
- [X] T040 [US3] `app/lib/ui/result_view.dart`에 MenuBoard 목록 추가(행: 한국어 표기, 영어명, 메뉴판 가격, 범위 또는 No price data, 배지, 대부분 미지원 시 상단 안내)
- [X] T041 [US3] 위젯 테스트 `app/test/ui/menu_board_test.dart`: 3행(범위 안, 높음, 목록 외) 표시 확인

---

## Phase 6: Polish

- [X] T042 `flutter analyze` 오류·경고 0개 정리
- [X] T043 `flutter test` 전체 통과 확인
- [X] T044 [P] 접근성 점검: 아이콘 버튼 tooltip, 48dp, 글자 200%·360dp 위젯 테스트 1개 `app/test/ui/accessibility_test.dart`
- [X] T045 [P] `app/README.md`: 실행 방법, API 키 입력, 데이터 출처 고지, 발표 리허설 순서(quickstart.md 링크)
- [ ] T046 Android 디버그 빌드 시도 `flutter build apk --debug`(Android SDK가 있을 때만; 없으면 보고) — 미완료: 이 PC에 Android SDK 없음

---

## Dependencies & Execution Order

- Phase 1 → Phase 2 → US1 → (US2, US3 병렬 가능) → Polish
- US2, US3는 US1의 ResultView·LookupController를 확장하므로 US1 이후
- 같은 파일(`result_view.dart`)을 고치는 T037, T040은 순서대로

## Parallel Example

```text
Phase 2: T007–T012 동시, 이어서 T015–T017 동시, 테스트 T020–T023 동시
US1: T024, T025, T031, T034 동시 → T026 → T027, T028 동시
```

## Implementation Strategy

1. Setup + Foundational → 테스트 통과
2. US1 완성 → 발표 최소 시연 가능(MVP)
3. US2 → US3 → Polish
