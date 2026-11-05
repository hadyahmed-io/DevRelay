import React from 'react';
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { useAppStore } from '../../stores/app-store';

export const ToastContainer: React.FC = () => {
  const toasts = useAppStore((s) => s.toasts);
  const removeToast = useAppStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      role="region"
      aria-label="Notifications"
    >
      {toasts.map((t) => {
        const borderColors = {
          success: 'border-emerald-500/40 bg-midnight-850',
          error: 'border-rose-500/40 bg-midnight-850',
          warning: 'border-amber-500/40 bg-midnight-850',
          info: 'border-indigo-500/40 bg-midnight-850',
        };
        const icons = {
          success: <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />,
          error: <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />,
          warning: <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />,
          info: <Info className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />,
        };
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-lg border shadow-xl ${borderColors[t.type]}`}
          >
            {icons[t.type]}
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-slate-100">{t.title}</div>
              {t.message && (
                <div className="text-xs text-slate-400 mt-0.5 leading-relaxed break-words">
                  {t.message}
                </div>
              )}
            </div>
            <button
              onClick={() => removeToast(t.id)}
              className="text-slate-500 hover:text-slate-300 p-0.5 rounded"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
