import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { BottomSheet, ScreenHeader, Stepper, useToast } from '../../components'
import { isApiError, routineApi } from '../../api'
import type { Routine, RoutineItem } from '../../api'
import { paths } from '../../app/paths'
import { routineSaving } from '../../app/routineSaving'
import { serverToday } from '../../app/today'
import { useServerToday } from '../../app/useToday'
import { EQUIPMENT_LABEL } from '../full/exerciseLabels'
import { itemOf, SheetHolder } from './editSheet'
import type { EditSheet } from './editSheet'
import { activeItems, basisLine, formatRoutineDay, repRangeLabel } from './format'
import styles from './routine.module.css'

/** 세트 조정 범위. 서버가 같은 범위를 검증한다 */
const MIN_SETS = 1
const MAX_SETS = 10

const PAST_NOTICE = '날이 바뀌어 이 루틴은 이제 볼 수만 있어요'

/**
 * 루틴.
 *
 * <p>맨 위가 조합 설명이고, 항목마다 근거를 숫자로 적는다. 숫자는 규칙이 쓰고 설명은 종목·순서의
 * 이유만 말한다 — 섞이면 설명이 숫자를 틀리게 말할 수 있다.
 *
 * <p>다시 만들기는 없고 여기서 고친다 — 교체 · 세트 · 빼기. 지난 루틴은 읽기만 된다. 고치면
 * 이미 쌓인 수행률이 바뀐다. 켜 둔 채 날이 바뀌어도 보던 루틴은 그대로 두고 읽기만 되게 한다(결정 기록 D-39).
 *
 * <p>고치는 것은 한 줄로 보낸다(`app/routineEdits`, D-41). 세트 수는 누르는 대로 보이고, 교체·빼기는 저장된 것을 확인하면 보인다. 저장되기
 * 전에 화면을 떠나도 이어서 보낸다.
 */
export function RoutineScreen() {
  const { routineId } = useParams()
  // 다른 루틴으로 바뀌면 새로 연다. 앞 루틴에서 보낸 것의 답이 이 루틴에 들어오지 않는다
  return <RoutineDetail key={routineId} routineId={Number(routineId)} />
}

function RoutineDetail({ routineId }: { routineId: number }) {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [today, recheckToday] = useServerToday()

  // 저장을 기다리는 것이 남은 채 돌아왔으면 고친 모습부터 보인다
  const [routine, setRoutine] = useState<Routine | null>(() => routineSaving.of(routineId).now ?? null)
  const [missing, setMissing] = useState(false)
  const [sheet, setSheet] = useState<EditSheet | null>(null)
  const [sheets] = useState(() => new SheetHolder(setSheet))

  useEffect(() => {
    let alive = true
    const edits = routineSaving.of(routineId)
    const leave = edits.watch({ show: setRoutine, tell: (message, tone) => showToast({ message, tone }) })
    edits.refresh().catch((err: unknown) => {
      if (!isApiError(err)) throw err
      if (!alive) return
      if (err.status === 404) setMissing(true)
      else edits.report(err)
    })
    return () => {
      alive = false
      sheets.opened?.close()
      leave()
    }
  }, [routineId, sheets, showToast])

  if (missing) {
    return (
      <>
        <ScreenHeader title="루틴" />
        <div className={styles.empty}>루틴을 찾을 수 없어요</div>
      </>
    )
  }

  if (!routine) {
    return (
      <>
        <ScreenHeader title="루틴" />
        <div className={styles.empty}>불러오는 중…</div>
      </>
    )
  }

  const editable = routine.routineDate === today
  const active = activeItems(routine)
  const removed = routine.items.filter((item) => item.removed)

  /** 누르는 순간에 다시 본다. 아직 다시 그리지 않은 화면에는 단추가 남아 있다 */
  const stillToday = () => {
    if (routine.routineDate === serverToday()) return true
    recheckToday()
    return false
  }
  const ifToday = (act: () => void) => {
    if (stillToday()) act()
    else showToast({ message: PAST_NOTICE })
  }

  const openSwap = async (item: RoutineItem) => {
    const opened = sheets.open('swap', item, routineSaving.of(routineId).exercisesOf(item.id))
    try {
      opened.change({ alternatives: await routineApi.getAlternatives(routineId, item.id) })
    } catch (err) {
      if (!isApiError(err)) throw err
      // 닫은 창의 일은 알리지 않는다. 그사이 날이 바뀌었으면 창에 안내가 떠 있다 — 읽던 것을 닫지 않는다
      if (!opened.isOpen() || !stillToday()) return
      opened.close()
      showToast({ message: err.message, tone: 'danger' })
    }
  }

  /** 창에서 고친다. 저장된 것을 확인하면 그 창을 닫고, 아니면 다시 누를 수 있게 둔다 */
  const saveInSheet = async (send: (sheet: EditSheet) => Promise<boolean>) => {
    const { opened } = sheets
    if (!opened || !sheet || sheet.sending || !stillToday()) return
    opened.change({ sending: true })
    if (await send(sheet)) opened.close()
    else opened.change({ sending: false })
  }

  const sheetItem = itemOf(sheet, routine.items)
  const swapping = sheet?.kind === 'swap' && sheetItem !== undefined
  const removing = sheet?.kind === 'remove' && sheetItem !== undefined
  // 날이 바뀌기 전에 보낸 것은 끝까지 기다린다
  const sheetIsPast = !editable && !sheet?.sending
  const alternatives = sheet?.alternatives ?? null
  const otherEquipment = alternatives?.filter((a) => !a.sameEquipment) ?? []
  const sameEquipment = alternatives?.filter((a) => a.sameEquipment) ?? []

  return (
    <>
      <ScreenHeader title={editable ? '오늘 루틴' : `${formatRoutineDay(routine.routineDate)} 루틴`} />

      <div className={styles.screen}>
        <div className={styles.page}>
          {/* 위는 왜 오늘 이 부위인지(규칙이 쓴 근거), 아래는 종목을 그렇게 고른 이유. 예전 루틴은 아래 문장뿐이다 */}
          <div className={styles.comment}>
            {routine.reason && <div className={styles.commentText}>{routine.reason}</div>}
            <div className={routine.reason ? styles.commentSub : styles.commentText}>{routine.comment}</div>
            {active.length > 0 && (
              <div className={styles.commentMeta}>
                {active.length}종목 · {routine.totalSets}세트
                {routine.doneSets > 0 && ` · ${routine.doneSets}세트 했어요`}
              </div>
            )}
          </div>

          {routine.lowConfidence && (
            <div className={styles.notice}>아직 본세트 기록이 적어서 판정은 참고용이에요. 기록이 쌓일수록 내 운동에 맞춰져요</div>
          )}

          <ol className={styles.items}>
            {active.map((item, index) => (
              <li key={item.id} className={styles.item}>
                <div className={styles.itemHead}>
                  <span className={styles.itemNo}>{index + 1}</span>
                  <span className={styles.itemName}>{item.exerciseName}</span>
                  {item.firstTime && <span className={styles.firstBadge}>처음</span>}
                  {item.doneSets >= item.plannedSets && <span className={styles.doneBadge}>완료</span>}
                </div>

                <div className={styles.itemPlan}>
                  {item.plannedSets}세트 × {repRangeLabel(item)}
                  {item.doneSets > 0 && item.doneSets < item.plannedSets && (
                    <span className={styles.itemDone}> · {item.doneSets}세트 했어요</span>
                  )}
                </div>
                <div className={styles.itemBasis}>{basisLine(item)}</div>

                {item.firstTime && (
                  <button
                    type="button"
                    className={styles.motionLink}
                    onClick={() => navigate(paths.exerciseDetail(item.exerciseId))}
                  >
                    동작 보기 →
                  </button>
                )}

                {editable && (
                  <div className={styles.itemActions}>
                    <button
                      type="button"
                      className={styles.actionButton}
                      onClick={() => ifToday(() => void openSwap(item))}
                    >
                      교체
                    </button>
                    <Stepper
                      value={item.plannedSets}
                      min={MIN_SETS}
                      max={MAX_SETS}
                      unit="세트"
                      onChange={(next) => ifToday(() => void routineSaving.of(routineId).changeSets(item.id, next))}
                      aria-label={`${item.exerciseName} 세트 수`}
                    />
                    <button
                      type="button"
                      className={`${styles.actionButton} ${styles.actionQuiet}`}
                      onClick={() => ifToday(() => void sheets.open('remove', item))}
                    >
                      빼기
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ol>

          {removed.length > 0 && (
            <div className={styles.removed}>뺀 종목 · {removed.map((item) => item.exerciseName).join(', ')}</div>
          )}
        </div>

        {editable && active.length > 0 && (
          <div className={styles.actionBar}>
            <button
              type="button"
              className={styles.primary}
              onClick={() => ifToday(() => navigate(paths.sessionOfRoutine(routine.routineDate), { state: { fromRoutine: true } }))}
            >
              이 루틴으로 기록
            </button>
          </div>
        )}
      </div>

      <BottomSheet
        open={swapping}
        onClose={() => sheets.opened?.close()}
        title={<span className={styles.sheetTitle}>{sheetItem?.muscleLabel} 종목 바꾸기</span>}
      >
        {sheetIsPast ? (
          <div className={styles.empty}>{PAST_NOTICE}</div>
        ) : alternatives === null ? (
          <div className={styles.empty}>불러오는 중…</div>
        ) : alternatives.length === 0 ? (
          <div className={styles.empty}>바꿀 수 있는 종목이 없어요</div>
        ) : (
          <div className={styles.altScroll}>
            {[
              { label: '다른 기구', list: otherEquipment },
              { label: '같은 기구', list: sameEquipment },
            ]
              .filter((group) => group.list.length > 0)
              .map((group) => (
                <div key={group.label}>
                  <div className={styles.altGroup}>{group.label}</div>
                  {group.list.map((alt) => (
                    <button
                      key={alt.exerciseId}
                      type="button"
                      className={styles.altRow}
                      disabled={sheet?.sending}
                      onClick={() =>
                        void saveInSheet(({ itemId }) => routineSaving.of(routineId).swap(itemId, alt.exerciseId))
                      }
                    >
                      <span className={styles.altName}>{alt.exerciseName}</span>
                      {alt.firstTime && <span className={styles.firstBadge}>처음</span>}
                      <span className={styles.altEquipment}>{EQUIPMENT_LABEL[alt.equipment] ?? alt.equipment}</span>
                    </button>
                  ))}
                </div>
              ))}
          </div>
        )}
      </BottomSheet>

      <BottomSheet
        open={removing}
        onClose={() => sheets.opened?.close()}
        title={<span className={styles.sheetTitle}>종목 빼기</span>}
      >
        {sheetIsPast ? (
          <div className={styles.empty}>{PAST_NOTICE}</div>
        ) : (
          <>
            <p className={styles.confirmText}>
              <b>{sheetItem?.exerciseName}</b>을(를) 오늘 루틴에서 뺄까요? 다시 넣을 수는 없어요. 기록 화면에서
              직접 추가할 수는 있어요.
            </p>
            <button
              type="button"
              className={styles.confirmDanger}
              disabled={sheet?.sending}
              onClick={() =>
                void saveInSheet(({ itemId, exerciseId }) => routineSaving.of(routineId).remove(itemId, exerciseId))
              }
            >
              빼기
            </button>
          </>
        )}
      </BottomSheet>
    </>
  )
}
