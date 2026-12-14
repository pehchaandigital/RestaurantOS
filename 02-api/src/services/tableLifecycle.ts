import type { DbExecutor } from '../db/client.js';
import { AppError } from '../middleware/errorHandler.js';
import { realtimeHub } from '../realtime/hub.js';
import { writeAuditLog } from '../utils/audit.js';

export interface CleaningTransitionOutcome {
  movedToCleaning: boolean;
  endedSessionId: string | null;
  cleaningRequest: Record<string, unknown> | null;
}

/**
 * Transitions a dine-in table to CLEANING once all active orders for that table
 * have verified settlement, closing any active occupancy session and queuing a
 * persistent CLEANING notification for waiters.
 */
export async function maybeMoveTableToCleaningAfterSettlement(
  tx: DbExecutor,
  params: {
    restaurantId: string;
    tableId: string | null;
    billNumber?: string | null;
    actorProfileId?: string | null;
    actorEmail?: string | null;
  }
): Promise<CleaningTransitionOutcome> {
  if (!params.tableId) {
    return { movedToCleaning: false, endedSessionId: null, cleaningRequest: null };
  }

  const activeSession = await tx.queryOne<{ id: string }>(
    "SELECT id FROM occupancy_sessions WHERE table_id = $1 AND restaurant_id = $2 AND status = 'ACTIVE'",
    [params.tableId, params.restaurantId]
  );

  const unsettled = await tx.queryOne<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt
     FROM orders
     WHERE restaurant_id = $1
       AND table_id = $2
       AND status NOT IN ('CANCELLED', 'REJECTED')
       AND payment_status != 'VERIFIED'
       AND (
         occupancy_session_id IS NULL
         OR ($3::uuid IS NOT NULL AND occupancy_session_id = $3::uuid)
       )`,
    [params.restaurantId, params.tableId, activeSession?.id ?? null]
  );

  if ((unsettled?.cnt ?? 0) > 0) {
    return { movedToCleaning: false, endedSessionId: null, cleaningRequest: null };
  }

  const table = await tx.queryOne<{
    id: string;
    table_number: string;
    floor_section: string;
    status: string;
  }>(
    'SELECT id, table_number, floor_section, status FROM restaurant_tables WHERE id = $1 AND restaurant_id = $2 AND is_active = TRUE',
    [params.tableId, params.restaurantId]
  );
  if (!table) {
    return { movedToCleaning: false, endedSessionId: null, cleaningRequest: null };
  }

  let endedSessionId: string | null = null;
  if (activeSession) {
    await tx.query(
      `UPDATE occupancy_sessions
       SET status = 'ENDED',
           ended_at = NOW(),
           duration_seconds = GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - started_at)))::int),
           ended_by = $1
       WHERE id = $2`,
      [params.actorProfileId ?? null, activeSession.id]
    );
    endedSessionId = activeSession.id;
  }

  await tx.query(
    `UPDATE restaurant_tables
     SET status = 'CLEANING', current_customer_count = NULL, updated_at = NOW()
     WHERE id = $1 AND restaurant_id = $2`,
    [params.tableId, params.restaurantId]
  );

  let cleaningRequest = await tx.queryOne<Record<string, unknown>>(
    `SELECT * FROM service_requests
     WHERE restaurant_id = $1 AND table_id = $2 AND request_type = 'CLEANING' AND status IN ('OPEN', 'ACKNOWLEDGED')
     ORDER BY created_at DESC LIMIT 1`,
    [params.restaurantId, params.tableId]
  );

  if (!cleaningRequest) {
    const billSuffix = params.billNumber ? ` (${params.billNumber})` : '';
    const inserted = await tx.queryOne<Record<string, unknown>>(
      `INSERT INTO service_requests (restaurant_id, table_id, request_type, message, status)
       VALUES ($1, $2, 'CLEANING', $3, 'OPEN')
       RETURNING *`,
      [
        params.restaurantId,
        params.tableId,
        `Bill settled${billSuffix}. Please clean Table ${table.table_number} to make it available again.`,
      ]
    );
    cleaningRequest = inserted
      ? { ...inserted, table_number: table.table_number, floor_section: table.floor_section }
      : null;
  } else {
    cleaningRequest = {
      ...cleaningRequest,
      table_number: table.table_number,
      floor_section: table.floor_section,
    };
  }

  await writeAuditLog(tx, {
    restaurantId: params.restaurantId,
    actorProfileId: params.actorProfileId ?? null,
    actorEmail: params.actorEmail ?? null,
    action: 'TABLE_AUTO_CLEANING_AFTER_PAYMENT',
    entityType: 'restaurant_table',
    entityId: params.tableId,
    metadata: {
      billNumber: params.billNumber ?? null,
      endedSessionId,
      cleaningRequestId: (cleaningRequest as { id?: string } | null)?.id ?? null,
    },
  });

  return {
    movedToCleaning: true,
    endedSessionId,
    cleaningRequest,
  };
}

/**
 * Publishes realtime updates after a table moves into CLEANING post-settlement.
 */
export function publishCleaningLifecycleEvents(
  restaurantId: string,
  tableId: string | null,
  cleaning: CleaningTransitionOutcome
): void {
  if (!tableId || !cleaning.movedToCleaning) return;
  if (cleaning.endedSessionId) {
    realtimeHub.publish({ type: 'OCCUPANCY_UPDATED', restaurantId, tableId, payload: { tableId } });
  }
  realtimeHub.publish({ type: 'TABLE_UPDATED', restaurantId, tableId, payload: { tableId, status: 'CLEANING' } });
  if (cleaning.cleaningRequest) {
    realtimeHub.publish({
      type: 'SERVICE_REQUEST_CREATED',
      restaurantId,
      tableId,
      payload: { request: cleaning.cleaningRequest },
    });
  }
}

/**
 * Marks a cleaned table AVAILABLE and auto-resolves open CLEANING notifications for it.
 */
export async function markTableAvailableAfterCleaning(
  tx: DbExecutor,
  params: {
    restaurantId: string;
    tableId: string;
    actorProfileId?: string | null;
    actorEmail?: string | null;
    viaServiceRequestId?: string | null;
  }
): Promise<{ tableNumber: string; resolvedRequests: Array<Record<string, unknown>> }> {
  const active = await tx.queryOne<{ id: string }>(
    `SELECT id FROM occupancy_sessions WHERE table_id = $1 AND restaurant_id = $2 AND status = 'ACTIVE'`,
    [params.tableId, params.restaurantId]
  );
  if (active) {
    throw new AppError(
      400,
      'MARK_CLEANING_FIRST',
      'Active occupancy session must be closed via Cleaning before marking Available'
    );
  }

  const updated = await tx.queryOne<{ id: string; table_number: string }>(
    `UPDATE restaurant_tables
     SET status = 'AVAILABLE', current_customer_count = NULL, updated_at = NOW()
     WHERE id = $1 AND restaurant_id = $2
     RETURNING id, table_number`,
    [params.tableId, params.restaurantId]
  );
  if (!updated) throw new AppError(404, 'NOT_FOUND', 'Table not found');

  const resolved = await tx.query<Record<string, unknown>>(
    `UPDATE service_requests
     SET status = 'RESOLVED',
         handled_by_profile_id = $1,
         resolved_at = COALESCE(resolved_at, NOW())
     WHERE restaurant_id = $2
       AND table_id = $3
       AND request_type = 'CLEANING'
       AND status IN ('OPEN', 'ACKNOWLEDGED')
     RETURNING *`,
    [params.actorProfileId ?? null, params.restaurantId, params.tableId]
  );

  await writeAuditLog(tx, {
    restaurantId: params.restaurantId,
    actorProfileId: params.actorProfileId ?? null,
    actorEmail: params.actorEmail ?? null,
    action: 'TABLE_MARKED_AVAILABLE',
    entityType: 'restaurant_table',
    entityId: params.tableId,
    metadata: params.viaServiceRequestId
      ? { viaServiceRequestId: params.viaServiceRequestId }
      : undefined,
  });

  return { tableNumber: updated.table_number, resolvedRequests: resolved.rows };
}
