# Quickstart: 사진으로 한국 현장 시세 확인

## 준비

- Flutter stable SDK (PATH에 `flutter`)
- Android 기기 또는 에뮬레이터(카메라 테스트는 실제 기기 권장)
- OpenAI API 키 (앱 설정 화면에서 입력, 저장소에는 넣지 않음)

## 자동 검증

```powershell
cd app
flutter pub get
flutter analyze        # 오류·경고 0개
flutter test           # 전체 통과
```

테스트가 다루는 범위: 시세 데이터 로딩·검증, 가격 비교 규칙, 통화 기본값·환산, 인식 응답 파싱,
HTTP 오류 → 실패 유형 대응, EXIF 제거, 화면 위젯 기본 흐름(가짜 서비스 사용).

## 수동 검증 (발표 리허설)

```powershell
cd app
flutter run            # 연결된 Android 기기에서 실행
```

1. 첫 실행 → 설정에서 API 키 입력 → 홈으로 돌아오면 배너가 사라진다.
2. 김밥 사진 촬영 → 5초 안에 "Gimbap" + 원화 범위 + 환산 금액 + 출처·수집일·Nationwide 표시. (US1)
3. "Wrong item?" → "tteok" 검색 → 떡볶이 선택 → 시세가 바뀐다. (US2)
4. 가격이 적힌 메뉴판 사진 → 행별 시세와 Below/Within/Above 배지, 목록에 없는 메뉴는 "No price data". (US3)
5. 노트북·컵 등 음식이 아닌 사진 → "Not supported yet" 안내. (FR-023)
6. 비행기 모드에서 촬영 → 연결 오류 안내 + Retry. (FR-018)
7. 설정에서 통화를 JPY로 변경 → 환산 금액이 엔화 정수로 표시. (FR-009)
8. 시스템 글자 크기 최대 + 작은 화면에서 결과 화면이 잘리지 않는다. (헌장 III)

## 참고

- 데이터 형식: [contracts/price-data.md](contracts/price-data.md)
- 인식 요청/응답: [contracts/openai-recognition.md](contracts/openai-recognition.md)
- 화면: [contracts/ui-screens.md](contracts/ui-screens.md)
- 모델: [data-model.md](data-model.md)
