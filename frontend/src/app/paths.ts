/**
 * 라우트 경로 한 곳 정의.
 *
 * "미래 날짜 루틴 미리 짜기" 화면은 두지 않는다 — 기록은 미래 날짜를 받지 않고,
 * 루틴은 오늘 하루 것만 만든다.
 */
export const paths = {
  // 탭 밖 — 인증
  login: '/login',
  signup: '/signup',
  privacy: '/privacy',

  // 탭 안
  home: '/',
  history: '/history',
  analysis: '/analysis',
  group: '/group',
  profile: '/profile',

  // 탭 밖 — 하단바를 보일지는 router.tsx가 정한다
  session: '/session',
  /** 고른 루틴의 날 기록. 날짜를 주지 않으면 서버가 이어서 하는 어제 운동을 열 수 있다(결정 기록 D-40) */
  sessionOfRoutine: (routineDate: string) => `/session?routineDay=${routineDate}`,
  sessionDetail: (sessionId: number | string = ':sessionId') => `/session/${sessionId}`,
  /** 그날 운동 일지 보기 — 그룹 멤버의 하루 기록과 같은 모양으로 내 기록을 본다. 기록 화면 ⋮에서 */
  sessionOverview: (sessionId: number | string = ':sessionId') => `/session/${sessionId}/overview`,
  /** 다른 앱 기록 붙여넣기(「기록가져오기_설계서」) */
  sessionImport: '/session/import',
  /** 오늘의 루틴을 만드는 동안 보이는 화면. 다 만들면 routineDetail로 바꿔 간다 */
  routineCreating: '/routines/new',
  routineDetail: (routineId: number | string = ':routineId') => `/routines/${routineId}`,
  exerciseList: '/exercises',
  exerciseDetail: (exerciseId: number | string = ':exerciseId') => `/exercises/${exerciseId}`,
  exerciseHistory: (exerciseId: number | string = ':exerciseId') => `/exercises/${exerciseId}/history`,
  settings: '/settings',
  accountSettings: '/settings/account',
  personalInfo: '/settings/personal',
  licenses: '/settings/licenses',
  /** 알림 설정. 알림의 주소가 아니라 설정 화면이다 */
  notificationSettings: '/settings/notifications',
  feedback: '/feedback',

  // 친구 그룹. 그룹 탭 아래에 둬서 하단바의 "그룹"에 불이 켜진다
  groupDetail: (groupId: number | string = ':groupId') => `/group/${groupId}`,
  groupMember: (groupId: number | string = ':groupId', memberId: number | string = ':memberId') =>
    `/group/${groupId}/members/${memberId}`,
  groupMemberDay: (
    groupId: number | string = ':groupId',
    memberId: number | string = ':memberId',
    date: string = ':date',
  ) => `/group/${groupId}/members/${memberId}/days/${date}`,
  /** 초대 링크. 카톡 등으로 보내는 주소라 짧게 둔다 */
  join: (code: string = ':code') => `/join/${code}`,
} as const
