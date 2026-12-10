# Tasks: 강남대역 버스 도착정보 전용 화면

## Phase 1: 서버 (US1, US6 데이터)

- [x] T001 `site/backend/db/bus_groups.json` — 두 정류소의 목적지 묶음(이름 ko/en/zh, 노선, 안내 id, 출처·확인일) (plan.md 표)
- [x] T002 `site/backend/lib/bus.js` — 묶음 파일 검증(`validateBusGroups`), `/api/bus` 응답에 `groups`·`groupsSource` 추가
- [x] T003 `site/backend/test/bus.test.mjs` — 묶음 검증·응답 포함·안내 id가 app_data.json 에 있는지

## Phase 2: 화면 로직 (US1, US4, US5)

- [x] T004 `site/frontend/js/bus-view.js` — 순수 함수: 노선 묶기(즐겨찾기 → 목적지 → 그 밖), 곧 오는 순 정렬, 번호 검색, 요약 3대
- [x] T005 `site/backend/test/bus-view.test.mjs` — T004 테스트

## Phase 3: 화면 (US1~US6)

- [x] T006 `site/frontend/index.html` — `data-screen="bus"` 화면 (뒤로 가기, 제목, 본문)
- [x] T007 `site/frontend/js/screens/bus.js` — 전용 화면 + 캠퍼스 요약 카드, 자동 갱신(30초/보일 때만/10분 멈춤), 방향 기억, 즐겨찾기, 검색, 펼치기, 안내 링크, 늦은 응답 무시
- [x] T008 `site/frontend/js/render.js`, `main.js` — 화면 등록, 검색 입력 처리, `?screen=bus` 바로 열기(데모)
- [x] T009 `site/frontend/css/app.css` — 버스 화면 스타일
- [x] T010 `site/frontend/js/i18n-zh.js` — 새 고정 문구 중국어

## Phase 4: 확인

- [x] T011 `npm test` 전체 통과
- [x] T012 데모 서버(별도 포트)에서 실제 도착정보로 화면 확인
