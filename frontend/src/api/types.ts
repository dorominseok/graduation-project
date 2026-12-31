/**
 * 백엔드 응답 타입. 서버 DTO를 그대로 옮긴다.
 *
 * 서버가 계약이므로 여기서 모양을 바꾸지 않는다 — 화면에 맞는 형태가 필요하면
 * 화면 쪽에서 가공한다.
 */

/** 가입·로그인 응답에 딸려오는 축약 사용자 정보. */
export interface UserSummary {
  userId: number
  email: string
  nickname: string
}

/**
 * 가입·로그인 응답.
 *
 * 리프레시 토큰은 여기 없다 — `Set-Cookie`로만 내려간다.
 */
export interface TokenResponse {
  tokenType: string
  accessToken: string
  /** 액세스 토큰 수명(초). 기본 1800 = 30분. */
  expiresIn: number
  user: UserSummary
}

/** 재발급 응답. 사용자 정보는 담기지 않는다. */
export interface RefreshResponse {
  tokenType: string
  accessToken: string
  expiresIn: number
}

/**
 * 이 계정의 로그인 방법.
 *
 * 구글로만 가입한 계정은 비밀번호가 없다 — 비밀번호 변경을 숨기고, 탈퇴 확인을 구글로 받는다.
 */
export interface LoginMethods {
  password: boolean
  google: boolean
}

/** 프로필 조회·수정 응답. */
export interface MeResponse {
  userId: number
  email: string
  nickname: string
  loginMethods: LoginMethods
  createdAt: string
  /** 마지막으로 적은 몸무게(결정 기록 D-26). 맨몸 종목 카드의 체중 칸을 채운다 */
  bodyWeightKg: number | null
  /** 쉬는 동안 RIR을 바로 적을지(결정 기록 D-48). 이전 서버의 응답에는 두 값이 없다 */
  rirQuickInput?: boolean
  /** 직전 운동에 적은 RIR을 함께 보일지 */
  rirLastReference?: boolean
}

/** 프로필 부분 수정 요청. 보낸 것만 고친다. 몸무게는 20~300kg */
export interface UpdateMeRequest {
  nickname?: string
  bodyWeightKg?: number
  rirQuickInput?: boolean
  rirLastReference?: boolean
}

/**
 * 비밀번호 변경 요청.
 *
 * 성공하면 서버가 리프레시 토큰을 전부 폐기하고 쿠키를 만료시킨다 — 바꾼 본인도
 * 다시 로그인해야 한다.
 */
export interface ChangePasswordRequest {
  currentPassword: string
  newPassword: string
}

// ── 운동 종목

/** 표시 부위 6종. 판정 부위 9종과는 다른 축이다. */
export type BodyPart = 'CHEST' | 'BACK' | 'LEGS' | 'SHOULDERS' | 'ARMS' | 'CORE' | 'NECK'

export type Equipment = 'BARBELL' | 'DUMBBELL' | 'MACHINE' | 'CABLE' | 'BODYWEIGHT' | 'PULLUP_BAR'

/** 세트에 무엇을 입력받을지 정한다. */
export type MeasureType = 'WEIGHT_REPS' | 'BODYWEIGHT_REPS' | 'WEIGHTED_BODYWEIGHT' | 'ASSISTED_BODYWEIGHT' | 'TIME'

export type PushPull = 'PUSH' | 'PULL' | 'NONE'

/**
 * 종목 탐색 분류 12종.
 *
 * 표시 부위 6종(`BodyPart`)이나 판정 부위 9종과 다른 축이다 — 저쪽 둘은 집계·판정
 * 기준이고 이쪽은 사용자가 종목을 찾을 때 떠올리는 묶음이다.
 */
export type BrowseCategory =
  | 'CHEST'
  | 'BACK'
  | 'SHOULDERS_FRONT'
  | 'SHOULDERS_REAR'
  | 'TRAPS'
  | 'TRICEPS'
  | 'BICEPS'
  | 'FOREARMS'
  | 'ABS'
  | 'LOWER_BACK'
  | 'GLUTES'
  | 'LEGS'
  | 'CALVES'
  | 'NECK'

/** 부위 그리드의 한 칸. 종목이 0개인 분류도 내려온다. */
export interface CategoryCount {
  category: BrowseCategory
  label: string
  count: number
}

/** 계열 목록의 한 칸. `representativeId`는 카드 이미지에 쓸 대표 종목이다. */
export interface GroupCount {
  /** 계열 이름. `mine` 칸이면 `null` */
  groupName: string | null
  count: number
  representativeId: number | null
  /** 계열 카드 그림의 파일명을 만드는 데 쓴다 */
  representativeNameEn: string | null
  /** 계열 없이 만든 내 종목을 모은 칸. 맨 끝에 하나, 그런 종목이 있을 때만 온다 */
  mine: boolean
}

/** 종목 한 건. `isFavorite`는 인증된 요청에만 담긴다. */
export interface Exercise {
  id: number
  nameKo: string
  nameEn: string | null
  bodyPart: BodyPart
  primaryMuscle: string | null
  pushPull: PushPull
  measureType: MeasureType
  equipment: Equipment
  deltRegion: 'FRONT' | 'REAR' | null
  /** 같은 동작의 변형 묶음 */
  groupName: string | null
  /** 내가 직접 만든 종목(「내종목_설계서」). 남의 것은 내려오지 않는다 */
  mine: boolean
  isFavorite?: boolean
}

/** 내 종목 만들기·고치기. 고칠 때도 전체를 보낸다 */
export interface CustomExerciseRequest {
  nameKo: string
  category: BrowseCategory
  /** 하체·목일 때만, 그때는 필수 — 분석이 앞허벅지·뒤허벅지, 목 앞·뒤를 나눠 본다 */
  side: 'FRONT' | 'BACK' | null
  equipment: Equipment
  measureType: MeasureType
  /** 계열 안에서 만들 때 그 계열. 없으면 그 부위의 "내 종목" 칸 */
  groupName: string | null
}

/** 페이지 envelope. */
export interface Page<T> {
  content: T[]
  page: {
    number: number
    size: number
    totalElements: number
    totalPages: number
    first: boolean
    last: boolean
  }
}

// ── 운동 기록

/** 기록 상세 안의 세트. */
export interface SetInGroup {
  id: number
  clientSetId: string
  setNo: number
  weightKg: number | null
  reps: number | null
  durationSec: number | null
  isWarmup: boolean
  /** 실패 세트의 목표 횟수(V21). reps는 해낸 횟수. 메인·워밍업은 null */
  targetReps: number | null
  /** 그때의 몸무게(맨몸·중량 맨몸·어시스트 종목, 결정 기록 D-26). 적지 않았으면 null */
  bodyWeightKg: number | null
  /** 직접 적은 RIR(V27, 결정 기록 D-44). 0~4이고 4는 4회 이상. 적지 않았으면 null. RIR 세 칸은 이전 서버의 응답에 없다 */
  manualRir?: number | null
  /** 실패로 표시해 RIR 0이 적용되는 세트인지 */
  toFailure?: boolean
  /** 실제로 적용되는 RIR. 서버가 계산한다. 모르면 null이고 0과 다르다 */
  effectiveRir?: number | null
  recordedAt: string
}

/** 카드(종목, 회차)별로 묶은 세트. 회차 순, 회차 안은 수행 순서대로 온다(결정 기록 D-22). */
export interface ExerciseGroup {
  exerciseId: number
  /** 하루 기록 안의 회차. 나누지 않았으면 1 */
  round: number
  exerciseName: string
  /** 동작 그림 파일 이름(exerciseImage)을 만든다 — 운동 일지 보기의 종목 카드. 없으면 null */
  exerciseNameEn: string | null
  measureType: MeasureType
  sets: SetInGroup[]
}

/**
 * 하루 기록. 사용자의 하루에 하나이고 시작·종료가 없다.
 * 시각과 시간은 서버가 세트 저장 시각으로 계산한다.
 */
export interface WorkoutSession {
  id: number
  performedOn: string
  routineId: number | null
  /** 첫 세트 저장 시각. 세트가 없거나, 가져온 세트가 섞여 있으면(언제 했는지 모른다) null */
  startedAt: string | null
  /** 마지막 세트 저장 시각. null인 때는 startedAt과 같다 */
  endedAt: string | null
  /** 30분 넘는 공백에서 나눈 구간들의 합 + 가져온 회차의 일지 시간. 둘 다 없으면 null */
  durationSec: number | null
  durationOverrideSec: number | null
  effectiveDurationSec: number | null
  memo: string | null
  createdAt: string
  updatedAt: string
  /** 그날 카드. 회차 순이고, 회차 안은 사용자가 정한 순서가 있으면 그 순서, 아니면 첫 세트가 이른 순 */
  exercises: ExerciseGroup[]
  /** 사용자가 정한 카드 순서. 없으면 빈 배열. 세트 없는 계획 종목도 이 순서로 놓는다 */
  cardOrder: CardRef[]
  /** 회차마다 첫 세트 시각과 운동 시간. 세트가 있는 회차만, 회차 순서대로 */
  rounds: RoundTimes[]
}

/** 카드 하나 — (종목, 회차) */
export interface CardRef {
  exerciseId: number
  round: number
}

/** 회차 하나의 시각과 시간. 하루 기록의 시각·시간과 같은 계산을 그 회차의 세트로 한다 */
export interface RoundTimes {
  round: number
  /** 가져온 회차는 언제 했는지 몰라 null */
  startedAt: string | null
  /** 가져온 회차는 일지에 적힌 시간. 사후 입력만 있거나 일지에 시간이 없으면 null */
  durationSec: number | null
}

/** 세트 저장 응답. */
export interface WorkoutSet {
  id: number
  sessionId: number
  clientSetId: string
  exerciseId: number
  exerciseName: string
  round: number
  setNo: number
  weightKg: number | null
  reps: number | null
  durationSec: number | null
  isWarmup: boolean
  /** 실패 세트의 목표 횟수(V21). reps는 해낸 횟수. 메인·워밍업은 null */
  targetReps: number | null
  /** 그때의 몸무게(맨몸·중량 맨몸·어시스트 종목, 결정 기록 D-26). 적지 않았으면 null */
  bodyWeightKg: number | null
  /** 직접 적은 RIR(V27, 결정 기록 D-44). 0~4이고 4는 4회 이상. 적지 않았으면 null. RIR 세 칸은 이전 서버의 응답에 없다 */
  manualRir?: number | null
  /** 실패로 표시해 RIR 0이 적용되는 세트인지 */
  toFailure?: boolean
  /** 실제로 적용되는 RIR. 서버가 계산한다. 모르면 null이고 0과 다르다 */
  effectiveRir?: number | null
  recordedAt: string
}

/** 그날 기록 열기. 날짜를 생략하면 오늘이다 — 자정을 넘긴 운동이면 서버가 어제로 잇는다 */
export interface OpenDayRequest {
  performedOn?: string
}

/**
 * 세트 저장 요청.
 *
 * `clientSetId`는 완료 체크 시점에 만드는 멱등 키다. 재전송돼도 세트가 두 번
 * 쌓이지 않게 하려면 화면이 만들어 보내야 한다 — 서버가 만들 수 없다.
 */
export interface CreateSetRequest {
  clientSetId: string
  exerciseId: number
  weightKg?: number | null
  reps?: number | null
  durationSec?: number | null
  isWarmup?: boolean
  /** 실패 세트의 목표 횟수. 횟수 종목·워밍업 아님·해낸 횟수(reps)보다 클 때만 */
  targetReps?: number | null
  /** 하루 기록 안의 회차(1~20). 생략하면 1회차 */
  round?: number
  /** 그때의 몸무게. 맨몸·중량 맨몸·어시스트 종목만 담긴다(다른 종목은 서버가 버린다) */
  bodyWeightKg?: number | null
  /** 직접 적은 RIR(0~4). 실패·워밍업 세트로 보내도 담아 두고, 일반 세트로 되돌리면 적용한다 */
  manualRir?: number
  /** 사용자가 실패로 표시한 세트. 실패 세트(targetReps)에만 보낸다 — 아니면 400 */
  toFailure?: true
  setNo?: number | null
}

/** 세트 수정 요청. 보내지 않은 항목은 그대로 둔다. */
export interface UpdateSetRequest {
  weightKg?: number
  reps?: number
  durationSec?: number
  isWarmup?: boolean
  /** 실패 세트의 목표 횟수. 0이면 실패를 지운다(메인 세트로). 워밍업이 되면 서버가 저절로 지운다 */
  targetReps?: number
  /** 그때의 몸무게(맨몸·어시스트 종목) — 카드의 체중 칸을 고치면 그 카드의 세트를 함께 고친다 */
  bodyWeightKg?: number
  /** 직접 적은 RIR(0~4). null이면 지운다 — 보내지 않은 것과 다르다 */
  manualRir?: number | null
  /** 실패로 새로 표시할 때만. 푸는 것은 종류를 바꿀 때 서버가 한다 */
  toFailure?: true
}

/**
 * 하루 기록 수정 요청. 기록이 이미 있는 날짜로는 옮길 수 없다(409).
 *
 * 값을 비울 때는 `null`이 아니라 빈 문자열과 `0`을 보낸다 — JSON에서
 * "안 보냄"과 "null"이 서버에서 구분되지 않기 때문이다.
 */
export interface UpdateSessionRequest {
  memo?: string
  performedOn?: string
  durationOverrideSec?: number
  /** 카드 순서. 빈 배열이면 첫 세트가 이른 순으로 되돌린다 */
  cardOrder?: CardRef[]
}

/** 히스토리 한 건. 운동한 날 하나다. 세트는 담기지 않는다. */
export interface SessionSummary {
  id: number
  performedOn: string
  effectiveDurationSec: number | null
  setCount: number
  exerciseCount: number
  exercises: { id: number; nameKo: string }[]
}

/** 캘린더 월별 요약. 운동한 날만 온다. */
export interface CalendarResponse {
  year: number
  month: number
  days: { date: string }[]
}

/** 직전 수행 기록. 종목을 고르는 순간 세트 행을 채우는 데 쓴다. */
export interface LastPerformance {
  exerciseId: number
  exerciseName: string
  measureType: MeasureType
  sessionId: number
  performedOn: string
  sets: {
    setNo: number
    weightKg: number | null
    reps: number | null
    durationSec: number | null
    isWarmup: boolean
    /** 실패 세트의 목표 횟수(V21). reps는 해낸 횟수. 메인·워밍업은 null */
    targetReps: number | null
    /** 그때의 몸무게(맨몸·어시스트 종목). 없으면 null */
    bodyWeightKg: number | null
    /** 세트에 적용되는 RIR. 모르면 null이고 0과 다르다. 이전 서버의 응답에는 없다 */
    effectiveRir?: number | null
  }[]
}

/** 종목 기록의 하루 — 그날 그 종목의 세트. 워밍업도 담는다 */
export interface ExerciseHistoryDay {
  sessionId: number
  performedOn: string
  /** 회차 순(GTG는 맨 뒤), 회차 안은 저장 순서 */
  sets: ExerciseHistorySet[]
}

/** 종목 기록의 세트. {@code round}는 하루 기록 안의 회차, 0은 GTG(결정 기록 D-34). 예전 서버의 응답에는 없다 */
export type ExerciseHistorySet = LastPerformance['sets'][number] & { round?: number }

// ── 통계

/** 종목 하나의 추정 1RM 추이. 기록이 없는 날은 점이 없다 */
export interface OneRmTrend {
  exerciseId: number
  exerciseName: string
  unit: 'kg'
  from: string
  to: string
  points: {
    date: string
    estimatedOneRm: number
    /** 그날 최댓값을 만든 세트. 점을 눌렀을 때 근거로 보여준다 */
    basedOnSet: { weightKg: number; reps: number }
  }[]
}

/** 세션 하나의 세트별 강도. */
export interface SessionIntensity {
  sessionId: number
  performedOn: string
  exercises: {
    exerciseId: number
    exerciseName: string
    measureType: MeasureType
    /** 중량·횟수 종목이 아니거나 12회 이하 세트가 없으면 null */
    estimatedOneRm: number | null
    sets: {
      setNo: number
      weightKg: number | null
      reps: number | null
      durationSec: number | null
      isWarmup: boolean
      /** 실패 세트의 목표 횟수(V21). reps는 해낸 횟수. 메인·워밍업은 null */
      targetReps: number | null
      intensityPct: number | null
    }[]
  }[]
}

// ── 분석

export type VolumeVerdict = 'INSUFFICIENT' | 'BELOW_RECOMMENDED' | 'OPTIMAL' | 'EXCESSIVE'
export type SummaryBadge =
  | 'ALL_OPTIMAL'
  | 'PARTIAL_BELOW'
  | 'PARTIAL_INSUFFICIENT'
  | 'PARTIAL_EXCESSIVE'
  | 'MIXED'
export type TierKey = 'CHEST' | 'BACK' | 'SHOULDERS' | 'ARMS' | 'LEGS' | 'CORE'
export type MuscleGroupKey =
  | 'CHEST'
  | 'BACK'
  | 'DELT_FRONT'
  | 'DELT_REAR'
  | 'TRICEPS'
  | 'BICEPS'
  | 'QUADS'
  | 'POSTERIOR'
  | 'CORE'
  | 'CALVES'
  | 'FOREARMS'
  | 'NECK_FRONT'
  | 'NECK_REAR'

/**
 * 부위별 볼륨·부족 판정.
 *
 * 화면은 합산·구간 분류·배지·신뢰도를 계산하지 않는다. 받은 값을 그리기만 한다.
 */
export interface MuscleVolume {
  referenceDate: string
  periodWeeks: number
  periodFrom: string
  periodTo: string
  /**
   * 주당 평균을 낼 때 나눈 일수. 본세트를 시작한 지 4주가 안 됐으면 처음 한 날부터 센
   * 일수(최소 7), 아니면 28. 기록이 짧은 사람을 28일로 나누면 판정이 희석된다
   */
  basisDays: number
  /** basisDays의 시작일 */
  basisFrom: string
  shoulderSplitResolved: boolean
  confidence: {
    level: 'LOW' | 'NORMAL'
    /** 최근 집계 기간에 본세트를 한 날 수. 워밍업만·GTG만 한 날은 빠진다 — 기록 목록의 날 수와 다를 수 있다 */
    workoutDayCount: number
    threshold: number
    /** LOW일 때만 온다 */
    message: string | null
  }
  /** 항상 6개, 서버가 정한 순서 */
  tiers: {
    key: TierKey
    label: string
    weeklySets: number
    totalSets: number
    hasChildren: boolean
    /** 하위가 하나일 때만. 둘이면 null — 합계가 한쪽 0을 가리지 않게 */
    verdict: VolumeVerdict | null
    verdictLabel: string | null
    /** 하위가 둘일 때만 */
    summaryBadge: SummaryBadge | null
    summaryBadgeLabel: string | null
    children: {
      key: MuscleGroupKey
      label: string
      weeklySets: number
      totalSets: number
      verdict: VolumeVerdict
      verdictLabel: string
    }[]
  }[]
  /** 종아리·전완. 판정하지 않는다 */
  displayOnly: { key: MuscleGroupKey; label: string; weeklySets: number; totalSets: number }[]
  /**
   * 주당 운동 일수. 오늘의 루틴도 이 값으로 부위당 세트를 정한다. 루틴은 하루 dailyMaxSets세트까지라
   * 일주일에 담을 수 있는 양이 일수에 묶인다 — 주 3일이면 부위당 주 6세트가 최대다
   */
  frequency: {
    /** 본세트를 한 날이 적어 모르면 false. 그때 daysPerWeek는 기본값이다 */
    known: boolean
    daysPerWeek: number
    dailyMaxSets: number
    /** 주당 일수 × 하루 상한 ÷ 판정 부위 9개 */
    maxWeeklySetsPerMuscle: number
    targetWeeklySets: number
    /** 모든 판정 부위가 주 목표에 닿는 주당 일수 */
    daysForTarget: number
  }
}

export type BalanceVerdict = 'BALANCED' | 'IMBALANCED' | 'INSUFFICIENT_DATA'
export type BalanceSideKey = 'PUSH' | 'PULL' | 'UPPER' | 'LOWER'

export interface BalanceSide {
  key: BalanceSideKey
  label: string
  /** 구성 부위의 주당 세트 합 */
  weeklySets: number
  /** 부위당 주 평균 세트. 비율은 이 값끼리 맞댄다 — 상체 6부위와 하체 2부위를 같은 눈금에 둔다 */
  perMuscleSets: number
  /** 합산에 쓴 판정 부위. 근거로 보여준다 */
  components: MuscleGroupKey[]
}

/** 밀기/당기기 · 상체/하체 균형. */
export interface Balance {
  referenceDate: string
  periodWeeks: number
  /** muscle-volume과 같은 분모 */
  basisDays: number
  ratioThreshold: number
  shoulderSplitResolved: boolean
  pairs: {
    key: 'PUSH_PULL' | 'UPPER_LOWER'
    label: string
    left: BalanceSide
    right: BalanceSide
    /** 양쪽 다 0이면 null */
    biggerSide: BalanceSideKey | null
    /** 소수 2자리로 반올림한 표시용 값. 판정은 verdict로만 본다(결정 기록 D-37). 작은 쪽이 0이면 null */
    ratio: number | null
    smallerSideZero: boolean
    verdict: BalanceVerdict
    verdictLabel: string
  }[]
}

export type RecoveryState = 'HIGH' | 'MEDIUM' | 'LOW' | 'RECOVERED'

/** 회복 때문에 오늘 루틴에서 빠지는 이유 — 이 부위가 회복 중 / 같은 묶음의 다른 부위가 회복 중 */
export type RoutineExclusionReason = 'SELF_RECOVERING' | 'BUNDLE_RECOVERING'

/** 부위 하나의 회복 상태. */
export interface RecoveryMuscle {
  key: MuscleGroupKey
  label: string
  /** 부족 판정 대상인지. 종아리·전완은 false — 루틴이 고르지 않는 부위다 */
  judged: boolean
  state: RecoveryState
  stateLabel: string
  /** 최근 4주 안의 마지막 운동일. 없으면 null */
  lastTrainedOn: string | null
  /** 마지막 운동일부터 오늘까지 일수. 오늘 했으면 0, 기록이 없으면 null */
  daysSince: number | null
  /**
   * 마지막으로 운동한 시각(결정 기록 D-27·D-32). 나중에 입력하거나 가져온 기록은 그날 18시, 그날 오전에 가져온 기록은
   * 가져온 시각. 언제 물어도 같은 값이라, 오늘 18시로 본 기록은 18시 전에 아직 오지 않은 시각이다(그동안 피로 100).
   * 회복 시간이 지났거나 없으면 null
   */
  trainedAt: string | null
  /** 응답 시각에 남은 피로(0~100). 화면은 trainedAt으로 지금 시각에 다시 계산한다 */
  fatiguePct: number
  /** 피로가 0이 되는 시각(trainedAt + recoveryHours). trainedAt이 없으면 null */
  recoveredAt: string | null
  /** 회복 시간(recoveryHours) 안에 한 본세트 수 */
  recentSets: number
  /**
   * 회복 때문에 오늘 루틴에서 빠지는지(응답 시각 기준). 루틴과 같은 함수로 정한 값이라 화면이 따로 따지지 않는다.
   * 루틴은 회복 중인 부위의 묶음(밀기·당기기·하체)을 통째로 빼므로 회복된 부위도 true일 수 있다.
   * 종아리·전완은 루틴이 원래 고르지 않아 늘 false
   */
  routineExcluded: boolean
  routineExclusionReason: RoutineExclusionReason | null
  /** BUNDLE_RECOVERING일 때 같은 묶음에서 회복 중인 부위. 그 밖에는 빈 배열 */
  routineExcludedBy: MuscleGroupKey[]
}

/**
 * 부위별 회복 상태. 피로를 잰 값이 아니라 기록(날짜·세트 수)으로 짐작한 값이다.
 *
 * 상태도, 오늘 루틴에서 빠지는지도 서버가 정한다 — 둘 다 오늘의 루틴이 쓰는 함수다.
 */
export interface Recovery {
  /** 기준일(오늘) */
  date: string
  /** 마지막으로 운동한 시각부터 피로가 100% → 0%로 주는 시간 — 루틴과 같은 값 */
  recoveryHours: number
  /** 피로가 이만큼(%) 남은 부위와 그 묶음은 오늘 루틴에서 빠진다 */
  routineThresholdPct: number
  /** 11개 부위가 늘 같은 순서로 모두 온다 */
  muscles: RecoveryMuscle[]
}

// ── 친구 그룹

/** 내 그룹 목록 한 줄. */
export interface GroupSummary {
  id: number
  name: string
  memberCount: number
  isOwner: boolean
  /** 오늘 운동한 멤버 수 */
  todayWorkedOutCount: number
  /** 목록 카드의 멤버 얼굴. 들어온 순서 */
  members: { userId: number; nickname: string; isMe: boolean; todayStatus: TodayStatus }[]
}

/**
 * 오늘 운동했나. 손으로 체크하지 않고 기록에서 정한다 — 오늘 세트가 하나라도 있으면 DONE.
 * 종료가 없으므로 "운동 중"이라는 상태도 없다.
 */
export type TodayStatus = 'DONE' | 'NONE'

export interface MemberActivity {
  userId: number
  nickname: string
  isOwner: boolean
  isMe: boolean
  joinedAt: string
  today: {
    status: TodayStatus
    /** 응원할 대상. 운동하지 않았으면 null */
    sessionId: number | null
    cheerCount: number
    cheeredByMe: boolean
  }
  /** 이번 주(월~일) */
  week: {
    /** 운동한 날 수 */
    dayCount: number
    /** 시간 없는 사후 입력은 빠진다 */
    totalDurationSec: number
    workoutDates: string[]
  }
}

/** 그룹 상세 — 멤버별 오늘·이번 주. 멤버는 들어온 순서다. */
export interface GroupDetail {
  id: number
  name: string
  /** 멤버 누구나 받는다. 다시 만드는 것만 방장이 한다 */
  inviteCode: string
  isOwner: boolean
  today: string
  /** 이번 주 월요일 */
  weekStart: string
  members: MemberActivity[]
}

/** 초대 링크로 들어왔을 때 참여 전에 보여줄 정보. */
export interface InvitePreview {
  groupId: number
  name: string
  memberCount: number
  ownerNickname: string | null
  alreadyMember: boolean
  full: boolean
}

export interface JoinResult {
  groupId: number
  name: string
  alreadyMember: boolean
}

export interface CheerState {
  cheerCount: number
  cheeredByMe: boolean
}

/** 멤버의 하루 기록. 기록 상세에서 메모·세트 id를 뺀 것이다. */
export interface MemberSession extends CheerState {
  id: number
  startedAt: string | null
  endedAt: string | null
  /** 보정값 우선. 시간 없는 사후 입력은 null */
  durationSec: number | null
  /** 회차마다 첫 세트 시각과 시간. 세트가 있는 회차만 */
  rounds: RoundTimes[]
  exercises: {
    exerciseId: number
    round: number
    exerciseName: string
    /** 동작 그림 파일 이름(exerciseImage)을 만든다 */
    exerciseNameEn: string | null
    measureType: MeasureType
    sets: {
      setNo: number
      weightKg: number | null
      reps: number | null
      durationSec: number | null
      isWarmup: boolean
      /** 실패 세트의 목표 횟수(V21). reps는 해낸 횟수. 메인·워밍업은 null */
      targetReps: number | null
    }[]
  }[]
}

/** 멤버의 하루 기록(읽기 전용). 그날 운동하지 않았으면 session이 null이다. */
export interface MemberDay {
  userId: number
  nickname: string
  date: string
  session: MemberSession | null
}

// ── 오늘의 루틴

export type RoutineAuthor = 'LLM' | 'RULE'
export type FeedbackRating = 'GOOD' | 'OKAY' | 'BAD'
export type FeedbackReason = 'EXERCISE' | 'TOO_MUCH' | 'TOO_LITTLE' | 'OTHER'

/**
 * 루틴 항목. 부위·세트는 규칙이, 종목·순서는 LLM(없으면 규칙)이 정했다.
 *
 * 빼낸 항목도 `removed`로 내려온다 — 원래 계획은 수행률의 분모라 서버가 지우지 않는다.
 */
export interface RoutineItem {
  id: number
  position: number
  muscleGroup: MuscleGroupKey
  muscleLabel: string
  exerciseId: number
  exerciseName: string
  exerciseNameEn: string | null
  measureType: MeasureType
  equipment: Equipment
  plannedSets: number
  /** 반복 범위. 시간 종목은 초다 */
  targetMin: number
  targetMax: number
  /** 오늘 전에 이 종목 세트가 하나도 없다. 화면이 [처음]과 "동작 보기"를 띄운다 */
  firstTime: boolean
  /** 근거 — 만든 날의 최근 4주 주당 평균 세트와 판정 */
  basisWeeklySets: number
  basisVerdict: VolumeVerdict
  basisVerdictLabel: string
  removed: boolean
  adjusted: boolean
  /** 그날 이 종목의 체크한 본세트 수 */
  doneSets: number
}

export interface Routine {
  id: number
  routineDate: string
  referenceDate: string
  generatedBy: RoutineAuthor
  /**
   * 왜 오늘 이 부위인지 — 규칙이 실제로 본 값(주당 세트·판정·쉰 날수·쉬는 묶음)으로 쓴 한 줄.
   * 이 필드가 생기기 전에 만든 루틴은 null이다
   */
  reason: string | null
  /** 종목·순서를 그렇게 고른 이유 한 문장. LLM이 쓰면 숫자가 없다 */
  comment: string
  /** 본세트를 한 날이 적어 판정 신뢰도가 낮다 */
  lowConfidence: boolean
  /** 빼지 않은 항목의 계획 세트 합 */
  totalSets: number
  /** 빼지 않은 항목마다 min(체크한 세트, 계획)의 합 */
  doneSets: number
  items: RoutineItem[]
  feedback: { rating: FeedbackRating | null; reason: FeedbackReason | null; skipped: boolean }
  /** 오늘 루틴이고, 루틴 부위를 체크했고, 아직 답하지 않았다 */
  askFeedback: boolean
}

/** 교체 후보. 같은 부위에서 기구가 다른 종목이 먼저 온다 */
export interface RoutineAlternative {
  exerciseId: number
  exerciseName: string
  exerciseNameEn: string | null
  equipment: Equipment
  measureType: MeasureType
  firstTime: boolean
  sameEquipment: boolean
}

/**
 * 후보정 — 교체나 세트 수 하나. `expected…`는 고칠 때 화면이 알던 값이다. 항목의 지금 값이 그 안에 없으면 409(ROUTINE_ITEM_CHANGED).
 * 빠뜨리면 확인 없이 덮어쓰므로 꼭 넣는다.
 */
export type UpdateRoutineItemRequest =
  | { exerciseId: number; plannedSets?: undefined; expectedExerciseIds: number[] }
  | { plannedSets: number; exerciseId?: undefined; expectedExerciseIds: number[]; expectedPlannedSets: number[] }

export interface RoutineFeedbackRequest {
  rating?: FeedbackRating
  reason?: FeedbackReason
  skipped?: boolean
}

// ── 알림 (API 명세 12장)

export type DayOfWeek = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY'

export interface NotificationSettings {
  /** 서버에 VAPID 키가 있어 보낼 수 있는지. false면 화면은 알림 켜기를 막는다 */
  pushAvailable: boolean
  /** 브라우저가 구독할 때 쓰는 서버 공개키(base64url). 보낼 수 없으면 null */
  vapidPublicKey: string | null
  /** 이 계정에 등록된 기기 수 */
  subscriptionCount: number
  /** 저장된 설정인지. false면 기본값(리마인더 요일은 최근 4주 자주 운동한 요일) */
  saved: boolean
  reminder: { enabled: boolean; days: DayOfWeek[]; time: string }
  summary: { enabled: boolean; day: DayOfWeek; time: string }
  cheer: boolean
  group: boolean
}

export type UpdateNotificationSettingsRequest = Pick<NotificationSettings, 'reminder' | 'summary' | 'cheer' | 'group'>

/** 브라우저 `PushSubscription.toJSON()` 모양 그대로 */
export interface PushSubscriptionRequest {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

// ── 기록 가져오기 (API 명세 13장)

/** 이름 맞추기 결과. `SIMILAR`는 추가를 막지 않고, `UNREGISTERED`만 막는다 */
export type ImportStatus = 'MATCHED' | 'SIMILAR' | 'UNREGISTERED'

/** 웜업은 워밍업 세트로, 드랍은 본세트로, 실패는 실패 세트로 저장된다(결정 기록 D-15) */
export type ImportSetKind = 'SET' | 'WARMUP' | 'DROP' | 'FAIL'

/** 세트 하나. 미리보기 응답과 저장 요청이 같은 모양이다 — 받은 그대로 돌려보낸다 */
export interface ImportSet {
  kind: ImportSetKind
  weightKg: number | null
  reps: number | null
  durationSec: number | null
  /** 실패 세트(`실패 35kg 5/10회`)의 목표 횟수. 그 밖에는 null */
  targetReps: number | null
}

export interface ImportExerciseBrief {
  id: number
  nameKo: string
  measureType: MeasureType
  mine: boolean
}

export interface ImportPreviewExercise {
  /** 원래 이름 전체(띄어쓰기 정리, "(슈퍼세트)" 뗌) */
  source: string
  status: ImportStatus
  /** 맞춘 종목. 미등록 운동이면 null */
  exercise: ImportExerciseBrief | null
  /** 미등록 운동일 때만 — 내 종목 만들기 창을 채울 값 */
  guess: { equipment: Equipment | null; measureType: MeasureType | null } | null
  /** 이 세트를 담을 수 있는 기록 방식. 바꾸기 목록과 만들기 창은 이 방식만 */
  allowedMeasureTypes: MeasureType[]
  /** 글에 적힌 값 그대로(맨몸 kg 포함). 고른 종목이 쓰지 않는 값은 저장할 때 버려진다 */
  sets: ImportSet[]
}

/** 일지 하나. 같은 날 일지가 둘이면(오전·오후) 같은 날짜가 두 번 온다 */
export interface ImportPreviewDay {
  date: string
  /** 원본의 일지 번호("472번째"의 472). 저장 요청에 그대로 돌려보낸다. 없으면 null */
  sourceWorkoutId: string | null
  /** 요약 줄의 "N분". 없으면 null */
  minutes: number | null
  exercises: ImportPreviewExercise[]
  /** 번호 없는 일지가 같은 날 앞에 또 있어 물어야 하면 그 까닭. 저장할 때 onConflict를 꼭 보낸다. 아니면 null */
  conflict: string | null
}

export interface ImportPreview {
  days: ImportPreviewDay[]
  /** 날짜·번호·내용이 모두 같은 일지가 또 있어 뺀 수 */
  repeated: number
}

/** 전에 가져온 기록과 겹치는 일지(409 IMPORT_CONFLICT)를 어떻게 할지 — 새 회차로 추가, 건너뛰기 */
export type ImportChoice = 'ADD' | 'SKIP'

export interface ImportRequest {
  days: {
    date: string
    sourceWorkoutId: string | null
    minutes: number | null
    exercises: { source: string; exerciseId: number; remember: boolean; sets: ImportSet[] }[]
    /** 409를 받았거나 미리보기에 conflict가 있던 일지만 보낸다 */
    onConflict?: ImportChoice
  }[]
}

export interface ImportResult {
  /** 요청의 days와 같은 순서. sessionId는 건너뛰기만 했고 그날 기록도 없으면 null */
  days: {
    date: string
    sourceWorkoutId: string | null
    sessionId: number | null
    added: number
    alreadyThere: number
    skipped: number
  }[]
}
