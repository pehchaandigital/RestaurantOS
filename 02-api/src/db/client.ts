import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface DbExecutor {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
}

export interface DbClient extends DbExecutor {
  driver: 'pg' | 'pglite';
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>, actorProfileId?: string | null): Promise<T>;
  close(): Promise<void>;
}

class AsyncMutex {
  private chain: Promise<void> = Promise.resolve();

  async run<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.chain;
    this.chain = prev.then(() => next);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

export async function createDbClient(options?: {
  databaseUrl?: string;
  pglitePath?: string;
}): Promise<DbClient> {
  const dbUrl = options?.databaseUrl ?? env.databaseUrl;

  if (dbUrl) {
    const pool = new pg.Pool({
      connectionString: dbUrl,
      ssl: env.isProd ? { rejectUnauthorized: false } : undefined,
      max: env.isVercel ? 5 : 15,
    });

    const wrap = (runner: pg.Pool | pg.PoolClient): DbExecutor => ({
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const res = await runner.query(sql, params);
        return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
      },
      async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const res = await runner.query(sql, params);
        return (res.rows[0] as T | undefined) ?? null;
      },
      async exec(sql: string) {
        await runner.query(sql);
      },
    });

    const base = wrap(pool);
    return {
      driver: 'pg',
      ...base,
      async transaction<T>(fn: (tx: DbExecutor) => Promise<T>, actorProfileId?: string | null) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          if (actorProfileId) {
            await client.query('SELECT set_config($1, $2, true)', [
              'app.current_profile_id',
              actorProfileId,
            ]);
          }
          const result = await fn(wrap(client));
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
  }

  const { PGlite } = await import('@electric-sql/pglite');
  const pgliteLocation = options?.pglitePath ?? env.localPgDataDir;
  if (pgliteLocation !== 'memory://') {
    fs.mkdirSync(path.dirname(pgliteLocation), { recursive: true });
  }
  const pgLite = pgliteLocation === 'memory://' ? new PGlite() : new PGlite(pgliteLocation);
  await pgLite.waitReady;
  const mutex = new AsyncMutex();

  const execAdapter: DbExecutor = {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
      const res = await pgLite.query(sql, params);
      return { rows: res.rows as T[], rowCount: res.affectedRows ?? res.rows.length };
    },
    async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
      const res = await pgLite.query(sql, params);
      return (res.rows[0] as T | undefined) ?? null;
    },
    async exec(sql: string) {
      await pgLite.exec(sql);
    },
  };

  return {
    driver: 'pglite',
    ...execAdapter,
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>, actorProfileId?: string | null) {
      return mutex.run(async () => {
        await pgLite.exec('BEGIN');
        try {
          if (actorProfileId) {
            await pgLite.query('SELECT set_config($1, $2, true)', [
              'app.current_profile_id',
              actorProfileId,
            ]);
          }
          const result = await fn(execAdapter);
          await pgLite.exec('COMMIT');
          return result;
        } catch (err) {
          await pgLite.exec('ROLLBACK');
          throw err;
        }
      });
    },
    async close() {
      await pgLite.close();
    },
  };
}
