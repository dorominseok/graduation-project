import { useCallback, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ToastContext } from './toast-context'
import type { ToastOptions } from './toast-context'
import styles from './Toast.module.css'

interface ToastItem extends ToastOptions {
  id: number
}

const DEFAULT_DURATION_MS = 4000

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextId = useRef(0)
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
    const timer = timers.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
  }, [])

  const showToast = useCallback(
    (options: ToastOptions) => {
      // 로그인이 끝나 그만둔 일의 문구는 비어 있다(LoginEnded). 실패가 아니라 알릴 것이 없다
      if (options.message === '') return
      const id = nextId.current++
      setToasts((prev) => [...prev, { ...options, id }])
      const timer = setTimeout(
        () => dismissToast(id),
        options.durationMs ?? DEFAULT_DURATION_MS,
      )
      timers.current.set(id, timer)
    },
    [dismissToast],
  )

  const clearToasts = useCallback(() => {
    timers.current.forEach((timer) => clearTimeout(timer))
    timers.current.clear()
    setToasts([])
  }, [])

  const value = useMemo(() => ({ showToast, dismissToast, clearToasts }), [showToast, dismissToast, clearToasts])

  return (
    <ToastContext value={value}>
      {children}
      <div className={styles.viewport} aria-live="polite">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`${styles.toast} ${toast.tone === 'danger' ? styles.danger : ''}`}
            role="status"
          >
            <span className={styles.message}>{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                className={styles.action}
                onClick={() => {
                  toast.action?.onClick()
                  dismissToast(toast.id)
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext>
  )
}
