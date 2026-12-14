import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export interface TableSessionClaims {
  kind: 'TABLE_SESSION';
  restaurantId: string;
  slug: string;
  tableId: string;
  tableNumber: string;
  floorSection: string;
  qrVersion: number;
}

export function signTableSessionToken(claims: Omit<TableSessionClaims, 'kind'>): string {
  const secret = env.jwtSecret || env.supabaseJwtSecret;
  return jwt.sign({ ...claims, kind: 'TABLE_SESSION' }, secret, {
    expiresIn: '8h',
  });
}

export function verifyTableSessionToken(token: string): TableSessionClaims | null {
  const secrets = [env.jwtSecret, env.supabaseJwtSecret].filter(Boolean);
  for (const secret of secrets) {
    try {
      const decoded = jwt.verify(token, secret) as Partial<TableSessionClaims>;
      if (
        decoded &&
        decoded.kind === 'TABLE_SESSION' &&
        decoded.restaurantId &&
        decoded.tableId &&
        typeof decoded.qrVersion === 'number'
      ) {
        return decoded as TableSessionClaims;
      }
    } catch {
      // try next secret
    }
  }
  return null;
}
