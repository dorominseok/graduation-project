import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { BottomSheet, ScreenHeader, Stepper, useToast } from '../../components'
import { isApiError, routineApi } from '../../api'
import type { Routine, RoutineAlternative, RoutineItem } from '../../api'
import { paths } from '../../app/paths'
import { serverToday } from '../../app/today'
import { useServerToday } from '../../app/useToday'
import { EQUIPMENT_LABEL } from '../full/exerciseLabels'
import { activeItems, basisLine, formatRoutineDay, repRangeLabel } from './format'
import { RoutineEdits } from './routineEdits'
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

  const [routine, setRoutine] = useState<Routine | null>(null)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)

  const [swapItem, setSwapItem] = useState<RoutineItem | null>(null)
  const [alternatives, setAlternatives] = useState<RoutineAlternative[] | null>(null)
  const [removeItem, setRemoveItem] = useState<RoutineItem | null>(null)

  // 세트를 연달아 누르면 요청이 겹친다. 마지막 요청의 응답만 화면에 쓴다
  const setsSeq = useRef(0)
  const [edits] = useState(
    () =>
      new RoutineEdits<Routine>(
        () => routineApi.get(routineId),
        setRoutine,
        (err) => isApiError(err) && err.status === 401,
      ),
  )

  const fail = useCallback(
    (err: unknown) => {
      if (!isApiError(err)) throw err
      showToast({ message: err.message, tone: 'danger' })
    },
    [showToast],
  )

  useEffect(() => {
    let alive = true
    routineApi
      .get(routineId)
      .then((result) => {
        if (!alive) return
        edits.open(result)
        setRoutine(result)
      })
      .catch((err: unknown) => {
        if (!alive) return
        if (isApiError(err) && err.status === 404) setMissing(true)
        else fail(err)
      })
    return () => {
      alive = false
      edits.close()
    }
  }, [routineId, edits, fail])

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
    setSwapItem(item)
    setAlternatives(null)
    try {
      setAlternatives(await routineApi.getAlternatives(routine.id, item.id))
    } catch (err) {
      // 그사이 날이 바뀌었으면 창에 안내가 떠 있다. 읽던 것을 닫지 않는다
      if (!stillToday()) return
      setSwapItem(null)
      fail(err)
    }
  }

  const swap = async (alternative: RoutineAlternative) => {
    if (!swapItem || busy || !stillToday()) return
    setBusy(true)
    try {
      setRoutine(
        await edits.send(() => routineApi.updateItem(routine.id, swapItem.id, { exerciseId: alternative.exerciseId })),
      )
      setSwapItem(null)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  const changeSets = async (item: RoutineItem, plannedSets: number) => {
    const seq = ++setsSeq.current
    // 누르는 대로 바로 움직인다. 서버 응답은 마지막 것만 덮어쓴다
    setRoutine((prev) =>
      prev && {
        ...prev,
        items: prev.items.map((it) => (it.id === item.id ? { ...it, plannedSets, adjusted: true } : it)),
      },
    )
    try {
      const updated = await edits.send(() => routineApi.updateItem(routine.id, item.id, { plannedSets }))
      if (seq === setsSeq.current) setRoutine(updated)
    } catch (err) {
      fail(err)
    }
  }

  const remove = async () => {
    if (!removeItem || busy || !stillToday()) return
    setBusy(true)
    try {
      setRoutine(await edits.send(() => routineApi.removeItem(routine.id, removeItem.id)))
      setRemoveItem(null)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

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
                      onChange={(next) => ifToday(() => void changeSets(item, next))}
                      aria-label={`${item.exerciseName} 세트 수`}
                    />
                    <button
                      type="button"
                      className={`${styles.actionButton} ${styles.actionQuiet}`}
                      onClick={() => ifToday(() => setRemoveItem(item))}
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
        open={swapItem !== null}
        onClose={() => setSwapItem(null)}
        title={<span className={styles.sheetTitle}>{swapItem?.muscleLabel} 종목 바꾸기</span>}
      >
        {/* 날이 바뀌기 전에 보낸 교체는 끝까지 기다린다 */}
        {!editable && !busy ? (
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
                      disabled={busy}
                      onClick={() => void swap(alt)}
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
        open={removeItem !== null}
        onClose={() => setRemoveItem(null)}
        title={<span className={styles.sheetTitle}>종목 빼기</span>}
      >
        {!editable && !busy ? (
          <div className={styles.empty}>{PAST_NOTICE}</div>
        ) : (
          <>
            <p className={styles.confirmText}>
              <b>{removeItem?.exerciseName}</b>을(를) 오늘 루틴에서 뺄까요? 다시 넣을 수는 없어요. 기록 화면에서
              직접 추가할 수는 있어요.
            </p>
            <button type="button" className={styles.confirmDanger} disabled={busy} onClick={() => void remove()}>
              빼기
            </button>
          </>
        )}
      </BottomSheet>
    </>
  )
}
