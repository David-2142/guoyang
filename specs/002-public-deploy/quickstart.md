# Quickstart: 공개 배포와 사진 가격 확인

## 준비: `site/.env` (git 제외, 형식은 `site/.env.example`)

| 이름 | 내용 |
|------|------|
| `DATABASE_URL` | Neon 연결 문자열 |
| `OPENAI_API_KEY` | OpenAI 키 (월 사용 한도 설정 권장) |
| `ACCESS_CODES` | 평가용 접속 코드(쉼표 구분) |
| `VERCEL_TOKEN` | Vercel 배포 토큰 (배포 스크립트만 사용) |

## 자동 검증과 배포

```powershell
cd site
npm install
npm test           # 단위·핸들러 테스트 전체 통과
npm run db:setup   # 테이블 생성 + 출처 2개 + 메뉴 22개 upsert
npm run deploy     # Vercel 연결 → OPENAI_API_KEY·DATABASE_URL·ACCESS_CODES를 Production에 등록 → 배포
npm run dev        # (선택) 실제 DB·AI로 로컬 실행, --fake 는 가짜 DB·AI
```

## 배포 후 확인 (스펙 완료 조건과 대응)

1. `https://<배포 URL>/api/health` → `{"ok":true,"db":true,"openai":true,"codes":1}`
2. 코드 없이 인식 요청 → 401 `invalid_code` (SC-004)
3. 브라우저로 배포 URL → 홈 → "사진으로 확인" → 접속 코드 저장 → 김밥 사진 → 가격 범위·환산·출처 (US1, SC-001/002)
4. 결과 화면에서 "내가 낸 가격 제보" 3번 → "학생 제보 3건 · 중간값" 표시 (US2, SC-006)
5. 메뉴 검색 "jjamppong", "순두부" → 가게 이름·가격·출처 링크 표시 (US3, SC-007)
6. 잘못된 코드 → "접속 코드가 올바르지 않아요" (US1-3)
