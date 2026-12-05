# Quickstart: 중국어 표시 언어 검증

**Feature**: [spec.md](spec.md) | 계약: [content-api](contracts/content-api.md), [번역 파일](contracts/translations-zh-file.md), [UI](contracts/ui-language.md)

## 준비

```powershell
cd site
npm install
npm run db:local    # 로컬 PostgreSQL (embedded-postgres)
npm run db:setup    # schema.sql + app_data.json + slang_words.json + translations_zh.json 반영
npm run dev
```

## 1. 자동 검사 (병합 게이트)

```powershell
cd site
npm test
```

기대 결과: 모두 통과. 이 기능이 추가하는 검사는 다음과 같다.

| 검사 | 확인 내용 | 근거 |
|------|-----------|------|
| 첫 언어 결정 | 저장값 우선, `zh-CN`/`zh-TW` → zh, 그 밖에는 ko, 잘못된 저장값은 무시 | FR-002, FR-003 |
| 번역 파일 검증 | 없는 id, 빈 문자열, 목록 길이, 빈칸 이름, 숫자열, URL, reviewed 규칙 위반을 거절 | FR-006, FR-008, FR-014 |
| 번역 파일 없음 | 중국어 필드 없이 기존 결과와 같음 | FR-016 |
| 용어집 일관성 | 원문에 용어가 있으면 번역에 정해진 표기가 있음 | SC-004 |
| 화면 문구 누락 | `T('…'`, `data-en`, 상수 표의 한국어가 모두 `ZH_UI`에 있음 | SC-002 |
| 번역 범위 | 가이드·연락처·카테고리 100%에 중국어가 있음(공개 직전에 켜는 검사) | SC-001 |
| 기존 테스트 | 그대로 통과 | SC-008 |

## 2. 수동 확인 (브라우저)

| # | 절차 | 기대 결과 |
|---|------|-----------|
| 1 | 브라우저 언어를 `zh-CN`으로 두고 `localStorage`를 비운 채 접속 | 첫 화면이 中文, `<html lang="zh-CN">` |
| 2 | 헤더 언어 버튼 → English → 새로고침 | English 유지 |
| 3 | 中文으로 바꾼 뒤 가이드 → 체류 → 외국인등록 가이드 | 제목·할 일·단계가 중국어. `1345`, 링크는 원문 그대로. 원문 우선 안내와 검수 전 칩이 보임 |
| 4 | 같은 화면에서 `查看韩文原文` | 콘텐츠가 한국어로 바뀜. 다른 화면으로 가면 다시 중국어 |
| 5 | 빈칸이 있는 가이드에서 날짜 입력 → 직원에게 보여주기 | 큰 문장은 한국어이고 입력값이 반영됨. 뜻풀이는 중국어이고 같은 값이 들어감. 입력 칸 이름은 중국어 |
| 6 | 주요 화면 6개(홈·가이드 목록·가이드 상세·연락처·가격 확인·커뮤니티) 확인 | 한국어·영어 화면 문구가 섞이지 않음(사용자 글 본문 제외) |
| 7 | 너비 360px, 글자 크기 200%에서 6번 반복 | 잘림·넘침 없음 (SC-006) |
| 8 | 한국어·English로 돌아가 같은 화면 확인 | 이전과 동일 (FR-016) |
| 9 | 화면 읽기 프로그램으로 언어 버튼과 중국어 본문 읽기 | 현재 언어가 선택됨으로 읽히고, 중국어 발음으로 읽힘 |

## 3. 번역 검수 (SC-007)

1. 검수자에게 `glossary_zh.json`과 가이드 10개 이상(아르바이트·인턴 관련 가이드 포함)의 한국어·중국어 대조표를 준다.
2. 지적 사항을 `translations_zh.json`에 반영하고, 검수를 마친 항목만 `"reviewed": true`로 바꾼다.
3. `npm test`를 실행한 뒤 `npm run db:setup`으로 반영한다.
