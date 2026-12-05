import { Check } from 'lucide-react';

export interface ToastState {
  id: number;
  message: string;
  tone?: 'default' | 'muted';
}

interface ToastProps {
  toast: ToastState | null;
}

/**
 * Minimalist Threads-monochrome top-center toast pill.
 */
export function Toast({ toast }: ToastProps) {
  return (
    <div
      aria-live="polite"
      className={`pointer-events-none fixed top-5 left-1/2 -translate-x-1/2 z-[70] transition-all duration-200 ease-out ${
        toast ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
      }`}
    >
      {toast && (
        <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black text-white text-xs font-medium shadow-[0_8px_24px_rgba(0,0,0,0.18)] whitespace-nowrap">
          {toast.tone !== 'muted' && <Check className="w-3.5 h-3.5 text-white/90" />}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
