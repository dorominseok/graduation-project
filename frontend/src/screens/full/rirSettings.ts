import { isUnsure, unreadableAnswer } from '../../api/errors.ts'
import type { MeResponse, UpdateMeRequest } from '../../api/types.ts'

/** 계정에 두는 RIR 설정(결정 기록 D-48). 어느 것을 꺼도 적어 둔 RIR은 바뀌지 않는다 */
export type RirSetting = 'rirQuickInput' | 'rirLastReference'

/** 지금 설정. 이전 서버의 응답에는 두 값이 없고, 그때는 새로 가입했을 때의 값으로 본다 */
export function rirSettingsOf(user: Partial<Pick<MeResponse, RirSetting>> | null): Record<RirSetting, boolean> {
  return { rirQuickInput: user?.rirQuickInput ?? true, rirLastReference: user?.rirLastReference ?? false }
}

interface UserApi {
  updateMe: (body: UpdateMeRequest) => Promise<MeResponse>
  getMe: () => Promise<MeResponse>
}

/**
 * 설정 하나를 저장한다. 화면은 저장된 것을 안 뒤에 바꾼다. 답을 잃었거나 답에 그 값이 없으면 다시 읽어 저장됐는지 본다. 저장된 것을
 * 확인하지 못하면 던진다.
 */
export async function saveRirSetting(api: UserApi, key: RirSetting, value: boolean): Promise<MeResponse> {
  const isSaved = (me: MeResponse | null): me is MeResponse => me?.[key] === value
  try {
    const me = await api.updateMe({ [key]: value })
    if (!isSaved(me)) throw unreadableAnswer()
    return me
  } catch (err) {
    const me = isUnsure(err) ? await api.getMe().catch(() => null) : null
    if (!isSaved(me)) throw err
    return me
  }
}
