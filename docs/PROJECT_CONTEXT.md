# 스터디 캡슐 옥길 (studycap) — 프로젝트 컨텍스트

이 문서는 다른 에이전트/개발자가 같은 맥락으로 이어서 개발할 수 있도록 현재 상태를 정리한 것입니다. 비밀 값은 적지 않습니다(`.env.local`에만 존재).

## 1. 프로젝트 개요

1인 스터디 카페("스터디 캡슐 옥길") 홍보 사이트 + **주차 시간 자동 등록** 기능.

- **홍보 페이지 `/`**: 스크롤에 따라 3D 캡슐 공간을 둘러보는 체험(react-three-fiber). 3D 스크롤/스탠드 패널 조작부는 건드리지 않는다.
- **주차 등록 `/parking`**: 고객이 전화번호를 입력하면 독서실 관리 프로그램(Pickko)에서 오늘 이용 시간을 계산하고, 차량번호를 입력하면 주차장 프로그램(iParking iMEMBERS)에 무료 할인권으로 주차 시간을 등록한다. 검색 노출 차단(`noindex`). 메인 헤더와 마지막 섹션에서 링크로 연결된다.

## 2. 기술 스택

- Next.js 16 (App Router, Turbopack), React, TypeScript(strict), 경로 별칭 `@/*` → `src/*`
- 배포: Cloudflare Workers (`@opennextjs/cloudflare` 어댑터, `wrangler.jsonc`), 무료 플랜
- 저장소: Upstash Redis(REST, 무료). 환경변수가 없으면 서버 메모리로 대체(로컬 개발용)
- 테스트 프레임워크 없음. `node:assert` 스크립트를 Node의 type stripping으로 실행

## 3. 명령어

```powershell
npm run dev            # 개발 서버 (127.0.0.1:3000)
npm run typecheck      # tsc --noEmit
npm run check:parking  # 단위 테스트 3종 (parking, kv, parking-register)
npm run cf:preview     # Cloudflare 로컬 미리보기
npm run cf:deploy      # 빌드 + Cloudflare 배포 (수동)
```

- `src/lib` 안의 import는 `.ts` 확장자를 붙인다(`allowImportingTsExtensions`). 그래야 `node --experimental-strip-types`로 테스트가 돈다. `@/` 별칭은 Next 앱 코드(`src/app`, `src/components`)에서만 쓴다.
- 코드에 단계 설명 주석을 달지 않는다. 커밋 메시지는 한국어(`feat : ...`, `chore : ...` 형식).

## 4. 배포 방식

- **자동 배포 없음.** GitHub 푸시와 배포는 별개이며, `npm run cf:deploy`로 직접 배포한다(wrangler 로그인 필요).
- Cloudflare에 넣어야 하는 환경변수(비밀 값은 Secret 타입): `PICKKO_ID`, `PICKKO_PW`(갱신 화면용), `CRON_SECRET`(세션 점검 크론 인증), 선택 `SITE_URL`(갱신 링크 주소), 카카오 알림용 `KAKAO_BOT_TOKEN`/`KAKAO_BOT_GROUP_KEY`, `IPARKING_ID`, `IPARKING_PW`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
- 선택 변수: `PICKKO_BASE_URL`(기본 https://www.pickkoadmin.com), `IPARKING_BASE_URL`(기본 https://imembers.iparking.co.kr), `IPARKING_STOR_SEQ`/`IPARKING_PARK_SEQ`(자동 조회 대신 직접 지정), `IPARKING_BODY_KEY`(암호화 키 자동 추출이 막혔을 때, 32바이트 키의 base64).
- Upstash는 **읽기 전용 토큰이 아닌 일반 REST 토큰**을 써야 한다(읽기 전용이면 `NOPERM ... 'incr'`).
- **미검증**: Cloudflare Workers에서 이 앱의 실제 동작, Pickko/iParking이 Cloudflare 출구 IP를 막는지 여부. 배포 후 `/parking` 조회부터 확인한다.

## 5. 주차 등록 기능 — 정책

계정은 모두 **자동화 전용 계정**(직원 계정과 분리)을 쓴다.

1. **시간 계산**: 주차 조회와 등록은 한국시간 01:30부터 다음 날 01:30 직전까지를 한 영업일로 보고, 그 사이에 입실한 기록(`times`) 중 **가장 최근 구간 하나**만 사용. 이용 시간을 초 단위로 받아 10분 단위로 올림하고 10분을 더한다. 예: 1시간 20분→90분, 1시간 20분 1초→100분, 1시간 23분→100분, 3분→20분.
2. **거절 조건**: 입실 중/외출 중(`tmEnd`가 null) → `IN_USE`. 퇴실 후 **15분 초과** → `TOO_LATE`(관리자 문의 안내). 현재 영업일 기록 없음 → `NO_USAGE_TODAY`. 회원 없음/여러 명 → `NOT_FOUND`/`MULTIPLE`.
3. **무료 상품만 사용**: `AAT60F_1`(60분), `AAT30F_1`(30분), `AAT10F_1`(10분)을 탐욕 분해로 조합. 유료 상품(`AAT60P_1`, `AAT30P_1`)은 코드(`apply`/`cancel`)에서 허용목록으로 차단한다. 한 번에 등록하는 최대 시간 제한은 두지 않는다.
4. **차량**: 전체 번호를 입력받고 뒤 4자리로 검색한 뒤 **전체 번호 정확 일치**만 인정. 0건 `CAR_NOT_FOUND`, 2건 이상 `CAR_MULTIPLE`. iParking 차량 목록에서 `TF === "T"`인 차량만 할인 대상(웹앱 동작과 동일).
5. **중복 방지(핵심)**: 같은 이용 구간에 다른 차량번호로 반복 등록하는 것을 막는다. Redis `SET reg:{회원번호}:{구간 시작시각} NX EX 3600`으로 선점하며, **저장소 오류 시 등록하지 않는다(fail closed)**. 실패로 끝나면 선점을 해제해 재시도할 수 있게 한다. 이미 등록 → `ALREADY_REGISTERED`.
6. **기존 할인 확인**: 해당 차량에 이미 할인이 있으면(`apply/list`의 `search_option` 1, 2 합산) `ALREADY_DISCOUNTED`.
7. **재고 확인**: `product/list`(`call_step: 1`)의 `remain_amount`가 필요한 개수보다 적으면 `STOCK_SHORT`.
8. **부분 실패 롤백**: 상품을 순서대로 적용하다 실패하면 이미 적용한 것을 역순으로 `cancel`. 취소까지 실패하면 `ROLLBACK_FAILED`(선점 유지, 관리자 확인 필요).
9. **요청 제한**(Redis 고정 윈도 10분, 저장소 오류 시 조회는 통과): 조회 IP 20/번호 5, 등록 IP 10/번호 3. 번호는 sha256 해시로만 저장(개선 후보: `RATE_LIMIT_SECRET`을 쓴 HMAC).
10. **개인정보**: 전화번호 원문은 저장하지 않는다. 조회 API 응답에는 내부 값(`memberNo`, `segmentStart`)을 싣지 않는다.

## 6. 외부 시스템 연동 메모

### Pickko (독서실 관리자, https://www.pickkoadmin.com) — `src/lib/pickko-client.ts`
- **휴대폰 SMS 인증(MFA)이 필수**다. 아이디·비밀번호 로그인은 `result:true`를 주지만 `pk_mfa_pending` 쿠키만 발급하고(`step=mfa`), 6자리 인증번호(5분 유효)를 `POST /api/v2/login/mfa/verify`로 보내야 `pickko_session` 쿠키(Max-Age 8시간, 사용해도 연장되지 않음)가 생긴다. **서버는 로그인하지 않는다**(문자 폭주 방지).
- 세션 갱신은 **알림 링크의 웹 화면 `/renew?t=토큰`**에서 한다. 토큰은 알림이 갈 때만 발급되어 Redis(`pickko:renew-token`)에 2시간 보관되고, 없거나 틀리면 404이며, 갱신에 성공하면 폐기된다. 관리자별로 휴대폰 번호가 달라 화면에서 **계정(이름)을 고른다**. 계정 목록은 환경변수 `PICKKO_ACCOUNTS`(한 줄 JSON `[{"label","id","pw"}]`, 없으면 `PICKKO_ID`/`PICKKO_PW` 한 계정)이고 화면에는 이름만 보인다. 이름 버튼을 누를 때만 서버가 그 계정으로 Pickko에 로그인(Cloudflare에 필요)하고, 6자리를 입력하면 `pickko_session`을 Redis(`pickko:session`)에 저장한다. 문자 요청 1분 쿨다운, 로그인 실패 10분 잠금, 요청·확인 횟수 제한이 있다. 예비로 로컬 `npm run pickko:auth`도 같은 로직(`pickko-renew.ts`)을 쓴다. 갱신은 하루 3회 정도(예: 08:00, 16:00, 18:00 전후).
- 영업시간은 08:00~익일 01:30(`isServiceOpen`). 영업 외에는 Pickko를 호출하지 않고 `CLOSED`로 안내한다. 영업시간에 세션이 없거나 401이면 `NO_SESSION`(503)으로 안내하고 카카오로 알린다(1시간 중복 방지).
- Cloudflare 크론(10분마다, `worker.ts`의 `scheduled` → `POST /api/internal/pickko-check`)이 만료 30분 전 알림과 세션 없음 알림을 보낸다. `wrangler.jsonc`의 `main`은 `worker.ts`(OpenNext 워커를 감싼 래퍼)다.
- 로그인 실패는 5회 연속이면 10분 잠긴다. `.env.local` 값에 따옴표/`#`/`$`가 섞이지 않았는지 주의.

### iParking iMEMBERS (https://imembers.iparking.co.kr) — `src/lib/iparking-*.ts`
- 요청 본문은 **AES-256-CBC(IV 0, PKCS7)** 로 암호화한 뒤, 64자 줄바꿈 규칙(줄이 하나면 끝에 `\n` 추가, 여러 줄이면 `\n`으로만 연결)을 적용해 base64로 한 번 더 감싼다. 응답은 평문 JSON. 키는 공개 번들(`/assets/index-*.js`)의 `atob("...")` 리터럴(32바이트)에서 **런타임에 추출**한다(`extractBodyKey`). 사이트가 개편되면 이 부분이 깨질 수 있다.
- 헤더: `authorization`(= `access_token`), `X-route-operation`(로그인 응답의 `operaionMappingUuid`, 철자 그대로), `version: 2.0.0`.
- 로그인: `POST /api/oauth/store/authorize` body `{client_id, client_pwd, client_os_type:"WEB", client_device_id:"", client_device_token:"", client_app_type:"imembers"}`, 성공은 `result === "0000"` + `auth_data.access_token`. 세션 만료는 결과 코드 `2031`/`2041`/`1009` 또는 HTTP 403 → 1회 재로그인.
- 매장/주차장 번호(`stor_seq`, `park_seq`)는 **입력값이 아니라 자동 조회**: `store/list/{아이디}`, `parkinglot/list/{stor_seq}`(각각 1건일 때만 확정).
- 엔드포인트: `/api/members/discount/carlist`(차량 검색), `.../apply/list`, `.../product/list`, `.../apply`, `.../cancel`.
- **확인되지 않은 것**: `apply`/`cancel` 성공 시 `result`가 `"0000"`인지(실제 적용 호출을 아직 하지 않았다), `TF === "T"` 차량의 실제 모습(조회 시점에 대상 차량이 없었다).
- 서비스 약관상 허용 여부는 미확인. 업체(iParking 고객센터)에 공식 연동 문의를 권장했다. 사이트 개편 시 깨질 수 있으므로 **관리자 수동 처리 경로를 항상 남긴다**.

## 7. 코드 지도

| 경로 | 역할 |
| --- | --- |
| `src/app/page.tsx`, `src/components/capsule-*.tsx` | 홍보 페이지와 3D 체험 (건드리지 않음) |
| `src/app/globals.css` | 토스 스타일 밝은 테마. 주차 페이지는 `.pk-*` 클래스 |
| `src/app/parking/page.tsx`, `parking-lookup.tsx` | 주차 페이지: 전화번호 조회 → 차량번호 입력 → 확인 → 등록 |
| `src/app/api/parking/lookup/route.ts` | 조회 API (요청 제한 후 `lookupParking`) |
| `src/app/api/parking/register/route.ts` | 등록 API (요청 제한 후 `registerParking`) |
| `src/lib/parking-time.ts` | KST 처리, 등록 분 계산, 15분 창 상수 |
| `src/lib/parking-lookup.ts` | 순수 로직. `PickkoApi` 인터페이스 주입 |
| `src/lib/parking-register.ts` | 순수 로직. `IParkingApi`, claim/release 주입, 롤백 |
| `src/lib/iparking-products.ts` | 무료 상품 허용목록, 분 분해 |
| `src/lib/iparking-crypto.ts` | WebCrypto 암·복호화, 키 추출 |
| `src/lib/iparking-client.ts` | iMEMBERS 클라이언트(서버 전용) |
| `src/lib/pickko-client.ts` | Pickko 클라이언트(서버 전용) |
| `src/lib/kv.ts`, `rate-limit.ts` | Upstash/메모리 저장소, 요청 제한, claim |
| `src/lib/*.check.ts` | 단위 테스트 |

설계 원칙: 외부 시스템 호출은 인터페이스로 주입해서 로직을 순수하게 유지하고, 가짜 구현으로 테스트한다. 서버 전용 클라이언트는 클라이언트 번들에서 import하지 않는다.

## 8. 남은 일 / 주의

- 테스트 차량으로 **실제 등록 → 취소 시험**(적용 후 즉시 취소해 원복). 필요: 주차장에 입차한 차량번호, 오늘 퇴실 처리된 회원 전화번호. 적용 응답 형식 확정 후 `iparking-client.ts`의 성공 판정 보정.
- 퇴실 처리된 회원의 조회 결과(등록 분 계산)를 Pickko 이용로그와 대조 검증.
- Cloudflare 배포 후 동작/IP 차단 여부 확인, Cloudflare에 `IPARKING_ID`/`IPARKING_PW` 추가.
- 같은 번호로 여러 차량을 등록하는 기능은 **의도적으로 미지원**(추후 과제).
- 홍보 페이지 디자인은 토스(toss.im) 헤더 스타일을 참고: 메뉴는 진한 회색 텍스트, 버튼은 옅은 틴트 배경(채움 파란색은 본문 CTA에만).
