import type { DbExecutor } from '../db/client.js';

export async function writeAuditLog(
  db: DbExecutor,
  params: {
    restaurantId?: string | null;
    actorProfileId?: string | null;
    actorEmail?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
  }
): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs (
      restaurant_id, actor_profile_id, actor_email, action, entity_type, entity_id, metadata, ip_address
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
    [
      params.restaurantId ?? null,
      params.actorProfileId ?? null,
      params.actorEmail ?? null,
      params.action,
      params.entityType,
      params.entityId ?? null,
      JSON.stringify(params.metadata ?? {}),
      params.ipAddress ?? null,
    ]
  );
}
