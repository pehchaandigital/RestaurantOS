import type { OccupancyAlertLevel, OrderCalculationLine, OrderTotalsBreakdown } from './types.js';

export function roundCurrency(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function calculateOrderTotals(params: {
  lines: OrderCalculationLine[];
  discountAmount?: number;
  taxEnabled: boolean;
  taxRatePercent: number;
  serviceChargeEnabled: boolean;
  serviceChargePercent: number;
}): OrderTotalsBreakdown {
  const subtotal = roundCurrency(
    params.lines.reduce((sum, line) => {
      const unitWithAddons = line.unitPrice + line.addonsTotalPerUnit;
      return sum + unitWithAddons * line.quantity;
    }, 0)
  );

  const rawDiscount = Math.max(0, params.discountAmount ?? 0);
  const discountAmount = roundCurrency(Math.min(subtotal, rawDiscount));
  const taxableAmount = roundCurrency(Math.max(0, subtotal - discountAmount));

  const taxAmount = params.taxEnabled
    ? roundCurrency((taxableAmount * Math.max(0, params.taxRatePercent)) / 100)
    : 0;

  const serviceChargeAmount = params.serviceChargeEnabled
    ? roundCurrency((taxableAmount * Math.max(0, params.serviceChargePercent)) / 100)
    : 0;

  const grandTotal = roundCurrency(taxableAmount + taxAmount + serviceChargeAmount);

  return {
    subtotal,
    discountAmount,
    taxableAmount,
    taxAmount,
    serviceChargeAmount,
    grandTotal,
  };
}

export function calculateElapsedSeconds(startedAt: string | Date, now: Date = new Date()): number {
  const startMs = typeof startedAt === 'string' ? Date.parse(startedAt) : startedAt.getTime();
  if (Number.isNaN(startMs)) return 0;
  return Math.max(0, Math.floor((now.getTime() - startMs) / 1000));
}

export function formatDurationHHMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, '0')).join(':');
}

export function getOccupancyAlertLevel(
  elapsedSeconds: number,
  warningMinutes: number,
  overdueMinutes: number
): OccupancyAlertLevel {
  const elapsedMinutes = elapsedSeconds / 60;
  if (elapsedMinutes >= overdueMinutes) return 'OVERDUE';
  if (elapsedMinutes >= warningMinutes) return 'WARNING';
  return 'NORMAL';
}
