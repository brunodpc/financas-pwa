import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'

interface Toast {
  id: number
  message: string
  error: boolean
}

const ToastContext = createContext<(message: string, error?: boolean) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const notify = useCallback((message: string, error = false) => {
    const id = Date.now() + Math.random()
    setToasts((current) => [...current, { id, message, error }])
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 3800)
  }, [])

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((toast) => (
          <div className={`toast ${toast.error ? 'error' : ''}`} key={toast.id}>
            {toast.error ? <XCircle size={17} /> : <CheckCircle2 size={17} color="var(--success)" />}
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export const useToast = () => useContext(ToastContext)
