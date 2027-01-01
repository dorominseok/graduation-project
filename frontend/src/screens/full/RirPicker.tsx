import { canClearRir, giveUpLabel, previousLabel, RIR_CHOICES, rirLabel, rirSpoken, unsavedLabel, unsavedMessage } from './rir'
import type { UnsavedRir } from './rir'
import styles from './rir.module.css'

const QUESTION = '몇 회 더 할 수 있었나요?'

interface RirPickerProps {
  /** 지금 값. 적지 않았으면 null이고, 그때는 켜진 버튼이 없다 */
  value: number | null
  /** 저장하지 못한 값. {@code value}는 서버가 마지막으로 확인해 준 값 그대로다 */
  unsaved?: UnsavedRir
  /** 직전 운동의 같은 순서 세트에 적은 값. 참고로 적어 두기만 한다. 끄거나 없으면 null */
  previous: number | null
  /** 상세 영역 안이면 무엇을 묻는 자리인지 이름을 앞에 붙인다 */
  isInPanel?: boolean
  /** 고른 값. null이면 지우기다. 이미 켜진 값을 다시 눌러도 온다 */
  onChange: (value: number | null) => void
  /** 저장하지 못한 값을 그만둔다. 무엇을 고른 것이 아니라서 {@code onChange}와 다르다 — 서버에 쓰지 않는다 */
  onGiveUp: () => void
}

/** 한 세트의 RIR 고르기. 숫자 키보드를 열지 않는다. 어디에 놓고 언제 닫을지는 부르는 쪽이 정한다 */
export function RirPicker({ value, unsaved, previous, isInPanel = false, onChange, onGiveUp }: RirPickerProps) {
  return (
    <div className={styles.picker} role="group" aria-label={`RIR, ${QUESTION}`}>
      <div className={styles.head}>
        <span className={styles.question}>{isInPanel ? `RIR · ${QUESTION}` : QUESTION}</span>
        {previous !== null && <span className={styles.previous}>{previousLabel(previous)}</span>}
        {canClearRir(value, unsaved) && <RirClear onClear={() => onChange(null)} />}
      </div>
      {unsaved && <UnsavedNote unsaved={unsaved} saved={value} onRetry={onChange} onGiveUp={onGiveUp} />}
      <RirChoices value={value} unsaved={unsaved} onChange={onChange} />
      <div className={styles.ends} aria-hidden="true">
        <span>더 못 함</span>
        <span>4회 이상</span>
      </div>
    </div>
  )
}

/** 고르는 버튼 다섯. 서버에 무엇이 있는지 모르면 어느 것도 고른 것으로 보이지 않는다 */
export function RirChoices({ value, unsaved, onChange }: Pick<RirPickerProps, 'value' | 'unsaved' | 'onChange'>) {
  const chosen = unsaved?.isUnknown ? null : value
  return (
    <div className={styles.choices}>
      {RIR_CHOICES.map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={chosen === choice}
          aria-label={`RIR ${rirLabel(choice)}, ${rirSpoken(choice)}`}
          className={`${styles.choice} ${chosen === choice ? styles.choiceOn : ''} ${unsaved?.value === choice ? styles.choiceUnsaved : ''}`}
          onClick={() => onChange(choice)}
        >
          {rirLabel(choice)}
        </button>
      ))}
    </div>
  )
}

export function RirClear({ onClear }: { onClear: () => void }) {
  return (
    <button
      type="button"
      className={styles.clear}
      aria-label="RIR 지우기"
      onClick={(e) => {
        // 지우면 이 버튼이 없어진다. 키보드로 눌렀으면 초점을 잃지 않게 고르는 버튼으로 옮긴다
        if (e.detail === 0) e.currentTarget.closest('[role="group"]')?.querySelector<HTMLElement>('[aria-pressed]')?.focus()
        onClear()
      }}
    >
      지우기
    </button>
  )
}

interface UnsavedNoteProps {
  unsaved: UnsavedRir
  saved: number | null
  onRetry: (value: number | null) => void
  onGiveUp: () => void
}

/** 저장하지 못한 RIR의 안내와 두 갈래 — 적으려던 값을 다시 보내거나, 보내지 않고 저장된 값으로 둔다 */
export function UnsavedNote({ unsaved, saved, onRetry, onGiveUp }: UnsavedNoteProps) {
  const { value, isUnknown, isReading } = unsaved
  const { text, detail } = unsavedMessage(unsaved, saved)
  return (
    <div className={styles.unsaved}>
      <span className={styles.unsavedText}>
        {text}
        {detail && <span className={styles.unsavedDetail}>{detail}</span>}
      </span>
      {value !== undefined && (
        <>
          <button type="button" className={styles.unsavedButton} onClick={() => onRetry(value)}>
            다시 시도
          </button>
          <button
            type="button"
            className={styles.unsavedButton}
            onClick={onGiveUp}
            aria-label={isUnknown ? `${giveUpLabel(unsaved, saved)}, 다시 보내지 않고 저장된 값을 확인해요` : undefined}
          >
            {giveUpLabel(unsaved, saved)}
          </button>
        </>
      )}
      {/* 이미 그만뒀는데 저장된 값을 읽지 못했다. 다시 읽기만 한다 */}
      {value === undefined && !isReading && (
        <button type="button" className={styles.unsavedButton} onClick={onGiveUp}>
          다시 확인
        </button>
      )}
    </div>
  )
}

/** 상세 영역에서, 실패로 표시해 RIR 0이 적용된 세트. 고르지 않는다 */
export function RirAutoZero() {
  return (
    <div className={styles.lockRow}>
      <span className={styles.lockLabel}>RIR 0</span>
      <span className={styles.lockNote}>실패로 표시하면 RIR 0이 적용돼요</span>
    </div>
  )
}

interface RirTagProps {
  /** 몇 번째 세트인지 — 읽어 주는 말에 쓴다 */
  setNumber: string
  /** 접힌 뒤 초점을 돌려줄 때 찾는 이름 */
  id: string
  value: number | null
  unsaved?: UnsavedRir
  /** 실패로 표시해 적용된 0. 누를 것이 없어 버튼이 아니다 */
  isAuto?: boolean
  isOpen?: boolean
  onToggle?: () => void
}

/**
 * 세트 줄의 횟수 아래에 놓이는 RIR. 줄 전체가 완료 체크라(체크를 풀면 서버의 세트가 지워진다) 둘레를 빗나간 탭이 줄로 가지 않게
 * 감싼 자리에서 막는다. 보이는 크기는 줄 높이를 늘리지 않게 작게 두고, 누르는 자리만 넓힌다.
 */
export function RirTag({ setNumber, id, value, unsaved, isAuto = false, isOpen = false, onToggle }: RirTagProps) {
  const label = unsaved ? unsavedLabel(unsaved, value) : value === null ? '+ RIR' : `RIR ${rirLabel(value)}`
  const look = unsaved ? styles.tagUnsaved : value === null ? styles.tagAdd : ''
  return (
    <span className={styles.tagZone} role="presentation" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {isAuto ? (
        <span className={styles.tagAuto}>
          RIR 0 <span className={styles.tagAutoNote}>자동</span>
        </span>
      ) : (
        <button
          id={id}
          type="button"
          className={`${styles.tag} ${look} ${isOpen ? styles.tagOpen : ''}`}
          aria-expanded={isOpen}
          aria-label={`${setNumber}세트 ${unsaved ? label : value === null ? 'RIR 적기' : `${label}, ${rirSpoken(value)} — 고치기`}`}
          onClick={onToggle}
        >
          {label}
        </button>
      )}
    </span>
  )
}
