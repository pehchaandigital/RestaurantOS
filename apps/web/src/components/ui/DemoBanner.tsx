import { Sparkles } from 'lucide-react';

export function DemoBanner({ isDemo }: { isDemo?: boolean }) {
  if (!isDemo) return null;
  return (
    <div className="no-print flex items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs font-medium text-amber-900">
      <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-600" />
      <span>
        <strong>DEMO MODE:</strong> Viewing seeded sample restaurant data (THE URBAN FORK). Isolated from live customer tenants.
      </span>
    </div>
  );
}

export function SkeletonCard() {
  return (
    <div className="animate-pulse rounded-2xl border border-stone-200 bg-white p-5">
      <div className="h-3.5 w-24 rounded bg-stone-200" />
      <div className="mt-3 h-7 w-32 rounded bg-stone-200" />
      <div className="mt-2 h-3 w-20 rounded bg-stone-100" />
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-white/70 px-6 py-12 text-center">
      <p className="text-base font-semibold text-stone-900">{title}</p>
      <p className="mt-1 max-w-md text-sm text-stone-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
    >
      <span>{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-800 hover:bg-red-100"
        >
          Retry
        </button>
      )}
    </div>
  );
}
