/**
 * 오류 응답 파싱. 서버의 오류는 모두 같은 envelope로 온다.
 *
 * 화면 분기는 `message`가 아니라 **`code`로** 한다 — 문구는 바뀔 수 있지만
 * 코드는 계약이기 때문이다.
 */

/** 필드 단위 검증 오류(400 VALIDATION_ERROR), 또는 요청에서 막힌 자리(409 IMPORT_CONFLICT의 `days[0]`). */
export interface FieldError {
  field: string
  reason: string
}

/** 서버가 내려주는 오류 코드 중 클라이언트가 분기에 쓰는 것들. */
export const ErrorCodes = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  AUTHENTICATION_REQUIRED: 'AUTHENTICATION_REQUIRED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  TOKEN_INVALID: 'TOKEN_INVALID',
  /** 일을 시작한 로그인이 끝났다. 서버가 준 코드가 아니라 클라이언트가 붙인다({@link LoginEnded}) */
  LOGIN_ENDED: 'LOGIN_ENDED',
  EMAIL_ALREADY_EXISTS: 'EMAIL_ALREADY_EXISTS',
  /** 내 종목 이름이 기본 종목이나 내 다른 종목과 겹친다 */
  EXERCISE_NAME_TAKEN: 'EXERCISE_NAME_TAKEN',
  /** 내 종목 100개 초과 */
  EXERCISE_LIMIT_EXCEEDED: 'EXERCISE_LIMIT_EXCEEDED',
  /** 기록을 옮기려는 날짜에 이미 기록이 있다. 하루에 기록은 하나다 */
  DAY_ALREADY_RECORDED: 'DAY_ALREADY_RECORDED',
  /** 종목의 측정 유형이 요구하는 값이 빠졌다 */
  INVALID_MEASURE_INPUT: 'INVALID_MEASURE_INPUT',
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
  /** 루틴 항목이 고칠 때 보던 것과 다르다. 다른 창·기기에서 바꿨거나, 늦게 닿은 옛 요청이다 */
  ROUTINE_ITEM_CHANGED: 'ROUTINE_ITEM_CHANGED',
  /** 붙여넣은 글이 바디캘린더 운동 일지가 아니다(날짜 줄이 없다) */
  IMPORT_FORMAT_UNKNOWN: 'IMPORT_FORMAT_UNKNOWN',
  /** 전에 가져온 기록과 겹치는데 같은 일지인지 알 수 없다. errors의 `days[i]`가 그 일지다 */
  IMPORT_CONFLICT: 'IMPORT_CONFLICT',
  /** 통신 자체가 실패한 경우. 서버가 준 코드가 아니라 클라이언트가 붙인다. */
  NETWORK_ERROR: 'NETWORK_ERROR',
} as const

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes] | (string & {})

export class ApiError extends Error {
  readonly status: number
  readonly code: ErrorCode
  readonly errors: FieldError[]

  constructor(status: number, code: ErrorCode, message: string, errors: FieldError[] = []) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.errors = errors
  }

  /** 필드 오류를 `{ [field]: reason }` 형태로. 폼에 그대로 꽂아 쓰려고. */
  fieldErrors(): Record<string, string> {
    return Object.fromEntries(this.errors.map((e) => [e.field, e.reason]))
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError
}

/**
 * 일을 시작한 로그인이 끝나 그만뒀다(결정 기록 D-52). 보내지 않았거나, 보냈어도 답을 기다리지 않는다.
 *
 * <p>사용자에게 알릴 실패가 아니라서 **문구가 비어 있고, 빈 문구는 알림으로 뜨지 않는다**(`ToastProvider`). 무엇이 끝났는지는 로그인
 * 화면이 한 번만 알린다. 그래서 화면마다 거르지 않아도 되고, 기다리던 일은 여느 실패처럼 끝나 로딩과 정리(`finally`)가 남지 않는다.
 */
export class LoginEnded extends ApiError {
  /** 서버에 보낸 뒤였다. 답을 기다리지 않을 뿐 저장됐을 수 있다 */
  readonly wasSent: boolean

  constructor(wasSent = false) {
    super(401, ErrorCodes.LOGIN_ENDED, '')
    this.name = 'LoginEnded'
    this.wasSent = wasSent
  }
}

/** 로그인이 끝나 그만둔 것인가. 실패하면 다른 화면으로 옮기는 곳에서 가려낸다 — 그때는 로그인 화면으로 가는 중이다 */
export function isLoginEnded(e: unknown): boolean {
  return e instanceof LoginEnded
}

/** 답이 왔지만 쓸 수 없다. 서버가 처리했는지 알 수 없어, 답을 못 받은 것과 같은 실패로 다룬다 */
export function unreadableAnswer(): ApiError {
  return new ApiError(0, ErrorCodes.NETWORK_ERROR, '서버의 답을 읽지 못했어요')
}

/** 서버가 받았는지 알 수 없는 실패 — 응답을 못 받았거나(끊긴 응답 포함), 서버 오류거나, 보낸 뒤에 로그인이 끝났다 */
export function isUnsure(e: unknown): boolean {
  if (e instanceof LoginEnded) return e.wasSent
  return !isApiError(e) || e.status === 0 || e.status >= 500
}

/**
 * 응답 본문에서 ApiError를 만든다.
 *
 * 서버를 거치지 않고 프록시나 네트워크 단에서 끊기면 본문이 JSON이 아닐 수 있어,
 * 파싱 실패를 정상 경로로 취급하고 상태 코드만으로 오류를 구성한다.
 */
export async function toApiError(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as { status?: unknown; code?: unknown; message?: unknown; errors?: unknown }
    return new ApiError(
      typeof body.status === 'number' ? body.status : response.status,
      typeof body.code === 'string' ? body.code : 'UNKNOWN',
      typeof body.message === 'string' ? body.message : '요청을 처리하지 못했어요',
      Array.isArray(body.errors) ? body.errors : [],
    )
  } catch {
    return new ApiError(response.status, 'UNKNOWN', '요청을 처리하지 못했어요')
  }
}
