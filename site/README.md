# site — 유학생 도우미 웹앱 + 서버 API (배포 대상)

Vercel에 배포하는 폴더입니다. 프론트엔드(`frontend/`, 정적 파일)와 백엔드(`backend/`, `api/`의 서버리스 함수가 호출)가 같은 도메인에서 동작하고, 데이터는 PostgreSQL(배포: Neon, 개발: 로컬)에 둡니다. 설계 문서는 `../specs/002-public-deploy/`에 있습니다.

## 구조

```
site/
├─ frontend/                 브라우저에서 도는 코드 (빌드 없이 그대로 배포)
│  ├─ index.html             화면 마크업
│  ├─ css/app.css            스타일
│  └─ js/                    ES 모듈
│     ├─ main.js             시작점: 데이터 불러오기, 이벤트 연결
│     ├─ content.js          GET /api/content 로 가이드·연락처 불러오기
│     ├─ state.js nav.js render.js i18n.js   상태·화면 이동·다시 그리기·한/영
│     ├─ cards.js phrase.js drawer.js         보여주기 카드·빈칸 문장·사이드 메뉴
│     └─ screens/            화면별 모듈 (home, guides, campus, community, my, pricecheck, admin …)
├─ backend/
│  ├─ lib/                   요청 처리·DB 조회·접속 코드 한도·AI 인식·제보
│  ├─ db/                    schema.sql, 데이터 원본(JSON), setup.mjs
│  └─ test/                  node --test (가짜 DB·가짜 AI 주입)
├─ api/                      Vercel 함수 진입점 (backend/lib 를 부르기만 함)
└─ scripts/                  dev(로컬 서버) · local-db · deploy · check-recognition
```

`api/`가 `backend/` 밖에 있는 이유: Vercel은 프로젝트 루트의 `api/` 폴더만 서버리스 함수로 인식합니다. 그래서 진입점 파일만 두고 로직은 `backend/lib/`에 있습니다.

| API | 내용 |
|------|------|
| `GET /api/content` | 가이드·카테고리·연락처·출처·검색 동의어·신조어 |
| `GET /api/items` | 메뉴 시세·학생 제보 요약 |
| `POST /api/recognize` | 사진 인식 (접속 코드 필요) |
| `POST /api/reports` | 가격 제보 (접속 코드 필요) |
| `GET /api/health` | 서버 설정·DB 연결 확인 |

## 비밀값: `.env`

`.env.example`을 `.env`로 복사해 채웁니다. `.env`는 git에 올라가지 않습니다.

| 이름 | 쓰는 곳 |
|------|---------|
| `DATABASE_URL` | Neon 연결 문자열. `db:setup`, 서버 |
| `OPENAI_API_KEY` | 서버 (이미지 인식) |
| `ACCESS_CODES` | 서버 (평가용 접속 코드, 쉼표 구분) |
| `VERCEL_TOKEN` | `deploy` 스크립트만 |

## 명령

```powershell
npm install
npm test                      # 서버 테스트 (비밀값 불필요)
npm run dev -- --fake         # 가짜 DB·가짜 AI로 로컬 실행 (비밀값 불필요, 코드 DEV-CODE)
npm run dev -- --memory-db    # 메모리 DB + 실제 OpenAI (.env의 OPENAI_API_KEY, ACCESS_CODES)
npm run dev                   # .env의 DATABASE_URL(로컬 DB 또는 Neon) + 실제 OpenAI
npm run db:local              # 로컬 PostgreSQL 17 시작 (설치·관리자 권한 불필요). -- stop / -- status
npm run db:setup              # DATABASE_URL의 DB에 테이블 생성 + 메뉴·가이드 데이터 반영 (여러 번 실행해도 안전)
npm run deploy                # Vercel 연결 → 서버 환경변수 3개 등록 → 프로덕션 배포
node scripts/check-recognition.mjs http://127.0.0.1:3000 <사진 폴더>   # 실제 AI 정확도 측정 (사진마다 1회 과금)
```

로컬 서버 기본 포트는 3000입니다(`PORT`로 변경).

## 로컬 DB로 개발하기

1. `npm run db:local`을 실행합니다. 처음에는 PostgreSQL 바이너리를 `%LOCALAPPDATA%\student-helper-pg`로 복사하고 DB를 만듭니다. 서버는 백그라운드에서 돌고, 끄려면 `npm run db:local -- stop`을 실행합니다.
2. `.env`에 `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54320/student_helper`를 넣습니다.
3. `npm run db:setup`으로 테이블을 만들고 데이터를 넣습니다. 이어서 `npm run dev`를 실행합니다.

데이터가 프로젝트 폴더 밖에 있는 이유: Windows의 PostgreSQL은 한글이 들어간 경로(`바탕 화면` 등)에서 시작하지 못합니다.

**배포할 때**: `.env`의 `DATABASE_URL`을 Neon 주소로 바꾸고 → `npm run db:setup` → `npm run deploy` 순서로 실행합니다. `DATABASE_URL`이 로컬 주소이면 `deploy`가 실행되지 않습니다.

## 데이터 원본 (`backend/db/`)

| 파일 | 들어가는 테이블 |
|------|------|
| `items.json` | `items`, `brands`, `price_sources` (메뉴 시세) |
| `app_data.json` | `guides`, `guide_categories`, `contacts`, `info_sources`, `price_samples`, `search_terms`, `fieldwork`, `app_meta` (생활 가이드) |
| `slang_words.json` | `slang_words` (신조어 카드) |

웹앱은 이 데이터를 DB에서 API로 받아 씁니다(가이드 등은 `GET /api/content`, 시세는 `GET /api/items`). 내용을 고칠 때는 JSON 파일을 고친 뒤 `npm test`(시드 검증) → `npm run db:setup` 순서로 실행합니다.

## CI/CD를 붙일 때 참고

- 테스트는 비밀값 없이 돌아갑니다: `npm ci && npm test`
- 배포에 필요한 값: Vercel 토큰(CI 비밀값), 서버 환경변수 3개(Vercel 프로젝트에 등록)
- DB 스키마나 `backend/db/*.json`이 바뀌면 배포 전에 `npm run db:setup`을 실행해야 합니다. 웹앱이 가이드를 DB에서 읽으므로, 배포할 Neon DB에도 `db:setup`을 한 번은 꼭 실행해야 합니다.
- 배포 후 확인: `GET /api/health` → `{"ok":true,"db":true,"openai":true,"codes":1}`

## 가격 자료 출처

| 출처 | 기준 |
|------|------|
| [한국소비자원 참가격 지역별 외식비](https://www.price.go.kr/tprice/portal/servicepriceinfo/dineoutprice/dineOutPriceList.do) | 2026년 10월: 경기·서울 평균, 16개 시·도 평균 범위 (8개 메뉴) |
| [행정안전부 착한가격업소 · 용인시 기흥구](https://statnorth.kr/good-price/%EA%B2%BD%EA%B8%B0/%EC%9A%A9%EC%9D%B8%EC%8B%9C-%EA%B8%B0%ED%9D%A5%EA%B5%AC) | 2026-09-30: 강남대 주변 가게의 메뉴 가격 |
| [교촌치킨 공식 메뉴](https://www.kyochon.com/menu/chicken.asp) · [굽네치킨 공식 메뉴](https://www.goobne.co.kr/menu/menu_list_p) | 2026-12-04 확인: 권장소비자가 (후라이드·양념·오븐구이 치킨) |

**프랜차이즈 메뉴 규칙**: 브랜드 가격은 **공식 홈페이지에서 확인한 것만** 넣는다(`backend/db/items.json`의 `brands`, 각 메뉴의 `brand`).
AI가 사진에서 로고·상호를 보고 브랜드를 알아보면 그 브랜드 가격과의 차액을 보여주고, 모르면 비교하지 않는다.
커피(`franchise: true`)는 공식 가격을 공개한 카페 브랜드를 찾지 못해 지금은 비교하지 않는다.

자료를 갱신하려면 `backend/db/items.json`을 고치고 `npm test`(시드 검증) → `npm run db:setup` 순서로 실행합니다.
