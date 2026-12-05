# Price Lens (목업) — 이전 버전 (001, 배포하지 않음)

> **이 폴더는 더 이상 고치지 않는 이전 버전입니다.** 실제로 배포하고 관리하는 앱은 [`site/`](../site/)입니다
> (Vercel + Neon, [specs/002-public-deploy](../specs/002-public-deploy/spec.md)).
> 이 앱의 `assets/data/prices.json`은 002에서 **신빙성이 없어 폐기한 추정 시세**입니다(메뉴 10개, 출처 없음).
> 최신 가격 자료는 [`site/db/items.json`](../site/db/items.json)(메뉴 22개, 공개 자료 근거)에 있습니다.
> 아래 내용은 001 단계 당시 기록입니다.

외국인이 음식 사진이나 메뉴판 사진을 찍으면, 한국에서 보통 얼마에 팔리는지 가격 범위를 보여주는
교양 수업 발표용 Flutter 목업 앱입니다.

- 명세·설계: [`specs/001-photo-price-check/`](../specs/001-photo-price-check/)
- 발표 리허설 순서: [quickstart.md](../specs/001-photo-price-check/quickstart.md)

## 준비물

1. Flutter SDK (stable). 이 PC에는 `C:\Users\<사용자>\flutter`에 설치되어 있고 사용자 PATH에 등록됨
2. 실행하려면 Android SDK가 필요합니다. Android Studio를 설치하면 함께 설치됩니다
3. OpenAI API 키 (앱의 Settings 화면에서 입력)

## 실행 (iPhone 웹앱, 발표용)

1. PC 사용자 환경변수 `OPENAI_API_KEY`에 키를 넣어 둡니다(저장소에는 절대 넣지 않음).
2. 빌드와 서버 실행:

   ```powershell
   cd app
   flutter build web --release
   $env:OPENAI_API_KEY = [Environment]::GetEnvironmentVariable('OPENAI_API_KEY','User')
   dart run tool/dev_server.dart build/web     # http://127.0.0.1:8090
   ```

3. Tailscale HTTPS 연결(한 번만 설정하면 유지됨):

   ```powershell
   tailscale serve --bg --https=443 http://127.0.0.1:8090
   ```

4. Tailscale을 켠 iPhone의 Safari에서 엽니다. 키 입력은 필요 없습니다.
   - `https://solo.tailc2425a.ts.net/` → 유학생 도우미 프로토타입(사진 가격 확인 포함)
   - `https://solo.tailc2425a.ts.net/price-lens` → Flutter 앱(Price Lens)

서버 창을 닫거나 PC를 재시작하면 2번을 다시 실행해야 합니다. 끄려면 `tailscale serve --https=443 off`.

### 유학생 도우미 프로토타입

`web/prototype.html`은 "유학생 도우미" 프로토타입에
**사진으로 가격 확인** 화면을 붙인 버전입니다. 웹 빌드에 함께 들어가 서버의 기본 주소(`/`)에서 열립니다. 홈의 "이 가격 괜찮을까? 사진으로 확인" 버튼, 사이드 메뉴, 식사·가격차이 가이드 목록에서
들어갑니다. Flutter 앱과 같은 서버 프록시(키는 서버 환경변수), 같은 `assets/data/prices.json`, 같은
인식 요청·판정 규칙을 쓰며, 한/영 전환을 따릅니다. 서버 없이 파일로 직접 열면 가격 기능은 동작하지 않습니다.

## 실행 (네이티브 앱)

`flutter run`으로 Android 기기(Android SDK 필요) 또는 iPhone(macOS + Xcode 필요)에서 실행합니다. 이 경우
앱의 Settings에서 OpenAI API 키를 입력하며, 키는 기기 보안 저장소에만 저장됩니다.

## 검증

```powershell
flutter analyze      # 문제 0개
flutter test         # 전체 통과
```

## 동작 방식

| 단계 | 내용 |
|------|------|
| 사진 | 카메라 또는 갤러리 → 긴 변 1280px로 줄이고 위치 정보(EXIF) 제거 |
| 인식 | OpenAI Chat Completions(`gpt-4.1-mini`, 구조화 JSON 응답), 15초 제한 |
| 시세 | `assets/data/prices.json`의 대표 메뉴 10개, 전국 기준 |
| 환율 | open.er-api.com (키 필요 없음), 실패 시 원화만 표시 |

## API 키와 개인정보

- API 키는 앱 설치 파일이나 웹 빌드에 들어가지 않습니다. 웹앱은 PC 서버가 환경변수의 키를 붙여 대신 호출하고, 네이티브 앱은 사용자가 입력한 키를 기기 보안 저장소에만 저장합니다.
- 사진은 위치 정보를 지운 뒤 인식을 위해 OpenAI로만 전송되며, 앱은 사진이나 조회 기록을 저장하지 않습니다.
- 주의: 앱이 기기에서 OpenAI를 직접 호출하므로, 발표자 본인 기기에서만 사용하는 목업 용도로 적합합니다.

## 시세 데이터 고지

시세는 2026-11-30에 웹 검색 결과(한국소비자원 참가격 등 서울 외식비 보도)를 참고해 정한 대략적인
범위입니다. 떡볶이, 치킨, 아메리카노는 검색에서 평균 가격을 찾지 못해 일반적인 가격대로 추정했습니다.
앱 화면에는 "Web search–based estimate"로 표시됩니다.

## 폴더 구조

```text
lib/
  domain/   순수 Dart 모델과 규칙(가격 비교, 통화, 인식 결과)
  data/     시세 저장소, OpenAI 인식, 환율, 이미지 처리, 설정 저장
  ui/       화면과 컨트롤러(ChangeNotifier)
  l10n/     화면 문구(app_en.arb)
test/       단위·위젯 테스트(외부 서비스는 가짜로 대체)
```
