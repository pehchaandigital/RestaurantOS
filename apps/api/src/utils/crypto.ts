import crypto from 'node:crypto';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function generateQrToken(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function generateBillNumber(): string {
  const now = new Date();
  const stamp = now.toISOString().slice(2, 10).replace(/-/g, '');
  const rand = crypto.randomInt(1000, 9999);
  return `BILL-${stamp}-${rand}`;
}

export function generateOrderNumber(): string {
  const now = new Date();
  const stamp = now.toISOString().slice(11, 19).replace(/:/g, '');
  const rand = crypto.randomInt(100, 999);
  return `ORD-${stamp}-${rand}`;
}
