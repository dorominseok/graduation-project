# API 명세서
### 운동 습관 분석 기반 맞춤 루틴 추천 헬스 웹앱(PWA)

> 「운동 기록 방식 설계서」 10장 "다음 설계 과제 — API 명세"에 대응하는 산출물이다.
> 작성 시점: 2026년 8월 5주 (프론트–백엔드 연동 직전)
> 개정: 2026-09-02 (LOG-13·14·16 반영) / 2026-09-04 (정합성 정정 — 커밋 `c824be6`)
> 대상 범위: **9월 1~3주 구현분** — 인증·프로필 / 운동 기록 / 통계·분석
> 제외 범위: 뱃지(UC-04), 알림(UC-06) — 별도 명세
> 추가: 친구 그룹(UC-05)은 10장 (2026-10-11, LOG-38)
> 개정: 2026-10-11 하루 기록(LOG-39) — 시작·종료를 없애고 하루에 기록 하나. 6장 대부분, 1.5·3.3·5.5·8.2·8.5·10장. 엔드포인트 46→44개
> 추가: 오늘의 루틴(UC-03-03~06)은 11장 (2026-10-24, LOG-40). 1단계 규칙 루틴 — 엔드포인트 44→52개
> 추가: 종목 기록(5.8, 2026-10-25) — 종목 상세의 최근 기록과 "기록 더보기" 페이지. 엔드포인트 52→53개
> 개정: 2026-11-04 완성된 코드와 대조(LOG-45) — 1.3 인증 예외·403/404, 1.4 페이지 크기, 4.6 훈련 목표, 4.7 함께 지워지는 테이블, 화면이 쓰지 않는 API 표기. 엔드포인트 53개는 컨트롤러와 일치
> 개정: 2026-11-06 훈련 목표 삭제(LOG-46) — `users.goal`을 지우고(`V12`) 4.5·4.6에서 `profile` 객체를 뺐다. 2.4-(2)·9.1·부록 A 갱신
> 추가: 부위별 회복 상태(8.6, 2026-11-10). 엔드포인트 53→54개
> 추가: 알림 설정·푸시 구독(12장, 2026-11-15). 엔드포인트 54→58개
> 개정: 2026-11-16 종목 261종 — 5.6 분류별 종목 수(내전근은 하체), 11.5 교체 순서에 흔한 종목
> 개정: 2026-11-17 잘못된 요청이 500이던 것 — 1.5에 `405 METHOD_NOT_ALLOWED` · `415 UNSUPPORTED_MEDIA_TYPE` 추가, 없는 정렬·범위 밖 날짜는 400, 비밀번호 72바이트(4.1·4.8), 닉네임 공백(4.6), `reps` 상한(6.4), 달력 `year` 범위(6.8), 탈퇴한 사용자의 토큰(4.7)
> 개정: 2026-11-17 보안 점검 — 4.9 구글 계정을 묶을 때 비밀번호 삭제·기존 로그인 끊기, 12.3 푸시 주소 허용 호스트·계정당 10개, 1.5 요청 제한은 인코딩을 푼 경로로
> 추가: 내 종목(5.9, 2026-11-18, 「내종목_설계서」) — 만들기·고치기·지우기. 5.1·5.2·5.3·5.7 보이는 범위와 `mine`, 1.5 새 오류 코드 2개, 4.7 탈퇴, 6.4·7.1·11.5·11.6. 엔드포인트 58→61개
> 추가: 기록 가져오기(13장, 2026-11-19, 「기록가져오기_설계서」) — 다른 앱(바디캘린더) 기록 글 미리보기·저장. 1.5 새 오류 코드 `IMPORT_FORMAT_UNKNOWN`, 4.7 탈퇴, 부록 A. 엔드포인트 61→63개
> 개정: 2026-12-25 코드 리뷰 — 같은 날 일지 나누기·겹치는 일지 고르기(결정 기록 D-28). 13장 `sourceWorkoutId`·`onConflict`·`skipped`, 1.5 새 오류 코드 `IMPORT_CONFLICT`. 세트 순서는 어디서나 저장 순서 — 5.5·5.8·6.4·6.5·7장 세트별 강도. 엔드포인트 수는 그대로
> 개정: 2026-11-20 사용자 요청 — 기록의 종목 순서를 끌어서 바꾼다(V18 `exercise_order`). 6.5·6.6 정렬, 6.9 `exerciseOrder`, 6.13, 9.2. 엔드포인트 수는 그대로
> 개정: 2026-12-02 사용자 요청 — 회복 지도를 남은 피로 %로(결정 기록 D-27). 8.6 `trainedAt`·`fatiguePct`·`recoveredAt`·`recoveryHours`·`routineThresholdPct`(`recoveryDays`·`heavySets`는 없앰), 11장 루틴 설정 `recovery-hours`·`recovery-threshold-pct`
> 개정: 2026-12-02 사용자 요청(친구 피드백) — 몸무게(V25, 결정 기록 D-26). 4.5·4.6 `bodyWeightKg`, 5.1 `ASSISTED_BODYWEIGHT`(보조 무게 + 횟수), 5.5·6.4·6.5·6.11 세트의 `bodyWeightKg`. 엔드포인트 수는 그대로
> 개정: 2026-12-26 코드 리뷰 — 지난 기록의 체중(결정 기록 D-33). API는 그대로고 기록 화면이 쓰는 방식만 바뀌었다 — 4.5·4.6·6.11
> 개정: 2026-12-26 코드 리뷰 — 종목 기록의 회차(결정 기록 D-34). 5.8 `sets[].round`, GTG는 맨 뒤. 5.5는 그대로
> 개정: 2026-12-26 코드 리뷰 — 운동한 날의 기준을 기능마다 적고 문구를 맞췄다(결정 기록 D-35). 6장 머리말·6.6·6.8·8.2·11장·12장 설명, 8.2 `confidence.message`와 11장 `reason`의 글자. 필드·엔드포인트·계산은 그대로
> 개정: 2026-12-26 코드 리뷰 — 분석·루틴의 날 수는 본세트를 한 날만 센다(결정 기록 D-36). 8.2 `confidence`·`frequency`·`basisDays`, 11장 `lowConfidence`의 **값이 달라질 수 있다**(워밍업만 한 날이 있는 사용자). `confidence.message`의 글자. 필드 이름·자료형·엔드포인트는 그대로
> 개정: 2026-12-26 코드 리뷰 — 균형을 반올림하기 전 세트 합으로 판정한다(결정 기록 D-37). 8.3 `ratio`·`verdict`·`biggerSide`의 **값이 달라질 수 있다**. `ratio`가 `ratioThreshold`와 같으면서 `IMBALANCED`일 수 있다. 필드 이름·자료형·엔드포인트는 그대로
> 개정: 2026-12-26 코드 리뷰 — 홈이 응답의 날짜를 쓰는 법(결정 기록 D-38). 6.6·11.3 설명. **API는 그대로**
> 개정: 2026-12-27 코드 리뷰 — 지난 루틴을 가르는 날짜와, 그 거절을 코드로 가릴 수 없다는 것(결정 기록 D-39). 11.5·11.6·11.7 설명. **API는 그대로**
> 개정: 2026-12-27 코드 리뷰 — "이 루틴으로 기록"이 날짜를 주는 것(결정 기록 D-40). 6.2 설명. **API는 그대로**
> 개정: 2026-12-27 코드 리뷰 — 루틴을 고치는 요청이 겹칠 때(결정 기록 D-41). 11.6·11.7 설명. **API는 그대로**
> 개정: 2026-12-28 코드 리뷰 — 늦게 저장되는 옛 요청을 막는 것을 후속 과제로 올림(결정 기록 D-41). 9.1·11.6. **API는 그대로**
> 개정: 2026-12-28 — 루틴을 고칠 때 보던 값을 함께 보낸다(결정 기록 D-43). 11.6 `expectedExerciseIds`·`expectedPlannedSets`, 11.7 `?expectedExerciseId`, 오류 코드 `ROUTINE_ITEM_CHANGED`(409). 모두 선택이라 보내지 않던 화면은 전처럼 된다. 엔드포인트 수와 DB는 그대로
> 개정: 2027-01-01 — 로그아웃 · 비밀번호 변경 · 탈퇴가 다른 사람의 쿠키를 지우지 않는다(결정 기록 D-55). 4.4는 쿠키가 다른 사람의 것이면 `Set-Cookie`를 보내지 않고, 4.7 · 4.8은 늘 보내지 않는다. 상태 코드 · 본문 · 엔드포인트 수 · DB는 그대로
> 추가: 2026-12-31 — 세트별 RIR(V27, 결정 기록 D-44, 「RIR_피로도_회복_설계서」 2장). 6.4 · 6.11 `manualRir` · `toFailure`, 6.4 · 6.5 · 6.11 응답의 세트에 `manualRir` · `toFailure` · `effectiveRir`. 모두 선택이라 보내지 않던 화면은 전처럼 된다. 직전 기록 · 종목 기록 · 그룹에는 없다. 엔드포인트 수는 그대로
> 추가: 2026-12-31 — RIR 설정 둘과 지난 기록의 RIR(V28, 결정 기록 D-47\~D-49, 「RIR_피로도_회복_설계서」 4장). 4.5 · 4.6 `rirQuickInput` · `rirLastReference`, 5.5 · 5.8 세트의 `effectiveRir`. 모두 더한 칸이라 읽지 않거나 보내지 않던 화면은 전처럼 된다. 그룹에는 없다. 엔드포인트 수는 그대로
> 개정: 2026-12-25 코드 리뷰 — 가져오기가 직접 고친 하루 시간을 지우지 않고, 번호 없던 기록과 일부만 같으면 묻고, 한 회차에 합쳐진 옛 일지들의 시간을 합으로 채운다(결정 기록 D-30). 6.9, 13.2
> 개정: 2026-12-25 코드 리뷰 — 한 글에 되풀이된 일지(결정 기록 D-31). 13.1 `repeated`·`days[].conflict`·번호가 같은데 내용이 다르면 `400`·읽는 규칙, 13.2 번호 없는 같은 날짜·운동 시간이 다르거나 어느 회차인지 모르면 `409`
> 개정: 2026-12-26 가져온 세트의 운동 시각(결정 기록 D-32) — 8.6 `trainedAt`이 정오가 아니라 그날 18시, 그날 오전에 가져왔으면 가져온 시각. `trainedAt`·`recoveredAt`은 언제 물어도 같고, 오늘 18시로 본 기록은 18시 전에 아직 오지 않은 시각일 수 있다(전에는 묻는 시각으로 잘랐다). 11장 루틴의 회복 제외도 같다. 13.2 저장 시각은 그대로. 필드·엔드포인트는 그대로
> 개정: 2026-12-25 가져온 회차의 운동 시간(V26, 결정 기록 D-29) — 6.5 `startedAt`·`durationSec`·`rounds`, 6.9, 13.2. 엔드포인트 수는 그대로
> 개정: 2026-11-28 사용자 요청 — GTG(회차 0, V24, 결정 기록 D-23). 5.5 `?gtg`, 6.4 `round` 0~20, 6.5 GTG 카드는 맨 뒤·운동 시간 제외·`rounds[]`의 GTG는 시각·시간 `null`, 6.13 `?round=0`, 8.2 GTG 제외(회복·균형·1RM 추이·그날 강도·루틴도), 11장 `doneSets`. 엔드포인트 수는 그대로
> 개정: 2026-11-28 사용자 요청 — 하루 기록 안의 회차(V23 `round_no`·`card_order`, 결정 기록 D-22). 6.4 `round`, 6.5 `exercises[].round`·`cardOrder`·`rounds`, 6.9 `cardOrder`, 6.13 `?round`, 10장 멤버의 하루 기록, 13장 같은 날 가져오기. 엔드포인트 수는 그대로
> 개정: 2026-11-20 사용자 요청 — 기록 화면의 "운동 일지 보기"(그룹 멤버의 하루 기록과 같은 모양으로 내 기록). 6.5 `exercises[].exerciseNameEn`
> 개정: 2026-11-20 실제 일지 — 13.1 바디캘린더 `실패` 세트(`FAIL`, 해낸 횟수의 본세트), 부록 A
> 추가: 2026-11-20 운동 부위 "목"(사용자 요청, V19) — 종목 13종(274종). 3.2·5.1·5.6 분류 14종, 8.1 표시만에 `neck`, 8.6 회복에서 뺌, 부록 A `bodyPart`·`displayOnly`
> 개정: 2026-11-28 사용자 요청 — 리마인더 본문 최소화, 주간 요약 멈춤(D-20). 시각 DB 제약도 하루 내내(V22)
> 개정: 2026-11-28 사용자 요청 — 알림의 조용한 시간(22:00\~08:00)을 뺐다. 11장 알림 설정 시각은 하루 내내 30분 단위
> 개정: 2026-11-28 사용자 요청 — 실패 세트(V21, 결정 기록 D-15). 세트에 `targetReps`(6.4 저장·6.11 수정 — `0`이면 지움·응답·5.5·5.8·7.2·12장 멤버 하루 기록), 13.1 `FAIL`은 실패 세트로
> 개정: 2026-11-27 사용자 요청 — 목을 회복 지도의 앞·뒤 그림에 따로 칠한다(V20). 주동근 `front neck`·`back neck`(5.6), 판정 부위 `NECK_FRONT`·`NECK_REAR`(8.1 표시만·8.6 회복 13개·부록 A), 내 종목 `legSide` → `side`(5.9, 하체·목, 예전 이름도 받음)

---

## 0. 문서 개요

### 0.1 이 명세가 다루는 것

| 영역 | 유스케이스 | 절 |
|---|---|---|
| 인증·프로필 | UC-01-01 ~ UC-01-05 | 4장 |
| 운동 종목 조회 | UC-02-05 | 5장 |
| 운동 기록 (세션·세트) | UC-02-01, UC-02-02, UC-02-03, UC-02-06 | 6장 |
| 통계 (1RM 추이, 세트별 강도) | UC-02-04 | 7장 |
| 약점·불균형 분석 | UC-03-01, UC-03-02 | 8장 |
| 친구 그룹 | UC-05-01 ~ UC-05-07 | 10장 |
| 오늘의 루틴 (추천·후보정·만족도) | UC-03-03 ~ UC-03-06 | 11장 |
| 다른 앱 기록 가져오기 | — (사용 후기 요청) | 13장 |

### 0.2 설계 결정 반영 대응표

본 명세가 반영한 상위 설계 결정과 해당 위치는 다음과 같다. 각 항목의 근거는 참조 문서에 있으며 여기서는 반복하지 않는다.

| 설계 결정 | 출처 | 반영 위치 |
|---|---|---|
| 세트는 완료 체크 시점에만 INSERT (계획 행 미저장, `is_completed` 없음) | 기록 방식 3.3, LOG-05 | 6.4 세트 저장 |
| 기록은 사용자의 하루에 하나, 시작·종료 없음 (~~DRAFT / DONE~~). 목록·달력·그룹은 세트가 있는 날을, 분석·루틴은 본세트를 한 날을, 리마인더는 일반 운동을 기록한 날(워밍업만 해도)을 센다 | 기록 방식 2.1·5.1, LOG-39, 결정 기록 D-35·D-36 | 6.1·6.2, 8장 집계 조건 |
| 볼륨 집계는 본세트만 (`is_warmup = false`) | 분석 1.2, LOG-02 | 8.2 |
| GTG(회차 0)는 운동 시간·분석·직전 기록에서 뺀다 | 결정 기록 D-23 | 5.5, 6.5, 8.2 |
| 사후 입력은 볼륨에 포함, 시간 집계에서만 제외 (그 날짜에 시작하지 않은 구간은 시간에서 빠진다) | 기록 방식 4.3, LOG-39 | 6.5, 8.2 |
| 운동 시간은 세트 저장 시각으로 읽을 때 계산 (30분 넘는 공백에서 구간 분할, 하루 4시간 상한) | 기록 방식 4.2, LOG-39 | 6.5, 8.5 |
| 추정 1RM은 `WEIGHT_REPS` 종목의 `reps ≤ 12` 세트, 일자별 최댓값 | 분석 1.3, LOG-07 | 7.1, 8.5 |
| 판정 부위 `primary_muscle` 기반 9종, 화면 표시는 상위 6종 / 하위 9종 2계층 | 분석 2.3·2.4, LOG-09·LOG-10 | 8.1, 8.2 |
| 판정 결과는 서버가 완성해서 내려줌 (화면이 합산·분류하지 않음) | LOG-10 | 8.2 |
| 최근 4주에 본세트를 한 날 수가 임계 미만이면 신뢰도 낮음 표시 | 기록 방식 5.5 | 8.2 `confidence` |
| 균형 판정: 밀기/당기기·상하체, 큰 쪽 ÷ 작은 쪽 2배 초과 시 경고 | 분석 4.2·4.3 | 8.3 |

---

## 1. 공통 규약

### 1.1 Base URL / 버전

```
https://{host}/api/v1
```

- URL 경로에 버전을 둔다(`/api/v1`). 9월 범위는 모두 `v1`이다.
- 이 명세의 모든 상대 경로는 `/api/v1`을 생략한 표기이다. 예: `POST /auth/login` = `POST /api/v1/auth/login`

### 1.2 요청·응답 형식

| 항목 | 규칙 |
|---|---|
| 형식 | JSON (`Content-Type: application/json; charset=UTF-8`) |
| 필드 명명 | `camelCase` (예: `weightKg`, `performedOn`) |
| 문자 인코딩 | UTF-8 |
| 날짜 | `YYYY-MM-DD` (예: `2026-09-01`) |
| 주 시작 요일 | **월요일** (ISO 8601). 홈 주간 집계·기록 캘린더·"이번 주" 표기가 모두 이 기준을 쓴다. 분석 API의 4주 집계는 요일과 무관한 28일 롤링이므로 이 규정의 영향을 받지 않는다 |
| 날짜·시각 | ISO 8601 오프셋 포함 (예: `2026-09-01T19:32:11+09:00`). 서버 타임존 `Asia/Seoul` (`application.yaml`의 `spring.jackson.time-zone`) |
| 숫자 ID | JSON number (`BIGSERIAL`, 2^53 미만이므로 정밀도 문제 없음) |
| 중량 | `weightKg` — 소수 2자리까지 (`NUMERIC(6,2)`, 예: `62.5`, `62.25`) |
| null 필드 | 값이 없으면 키를 포함하고 `null`. 키 자체를 생략하지 않는다 |

### 1.3 인증

- `POST /auth/signup`·`/auth/login`·`/auth/google`·`/auth/refresh`와 `GET /exercises`, `GET /exercises/{id}`·`/exercises/categories`·`/exercises/groups`, `GET /actuator/health`를 제외한 모든 엔드포인트는 인증이 필요하다(부록 B). `POST /auth/logout`은 인증이 필요하다.
- 요청 헤더에 액세스 토큰을 담는다.

```
Authorization: Bearer {accessToken}
```

- 토큰이 없거나 만료·변조된 경우 `401`을 반환한다(1.5의 에러 코드 참조).
- 사용자는 자신의 리소스에만 접근할 수 있다. 타 사용자의 기록·세트·루틴을 가리키면 **`404 RESOURCE_NOT_FOUND`**다 — 남의 리소스가 있는지조차 드러내지 않는다(소유자 조건으로 조회). `403 ACCESS_DENIED`는 그룹에서 방장만 할 수 있는 동작에만 쓴다(10장).

상세한 인증 방식(JWT 채택 근거, 토큰 정책)은 **2장**에 있다.

### 1.4 페이지네이션

목록 조회는 offset 기반 페이지네이션을 쓴다.

| 쿼리 파라미터 | 기본값 | 설명 |
|---|---|---|
| `page` | `0` | 0-기반 페이지 번호 |
| `size` | `20` | 페이지 크기 (상한은 Spring 기본값 2000 — 처음 정한 100 상한은 두지 않았다, LOG-45) |
| `sort` | 엔드포인트별 지정 | 예: `performedOn,desc` |

응답 공통 형태:

```json
{
  "content": [ /* 항목 배열 */ ],
  "page": {
    "number": 0,
    "size": 20,
    "totalElements": 137,
    "totalPages": 7,
    "first": true,
    "last": false
  }
}
```

### 1.5 에러 응답 형식 (통일안)

모든 4xx·5xx 응답은 아래 단일 구조를 따른다. 성공 응답에는 이 envelope를 쓰지 않는다(리소스를 그대로 반환).

```json
{
  "timestamp": "2026-09-01T10:00:00+09:00",
  "path": "/api/v1/workout-sessions/55/sets",
  "status": 400,
  "code": "INVALID_MEASURE_INPUT",
  "message": "이 종목은 중량과 횟수가 필요합니다.",
  "errors": [
    { "field": "reps", "reason": "필수 항목입니다." }
  ],
  "traceId": "b1e9c7a2f04b4e1d"
}
```

| 필드 | 필수 | 설명 |
|---|---|---|
| `timestamp` | ✔ | 오류 발생 시각 (ISO 8601) |
| `path` | ✔ | 요청 경로 |
| `status` | ✔ | HTTP 상태 코드 (숫자) |
| `code` | ✔ | 애플리케이션 오류 코드 (아래 표의 enum). 클라이언트 분기는 이 값으로 한다 |
| `message` | ✔ | 사용자 노출 가능한 한국어 메시지 |
| `errors` | — | 필드 단위 검증 오류 목록. 필드 오류가 아닌 경우 키 생략 |
| `traceId` | — | 서버 로그 상관 추적용 ID (지원 시) |

**HTTP 상태와 오류 코드**

| HTTP | `code` | 발생 상황 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | 필수값 누락, 형식 오류, 범위 초과 (`errors` 포함). 없는 정렬 기준(`sort=nope` → `errors[].field`가 `sort`), DB가 담지 못하는 값(예: 9억 년의 날짜 — `errors` 없이)도 |
| 400 | `INVALID_MEASURE_INPUT` | 종목의 `measureType`에 맞지 않는 세트 입력 (5.1·6.4 참조) |
| 400 | `INVALID_DATE_RANGE` | `from > to`, 미래 날짜 등 |
| 400 | `IMPORT_FORMAT_UNKNOWN` | 붙여넣은 글에 바디캘린더 날짜 줄이 하나도 없음 (13.1) |
| 401 | `AUTHENTICATION_REQUIRED` | `Authorization` 헤더 없음 |
| 401 | `INVALID_CREDENTIALS` | 로그인 시 이메일·비밀번호 불일치 |
| 401 | `TOKEN_EXPIRED` | 액세스 토큰 만료 → 클라이언트는 `/auth/refresh` 시도 |
| 401 | `TOKEN_INVALID` | 서명 불일치·형식 오류·폐기된 토큰 |
| 401 | `GOOGLE_LOGIN_FAILED` | 구글 ID 토큰 검증 실패, 또는 구글이 확인하지 않은 이메일 (4.9, LOG-37) |
| 403 | `ACCESS_DENIED` | 방장 전용 동작을 멤버가 시도 (10장). 타 사용자 리소스는 `404` (1.3) |
| 404 | `RESOURCE_NOT_FOUND` | 대상 리소스 없음 |
| 405 | `METHOD_NOT_ALLOWED` | 그 주소에 없는 메서드(예: `DELETE /workout-sessions`). `Allow` 헤더에 쓸 수 있는 메서드 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 본문이 JSON이 아님(예: `Content-Type: text/plain`) |
| 409 | `EMAIL_ALREADY_EXISTS` | 회원가입 이메일 중복. 구글 로그인에서 그 이메일이 이미 다른 구글 계정에 묶여 있을 때도 (4.9) |
| 409 | `DAY_ALREADY_RECORDED` | 기록의 날짜를 옮기려는데 그 날짜에 기록이 이미 있음 (6.9, LOG-39) |
| 409 | `IMPORT_CONFLICT` | 가져올 일지가 전에 가져온 기록과 겹치는데 같은 일지인지 알 수 없음(`errors`에 `days[i]`), 또는 그날 20회차가 다 참 (13.2, D-28) |
| 409 | `GROUP_LIMIT_EXCEEDED` | 그룹 인원 20명 또는 한 사람의 그룹 10개 초과 (10장) |
| 409 | `ROUTINE_FEEDBACK_EXISTS` | 이미 만족도를 답했거나 건너뛴 루틴 (11.8) |
| 409 | `ROUTINE_ITEM_CHANGED` | 루틴 항목이 고칠 때 보던 것과 다르거나 그사이 빠짐. 아무것도 바꾸지 않았다. 다시 읽고 사용자가 새로 고치게 한다 — 그대로 다시 보내지 않는다 (11.6·11.7, D-43) |
| 409 | `EXERCISE_NAME_TAKEN` | 내 종목 이름이 기본 종목이나 내 다른 종목과 겹침 (5.9) |
| 409 | `EXERCISE_LIMIT_EXCEEDED` | 내 종목 100개 초과 (5.9) |
| 429 | `RATE_LIMITED` | 요청 한도 초과 — 로그인·가입·구글 로그인만 IP마다 센다(아래). `Retry-After` 헤더에 다시 해도 되는 초 |
| 500 | `INTERNAL_ERROR` | 서버 내부 오류 |

**요청 횟수 제한** — 로그인 없이 부를 수 있는 인증 API만 IP마다 센다. 한도를 넘으면 컨트롤러까지 가지 않고 `429 RATE_LIMITED`와 `Retry-After`(초)를 준다. 운영(prod)에서만 켜고, 값은 `app.rate-limit.*`로 바꾼다. 경로는 퍼센트 인코딩을 푼 뒤 비교한다 — `/auth/%6Cogin`도 `/auth/login`으로 센다.

| 엔드포인트 | 한도 | 막는 것 |
|---|---|---|
| `POST /auth/login` | 1분에 20회 | 비밀번호 대입 |
| `POST /auth/signup` | 1시간에 20회 | 계정 대량 생성 — 계정마다 오늘 루틴 LLM이 한 번 불린다 |
| `POST /auth/google` | 1분에 20회 | 처음 로그인하면 가입이 된다 |

> 한꺼번에 20회까지 되고, 다 쓰면 간격(1분 한도는 3초, 1시간 한도는 3분)마다 한 번씩 다시 생긴다. 학교·회사 와이파이는 여러 사람이 IP 하나를 같이 쓰므로 사람 손으로는 걸리지 않게 넉넉히 두었다. 토큰 재발급(`/auth/refresh`)은 앱이 알아서 부르는 요청이라 세지 않는다. IP는 Caddy가 넘긴 `X-Forwarded-For`다(내부망에서 온 값만 믿는다). 서버 메모리에 세므로 재시작하면 처음부터 센다.

> 구현: Spring `@RestControllerAdvice`로 `MethodArgumentNotValidException`, 커스텀 `ApiException`(→ `code` 보유), `AuthenticationException` 등을 위 구조로 직렬화하는 단일 핸들러를 둔다.

---

## 2. 인증 방식 결정 (JWT vs 세션)

### 2.1 두 선택지

| | 세션 쿠키 (서버 세션) | JWT (토큰) |
|---|---|---|
| 상태 저장 | 서버가 세션 저장소 보유 (인메모리 / DB / Redis) | 서버 무상태, 토큰 자체에 클레임 |
| 무효화(로그아웃·강제 만료) | 즉시 (세션 삭제) | 어려움 — 만료까지 유효. 폐기 목록·짧은 TTL로 보완 |
| 확장(다중 인스턴스) | 세션 공유 저장소 또는 sticky session 필요 | 서버 간 공유 불필요 |
| **재배포 영향** | 인메모리 세션이면 배포 때마다 전원 로그아웃 | 영향 없음 (서버가 서명 키만 유지) |
| CSRF | 쿠키 자동 전송 → CSRF 토큰 방어 필요 | `Authorization` 헤더 사용 시 CSRF 비해당 |
| XSS 시 토큰 탈취 | `HttpOnly` 쿠키면 JS 접근 불가 | 액세스 토큰을 JS가 다루면 탈취 위험 |
| React SPA / PWA 궁합 | 가능하나 쿠키·CORS·CSRF 설정 부담 | SPA에서 널리 쓰는 방식, 헤더로 단순 |
| 구현량 | Spring Security 기본 + 세션 저장소 | 필터·토큰 발급/검증·리프레시 로직 직접 구현 |

### 2.2 결정 — **JWT (액세스 + 리프레시)**

이 프로젝트 조건에서 JWT를 채택한다. 결정적 근거는 **배포 방식**이다.

- **GitHub Actions로 EC2에 잦은 재배포**를 한다. 인메모리 세션이면 배포할 때마다 실사용자 검증에 참여하는 지인 약 10명이 전부 로그아웃된다. JWT는 서버가 서명 키만 유지하면 되므로 재배포와 무관하다.
- **React SPA + PWA**에서 `Authorization: Bearer` 헤더 방식이 표준적이고, 쿠키·CSRF·CORS 조합보다 설정이 단순하다.
- 스택에 **Redis가 없고** 세션 공유 저장소를 새로 도입하기엔 범위 대비 과하다. 향후 EC2를 오토스케일로 늘려도 JWT는 변경이 없다.

무효화가 어렵다는 JWT의 약점은 아래 정책으로 보완한다.

### 2.3 토큰 정책

| 토큰 | 형식 | 만료 | 저장 위치 (클라이언트) | 용도 |
|---|---|---|---|---|
| 액세스 토큰 | JWT (HS256 서명) | **30분** | 메모리 (JS 변수 / 상태). `localStorage` 지양 | API 호출 시 `Authorization` 헤더 |
| 리프레시 토큰 | 불투명 문자열(랜덤 256bit) | **14일** | `HttpOnly; Secure; SameSite=Strict` 쿠키 | 액세스 토큰 재발급 |

- **액세스 토큰 클레임**: `sub`(userId), `email`, `iat`, `exp`. 최소한만 담는다. 서버는 매 요청에서 서명·만료만 검증하고 DB 조회를 하지 않는다.
- **리프레시 토큰은 DB에 저장**한다(2.4의 `refresh_tokens` 테이블). 재발급 시 **회전(rotation)**: 기존 토큰을 폐기하고 새 토큰을 발급한다. 재사용이 감지되면 해당 사용자의 모든 리프레시 토큰을 폐기한다 — 다만 폐기 직후 유예 창(기본 30초) 안의 재사용은 동시 재발급으로 보고 그 요청만 거부한다(4.3, LOG-16).
- **로그아웃**: 서버가 리프레시 토큰에 **폐기 표시**(`revoked_at`)를 남기고 쿠키를 만료시킨다. 쿠키가 다른 사람의 것이면 둘 다 그대로 둔다(4.4). 행을 지우지 않는 이유는 재사용 감지 때문이다 — 삭제하면 되돌아온 토큰이 "DB에 없음"과 구별되지 않아 탈취를 판별할 수 없다. 액세스 토큰은 남은 만료 시간(최대 30분) 동안 유효하다 — 이 시간 창은 감수한다.
- **무엇이 바로 끝나고 무엇이 남는가**

  | | 리프레시 토큰(DB) | 액세스 토큰(JWT) | 이 브라우저의 쿠키 |
  |---|---|---|---|
  | 로그아웃 | 이 기기의 것만 바로 끝난다 | 만료까지(최대 30분) 쓸 수 있다 | 본인 것이면 지운다 |
  | 비밀번호 변경 | 이 사람의 모든 기기가 바로 끝난다 | 위와 같다. 다른 기기는 만료된 뒤 로그인 화면으로 간다 | 답은 건드리지 않는다. 화면이 이어서 부르는 로그아웃이 지운다 |
  | 회원 탈퇴 | 행이 함께 지워진다 | 형식은 맞지만 사용자가 없어 `401` | 답은 건드리지 않는다. 다음에 열 때의 재발급이 `401`로 지운다 |

- **서명 키**는 환경변수(`JWT_SECRET`)로 주입한다. `.env.example`에 항목을 추가한다.
- 재발급 시 새 리프레시 토큰의 만료가 다시 14일로 잡힌다. **계속 쓰는 사용자는 로그인이 끊기지 않는다** — 회전은 로그인 유지 기간을 줄이지 않는다.

### 2.4 필요한 스키마 추가

9월 1주에 아래 네 항목을 담은 마이그레이션 `V3__auth_profile_exercise_meta.sql`을 만든다. `V1__init.sql`에 없는 항목이며, `V2`는 이미 `equipment` 제약에 사용됨. (2·3번은 인증과 무관하지만, 종목 데이터·9월 화면이 의존하므로 같은 마이그레이션에서 함께 처리한다.)

> **확인 완료**: `workout_sessions.memo`(TEXT)와 `duration_override_sec`(INT)는 `V1__init.sql`에 이미 존재한다. 6.9의 메모·시간 수동 보정은 추가 스키마 없이 동작한다.

**(1) `refresh_tokens` — 신규 테이블**

| 컬럼 | 타입 | 설명 |
|---|---|---|
| `id` | BIGSERIAL PK | |
| `user_id` | BIGINT FK → users ON DELETE CASCADE | |
| `token_hash` | VARCHAR(64) NOT NULL UNIQUE | 원문 대신 SHA-256 해시 저장 |
| `expires_at` | TIMESTAMPTZ NOT NULL | |
| `revoked_at` | TIMESTAMPTZ NULL | 회전·로그아웃 시 기록 |
| `created_at` | TIMESTAMPTZ NOT NULL DEFAULT now() | |

**(2) `users` 프로필 컬럼 — 기존 테이블 확장**

> **삭제 (2026-11-06, LOG-46)**: `goal` 컬럼은 `V12`에서 지웠다. 루틴이 반복 범위를 측정 유형으로 정하게 되면서(2026-09-20) 읽는 곳이 없었다. 아래는 `V3` 당시의 결정 기록이다.

`users`에는 현재 `email / password_hash / nickname`만 있다. 프로필 항목 **훈련 목표 1종**을 위해 컬럼을 추가한다.

| 컬럼 | 타입 | 설명 |
|---|---|---|
| `goal` | VARCHAR(20) NULL | `STRENGTH` / `HYPERTROPHY` / `ENDURANCE` / `GENERAL_FITNESS` |

> 컬럼 하나이므로 별도 `user_profiles` 테이블을 두지 않고 `users`에 인라인한다. 회원가입 후 선택 입력이므로 NULL 허용.

> **프로필은 훈련 목표 1종이다 — 키·체중·경력을 모두 제외한다.**
>
> 판단 기준은 LOG-08이 `equipment`를 미리 확보할 때 쓴 **비용 비대칭**이다. 종목 데이터는 나중에 컬럼을 추가하면 800여 종목을 재검토해야 하므로 미리 넣는 것이 옳았다. 반면 **프로필 컬럼에는 그 비대칭이 없다** — 필요해지면 NULL 허용 컬럼 하나와 폼 필드 하나를 추가하면 되고, 소급해서 채워야 할 과거 데이터도 없다. 미리 확보할 이유가 성립하지 않는다.
>
> - `experience_level`(경력): 분석 판정이 ACSM 절대 기준을 따라 경력을 참조하지 않고, 예상되는 사용처가 없다.
> - `height_cm`(키): **어떤 로직도 참조하지 않는다.** BMI 등 체중 관리 지표는 이 앱의 범위 밖이다(목표축을 체중이 아닌 훈련 목표로 교체했다).
> - `weight_kg`(체중): 예상 사용처는 `WEIGHTED_BODYWEIGHT` 종목의 실제 부하 산출뿐인데 해당 종목이 **109종 중 2종**(중량 풀업·중량 벤치 딥스)이고, 단일 스냅샷이라 과거 기록에 소급 적용하면 부정확하다. 실제로 쓰려면 체중 이력 테이블이 필요하다.
> - `goal`(훈련 목표): **존치.** 루틴 추천의 출력 형식이 "운동명·세트·**반복 횟수**·순서"(기능명세 2.1)인데, 반복 횟수와 강도 범위는 ACSM이 목표별로 다르게 제시한다. 목표를 모르면 정할 근거가 없다. 셋 중 유일하게 출력이 그 값을 요구한다.
>
> 지인 10명에게 배포하면서 **쓰지 않을 신체 정보를 수집하지 않는다**는 점도 함께 고려했다.
>
> **UC-01-03·계획서가 명시한 프로필 항목("키/체중/경력/목표")과 다르며**, 경력 제외는 LOG-11에, 키·체중 제외는 LOG-14에 기록한다.

**(3) `exercises.delt_region` — 기존 테이블 확장**

`primaryMuscle = shoulders`인 종목을 `DELT_FRONT` / `DELT_REAR`로 나누는 근거 컬럼(8.1). 이 분류는 8월 8일 종목 정제 때 이미 판단이 끝났고(LOG-09: `DELT_FRONT` 10종목 / `DELT_REAR` 3종목), 저장할 자리만 없었다. 폴백(전량 `DELT_FRONT` 집계)을 쓰면 전 사용자에게 "어깨(뒤) 부족"과 당기기 불균형 경고가 상시 뜨므로 — LOG-09가 전완을 판정에서 뺀 이유와 같은 상황 — 10월로 미루지 않고 여기서 확보한다.

| 컬럼 | 타입 | 설명 |
|---|---|---|
| `delt_region` | VARCHAR(10) NULL | `FRONT` / `REAR`. `primary_muscle = 'shoulders'`인 종목에만 값. 그 외 종목은 NULL |

`primary_muscle = 'shoulders'`인 13개 종목에만 값을 채운다. 배분 기준은 LOG-09의 "어깨 전·측면·후면 분리 방식" 표(오버헤드 프레스·전면 레이즈·측면 레이즈 → `FRONT`, 후면 델트 → `REAR`)를 따른다.

**(4) `user_favorite_exercises` — 신규 테이블**

종목 즐겨찾기 별표(기록 방식 3.4). 이력 기반 "최근 사용"과 별개로, 사용자가 직접 토글하는 값이므로 저장이 필요하다.

| 컬럼 | 타입 | 설명 |
|---|---|---|
| `id` | BIGSERIAL PK | |
| `user_id` | BIGINT FK → users ON DELETE CASCADE | |
| `exercise_id` | BIGINT FK → exercises ON DELETE CASCADE | |
| `created_at` | TIMESTAMPTZ NOT NULL DEFAULT now() | 즐겨찾기 탭 정렬 기준 |

- `UNIQUE (user_id, exercise_id)` — 중복 방지
- 인덱스: `(user_id, created_at DESC)` — 즐겨찾기 탭 조회

---

## 3. 엔드포인트 목록

### 3.1 인증·프로필

| 메서드 | 경로 | 설명 | 인증 |
|---|---|---|---|
| POST | `/auth/signup` | 회원가입 (가입 후 토큰 발급) — 2026-11-27부터 화면에서 쓰지 않음(D-21) | — |
| POST | `/auth/login` | 로그인 — 2026-11-27부터 화면에서 쓰지 않음(D-21) | — |
| POST | `/auth/google` | **구글 로그인** (처음이면 가입까지, LOG-37) | — |
| POST | `/auth/refresh` | 액세스 토큰 재발급 (리프레시 쿠키 사용) | 쿠키 |
| POST | `/auth/logout` | 로그아웃 (리프레시 토큰 폐기) | ✔ |
| GET | `/users/me` | 내 프로필 조회 | ✔ |
| PATCH | `/users/me` | 닉네임 · 몸무게 · RIR 설정 수정 | ✔ |
| PATCH | `/users/me/password` | 비밀번호 변경 (현재 비밀번호 확인) | ✔ |
| DELETE | `/users/me` | **회원 탈퇴** (계정·기록 전부 삭제) | ✔ |

### 3.2 운동 종목

| 메서드 | 경로 | 설명 | 인증 |
|---|---|---|---|
| GET | `/exercises` | 종목 목록·검색 (필터·페이지네이션, `favorite` 필터) | — |
| GET | `/exercises/{id}` | 종목 단건 조회 | — |
| GET | `/exercises/categories` | 종목 고르기 1단계 — 분류 14종과 종목 수 (5.6) | — |
| GET | `/exercises/groups` | 종목 고르기 2단계 — 한 분류의 계열 목록 (5.7) | — |
| GET | `/exercises/{id}/last-performance` | 이 종목의 **직전 수행 기록** (종목 프리필용) | ✔ |
| GET | `/exercises/{id}/history` | 이 종목의 **날짜별 기록** (종목 상세·종목 기록 페이지) | ✔ |
| POST | `/exercises` | **내 종목** 만들기 (5.9) | ✔ |
| PUT | `/exercises/{id}` | 내 종목 고치기 (5.9) | ✔ |
| DELETE | `/exercises/{id}` | 내 종목 지우기 — 기록이 있으면 숨김 (5.9) | ✔ |
| PUT | `/users/me/favorite-exercises/{exerciseId}` | 즐겨찾기 추가 (멱등) | ✔ |
| DELETE | `/users/me/favorite-exercises/{exerciseId}` | 즐겨찾기 해제 (멱등) | ✔ |

### 3.3 운동 기록 (하루 기록·세트)

| 메서드 | 경로 | 설명 | 인증 |
|---|---|---|---|
| POST | `/workout-sessions` | **그날 기록 열기** — 없으면 만들고 있으면 그 기록 (LOG-39) | ✔ |
| GET | `/workout-sessions` | 히스토리 목록 (운동한 날, 기간·종목 필터) | ✔ |
| GET | `/workout-sessions/calendar` | 월별 운동일 요약 (캘린더 렌더링용) | ✔ |
| GET | `/workout-sessions/{id}` | 하루 기록 상세 (세트 포함) | ✔ |
| PATCH | `/workout-sessions/{id}` | 메모·날짜·시간 수동 보정 수정 | ✔ |
| DELETE | `/workout-sessions/{id}` | 하루 기록 삭제 (세트 포함 CASCADE) | ✔ |
| POST | `/workout-sessions/{id}/sets` | 세트 저장 (완료 체크 시점) | ✔ |
| PATCH | `/workout-sessions/{id}/sets/{setId}` | 세트 수정 | ✔ |
| DELETE | `/workout-sessions/{id}/sets/{setId}` | 세트 삭제 | ✔ |
| DELETE | `/workout-sessions/{id}/exercises/{exerciseId}` | 카드(종목, 회차) 단위 삭제 (LOG-22, `?round`) | ✔ |

> ~~`POST /workout-sessions/{id}/complete`~~(세션 종료), ~~`GET /workout-sessions/current`~~(진행 중 세션)는 **삭제했다**(LOG-39). 종료가 없어 둘 다 할 일이 없다.

### 3.4 통계

| 메서드 | 경로 | 설명 | 인증 |
|---|---|---|---|
| GET | `/stats/one-rm-trend` | 종목별 추정 1RM(kg) 날짜별 추이 | ✔ |
| GET | `/stats/session-intensity/{sessionId}` | 특정 세션의 세트별 강도(%) 스냅샷 | ✔ |

### 3.5 분석

| 메서드 | 경로 | 설명 | 인증 |
|---|---|---|---|
| GET | `/analysis/muscle-volume` | 부위별 볼륨·부족 판정 (2계층) + 신뢰도 | ✔ |
| GET | `/analysis/balance` | 밀기/당기기·상하체 균형 판정 | ✔ |
| GET | `/analysis/recovery` | **부위별 회복 상태** 4단계 — 분석 탭 회복 지도 (8.6) | ✔ |

### 3.6 친구 그룹 (10장, LOG-38)

| 메서드 | 경로 | 설명 | 인증 |
|---|---|---|---|
| POST | `/groups` | 그룹 만들기 (만든 사람이 방장) | ✔ |
| GET | `/groups` | 내 그룹 목록 | ✔ |
| GET | `/groups/{groupId}` | 그룹 상세 — 멤버별 오늘·이번 주 | ✔ 멤버 |
| PATCH | `/groups/{groupId}` | 이름 바꾸기 | ✔ 방장 |
| DELETE | `/groups/{groupId}` | 그룹 삭제 | ✔ 방장 |
| POST | `/groups/{groupId}/invite-code` | 초대코드 다시 만들기 | ✔ 방장 |
| GET | `/groups/invite/{code}` | 초대 미리보기 (참여 전) | ✔ |
| POST | `/groups/join` | 코드로 참여 | ✔ |
| DELETE | `/groups/{groupId}/members/me` | 그룹 나가기 | ✔ 멤버 |
| DELETE | `/groups/{groupId}/members/{memberId}` | 멤버 내보내기 | ✔ 방장 |
| GET | `/groups/{groupId}/members/{memberId}/calendar` | 멤버의 월별 기록 요약 | ✔ 멤버 |
| GET | `/groups/{groupId}/members/{memberId}/days/{date}` | 멤버의 하루 기록 (메모 제외) | ✔ 멤버 |
| PUT | `/groups/{groupId}/sessions/{sessionId}/cheer` | 응원하기 | ✔ 멤버 |
| DELETE | `/groups/{groupId}/sessions/{sessionId}/cheer` | 응원 취소 | ✔ 멤버 |

### 3.7 오늘의 루틴 (11장, LOG-40)

| 메서드 | 경로 | 설명 | 인증 |
|---|---|---|---|
| POST | `/routines/today` | 오늘 루틴 만들기 (이미 있으면 그 루틴) | ✔ |
| GET | `/routines/today` | 오늘 루틴 | ✔ |
| GET | `/routines/feedback-pending` | 만족도를 물을 지난 루틴 | ✔ |
| GET | `/routines/{routineId}` | 루틴 상세 | ✔ |
| PATCH | `/routines/{routineId}/items/{itemId}` | 후보정 — 종목 교체·세트 조정 | ✔ |
| DELETE | `/routines/{routineId}/items/{itemId}` | 후보정 — 종목 빼기 | ✔ |
| GET | `/routines/{routineId}/items/{itemId}/alternatives` | 교체 후보 | ✔ |
| PUT | `/routines/{routineId}/feedback` | 만족도 답하기·건너뛰기 | ✔ |

### 3.8 알림 (12장, 2026-11-15)

| 메서드 | 경로 | 설명 | 인증 |
|---|---|---|---|
| GET | `/users/me/notification-settings` | 알림 설정 + 서버 공개키 (저장 전이면 기본값) | ✔ |
| PUT | `/users/me/notification-settings` | 알림 설정 저장 | ✔ |
| POST | `/users/me/push-subscriptions` | 기기 등록(푸시 구독) | ✔ |
| DELETE | `/users/me/push-subscriptions` | 기기 등록 해제 | ✔ |

### 3.9 기록 가져오기 (13장, 2026-11-19)

| 메서드 | 경로 | 설명 | 인증 |
|---|---|---|---|
| POST | `/imports/preview` | 다른 앱 기록 글을 날짜별로 읽고 우리 종목에 맞춘다 (저장 안 함) | ✔ |
| POST | `/imports` | 미리보기에서 정한 대로 그날 기록에 넣는다 | ✔ |

---

## 4. 인증·프로필 API

### 4.1 POST /auth/signup

> 2026-11-27 로그인 화면은 구글 로그인만 둔다(결정 기록 D-21). 이 API와 4.2 로그인은 이미 있는 이메일 계정·시험을 위해 남긴다 — 화면에서는 부르지 않는다.

이메일 기반 회원가입. 가입 성공 시 곧바로 로그인 상태가 되도록 토큰을 함께 발급한다(별도 로그인 왕복 불필요).

**요청**

```json
{
  "email": "user@example.com",
  "password": "hunter2hunter2",
  "nickname": "민석"
}
```

| 필드 | 규칙 |
|---|---|
| `email` | 필수, 이메일 형식, ≤ 255자, 중복 불가 |
| `password` | 필수, 8자 이상 · 72자 이하이면서 **UTF-8로 72바이트 이하**(BCrypt 입력 상한 — 한글만 쓰면 24자까지). 서버가 BCrypt 해시 후 `password_hash`에 저장 |
| `nickname` | 필수, 1~50자 |

**응답 `201 Created`**

```json
{
  "tokenType": "Bearer",
  "accessToken": "eyJhbGciOiJIUzI1NiIsIn...",
  "expiresIn": 1800,
  "user": {
    "userId": 42,
    "email": "user@example.com",
    "nickname": "민석"
  }
}
```

- 리프레시 토큰은 응답 본문이 아니라 `Set-Cookie` 헤더로 내려간다:
  `Set-Cookie: refreshToken=...; HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth; Max-Age=1209600`

**오류**

| 상황 | 응답 |
|---|---|
| 이메일 중복 | `409 EMAIL_ALREADY_EXISTS` |
| 형식 오류 | `400 VALIDATION_ERROR` (`errors`에 필드별 사유) |
| 같은 IP에서 1시간에 20회 넘게 | `429 RATE_LIMITED` (1.5) |

### 4.2 POST /auth/login

**요청**

```json
{ "email": "user@example.com", "password": "hunter2hunter2" }
```

**응답 `200 OK`** — 4.1의 응답과 동일 구조 (`accessToken`, `expiresIn`, `user`) + 리프레시 쿠키.

**오류**

| 상황 | 응답 |
|---|---|
| 이메일 없음 / 비밀번호 불일치 | `401 INVALID_CREDENTIALS` (둘을 구분하지 않는다 — 계정 존재 여부 노출 방지) |
| 같은 IP에서 1분에 20회 넘게 | `429 RATE_LIMITED` (1.5) |

### 4.3 POST /auth/refresh

리프레시 쿠키로 새 액세스 토큰을 받는다. 요청 본문 없음.

**요청**: 본문 없음. `Cookie: refreshToken=...` 자동 전송.

**응답 `200 OK`**

```json
{ "tokenType": "Bearer", "accessToken": "eyJ...", "expiresIn": 1800 }
```

- 리프레시 토큰 회전: 응답에 새 `Set-Cookie: refreshToken=...`가 포함된다.

**오류**

| 상황 | 응답 |
|---|---|
| 쿠키 없음 / 만료 / DB에 없음 / 이미 폐기됨 | `401 TOKEN_INVALID` — 클라이언트는 로그인 화면으로 |
| 폐기된 토큰 재사용 감지 | `401 TOKEN_INVALID` + 해당 사용자 전체 리프레시 토큰 폐기 (유예 창 밖일 때만 — 아래) |

> **재사용 감지의 유예 창** (2026-09-02 확정, LOG-16). 폐기된 토큰이 다시 온 경우를 무조건 탈취로 보지 않는다. **폐기 시각으로부터 `app.jwt.reuse-grace`(기본 30초) 안이면 동시 재발급으로 보고 그 요청만 거부**하며, 전체 폐기는 하지 않는다.
>
> 액세스 토큰이 만료되는 순간 여러 요청이 함께 `401`을 받아 재발급이 두 번 발사될 수 있고, 이 앱은 운동 중 세트마다 요청을 보내므로 그 상황이 잦다. 동시 요청은 밀리초 단위로 붙어 오지만 탈취는 그렇지 않으므로 시간으로 가른다.
>
> **클라이언트 요구사항**: `/auth/refresh`는 **한 번에 하나만** 보낸다. API 클라이언트가 재발급을 하나로 묶고(single-flight), 그 사이 `401`을 받은 다른 요청들은 결과를 기다렸다 재시도한다. 이 장치가 없으면 유예 창만으로는 부족하다.
>
> **쿠키는 탭이 함께 쓴다** (2027-01-01 확정, 결정 기록 D-52). 그래서 클라이언트는 셋을 더 지킨다. 서버의 계약은 그대로다.
> - 쿠키를 바꾸는 요청(로그인 · 로그아웃 · 재발급)은 이 브라우저의 모든 탭이 차례로 보낸다(Web Locks). 잠금이 없는 브라우저나 차례가 5.5초 안에 오지 않을 때는 그냥 보낸다.
> - 받은 액세스 토큰의 `sub`이 재발급을 부른 로그인의 사용자와 같은지 본다. 다르면 쓰지 않고 그 로그인을 끝낸다 — 다른 탭에서 다른 사람이 로그인한 것이다. 기다리던 요청을 그 토큰으로 다시 보내지 않는다.
> - 재발급의 답을 기다리는 시간은 5초다. 로그인하거나 로그인이 끝나면 진행 중인 재발급을 그만둔다. 로그인을 다시 누르면 앞의 로그인 요청도 그만둔다 — 늦게 온 답의 쿠키가 지금 로그인을 덮지 않게.
>
> **어떤 401에 재발급을 시도하는가** (2026-09-14 확정, c1 구현 중). 401이면 무조건 재발급하는 것이 아니라 `code`로 가른다.
>
> | `code` | 재발급 | 이유 |
> |---|---|---|
> | `TOKEN_EXPIRED` | ✔ | 만료. 재발급이 정확히 이 경우를 위한 것이다 |
> | `AUTHENTICATION_REQUIRED` | ✔ | 헤더를 붙이지 못했다. 액세스를 메모리에만 두므로(2.3) 새로고침 직후가 이에 해당한다 |
> | `TOKEN_INVALID` | ✘ | 서명이 맞지 않는 토큰을 들고 있었다는 뜻이라 재발급으로 수습할 상황이 아니다. 반복하면 위의 재사용 감지를 자극한다 — 로그인 화면으로 보낸다 |
>
> 재시도는 **요청당 한 번**이다. 재발급 후 보낸 요청이 또 `401`이면 그대로 실패시킨다.
>
> 실패 응답에는 `Set-Cookie: refreshToken=; Max-Age=0`을 함께 보낸다. 쿠키를 남겨두면 클라이언트가 죽은 토큰으로 재시도를 반복하고, 그 재시도가 감지에 걸려 상황을 악화시킨다.

### 4.4 POST /auth/logout

**요청**: 본문 없음. `Authorization` 헤더 + 리프레시 쿠키.

**응답 `204 No Content`** — 리프레시 토큰에 폐기 표시(`revoked_at`)를 남기고 쿠키를 만료시킨다(`Set-Cookie: refreshToken=; Max-Age=0`). 행을 삭제하지 않는 이유는 2.3에 있다.

| 실려 온 쿠키 | 토큰 | `Set-Cookie` |
|---|---|---|
| 액세스 토큰의 사용자(`sub`) 것 | 폐기 | 지운다 |
| **다른 사용자의 것** | **그대로** | **보내지 않는다** |
| 없음 · 모르는 값 · 이미 폐기된 본인 것 | – | 지운다 |

쿠키는 브라우저의 모든 탭이 함께 쓴다. 옛 탭에서 로그아웃하면 그 사이 다른 탭에서 로그인한 사람의 쿠키가 실려 오는데, 그 사람의 로그인은 이 요청과 상관이 없다(2027-01-01, 결정 기록 D-55). 어느 경우든 응답은 `204`다.

> **클라이언트 요구사항** (2027-01-01 확정, 결정 기록 D-54). 다른 탭에서 다른 사람이 로그인했으면 이 요청을 보내지 않는다. 밀린 저장을 3초까지 기다린 뒤 보내고, 답이 5초 안에 오지 않으면 화면은 나간다. 이때 쿠키가 남을 수 있어 이 브라우저에 나갔다고 적어 두고, 다음에 그 사람의 쿠키로 재발급되면 화면을 열지 않고 이 요청을 다시 보낸다.

### 4.5 GET /users/me

**응답 `200 OK`**

```json
{
  "userId": 42,
  "email": "user@example.com",
  "nickname": "민석",
  "loginMethods": {
    "password": true,
    "google": false
  },
  "createdAt": "2026-09-01T09:12:00+09:00",
  "bodyWeightKg": 72.0,
  "rirQuickInput": true,
  "rirLastReference": false
}
```

- `rirQuickInput`(휴식 중 RIR 빠른 입력)과 `rirLastReference`(직전 RIR 참고)는 기록 화면의 설정이다(2026-12-31, V28, 결정 기록 D-48). 늘 있고 `null`이 아니다. 정한 적이 없으면 `true` · `false`다. 칸이 없는 응답은 이 설정이 없는 서버이고, 화면은 그 두 값으로 보고 설정 묶음을 숨긴다. 본인에게만 준다 — 그룹 응답에는 없다.
- `bodyWeightKg`는 마지막으로 적은 몸무게다(2026-12-02, V25, 결정 기록 D-26). 지금 하는 운동에서 맨몸·어시스트 종목 카드의 체중 칸을 채운다. 지난 기록의 계산이나 새 세트에는 쓰지 않는다(D-33). 적은 적이 없으면 `null`.
- `loginMethods`는 이 계정으로 로그인하는 방법이다(LOG-37). 구글로만 가입하면 `password: false`이고, 화면은 비밀번호 변경을 숨기고 탈퇴 확인을 구글로 받는다(4.7). 이메일로 가입한 뒤 같은 이메일의 구글로 들어오면 둘 다 `true`다.
- 훈련 목표(`profile.goal`)는 2026-11-06에 지웠다(LOG-46). 응답에 `profile` 객체가 없다.

### 4.6 PATCH /users/me

부분 수정. 바꿀 수 있는 항목은 `nickname` · `bodyWeightKg` · `rirQuickInput` · `rirLastReference`이고, 보내지 않으면 그대로 둔다. **보낸 칸만 저장한다**(D-48) — 두 기기에서 서로 다른 칸을 겹쳐 고쳐도 둘 다 남는다.

**요청 (예)**

```json
{
  "nickname": "민석2"
}
```

| 필드 | 규칙 |
|---|---|
| `nickname` | 1\~50자. 공백만으로는 안 된다(가입과 같다) |
| `bodyWeightKg` | 20\~300(소수 둘째 자리까지). 기록 화면의 체중 칸이 지금 하는 운동일 때만 보낸다(D-26·D-33). 지우는 방법은 없다 |
| `rirQuickInput` · `rirLastReference` | `true` · `false`. 하나만 보내도 된다. `null`은 보내지 않은 것과 같다. 적어 둔 RIR은 바뀌지 않는다 |

**응답 `200 OK`** — 4.5와 동일한 전체 프로필.

> 훈련 목표(`profile.goal`)는 2026-11-06에 지웠다(LOG-46, `V12`). 루틴이 반복 범위를 측정 유형으로 정하게 되면서(2026-09-20) 쓰는 곳이 없었고, 화면도 `nickname`만 보냈다(LOG-45).

> UC-01-03·계획서의 프로필 항목("키/체중/경력/목표") 가운데 경력은 LOG-11, 키·체중은 LOG-14, 훈련 목표는 LOG-46에서 뺐다. 체중은 2026-12-02에 다시 받는다(D-26 — 맨몸·어시스트 종목의 실제 무게, 세트마다 그때 값을 따로 둔다). 근거는 2.4-(2) — 어떤 로직도 참조하지 않고, 프로필 컬럼은 나중에 추가해도 비용이 같다.

> **정정 (2026-09-14, LOG-21)**: 비밀번호 변경은 `PATCH /users/me/password`로 **9월 범위에 추가**한다(4.8). 이메일 변경은 계속 제외한다 — 이메일은 로그인 식별자라 바꾸려면 중복 검사와 기존 세션 처리가 따라붙는데, 지인 10명 검증에서 이메일을 바꿀 이유가 없다.

### 4.7 DELETE /users/me

회원 탈퇴. 계정과 그에 딸린 모든 기록을 **되돌릴 수 없게** 삭제한다.

**요청**

```json
{ "password": "hunter2hunter2" }
```

또는 구글로만 가입한 계정:

```json
{ "googleCredential": "<구글 ID 토큰>" }
```

| 필드 | 규칙 |
|---|---|
| `password` | 현재 비밀번호를 재확인한다 |
| `googleCredential` | 구글 로그인을 한 번 더 해서 받은 ID 토큰. 그 토큰의 구글 회원번호가 이 계정에 묶인 것과 같아야 한다 (LOG-37) |

둘 중 하나는 있어야 한다. 비밀번호와 구글을 다 가진 계정은 어느 쪽으로든 확인할 수 있다 — 구글을 묶은 뒤 비밀번호를 잊은 사람도 탈퇴할 수 있어야 한다.

> 본인 확인을 다시 받는 것은 액세스 토큰만으로 실행되는 되돌릴 수 없는 동작이기 때문이다. 화면에서도 확인 다이얼로그를 한 번 더 둔다.

**응답 `204 No Content`**

- `users` 행을 삭제하면 FK `ON DELETE CASCADE`로 아래가 함께 지워진다. 별도 삭제 로직이 필요 없다.

| 테이블 | 경로 |
|---|---|
| `refresh_tokens` | `user_id` → `users` (V3) |
| `user_favorite_exercises` | `user_id` → `users` (V3) |
| `workout_sessions` | `user_id` → `users` (V1) |
| `workout_sets` | `session_id` → `workout_sessions` (V1) |
| `friend_group_members` · `cheers` | `user_id` → `users` (V8) |
| `routines` · `routine_items` | `user_id` → `users`, `routine_id` → `routines` (V10) |
| `exercises`(내 종목만) | `owner_id` → `users` (V16) |
| `exercise_import_aliases` | `user_id` → `users`, `exercise_id` → `exercises` (V17, 13.2) |

- **하루 기록을 먼저 지운다**(2026-11-18) — 내 종목으로 한 세트가 남아 있으면 `users → exercises` 연쇄 삭제가 세트의 종목 외래키에 걸린다. PostgreSQL은 연쇄 삭제를 단계마다 검사해 `workout_sessions → workout_sets`보다 먼저 검사될 수 있다(「내종목_설계서」 4장).

- 지우기 전에 **방장인 그룹을 넘긴다** — 남은 멤버 중 가장 먼저 들어온 사람이 방장이 되고, 남은 멤버가 없으면 그룹을 지운다(10.8과 같은 규칙). `friend_groups.owner_id`는 CASCADE가 아니라서 이 단계가 먼저다.

- 리프레시 쿠키는 건드리지 않는다(2027-01-01, 결정 기록 D-55). 쿠키는 `/auth` 아래로만 실려 와서 이 요청은 그것이 누구의 것인지 모른다 — 같은 브라우저의 다른 탭에서 로그인한 사람의 것일 수 있다. 토큰은 계정과 함께 지워졌으므로 남은 쿠키로는 로그인되지 않고, 다음 재발급이 `401`과 함께 지운다. 액세스 토큰은 남은 만료 시간 동안 형식상 유효하지만 `sub`에 해당하는 사용자가 없으므로 모든 요청이 `401`이 된다.
- 기본 종목은 영향받지 않는다. 그 사람이 만든 내 종목만 함께 지워진다.
- **소프트 삭제를 쓰지 않는다.** 탈퇴의 목적이 개인정보를 남기지 않는 것이므로 행을 실제로 지운다. 같은 이메일로 다시 가입할 수 있다.

**오류**

| 상황 | 응답 |
|---|---|
| 비밀번호 불일치, 또는 다른 구글 계정으로 확인 | `401 INVALID_CREDENTIALS` |
| 구글 ID 토큰 검증 실패 | `401 GOOGLE_LOGIN_FAILED` |
| `password`·`googleCredential` 둘 다 없음 | `400 VALIDATION_ERROR` |

> 목업 계정 화면에 삭제 버튼이 이미 있으나 동작이 연결돼 있지 않다(대조 평가 C-23). 이 엔드포인트를 붙이면 해소된다. → 해소 (계정 화면의 회원 탈퇴).

### 4.8 PATCH /users/me/password

비밀번호 변경. **현재 비밀번호를 아는 상태**에서만 쓴다(로그인 상태). 잊어버린 경우의 재설정은 9.1의 후속 과제다.

**요청**

```json
{
  "currentPassword": "hunter2hunter2",
  "newPassword": "hunter3hunter3"
}
```

| 필드 | 규칙 |
|---|---|
| `currentPassword` | 필수. 현재 비밀번호 재확인 |
| `newPassword` | 필수, 8자 이상 · 72바이트 이하(4.1과 동일). 현재 비밀번호와 같으면 `400` |

**응답 `204 No Content`**

- 서버는 새 비밀번호를 BCrypt로 해시해 `password_hash`를 갱신한다. 스키마 변경은 없다.
- **해당 사용자의 리프레시 토큰을 전부 폐기한다.** 쿠키는 4.7과 같은 이유로 건드리지 않는다 — 클라이언트가 이어서 `POST /auth/logout`을 부르면 그때 지운다(D-55). 비밀번호를 바꾸는 이유 중 하나가 "내 계정이 털린 것 같다"이므로, 바꿔도 기존 세션이 살아 있으면 목적을 달성하지 못한다. 변경한 본인도 재로그인한다.
- **알림 기기(12장)도 모두 지운다.** 모든 기기가 로그아웃되고, 로그아웃한 기기에는 알림을 보내지 않는다(「알림_설계서」 4.1).
- 액세스 토큰은 남은 만료 시간(최대 30분) 동안 유효하다. 2.3의 로그아웃과 같은 한계이며 같은 이유로 감수한다. 그 토큰으로 조회하면 빈 결과가 오고, **쓰기(기록·루틴·그룹·즐겨찾기)는 `401 TOKEN_INVALID`** — 사용자가 없어 저장되지 않는다.

**오류**

| 상황 | 응답 |
|---|---|
| 현재 비밀번호 불일치 | `401 INVALID_CREDENTIALS` |
| 새 비밀번호 형식 오류 / 현재와 동일 | `400 VALIDATION_ERROR` |
| 구글로만 가입해 비밀번호가 없는 계정 | `400 VALIDATION_ERROR` — 화면은 이 메뉴를 숨긴다 (LOG-37) |

### 4.9 POST /auth/google

구글 로그인(LOG-37). **처음이면 그 자리에서 가입하고, 이후로는 로그인한다** — 버튼 하나다.

화면은 Google Identity Services 버튼으로 구글 창을 띄우고, 사용자가 계정을 고르면 구글이 서명한 **ID 토큰**(JWT)을 받아 그대로 넘긴다.

**요청**

```json
{ "credential": "<구글 ID 토큰>" }
```

**응답 `200 OK`** — 4.2 로그인과 같다(액세스 토큰 + 리프레시 쿠키 + `user`). 가입이었는지 로그인이었는지는 구분하지 않는다.

**서버의 검증** — 구글 토큰은 확인만 하고 저장하지 않는다. 로그인 뒤에는 2.3의 우리 토큰을 쓴다.

| 확인 | 기준 |
|---|---|
| 서명 | 구글 공개 키(`https://www.googleapis.com/oauth2/v3/certs`)로 검증 |
| 발급자 `iss` | `https://accounts.google.com` 또는 `accounts.google.com` |
| 받는 쪽 `aud` | 우리 클라이언트 ID(`app.google.client-id`). 확인하지 않으면 다른 사이트가 받은 토큰으로 우리 앱에 로그인할 수 있다 |
| 만료 `exp` | 지나지 않았을 것 |

**계정 찾는 순서**

1. 구글 회원번호(`sub`)가 `users.google_id`인 계정 → 로그인
2. 없으면 같은 이메일로 가입한 계정에 `google_id`를 묶고 로그인. **구글이 이메일 소유를 확인한 경우(`email_verified`)만** — 확인되지 않은 이메일로 묶으면 남의 이메일을 적은 구글 계정이 그 사람의 기록을 가져갈 수 있다
   - **묶을 때 그 계정의 비밀번호를 지우고 리프레시 토큰을 모두 폐기한다**(2026-11-17). 그 뒤로는 구글로만 로그인하고(`loginMethods.password`가 `false`), 예전 비밀번호로는 `401 INVALID_CREDENTIALS`, 다른 기기의 로그인은 다음 재발급에서 끊긴다(액세스 토큰은 최대 30분 — 2.3). 기록은 그대로다
   - 이유: 가입(4.1)은 이메일 주인인지 확인하지 않는다. 남이 내 이메일로 먼저 가입해 두면, 내가 구글로 들어와 그 계정에 묶인 뒤에도 그 사람의 비밀번호와 로그인이 남아 내 기록을 볼 수 있다. 구글이 소유를 확인한 쪽만 남긴다
   - 비밀번호를 다시 만드는 기능은 없다. 이 수정 전에 이미 묶여 비밀번호와 구글을 둘 다 가진 계정은 바뀌지 않는다
3. 그것도 없으면 가입. 비밀번호 없이, 닉네임은 구글 이름(없으면 이메일 앞부분, 50자로 자름)

계정은 이메일이 아니라 **구글 회원번호로** 찾는다. 구글 계정의 이메일은 바뀔 수 있지만 번호는 바뀌지 않는다.

**스키마 (V7)**: `users.google_id VARCHAR(255) UNIQUE` 추가, `password_hash`의 `NOT NULL` 해제, CHECK `password_hash IS NOT NULL OR google_id IS NOT NULL` — 로그인할 방법이 없는 계정은 만들 수 없다.

**오류**

| 상황 | 응답 |
|---|---|
| 토큰 검증 실패(서명·발급자·대상·만료) | `401 GOOGLE_LOGIN_FAILED` |
| 새 계정이 필요한데 구글이 이메일을 확인하지 않음 | `401 GOOGLE_LOGIN_FAILED` |
| 같은 이메일 계정에 이미 다른 구글 계정이 묶여 있음 | `409 EMAIL_ALREADY_EXISTS` |
| `credential` 누락 | `400 VALIDATION_ERROR` |
| 같은 IP에서 1분에 20회 넘게 | `429 RATE_LIMITED` (1.5) |

> 구글로만 가입한 계정으로 `POST /auth/login`을 하면 일반 실패와 같은 `401 INVALID_CREDENTIALS`다(4.2). 다르게 알려주면 가입 방법이 드러난다.

---

## 5. 운동 종목 API

### 5.1 종목 데이터 개요

`exercises` 테이블(`V1` + `V2` + `V3` … `V16`). 종목 데이터 정제는 8월 2주 작업 산출물이며, **기본 종목은 읽기 전용**이다(즐겨찾기 5.4는 별도 테이블에 쓴다). 2026-11-18부터 사용자가 직접 만드는 **내 종목**이 같은 테이블에 있다(`owner_id`, 5.9) — 만든 사람에게만 보인다.

**보이는 범위**(5.2·5.3·5.4·5.5·5.6·5.7·5.8·6.4·7.1 공통): 기본 종목과, 요청한 사람이 만든 숨기지 않은 내 종목. 남의 내 종목은 목록에 없고 id로 직접 와도 `404`다(1.3과 같은 원칙). 비로그인은 기본 종목만.

| 필드 | 타입 | 값 |
|---|---|---|
| `id` | number | |
| `nameKo` | string | 한글 명칭. 기본 종목끼리, 그리고 한 사람의 내 종목끼리 겹치지 않는다(`V16` 부분 유일 인덱스 둘. 처음엔 전체 UNIQUE `V3`) |
| `nameEn` | string \| null | 영문 명칭 |
| `bodyPart` | enum | `CHEST` `BACK` `LEGS` `SHOULDERS` `ARMS` `CORE` (저장·검색·차트용 6종) |
| `primaryMuscle` | string \| null | 주동근 원자값 (`chest`, `lats`, `triceps` …). 판정 부위 산출 근거 (8.1) |
| `pushPull` | enum | `PUSH` `PULL` `NONE` |
| `measureType` | enum | `WEIGHT_REPS` `BODYWEIGHT_REPS` `WEIGHTED_BODYWEIGHT` `ASSISTED_BODYWEIGHT` `TIME` |
| `equipment` | enum | `BARBELL` `DUMBBELL` `MACHINE` `CABLE` `BODYWEIGHT` `PULLUP_BAR` |
| `deltRegion` | enum \| null | `FRONT` \| `REAR`. `primaryMuscle = shoulders`인 13종목만 값을 갖고 그 외는 `null` (`V3`, 8.1). 어깨 앞·뒤 판정 분리의 근거 컬럼 |
| `mine` | boolean | 내가 만든 종목인가(5.9). 남의 내 종목은 내려가지 않으므로 `true`면 언제나 요청한 사람의 것 |

**`measureType`별 세트 입력 항목** (6.4의 검증 근거)

| `measureType` | 필수 입력 | 예시 종목 | 1RM 산출 |
|---|---|---|---|
| `WEIGHT_REPS` | `weightKg`, `reps` | 벤치프레스, 스쿼트 | 대상 |
| `BODYWEIGHT_REPS` | `reps` | 푸시업, 크런치 | 제외 |
| `WEIGHTED_BODYWEIGHT` | `weightKg`(추가 중량), `reps` | 중량 딥스 | 제외 |
| `ASSISTED_BODYWEIGHT` | `reps` (`weightKg`는 보조 무게, 선택) | 어시스트 풀업·딥스 머신 | 제외 |
| `TIME` | `durationSec` | 플랭크 | 제외 |

### 5.2 GET /exercises

**쿼리 파라미터**

| 파라미터 | 타입 | 설명 |
|---|---|---|
| `q` | string | `nameKo` / `nameEn` 부분 일치 검색 |
| `bodyPart` | enum | 6종 중 하나로 필터 |
| `category` | enum | **탐색 분류 14종** 중 하나로 필터 (5.6, LOG-24·LOG-33) |
| `group` | string | **계열**로 필터. `category`와 함께 쓴다 (5.7, LOG-24) |
| `muscleGroup` | enum | **판정 부위 9종**(8.1 하위 `key`) 중 하나로 필터. 어깨 앞·뒤는 `delt_region`까지 가른다. `category`와 같이 주면 두 조건을 모두 만족하는 종목만 (LOG-29) |
| `equipment` | enum | 기구로 필터 |
| `measureType` | enum | 측정 유형으로 필터 |
| `favorite` | boolean | `true`면 내 즐겨찾기 종목만. 인증 없이 호출하면 무시 |
| `ungroupedMine` | boolean | `true`면 **계열 없이 만든 내 종목만**(5.7의 `mine` 칸 목록). `category`와 함께 쓴다 |
| `page`, `size`, `sort` | | 1.4 참조. 기본 `sort=nameKo,asc` |

**응답 `200 OK`** — 1.4의 페이지 envelope. `content` 항목:

```json
{
  "id": 128,
  "nameKo": "바벨 벤치프레스",
  "nameEn": "Barbell Bench Press",
  "bodyPart": "CHEST",
  "primaryMuscle": "chest",
  "pushPull": "PUSH",
  "measureType": "WEIGHT_REPS",
  "equipment": "BARBELL",
  "deltRegion": null,
  "groupName": "벤치프레스",
  "mine": false,
  "isFavorite": true
}
```

| 필드 | 설명 |
|---|---|
| `deltRegion` | `FRONT` \| `REAR` \| `null`. `primaryMuscle`가 `shoulders`인 종목만 값(8.1). 화면 종목 분류엔 쓰지 않고, 분석 판정 참고용 |
| `groupName` | 같은 동작의 변형 묶음 (`V6`, LOG-24). 기본 종목(274종)은 모두 값을 갖는다. 내 종목은 계열 안에서 만들었을 때만 |
| `mine` | 내가 만든 종목(5.9) |
| `isFavorite` | 내 즐겨찾기 여부. **인증된 요청에만** 포함하고, 비인증 요청에선 키 생략 |

**종목 목록의 세 탭 (목업)**

| 탭 | 산출 |
|---|---|
| 최근 사용 | 프론트가 `GET /workout-sessions` 이력에서 최근 등장 `exerciseId` 순으로 계산. 별도 엔드포인트 없음. 근거 필드는 6.6 응답의 `exercises[].id`이며, 배열이 수행 순서로 정렬돼 있으므로 세션을 `performedOn` 내림차순으로 훑으며 처음 만나는 순서가 곧 최근 사용 순이다 |
| 부위별 | **3단 드릴다운** (LOG-24). `GET /exercises/categories`로 분류 14종과 개수를 한 번에 받고 → `GET /exercises/groups?category=`로 계열을 받고 → `GET /exercises?category=&group=`으로 변형을 받는다. 부위마다 1회씩 6번 세던 방식은 폐기 |
| 즐겨찾기 | `GET /exercises?favorite=true&sort=` — 서버가 `user_favorite_exercises` 기준. 정렬은 `createdAt,desc` 고정(별표 누른 순) |

### 5.3 GET /exercises/{id}

**응답 `200 OK`** — 5.2의 단일 객체(`deltRegion`, 인증 시 `isFavorite` 포함). 없으면 `404 RESOURCE_NOT_FOUND` — 남의 내 종목과 숨긴 내 종목도 없는 종목이다(5.1 보이는 범위).

### 5.4 PUT / DELETE /users/me/favorite-exercises/{exerciseId}

별표 토글. 둘 다 멱등이다 — 이미 등록/해제된 상태로 다시 호출해도 성공 처리한다.

| 메서드 | 동작 | 응답 |
|---|---|---|
| `PUT` | 즐겨찾기 추가 (`user_favorite_exercises`에 UPSERT) | `204 No Content` |
| `DELETE` | 즐겨찾기 해제 | `204 No Content` |

- `exerciseId`가 없는 종목이면 `404 RESOURCE_NOT_FOUND`.
- 개수 상한은 두지 않는다(9월 범위). 필요 시 이후 `409`로 추가.

### 5.5 GET /exercises/{id}/last-performance

종목 프리필(기록 방식 3.4 ①)의 데이터 원천. 종목을 고르는 순간 호출해 그 종목의 직전 수행 세트를 그대로 받아 행을 채운다. 세트 행의 "이전기록" 열(기록 방식 3.2)도 이 값을 쓴다.

**대상 선정 규칙**

| 조건 | 내용 |
|---|---|
| 소유자 | 요청자 본인의 기록만 |
| 날짜 | **오늘 이전**의 기록만 (LOG-39) |
| 기간 | 제한 없음. 아무리 오래전이어도 마지막 수행분을 찾는다 |
| 정렬 | `performed_on` 내림차순. 하루에 기록은 하나라 그중 첫 기록이다 |
| 세트 범위 | 그날 기록에서 해당 종목의 전 세트. 워밍업 세트도 포함하고 `isWarmup`으로 구분한다. 여러 회차에 했으면 마지막 회차(D-22) |
| GTG | 기본은 GTG(회차 0)를 뺀 일반 회차에서 찾는다. **`?gtg=true`면 지난 GTG 세트**(2026-11-28, D-23) — GTG 카드의 미리 채우기. GTG는 일부러 가볍게 해서 본 운동을 채우면 안 된다 |

- 오늘을 빼는 것은 프리필 ①과 세트 복사 ②의 담당을 나누기 위함이다. 하루 기록에는 오늘 앞서 한 세트도 들어 있어서, 빼지 않으면 오늘 기록이 "지난번"으로 올라온다. 오늘 안의 값을 이어받는 것은 ②가 화면 상태로 처리한다.
- 사후 입력도 대상이다. 정렬 기준이 `performed_on`이라 오늘 입력한 과거 기록이 최신으로 올라오지 않는다.

**응답 `200 OK`**

```json
{
  "exerciseId": 128,
  "exerciseName": "바벨 벤치프레스",
  "measureType": "WEIGHT_REPS",
  "sessionId": 41,
  "performedOn": "2026-08-28",
  "sets": [
    { "setNo": 1, "weightKg": 60.0, "reps": 12, "durationSec": null, "isWarmup": true, "targetReps": null, "bodyWeightKg": null, "effectiveRir": null },
    { "setNo": 2, "weightKg": 70.0, "reps": 10, "durationSec": null, "isWarmup": false, "targetReps": null, "bodyWeightKg": null, "effectiveRir": 2 },
    { "setNo": 3, "weightKg": 70.0, "reps": 9,  "durationSec": null, "isWarmup": false, "targetReps": null, "bodyWeightKg": null, "effectiveRir": 1 }
  ]
}
```

| 필드 | 설명 |
|---|---|
| `measureType` | 프리필 대상 필드를 정하는 데 쓴다(5.1 표). 종목 조회를 한 번 더 하지 않도록 함께 내려준다 |
| `sessionId` / `performedOn` | 어느 기록에서 가져왔는지. "8/28 기록에서 채움" 같은 근거 표기에 쓸 수 있다 |
| `sets[]` | **저장 순서**(`recordedAt`, 같으면 id) — 기록 상세(6.5)와 같다. 2026-12-25 전에는 `setNo` 오름차순이라 세트를 지운 뒤 더하면 순서가 뒤집힐 수 있었다 |
| `sets[].setNo` | 참고용 표시값이다. 삭제로 구멍이 있을 수 있으며(6.12), 새 기록의 `setNo`는 저장 시점에 서버가 새로 부여한다 |
| `sets[].effectiveRir` | 그 세트에 적용되는 RIR(2026-12-31, D-47). 0\~4이고 4는 4회 이상, 모르면 `null`이다. 직전 RIR 참고로 **보이기만** 하고 새 세트에 채우지 않는다. 정하는 규칙은 6.4와 같고, 직접 적은 값(`manualRir`)과 실패 표시(`toFailure`)는 싣지 않는다 |

> 세트에 `id`를 담지 않는다. 새 기록에 채워 넣을 참조값이지 편집 대상 행이 아니기 때문이다. 프리필된 행은 완료 체크 시점에 `POST /workout-sessions/{id}/sets`로 새로 저장된다(LOG-05).

**응답 `204 No Content`** — 오늘 이전에 해당 종목 기록이 없을 때. 오류가 아니라 "처음 하는 종목"이라는 정상 상태이며, 클라이언트는 빈 세트 행 하나로 시작한다.

**오류**

| 상황 | 응답 |
|---|---|
| `id`가 없는 종목 | `404 RESOURCE_NOT_FOUND` |

> 개인 기록이므로 `GET /exercises`와 달리 인증이 필요하다. 부록 B의 비인증 목록에 넣지 않는다.

### 5.6 GET /exercises/categories

종목 선택 1단계 (LOG-24). 5.2보다 앞선 단계지만 나중에 신설해 번호가 뒤에 붙었다.

**응답 `200 OK`** — 분류 14종 배열. 페이지 envelope을 쓰지 않는다(항상 14개, 고정).

```json
[
  { "category": "CHEST", "label": "가슴", "count": 33 },
  { "category": "BACK",  "label": "등",   "count": 33 }
]
```

| 필드 | 설명 |
|---|---|
| `category` | `GET /exercises?category=`에 그대로 넣는 값 |
| `label` | 화면에 적을 한글 이름. 서버가 준다 — 클라이언트마다 다르게 부르면 안 된다 |
| `count` | 그 분류의 종목 수. `GROUP BY primary_muscle` 한 번으로 12개를 모두 센다 |

**분류 14종과 `primary_muscle` 대응**

| 분류 | `label` | `primary_muscle` | 종목 수 (274종, 2026-11-20) |
|---|---|---|---|
| `LEGS` | 하체 | `quadriceps`, `hamstrings`, `adductors` | 46 |
| `CHEST` | 가슴 | `chest` | 33 |
| `BACK` | 등 | `lats`, `middle back` | 33 |
| `ABS` | 복부 | `abdominals` | 30 |
| `TRICEPS` | 삼두 | `triceps` | 26 |
| `BICEPS` | 이두 | `biceps` | 24 |
| `SHOULDERS_FRONT` | 어깨 전·측면 | `shoulders` + `delt_region = FRONT` | 20 |
| `GLUTES` | 엉덩이 | `glutes`, `abductors` | 12 |
| `SHOULDERS_REAR` | 어깨 후면 | `shoulders` + `delt_region = REAR` | 9 |
| `TRAPS` | 승모근 | `traps` | 9 |
| `CALVES` | 종아리 | `calves` | 8 |
| `LOWER_BACK` | 허리 | `lower back` | 7 |
| `FOREARMS` | 전완 | `forearms` | 4 |
| `NECK` | 목 | `front neck`, `back neck` | 13 |

> 목(2026-11-20 사용자 요청)은 계열 5개 — 넥 컬·넥 익스텐션·넥 사이드 벤드(맨몸·중량), 넥 트위스트(맨몸), 넥 브릿지(전면·후면 × 횟수·버티기(시간)·중량). 기구는 모두 맨몸, 중량은 '맨몸 + 추가 무게'. 표시 부위(`bodyPart`)는 새 값 `NECK`(V19). 밀기/당기기(`pushPull`)는 종목 정보의 "동작" 표시에만 쓴다 — 넥 컬·전면 브릿지 `PUSH`, 넥 익스텐션·후면 브릿지 `PULL`, 사이드 벤드·트위스트 `NONE`. 균형 판정(8.3)은 판정 부위로 세어 목이 들어가지 않는다. 주동근은 회복 지도의 앞·뒤 그림에 따로 칠하려고 둘로 나눴다(2026-11-27, V20) — `front neck`(목 앞) 8종: 넥 컬·사이드 벤드·트위스트·전면 브릿지, `back neck`(목 뒤) 5종: 넥 익스텐션·후면 브릿지. 옆으로 기울이기·돌리기를 앞에 둔 것은 주로 쓰는 흉쇄유돌근이 앞 그림의 목 영역이라서다. 찾을 때는 하체처럼 칸 하나다. 부위 칸 그림은 있고(`parts/neck.webp`, 2026-11-21), 종목 그림은 아직 없다(종목 카드의 그림 자리는 빈 칸).

> 내전근(`adductors`)은 이너타이 머신을 넣으며(2026-11-16) 하체에 붙였다. 그 전에는 해당 종목이 없어 어느 분류에도 없었다.

> **컬럼을 추가하지 않았다.** 이 표는 `BrowseCategory` enum 안에 있고 기존 `primary_muscle` 값에서 파생한다. 분류를 고치려면 enum 한 곳만 고친다. 분석의 판정 부위 9종(8.1)과는 다른 축이므로 서로 영향을 주지 않는다.

### 5.7 GET /exercises/groups

종목 선택 2단계 (LOG-24). 한 분류 안의 계열 목록이다.

**쿼리 파라미터**

| 파라미터 | 타입 | 설명 |
|---|---|---|
| `category` | enum | **필수.** 5.6의 `category` 값 |

**응답 `200 OK`** — 계열 배열. 종목 수 내림차순.

```json
[
  { "groupName": "체스트프레스", "count": 6, "representativeId": 3,
    "representativeNameEn": "Decline Smith Press" },
  { "groupName": "벤치프레스",   "count": 5, "representativeId": 1,
    "representativeNameEn": "Decline Barbell Bench Press" }
]
```

| 필드 | 설명 |
|---|---|
| `groupName` | `exercises.group_name` (`V6`). `GET /exercises?category=&group=`에 그대로 넣는다 |
| `count` | 그 계열의 변형 수 |
| `representativeId` | 계열 카드에 쓸 대표 종목 id |
| `representativeNameEn` | 그 대표 종목의 영문명. 계열 카드 **동작 그림의 파일명**을 만드는 데 쓴다 — 그림이 `{영문명 슬러그}-{1,2}.webp`라서 id만으로는 어느 그림인지 알 수 없다 |
| `mine` | `true`면 **계열 없이 만든 내 종목을 모은 칸**(5.9). 맨 끝에 하나만, 그런 종목이 있을 때만 나온다. `groupName`·대표 종목은 `null`. 화면은 "내 종목" 가로 칸으로 그리고, 목록은 `GET /exercises?category=&ungroupedMine=true` |

계열 안에서 만든 내 종목은 그 계열의 `count`에 들어간다(만든 사람에게만).

> 동작 그림은 백엔드를 거치지 않는다. `exercises`에 `image_url` 컬럼을 두지 않고 프론트의 정적 파일로 두었다 — 사용자가 올리는 것이 아니라 제품에 딸려오는 고정 자산이라 코드와 같이 버전이 매겨지는 편이 맞고, 컬럼을 두면 그림이 없는 종목까지 채워야 한다. 출처와 라이선스는 `frontend/public/exercises/CREDITS.md`에 있다.

> 계열은 모든 종목이 값을 가진다. 109종일 때 40개였고, 2026-11-16 종목을 261종으로 늘린 뒤 49개다. `primary_muscle`이 "어느 근육을 쓰는가"(판정용)인 반면 `group_name`은 "어떤 동작인가"(탐색용)다 — 벤치프레스와 체스트프레스는 같은 근육을 쓰지만 고를 때는 다른 동작이다(LOG-24).

### 5.8 GET /exercises/{id}/history

종목 하나의 기록 — 그 종목을 한 날마다 그날의 세트. 종목 상세의 "최근 기록"(`size=3`)과 "기록 더보기"로 여는 종목 기록 페이지(`size=10`, 이어서 다음 페이지)가 쓴다.

**쿼리 파라미터**

| 파라미터 | 기본값 | 설명 |
|---|---|---|
| `page` | 0 | 0부터 |
| `size` | 10 | 1~50 |

정렬은 `performed_on` 내림차순으로 고정이다(사후 입력이 최신으로 올라오지 않게 — 5.5와 같은 이유). 5.5와 달리 **오늘 기록도 담는다** — 프리필이 아니라 기록을 보여 주는 용도다.

**응답 `200 OK`** — 페이지 envelope. `content` 항목:

```json
{
  "sessionId": 41,
  "performedOn": "2026-10-23",
  "sets": [
    { "round": 1, "setNo": 1, "weightKg": 20.0, "reps": 15, "durationSec": null, "isWarmup": true, "targetReps": null, "bodyWeightKg": null, "effectiveRir": null },
    { "round": 1, "setNo": 2, "weightKg": 35.0, "reps": 12, "durationSec": null, "isWarmup": false, "targetReps": null, "bodyWeightKg": null, "effectiveRir": 3 },
    { "round": 2, "setNo": 1, "weightKg": 40.0, "reps": 8, "durationSec": null, "isWarmup": false, "targetReps": null, "bodyWeightKg": null, "effectiveRir": 1 },
    { "round": 0, "setNo": 1, "weightKg": 15.0, "reps": 5, "durationSec": null, "isWarmup": false, "targetReps": null, "bodyWeightKg": null, "effectiveRir": null }
  ]
}
```

| 필드 | 설명 |
|---|---|
| `content[]` | 그 종목의 세트가 하나라도 있는 날만. 다른 종목의 세트는 담지 않는다 |
| `sets[]` | 5.5의 세트에 `round`를 더한 모양. 일반 회차는 번호 순이고 **GTG는 맨 뒤**(6.5와 같다), 회차 안은 저장 순서. 워밍업도 담고 `isWarmup`으로 구분한다 |
| `sets[].round` | 하루 기록 안의 회차. **0은 GTG**(2026-12-26, D-34). 가운데 회차를 지웠으면 1·3처럼 빈 번호가 있다 |
| `sets[].setNo` | 회차마다 따로 매긴 참고용 번호라 하루 안에서 겹친다. 화면은 이 값을 쓰지 않고 회차마다 1부터 다시 매긴다 |
| `sets[].effectiveRir` | 5.5와 같다. 화면은 횟수 아래에 "RIR 3"으로 적고, `null`이면 비운다(2026-12-31, D-49). 워밍업과 GTG는 늘 `null`이다 |

> 화면은 회차가 둘 이상인 날만 카드 안을 회차로 나눈다. 회차가 하나면 나누지 않고, 1회차가 아닐 때만 날짜 옆에 "· 2회차", "· GTG"로 적는다(D-34). `round`가 없는 응답은 1회차로 본다.

> 6.6(`GET /workout-sessions?exerciseId=`)은 같은 날들을 고르지만 세트를 담지 않는 하루 요약이라, 날짜별 세트를 보려면 날마다 6.5를 한 번 더 불러야 했다. 여기서는 한 페이지의 날들의 세트를 쿼리 한 번으로 읽는다. 종목 이름·측정 방식은 담지 않는다 — 화면이 5.3으로 이미 갖고 있다.

**오류**

| 상황 | 응답 |
|---|---|
| `id`가 없는 종목 | `404 RESOURCE_NOT_FOUND` |
| `size`가 1~50 밖 | `400 VALIDATION_ERROR` |

기록이 없으면 오류가 아니라 빈 페이지다. 개인 기록이라 인증이 필요하다.

### 5.9 POST /exercises · PUT / DELETE /exercises/{id} — 내 종목

> 2026-11-18 신설. 「내종목_설계서」. 261종에 없는 운동을 사용자가 직접 만든다. 만든 사람에게만 보이고, 그림은 없다.

**요청 본문** (POST·PUT 공통 — 고칠 때도 전체를 보낸다)

```json
{ "nameKo": "케이블 Y 레이즈", "category": "SHOULDERS_FRONT", "side": null,
  "equipment": "CABLE", "measureType": "WEIGHT_REPS", "groupName": "레터럴 레이즈" }
```

| 필드 | 규칙 |
|---|---|
| `nameKo` | 필수, 1\~50자. 앞뒤 공백을 걷고 여러 칸 띄어쓰기는 한 칸으로 저장·비교한다. 기본 종목이나 내 다른 종목(숨긴 것 포함)과 같으면 `409 EXERCISE_NAME_TAKEN` |
| `category` | 필수. 5.6의 14종. 저장은 기본 종목과 같은 칸(`primaryMuscle`·`deltRegion`·`bodyPart`·`pushPull`)으로 바꾼다 — 대응표는 설계서 4장 |
| `side` | `FRONT`·`BACK`. `category`가 `LEGS`(앞허벅지·뒤허벅지)나 `NECK`(목 앞·뒤)일 때만, 그때는 필수 — 분석이 앞·뒤를 나눠 본다. 2026-11-27까지 이름이 `legSide`(하체만)였고, 예전 이름도 받는다 |
| `equipment` · `measureType` | 필수. 5.1의 값 |
| `groupName` | 선택. 계열 안에서 만들 때 그 계열 — 그 분류에 실제로 있는 계열이어야 한다. 없으면 5.7의 "내 종목" 칸으로 |

**응답**

| 요청 | 응답 |
|---|---|
| `POST /exercises` | `201` 5.2의 종목 객체(`mine: true`). **숨긴 내 종목과 이름이 같으면** 새로 만들지 않고 그 종목을 되살려 값을 바꾼다 — 지난 기록이 다시 이어진다 |
| `PUT /exercises/{id}` | `200` 종목 객체. 부위를 바꾸면 지난 기록도 새 부위로 분석된다(분석은 그때그때 기록으로 계산) |
| `DELETE /exercises/{id}` | `204`. 그 종목으로 기록한 세트가 **없으면 지우고**(즐겨찾기도 함께), **있으면 숨긴다**(`hidden_at`) — 목록·단건·세트 저장에서 빠지지만 지난 기록의 종목 이름은 남는다 |

**오류**

| 상황 | 응답 |
|---|---|
| 이름 비었음·50자 초과, 부위·기구·기록 방식 없음, 하체·목인데 `side` 없음, 그 분류에 없는 계열 | `400 VALIDATION_ERROR` |
| 이름 겹침 | `409 EXERCISE_NAME_TAKEN` |
| 한 계정 100개 초과(숨긴 것 포함) | `409 EXERCISE_LIMIT_EXCEEDED` |
| 기본 종목·남의 종목·숨긴 종목을 고치거나 지움 | `404` |
| 비로그인 | `401` (조회만 열려 있다 — 1.3) |

- 내 종목은 **오늘의 루틴에 들어가지 않는다** — 후보·교체 후보에서 빠지고(11.5), 교체로 넣으면 `400`(11.6). 기록은 분석·회복·1RM에 기본 종목과 똑같이 들어간다.

---

## 6. 운동 기록 API

### 6.1 개념 모델

```
workout_session (사용자의 하루 기록. (user_id, performed_on) 유니크)
  └─ workout_set (완료 체크한 세트 1개 = 1행)
```

> **하루에 기록은 하나다** (2026-10-11 개정, LOG-39). 처음에는 운동 한 번을 세션으로 두고 하루 여러 세션을 허용했으나(LOG-12), 같은 날 두 번째 운동을 시작하면 아침 기록이 그 화면에서 보이지 않았다. 지금은 아침·저녁에 두 번 운동해도 같은 기록에 쌓인다. 오전·오후 사이 공백이 운동 시간을 왜곡하던 문제(LOG-12의 근거)는 시간 규칙이 공백에서 구간을 나누는 것으로 해결한다(6.5, 8.5).
>
> **시작·종료가 없다.** 체크한 세트는 그 자리에서 저장되고(6.4), 마지막으로 체크한 세트가 곧 끝이다. 진행 중/완료 상태(`DRAFT`/`DONE`)와 사후 입력 표식(`LIVE`/`BACKFILL`)은 없앴다. **세트가 하나라도 있는 날**이 목록·캘린더·그룹에 운동한 날로 나온다. 분석·루틴은 본세트를 한 날만 세고(워밍업만·GTG만 한 날 제외), 리마인더는 GTG만 한 날을 세지 않는다 — 기능마다의 기준은 「운동기록_방식_설계서」 5.1의 표(결정 기록 D-35·D-36).
>
> 테이블 이름 `workout_sessions`와 경로 `/workout-sessions`는 운동 한 번을 뜻하던 시절의 이름이다. 세트와 응원이 `session_id`로 가리키고 있어 이름은 두고 뜻만 바꿨다.

- **그날 기록 열기 → 세트 저장(반복)**이 기본 흐름(UC-02-01).
- 프론트는 기록 화면에 들어올 때 `POST /workout-sessions`로 그날 기록을 열고, 체크한 세트를 `POST .../sets`로 보낸다. 계획 행은 서버로 보내지 않는다(LOG-05). 세트 없이 나가면 빈 기록이 남지만 운동한 날로 세지 않는다.

### 6.2 POST /workout-sessions

그날 기록을 연다. **없으면 만들고(`201`), 있으면 그 기록을 준다(`200`).** 두 번 불러도 기록은 하나다.

**요청**

```json
{ "performedOn": "2026-09-01" }
```

| 필드 | 규칙 |
|---|---|
| `performedOn` | 선택. 미래 불가. **생략하면 오늘이다.** 단 어제 기록의 마지막 세트가 30분(8.5의 구간 간격) 안이면 어젯밤 운동이 자정을 넘겨 이어지는 중이므로 **어제 기록**을 준다. 화면은 "이 루틴으로 기록"으로 들어올 때 그 루틴의 `routineDate`를 준다 — 생략하면 어제 운동이 이어지는 동안 오늘 루틴을 골라도 어제 기록이 열린다(결정 기록 D-40) |
| ~~`source`~~ | 없앴다(LOG-39). 보내도 무시한다. 사후 입력인지는 운동 시간의 구간 규칙이 세트 단위로 가린다(6.5) |
| ~~`routineId`~~ | **요청에서 받지 않는다**(LOG-26). 루틴과 기록은 서버가 잇는다 — 오늘 루틴을 만들 때 그날 기록을 열어 `routineId`를 채운다(11.2). 응답에는 그 값이, 루틴이 없는 날은 `null`이 담긴다 |

**응답 `201 Created`** (그날 첫 기록) / **`200 OK`** (그날 기록이 이미 있음) — 6.5의 기록 상세.

```json
{
  "id": 55,
  "performedOn": "2026-09-01",
  "routineId": null,
  "startedAt": null,
  "endedAt": null,
  "durationSec": null,
  "durationOverrideSec": null,
  "effectiveDurationSec": null,
  "memo": null,
  "createdAt": "2026-09-01T19:10:02+09:00",
  "updatedAt": "2026-09-01T19:10:02+09:00",
  "exercises": []
}
```

**오류**

| 상황 | 응답 |
|---|---|
| `performedOn`이 미래 | `400 INVALID_DATE_RANGE` |

> **미래 날짜 기록은 허용하지 않는다** (대조표 A-4.2 미결정 항목의 확정). 미리 짜두는 운동은 "계획"이고, `workout_sessions`는 "기록"만 담는다 — LOG-05가 이 둘을 다른 테이블로 분리한 것이 핵심 결정이다. 미래 운동을 미리 구성하는 화면은 10월 `routines` 테이블의 일이다.

> **동시에 두 번 열어도 하나다.** "있는지 보고 넣기"를 하면 두 요청이 모두 "없음"을 보고 넣어 유니크 제약에 걸린다. 서버는 `INSERT … ON CONFLICT (user_id, performed_on) DO NOTHING` 뒤에 그 기록을 읽는다(응원과 같은 방식, 10.1). 이전에 미결로 두었던 세션 생성 멱등 키(`clientSessionId`)는 하루 하나 제약이 대신해 필요 없어졌다.

### 6.3 ~~POST /workout-sessions/{id}/complete~~ — 삭제 (LOG-39)

세션 종료(`DRAFT` → `DONE`, 운동 시간 산출)였다. 종료가 없어져 지웠다. 운동 시간은 읽을 때 세트 저장 시각으로 계산하고(6.5), 오류 코드 `SESSION_ALREADY_COMPLETED`·`EMPTY_SESSION`도 함께 없앴다.

### 6.4 POST /workout-sessions/{id}/sets

완료 체크한 세트 하나를 저장한다. 서버가 `recordedAt = now()`를 기록한다.

**요청**

```json
{
  "clientSetId": "9f1c2a44-7b30-4d6e-9a11-8e2f5c0b7d31",
  "exerciseId": 128,
  "weightKg": 70.0,
  "reps": 10,
  "durationSec": null,
  "isWarmup": false,
  "targetReps": null,
  "round": 1,
  "manualRir": 2,
  "toFailure": false
}
```

| 필드 | 규칙 |
|---|---|
| `clientSetId` | **필수. 멱등 키** — 클라이언트가 완료 체크 시점에 생성한 UUID(`crypto.randomUUID()`). 같은 세션에서 같은 값이 다시 오면 새로 저장하지 않는다 (아래 참조) |
| `exerciseId` | 필수. 남의 내 종목·숨긴 내 종목이면 `404`(5.1 보이는 범위) |
| `weightKg` | 종목 `measureType`에 따라 필수/무시 (5.1 표). 0 이상, 소수 2자리 |
| `reps` | 종목에 따라 필수/무시. 1 이상 32767 이하(세트 수정 6.11도 같다) |
| `durationSec` | `TIME` 종목만 필수. 1 이상 |
| `isWarmup` | 기본 `false`. `true`면 볼륨 집계 제외(8.2), 강도(%)에는 표시(7.2) |
| `targetReps` | 선택. **실패 세트의 목표 횟수**(2026-11-28, V21) — `reps`는 해낸 횟수다(10회 목표에 9회 → `reps 9`, `targetReps 10`). 횟수로 재는 종목만(`TIME`이면 `400`), 워밍업이 아니고(`400`), `reps`보다 커야 한다(`400 INVALID_MEASURE_INPUT`). 2 이상. 분석은 해낸 횟수의 본세트로 센다(볼륨·세트 수·1RM). 응답의 세트 객체에는 늘 실린다 — 메인·워밍업은 `null` |
| `bodyWeightKg` | 선택, 20\~300. 그 세트를 할 때의 몸무게(2026-12-02, V25, D-26). **맨몸·중량 맨몸·어시스트 종목만 담고** 다른 종목에 오면 버린다. 실제로 든 무게는 몸무게(맨몸), 몸무게 + `weightKg`(중량 맨몸), 몸무게 − `weightKg`(어시스트)다. 응답의 세트 객체(6.5 `exercises[].sets[]`, 5.5 포함)에도 실린다 — 그룹 멤버의 하루 기록(10장)에는 싣지 않는다 |
| `round` | 선택, 0~20(벗어나면 `400`). **`0`은 그날의 GTG**(V24, D-23) — 운동 시간·분석에 넣지 않는다(6.5, 8.2). **하루 기록 안의 회차**(2026-11-28, V23, 결정 기록 D-22) — 오전·오후처럼 같은 날 다시 운동하면 화면이 2회차로 보낸다. 생략하면 1회차. 같은 종목도 회차가 다르면 카드가 따로다(6.5). 응답의 세트 객체에도 실린다 |
| `manualRir` | 선택. **직접 적은 RIR** — 몇 번 더 할 수 있었는지(2026-12-31, V27, D-44). 정수 `0`\~`4`와 `null`만. **4는 4회 이상**이다. 없거나 `null`이면 적지 않은 것이고 0과 다르다. 실패 · 워밍업 세트로 와도 저장해 두었다가 일반 세트로 되돌리면 적용한다. 시간 종목과 GTG는 버린다. 아래 "RIR" |
| `toFailure` | 선택. **사용자가 실패로 표시했으면 `true`** — 실패 세트에 RIR 0을 적용한다. `true` · `false` · `null`만. 없음 · `null` · `false`는 표시하지 않은 것이다. 실패 세트(`targetReps`가 있는 세트)가 아닌데 `true`면 `400 INVALID_MEASURE_INPUT`. 시간 종목과 GTG는 버린다 |
| ~~`setNo`~~ | **요청에서 받지 않는다**(LOG-26). 서버가 `해당 세션 내 같은 (exerciseId, round)의 가장 큰 번호 + 1`로 부여한다(2026-12-25 — 세트 수로 세면 지운 뒤 번호가 겹쳤다). 그날 기록 행을 잠그고 매겨 동시에 와도 겹치지 않는다. 클라이언트가 정하게 두면 같은 번호를 두 번 보내 1세트가 두 줄이 되고, 화면이 세트를 셀 근거가 없어진다 |

**RIR** (결정 기록 D-44, 「RIR_피로도_회복_설계서」 2장)

세트를 돌려주는 응답(여기, 6.5의 `exercises[].sets[]`, 6.11)에는 세 칸이 **늘** 있다. 값이 `null`이어도 칸은 있다. 칸이 없으면 이 기능이 없는 서버다. 그래서 OpenAPI 문서(`/v3/api-docs`)에는 응답의 세 칸을 필수(`required`)로 적는다. 요청에서는 둘 다 선택이고 `null`을 받는다.

| 응답 필드 | 뜻 |
|---|---|
| `manualRir` | 직접 적은 값. 실패 · 워밍업 세트에 있으면 되돌릴 때를 위해 남겨 둔 값이라 **지금 적용되지 않는다** |
| `toFailure` | 실패 세트에 RIR 0을 적용하는지. **실패 세트인지는 `targetReps`로 가린다** — 예전 실패 세트와 가져온 실패 세트는 `false`다 |
| `effectiveRir` | 지금 이 세트에 적용되는 값. 서버가 계산하고, 요청에 와도 쓰지 않는다. 보이거나 계산할 때는 이것을 쓴다 |

| 세트 | `manualRir` | `toFailure` | `effectiveRir` |
|---|---|---|---|
| 일반, 적지 않음 | `null` | `false` | `null` |
| 일반, 0\~4를 적음 | 적은 값 | `false` | 적은 값 |
| 실패로 표시함 | 적어 둔 값이나 `null` | `true` | `0` |
| 예전 실패 · 가져온 실패 | `null` | `false` | `null` |
| 워밍업 | 적어 둔 값이나 `null` | `false` | `null` |
| 시간 종목 · GTG | `null` | `false` | `null` |

- `2.0` · `"2"` · `true` · `[]` · `5`처럼 형식이나 범위가 틀리면 `400 VALIDATION_ERROR`이고 세트를 저장하지 않는다. RIR을 버리는 세트(시간 종목 · GTG)여도 같다.
- 적은 값과 실패 표시는 본인의 기록에만 싣는다. 그룹(10장)에는 없다. 직전 기록(5.5)과 종목 기록(5.8)에는 아직 없다.

**멱등 처리**

- 서버는 `(session_id, client_set_id)`에 UNIQUE 제약을 두고, 이미 있는 키로 들어온 요청은 **저장하지 않고 기존 세트를 그대로 돌려준다.**
- 이때 상태 코드는 `201`이 아니라 **`200 OK`** 다. 클라이언트가 "새로 저장됨 / 이미 있던 것"을 구분할 수 있게 한다.
- 본문이 기존 세트와 달라도 **기존 값을 유지한다.** 이 키는 "같은 완료 체크 한 번"을 뜻하므로, 값 수정은 재전송이 아니라 `PATCH`(6.11)로 한다.
- 같은 키가 **동시에** 여러 번 와도 한 번만 저장되고 나머지는 `200`으로 그 세트를 받는다(2026-11-17 — 전에는 겹친 요청 일부가 `500`이었다. 행은 그때도 하나였다).
- 멱등 키는 `POST`에만 둔다. `PATCH`는 같은 값을 다시 보내도 결과가 같고, `DELETE`는 두 번째 호출이 `404`로 끝나므로 별도 장치가 필요 없다.

> **왜 필수인가.** 요청이 서버에 도달해 저장까지 끝난 뒤 응답만 유실되는 경우(타임아웃·전파 지연)가 있다. 클라이언트는 실패로 판단해 재전송하고, 멱등 키가 없으면 **같은 세트가 2행**이 된다. 이는 오프라인 큐를 붙이지 않아도 발생한다 — UC-02-01 예외 흐름 6b(저장 실패 뒤 다시 체크)에서 그대로 일어난다.
>
> 중복 세트는 곧 **볼륨 과대 집계**이고, 부족한 부위를 충분한 것으로 올려 **약점을 놓치는 방향**으로 판정을 틀리게 한다. LOG-02(워밍업 제외)·LOG-05(계획 행 미저장)가 같은 이유로 막아온 오판 방향이며, 여기서만 열어둘 이유가 없다.
>
> 선택 항목으로 두지 않은 것은, 빠뜨려도 아무 오류가 나지 않고 **중복이 조용히 쌓이기** 때문이다. 클라이언트가 하나뿐인 현 단계에서 필수로 두는 비용은 `crypto.randomUUID()` 한 줄이다.
>
> **후속**: `workout_sets.client_set_id` 컬럼과 UNIQUE 제약이 필요하다. `V1`에 없으므로 `V4` 마이그레이션으로 추가한다(9.1).

**응답 `201 Created`** (새로 저장) / **`200 OK`** (같은 `clientSetId`로 이미 저장돼 있음)

```json
{
  "id": 901,
  "sessionId": 55,
  "clientSetId": "9f1c2a44-7b30-4d6e-9a11-8e2f5c0b7d31",
  "exerciseId": 128,
  "exerciseName": "바벨 벤치프레스",
  "setNo": 1,
  "weightKg": 70.0,
  "reps": 10,
  "durationSec": null,
  "isWarmup": false,
  "recordedAt": "2026-09-01T19:32:11+09:00"
}
```

**오류**

| 상황 | 응답 |
|---|---|
| `clientSetId` 누락 또는 UUID 형식 아님 | `400 VALIDATION_ERROR` |
| `measureType`에 필요한 값 누락 (예: `WEIGHT_REPS`인데 `reps` 없음) | `400 INVALID_MEASURE_INPUT` |
| `exerciseId` 없음 | `404 RESOURCE_NOT_FOUND` |
| 타인 기록 | `404 RESOURCE_NOT_FOUND` |

> 지난 날의 기록에도 세트 추가·수정·삭제를 허용한다(기록 방식 5.3, 사후 보정). 시각과 운동 시간은 저장해 두지 않고 읽을 때 계산하므로 세트가 바뀌면 다음 조회에 그대로 반영된다.

### 6.5 GET /workout-sessions/{id}

**응답 `200 OK`**

```json
{
  "id": 55,
  "performedOn": "2026-09-01",
  "routineId": null,
  "startedAt": "2026-09-01T19:10:02+09:00",
  "endedAt": "2026-09-01T20:05:41+09:00",
  "durationSec": 3339,
  "durationOverrideSec": null,
  "effectiveDurationSec": 3339,
  "memo": "가슴 + 삼두",
  "createdAt": "2026-09-01T19:10:02+09:00",
  "updatedAt": "2026-09-01T20:05:41+09:00",
  "cardOrder": [],
  "rounds": [
    { "round": 1, "startedAt": "2026-09-01T19:10:02+09:00", "durationSec": 3339 }
  ],
  "exercises": [
    {
      "exerciseId": 128,
      "round": 1,
      "exerciseName": "바벨 벤치프레스",
      "exerciseNameEn": "Barbell Bench Press - Medium Grip",
      "measureType": "WEIGHT_REPS",
      "sets": [
        { "id": 901, "clientSetId": "9f1c2a44-7b30-4d6e-9a11-8e2f5c0b7d31", "setNo": 1, "weightKg": 70.0, "reps": 10, "durationSec": null, "isWarmup": false, "targetReps": null, "bodyWeightKg": null, "manualRir": 2, "toFailure": false, "effectiveRir": 2, "recordedAt": "2026-09-01T19:32:11+09:00" },
        { "id": 902, "clientSetId": "3d7e6b18-0c52-4f9a-b6d4-1a8c93e5f207", "setNo": 2, "weightKg": 70.0, "reps": 9,  "durationSec": null, "isWarmup": false, "targetReps": 10, "bodyWeightKg": null, "manualRir": null, "toFailure": true, "effectiveRir": 0, "recordedAt": "2026-09-01T19:36:02+09:00" }
      ]
    }
  ]
}
```

| 필드 | 설명 |
|---|---|
| `startedAt` / `endedAt` | 첫·마지막 세트의 저장 시각. 세트가 없으면 `null`. 저장하지 않고 읽을 때 계산한다. 다른 앱에서 가져온 세트가 섞여 있으면 `null` — 그 세트의 저장 시각은 지어낸 값이라 언제 시작했는지 모른다(2026-12-25, D-29) |
| `durationSec` | 세트 저장 시각으로 계산한 운동 시간(8.5) — **30분 넘는 공백에서 구간을 나눠, 첫 세트가 그 날짜에 저장된 구간들만 합한다.** 아침·저녁 두 번 운동하면 둘을 더하고 사이 공백은 넣지 않는다. 지난 날짜에 나중에 채운 세트의 구간은 빠진다. 그런 구간만 있으면 `null`. **가져온 회차는 재지 않고 일지에 적힌 시간을 더한다**(D-29, 13.2) |
| `durationOverrideSec` | 사용자 수동 보정값 (없으면 `null`) |
| `effectiveDurationSec` | **서버가 결정한 최종 시간** = `durationOverrideSec ?? durationSec`. 화면은 이 값만 쓰면 된다 |
| `exercises[]` | **카드(종목, 회차)별로 그룹핑**(2026-11-28 — 같은 종목도 회차가 다르면 따로). **정렬 = 회차 오름차순, 회차 안은 사용자가 정한 순서(`cardOrder`)에 있는 카드가 그 순서대로 먼저, 나머지는 각 카드의 가장 이른 `recordedAt` 오름차순**(= 처음 수행한 순서). 정한 순서가 없으면 회차 안은 모두 수행 순서다 |
| `exercises[].round` | 하루 기록 안의 회차(6.4). 나누지 않은 기록은 모두 `1` |
| `cardOrder` | 사용자가 기록 화면에서 끌어서 정한 카드 순서(`[{ "exerciseId", "round" }]`, 6.9). 없으면 `[]`. 세트가 없는 카드도 들어 있을 수 있다 — 화면은 아직 체크하지 않은 계획 종목도 이 순서로 놓는다. (2026-11-20~27의 `exerciseOrder`는 V23에서 모두 1회차로 옮겼다) |
| `rounds[]` | 회차마다 첫 세트 시각(`startedAt`)과 그 회차의 세트로 계산한 운동 시간(`durationSec`, 계산은 `durationSec`과 같다). 세트가 있는 회차만, 회차 순(GTG는 맨 뒤). 기록 화면 회차 탭 아래의 "오후 7:12 시작 · 41분", 운동 일지의 회차 머리. 가져온 회차는 `startedAt`이 `null`이고 `durationSec`은 일지에 적힌 시간(없었으면 `null`)이라 화면이 "41분"만 보인다(D-29). **GTG(`round: 0`)는 시각·시간이 `null`** — 하루의 `startedAt`·`durationSec`도 GTG 세트를 빼고 계산한다(D-23) |
| `exercises[].exerciseNameEn` | 종목 영문명 — 화면이 동작 그림 파일 이름을 만든다("운동 일지 보기"의 종목 카드, 10장 멤버의 하루 기록과 같은 모양). 영문명이 없는 종목(내 종목)은 `null` |
| `exercises[].sets` | 저장 순서(`recordedAt`, 같으면 id) |
| `exercises[].sets[].clientSetId` | 저장 시 클라이언트가 보낸 멱등 키(6.4). 재전송 도중 앱이 종료된 경우, 클라이언트가 세션을 다시 받아 자기 큐와 대조해 무엇이 이미 저장됐는지 판별하는 데 쓴다 |

> 세션 내 종목 순서는 기본이 "수행한 순서"다 — 자유 기록에서 `recordedAt` 순서 = 수행 순서이고, 이는 히스토리에서 보고 싶은 순서와 일치한다. 처음에는 순서를 고정하고 재배치를 두지 않았으나(9.2), 2026-11-20 사용자 요청으로 기록 화면에서 종목을 꾹 눌러 끌어 순서를 바꾸게 했다. 바꾼 순서는 `workout_sessions.exercise_order`(V18, 종목 id 배열)에 둔다. 세트의 `recordedAt`은 운동 시간 계산에 쓰여 순서 때문에 고치지 않는다.

### 6.6 GET /workout-sessions

히스토리 목록(UC-02-03). **운동한 날**(세트가 있는 기록 — GTG·워밍업만 한 날도)만 준다. 세트는 포함하지 않는 요약 형태.

**쿼리 파라미터**

| 파라미터 | 설명 |
|---|---|
| `from`, `to` | `performedOn` 범위 (둘 다 `YYYY-MM-DD`). 생략 시 최근 30일 |
| ~~`status`~~ | 없앴다(LOG-39) |
| `exerciseId` | **종목별 필터.** 해당 종목의 세트가 하나라도 있는 날만. 없는 종목 ID를 넣으면 오류가 아니라 빈 페이지다 |
| `page`, `size`, `sort` | 기본 `sort=performedOn,desc` |

> **화면 사용처** (LOG-45): 기록 탭은 달력(6.8)만 쓰고 이 목록을 필터 화면으로 보여 주지 않는다. 홈의 이번 달·이번 주 횟수와 최근 기록 카드, 종목 고르기의 "최근" 탭이 이 API를 내부적으로 부른다. 홈은 켜 둔 채 날이 바뀌면 횟수를 다시 받는다 — 이 응답에는 기준일이 없으므로 `to`로 보낸 날짜를 숫자와 함께 들고 있는다(결정 기록 D-38).
>
> `exerciseId`는 처음 「기능명세서」 1의 기본 기능 *"운동 히스토리 — 날짜별/**종목별** 필터"* 에 대응해 두었다. 세트 단위가 아니라 **날 단위 필터**다 — 응답은 그대로 하루 요약이며, 필터에 걸린 종목의 세트만 골라 담지 않는다. 종목 하나의 수치 추이는 통계 API(7.1)가, 직전 1회는 5.5가 담당한다.

**응답 `200 OK`** — 페이지 envelope. `content` 항목:

```json
{
  "id": 55,
  "performedOn": "2026-09-01",
  "effectiveDurationSec": 3339,
  "setCount": 12,
  "exerciseCount": 3,
  "exercises": [
    { "id": 128, "nameKo": "바벨 벤치프레스" },
    { "id": 131, "nameKo": "인클라인 덤벨 프레스" },
    { "id": 302, "nameKo": "케이블 푸시다운" }
  ]
}
```

| 필드 | 설명 |
|---|---|
| `exercises[]` | 그날 등장한 종목. **정렬은 6.5와 동일**(정한 순서가 있으면 그 순서가 먼저, 나머지는 각 종목의 가장 이른 `recordedAt` 오름차순 = 수행 순서). `exerciseCount`와 길이가 같다 |
| `exercises[].id` | 종목 ID. 5.2의 "최근 사용" 탭과 종목 상세 이동이 이 값을 쓴다 |

> **이름 배열(`exerciseNames`)이 아니라 `{ id, nameKo }` 객체 배열이다.** 5.2가 "최근 사용" 탭을 *"이력에서 최근 등장 `exerciseId` 순으로 계산"* 하도록 정했는데, 이름만 내려주면 그 계산을 할 수 없고 목록에서 종목 상세·프리필로 이어갈 수도 없다. 이름으로 역조회하는 경로(`GET /exercises?q=`)는 부분 일치라 동명 종목을 구분하지 못한다.

### 6.7 ~~GET /workout-sessions/current~~ — 삭제 (LOG-39)

진행 중 세션 이어쓰기였다. 진행 중이라는 상태가 없어져 지웠다. 오늘 기록을 이어 쓰려면 날짜 없이 `POST /workout-sessions`(6.2)를 부른다.

### 6.8 GET /workout-sessions/calendar

캘린더 화면용 월별 요약.

**쿼리 파라미터**: `year` (필수, 1\~9999), `month` (필수, 1\~12)

**응답 `200 OK`**

```json
{
  "year": 2026,
  "month": 9,
  "days": [
    { "date": "2026-09-01" },
    { "date": "2026-09-03" }
  ]
}
```

- **운동한 날**(세트가 있는 기록 — GTG·워밍업만 한 날도)만 배열에 포함. 하루에 기록이 하나라 날짜만 준다 — `sessionCount`·`hasDraft`는 없앴다(LOG-39).

### 6.9 PATCH /workout-sessions/{id}

> 메모·날짜 정정·시간 보정 화면은 만들지 않았다(LOG-45). 화면은 카드 순서(`cardOrder`, 2026-11-20 · 회차 2026-11-28)만 쓴다. (2026-12-25까지는 기록 가져오기도 서버 안에서 `durationOverrideSec`을 썼다 — 이제 회차마다 따로 둔다, 13.2)

**요청 (부분 수정)**

```json
{
  "memo": "컨디션 좋았음",
  "performedOn": "2026-08-31",
  "durationOverrideSec": 4200
}
```

| 필드 | 규칙 |
|---|---|
| `memo` | ≤ 2000자. **빈 문자열**을 보내면 지운다 |
| `performedOn` | 날짜 정정. 미래 불가(`400`). **그 날짜에 기록이 이미 있으면 `409 DAY_ALREADY_RECORDED`** — 하루에 기록은 하나이고, 두 날의 메모·시간 보정을 어떻게 합칠지 서버가 정할 수 없어 합치지 않고 막는다 |
| `durationOverrideSec` | 0 이상. 설정 시 `effectiveDurationSec`이 이 값이 됨. **`0`**을 보내면 보정 해제. 일지를 다시 가져오거나 새 회차로 가져와도 그대로다. **예외 하나** — V26 전의 가져오기도 이 칸에 일지 시간을 넣었으므로, 다시 가져와 비어 있던 회차 시간을 채웠고 가져온 회차의 시간을 모두 알게 됐는데 이 값이 그때 가져오기가 넣었을 값(1회차부터 앞에서 몇 회차까지의 합)과 똑같으면 비운다. 직접 고친 값이 우연히 그 값과 같아도 비워진다(13.2, D-30) |
| `cardOrder` | 카드 순서(`[{ "exerciseId", "round" }]`, 100개까지, `null` 원소·회차 0~20 밖은 `400`, 0은 GTG). 겹친 카드는 앞의 것만 남긴다. **빈 배열**을 보내면 수행 순서로 되돌린다. 세트가 없는 카드도 받는다 — 그 카드에 세트가 생기면 그 자리에 온다. 기록 화면에서 카드를 끌어 놓을 때 부른다(화면은 회차 안에서만 옮긴다) |
| `exerciseOrder` | 회차 전(2026-11-20~27)의 종목 순서(종목 id 배열). 받기만 하고 모두 1회차 카드로 본다. `cardOrder`가 같이 오면 무시한다 |

> **값을 비우는 신호는 `null`이 아니라 빈 문자열과 `0`이다** (2026-09-25 확정, LOG-23).
> JSON에서 "필드를 보내지 않음"과 "`null`로 보냄"은 역직렬화 후 똑같이 `null`이라
> 서버가 구분할 수 없다. `null`을 "지우기"로 삼으면 **날짜만 고치려는 요청에 메모가
> 날아간다** — 부분 수정의 전제가 깨진다. 두 필드 모두 빈 문자열·`0`이 실제 값으로
> 쓰일 일이 없어(0초짜리 운동은 없다) 비움 신호로 쓴다.

**응답 `200 OK`** — 6.5의 기록 상세.

### 6.10 DELETE /workout-sessions/{id}

> **화면에서 부르지 않는다** (LOG-45). 화면은 세트·종목을 지워 하루를 비운다(6.12·6.13).

**응답 `204 No Content`** — 세트도 함께 삭제(`ON DELETE CASCADE`). 분석은 온디맨드 집계라 별도 재계산 불필요(기록 방식 5.3).

### 6.11 PATCH /workout-sessions/{id}/sets/{setId}

**요청 (부분 수정)**

```json
{ "weightKg": 72.5, "reps": 8, "isWarmup": false }
```

- `measureType` 검증은 6.4와 동일.
- `bodyWeightKg`(2026-12-02, D-26): 맨몸·중량 맨몸·어시스트 종목만 고친다. 기록 화면은 카드의 체중 칸을 고치면 그 카드의 체크한 세트를 하나씩 이것으로 맞춘다. `null`은 "그대로 두기"라 적은 체중을 비울 수는 없다. 응답은 저장된 세트 전체이고, 화면은 이 값을 실패했을 때 되돌릴 값으로 쓴다(D-33).
- `targetReps`(실패 세트의 목표, 2026-11-28): 숫자면 실패 세트로, **`0`이면 실패를 지운다**(메인 세트로). 보내지 않으면 그대로. `isWarmup: true`가 되면 서버가 목표를 저절로 지운다(워밍업과 실패를 같이 주면 `400`). 고친 뒤 해낸 횟수(`reps`)가 목표 이상이면 `400 INVALID_MEASURE_INPUT` — 바꾸기 전 값은 그대로 남는다.
- `manualRir`(직접 적은 RIR, 2026-12-31, V27, D-44): **보내지 않으면 그대로 두고, `null`이면 지우고, `0`은 0을 적는다.** 다른 칸과 달리 `null`이 "그대로 두기"가 아니다 — 0도 적는 값이라 지우는 표시로 쓸 수 없다. 값의 형식은 6.4와 같다.
  - **고치기 전이나 고친 뒤에 일반 세트일 때만 바꾼다.** 실패 · 워밍업 세트인 채로 오면 남겨 둔 값을 그대로 두고 함께 온 다른 값만 저장한다. 이때도 `200`이므로, 적용됐는지는 응답의 `manualRir`로 본다.
- `toFailure`(실패로 표시했는지, 〃): `true`면 실패 세트에 RIR 0을 적용한다. **`false` · `null`은 보내지 않은 것과 같다** — 이미 적용한 0을 풀지 않는다. 무게 · 횟수 · 목표를 고쳐도 풀리지 않는다. 실패를 지우거나(`targetReps: 0`) 워밍업이 되면 서버가 `false`로 돌리고, 적어 둔 `manualRir`이 다시 적용된다. 고친 뒤 실패 세트가 아닌데 `true`면 `400 INVALID_MEASURE_INPUT`이다.
- 같은 세트를 고치는 요청이 겹치면 차례로 처리한다. 서로 다른 칸을 고쳤으면 둘 다 남고, 같은 칸을 고쳤으면 나중에 처리된 값이 남는다. 그사이 지워진 세트면 `404`다.

| 지금 | 요청 | 뒤의 `manualRir` / `toFailure` / `effectiveRir` |
|---|---|---|
| 일반, RIR 2 | `{"weightKg": 85}` | 2 / `false` / 2 |
| 일반, RIR 2 | `{"manualRir": null}` | `null` / `false` / `null` |
| 일반, RIR 2 | `{"targetReps": 12, "toFailure": true}` | 2 / `true` / 0 |
| 실패로 표시, 2를 적어 둠 | `{"manualRir": 3, "weightKg": 85}` | 2 / `true` / 0 (무게는 85) |
| 실패로 표시, 2를 적어 둠 | `{"targetReps": 0}` | 2 / `false` / 2 |

**응답 `200 OK`** — 6.4의 세트 객체.

### 6.12 DELETE /workout-sessions/{id}/sets/{setId}

**응답 `204 No Content`**. 마지막 세트를 지워도 기록 자체는 남는다(메모가 있을 수 있다). 세트가 없는 날은 히스토리·캘린더·분석·그룹에 나오지 않는다.

> **`setNo`는 재부여하지 않는다** (2026-08-31 확정). 저장 시점에 부여된 값을 그대로 두므로 삭제 후 `setNo`에 구멍이 생길 수 있다(예: 1, 2, 4). 재부여를 하려면 남은 세트마다 PATCH를 돌리거나 삭제 응답에 갱신된 목록을 실어야 하는데, 얻는 것에 비해 계약이 무거워진다.
>
> **화면은 서버 `setNo`를 그대로 찍지 않고 배열 순번(1..N)으로 그린다.** 사용자에게는 항상 1, 2, 3으로 보이고, 서버 값은 참고용이고 정렬에도 쓰지 않는다. 정렬 기준은 어디서나 `recordedAt`, 같으면 id 오름차순이다.

### 6.13 DELETE /workout-sessions/{id}/exercises/{exerciseId}

기록에서 그 카드(종목, 회차)의 세트를 한 번에 지운다(LOG-22). 회차는 `?round=2`처럼 주고(GTG는 `?round=0`, D-23), 생략하면 1회차다(2026-11-28, D-22) — 다른 회차의 같은 종목은 남는다. 정한 카드 순서(`cardOrder`)에서도 뺀다 — 다시 넣으면 화면처럼 맨 뒤에 온다.

**응답 `204 No Content`**.

**오류**

| 상황 | 응답 |
|---|---|
| 그 기록에 해당 종목의 세트가 없음 | `404 RESOURCE_NOT_FOUND` |
| 타인 기록 | `404 RESOURCE_NOT_FOUND` |

> 6.12의 세트 삭제를 반복해도 결과는 같지만, 5세트짜리 종목을 빼려면 요청이 다섯 번
> 나가고 **중간에 끊기면 일부만 지워진 상태가 남는다.** 기록 화면에서 "이 종목 빼기"는
> 세트 하나를 지우는 것보다 흔한 동작이라 한 번에 끝나는 경로를 둔다.

---

## 7. 통계 API

분석 로직 설계서 1.3의 표시 분리 원칙에 따른다.

| 화면 | 단위 | 시간축 | 엔드포인트 |
|---|---|---|---|
| 추정 1RM 추이 | kg | 있음 (날짜별) | 7.1 |
| 세트별 강도 | % | 없음 (그날 스냅샷) | 7.2 |

### 7.1 GET /stats/one-rm-trend

종목 하나의 추정 1RM(kg)이 날짜에 따라 어떻게 변했는지.

**쿼리 파라미터**

| 파라미터 | 규칙 |
|---|---|
| `exerciseId` | 필수. `measureType`이 `WEIGHT_REPS`가 아니면 `400 VALIDATION_ERROR`. 남의 내 종목·숨긴 내 종목이면 `404`(5.1 보이는 범위) |
| `from`, `to` | 날짜 범위. 생략 시 `to`는 오늘, `from`은 `to`를 **포함해** 과거로 84일(12주 × 7). 8.2의 집계 구간과 같은 셈법이다 |

**산출 규칙** (분석 1.3, LOG-07 — 서버가 전부 계산)

- 대상: 해당 종목의 `reps ≤ 12`인 세트 (본세트·워밍업 무관하나 워밍업은 중량이 낮아 자연 배제됨). **`weightKg = 0`인 세트는 뺀다** — 덤벨 종목을 맨몸으로 하고 0kg으로 적은 날에 0.0kg 점이 찍히지 않게(2026-11-17).
- 세트별 추정: Epley 공식 `1RM = weightKg × (1 + reps / 30)` (`reps = 1`이면 `weightKg`). 공식·`12` 경계는 서버 설정값.
- 그날 값 = 그날 세트 추정값 중 **최댓값**.
- 오늘 체크한 세트도 바로 들어간다 — 종료가 없다(LOG-39).

**응답 `200 OK`**

```json
{
  "exerciseId": 128,
  "exerciseName": "바벨 벤치프레스",
  "unit": "kg",
  "from": "2026-06-09",
  "to": "2026-09-01",
  "points": [
    {
      "date": "2026-06-10",
      "estimatedOneRm": 93.3,
      "basedOnSet": { "weightKg": 80.0, "reps": 5 }
    },
    {
      "date": "2026-06-17",
      "estimatedOneRm": 96.3,
      "basedOnSet": { "weightKg": 82.5, "reps": 5 }
    }
  ]
}
```

- `points`는 날짜 오름차순. 해당 종목 기록이 없는 날짜는 포함하지 않는다(선을 끊지 않고 이어 그림).
- `basedOnSet`: 그날 최댓값을 만든 세트(디버그·근거 표시용).
- `estimatedOneRm`은 소수 1자리(HALF_UP).

> **정정 (2026-09-02)**: 초판 예시의 `92.3` / `95.0`은 위 Epley 공식으로 계산되지 않는 값이었다. `80.0 × (1 + 5/30) = 93.3`, `82.5 × (1 + 5/30) = 96.3`이 맞다. 공식이 규범이고 예시가 틀린 것이었으며, 예시를 기준으로 테스트를 짜면 실패한다. 단위 테스트 작성 중 발견했으며 LOG-13에 기록한다.

### 7.2 GET /stats/session-intensity/{sessionId}

특정 세션에서 각 세트가 **그날 그 종목 추정 1RM의 몇 %**였는지. 날짜 간 이어 그리지 않는 스냅샷.

> **화면 사용처** (LOG-28·LOG-45): 기록 화면은 이 응답에서 종목별 `estimatedOneRm`만 읽어 "최대 1RM" 칸에 쓴다(최대 무게·볼륨과 함께). 세트별 `intensityPct`는 계산해 내려주지만 화면에 표시하지 않는다.

**응답 `200 OK`**

```json
{
  "sessionId": 55,
  "performedOn": "2026-09-01",
  "exercises": [
    {
      "exerciseId": 128,
      "exerciseName": "바벨 벤치프레스",
      "measureType": "WEIGHT_REPS",
      "estimatedOneRm": 93.3,
      "sets": [
        { "setNo": 1, "weightKg": 60.0, "reps": 12, "isWarmup": true,  "intensityPct": 64 },
        { "setNo": 2, "weightKg": 70.0, "reps": 10, "isWarmup": false, "intensityPct": 75 },
        { "setNo": 3, "weightKg": 70.0, "reps": 9,  "isWarmup": false, "intensityPct": 75 }
      ]
    },
    {
      "exerciseId": 402,
      "exerciseName": "플랭크",
      "measureType": "TIME",
      "estimatedOneRm": null,
      "sets": [
        { "setNo": 1, "weightKg": null, "reps": null, "durationSec": 60, "isWarmup": false, "intensityPct": null }
      ]
    }
  ]
}
```

| 필드 | 설명 |
|---|---|
| `estimatedOneRm` | 그날 그 종목의 추정 1RM (7.1과 동일 규칙). `WEIGHT_REPS`가 아니거나 `reps ≤ 12`이고 0kg보다 무거운 세트가 없으면 `null` |
| `intensityPct` | `round(weightKg / estimatedOneRm × 100)`. `estimatedOneRm`이 `null`이면 `null`. 워밍업 세트도 표시함 |

> 위 예시의 검산: 세트별 Epley 추정이 `60×12 → 84.0`, `70×10 → 93.3`, `70×9 → 91.0`이므로 그날 최댓값은 `93.3`이고, 강도는 `60/93.3 → 64%`, `70/93.3 → 75%`가 된다. 초판은 `95.0 / 63 / 74`로 적혀 있었다(7.1과 같은 정정).

---

## 8. 분석 API

### 8.1 판정 부위 매핑

판정 단위는 `exercises.primary_muscle` 기반 **9종**이다. 화면 표시는 `body_part` 기반 **상위 6종** / 판정 **하위 9종**의 2계층이다. (분석 2.3·2.4, LOG-09·LOG-10)

**하위 9종 ← `primary_muscle`**

| 판정 부위 (`key`) | 구성 `primary_muscle` |
|---|---|
| `CHEST` | `chest` |
| `BACK` | `lats`, `middle back`, `traps`, `lower back` |
| `DELT_FRONT` | `primary_muscle = shoulders` AND `delt_region = FRONT` (오버헤드 프레스·전면 레이즈·**측면 레이즈** 계열) |
| `DELT_REAR` | `primary_muscle = shoulders` AND `delt_region = REAR` (후면 델트 계열) |
| `TRICEPS` | `triceps` |
| `BICEPS` | `biceps` |
| `QUADS` | `quadriceps`, `abductors`, `adductors` |
| `POSTERIOR` | `hamstrings`, `glutes` |
| `CORE` | `abdominals` |

**상위 6종 ↔ 하위 매핑** (상위 `key`는 `body_part`와 동일)

| 상위 `key` | `label` | 하위 |
|---|---|---|
| `CHEST` | 가슴 | `CHEST` |
| `BACK` | 등 | `BACK` |
| `SHOULDERS` | 어깨 | `DELT_FRONT`(어깨 전·측면), `DELT_REAR`(어깨 후면) |
| `ARMS` | 팔 | `TRICEPS`(삼두), `BICEPS`(이두) |
| `LEGS` | 하체 | `QUADS`(앞허벅지), `POSTERIOR`(뒤허벅지·둔근) |
| `CORE` | 코어 | `CORE` |

**판정 제외 — 표시만** (분석 2.3): `calves`(종아리), `forearms`(전완), `front neck`(목 앞)·`back neck`(목 뒤)(2026-11-20, 앞·뒤는 11-27). 부족 판정하지 않고 세트 수만 내려준다. 균형 판정(8.3)·오늘의 루틴 후보에도 들어가지 않는다.

> **어깨 앞·뒤 분리**: `DELT_FRONT` / `DELT_REAR`를 나누는 `exercises.delt_region` 컬럼을 9월 1주 `V3` 마이그레이션에서 확보한다(2.4-(3)). 분류 자체는 8월 8일 종목 정제 때 끝났고(`FRONT` 10 / `REAR` 3), 저장할 자리만 없었다. 폴백(전량 `DELT_FRONT` 집계)은 전 사용자에게 "어깨(뒤) 부족" + 당기기 불균형 경고를 상시 띄우므로 채택하지 않는다.
>
> 응답의 `shoulderSplitResolved` 플래그는 **유지**한다. `delt_region`이 채워진 종목이 하나라도 세션에 있으면 `true`, 정제 지연 등으로 아직 NULL만 있으면 `false`를 내려 화면이 어깨 하위 판정을 참고치로 낮춰 표시하도록 신호한다. 정상 운영에서는 항상 `true`다.

### 8.2 GET /analysis/muscle-volume

부위별 볼륨과 4단계 부족 판정을 **2계층 구조로 완성해서** 내려준다. 화면은 합산·구간 분류·배지 계산을 하지 않는다.

**쿼리 파라미터**

| 파라미터 | 기본값 | 설명 |
|---|---|---|
| `weeks` | `4` | 집계 기간(주). 설정값, 보통 고정 |
| `referenceDate` | 오늘 | 집계 구간의 마지막 날. 이 날을 **포함해** 과거로 `weeks × 7`일을 집계한다 (테스트·과거 시점 조회용) |

**집계 조건** (전부 서버에서 적용)

- 체크한 세트 전부. 오늘 세트도 바로 센다 — 종료가 없다(LOG-39)
- `workout_sets.is_warmup = false` (본세트만)
- `workout_sets.round_no <> 0` (GTG 제외, 2026-11-28, D-23 — 회복·균형·1RM 추이·그날 강도·루틴의 재료도 같다)
- 날 수(`confidence.workoutDayCount`·`frequency`·`basisDays`의 시작일)는 세트가 아니라 **본세트를 한 날**로 센다 — 위 두 조건에 맞는 세트가 하나라도 있는 날. 워밍업만·GTG만 한 날은 빠진다(2026-12-26, D-36). 그래서 홈의 이번 주 횟수나 달력보다 적을 수 있다
- 기간: `performed_on ∈ [referenceDate - (weeks × 7 - 1)일, referenceDate]` (기록 저장 시각 아님)
- 사후 입력 **포함** (실제 수행한 운동)
- 세트 → 판정 부위: 종목의 `primary_muscle` 기준, 주동근에만 카운트(간접 자극 미반영)
- 주당 평균 = `기간 내 세트 합 × 7 ÷ basisDays` (소수 1자리, HALF_UP). `basisDays`는 아래 참조

> **`basisDays` — 기록이 4주 미만이면 분모를 줄인다 (2026-10-03, LOG-31).** 본세트를 처음 한 날(전체 기록 중 `referenceDate` 이전 최초, 워밍업만·GTG만 한 날 제외)부터 `referenceDate`까지의 일수(양끝 포함)를 `[min-basis-days, weeks × 7]`로 자른 값이다(기본 `[7, 28]`). 기록이 없으면 `weeks × 7`. 28일 이상 기록했으면 `÷ weeks`와 정확히 같다. 근거는 분석 설계서 2.1 「기록이 4주 미만일 때의 분모」.

> **집계 구간은 `referenceDate`를 포함해 정확히 `weeks × 7`일이다.** `weeks = 4`면 28일이며, `referenceDate = 2026-09-01`일 때 `2026-08-05 ~ 2026-09-01`이다. 양끝을 포함하는 구간이므로 하한에서 하루를 빼야 분모(`weeks`)와 분자의 기간이 맞는다. LOG-12의 "오늘 포함 28일" 확정을 계산식으로 옮긴 것이다.

**4단계 판정** (`verdict`, 분석 2.2)

| 주당 평균 세트 | `verdict` | `verdictLabel` |
|---|---|---|
| `x < 4` | `INSUFFICIENT` | 부족 |
| `4 ≤ x < 10` | `BELOW_RECOMMENDED` | 권장 이하 |
| `10 ≤ x ≤ 20` | `OPTIMAL` | 최적 |
| `x > 20` | `EXCESSIVE` | 과다 |

> **경계값은 위 부등호가 확정이다.** `weeklySets`가 소수 1자리이므로 정확히 `4.0` / `10.0` / `20.0`이 흔하게 나온다(4주 40세트 = 10.0). ACSM 권고(주 10세트 이상, 주 약 18\~20세트 이후 증가 폭 감소)를 최적 10\~20세트로 구간화하고 **`10`과 `20`은 최적에 포함**한다. 4세트 경계는 ACSM이 아니라 본 작품이 둔 경계다(분석 2.2, LOG-44). 목업은 `20`을 과다로 처리하므로 수정 대상이다(대조 평가 C-29).

**응답 `200 OK`**

```json
{
  "referenceDate": "2026-09-01",
  "periodWeeks": 4,
  "periodFrom": "2026-08-05",
  "periodTo": "2026-09-01",
  "shoulderSplitResolved": true,
  "confidence": {
    "level": "LOW",
    "workoutDayCount": 4,
    "threshold": 6,
    "message": "최근 4주 동안 본세트를 한 날이 4일뿐이라 판정이 정확하지 않을 수 있어요."
  },
  "tiers": [
    {
      "key": "CHEST",
      "label": "가슴",
      "weeklySets": 12.0,
      "totalSets": 48,
      "hasChildren": false,
      "verdict": "OPTIMAL",
      "verdictLabel": "최적",
      "summaryBadge": null,
      "summaryBadgeLabel": null,
      "children": [
        { "key": "CHEST", "label": "가슴", "weeklySets": 12.0, "totalSets": 48, "verdict": "OPTIMAL", "verdictLabel": "최적" }
      ]
    },
    {
      "key": "SHOULDERS",
      "label": "어깨",
      "weeklySets": 9.0,
      "totalSets": 36,
      "hasChildren": true,
      "verdict": null,
      "verdictLabel": null,
      "summaryBadge": "PARTIAL_INSUFFICIENT",
      "summaryBadgeLabel": "일부 부족",
      "children": [
        { "key": "DELT_FRONT", "label": "어깨 전·측면", "weeklySets": 8.0, "totalSets": 32, "verdict": "BELOW_RECOMMENDED", "verdictLabel": "권장 이하" },
        { "key": "DELT_REAR",  "label": "어깨 후면", "weeklySets": 1.0, "totalSets": 4,  "verdict": "INSUFFICIENT",     "verdictLabel": "부족" }
      ]
    },
    {
      "key": "ARMS",
      "label": "팔",
      "weeklySets": 12.0,
      "totalSets": 48,
      "hasChildren": true,
      "verdict": null,
      "verdictLabel": null,
      "summaryBadge": "PARTIAL_INSUFFICIENT",
      "summaryBadgeLabel": "일부 부족",
      "children": [
        { "key": "TRICEPS", "label": "삼두", "weeklySets": 0.0,  "totalSets": 0,  "verdict": "INSUFFICIENT", "verdictLabel": "부족" },
        { "key": "BICEPS",  "label": "이두", "weeklySets": 12.0, "totalSets": 48, "verdict": "OPTIMAL",      "verdictLabel": "최적" }
      ]
    }
  ],
  "displayOnly": [
    { "key": "CALVES",   "label": "종아리", "weeklySets": 2.0, "totalSets": 8 },
    { "key": "FOREARMS", "label": "전완",   "weeklySets": 0.0, "totalSets": 0 }
  ],
  "frequency": {
    "known": true, "daysPerWeek": 3, "dailyMaxSets": 18,
    "maxWeeklySetsPerMuscle": 6.0, "targetWeeklySets": 10, "daysForTarget": 5
  }
}
```

**필드 정의**

| 필드 | 설명 |
|---|---|
| `periodFrom` / `periodTo` | 실제 집계 구간 (화면 표기용, 서버가 계산). 양끝 포함이며 `periodTo - periodFrom + 1 = weeks × 7`일. 세트는 이 구간에서 센다 |
| `basisDays` | 주당 평균을 낼 때 나눈 일수. 본세트를 시작한 지 4주가 안 됐으면 처음 한 날부터 센 일수(최소 7), 아니면 `weeks × 7` (LOG-31) |
| `basisFrom` | `periodTo - basisDays + 1`. `basisDays < weeks × 7`이면 화면은 "최근 4주" 대신 "최근 N일 · basisFrom ~ periodTo"로 적는다 |
| `shoulderSplitResolved` | 세션에 `delt_region`이 채워진 어깨 종목이 있으면 `true`(정상), 아직 NULL만 있으면 `false`. `false`일 때만 화면이 어깨 하위 판정을 참고치로 낮춰 표시 (8.1) |
| `confidence.workoutDayCount` | 집계 기간에 본세트를 한 날 수(워밍업만·GTG만 한 날 제외, D-36). 이전 이름 `doneSessionCount`(완료한 세션 수)를 하루 기록에 맞춰 바꿨다(LOG-39) |
| `confidence.level` | `LOW` \| `NORMAL`. `workoutDayCount < threshold`이면 `LOW` |
| `confidence.threshold` | `workoutDayCount`의 임계값. 서버 설정값(기본 6, 기록 방식 5.5) |
| `confidence.message` | `LOW`일 때만 채운다. 화면에 그대로 띄우는 글이다 — 판정은 `level`로 가린다. `NORMAL`이면 `null` — 충분하다는 사실을 화면에 띄울 이유가 없다 (2026-09-29 구현 시 확정) |
| `tiers[]` | **상위 6종**. 항상 6개, 고정 순서(`CHEST, BACK, SHOULDERS, ARMS, LEGS, CORE`) |
| `tiers[].weeklySets` | 하위 합의 주당 평균 (서버가 합산). 소수 1자리 |
| `tiers[].totalSets` | 기간 내 총 세트 수 |
| `tiers[].hasChildren` | 하위가 2개면 `true`(어깨·팔·하체), 1개면 `false`(가슴·등·코어) |
| `tiers[].verdict` | **하위가 1개일 때만** 값. 하위가 2개면 `null` (상위엔 판정 라벨 안 붙임 — 분석 2.4) |
| `tiers[].summaryBadge` | **하위가 2개일 때만** 값. 하위 중 가장 나쁜 상태 요약 (아래 표) |
| `tiers[].children[]` | **하위 9종**. 각 항목에 `verdict` 항상 존재. 이것이 실제 판정 단위 |
| `displayOnly[]` | 종아리·전완. `verdict` 없음 |
| `frequency.daysPerWeek` | 주당 운동 일수. 기준일까지 꽉 찬 주 단위로 세어 반올림(루틴 설계서 1.2). **오늘의 루틴도 이 값으로 부위당 세트를 정한다** (2026-11-13) |
| `frequency.known` | 집계 구간에 본세트를 한 날이 `min-known-days`(3) 미만이면 `false` — 그때 `daysPerWeek`는 기본값(5) |
| `frequency.maxWeeklySetsPerMuscle` | `daysPerWeek × dailyMaxSets ÷ 9`(판정 부위). 루틴을 다 따라도 부위당 주 평균이 이 이상 오르지 않는다. 소수 1자리 |
| `frequency.daysForTarget` | 모든 판정 부위가 `targetWeeklySets`에 닿는 주당 일수(`⌈10 × 9 ÷ 18⌉ = 5`). 화면은 `known`이고 `maxWeeklySetsPerMuscle < targetWeeklySets`이며 부족·권장 이하 부위가 있을 때 "주 N일이면 부위당 주 M세트가 최대"를 적는다 |

**`summaryBadge` enum** (서버가 하위 상태로 결정)

위에서부터 순서대로 검사해 처음 걸리는 것을 쓴다. 조건이 겹치지 않도록 각 행에 배타 조건을 명시했다.

| 순서 | `summaryBadge` | `summaryBadgeLabel` | 조건 |
|---|---|---|---|
| 1 | `MIXED` | 확인 필요 | `INSUFFICIENT`와 `EXCESSIVE`가 **함께** 있다 (서로 반대 방향) |
| 2 | `PARTIAL_INSUFFICIENT` | 일부 부족 | `INSUFFICIENT`가 하나 이상 있다 |
| 3 | `PARTIAL_EXCESSIVE` | 일부 과다 | `EXCESSIVE`가 하나 이상 있다 |
| 4 | `PARTIAL_BELOW` | 일부 권장 이하 | `BELOW_RECOMMENDED`가 하나 이상 있다 |
| 5 | `ALL_OPTIMAL` | 모두 최적 | 하위 전부 `OPTIMAL` |

우선순위: `INSUFFICIENT` > `EXCESSIVE` > `BELOW_RECOMMENDED` > `ALL_OPTIMAL`. 부족과 과다가 동반하면 `MIXED`.

> **정정 (2026-09-02)**: 초판은 조건을 서술형으로 적어 `PARTIAL_EXCESSIVE` 행("하위 중 최악이 `EXCESSIVE`, 부족·권장이하 없음")과 우선순위 줄(`EXCESSIVE` > `BELOW_RECOMMENDED`)이 어긋났다. 과다와 권장 이하가 함께 있을 때(삼두 22세트 · 이두 6세트처럼 실제로 가능한 조합) 두 서술이 다른 답을 낸다. **우선순위를 따르는 쪽으로 확정**하고 표를 순서 검사 형태로 바꿨다 — 더 나쁜 상태를 감추지 않는 쪽이다. 단위 테스트 작성 중 발견했으며 LOG-13에 기록한다.

> **확정 (구현)**: 위 표의 `summaryBadgeLabel` 그대로 쓴다. `MIXED`는 「확인 필요」(분석 2.4).

**화면이 하지 않아도 되는 것** (서버가 완성)
- 하위 → 상위 세트 합산
- 주당 평균 환산, 4구간 분류
- 요약 배지 결정
- 신뢰도 판정
- 집계 기간 문자열 산출

### 8.3 GET /analysis/balance

밀기/당기기, 상체/하체 균형(분석 4장). 8.2와 같은 최근 4주의 본세트를 쓰되, 판정은 주당 평균이 아니라 센 그대로의 합으로 한다(D-37).

**쿼리 파라미터**: `weeks`(기본 4), `referenceDate`(기본 오늘) — 8.2와 동일.

**구성** (분석 4.3, LOG-10)

```
밀기   = CHEST + DELT_FRONT + TRICEPS
당기기 = BACK  + DELT_REAR  + BICEPS
상체   = 밀기 + 당기기
하체   = QUADS + POSTERIOR                    ← 종아리 제외 (LOG-43)
부위당 평균 = 합 ÷ 부위 수 (3 · 3 · 6 · 2)
비율   = 큰 쪽 평균 ÷ 작은 쪽 평균,  2.0 초과 시 불균형

실제 계산 (D-37)
왼쪽 값 = 왼쪽 세트 합 × 오른쪽 부위 수,  오른쪽 값 = 오른쪽 세트 합 × 왼쪽 부위 수
verdict = 큰 값 > 작은 값 × ratioThreshold,  ratio = round(큰 값 ÷ 작은 값, 2)
```

**응답 `200 OK`**

```json
{
  "referenceDate": "2026-09-01",
  "periodWeeks": 4,
  "ratioThreshold": 2.0,
  "shoulderSplitResolved": true,
  "pairs": [
    {
      "key": "PUSH_PULL",
      "label": "밀기 / 당기기",
      "left":  { "key": "PUSH", "label": "밀기",   "weeklySets": 20.0, "perMuscleSets": 6.7, "components": ["CHEST", "DELT_FRONT", "TRICEPS"] },
      "right": { "key": "PULL", "label": "당기기", "weeklySets": 8.0,  "perMuscleSets": 2.7, "components": ["BACK", "DELT_REAR", "BICEPS"] },
      "biggerSide": "PUSH",
      "ratio": 2.5,
      "smallerSideZero": false,
      "verdict": "IMBALANCED",
      "verdictLabel": "불균형"
    },
    {
      "key": "UPPER_LOWER",
      "label": "상체 / 하체",
      "left":  { "key": "UPPER", "label": "상체", "weeklySets": 28.0, "perMuscleSets": 4.7, "components": ["CHEST", "BACK", "DELT_FRONT", "DELT_REAR", "TRICEPS", "BICEPS"] },
      "right": { "key": "LOWER", "label": "하체", "weeklySets": 18.0, "perMuscleSets": 9.0, "components": ["QUADS", "POSTERIOR"] },
      "biggerSide": "LOWER",
      "ratio": 1.93,
      "smallerSideZero": false,
      "verdict": "BALANCED",
      "verdictLabel": "정상"
    }
  ]
}
```

| 필드 | 설명 |
|---|---|
| `basisDays` | 8.2와 같은 분모. `weeklySets`·`perMuscleSets`를 이 값으로 나눈다 (LOG-31). `ratio`와 `verdict`에는 영향을 주지 않는다 |
| `ratioThreshold` | 이 배수를 **넘으면** 불균형. 설정값(8.5) |
| `weeklySets` | 구성 부위의 주당 세트 합, 소수 1자리 |
| `perMuscleSets` | 부위당 주 평균 세트(`세트 합 × 7 ÷ basisDays ÷ 부위 수`), 소수 1자리. 화면 막대와 숫자는 이 값을 쓴다 (LOG-43) |
| `ratio` | 소수 2자리로 반올림한 **표시용** 비율. 반올림하기 전 세트 합으로 계산하므로 `perMuscleSets`를 서로 나눈 값과 조금 다를 수 있다. 작은 쪽이 0이면 `null` |
| `smallerSideZero` | 작은 쪽 세트가 0일 때 `true` → `verdict`는 `IMBALANCED`(큰 쪽 > 0인 경우), 화면은 "비율 계산 불가"로 표기 |
| `verdict` | `BALANCED`(≤ 2.0) \| `IMBALANCED`(> 2.0). 반올림하기 전 값으로 정한다. 양쪽 다 0이면 `INSUFFICIENT_DATA` |
| `components` | 합산에 쓰인 하위 판정 부위 `key` 목록 (근거 표시용) |
| `biggerSide` | 부위당 평균이 큰 쪽. 양쪽 다 `0`이면 `null`이고, 같으면 `left`다 (2026-09-29 구현 시 확정) |

**`ratio`로 `verdict`를 다시 계산하지 않는다** (D-37). 2배를 아주 조금 넘으면 `ratio`는 `2.00`인데 `verdict`는 `IMBALANCED`다(실제 2.00495배). 판정은 `verdict`만 본다. 화면은 이때 "2배" 대신 "2배 초과"로 적는다 — `verdict`가 `IMBALANCED`이고 `ratio ≤ ratioThreshold`인 경우다.

### 8.4 LLM 분석 해설 — 만들지 않음 (LOG-28)

> **결과**: 분석 화면을 응답 계약대로 옮기며 "AI 해설" 카드를 두지 않기로 했고(LOG-28), 해설 엔드포인트도 만들지 않았다. 아래는 처음 계획이다.

분석 로직 설계서 7.3의 "LLM 기반 분석 평가"는 위 8.2·8.3 응답을 입력으로 자연어 해설을 생성한다. 별도 엔드포인트(`GET /analysis/commentary` 등)로 10월에 명세한다. 판정 수치는 자체 로직이 확정하고 LLM은 설명만 한다는 원칙에 따라, 본 명세의 응답 구조가 그대로 LLM 입력 계약이 된다.

### 8.5 서버 계산 상수 (설정값)

| 항목 | 값 | 근거 |
|---|---|---|
| 판정 집계 기간 | 4주 (28일), `performed_on` 기준 | 분석 2.1 |
| 주당 평균 분모 최솟값 | 7일 (`min-basis-days`). 본세트를 시작한 지 4주가 안 됐으면 처음 한 날부터 센 일수로 나누되 이보다 짧게는 나누지 않는다 | 분석 2.1, LOG-31 |
| 부족 임계 | 주 4 / 10 / 20 세트 | 분석 2.2 |
| 균형 비율 임계 | 2.0배 | 분석 4.2 |
| 신뢰도 임계 | 최근 4주에 본세트를 한 날 6일 | 기록 방식 5.5 |
| 1RM 대상 | `WEIGHT_REPS`, `reps ≤ 12`, 0kg 초과, 일자별 최댓값 | 분석 1.3, LOG-07 |
| 1RM 공식 | Epley `w × (1 + reps/30)` | 분석 1.3 (예시) |
| 운동 시간: 구간 간격 (`bout-gap`) | 1800초 (30분). 이보다 긴 공백에서 구간을 나눈다 | 기록 방식 4.2, LOG-39 |
| 운동 시간: 마지막 세트 보정 | 구간마다 +90초 | 기록 방식 4.2 |
| 운동 시간: 하루 상한 (`day-cap`) | 14400초 (4시간) | 기록 방식 4.2 |
| 사후 입력 구간 | 첫 세트가 그 날짜에 저장되지 않은 구간은 시간에서 뺀다. 그런 구간만 있으면 `durationSec`이 `null` (횟수는 포함) | 기록 방식 4.3, LOG-39 |

> 모든 값은 `application.yaml`의 `app.analysis.*` 프로퍼티로 노출해 코드 수정 없이 조정 가능하게 한다.

### 8.6 GET /analysis/recovery

> 2026-11-10 신설. 「회복지도_설계서」. 분석 탭 "회복" 서브탭(예전 통계 서브탭 자리, `/analysis?view=recovery`)의 앞·뒤 인체 지도가 쓴다.

13개 부위의 남은 피로(2026-12-02 사용자 요청, 결정 기록 D-27 — 예전 4단계 이름만으로는 얼마나 남았는지 몰랐다). 파라미터 없음 — 지금 기준이다. 목 앞·뒤(2026-11-27)는 회복 지도 앞 그림·뒤 그림의 목 영역이다.

**응답 `200 OK`**

```json
{
  "date": "2026-12-02",
  "recoveryHours": 48,
  "routineThresholdPct": 30,
  "muscles": [
    { "key": "CHEST", "label": "가슴", "judged": true,
      "state": "HIGH", "stateLabel": "피로도 높음",
      "lastTrainedOn": "2026-12-02", "daysSince": 0,
      "trainedAt": "2026-12-02T07:10:00+09:00", "fatiguePct": 90, "recoveredAt": "2026-12-04T07:10:00+09:00",
      "recentSets": 5,
      "routineExcluded": true, "routineExclusionReason": "SELF_RECOVERING", "routineExcludedBy": [] },
    { "key": "TRICEPS", "label": "삼두", "judged": true,
      "state": "LOW", "stateLabel": "거의 회복",
      "lastTrainedOn": "2026-11-30", "daysSince": 2,
      "trainedAt": "2026-11-30T20:00:00+09:00", "fatiguePct": 17, "recoveredAt": "2026-12-02T20:00:00+09:00",
      "recentSets": 3,
      "routineExcluded": true, "routineExclusionReason": "BUNDLE_RECOVERING", "routineExcludedBy": ["CHEST"] },
    { "key": "CORE", "label": "코어", "judged": true,
      "state": "RECOVERED", "stateLabel": "회복됨",
      "lastTrainedOn": null, "daysSince": null, "trainedAt": null, "fatiguePct": 0, "recoveredAt": null,
      "recentSets": 0,
      "routineExcluded": false, "routineExclusionReason": null, "routineExcludedBy": [] }
  ]
}
```

| 필드 | 설명 |
|---|---|
| `muscles` | 13개 부위(판정 9 + 표시 전용 4: 종아리·전완·목 앞·목 뒤)가 `MuscleGroup` 순서로 **항상 모두** 온다 |
| `trainedAt` | 그 부위를 마지막으로 운동한 시각. 운동한 날(또는 다음 날 새벽 6시 전)에 저장한 세트는 저장 시각, 나중에 입력했거나 가져온 세트는 **그날 18시**로 본다. 그날 오전에 가져온 세트는 **가져온 시각**이다 — 한 번에 가져온 회차의 세트는 모두 같은 시각(2026-12-26, D-32). **언제 물어도 같은 값**이라, 오늘 18시로 본 기록은 18시 전에 아직 오지 않은 시각이다 — 그동안 `fatiguePct`는 100이고 화면은 시각 대신 날짜만 보인다. 피로가 0이면 `null` |
| `fatiguePct` | 응답 시각에 남은 피로 0\~100. `trainedAt`에 100이고 `recoveryHours` 동안 고르게 줄어 0이 된다(반올림하되 0은 다 지났을 때만). `trainedAt`이 아직 오지 않았으면 100. 화면은 `trainedAt`으로 지금 시각에 다시 계산해 1분마다 줄인다 |
| `recoveredAt` | 피로가 0이 되는 시각(`trainedAt` + `recoveryHours`). `trainedAt`처럼 언제 물어도 같다 |
| `state` | 그림 색 구간 — `HIGH` 70 이상 / `MEDIUM` 40\~69 / `LOW` 1\~39 / `RECOVERED` 0 |
| `lastTrainedOn` · `daysSince` | 최근 4주(`app.analysis.weeks`) 안의 마지막 운동일과 그날부터 오늘까지 일수(오늘 = 0). 없으면 둘 다 `null`. 피로가 0이 된 부위의 "마지막 운동"에 쓴다 |
| `recentSets` | 회복 시간(`recoveryHours`) 안에 한 본세트 수. 피로가 0이면 0 |
| `recoveryHours` · `routineThresholdPct` | 계산에 쓴 값(48시간, 30%). **루틴 설정**(`app.routine.recovery-hours`·`recovery-threshold-pct`)에서 읽는다 |
| `routineExcluded` | 회복 때문에 오늘 루틴에서 빠지는지(응답 시각 기준. 열어 둔 화면은 기준 아래로 내려간 부위가 생길 때 한 번 다시 부른다) — 피로가 `routineThresholdPct` 이상 남은 부위와 그 묶음. 표시 전용 부위(종아리·전완·목)는 루틴이 원래 고르지 않아 늘 `false` |
| `routineExclusionReason` | `SELF_RECOVERING` 이 부위의 피로가 기준 이상 / `BUNDLE_RECOVERING` 같은 묶음의 다른 부위가 기준 이상. 안 빠지면 `null` |
| `routineExcludedBy` | `BUNDLE_RECOVERING`일 때 같은 묶음에서 기준 이상인 부위의 `key`(`MuscleGroup` 순서). 그 밖에는 빈 배열 |

> 세트 조건은 8.2와 같다 — 워밍업·GTG 제외, 주동근만, `delt_region` 없는 어깨 종목 제외. 2026-12-01까지는 날짜만 보고 4단계(오늘 포함 2일 안 + 6세트 이상이면 "많이 함")로 나눴다. 운동량(세트 수·무게)은 아직 넣지 않는다(D-27 "다시 볼 때").

**오늘 루틴에서 빠지는지** (2026-11-12 추가)

루틴은 피로가 기준(30%) 이상 남은 부위뿐 아니라 그 부위의 묶음(하체·밀기·당기기 — 「루틴생성_로직_설계서」 2.2·2.4)을 통째로 뺀다. 그래서 회복된 삼두도 가슴이 회복 중이면 빠진다. 이 규칙을 `routine.domain.RoutineExclusion.of` 하나에 두고 루틴(`SlotPlanner`)과 이 API가 같이 부른다 — 지도가 회복됐다는 부위를 루틴이 말없이 빼는 일이 없게.

| 부위 | `routineExcluded` | `routineExclusionReason` |
|---|---|---|
| 회복 중(`HIGH`·`MEDIUM`)인 판정 부위 | `true` | `SELF_RECOVERING` |
| 회복 중이 아니지만 같은 묶음에 회복 중인 부위가 있다 | `true` | `BUNDLE_RECOVERING` — `routineExcludedBy`에 그 부위 |
| 코어 | 코어가 회복 중일 때만 `true`. 묶음이 없다 | `SELF_RECOVERING` |
| 종아리·전완 | 늘 `false`. 다른 부위를 빼지도 않는다 | `null` |

> `routineExcluded`가 `false`라고 오늘 루틴에 들어간다는 뜻은 아니다. 회복 때문에 빠지지는 않는다는 것까지다 — 루틴은 남은 묶음 중 하나만 고른다.

---

## 9. 미해결·후속 과제

### 9.1 스키마 / 백엔드

| 항목 | 내용 | 시점 |
|---|---|---|
| `V3__auth_profile_exercise_meta.sql` | ① `refresh_tokens` 테이블 ② `users.goal` 1컬럼 ③ `exercises.delt_region` ④ `user_favorite_exercises` 테이블 (2.4) | 완료 (9월 1주) |
| `exercises.delt_region` 값 채우기 | `primary_muscle = 'shoulders'`인 13개 종목에 `FRONT`/`REAR` 입력. 배분 기준은 LOG-09 표 | 완료 (9월 1주) |
| `V4__add_client_set_id.sql` | `workout_sets.client_set_id`(UUID NOT NULL) + `UNIQUE (session_id, client_set_id)`. 세트 저장 멱등 키(6.4). `V3`가 이미 적용된 뒤이므로 별도 버전으로 올린다 | 완료 (9월 1주) |
| `V5__exercises_name_ko_collate_c.sql` | `exercises.nameKo` 정렬을 `C` 콜레이션으로. 한글 이름 정렬이 DB 로케일에 따라 달라지는 것을 고정 | 완료 (9월 3주) |
| `V6__add_exercise_group.sql` | `exercises.group_name`(VARCHAR 40) + 인덱스. 종목 선택 3단 탐색의 계열 축(5.7, LOG-24). 분류 13종은 컬럼 없이 `primary_muscle`·`delt_region`에서 파생하므로 이 한 컬럼이 전부다 | 완료 (9월 4주) |
| 계열 값 채우기 | 109종 전부에 `group_name` 입력(40개 계열). 시드 CSV와 `R__seed_exercises.sql`에서 관리 | 완료 (9월 4주) |
| `V7__google_login.sql` | `users.google_id` UNIQUE, `password_hash` NULL 허용, 로그인 방법 CHECK (4.9, LOG-37) | 완료 (10월 2주) |
| `V8__friend_groups.sql` | 친구 그룹 — `friend_groups`·`friend_group_members`·`cheers` (10.11, LOG-38) | 완료 (10월 2주) |
| `V9__daily_workout_record.sql` | 하루 기록(LOG-39) — 같은 날 기록을 가장 앞 기록으로 합치고(세트·응원 이동, 세트 순번 재부여, 메모 잇기), `status`·`source`·`started_at`·`ended_at`·`duration_sec` 삭제, `(user_id, performed_on)` UNIQUE | 완료 (10월 2주) |
| `password_reset_tokens` 테이블 | 비밀번호 재설정(4.8 주석). 문서 곳곳에 `V5`로 적혀 있으나 `V5`~`V12`가 이미 쓰여 실제로는 **다음 빈 번호**다. d1에서 떼어 검증 이후로 미뤘다(LOG-25) | **미구현** (기간 안에 하지 않음) |
| ~~세션 생성 멱등 키~~ | 하루 하나 제약(`V9`)과 "있으면 그 기록을 준다"(6.2)가 재전송 중복을 막아 **필요 없어졌다** | 해소 (LOG-39) |
| ~~`routines` FK~~ | `V10`에서 `workout_sessions.routine_id → routines(id)` FK를 걸었다(`ON DELETE SET NULL`) | 완료 (LOG-40) |
| `V10__routines.sql` · `V11__exercise_starter_rank.sql` | 루틴 `routines`·`routine_items`, 입문 대표 종목 `exercises.starter_rank` (11.9) | 완료 (10월 4주) |
| `V12__drop_user_goal.sql` | `users.goal` 컬럼과 `ck_users_goal` 제약 삭제 (4.6, LOG-46) | 완료 (11월 1주) |
| `V13__routine_reason.sql` | `routines.reason` — 왜 오늘 이 부위인지, 규칙이 쓴 한 줄 (11.4) | 완료 (11월 2주) |
| 요약 배지 문안 | `summaryBadge` label 및 `MIXED` 표기 확정 (8.2). enum `key`는 고정 | 완료 (8.2 표 그대로) |
| QUADS 화면 명칭 | `abductors`·`adductors` 포함이라 "앞허벅지"가 부정확 (LOG-10 한계) | "앞허벅지" 유지 — 시드 109종 중 QUADS 11종은 `quadriceps` 10 + `abductors` 1이고 `adductors`는 없다. 대부분이 대퇴사두라 이름을 바꾸지 않았다. 261종(2026-11-16)에서도 QUADS 34종 중 32종이 `quadriceps`다(`abductors`·`adductors` 각 1) |
| 우선순위 산출 | 여러 부위 동시 부족·불균형 시 보완 순서 (분석 8장) | 완료 — 「루틴생성_로직_설계서」 2장 |
| 부위별 볼륨 **주간 추이** 엔드포인트 | 8장에 시계열 경로가 없다. 2026-10-03에 `GET /analysis/weekly-volume`(월~일 주마다 부위별 세트, 판정 없음)을 만들었으나 화면에 붙일 방식이 정해지지 않아 **엔드포인트까지 걷어냈다**(LOG-30). 보여줄 방식이 정해지면 다시 만든다 | 미정 |
| 비밀번호 **변경** API | **9월 범위에 추가** (4.8) — 스키마·의존성 추가 없이 엔드포인트 1개 | LOG-21 |
| ~~루틴 수정 요청의 순서~~ | 답을 못 받아 포기한 요청이나 다른 기기의 옛 화면이 나중에 저장되어 뒤에 고친 것을 덮던 틈. 순서 번호나 버전 대신 **고칠 때 보던 값**을 실어 서버가 거절한다(11.6·11.7). 값이 처음으로 되돌아온 경우 같은 남은 것은 결정 기록 D-43의 「한계」 | 완료 (2026-12-28, #105) |
| 첫 루틴을 만들 때의 DB 연결 | `POST /routines/today`로 그날 루틴을 **처음 만드는** 요청이 10건 한꺼번에 오면 DB 연결 10개가 모두 쓰여 서로 30초를 기다리다 `500`으로 끝난다. 9건까지는 괜찮았다. #105의 시험을 준비하다 나왔다. 까닭은 아직 확인하지 않았다 — 요청 하나가 연결 둘을 함께 쥐는 것으로 보인다 | **향후 공개 서비스 확대 전 점검할 성능 과제.** 지금 쓰는 사람 수에서는 겪을 일이 드물다 |
| 이메일 변경 API | 계속 제외 — 로그인 식별자라 중복 검사·세션 처리가 따라붙고, 지인 10명 검증에서 바꿀 이유가 없다 | 필요 시 |
| 비밀번호 **재설정**(찾기) | **미구현.** d1(배포 준비) 이후로 유예했고 기간 안에 만들지 않았다. 메일 발송 수단이 스택에 없고(`build.gradle`에 mail 의존성 없음), 재설정 토큰 테이블·엔드포인트 2개·화면 2개가 필요하다. 무엇보다 **재설정 링크가 가리킬 HTTPS 도메인이 10월2주에나 생겨** 지금 만들면 동작을 확인할 수 없다. 그 전까지 비밀번호를 잊은 검증 참여자는 운영으로 대응한다(연락받아 해시 직접 갱신) | LOG-21 |
| Rate limiting | 로그인·가입·구글 로그인만 IP마다 센다(1.5) | 완료 (2026-11-10) |
| 즐겨찾기 개수 상한 | 현재 무제한. 필요 시 `409`로 추가 (5.4) | 배포 후 판단 |
| **LOG-11 작성** | 프로필에서 운동 경력 제외 결정을 「설계 변경 로그」에 신설 | 완료 |
| **LOG-14 작성** | 프로필에서 키·체중까지 제외해 **훈련 목표 1종으로 축소**한 결정. UC-01-03·계획서의 "키/체중/경력/목표"와의 차이를 기록 (2.4-(2)) | 완료 |

> `workout_sessions.memo` / `duration_override_sec`는 `V1__init.sql`에 이미 존재함을 확인했다. V3 대상 아님.

### 9.2 프론트엔드 목업 수정 필요

명세와 8월 3주 목업이 어긋나는 지점. 명세를 기준으로 목업을 고친다.

> 진행 중 세션·종료·`BACKFILL`을 전제로 한 행(재진입 다이얼로그, 빈 세션 종료, 홈 진행 중 배너 등)은 하루 기록(LOG-39)으로 전제가 없어졌다. 당시 결정의 기록으로 남겨 둔다.

| 목업 화면 | 수정 내용 | 근거 |
|---|---|---|
| 미래 날짜 선택 → "루틴 미리 짜기" 화면 | **제거**. `workout_sessions`는 미래 날짜를 받지 않는다 | 6.2. 계획/기록 분리(LOG-05), 미리 짜기는 10월 `routines` |
| 세션 내 종목 위·아래 재배치 기능 | **제거**. 종목 순서는 "수행한 순서"(첫 세트 `recordedAt`)로 고정 → 2026-11-20 사용자 요청으로 **되살림**(꾹 눌러 끌기, `exerciseOrder`) | 6.5 |
| 프로필 목표: 증량 / 유지 / 감량 (체중 축) | **훈련 목표로 교체** — 근력 / 근비대 / 지구력 / 일반 체력 (`STRENGTH`/`HYPERTROPHY`/`ENDURANCE`/`GENERAL_FITNESS`) | 4.6, 분석 1.3의 목표 축. 체중 목표는 분석·추천 로직에서 안 쓰임 |

**추가 확인분 (2026-08-31 전수 대조)** — 목업 전체를 문서와 대조해 새로 찾은 항목. 심각도 "높음"만 옮겼고, 중간·낮음 28건과 근거·줄번호는 「목업_문서_대조_평가」 C장에 있다.

| 목업 화면 | 수정 내용 | 근거 |
|---|---|---|
| 분석 › 약점 — 상위 6종 평면 리스트에 판정 라벨 직접 부착 | **2계층으로 재설계**. 판정은 하위 9종에만, 상위에는 세트 수 + `summaryBadge`만. `tiers[].verdict`는 하위 1개일 때만 값 | 8.2, 분석 2.4, LOG-09. 그대로 두면 "삼두 0 + 이두 12 → 팔 · 최적" 오판 |
| 홈 › 부위별 볼륨 "이번 주" 모드가 누적 원값에 4/10/20 판정색을 칠함 | **판정색 제거**. 이번 주는 누적 막대만, 판정색은 4주 평균 모드에서만 | 분석 2.1이 최근 7일 고정 방식을 명시적으로 배제 |
| 분석 집계 창이 이번 주를 제외한 직전 4주 | **오늘 포함 28일로 교체** — 서버 값만 사용 | 8.2. 화면 문구 "최근 4주 평균"과 최대 11일 어긋남 |
| 세션 시작 버튼들에 진행 중 세션 가드 없음 | **가드 추가** + `409 DRAFT_SESSION_EXISTS` → 재진입 다이얼로그 경로 신설 | 6.1, 6.2. `DRAFT`는 사용자당 하나 |
| 세트 0개 세션에서도 "종료" 노출, 세션 삭제 UI 부재 | 빈 세션은 **"기록 취소"(DELETE)로 교체** + 세션 삭제 진입점 추가 | 6.3(`422 EMPTY_SESSION`), 6.10 |
| 운동 시간을 세트당 ±2분 로컬 카운터 / 세트 수 임의 공식으로 산출 | **서버 `effectiveDurationSec`만 사용.** BACKFILL 세션은 시간 표기 제외 | 기록 방식 4.2·4.3, 8.5 |
| 종목 상세·통계 "총 볼륨(톤)" 지표 6종 + 이동평균 | **제거**. 톤수 방식은 쓰지 않기로 했고 내려줄 엔드포인트도 없다 | 분석 1.1, 7장(엔드포인트는 `one-rm-trend`·`session-intensity` 둘뿐) |
| 넘패드·스테퍼: `reps`/`durationSec` 최솟값 0, 중량 소수 자릿수 무제한 | **`reps` ≥ 1, `durationSec` ≥ 1, 중량 소수 2자리**로 제한 | 6.4, 6.11 |
| 상·하체 비율에서 **종아리 누락** (`lower = legs`만) | ~~하체 = QUADS + POSTERIOR + CALVES~~ → LOG-43에서 **부위당 평균 비교로 바꾸며 종아리를 뺐다**. 서버 `components` 사용 | 분석 4.3, 8.3 |
| 통계 › 부위별 8주 추이 미니차트 6개 | **제거**. 9월엔 추이 엔드포인트를 만들지 않는다 | 9.1 후속 과제로 이관 |
| 기록 탭 캘린더가 하루 1세션만 전제 (`historyData[key]` 단일 객체) | **하루 여러 세션 카드**를 그릴 수 있게 수정 | 6.1 하루 복수 세션 허용 확정 |
| 홈은 월요일 시작 주, 기록 캘린더는 일요일 시작 주 | **월요일 시작으로 통일** | 1.2 주 시작 요일 규정 신설 |

**c7 구현 시 추가 결정 (2026-09-30, LOG-28)** — 위 표에 없던 것. 화면을 실제로 옮기며 정했다.

| 목업 화면 | 수정 내용 | 근거 |
|---|---|---|
| 분석 › "AI 해설" 카드 (화면이 조립한 문장 + 처방 톤) | **제거**. 해설 API가 없고, 판정은 부족하다는 데까지만 알린다 | 8.4, 분석 2.4, 대조 평가 C-11 |
| 분석 › 신뢰도 낮으면 균형 카드를 숨김 | **숨기지 않는다.** 배너로 신뢰도만 알리고 판정은 그대로. `smallerSideZero`는 "비율을 낼 수 없어요"로 표기 | 8.3은 신뢰도와 무관하게 응답, 대조 평가 C-10 |
| 통계 › "최고 중량" 타일 | **"최고 추정 1RM"으로 교체.** 7.1은 최고 중량을 주지 않는다 | 7.1 |
| 기록 › 종목 지표 "볼륨(kg)" | **본세트 수(세트)로 교체.** 이 앱의 볼륨은 세트 수다 → 이후 **다시 kg(본세트의 무게×횟수 합)으로** 바뀌었다 — 종목 하나 안이라 무게를 그대로 더해도 비교가 된다(현재 화면, LOG-45 확인) | 분석 1.1 |
| (목업에 없음) 완료 세션 0회일 때 | 전 부위 "부족" 대신 **빈 상태 + 기록 시작 버튼** | 8.2는 0세트를 `INSUFFICIENT`로 판정 |
| (목업에 없음) 하위가 둘인 상위 부위의 막대 색 | **판정색을 칠하지 않는다**(회색). 초록이면 라벨 없이도 "최적"으로 읽힌다 | 분석 2.4, LOG-09 |
| 홈 › 부위별 볼륨 막대 6줄 + 이번 주/4주 평균 토글 | **약점 카드로 교체** — 부족·권장 이하인 **하위** 부위를 덜 한 순으로(기본 셋, 펼치면 전부) 주당 세트·막대로 보여주고, 행을 누르면 오늘 기록 화면에 그 부위 종목 시트가 열린다. **균형은 별도 카드**로 두 쌍 모두 표시. 토글은 삭제 (LOG-29) | 분석 2.1·2.4. 상위 막대에 판정색을 칠하면 LOG-09 문제가 홈에서 재발 |
| 홈 › 오늘의 루틴 추천 카드 | **루틴 기능(e2) 전까지 넣지 않는다.** "운동 시작"이 주 버튼 (LOG-29) → 10월 24일 루틴 배포로 "오늘 루틴 추천받기" 카드를 넣었다(11장) | 루틴은 10월5주. 검증 첫 주에 "준비 중" 카드가 보이면 안 됨 |
| 홈 › "이번 주 총 N세트 · M분" | **줄 전체 제거** — 시간은 분석에 안 쓰고 BACKFILL엔 없으며, 세트 수는 약점 카드가 부위별로 이미 보여준다 (LOG-29) | 기록 방식 4.3 — BACKFILL은 시간 없음 |
| 홈 › 진행 중 배너 → 재진입 다이얼로그 | 배너에 **날짜**를 적고 이어서/종료를 바로 고른다. 세트 0개면 종료 대신 삭제 (LOG-29) | 6.1·6.3. 어제 세션이 남으면 오늘 새 운동이 막힘 |

> 즐겨찾기 별표·탭은 목업 그대로 유지된다(명세가 목업에 맞췄음).
>
> **정정(2026-08-31)**: 이 자리에 "'어깨(앞)/어깨(뒤)' 2계층 표시는 목업 그대로 유지된다"고 적혀 있었으나 **사실이 아니다.** 목업에 2계층 표시는 존재하지 않는다 — `어깨(앞)`·`어깨(뒤)`·`삼두`·`이두`·`앞허벅지`·`뒤허벅지` 문자열이 목업 전체에 0회다. 목업 분석 탭은 상위 6종을 평면 리스트로 나열하고 **각 상위 항목에 판정 라벨을 직접 붙인다.** 이는 2.4가 금지한 표시 방식이므로, 2계층 리스트·펼치기·`summaryBadge`는 **신규로 설계해야 한다**(아래 표에 추가). 근거: 「목업_문서_대조_평가」 C-1.
> 프로필 항목은 **훈련 목표 1종**으로 확정(이후 훈련 목표도 2026-11-06 LOG-46에서 지웠다). UC-01-03의 "경력"(LOG-11)에 이어 "키·체중"도 제외했다(2.4-(2), LOG-14). 목업 개인 정보 화면의 키·체중 표시(대조 평가 C-21)는 **제거** 대상이 된다 — C-21이 지적한 "편집 불가" 문제도 함께 해소된다.

---

## 10. 친구 그룹 API

> 2026-10-11 신설 (LOG-38). 기능명세서 2.6, UC-05-01~07. 엔드포인트 14개 — 전체 32→46개. 같은 날 하루 기록(LOG-39)으로 운동 기록 API 2개를 지워 44개.

### 10.1 원칙

| 항목 | 규칙 |
|---|---|
| 성격 | 경쟁이 아니라 서로 보이는 것. 순위·점수 없음, 멤버는 들어온 순서 (`joinedAt` 오름차순) |
| 조회 권한 | **멤버만.** 멤버가 아니면 그룹이 있는지조차 드러내지 않도록 `403`이 아니라 `404`다(6.5와 같은 원칙) |
| 방장 권한 | 이름 변경·코드 재발급·내보내기·삭제. 멤버가 시도하면 `403 ACCESS_DENIED` — 이때는 그룹이 있다는 걸 이미 안다 |
| 방장 승계 | 방장이 나가거나 탈퇴하면 남은 멤버 중 가장 먼저 들어온 사람(`joinedAt`, 같으면 `id`)에게 넘어간다. 마지막 한 명이 나가면 그룹을 지운다 |
| 한도 | 한 그룹 20명, 한 사람 10개 그룹. 넘으면 `409 GROUP_LIMIT_EXCEEDED` |
| 초대코드 | 대문자·숫자 6자리, 헷갈리는 글자(0·O, 1·I·L) 제외 — 31자 6자리 ≈ 8.9억 가지. 무작위 생성. 입력은 소문자·공백·하이픈을 받아 준다 |
| 공개 범위 | 멤버에게 닉네임, 운동 기록(날짜·종목·세트·운동 시간), 오늘 운동 여부. **메모는 보내지 않는다.** 종료가 없으므로 친구가 운동하는 중이면 그때까지 체크한 세트가 보인다(LOG-39 — 처음에는 끝난 운동만 보였다) |
| 동시성 | 멤버가 바뀌는 일(참여·나가기·내보내기·삭제)은 그룹 행을 잠그고(`SELECT … FOR UPDATE`) 한다. 응원은 `INSERT … ON CONFLICT DO NOTHING` |

### 10.2 POST /groups

**요청** `{ "name": "새벽 헬스" }` — 앞뒤 공백(전각 공백 포함)을 걷어 1~20자

**응답 `201 Created`** — 10.4와 같은 그룹 상세. 만든 사람이 방장이자 첫 멤버이고 `inviteCode`가 담긴다.

| 상황 | 응답 |
|---|---|
| 이름이 비었거나 20자 초과 | `400 VALIDATION_ERROR` |
| 들어간 그룹이 이미 10개 | `409 GROUP_LIMIT_EXCEEDED` |

### 10.3 GET /groups

**응답 `200 OK`** — 내가 들어간 순서. 그룹은 보통 한두 개라, 들어가기 전에도 누가 오늘 운동했는지 보이게 멤버별 오늘 상태를 담는다.

```json
[{
  "id": 7, "name": "새벽 헬스", "memberCount": 3, "isOwner": true,
  "todayWorkedOutCount": 1,
  "members": [
    { "userId": 41, "nickname": "민석", "isMe": true,  "todayStatus": "NONE" },
    { "userId": 42, "nickname": "영희", "isMe": false, "todayStatus": "DONE" },
    { "userId": 43, "nickname": "철수", "isMe": false, "todayStatus": "NONE" }
  ]
}]
```

| 필드 | 규칙 |
|---|---|
| `todayWorkedOutCount` | 오늘 세트가 있는 멤버 수 |
| `members` | 들어온 순서. `todayStatus`는 10.4의 `today.status`와 같은 기준이다. 응원 수는 담지 않는다 |

### 10.4 GET /groups/{groupId}

**응답 `200 OK`**

```json
{
  "id": 7,
  "name": "새벽 헬스",
  "inviteCode": "K7P2QX",
  "isOwner": false,
  "today": "2026-10-11",
  "weekStart": "2026-10-05",
  "members": [
    {
      "userId": 42, "nickname": "영희", "isOwner": true, "isMe": false,
      "joinedAt": "2026-10-11T09:00:00+09:00",
      "today": { "status": "DONE", "sessionId": 1166, "cheerCount": 2, "cheeredByMe": true },
      "week": { "dayCount": 3, "totalDurationSec": 9900, "workoutDates": ["2026-10-06", "2026-10-08", "2026-10-11"] }
    }
  ]
}
```

| 필드 | 규칙 |
|---|---|
| `inviteCode` | 멤버 누구에게나 준다. 다시 만드는 것만 방장이 한다 |
| `weekStart` | 이번 주 월요일(1.2, 홈의 "이번 주"와 같은 기준). 주는 월~일 |
| `today.status` | `DONE` 오늘 기록에 세트가 있음(사후 입력 포함) / `NONE`. 기록을 열기만 하고 체크하지 않았으면 `NONE` |
| `today.sessionId` | 응원할 대상인 오늘 기록. `NONE`이면 `null` |
| `week.dayCount` | 이번 주 운동한 날 수 (사후 입력·GTG만 한 날 포함). 이전 이름 `sessionCount` |
| `week.totalDurationSec` | 그날들의 `effectiveDurationSec` 합. 시간이 없는 사후 입력은 빠진다(보정값이 있으면 들어간다) |
| `week.workoutDates` | 운동한 날짜, 오름차순 |

멤버 전원의 이번 주 기록과 세트를 **한 번에** 읽어 메모리에서 나눈다. 별도 집계 테이블은 없다.

### 10.5 방장 — PATCH /groups/{groupId}, DELETE /groups/{groupId}, POST /groups/{groupId}/invite-code

| 요청 | 응답 | 비고 |
|---|---|---|
| `PATCH` `{ "name": "새 이름" }` | `200` 그룹 상세 | 10.2와 같은 이름 규칙 |
| `DELETE` | `204` | 멤버십은 FK 연쇄 삭제. 멤버들의 운동 기록은 그대로 |
| `POST …/invite-code` | `200 { "inviteCode": "M4R8TW" }` | 옛 코드·링크로는 더 들어올 수 없다 |

멤버가 시도하면 `403 ACCESS_DENIED`, 멤버가 아니면 `404`.

### 10.6 GET /groups/invite/{code}

초대 링크로 들어왔을 때 **참여 전에** 보여줄 정보. 참여하면 무엇이 공개되는지 화면이 함께 안내한다.

```json
{ "groupId": 7, "name": "새벽 헬스", "memberCount": 4, "ownerNickname": "민석", "alreadyMember": false, "full": false }
```

없는 코드는 `404`. 로그인이 필요하다 — 참여하려면 어차피 계정이 있어야 하고, 화면은 로그인 뒤 이 미리보기로 돌아온다.

### 10.7 POST /groups/join

**요청** `{ "code": "k7p-2qx" }` — 소문자·공백·하이픈은 서버가 다듬는다

| 상황 | 응답 |
|---|---|
| 참여함 | `201 { "groupId": 7, "name": "새벽 헬스", "alreadyMember": false }` |
| 이미 멤버 | `200 { …, "alreadyMember": true }` — 오류가 아니다. 링크를 두 번 누르는 일은 흔하다 |
| 없는 코드 | `404` |
| 그룹 20명 / 내 그룹 10개 | `409 GROUP_LIMIT_EXCEEDED` |

### 10.8 DELETE /groups/{groupId}/members/me · DELETE /groups/{groupId}/members/{memberId}

- **나가기**(`me`): `204`. 방장이면 10.1의 승계 규칙, 마지막 한 명이면 그룹 삭제
- **내보내기**(방장): `204`. 방장 자신은 `400`(나가기를 쓴다), 멤버가 아니면 `404`
- 나가거나 내보내져도 그 사람의 운동 기록과 보낸 응원은 남는다
- 회원 탈퇴(4.7) 때도 방장인 그룹은 같은 규칙으로 넘어간다. `friend_groups.owner_id`에는 연쇄 삭제를 걸지 않았다 — 걸면 방장 한 명의 탈퇴로 남은 멤버들의 그룹이 사라진다

### 10.9 멤버 기록 — GET …/members/{memberId}/calendar · GET …/members/{memberId}/days/{date}

보는 사람과 대상이 **같은 그룹 멤버**여야 한다. 아니면 `404`.

- **calendar** `?year=2026&month=10` — 6.8과 같은 모양. `year`는 2000~2100
- **days/{date}** — 그날 기록. 6.5 기록 상세에서 **메모·세트 id·클라이언트 키를 뺀** 모양이다. 운동하지 않은 날이면 `session`이 `null`이다

```json
{
  "userId": 42, "nickname": "영희", "date": "2026-10-11",
  "session": {
    "id": 1166,
    "startedAt": "2026-10-11T19:12:03+09:00", "endedAt": "2026-10-11T20:22:41+09:00",
    "durationSec": 4200,
    "exercises": [{ "exerciseId": 1, "exerciseName": "바벨 벤치프레스", "exerciseNameEn": "Barbell Bench Press", "measureType": "WEIGHT_REPS",
                    "sets": [{ "setNo": 1, "weightKg": 40.00, "reps": 10, "durationSec": null, "isWarmup": false }] }],
    "cheerCount": 2, "cheeredByMe": true
  }
}
```

메모는 빈 값으로 내리지 않고 **필드 자체를 두지 않는다** — `null`이면 "메모가 없다"로 읽힌다. `exerciseNameEn`은 화면이 종목 카드에 동작 그림을 붙이는 데 쓴다(그림 파일 이름이 영문명에서 나온다).

### 10.10 PUT·DELETE /groups/{groupId}/sessions/{sessionId}/cheer

| 요청 | 응답 |
|---|---|
| `PUT` | `200 { "cheerCount": 3, "cheeredByMe": true }` — 두 번 눌러도 한 번이다 |
| `DELETE` | `200 { "cheerCount": 2, "cheeredByMe": false }` — 누르지 않았어도 오류가 아니다 |

| 상황 | 응답 |
|---|---|
| 내 운동 | `400 VALIDATION_ERROR` |
| 기록 주인이 이 그룹 멤버가 아님 / 내가 멤버가 아님 | `404` |

응원은 그룹이 아니라 **하루 기록**에 붙는다. 같은 사람과 그룹 두 개를 함께해도 그 사람의 운동은 하나라, 어느 그룹에서 눌렀든 같은 응원이다. 하루에 두 번 운동해도 응원은 그 하루에 하나다(LOG-39).

### 10.11 스키마 (V8)

| 테이블 | 컬럼 | 제약·인덱스 |
|---|---|---|
| `friend_groups` | `id`, `name VARCHAR(20)`, `invite_code VARCHAR(6)`, `owner_id`, `created_at`, `updated_at` | `invite_code` UNIQUE, `owner_id` FK(연쇄 삭제 없음) + 인덱스 |
| `friend_group_members` | `id`, `group_id`, `user_id`, `joined_at` | `(group_id, user_id)` UNIQUE, 두 FK 연쇄 삭제, `user_id` 인덱스 |
| `cheers` | `id`, `session_id`, `user_id`, `created_at` | `(session_id, user_id)` UNIQUE, 두 FK 연쇄 삭제, `user_id` 인덱스 |

테이블 이름을 `groups`가 아니라 `friend_groups`로 둔 것은 `GROUP`이 SQL·JPQL 예약어이고, 종목의 "계열"(`exercises.group_name`, `V6`)과도 헷갈리기 때문이다.

---

## 11. 오늘의 루틴 API

> 2026-10-24 신설 (LOG-40). 「루틴생성_로직_설계서」, 기능명세서 2.1, UC-03-03~06. 엔드포인트 8개 — 전체 44→52개.
> **1단계(규칙 루틴)** 기준으로 썼다. LLM 연결(3단계, LOG-41)은 응답 모양을 바꾸지 않았다 — `generatedBy`가 `LLM`이 되고 `comment`가 LLM의 설명이 될 뿐이다. LLM은 서버 환경변수 `LLM_ENABLED`·`GEMINI_API_KEY`로 켠다(`app.llm.*`, 「루틴생성_로직_설계서」 5.3·13장).

### 11.1 원칙

| 항목 | 규칙 |
|---|---|
| 역할 분담 | **부위·세트는 규칙**이 정한다(분석 결과 + 회복 + 하루 총량). 종목·순서·설명은 LLM이, 없거나 실패하면 규칙이 정한다. 화면에 보이는 숫자(근거·세트·반복 범위)는 전부 규칙이 쓴다 |
| 하루 하나 | 사용자의 하루에 루틴은 하나다. **다시 만들기는 없다** — 마음에 안 들면 후보정(11.6·11.7)한다. 하루 하나라 만족도·수행률이 루틴과 1:1이다 |
| 기준일 | 판정은 **어제**까지의 기록으로 한다(`referenceDate`). 오늘 체크한 세트가 오늘 루틴의 근거를 흔들지 않게. 회복 제외(오늘·어제 한 부위)만 오늘 기록까지 본다 |
| 계획 저장 | 계획은 `routine_items`에만 있다. `workout_sets`에 계획 행을 넣지 않는다(LOG-05) — 기록 화면이 "계획 − 체크한 세트"로 남은 계획을 다시 만든다 |
| 원래 계획 | 후보정은 지우지 않고 원래 값을 남긴다(`original_exercise_id`·`original_sets`·`removed`). 수행률의 분모가 **후보정 전 원래 계획**이다(설계서 11.2) |
| 권한 | 남의 루틴은 있는지조차 드러내지 않도록 `404`(6.5·10.1과 같은 원칙) |

### 11.2 POST /routines/today

**요청** 본문 없음.

**응답 `201 Created`** (오늘 첫 루틴) / **`200 OK`** (오늘 루틴이 이미 있음) — 11.4의 루틴. 동시에 두 번 눌러도 하나만 생긴다(`INSERT … ON CONFLICT DO NOTHING`).

만들 때 **그날 기록을 열어(6.2) `routineId`를 채운다.** 기록 화면은 그 값으로 루틴을 찾아 남은 계획을 붙인다.

오늘 할 부위가 없으면(전부 회복 중이거나 충분) `items`가 빈 루틴이 만들어지고, `reason`이 왜 없는지를 말하고 `comment`가 쉬어 가라는 문장이다. 버튼을 막지 않는다 — 기록이 없는 사람도 기본값(주 5회, 큰 근육부터)으로 루틴을 받는다 — 첫날은 밀기 묶음(설계서 2.6).

### 11.3 GET /routines/today · GET /routines/feedback-pending

| 요청 | 응답 |
|---|---|
| `GET /routines/today` | `200` 오늘 루틴 / `204` 아직 받지 않음 |
| `GET /routines/feedback-pending` | `200` 만족도를 물을 지난 루틴 / `204` 물을 루틴 없음 |

`feedback-pending`은 다음 홈 방문 때 **한 번만** 묻기 위한 것이다(설계서 11.4). 최근 7일(`feedback-lookback-days`)의 지난 루틴 중 **루틴 부위를 체크한 가장 최근 하나**만 본다. 그 루틴에 이미 답했거나 건너뛰었으면 더 오래된 루틴은 묻지 않는다 — 밀린 숙제처럼 연달아 묻지 않게. 오늘 루틴은 여기 오지 않는다(홈 카드가 `askFeedback`으로 묻는다). 홈은 **들어올 때만** 부른다. 켜 둔 채 날이 바뀌었을 때는 부르지 않는다(결정 기록 D-38).

`routines/today`의 "오늘"은 **서버의 날짜**(Asia/Seoul)다. 기기 시계가 몇 초 빠르면 자정 직후에 어제 루틴이 온다. 오늘 카드에 쓰기 전에 `routineDate`를 요청을 보낸 때의 한국 날짜와 견준다. 기기의 현지 날짜와 견주면 안 된다 — 해외에서는 다른 것이 정상이다. 8.2·8.3의 `referenceDate`도 같다.

### 11.4 GET /routines/{routineId}

**응답 `200 OK`**

```json
{
  "id": 31,
  "routineDate": "2026-10-24",
  "referenceDate": "2026-10-23",
  "generatedBy": "RULE",
  "reason": "아직 분석할 기록이 없어서 큰 근육부터 시작해요. 오늘은 밀기 날이에요.",
  "comment": "큰 근육부터 시작해서 작은 근육으로 마무리하는 순서예요.",
  "lowConfidence": true,
  "totalSets": 18,
  "doneSets": 4,
  "items": [
    {
      "id": 101, "position": 1,
      "muscleGroup": "CHEST", "muscleLabel": "가슴",
      "exerciseId": 5, "exerciseName": "바벨 벤치프레스", "exerciseNameEn": "Barbell Bench Press - Medium Grip",
      "measureType": "WEIGHT_REPS", "equipment": "BARBELL",
      "plannedSets": 3, "targetMin": 8, "targetMax": 12,
      "firstTime": true,
      "basisWeeklySets": 0.0, "basisVerdict": "INSUFFICIENT", "basisVerdictLabel": "부족",
      "removed": false, "adjusted": false,
      "doneSets": 4
    }
  ],
  "feedback": { "rating": null, "reason": null, "skipped": false },
  "askFeedback": true
}
```

| 필드 | 규칙 |
|---|---|
| `generatedBy` | `RULE` / `LLM`. LLM이 꺼져 있거나 호출·검사에 실패하면 `RULE` |
| `reason` | **왜 오늘 이 부위인지** 한 줄(2026-11-13). LLM이 켜져 있어도 규칙이 쓴다 — 묶음을 정한 부위의 주당 세트 · 판정 · 쉰 날수, 회복으로 쉬는 묶음, 과다 경계 때문에 줄여 담은 부위처럼 규칙이 실제로 본 값만 적는다. 예: "어제 한 밀기는 쉬고, 어깨 후면이 주 3세트로 부족해서 오늘은 당기기 날이에요." 담은 부위가 없으면 왜 없는지를 말한다. 이 필드가 생기기 전에 만든 루틴은 `null`(설계서 7.3) |
| `comment` | 종목을 그렇게 고른 이유 한 문장. 숫자는 쓰지 않는다. LLM이 쓰면 그 루틴의 구성(익숙한 종목과 처음인 종목, 나눈 두 종목의 차이, 부족한 부위를 채운 종목)을 말하고, 규칙 문장은 그날 담긴 부위(큰 근육·작은 근육·코어)로 고른다(설계서 5.2 · 7.2). **교체·빼기를 한 루틴은 지금 남은 항목으로 다시 고른 규칙 문장이다**(2026-11-17) — 처음 설명이 바꾼 종목이나 뺀 부위를 말하지 않게. 세트만 바꿨으면 처음 설명 그대로(설계서 8장) |
| `lowConfidence` | 기준일까지 4주 동안 본세트를 한 날이 신뢰도 임계(8.5) 미만. 저장하지 않고 읽을 때 계산한다. 화면이 "기록이 쌓일수록…" 안내를 띄운다 |
| `totalSets` | 빼지 않은 항목의 `plannedSets` 합 |
| `doneSets` | 빼지 않은 항목마다 `min(그날 체크한 본세트, plannedSets)`의 합 — 진행 표시용. 계획보다 많이 해도 계획만큼만 센다 |
| `items` | `position` 순. 큰 근육 → 작은 근육 → 코어. 뺀 항목도 `removed: true`로 내려온다. 한 부위가 두 종목(3+3세트)일 수 있다 — 기록이 없는 사람의 첫 루틴은 가슴 둘 · 어깨 전·측면 · 삼두, 네 항목 18세트다(설계서 2.6) |
| `items[].targetMin`·`targetMax` | 반복 범위 — 측정 유형으로 고정. 중량 8\~12회, 맨몸 10\~15회, 시간 30\~60**초**(설계서 9.1). 중량은 정하지 않는다 |
| `items[].firstTime` | 루틴 날짜 전에 이 종목 세트가 하나도 없다. 화면이 [처음]과 "동작 보기"를 띄운다 |
| `items[].basisWeeklySets`·`basisVerdict` | 근거 — 만든 날 기준 최근 4주 주당 평균 세트와 판정(8.2). "가슴 · 주 0세트(부족)" |
| `items[].adjusted` | 교체·세트 조정·빼기 중 하나라도 했다 |
| `items[].doneSets` | 그날 이 종목의 체크한 본세트 수 (워밍업·GTG 제외) |
| `askFeedback` | **오늘** 루틴이고, 루틴 부위를 하나라도 체크했고, 아직 답하지 않았다 — 홈 카드 아래 "오늘 루틴 어땠어요?" |

### 11.5 GET /routines/{routineId}/items/{itemId}/alternatives

교체 후보. **같은 판정 부위**에서 루틴에 이미 있는 종목을 빼고, 최대 10개. 내 종목(5.9)은 나오지 않는다(2026-11-18).

```json
[{ "exerciseId": 34, "exerciseName": "랫풀다운: 와이드 그립", "exerciseNameEn": "Wide-Grip Lat Pulldown",
   "equipment": "CABLE", "measureType": "WEIGHT_REPS", "firstTime": true, "sameEquipment": false }]
```

정렬은 **기구가 다른 종목 먼저**(LOG-08 — 기구가 없어서 바꾸는 경우가 많다) → 최근 8주에 자주 한 순 → 입문 대표 종목 순(설계서 4.1) → 흔한 종목 순(`common_rank`, 2026-11-16) → 시드 순. `sameEquipment`는 화면이 "다른 기구 / 같은 기구"로 묶는 데 쓴다. 읽기만 하므로 지난 루틴에도 답한다 — 고칠 수 있는지는 이 응답으로 알 수 없다.

### 11.6 PATCH /routines/{routineId}/items/{itemId}

**요청** — 보내지 않은 항목은 그대로 둔다.

```json
{ "plannedSets": 5, "expectedExerciseIds": [12], "expectedPlannedSets": [3, 4] }
{ "exerciseId": 34, "expectedExerciseIds": [12] }
```

| 필드 | 규칙 |
|---|---|
| `exerciseId` | 선택. **같은 판정 부위**의 종목만. 반복 범위와 `firstTime`은 새 종목으로 다시 정한다 |
| `plannedSets` | 선택. 1~10 |
| `expectedExerciseIds` | 선택. 고칠 때 화면이 알던 이 항목의 종목. 1~10개. `plannedSets`만 고칠 때도 보낸다 — 세트 수는 보던 그 종목의 세트 수다 |
| `expectedPlannedSets` | 선택. 고칠 때 화면이 알던 세트 수. 1~10개. `plannedSets`를 보낼 때 함께 보낸다 |

**보던 값**(2026-12-28, 결정 기록 D-43). 항목의 지금 값이 보던 값 안에 있을 때만 고친다. 아니면 다른 창·기기에서 바꿨거나 늦게 닿은 옛 요청이다. 둘 이상 보낼 수 있는 것은 앞서 보낸 것의 답을 잃으면 그것이 저장됐는지 모르기 때문이다 — 위의 `[3, 4]`는 "서버가 3이라고 했고, 그 뒤 4를 보냈는데 저장됐는지 모른다"이다. 확인하지 않은 남의 값은 넣지 않는다.

| 지금 항목이 | 응답 |
|---|---|
| 보낸 `expected…`에 모두 맞다 | 고친다 |
| 이미 바꾸려는 값이다(다시 닿은 같은 요청이거나, 다른 기기에서 똑같이 고쳤다). 나머지는 맞다 | `200`. 바뀌는 것이 없다 |
| 그 밖이거나 빠졌다 | `409 ROUTINE_ITEM_CHANGED` |

둘 다 보내지 않으면 견주지 않고 그대로 저장한다. **이 칸을 모르는 예전 화면**이다. 그 요청은 보호되지 않는다. 일부만 보내면(세트를 고치면서 하나만, 또는 `expectedPlannedSets`만) 예전 화면으로 치지 않고 `400`이다.

**응답 `200 OK`** — 바뀐 루틴(11.4). 처음 바꿀 때 원래 종목·세트를 `original_*`에 남긴다. 몇 번을 바꿔도 원래 값은 처음 것이다.

| 상황 | 응답 |
|---|---|
| 다른 부위의 종목 | `400 VALIDATION_ERROR` — 다른 부위로 바꾸면 루틴의 근거("이 부위가 부족하다")가 성립하지 않는다. 다른 부위는 기록 화면에서 직접 추가한다 |
| 내 종목(5.9) | `400 VALIDATION_ERROR` — 직접 만든 종목은 루틴에 넣지 않는다(「내종목_설계서」 결정 8). 남의 내 종목은 `404` |
| 빼지 않은 다른 항목에 이미 있는 종목 | `400 VALIDATION_ERROR` — 같은 종목이 두 항목이면 그날 세트가 두 항목에 다 잡혀 진행(`doneSets`)이 두 번 세어진다. 교체 후보(11.5)도 이런 종목은 빼고 보인다(2026-11-17) |
| `plannedSets`가 1~10 밖 | `400 VALIDATION_ERROR` |
| `expected…`가 비었거나 10개를 넘거나, `null`·범위 밖의 값이 있거나, 일부만 보냄 | `400 VALIDATION_ERROR` |
| 항목이 보던 것과 다르거나 빠짐 | `409 ROUTINE_ITEM_CHANGED` — 칸의 형식, 내 루틴인지, 지난 루틴인지 다음에 보고, 종목 규칙(부위·내 종목·중복)보다 먼저 본다 |
| 지난 루틴 | `400 VALIDATION_ERROR` — 고치면 이미 쌓인 수행률이 바뀐다. `routineDate`가 **서버의 오늘(Asia/Seoul)** 이 아니면 지난 루틴이다 |
| 없는 종목 / 없는·남의 루틴·항목 | `404` |

지난 루틴이라는 거절은 다른 입력 오류와 코드가 같다. 화면은 이 응답으로 날이 바뀐 것을 짐작하지 않는다 — 보내기 전에 `routineDate`를 한국 날짜와 견주고, 거절되면 11.4를 다시 읽어 맞춘다(결정 기록 D-39).

**요청이 겹칠 때**(11.7도 같다. 결정 기록 D-41)

| 서버가 하는 것 | 하지 않는 것 |
|---|---|
| 루틴 행을 잠그고(`SELECT … FOR NO KEY UPDATE`) 항목을 읽는다. 같은 루틴을 고치는 요청은 하나씩 저장되고, 서로의 변경을 되돌리지 않는다. 읽기 · 다른 루틴 · 세트 기록은 기다리지 않는다 | 보낸 순서를 알지 못한다. 먼저 닿은 것이 먼저 저장된다. 늦게 닿은 옛 요청은 보던 값으로 가려 거절한다(D-43) |
| 응답은 그 요청이 저장된 때의 루틴 전체다. 앞서 저장된 다른 요청의 변경이 들어 있다 | 응답을 잃은 쪽에 저장됐는지 알려 주지 않는다 |

그래서 부르는 쪽은 **앞의 응답을 받은 뒤에 다음 것을 보내고**, 응답을 잃었거나 `200`인데 루틴이 아니면(알던 항목이 빠진 것도) 11.4로 저장됐는지 본다. 응답을 기다리다 포기한 요청도 나중에 저장될 수 있다. 취소해도 서버가 이미 받은 것은 되돌리지 못한다. 그사이 다시 고쳤으면 포기한 요청은 `409`가 된다. 11.6과 11.7은 같은 요청을 두 번 보내도 결과가 같다.

### 11.7 DELETE /routines/{routineId}/items/{itemId}

**요청** — `?expectedExerciseId=12`. 빼겠다고 확인한 종목(2026-12-28, 결정 기록 D-43).

**응답 `200 OK`** — 바뀐 루틴(11.4). 항목을 지우지 않고 `removed: true`로 남긴다(11.1 원래 계획). 되돌리기는 없다. 지난 루틴이면 `400`(11.6과 같다).

항목 번호는 교체해도 같다. 그래서 확인한 종목을 함께 받아, 그사이 다른 종목이 됐으면 빼지 않는다. 되돌리기가 없기 때문이다.

| 상황 | 응답 |
|---|---|
| 항목이 확인한 종목이다. 세트 수가 바뀐 것은 보지 않는다 | `200` |
| 이미 뺀 항목이다 | `200`. 바뀌는 것이 없다 |
| 그사이 다른 종목이 됐다 | `409 ROUTINE_ITEM_CHANGED` |
| 값이 비었거나 양의 정수가 아니다 | `400`. 빼지 않는다 |
| `expectedExerciseId`가 아예 없다 | 예전 화면이다. 전처럼 종목을 보지 않고 뺀다 |

### 11.8 PUT /routines/{routineId}/feedback

**요청** — 답하거나 건너뛴다.

```json
{ "rating": "OKAY", "reason": "TOO_MUCH" }
{ "skipped": true }
```

| 필드 | 규칙 |
|---|---|
| `rating` | `GOOD` / `OKAY` / `BAD` |
| `reason` | 선택. `EXERCISE`(종목이 안 맞음) / `TOO_MUCH`(양이 많음) / `TOO_LITTLE`(양이 적음) / `OTHER`. `GOOD`이면 보내도 저장하지 않는다 |
| `skipped` | `true`면 건너뜀. 다시 묻지 않는다 |

**응답 `200 OK`** — 바뀐 루틴(11.4).

| 상황 | 응답 |
|---|---|
| `rating`도 `skipped`도 없음 | `400 VALIDATION_ERROR` |
| 이미 답했거나 건너뜀 | `409 ROUTINE_FEEDBACK_EXISTS` — 루틴당 한 번 |
| 없는·남의 루틴 | `404` |

지난 루틴에도 답할 수 있다(다음 방문 시트, 11.3).

### 11.9 스키마 (V10·V11)

| 테이블 | 컬럼 | 제약·인덱스 |
|---|---|---|
| `routines` | `id`, `user_id`, `routine_date`, `reference_date`, `generated_by`, `llm_attempts`, `fallback_reason`, `comment`, `comment_by`, `reason`, `final_check_passed`, `final_check_failures`, `feedback_rating`, `feedback_reason`, `feedback_skipped`, `feedback_at`, `created_at` | `(user_id, routine_date)` UNIQUE, `user_id` FK 연쇄 삭제, 열거값 CHECK |
| `routine_items` | `id`, `routine_id`, `position`, `muscle_group`, `exercise_id`, `planned_sets`, `target_min`, `target_max`, `first_time`, `basis_weekly_sets`, `basis_verdict`, `original_exercise_id`, `original_sets`, `removed` | `routine_id` FK 연쇄 삭제 + 인덱스, `exercise_id` FK, `planned_sets` 1~10 |
| `workout_sessions` | `routine_id` → `routines(id)` | FK `ON DELETE SET NULL` (V10) |
| `exercises` | `starter_rank SMALLINT NULL` | 입문 대표 종목 순위(V11, 설계서 4.1). 값은 종목 CSV → 반복 마이그레이션 |

`llm_attempts`·`fallback_reason`·`comment_by`·`final_check_*`는 응답에 내리지 않는다 — 검증 지표(LLM 1차 통과율, 폴백률, 운동학적 기준 통과율)를 계산하는 데 쓴다(설계서 11장). 1단계 루틴은 `generated_by = RULE`, `fallback_reason = LLM_DISABLED`로 남아, LLM 연결 뒤 규칙 루틴과 LLM 루틴을 나눠 비교할 수 있다.

### 11.10 설정값 (`app.routine.*`)

| 설정 | 기본값 | 의미 |
|---|---|---|
| `target-weekly-sets` | 10 | 부위당 주간 목표 세트 (권장 구간의 아래 끝) |
| `per-muscle-min-sets` · `per-muscle-max-sets` | 3 · 6 | 하루 한 부위 세트 범위 |
| `daily-min-sets` · `daily-max-sets` | 12 · 18 | 하루 총 세트 범위 |
| `recovery-hours` · `recovery-threshold-pct` | 48 · 30 | 마지막으로 운동한 시각부터 48시간 동안 피로가 100% → 0%로 준다. 30% 이상 남은 부위와 그 묶음은 뺀다(2026-12-02, D-27. 그 전에는 `recovery-days` 2 — 오늘·어제) |
| `default-days-per-week` | 5 | 기록이 적을 때 쓰는 주당 운동 일수. 기록이 있으면 꽉 찬 주 동안 본세트를 한 날 ÷ 주 수를 반올림한다(설계서 1.2) |
| `min-known-days` | 3 | 본세트를 한 날이 이보다 적으면 주당 일수를 기본값으로 |
| `candidates-per-muscle` | 5 | 부위당 후보 종목 |
| `history-weeks` · `history-max-candidates` | 8 · 3 | 해 본 종목을 보는 기간과 후보 안의 최대 개수 |
| `feedback-lookback-days` | 7 | 만족도를 물을 지난 루틴을 찾는 기간 |

LLM 설정은 `app.llm.*`(`enabled`, `model`, `timeout-ms`, `temperature`, `max-retries`, `max-output-tokens`)에 따로 있다 — 「루틴생성_로직_설계서」 13장.

---

## 12. 알림 API

> 2026-11-15 신설. 「알림_설계서」. 엔드포인트 4개 — 전체 54→58개.

웹 푸시(VAPID) 알림 네 종류 — 운동 리마인더, 주간 요약, 응원 받음, 그룹 소식. 알림을 보내는 쪽은 API가 아니라 서버의 예약 작업(30분마다)과 그룹 일(응원·참여·방장 위임)이다. 여기 있는 API는 설정과 기기 등록뿐이다.

### 12.1 GET /users/me/notification-settings

**응답 `200 OK`**

```json
{
  "pushAvailable": true,
  "vapidPublicKey": "BOr...",
  "subscriptionCount": 1,
  "saved": true,
  "reminder": { "enabled": true, "days": ["MONDAY", "WEDNESDAY", "FRIDAY"], "time": "19:00" },
  "summary":  { "enabled": true, "day": "SUNDAY", "time": "20:00" },
  "cheer": true,
  "group": true
}
```

| 필드 | 설명 |
|---|---|
| `pushAvailable` · `vapidPublicKey` | 서버에 VAPID 키가 있어 보낼 수 있는지와, 브라우저가 구독할 때 쓰는 공개키(base64url). 키가 없으면(로컬 기본) `false` · `null` — 화면은 알림 켜기를 막는다 |
| `subscriptionCount` | 이 계정에 등록된 기기 수. 0이면 아무것도 받지 않는다 |
| `saved` | 저장된 설정인지. `false`면 기본값이고 `reminder.days`는 최근 4주에 두 번 이상 운동한 요일(없으면 월·수·금) |
| `reminder` | 운동 리마인더. 고른 요일·시각에, 그날 일반 운동 기록이 없을 때 보낸다 — GTG만 기록한 날에도 보낸다(D-35). 제목 "오늘은 운동하는 날이에요"만, 본문 없음(2026-11-28 — 전엔 루틴의 이유 문장, 루틴이 비면 안 보냄) |
| `summary` | 주간 요약. 고른 요일·시각에 주 1회 — **2026-11-28부터 보내지 않는다**(결정 기록 D-20, 화면에서도 숨김). 값은 그대로 받고 저장한다 |
| `cheer` · `group` | 응원 받음 · 그룹 소식(새 멤버 → 방장에게, 방장 위임 → 새 방장에게). 일이 생긴 즉시 보낸다(조용한 시간은 2026-11-28에 뺐다) |

### 12.2 PUT /users/me/notification-settings

**요청** — 12.1의 `reminder` · `summary` · `cheer` · `group`과 같은 모양.

| 상황 | 응답 |
|---|---|
| 저장 | `200 OK` — 12.1과 같은 응답(`saved: true`) |
| 시각이 30분 단위가 아님 | `400 VALIDATION_ERROR` — 2026-11-28부터 하루 내내(00:00\~23:30) 고를 수 있다 |
| 리마인더를 켰는데 요일이 없음 | `400 VALIDATION_ERROR` |
| 요일 목록에 `null`이 섞임 | `400 VALIDATION_ERROR` |

### 12.3 POST /users/me/push-subscriptions

**요청** — 브라우저 `PushSubscription.toJSON()` 그대로.

```json
{ "endpoint": "https://fcm.googleapis.com/fcm/send/…", "keys": { "p256dh": "BNc…", "auth": "tBH…" } }
```

| 상황 | 응답 |
|---|---|
| 등록 | `200 OK` — 12.1과 같은 응답. 처음 켜는 사람이면 설정을 기본값으로 저장한다 |
| 같은 `endpoint`가 이미 있음 | `200 OK` — 주인과 키만 바꾼다(같은 브라우저로 다른 계정에 로그인한 경우) |
| `endpoint`가 https가 아님, `p256dh`가 P-256 공개키(65바이트, 곡선 위의 점)가 아님, `auth`가 16바이트가 아님 | `400 VALIDATION_ERROR` |
| `endpoint`의 호스트가 브라우저 회사의 푸시 서버가 아님(아래), 계정 정보(`user:pw@`)나 443이 아닌 포트가 붙음 | `400 VALIDATION_ERROR` — 서버 로그에 그 호스트를 남긴다 |
| 이미 10개를 등록한 계정이 새 기기를 등록 | `400 VALIDATION_ERROR`. 이미 등록한 기기를 다시 보내는 것은 된다 |

**받는 호스트** — `fcm.googleapis.com`(크롬·삼성 인터넷 등 크로미움 계열), `*.push.services.mozilla.com`(파이어폭스), `*.push.apple.com`(사파리), `*.notify.windows.com`(엣지). 서버는 알림 때마다 저장된 주소로 요청을 보내므로, 아무 주소나 받으면 로그인한 누구나 서버가 내부망이나 남의 서버를 부르게 할 수 있다(「알림_설계서」 4.2).

### 12.4 DELETE /users/me/push-subscriptions

**요청** `{ "endpoint": "…" }` → `204 No Content`. 내 기기가 아니거나 없으면 아무 일도 하지 않는다(로그아웃·권한 해제가 겹쳐 두 번 와도 된다).

> 푸시 서버가 "구독이 없다"(404·410)고 답하면 서버가 그 기기를 지운다. 회원 탈퇴 시 기기와 설정도 함께 지운다(연쇄 삭제, V14).

**서버 설정** — `app.push.public-key` · `private-key`(환경변수 `VAPID_PUBLIC_KEY` · `VAPID_PRIVATE_KEY`, `./gradlew vapidKeys`로 만든다), `subject`(사이트 주소). 둘 다 비면 알림을 보내지 않고 예약 작업도 돌지 않는다.

---

## 13. 기록 가져오기 API

> 2026-11-19 신설. 「기록가져오기_설계서」. 엔드포인트 2개 — 전체 61→63개.

다른 운동 앱의 기록 글을 붙여넣어 우리 기록에 넣는다. 첫 판은 **바디캘린더의 "운동 일지 내보내기" 글**만 읽는다. 미리보기가 날짜별로 읽고 우리 종목에 맞춘 결과를 주면, 화면이 사용자가 고친 대로 저장을 보낸다. 들어간 세트는 직접 기록한 세트와 같다 — 분석·회복·1RM·히스토리에 그대로 들어간다.

### 13.1 POST /imports/preview

글을 읽고 맞추기만 한다. 저장하지 않는다.

**요청**

```json
{ "text": "2026-11-18 바디캘린더 472번째 운동 일지\n\n유산소1 복부1 등1 가슴1\n\n자유 운동 3분 10세트 2.8톤\n\n풀업: 중량\n1세트 40kg 10회\n…" }
```

**응답 `200 OK`**

```json
{
  "days": [
    {
      "date": "2026-11-18",
      "sourceWorkoutId": "472",
      "minutes": 3,
      "exercises": [
        {
          "source": "풀업: 중량",
          "status": "MATCHED",
          "exercise": { "id": 23, "nameKo": "중량 풀업", "measureType": "WEIGHTED_BODYWEIGHT", "mine": false },
          "guess": null,
          "allowedMeasureTypes": ["WEIGHT_REPS", "BODYWEIGHT_REPS", "WEIGHTED_BODYWEIGHT"],
          "sets": [ { "kind": "SET", "weightKg": 40, "reps": 10, "durationSec": null } ]
        },
        {
          "source": "월 슬라이드",
          "status": "UNREGISTERED",
          "exercise": null,
          "guess": { "equipment": "BODYWEIGHT", "measureType": "BODYWEIGHT_REPS" },
          "allowedMeasureTypes": ["BODYWEIGHT_REPS"],
          "sets": [ { "kind": "SET", "weightKg": null, "reps": 30, "durationSec": null } ]
        }
      ],
      "conflict": null
    }
  ],
  "repeated": 0
}
```

| 필드 | 설명 |
|---|---|
| `days` | 날짜 순. **미래 날짜와 근력 종목이 없는 날(유산소만)은 없다.** 같은 날짜라도 일지 번호가 다르거나 번호가 없으면 따로 온다(글에 나온 순서). 번호와 내용이 모두 같은 되풀이는 하나만 온다(D-31) |
| `repeated` | 날짜·번호·내용이 모두 같아 뺀 되풀이의 수. 0이면 없다. 화면이 "똑같은 일지가 두 번 있어 한 번만 읽었어요"를 보인다 |
| `conflict` | **번호 없는** 일지가 같은 날 앞에 또 있으면 물어야 할 까닭("번호 없는 똑같은 일지가 또 있어요" / "번호 없는 일지가 같은 날 또 있어요"), 아니면 `null`. 그 일지는 저장할 때 `onConflict`가 꼭 있어야 한다(13.2) |
| `sourceWorkoutId` | 날짜 줄의 `472번째`에서 읽은 일지 번호(글자). 없으면 `null`. 저장 요청에 그대로 돌려보낸다 |
| `minutes` | 요약 줄의 `N분`. 없으면 `null` |
| `source` | 원래 이름 전체 — 띄어쓰기를 정리하고 `(슈퍼세트)`를 뗀 것. 저장 요청에 그대로 돌려보낸다 |
| `status` | `MATCHED` 맞춤 · `SIMILAR` 비슷한 종목(짐작, 추가를 막지 않는다) · `UNREGISTERED` 미등록 운동(만들거나 골라야 추가할 수 있다) |
| `exercise` | 맞춘 종목. 미등록 운동이면 `null` |
| `guess` | 미등록 운동일 때만 — 내 종목 만들기 창을 채울 기구·기록 방식. 모르면 그 칸이 `null` |
| `allowedMeasureTypes` | 이 세트를 담을 수 있는 기록 방식(그 방식이 꼭 받는 값이 모든 세트에 있다). "바꾸기"·"비슷한 종목 고르기"는 이 방식의 종목만 보인다 |
| `sets[].kind` | `SET` 본세트 · `WARMUP` 웜업(워밍업 세트로 저장) · `DROP` 드랍(본세트로 저장) · `FAIL` 실패(**실패 세트로 저장** — `실패 35kg 5/10회`는 해낸 5회·`targetReps` 10. 2026-11-20엔 본세트였다). `sets[].targetReps`는 실패 세트의 목표(그 밖에는 `null`), 저장 요청에 그대로 돌려보낸다 — 바꾸기로 시간 종목을 고르는 등 맞지 않으면 목표 없이 본세트로 |
| `sets[]` 값 | 글에 적힌 그대로다 — 맨몸 종목의 kg(체중)도 있다. 고른 종목이 쓰지 않는 값은 화면이 보이지 않고 저장할 때 버린다. 시간은 초 |

**이름 맞추기** — 앞 순서에서 맞으면 끝난다. 후보는 그 사람에게 보이는 종목(기본 종목 + 숨기지 않은 내 종목)이고, 세트를 담을 수 있는 기록 방식이어야 한다.

| 순서 | 방법 | 결과 |
|---|---|---|
| 1 | 내가 맞춘 짝(13.2 `remember`) | `MATCHED` |
| 2 | 이름이 똑같음 — 원래 이름 전체, 또는 수식어가 없거나 `기본`·`스탠딩`·`맨몸`뿐이면 `:` 앞 이름. 띄어쓰기·수식어 순서 무시. 내 종목 먼저 | `MATCHED` |
| 3 | 미리 만든 짝 표(`data/import_bodycalendar.csv`) | `MATCHED` |
| 4 | `:` 앞 이름이 계열 이름으로 끝나면 그 계열 안에서 수식어 낱말이 가장 많이 든 종목. 비기면 `:` 앞 이름의 낱말 수, 흔한 종목, id 순. kg가 적힌 세트는 맨몸 종목으로 짐작하지 않는다(수식어에 "맨몸"이 있으면 본다) | `SIMILAR` |
| 5 | 없음 | `UNREGISTERED` |

**읽는 규칙** — 날짜 줄(`2026-11-18 바디캘린더 …`)이 새 날을 연다. 줄바꿈 없이 이어 붙여 날짜 줄이 앞 줄 끝에 붙었으면 거기서 나눈다 — 앞부분이 세트 줄처럼 일지의 끝일 때만이다. 날짜 줄 뒤에 다른 말이 있으면(`… 운동 일지 (공유)`) 줄 처음이든 붙었든 바로 아래에 요약 줄(`이두1`, `자유 운동 20분`)이 올 때만 날짜 줄로 본다. 메모에 적은 날짜나 인용한 제목(`메모: 2026-12-22 바디캘린더 2번째 운동 일지 참고`)은 새 날을 열지 않는다(D-31). 줄바꿈 꼴과 공백(탭·여러 칸·유니코드 공백)은 정리하고 읽는다. 세트 줄이 아닌 줄이 종목 이름이며 그 아래 `1세트 40kg 10회` · `1세트 30회` · `1세트 02:00` · `웜업 …` · `드랍 …` · `실패 …`이 세트다(`5/10회`처럼 목표가 붙으면 앞의 해낸 횟수). `1구간 …`(유산소)이 있는 종목은 통째로 뺀다. 읽지 못한 줄은 건너뛰고 서버 로그에 개수와 앞의 몇 줄을 남긴다(「기록가져오기_설계서」 3장).

| 상황 | 응답 |
|---|---|
| 날짜 줄이 하나도 없음 | `400 IMPORT_FORMAT_UNKNOWN` |
| 날짜와 번호가 같은 일지가 또 있는데 내용이 다름("12월 23일 472번째 일지가 두 번 있는데 내용이 달라요. 하나씩 따로 붙여넣어 주세요.") | `400 VALIDATION_ERROR` |
| `text`가 비었거나 10만 자를 넘음 | `400 VALIDATION_ERROR` |
| 미래 날짜를 뺀 날이 31일을 넘음 | `400 VALIDATION_ERROR` |

### 13.2 POST /imports

미리보기에서 정한 대로 넣는다. 미등록 운동은 화면이 먼저 내 종목을 만들고(5.9) 그 id를 넣는다.

**요청**

```json
{
  "days": [
    {
      "date": "2026-11-18",
      "sourceWorkoutId": "472",
      "minutes": 3,
      "exercises": [
        { "source": "풀업: 중량", "exerciseId": 23, "remember": false,
          "sets": [ { "kind": "SET", "weightKg": 40, "reps": 10, "durationSec": null } ] }
      ]
    }
  ]
}
```

| 필드 | 규칙 |
|---|---|
| `days` | 일지 1\~100개, 날짜로는 31일까지. 같은 날짜는 `sourceWorkoutId`가 서로 달라야 한다. 번호가 없는 일지는 같은 날 둘째부터 `onConflict`가 있어야 한다(D-31) |
| `sourceWorkoutId` | 미리보기 값 그대로(20자까지). 없어도 된다 |
| `onConflict` | `409`를 받았거나 미리보기에 `conflict`가 있던 일지만 — `SKIP` 건너뛰기, `ADD` 새 회차로 추가. 번호 없는 똑같은 일지를 추가해도 같은 요청을 다시 보내면 늘지 않는다 |
| `minutes` | 미리보기 값 그대로(0\~1440, 없으면 `null`) |
| `exercises` | 하루 1\~100개. `source`(200자까지)·`exerciseId` 필수 |
| `remember` | "바꾸기"로 고쳤거나 미리보기에서 만든 종목이면 `true` — 이 짝을 기억한다(있으면 바꾼다). 다음 미리보기에서 1번으로 맞는다 |
| `sets` | 한 종목 1\~100개. 미리보기의 `sets` 그대로. 값의 범위는 6.4와 같다 |

**응답 `201 Created`**

```json
{ "days": [ { "date": "2026-11-18", "sourceWorkoutId": "472", "sessionId": 812, "added": 12, "alreadyThere": 0, "skipped": 0 } ] }
```

- **하나라도 막히면 아무것도 넣지 않는다**(한 트랜잭션).
- 그날 기록이 없으면 연다(6.2). 세트는 6.4와 같은 규칙이다 — 보이는 종목만, 기록 방식이 꼭 받는 값이 있어야 하고, 쓰지 않는 값은 버리며, `setNo`는 서버가 매긴다.
- **같은 글을 다시 넣으면 한 번만 들어간다** — 세트마다 고정 `clientSetId`를 만든다: 사용자·날짜·원래 이름·그 이름이 그 일지에서 몇 번째로 나왔는지·몇 번째 세트·일지 번호로 정해지는 UUID(v5). 두 번째는 `added: 0`, `alreadyThere`가 전부다. 세트를 덧붙인 글이면 덧붙인 것만 그 일지의 회차에 들어간다.
- **겹치는 일지** — 전에 가져온 기록과 값이 다르거나, 번호 없이 가져온 기록과 일부만 같거나(D-30), 번호 없이 가져온 기록과 세트는 같은데 운동 시간이 다르거나 어느 회차의 것인지 알 수 없거나(D-31), 번호만 다르고 똑같은 기록이 그날 있으면 아무것도 넣지 않고 `409 IMPORT_CONFLICT`를 준다. `errors[].field`가 `days[2]`처럼 요청의 자리, `reason`이 보여 줄 까닭이다. 그 일지에 `onConflict`를 정해 같은 요청을 다시 보낸다. 가리는 규칙은 「기록가져오기_설계서」 7장.
- **회차** — 그날 세트가 이미 있으면 **다음 회차**로 넣는다(2026-11-28, D-22). 앞서 한 운동과 카드가 섞이지 않게. 빈 날이면 1회차. GTG(회차 0)는 세지 않는다 — GTG만 있는 날이면 1회차(D-23).
- **저장 시각**(`recordedAt`) — 그날 정오(Asia/Seoul)부터 세트마다 1초씩. 그날 세트가 정오보다 늦게 있으면 그 1초 뒤부터(이어 붙인다), 오늘 정오 전이면 마지막 세트가 지금 1초 전에 오게 당긴다. 자정에서 멀어 "자정 넘겨 이어지는 어제 기록"(6.2)에 끼지 않는다. 회복 지도와 루틴은 이 시각을 그대로 쓰지 않는다(8.6 `trainedAt`, D-32).
- **운동 시간** — `minutes`가 1 이상이면 그 일지가 들어간 **회차의 시간**이다(`workout_sessions.imported_minutes`, V26, 2026-12-25, D-29). 하루 시간은 직접 기록한 시간에 이것을 더한다(6.5). 가져온 세트의 저장 시각은 지어낸 값이라 재지 않는다 — 재면 1분 남짓이 된다. 전에 가져온 일지를 다시 넣으면(`added: 0`) 비어 있던 시간만 채운다. 번호 없이 가져온 똑같은 회차가 여럿이면 시간이 같은 것부터 짝짓고, 어느 회차의 것인지 분명할 때만 채운다(D-31). 있던 시간을 바꾸는 것은 **일지 여럿이 한 회차에 합쳐진 옛 기록**뿐이다 — 함께 넣은 일지들이 그 회차의 가져온 세트를 빠짐없이 설명하고, 일지마다 `minutes`가 있고, 지금 값이 그 일부의 합과 똑같을 때 모두의 합으로 바꾼다(D-30). V26 전에는 빈 날에 가져온 시간을 하루 보정값(`durationOverrideSec`)에 넣었다 — 가져온 회차가 1회차뿐인 날은 V26이 옮겼고, 여럿인 날은 그대로 두었다가, 다시 넣어 회차 시간을 모두 알게 됐고 보정값이 그때 가져오기가 넣은 값(1회차부터 앞에서 몇 회차까지의 합)과 똑같으면 비운다. **그 밖의 보정값은 사용자가 고친 것으로 보고 가져오기가 건드리지 않는다**(6.9, D-30).
- 기억한 짝은 `exercise_import_aliases`(V17)에 사람마다 남는다. 탈퇴하거나 그 내 종목을 지우면 함께 지워지고, 그 종목을 숨기면(기록이 있는 내 종목 지우기) 짝은 없는 것으로 본다.

| 상황 | 응답 |
|---|---|
| 보이지 않는 종목(남의 내 종목, 숨긴 내 종목, 없는 id) | `404 RESOURCE_NOT_FOUND` |
| 기록 방식이 꼭 받는 값이 없음(예: 시간 종목에 횟수만) | `400 INVALID_MEASURE_INPUT` |
| 미래 날짜 | `400 INVALID_DATE_RANGE` |
| 날짜와 일지 번호가 모두 겹침, 번호 없는 같은 날짜인데 `onConflict`가 없음, 개수 초과, 필수값 없음 | `400 VALIDATION_ERROR` |
| 전에 가져온 기록과 겹치는데 `onConflict`가 없음, 하루 20회차 초과(이때는 `errors` 없음) | `409 IMPORT_CONFLICT` |

---

## 부록 A. Enum 정의 모음

| 그룹 | 값 |
|---|---|
| `exercise.bodyPart` | `CHEST`, `BACK`, `LEGS`, `SHOULDERS`, `ARMS`, `CORE`, `NECK`(V19) |
| `exercise.pushPull` | `PUSH`, `PULL`, `NONE` |
| `exercise.measureType` | `WEIGHT_REPS`, `BODYWEIGHT_REPS`, `WEIGHTED_BODYWEIGHT`, `ASSISTED_BODYWEIGHT`, `TIME` |
| `exercise.equipment` | `BARBELL`, `DUMBBELL`, `MACHINE`, `CABLE`, `BODYWEIGHT`, `PULLUP_BAR` |
| `exercise.deltRegion` | `FRONT`, `REAR`, `null` (`primaryMuscle = shoulders`인 종목만 값) |
| 판정 부위 상위 (`tier.key`) | `CHEST`, `BACK`, `SHOULDERS`, `ARMS`, `LEGS`, `CORE` |
| 판정 부위 하위 (`child.key`) | `CHEST`, `BACK`, `DELT_FRONT`, `DELT_REAR`, `TRICEPS`, `BICEPS`, `QUADS`, `POSTERIOR`, `CORE` |
| 표시만 (`displayOnly.key`) | `CALVES`, `FOREARMS`, `NECK_FRONT`, `NECK_REAR` |
| `verdict` | `INSUFFICIENT`, `BELOW_RECOMMENDED`, `OPTIMAL`, `EXCESSIVE` |
| `summaryBadge` | `ALL_OPTIMAL`, `PARTIAL_BELOW`, `PARTIAL_INSUFFICIENT`, `PARTIAL_EXCESSIVE`, `MIXED` |
| `balance.verdict` | `BALANCED`, `IMBALANCED`, `INSUFFICIENT_DATA` |
| `recovery.state` | `HIGH`, `MEDIUM`, `LOW`, `RECOVERED` (8.6) |
| `routine.generatedBy` | `RULE`, `LLM` |
| `routine.feedback.rating` | `GOOD`, `OKAY`, `BAD` |
| `routine.feedback.reason` | `EXERCISE`, `TOO_MUCH`, `TOO_LITTLE`, `OTHER` |
| `routines.fallback_reason` (응답 없음) | `LLM_DISABLED`, `LLM_ERROR`, `VALIDATION_FAILED` |
| `import.status` | `MATCHED`, `SIMILAR`, `UNREGISTERED` (13.1) |
| `import.sets[].kind` | `SET`, `WARMUP`, `DROP`, `FAIL` (13.1) |
| 에러 `code` | 1.5의 표 참조 |

---

## 부록 B. 인증이 필요 없는 엔드포인트

| 엔드포인트 |
|---|
| `POST /auth/signup` |
| `POST /auth/login` |
| `POST /auth/google` |
| `POST /auth/refresh` (리프레시 쿠키로 인증) |
| `GET /exercises`, `GET /exercises/{id}`, `GET /exercises/categories`, `GET /exercises/groups` |
| `GET /actuator/health`, `GET /actuator/info` |
| API 문서 (`/swagger-ui/**`, `/v3/api-docs/**`) |

나머지 모든 엔드포인트는 유효한 액세스 토큰이 필요하며, 리소스 소유자 본인만 접근할 수 있다(남의 리소스는 `404`, 1.3). 앱 화면은 종목 화면까지 모두 로그인 뒤에 있다.

---

*본 명세는 설계 단계에서 시작해, 2026-11-04(LOG-45) 완성된 코드와 대조해 맞춘 판이다. 변경은 「설계 변경 로그」에 반영한다.*
