import { useEffect, useState } from 'react';
import {
  calculateElapsedSeconds,
  formatDurationHHMMSS,
  getOccupancyAlertLevel,
} from '@pehchaan/shared';
import { Clock } from 'lucide-react';

interface LiveTimerProps {
  startedAt: string | null | undefined;
  warningMinutes?: number;
  overdueMinutes?: number;
  serverClockOffsetMs?: number;
  className?: string;
}

export function LiveTimer({
  startedAt,
  warningMinutes = 45,
  overdueMinutes = 60,
  serverClockOffsetMs = 0,
  className = '',
}: LiveTimerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now() + serverClockOffsetMs);

  useEffect(() => {
    if (!startedAt) return;
    setNowMs(Date.now() + serverClockOffsetMs);
    const id = setInterval(() => {
      setNowMs(Date.now() + serverClockOffsetMs);
    }, 1000);
    return () => clearInterval(id);
  }, [startedAt, serverClockOffsetMs]);

  if (!startedAt) return null;

  const elapsed = calculateElapsedSeconds(startedAt, new Date(nowMs));
  const alert = getOccupancyAlertLevel(elapsed, warningMinutes, overdueMinutes);
  const formatted = formatDurationHHMMSS(elapsed);

  const badgeClass =
    alert === 'OVERDUE'
      ? 'bg-red-100 text-red-800 border-red-300'
      : alert === 'WARNING'
      ? 'bg-amber-100 text-amber-900 border-amber-300'
      : 'bg-stone-100 text-stone-800 border-stone-200';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-xs font-semibold tabular-nums ${badgeClass} ${className}`}
      title={`Alert thresholds: ${warningMinutes}m warning, ${overdueMinutes}m overdue`}
    >
      <Clock className="h-3.5 w-3.5" />
      {formatted}
    </span>
  );
}
