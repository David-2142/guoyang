# Research: 사진으로 한국 현장 시세 확인

**Feature**: [spec.md](spec.md) | **Date**: 2026-11-30

## R1. 사진 인식 서비스

- **Decision**: OpenAI Chat Completions API의 이미지 입력 기능을 사용한다. 모델 이름은 설정값으로
  두고 기본값은 `gpt-4.1-mini`로 한다. 응답은 JSON Schema 기반 구조화 출력(`response_format:
  json_schema`)으로 받는다.
- **Rationale**: 사용자가 OpenAI를 선택했다. 한 번의 호출로 음식 사진 인식과 메뉴판 글자·가격
  읽기(OCR)를 모두 처리할 수 있어 별도 OCR 서비스가 필요 없다. 지원 품목 ID 목록을 프롬프트에
  넣어 결과를 바로 품목 목록(FR-003b)에 대응시킨다. 구조화 출력으로 파싱 실패를 줄인다.
- **Alternatives considered**: Claude API, Gemini API(사용자가 선택하지 않음), 기기 안 인식
  (명세에서 제외), 별도 OCR + 분류 모델 조합(호출 2회, 복잡성 증가).

## R2. API 키 보관 (헌장 원칙 VI)

- **Decision**: 앱 설치 파일에 키를 넣지 않는다. 사용자가 첫 실행 시 설정 화면에서 OpenAI API 키를
  입력하고, 기기 보안 저장소(`flutter_secure_storage`: Android Keystore / iOS Keychain)에 저장한다.
- **Rationale**: 헌장 VI "외부 서비스 API 키는 앱 설치 파일에 그대로 넣지 않는다"를 서버 없이
  지킬 수 있는 가장 단순한 방법이다. 발표용 목업은 발표자 기기에서만 쓰므로 키 입력 부담이 없다.
- **Alternatives considered**: 중계 서버(키를 서버에 보관) — 배포·운영이 필요해 목업 범위를 넘음.
  `--dart-define`으로 빌드 시 주입 — 설치 파일에 키가 들어가 헌장 위반.

## R3. 환율

- **Decision**: 키가 필요 없는 공개 환율 API `https://open.er-api.com/v6/latest/KRW`를 사용한다.
  응답의 `time_last_update_utc`를 기준 시점으로 표시한다. 실패하면 원화만 표시한다(Edge Case).
  앱 실행 중에는 한 번 받은 환율을 메모리에 두고 재사용한다.
- **Rationale**: 하루 단위 갱신이면 충분하다는 가정과 맞고, 키 관리가 필요 없다.
- **Alternatives considered**: 고정 환율을 앱에 포함(명세의 "외부 환율 정보" 가정과 다름),
  한국수출입은행 API(키 필요).

## R4. 시세 데이터

- **Decision**: 지원 메뉴 10개의 시세를 앱 자산 파일 `assets/data/prices.json`으로 포함한다. 각
  값은 웹 검색 결과에서 모은 대략적인 가격 범위이며, 출처 표기는 "Web search–based estimate",
  기준 시점은 수집일이다.
- **Rationale**: 명세 FR-014, FR-022. 서버가 필요 없고 테스트하기 쉽다.
- **Alternatives considered**: 실행 중 실시간 웹 검색(명세에서 미리 모아 둔 값으로 결정됨).

## R5. 상태 관리

- **Decision**: Flutter 기본 `ChangeNotifier` + `ListenableBuilder`를 사용한다. 의존성 주입은
  앱 시작 시 생성한 객체를 생성자로 전달한다.
- **Rationale**: 헌장 I(새 패키지 최소화), IV(단일 방식). 화면 수가 적어 외부 상태 관리
  라이브러리가 필요 없다.
- **Alternatives considered**: provider, Riverpod, BLoC — 목업 규모에 비해 학습·코드량이 큼.

## R6. 사진 입력과 메타데이터 제거

- **Decision**: `image_picker`로 카메라 촬영과 사진 보관함 선택을 모두 처리한다. 전송 전
  `image` 패키지로 디코드 → 긴 변 1280px로 축소 → EXIF 제거 → JPEG(품질 85)로 다시 인코딩한다.
- **Rationale**: 직접 카메라 화면을 만들 필요가 없다(헌장 I). 다시 인코딩하면서 EXIF를 비워 위치
  정보를 확실히 제거한다(FR-021). 크기를 줄여 응답 시간(SC-002)과 비용을 줄인다.
- **Alternatives considered**: `camera` 패키지(직접 UI 구현 필요), 원본 전송(위치 정보 노출).

## R7. 현지화

- **Decision**: Flutter 공식 `gen-l10n`(ARB 파일, `flutter_localizations`, `intl`)을 사용하고
  `app_en.arb` 하나만 둔다. 앱 locale은 영어로 고정한다(FR-015).
- **Rationale**: 헌장 III의 "문구는 현지화 리소스에" 규칙을 지키면서, 나중에 언어 추가가 쉽다.

## R8. 설정 저장

- **Decision**: 선택 통화는 `shared_preferences`에 저장한다. API 키만 보안 저장소에 둔다.
- **Rationale**: 통화는 민감하지 않은 값이며 표준 방식이 가장 단순하다.

## R9. Windows 경로 문제

- **Decision**: 프로젝트 경로(`바탕 화면\교양_앱`)에 공백과 한글이 있어 Android Gradle 빌드가
  경로 검사에서 실패할 수 있다. `android/gradle.properties`에 `android.overridePathCheck=true`를
  추가한다. `flutter test`/`flutter analyze`는 영향이 없다.
- **Rationale**: 프로젝트 위치를 옮기지 않고 빌드할 수 있다.

## R11. iPhone 시연: 웹앱 + Tailscale + 서버 측 키 (2026-11-30 추가)

- **Decision**: Flutter web 빌드를 발표자 PC에서 `dart run tool/dev_server.dart`로 제공한다(127.0.0.1:8090).
  서버는 `/api/openai/chat/completions` 요청에 환경변수 `OPENAI_API_KEY`를 붙여 OpenAI로 전달한다. 웹 앱은
  키 없이 이 경로를 호출한다. `tailscale serve --https=443 http://127.0.0.1:8090`으로 같은 Tailscale
  계정 기기에만 HTTPS로 공개한다.
- **Rationale**: 발표 기기가 iPhone이며 Windows에서는 iOS 앱을 빌드할 수 없다. 키를 브라우저로 보내지
  않아 헌장 VI를 지킨다. HTTPS는 Safari의 보안 컨텍스트 요구(보안 저장소 등)를 충족한다. 브라우저→OpenAI
  CORS와 환율 API CORS는 허용됨을 확인했다.
- **Alternatives considered**: 웹 빌드에 키 포함(키 노출), 같은 Tailscale 계정의 MacBook으로 iOS 네이티브
  빌드(7일마다 재설치, 설정 부담), GitHub Pages 공개 배포(공개 노출, 키 문제 동일).
- 모바일 네이티브 빌드는 기존대로 설정 화면에서 키를 입력해 보안 저장소에 둔다(R2).

## R10. 응답 시간 제한

- **Decision**: 인식 요청에 15초 제한을 둔다(명세 Clarifications). 시간 초과·네트워크 오류·
  HTTP 오류·키 오류를 구분된 실패 유형으로 화면에 전달한다.
