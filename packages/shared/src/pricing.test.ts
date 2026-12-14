import { describe, expect, it } from 'vitest';
import {
  calculateElapsedSeconds,
  calculateOrderTotals,
  formatDurationHHMMSS,
  formatINR,
  getOccupancyAlertLevel,
} from './pricing.js';

describe('pricing & occupancy helpers', () => {
  it('calculates subtotal, discount, tax, service charge, and grand total accurately', () => {
    const result = calculateOrderTotals({
      lines: [
        { unitPrice: 320, quantity: 2, addonsTotalPerUnit: 40 },
        { unitPrice: 180, quantity: 1, addonsTotalPerUnit: 0 },
      ],
      discountAmount: 100,
      taxEnabled: true,
      taxRatePercent: 5,
      serviceChargeEnabled: true,
      serviceChargePercent: 5,
    });

    // (320+40)*2 + 180 = 720 + 180 = 900
    expect(result.subtotal).toBe(900);
    expect(result.discountAmount).toBe(100);
    expect(result.taxableAmount).toBe(800);
    expect(result.taxAmount).toBe(40);
    expect(result.serviceChargeAmount).toBe(40);
    expect(result.grandTotal).toBe(880);
  });

  it('caps discount at subtotal and handles disabled tax', () => {
    const result = calculateOrderTotals({
      lines: [{ unitPrice: 200, quantity: 1, addonsTotalPerUnit: 0 }],
      discountAmount: 500,
      taxEnabled: false,
      taxRatePercent: 18,
      serviceChargeEnabled: false,
      serviceChargePercent: 10,
    });

    expect(result.subtotal).toBe(200);
    expect(result.discountAmount).toBe(200);
    expect(result.taxableAmount).toBe(0);
    expect(result.taxAmount).toBe(0);
    expect(result.grandTotal).toBe(0);
  });

  it('formats INR currency properly', () => {
    expect(formatINR(1250)).toContain('1,250.00');
  });

  it('computes elapsed occupancy seconds from server timestamps and formats HH:MM:SS', () => {
    const startedAt = '2026-12-09T10:00:00.000Z';
    const now = new Date('2026-12-09T11:05:09.000Z');
    const elapsed = calculateElapsedSeconds(startedAt, now);

    expect(elapsed).toBe(3909);
    expect(formatDurationHHMMSS(elapsed)).toBe('01:05:09');
  });

  it('evaluates occupancy alert levels correctly', () => {
    expect(getOccupancyAlertLevel(20 * 60, 45, 60)).toBe('NORMAL');
    expect(getOccupancyAlertLevel(45 * 60, 45, 60)).toBe('WARNING');
    expect(getOccupancyAlertLevel(65 * 60, 45, 60)).toBe('OVERDUE');
  });
});
