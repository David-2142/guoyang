# Implementation Plan: 사진으로 한국 현장 시세 확인

**Branch**: `001-photo-price-check` | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-photo-price-check/spec.md`

## Summary

외국인이 음식 사진이나 메뉴판 사진을 찍으면, OpenAI 이미지 인식으로 지원 메뉴(10개)를 찾아 전국
기준 시세 범위(원화 + USD/CNY/JPY/EUR 환산)를 보여주는 Flutter 목업 앱을 만든다. 시세는 웹 검색
기반 참고치를 앱 자산으로 포함하고, API 키는 사용자가 설정에서 입력해 기기 보안 저장소에 둔다.
서버는 없다.

## Technical Context

**Language/Version**: Dart 3.x / Flutter stable (설치 시점 최신)

**Primary Dependencies**: `http`, `image_picker`, `image`, `flutter_secure_storage`,
`shared_preferences`, `flutter_localizations` + `intl`(gen-l10n). 테스트: `flutter_test`

**Storage**: 앱 자산 JSON(시세), 보안 저장소(API 키), shared_preferences(통화). 조회 기록 없음.

**Testing**: `flutter test`(단위 + 위젯), 외부 서비스는 가짜 구현 / `http` MockClient

**Target Platform**: 발표 시연은 iPhone Safari의 웹앱(Flutter web). 발표자 PC가 `tool/dev_server.dart`로
웹 빌드를 제공하고 `tailscale serve`로 Tailscale 내부망에만 HTTPS 공개(research R11). Android/iOS 네이티브
빌드 설정도 유지(빌드는 각각 Android SDK / macOS 필요)

**Project Type**: mobile-app (서버 없음)

**Performance Goals**: 촬영 후 결과까지 90% 5초 이내(SC-002), 요청 제한 15초

**Constraints**: 인식에 인터넷 필요, EXIF 제거 후 전송, 영어 UI만, 360dp·글자 200% 대응

**Scale/Scope**: 메뉴 10개, 화면 5종(홈, 처리, 결과, 검색, 설정), 사용자 = 발표자 1인

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 원칙 | 확인 | 결과 |
|------|------|------|
| I. MVP 단순성 | 서버 없음, 상태 관리 라이브러리 없음, 패키지 6개 모두 기능에 직결(research R1–R8) | PASS |
| II. 핵심 로직 테스트 | 비교 규칙·환산·파서·오류 대응·EXIF 제거·데이터 검증에 단위 테스트, 인식/환율은 인터페이스 + 가짜 | PASS |
| III. 다국어·접근성 | ARB(영어)로 문구 분리, KRW + 자국 통화, 48dp, semantic label, 360dp/200% | PASS |
| IV. 계층형 구조 | `domain`(순수 Dart) / `data`(서비스·저장소) / `ui`(화면·컨트롤러) 분리, 인식·환율·시세는 인터페이스 | PASS |
| V. 신뢰할 수 있는 시세 | 범위 표시, 출처·수집일·Nationwide 표시, 불확실 시 후보 선택, 데이터 없으면 "No price data", 중립 표현 | PASS |
| VI. 개인정보 | 위치 권한 미사용, EXIF 제거 후 전송, 사진 서버 보관 없음, API 키는 설치 파일 밖(사용자 입력 + 보안 저장소) | PASS |
| 기술 제약: 오프라인 SHOULD | 최근 시세 오프라인 보기 없음 — 명세 FR-019에 예외 명시 | PASS(명세에 예외 기록) |

**설계 후 재확인 (Phase 1 이후)**: data-model, contracts 검토 결과 새 위반 없음. PASS.

## Project Structure

### Documentation (this feature)

```text
specs/001-photo-price-check/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── openai-recognition.md
│   ├── price-data.md
│   └── ui-screens.md
└── tasks.md             # /speckit-tasks 에서 생성
```

### Source Code (repository root)

```text
app/                              # Flutter 프로젝트
├── pubspec.yaml
├── l10n.yaml
├── analysis_options.yaml
├── assets/data/prices.json
├── android/  ios/                # flutter create 생성
├── lib/
│   ├── main.dart                 # 의존성 조립, 앱 시작
│   ├── app.dart                  # MaterialApp, 테마, l10n
│   ├── l10n/app_en.arb
│   ├── domain/                   # 순수 Dart (Flutter 의존 없음)
│   │   ├── menu_item.dart
│   │   ├── price_range.dart
│   │   ├── price_comparison.dart
│   │   ├── currency.dart
│   │   ├── exchange_rates.dart
│   │   └── recognition.dart      # RecognitionResult, RecognitionFailure
│   ├── data/
│   │   ├── price_repository.dart        # 자산 JSON 로딩·검증·검색
│   │   ├── recognition_service.dart     # 인터페이스
│   │   ├── openai_recognition_service.dart
│   │   ├── recognition_parser.dart
│   │   ├── exchange_rate_service.dart   # 인터페이스 + open.er-api 구현
│   │   ├── image_preparer.dart          # 축소 + EXIF 제거
│   │   └── settings_store.dart          # API 키, 통화
│   └── ui/
│       ├── lookup_controller.dart       # ChangeNotifier, 상태 흐름
│       ├── settings_controller.dart
│       ├── home_screen.dart
│       ├── result_view.dart             # single/uncertain/menu/message
│       ├── item_search_screen.dart
│       ├── settings_screen.dart
│       └── widgets/ (price_card.dart, comparison_badge.dart)
└── test/
    ├── domain/  data/  ui/
    └── fakes.dart
```

**Structure Decision**: 저장소 루트에는 Spec Kit 문서를 두고, Flutter 앱은 `app/`에 둔다. 서버가
없으므로 단일 모바일 프로젝트 구조이며, `lib/`는 헌장 IV에 따라 domain / data / ui 세 계층으로
나눈다.

## Complexity Tracking

| 추가 복잡성 | 필요한 이유 | 더 단순한 대안을 거부한 이유 |
|-------------|-------------|------------------------------|
| 로컬 서버 `app/tool/dev_server.dart`(정적 파일 + OpenAI 프록시) | 발표 기기가 iPhone이고 Windows에서 iOS 앱 빌드 불가 → 웹앱 필요. 키를 PC 환경변수(`OPENAI_API_KEY`)에 두고 브라우저로 보내지 않기 위해(헌장 VI) | 키를 웹 빌드에 `--dart-define`으로 넣기: `main.dart.js`에 키가 노출되어 헌장 VI 위반. dhttpd 같은 정적 서버만 쓰기: 키를 전달할 방법이 없음 |

오프라인 SHOULD 예외는 명세 FR-019에 기록.
