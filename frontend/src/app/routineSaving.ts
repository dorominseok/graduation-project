import { routineApi } from '../api'
import { AllRoutineEdits } from './routineEdits'

/** 루틴을 고치는 줄. 홈·기록 화면은 고친 것이 저장된 뒤에 읽는다 */
export const routineSaving = new AllRoutineEdits(routineApi)

// 뒤로 물러난 것(visibilitychange)에는 보내지 않는다 — 돌아오면 차례대로 이어 가고, 먼저 보내면 순서만 흐트러진다
window.addEventListener('pagehide', () => routineSaving.sendNow())
