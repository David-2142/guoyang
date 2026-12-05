# Research: 공개 배포와 사진 가격 확인 완성도 높이기

**Feature**: [spec.md](spec.md) | **Date**: 2026-12-03

## R1. 호스팅: Vercel 정적 파일 + 서버리스 함수

- **Decision**: `site/` 폴더를 Vercel 프로젝트 루트로 쓴다. 정적 웹앱은 `site/public/index.html`, 서버 API는
  `site/api/*.js`(Node.js 런타임, Web 표준 `Request`/`Response` 핸들러)에 둔다. `vercel.json`에서 함수 최대 실행
  시간을 30초로 둔다.
- **Rationale**: 무료이고 항상 켜져 있으며(PC 불필요), 정적 파일과 API를 한 도메인에서 제공해 CORS 설정이 필요 없다.
  Web 표준 핸들러는 `node --test`에서 `new Request()`로 그대로 테스트할 수 있다.
- **Alternatives**: Render(무료 요금제 잠듦 → 첫 접속 30초 이상), Tailscale Funnel(PC가 계속 켜져 있어야 함),
  Cloudflare Workers(사용자가 Neon과 Vercel 조합을 선택).

## R2. DB: Neon PostgreSQL + `@neondatabase/serverless`

- **Decision**: Neon의 HTTP 기반 서버리스 드라이버 `neon(DATABASE_URL)`을 쓴다. 태그드 템플릿(`sql\`... ${v}\``)은 값을
  자동으로 매개변수화한다(헌장: 매개변수화 쿼리).
- **Rationale**: 서버리스 함수는 매 요청 새로 뜰 수 있어 TCP 연결 풀보다 HTTP 쿼리가 빠르고 단순하다.
- **스키마 재현**: `site/db/schema.sql` + `site/db/setup.mjs`(테이블 생성, 메뉴 upsert). `npm run db:setup`.

## R3. 서버가 인식 요청을 직접 만든다 (범용 프록시 제거)

- **Decision**: 001의 `/api/openai/chat/completions`(받은 본문을 그대로 전달)를 없애고 `POST /api/recognize`
  `{ image: <base64 JPEG> }`만 받는다. 서버가 DB의 메뉴 목록으로 지시문과 JSON Schema를 만들고, OpenAI 응답을 검증·정리해
  돌려준다.
- **Rationale**: 공개 URL에서 범용 프록시는 누구나 키로 임의의 요청을 보낼 수 있는 구멍이다(헌장 1.1.0). 검증 로직이
  서버에 모여 클라이언트가 단순해진다.

## R4. 접속 코드와 사용량 제한

- **Decision**: 환경변수 `ACCESS_CODES`(쉼표 구분)에 있는 코드만 허용한다. 요청 헤더 `X-Access-Code`로 받는다. DB에는
  코드 원문이 아니라 SHA-256 앞 16자(`code:ab12…`)로 기록한다.
- 한도: 코드당 인식 50회/일, 전체 300회/일, 코드당 제보 30건/일. 날짜는 한국 시간(UTC+9) 기준.
- **원자적 증가**: `INSERT ... ON CONFLICT (day, scope, kind) DO UPDATE SET count = usage.count + 1
  WHERE usage.count < $limit RETURNING count` — 반환 행이 없으면 한도 초과. 코드 한도를 통과한 뒤 전체 한도에서
  막히면 코드 카운트를 1 되돌린다.
- 인식은 OpenAI를 부르기 **전에** 사용량을 올린다(실패해도 비용이 발생할 수 있으므로 1회로 셈).

## R5. 이미지 크기

- 클라이언트가 긴 변 1280px JPEG(품질 0.85)로 줄여 보통 150–500KB. 서버는 base64 문자열 2,800,000자(약 2MB) 초과를
  413으로 거절한다. Vercel 요청 본문 한도(4.5MB) 안이다.

## R6. 시세 데이터 (2026-12-04 개정: 추정치 폐기, 강남대 기준 공개 자료로 재수집)

- **폐기한 방식**: 12-03 초안은 보도된 서울 평균을 보고 범위를 임의로 정하거나(8개) 근거 없이 추정했다(22개).
  사용자가 "신빙성이 없다"고 판단해 전부 폐기했다.
- **Decision**: 공개 자료 두 개만 쓴다. 숫자는 원문에서 그대로 옮기고, 가공은 최저·최고 계산뿐이다.
  1. **한국소비자원 참가격 지역별 외식비** (`price.go.kr` 외식비 페이지, 2026년 10월): 8개 메뉴의 16개 시·도 평균.
     페이지 HTML의 표를 파싱해 경기·서울 평균과 시·도 평균의 최저·최고를 계산했다(삼겹살은 200g 환산값).
  2. **행정안전부 착한가격업소 · 용인시 기흥구** (2026-09-30 기준, statnorth.kr 재가공 목록): 강남대가 있는 기흥구의
     35곳 중 음식점의 신고 메뉴 가격. 메뉴가 맞는 것만 가게 이름·동과 함께 옮겼다(후식 가격 등은 제외).
- **참고 범위**: 주변 가게 가격과 경기 평균의 최저–최고. 강남대 학생 입장에서 "가까운 저렴한 가게 ~ 경기 평균"이라는
  의미가 분명하다.
- **비교 조건**: 공식 평균이 있거나 가게 3곳 이상일 때만, ±10% 여유. 근거가 1–2곳이면 비교가 오해를 낳는다.
- **한계**: 착한가격업소는 저렴한 가게로 지정된 곳이라 아래쪽으로 치우친다(화면에 안내). 참가격 원문도 시·도 간 단순
  비교에 한계가 있다고 밝힌다(출처 note에 기록).
- **Alternatives**: 프랜차이즈 공식 메뉴가(동네 가게와 거리가 멂, 수집 시간 부족), 포털 지도 리뷰 크롤링(약관·정확성 문제).

## R7. 클라이언트

- 001에서 만든 프로토타입(`app/web/prototype.html`)을 `site/public/index.html`로 옮긴다. 가격 확인 코드는
  `/api/items`, `/api/recognize`, `/api/reports`를 쓰도록 바꾸고 접속 코드 입력·제보 UI를 더한다.
- Flutter 앱은 배포하지 않는다(Clarifications).

## R8. 테스트

- `node --test`(Node 내장). 핸들러는 `createXxxHandler({ sql, fetch, env, now })` 형태로 의존성을 주입해 가짜 DB·가짜
  OpenAI로 테스트한다. 순수 로직(지시문, 응답 정리, 제보 검증, 날짜 계산, 중간값)은 단위 테스트한다.
