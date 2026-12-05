# Implementation Plan: 공개 배포와 사진 가격 확인 완성도 높이기

**Branch**: `002-public-deploy` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/002-public-deploy/spec.md`

## Summary

유학생 도우미 웹앱을 Vercel에 공개 배포하고, 사진 가격 확인을 서버 API(Vercel 함수) + Neon DB 구조로 바꾼다. 서버는
접속 코드와 하루 사용량을 확인한 뒤 직접 만든 인식 요청으로 OpenAI를 호출하고, 30개 메뉴 시세와 학생 가격 제보를 DB에서
제공한다.

## Technical Context

**Language/Version**: JavaScript (Node.js 20+ ESM, Vercel Node 런타임), 브라우저 ES2017+

**Primary Dependencies**: `@neondatabase/serverless` (DB). 그 외 외부 패키지 없음(테스트는 Node 내장 `node:test`)

**Storage**: Neon PostgreSQL (`items`, `price_reports`, `usage`)

**Testing**: `npm test` = `node --test` (가짜 DB·가짜 fetch 주입), 브라우저 E2E는 headless Edge 스크립트(수동)

**Target Platform**: Vercel(정적 + 서버리스 함수), 사용자: iPhone Safari 등 모바일 브라우저

**Project Type**: web-service (정적 SPA + REST API)

**Performance Goals**: 인식 결과 90% 8초 이내(SC-002), `/api/items` 1초 이내

**Constraints**: 무료 요금제, 함수 30초, 본문 4.5MB, 비밀값은 Vercel 환경변수(`OPENAI_API_KEY`, `DATABASE_URL`, `ACCESS_CODES`)

**Scale/Scope**: 채점자·시연용 소수 사용자, 메뉴 30개, 하루 인식 최대 300회

## Constitution Check

| 원칙 (v1.1.0) | 확인 | 결과 |
|------|------|------|
| I. MVP 단순성 | 프레임워크 없이 정적 HTML + 함수 4개, 의존성 1개 | PASS |
| II. 핵심 로직 테스트 | 응답 정리·제보 검증·한도·날짜·중간값·핸들러 오류 경로를 `node --test`로 | PASS |
| III. 다국어·접근성 | 기존 프로토타입의 한/영 전환·48dp 버튼 유지, 새 문구도 T(ko,en) | PASS |
| IV. 계층 분리 | `api/`(HTTP) → `lib/`(순수 로직·DB 접근) 분리, 의존성 주입 | PASS |
| V. 신뢰할 수 있는 시세 | 품목별 출처·수집일, 제보는 "학생 제보"로 분리, 3건 미만은 건수만 | PASS |
| VI. 개인정보 | EXIF 제거 유지, 코드 해시만 저장, IP 미저장, 사진 미보관 | PASS |
| 공개 웹 서비스와 서버 API | 범용 프록시 제거, 코드·한도 강제, 입력 검증, 매개변수화 쿼리, 스키마 스크립트 | PASS |

설계 후 재확인: PASS.

## Project Structure

```text
specs/002-public-deploy/  spec · plan · research · data-model · contracts/api.md · quickstart · tasks
site/                         # Vercel 프로젝트 루트
├── package.json             # type: module, scripts: test, db:setup
├── vercel.json              # outputDirectory: public, 함수 maxDuration 30
├── public/index.html        # 유학생 도우미 웹앱 (가격 확인 포함)
├── api/                     # Vercel 함수 (HTTP 계층만)
│   ├── health.js  items.js  recognize.js  reports.js
├── lib/                     # 로직
│   ├── http.js              # json 응답, 오류
│   ├── access.js            # 코드 확인·해시, 한국 날짜, 사용량 증가
│   ├── recognition.js       # 지시문, 스키마, OpenAI 호출, 응답 정리
│   ├── reports.js           # 제보 검증, 요약
│   ├── items.js             # 메뉴 조회·행 변환
│   └── db.js                # neon 클라이언트
├── db/ schema.sql  items.json  setup.mjs
└── test/ *.test.mjs  fakes.mjs
```

**Structure Decision**: 기존 `app/`(Flutter, 001)은 그대로 두고, 배포 대상은 새 `site/` 폴더 하나로 한다.

## Complexity Tracking

| 추가 복잡성 | 필요한 이유 | 더 단순한 대안을 거부한 이유 |
|-------------|-------------|------------------------------|
| DB(Neon) 도입 | 제보 저장, 사용량 한도는 여러 요청·인스턴스가 공유하는 상태가 필요 | 메모리 카운터는 서버리스 인스턴스마다 따로라 한도가 지켜지지 않음 |
| 인식 로직을 Node로 다시 구현 | Vercel 함수에서 실행해야 함 | Dart 서버는 Vercel에서 실행 불가 |
