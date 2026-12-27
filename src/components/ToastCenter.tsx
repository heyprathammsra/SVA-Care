import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

export interface ToastInput {
  variant?: ToastVariant;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface ToastItem extends ToastInput {
  id: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  pushToast: (toast: ToastInput) => string;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue>({
  pushToast: () => '',
  dismissToast: () => {},
});

export const useToast = () => useContext(ToastContext);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (input: ToastInput): string => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const variant: ToastVariant = input.variant || 'success';
      const defaultDuration =
        variant === 'error' ? 0 : input.actionLabel ? 6500 : 4200;
      const durationMs =
        input.durationMs !== undefined ? input.durationMs : defaultDuration;

      const nextToast: ToastItem = {
        ...input,
        id,
        variant,
      };

      setToasts((prev) => {
        const trimmed = prev.slice(-2);
        return [...trimmed, nextToast];
      });

      if (durationMs > 0) {
        const timer = window.setTimeout(() => {
          dismissToast(id);
        }, durationMs);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    [dismissToast]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast }}>
      {children}

      {/* Enterprise Global Toast Viewport */}
      {toasts.length > 0 && (
        <div
          data-testid="global-toast-viewport"
          aria-live="polite"
          aria-atomic="false"
          className="no-print fixed z-[70] top-16 left-4 right-4 sm:top-auto sm:left-auto sm:bottom-5 sm:right-5 flex flex-col gap-2 sm:w-[360px] pointer-events-none"
        >
          {toasts.map((toast) => {
            const toneStyles =
              toast.variant === 'error'
                ? 'border-rose-200/90 bg-white text-zinc-950'
                : toast.variant === 'warning'
                  ? 'border-amber-200/90 bg-white text-zinc-950'
                  : toast.variant === 'info'
                    ? 'border-zinc-200/90 bg-white text-zinc-950'
                    : 'border-teal-200/90 bg-white text-zinc-950';

            const IconComp =
              toast.variant === 'error'
                ? AlertCircle
                : toast.variant === 'warning'
                  ? AlertTriangle
                  : toast.variant === 'info'
                    ? Info
                    : CheckCircle2;

            const iconColor =
              toast.variant === 'error'
                ? 'text-rose-600'
                : toast.variant === 'warning'
                  ? 'text-amber-600'
                  : toast.variant === 'info'
                    ? 'text-zinc-600'
                    : 'text-teal-700';

            return (
              <div
                key={toast.id}
                role={toast.variant === 'error' ? 'alert' : 'status'}
                data-testid="global-toast-item"
                className={`pointer-events-auto toast-enter rounded-2xl border shadow-[0_12px_32px_-8px_rgba(9,9,11,0.14)] px-3.5 py-3 flex items-start gap-2.5 ${toneStyles}`}
              >
                <IconComp className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-zinc-950 leading-snug">
                    {toast.title}
                  </div>
                  {toast.description && (
                    <div className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                      {toast.description}
                    </div>
                  )}
                  {toast.actionLabel && toast.onAction && (
                    <div className="mt-2">
                      <button
                        type="button"
                        data-testid="global-toast-action-btn"
                        onClick={() => {
                          toast.onAction?.();
                          dismissToast(toast.id);
                        }}
                        className="h-7 px-2.5 rounded-lg text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 transition-colors cursor-pointer"
                      >
                        {toast.actionLabel}
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="p-1 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 shrink-0 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
};
