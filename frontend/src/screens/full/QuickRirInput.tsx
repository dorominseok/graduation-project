import { RirChoices, RirClear, UnsavedNote } from './RirPicker'
import { canClearRir, previousLabel } from './rir'
import type { QuickSet } from './quickRir'
import { roundLabel } from './rounds'
import styles from './quickRir.module.css'

interface QuickRirInputProps {
  /** 그 휴식을 부른 세트 */
  quick: QuickSet
  /** 직전 운동의 같은 순서 세트에 적은 값. 끄거나 없으면 null */
  previous: number | null
  /** 지금 펼친 카드의 세트가 아니다. 어느 종목의 세트인지 한 줄로 밝힌다 */
  isElsewhere: boolean
  /** 회차가 둘 이상인 날이다. 같은 종목을 두 회차에 했을 수 있어 몇 회차인지도 적는다 */
  hasRounds: boolean
  /** 다른 세트의 완료를 저장하는 중이다. 곧 적을 세트가 바뀌어서 받지 않는다 */
  isLocked: boolean
  onChange: (value: number | null) => void
  onGiveUp: () => void
}

/**
 * 쉬는 동안 방금 한 세트의 RIR을 바로 적는 자리(결정 기록 D-46). 휴식 타이머 위에 붙고, 고른 뒤에도 접지 않아 높이가 그대로다. 저장과 실패
 * 안내는 세트 줄에서 고를 때와 같은 것을 쓴다.
 *
 * <p>{@code data-press}에 세트의 번호를 둔다. 누르는 사이 다른 세트로 바뀌면 그 탭을 받지 않는다({@link PressGuard}).
 */
export function QuickRirInput({ quick, previous, isElsewhere, hasRounds, isLocked, onChange, onGiveUp }: QuickRirInputProps) {
  const { card, row, setNumber } = quick
  const { manualRir: value, unsavedRir: unsaved } = row
  const round = hasRounds ? ` ${roundLabel(card.round)}` : ''
  return (
    <div
      data-press={isLocked ? 'locked' : `rir-${row.savedId}`}
      className={`${styles.quick} ${isLocked ? styles.locked : ''}`}
      role="group"
      aria-label={`${card.name}${round} ${setNumber}세트 RIR`}
      aria-disabled={isLocked}
      onClickCapture={(e) => {
        if (isLocked) e.stopPropagation()
      }}
    >
      {isElsewhere && (
        <div className={styles.head}>
          <span className={styles.lead}>방금 한 세트</span>
          <span className={styles.name}>{card.name}</span>
          <span className={styles.which}>{`${round} ${setNumber}세트`}</span>
        </div>
      )}
      {/* 버튼 위에 둔다. 안내가 붙었다 떨어져도 버튼이 움직이지 않는다 */}
      <div role="status" className={styles.note}>
        {unsaved && <UnsavedNote unsaved={unsaved} saved={value} onRetry={onChange} onGiveUp={onGiveUp} />}
      </div>
      <div className={styles.line}>
        <span className={styles.label}>
          <span>{isElsewhere ? 'RIR' : `${setNumber}세트 RIR`}</span>
          {canClearRir(value, unsaved) ? (
            <RirClear onClear={() => onChange(null)} />
          ) : (
            <span className={styles.hint}>{previous === null ? '몇 회 더?' : previousLabel(previous)}</span>
          )}
        </span>
        <RirChoices value={value} unsaved={unsaved} onChange={onChange} />
      </div>
    </div>
  )
}
