import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const raw = error instanceof Error ? error.message : String(error || '');
    let friendly = 'حدث خطأ غير متوقع في واجهة التطبيق.';
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
        if (parsed.error) {
          friendly = `خطأ في المزامنة (${parsed.operationType || 'عملية'}${parsed.path ? ` - ${parsed.path}` : ''}): ${parsed.error}`;
        }
      } catch {
        friendly = raw || friendly;
      }
    } else if (raw) {
      friendly = raw;
    }

    return {
      hasError: true,
      message: friendly,
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Pharmacology ErrorBoundary caught:', error, info.componentStack);
    const msg = error instanceof Error ? error.message : String(error || '');
    const isReactHookInstanceSkew =
      msg.includes("reading 'useState'") ||
      msg.includes("reading 'useMemo'") ||
      msg.includes("reading 'useEffect'") ||
      msg.includes("reading 'useRef'") ||
      msg.includes("reading 'useCallback'") ||
      msg.includes('Invalid hook call');

    if (
      isReactHookInstanceSkew &&
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      navigator.onLine !== false
    ) {
      try {
        const key = 'pharma_hook_skew_recover_at';
        const prev = Number(sessionStorage.getItem(key) || '0');
        if (!prev || Date.now() - prev > 45000) {
          sessionStorage.setItem(key, String(Date.now()));
          const forceRefresh = (window as Window & { __pharmaForceRefresh?: () => void })
            .__pharmaForceRefresh;
          if (typeof forceRefresh === 'function') {
            forceRefresh();
            return;
          }
          window.location.reload();
        }
      } catch {
        // fallback to error UI
      }
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#090E17] p-6"
        >
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 rounded-2xl p-6 space-y-4 shadow-xl text-right">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                حدث خطأ غير متوقع
              </h1>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              توقف هذا الجزء مؤقتاً، ولكن جميع بيانات الأدوية والتصنيفات والصور المحفوظة في قاعدة البيانات المحلية محمية بالكامل ولم تتأثر.
            </p>

            {this.state.message && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-[11px] font-mono text-rose-800 dark:text-rose-200 break-words">
                {this.state.message}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                const forceRefresh =
                  typeof window !== 'undefined'
                    ? (window as Window & { __pharmaForceRefresh?: () => void }).__pharmaForceRefresh
                    : undefined;
                if (typeof forceRefresh === 'function') {
                  forceRefresh();
                } else {
                  window.location.reload();
                }
              }}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة تحميل التطبيق</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
