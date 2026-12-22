import { useCallback, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { cx } from '../lib/styles'
import { ToastContext } from '../lib/toast'
import type { ToastTone } from '../lib/toast'
import { AlertIcon, CheckIcon, CloseIcon } from './icons'

interface Toast { id: number; message: string; tone: ToastTone }

const SHOW_MS = 4000

// Small messages that pop up after an action ("Task created") and disappear by themselves.
// Bottom-centre on phones, bottom-right on larger screens.
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), [])

  const show = useCallback((message: string, tone: ToastTone = 'success') => {
    const id = nextId.current++
    setToasts((list) => [...list.slice(-2), { id, message, tone }]) // at most 3 on screen
    window.setTimeout(() => dismiss(id), SHOW_MS)
  }, [dismiss])

  const api = useMemo(() => ({ show }), [show])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end sm:p-6"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={cx(
              'pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl px-4 py-3 text-sm shadow-lg ring-1',
              t.tone === 'error' ? 'bg-rose-600 text-white ring-rose-700' : 'bg-slate-900 text-white ring-slate-800',
            )}
          >
            <span className={cx('mt-0.5 shrink-0', t.tone === 'success' && 'text-emerald-400')}>
              {t.tone === 'error' ? <AlertIcon className="size-4" /> : <CheckIcon className="size-4" />}
            </span>
            <p className="flex-1">{t.message}</p>
            <button onClick={() => dismiss(t.id)} className="-m-1 rounded p-1 opacity-70 hover:opacity-100" aria-label="Dismiss">
              <CloseIcon className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
