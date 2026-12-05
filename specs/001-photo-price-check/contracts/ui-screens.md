# Contract: 화면 구성 (UI)

모든 문구는 `lib/l10n/app_en.arb`에서 가져온다(헌장 III).

| 화면 | 진입 | 주요 요소 | 관련 요구사항 |
|------|------|-----------|---------------|
| Home | 앱 시작 | "Take a photo", "Choose from gallery" 버튼(48dp 이상), API 키 없으면 설정 안내 배너, 설정 아이콘 | FR-001, FR-002 |
| Processing | 사진 선택 후 | 진행 표시, 취소 불가, 15초 제한 | SC-002, FR-018 |
| Result – single | 인식 성공 | 영어명 + 한국어, 시세 범위(KRW), 환산 금액·환율 시점, 출처·수집일·"Nationwide", 오래된 정보 경고, "Wrong item?" | FR-003, 007–009, 013, US1, US2 |
| Result – uncertain | 신뢰도 < 0.7 | "Not sure" 표시, 후보 최대 3개, "Search instead" | FR-004 |
| Result – menu | 메뉴판 | 행별: 한국어 표기, 영어명, 메뉴판 가격, 시세 범위 또는 "No price data", 비교 배지 | FR-006, 006a, 011 |
| Result – message | 정보 없음 / 미지원 / 다시 찍기 / 실패 | 설명 + 다시 찍기 또는 재시도 버튼 | FR-012, 017, 018, 023 |
| Item search | "Wrong item?" / "Search instead" | 영어·한국어 이름 검색 목록 | FR-005, US2 |
| Settings | 설정 아이콘 | API 키 입력(가림 처리), 통화 선택(USD/CNY/JPY/EUR) | FR-009, R2 |

접근성: 모든 아이콘 버튼에 `tooltip`/semantic label, 글자 크기 200%에서 스크롤로 넘침 없음,
360dp 너비 확인.
