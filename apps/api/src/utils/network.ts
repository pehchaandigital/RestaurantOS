import os from 'node:os';
import type { Request } from 'express';
import { env } from '../config/env.js';

export function getLanIpv4Address(): string | null {
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const addr of list) {
      if (addr.family === 'IPv4' && !addr.internal) {
        return addr.address;
      }
    }
  }
  return null;
}

export function isLocalhostUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export function isPrivateLanOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const h = u.hostname;
    if (h === 'localhost' || h === '127.0.0.1') return true;
    if (h.startsWith('192.168.') || h.startsWith('10.')) return true;
    const match172 = /^172\.(\d+)\./.exec(h);
    if (match172) {
      const second = Number(match172[1]);
      return second >= 16 && second <= 31;
    }
    return false;
  } catch {
    return false;
  }
}

export function resolveMobileQrBaseUrl(req: Request): string {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (originHeader && originHeader.startsWith('http') && !isLocalhostUrl(originHeader)) {
    return originHeader.replace(/\/$/, '');
  }

  if (!env.isProd && isLocalhostUrl(env.publicAppUrl)) {
    const lanIp = getLanIpv4Address();
    if (lanIp) {
      const parsed = new URL(env.publicAppUrl);
      return `${parsed.protocol}//${lanIp}${parsed.port ? `:${parsed.port}` : ''}`;
    }
  }

  return env.publicAppUrl.replace(/\/$/, '');
}
