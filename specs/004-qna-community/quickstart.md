# Quickstart: Q&A 커뮤니티 확인 방법

**Feature**: [spec.md](spec.md) · 계약: [community-api.md](contracts/community-api.md), [community-ui.md](contracts/community-ui.md) · 데이터: [data-model.md](data-model.md)

모든 명령은 `site/`에서 실행한다.

## 0. 준비

1. 앱 전용 구글 계정 만들기 → 보안 → 2단계 인증 켜기 → "앱 비밀번호" 발급(16자리).
2. `site/.env`에 추가(저장소에 올라가지 않음):
   ```
   GMAIL_USER=앱전용계정@gmail.com
   GMAIL_APP_PASSWORD=발급받은16자리
   AUTH_SECRET=<node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" 결과>
   ```
   `AUTH_SECRET`은 한 번 정하면 바꾸지 않는다(바꾸면 기존 계정을 찾지 못함).
3. `npm install` (nodemailer 추가) → `npm run db:setup` (새 표 생성).

## 1. 자동 테스트 (DB·메일·네트워크 없이)

```
npm test
```
기대: 전부 통과. 커뮤니티 관련으로 다음이 포함된다.
- 이메일 검사: `s1@kangnam.ac.kr` 통과, ` S1@Kangnam.AC.KR ` 정규화 후 통과, `a@kangnam.ac.kr.evil.com`·`a@kangnam-ac.kr`·`a@gmail.com` 거절(SC-005).
- 코드: 10분 만료, 5번 틀리면 무효, 한 번 쓰면 재사용 불가, 1분·1시간 발송 제한, 발송 실패 시 제한에 세지 않음.
- 권한: 비로그인·학생의 답변 등록 403/401(SC-003), 비공개 질문이 공개 목록·검색·남의 상세에 없음(SC-002).
- 개인정보: 모든 응답에 이메일·해시·내부 id가 없음(SC-004).
- 탈퇴: 비공개 질문 삭제, 공개 질문 남고 `mine` 연결 끊김, 같은 이메일 재가입 시 새 계정.
- 화면 문구 3개 언어 누락 없음(기존 i18n 검사, SC-006).

선택: 로컬 PostgreSQL로 실제 SQL 확인
```
npm run db:local          # 로컬 DB 실행 (별도 터미널)
$env:COMMUNITY_DB_TEST='1'; npm test
```

## 2. 로컬에서 직접 써 보기 (메일 없이)

```
npm run dev -- --fake
```
가짜 모드에서는 인증 메일 대신 **서버 콘솔**에 코드가 찍힌다(화면·응답에는 나오지 않음).

1. http://localhost:3000 → 커뮤니티 → "질문하기" → 로그인 화면으로 이동하는지.
2. `test@gmail.com` 입력 → "학교 이메일만" 안내, 콘솔에 코드 없음.
3. `student1@kangnam.ac.kr` → 콘솔의 코드 입력 → 질문하기 화면으로 돌아옴.
4. 공개 질문 1개, 비공개 질문 1개 등록 → 전체 탭에는 공개만, 내 질문에는 둘 다.
5. 다른 브라우저(시크릿 창)에서 `student2@kangnam.ac.kr` 로그인 → 비공개 질문이 안 보이고 답변 입력칸 없음.
6. 답변자로 로그인: 가짜 모드에서는 `staff`로 시작하는 주소(예: `staff1@kangnam.ac.kr`)는 직원, `helper`로 시작하는 주소는 학생 도우미로 만들어진다(가짜 모드 전용 규칙, 실제 DB에서는 `npm run qna:role` 사용) → 그 계정으로 로그인 → "답변 대기" 탭에 비공개 질문 포함 → 답변 등록 → 상태 "답변 완료".
7. student1으로 돌아와 해결됨 표시, 비공개 전환, "도움이 됐어요" 토글(숫자 ±1, 중복 안 됨).
8. 中文·English로 바꿔 목록·상세·작성·로그인 화면의 고정 문구가 모두 바뀌는지, 질문 본문은 원문 그대로인지.
9. 내 정보 → 탈퇴 → 비공개 질문이 사라지고 공개 질문은 "유학생"으로 남는지.

## 3. 실제 메일 확인 (로컬 DB 또는 Neon + Gmail)

```
npm run dev
```
1. 본인 `@kangnam.ac.kr` 주소로 코드 요청 → 1분 안에 메일 도착(SC-001 가정). 학교 메일이 외부 Gmail을 스팸으로 보내면 스팸함 확인.
2. 1분 안에 다시 요청 → "잠시 후 다시" 안내.
3. `GMAIL_APP_PASSWORD`를 일부러 틀리게 → "잠시 후 다시 시도" 안내, 화면에 코드가 나오지 않음(FR-005a).

## 4. 배포

```
npm run db:setup     # Neon에 새 표
npm run deploy       # GMAIL_USER, GMAIL_APP_PASSWORD, AUTH_SECRET도 Production 환경변수로 등록
npm run qna:role -- <직원 이메일> staff
```
배포 주소에서 2절 1–9를 다시 확인한다.
