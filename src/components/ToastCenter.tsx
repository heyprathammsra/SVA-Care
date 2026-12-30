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
                ? 'border-rose-200/80 bg-white/95 backdrop-blur-md text-slate-900'
                : toast.variant === 'warning'
                  ? 'border-slate-200/85 bg-white/95 backdrop-blur-md text-slate-900'
                  : toast.variant === 'info'
                    ? 'border-slate-200/80 bg-white/95 backdrop-blur-md text-slate-900'
                    : 'border-[#B0DEC5]/70 bg-white/95 backdrop-blur-md text-slate-900';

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
                  ? 'text-slate-600'
                  : toast.variant === 'info'
                    ? 'text-slate-600'
                    : 'text-[#2E8B63]';

            return (
              <div
                key={toast.id}
                role={toast.variant === 'error' ? 'alert' : 'status'}
                data-testid="global-toast-item"
                className={`pointer-events-auto toast-enter rounded-[18px] border shadow-[0_12px_32px_-8px_rgba(15,23,42,0.12)] px-4 py-3 flex items-start gap-2.5 ${toneStyles}`}
              >
                <IconComp className={`w-4 h-4 shrink-0 mt-0.5 ${iconColor}`} />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900 leading-snug">
                    {toast.title}
                  </div>
                  {toast.description && (
                    <div className="text-xs text-slate-500 mt-0.5 leading-relaxed">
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
                        className="h-8 sm:h-7 px-2.5 rounded-lg text-xs font-semibold text-[#14593C] bg-[#E4F5EC] border border-[#B0DEC5] hover:bg-[#D2EEDF] hover:text-[#0F462F] transition-colors cursor-pointer"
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
                  className="w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 hover:bg-[#F2F5F7] shrink-0 transition-colors cursor-pointer"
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
