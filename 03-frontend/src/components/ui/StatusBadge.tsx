import { cn } from '../../lib/utils';

const STATUS_STYLES: Record<string, string> = {
  // Table statuses (Section 7 exact color mapping)
  AVAILABLE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  OCCUPIED: 'bg-amber-50 text-amber-800 border-amber-300',
  OVERDUE: 'bg-red-50 text-red-700 border-red-300',
  RESERVED: 'bg-blue-50 text-blue-700 border-blue-200',
  CLEANING: 'bg-stone-100 text-stone-700 border-stone-300',

  // Order statuses
  NEW: 'bg-amber-100 text-amber-900 border-amber-300',
  ACCEPTED: 'bg-sky-50 text-sky-800 border-sky-200',
  PREPARING: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  READY: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  SERVED: 'bg-teal-50 text-teal-800 border-teal-200',
  COMPLETED: 'bg-stone-100 text-stone-700 border-stone-200',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
  CANCELLED: 'bg-red-50 text-red-700 border-red-200',

  // Payment & Subscription & General
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  RECORDED: 'bg-sky-50 text-sky-800 border-sky-200',
  VERIFIED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  TRIALING: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  SUSPENDED: 'bg-red-50 text-red-700 border-red-200',
  CONFIRMED: 'bg-blue-50 text-blue-700 border-blue-200',
  SEATED: 'bg-amber-50 text-amber-800 border-amber-200',
  NO_SHOW: 'bg-stone-100 text-stone-600 border-stone-200',
  OPEN: 'bg-red-50 text-red-700 border-red-200',
  ACKNOWLEDGED: 'bg-amber-50 text-amber-800 border-amber-200',
  RESOLVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const style = STATUS_STYLES[status] ?? 'bg-stone-100 text-stone-700 border-stone-200';
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide',
        style
      )}
    >
      {label ?? status.replace(/_/g, ' ')}
    </span>
  );
}
