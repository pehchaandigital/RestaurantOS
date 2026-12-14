import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR } from '@pehchaan/shared';
import {
  ArrowLeft,
  BellRing,
  CheckCircle2,
  Plus,
  Radio,
  Sparkles,
  UtensilsCrossed,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LiveTimer } from '../../components/ui/LiveTimer';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { apiFetch } from '../../lib/api';
import { useRestaurantRealtime } from '../../lib/realtime';
import { useToast } from '../../lib/toast';
import { createIdempotencyKey } from '../../lib/utils';

export function WaiterDashboardPage() {
  const { restaurantId = '' } = useParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [muted, setMuted] = useState(false);

  const playCleaningChime = useCallback(() => {
    if (muted) return;
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(784, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } catch {
      // ignore autoplay restrictions
    }
  }, [muted]);

  const onRealtimeEvent = useCallback(
    (type: string, payload: Record<string, unknown>) => {
      if (type === 'SERVICE_REQUEST_CREATED') {
        const req = payload?.request as { request_type?: string; table_number?: string } | undefined;
        if (req?.request_type === 'CLEANING') {
          playCleaningChime();
          pushToast({
            title: `Cleaning Required${req.table_number ? ` — Table ${req.table_number}` : ''}`,
            description: 'Bill settled. Please clean the table and mark it available.',
            variant: 'info',
          });
        }
      }
    },
    [playCleaningChime, pushToast]
  );

  const { connected } = useRestaurantRealtime(restaurantId, onRealtimeEvent);

  const [quickOrderTableId, setQuickOrderTableId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [qty, setQty] = useState(1);

  const tablesQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'tables'],
    queryFn: () =>
      apiFetch<{
        thresholds: { warningMinutes: number; overdueMinutes: number };
        tables: Array<{
          id: string;
          table_number: string;
          floor_section: string;
          status: string;
          session_started_at: string | null;
          active_order_count: number;
          current_order_value: number;
        }>;
      }>(`/restaurants/${restaurantId}/tables`),
    enabled: Boolean(restaurantId),
    refetchInterval: 10000,
  });

  const ordersQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'waiter-orders'],
    queryFn: () =>
      apiFetch<{
        orders: Array<{
          id: string;
          order_number: string;
          status: string;
          table_number: string | null;
          items: Array<{ id: string; item_name_snapshot: string; quantity: number }>;
        }>;
      }>(`/restaurants/${restaurantId}/orders`),
    enabled: Boolean(restaurantId),
    refetchInterval: 8000,
  });

  const requestsQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'service-requests'],
    queryFn: () =>
      apiFetch<{
        serviceRequests: Array<{
          id: string;
          table_id: string;
          table_number: string;
          floor_section?: string;
          request_type: string;
          message: string | null;
          status: string;
          created_at?: string;
        }>;
      }>(`/restaurants/${restaurantId}/service-requests`),
    enabled: Boolean(restaurantId),
    refetchInterval: 8000,
  });

  const menuQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'menu'],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; name: string; base_price: number; is_available: boolean }> }>(
        `/restaurants/${restaurantId}/menu`
      ),
    enabled: Boolean(restaurantId),
  });

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });

  const serveMutation = useMutation({
    mutationFn: (orderId: string) =>
      apiFetch(`/restaurants/${restaurantId}/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'SERVED' }),
      }),
    onSuccess: () => {
      pushToast({ title: 'Order marked SERVED', variant: 'success' });
      invalidate();
    },
  });

  const requestMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch<{ serviceRequest: { request_type: string }; tableMarkedAvailable?: boolean }>(
        `/restaurants/${restaurantId}/service-requests/${id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        }
      ),
    onSuccess: (res) => {
      if (res.tableMarkedAvailable) {
        pushToast({
          title: 'Table cleaned and marked AVAILABLE',
          variant: 'success',
        });
      }
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const tableActionMutation = useMutation({
    mutationFn: ({ tableId, action }: { tableId: string; action: 'cleaning' | 'available' }) =>
      apiFetch(`/restaurants/${restaurantId}/tables/${tableId}/occupancy/${action}`, {
        method: 'POST',
      }),
    onSuccess: (_res, vars) => {
      pushToast({
        title:
          vars.action === 'available'
            ? 'Table cleaned and marked AVAILABLE'
            : 'Table marked for cleaning',
        variant: vars.action === 'available' ? 'success' : 'info',
      });
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const createDineInMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/orders`, {
        method: 'POST',
        body: JSON.stringify({
          orderType: 'DINE_IN',
          tableId: quickOrderTableId,
          idempotencyKey: createIdempotencyKey('waiter'),
          autoAccept: true,
          items: [{ menuItemId: selectedItemId, quantity: qty, addonIds: [] }],
        }),
      }),
    onSuccess: () => {
      pushToast({ title: 'Dine-in order sent to kitchen', variant: 'success' });
      setQuickOrderTableId(null);
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const readyOrders = (ordersQuery.data?.orders ?? []).filter((o) => o.status === 'READY');
  const openRequests = (requestsQuery.data?.serviceRequests ?? []).filter(
    (r) => r.status !== 'RESOLVED'
  );
  const cleaningNotifications = openRequests.filter((r) => r.request_type === 'CLEANING');
  const guestRequests = openRequests.filter((r) => r.request_type !== 'CLEANING');
  const cleaningRequestTableIds = new Set(cleaningNotifications.map((r) => r.table_id));
  const cleaningTablesWithoutReq = (tablesQuery.data?.tables ?? []).filter(
    (t) => t.status === 'CLEANING' && !cleaningRequestTableIds.has(t.id)
  );
  const totalCleaningAlerts = cleaningNotifications.length + cleaningTablesWithoutReq.length;

  return (
    <div className="min-h-[100dvh] bg-amber-50/30 text-stone-900">
      <header className="sticky top-0 z-20 border-b border-stone-200 bg-white px-4 py-3.5">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              to={`/admin/${restaurantId}`}
              className="rounded-xl border border-stone-200 p-2"
              aria-label="Back to Admin"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="flex items-center gap-2 text-lg font-extrabold">
                <UtensilsCrossed className="h-5 w-5 text-amber-600" /> Waiter Floor Hub
              </h1>
              <p className="flex items-center gap-1.5 text-xs text-stone-500">
                <Radio className={`h-3 w-3 ${connected ? 'text-emerald-600' : 'text-stone-400'}`} />
                {connected ? 'Live Sync Active' : 'Connecting...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Unmute alerts' : 'Mute alerts'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              {muted ? <VolumeX className="h-4 w-4 text-stone-400" /> : <Volume2 className="h-4 w-4 text-amber-600" />}
              <span className="hidden sm:inline">{muted ? 'Muted' : 'Sound On'}</span>
            </button>
            <Link
              to={`/pos/${restaurantId}`}
              className="rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white"
            >
              Go to Cashier POS
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        {/* Table Cleaning Notifications (auto-triggered when bill settles) */}
        {totalCleaningAlerts > 0 && (
          <section
            aria-label="Table cleaning notifications"
            className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wider text-amber-950">
                <Sparkles className="h-4 w-4 text-amber-700" /> Table Cleaning Notifications (
                {totalCleaningAlerts})
              </h2>
              <span className="text-xs font-medium text-amber-900">
                Clean &amp; mark done to reopen table automatically
              </span>
            </div>
            <div className="mt-3 space-y-2.5">
              {cleaningNotifications.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 shadow-2xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-stone-900">
                        Table {r.table_number}
                      </span>
                      <StatusBadge status="CLEANING" />
                    </div>
                    <p className="mt-1 text-xs text-stone-600">
                      {r.message || `Please clean Table ${r.table_number} and mark it available.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={requestMutation.isPending}
                    onClick={() => requestMutation.mutate({ id: r.id, status: 'RESOLVED' })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Cleaned &amp; Make Available
                  </button>
                </div>
              ))}
              {cleaningTablesWithoutReq.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 shadow-2xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-stone-900">
                        Table {t.table_number}
                      </span>
                      <StatusBadge status="CLEANING" />
                    </div>
                    <p className="mt-1 text-xs text-stone-600">
                      Table {t.table_number} ({t.floor_section}) is waiting for cleaning.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={tableActionMutation.isPending}
                    onClick={() =>
                      tableActionMutation.mutate({ tableId: t.id, action: 'available' })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Cleaned &amp; Make Available
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
        {/* Ready to Serve Queue */}
        {readyOrders.length > 0 && (
          <section className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4">
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-emerald-900">
              Ready in Kitchen ({readyOrders.length})
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {readyOrders.map((o) => (
                <div
                  key={o.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-white p-3.5 shadow-2xs"
                >
                  <div>
                    <p className="font-bold">
                      {o.order_number} &bull; Table {o.table_number || 'Takeaway'}
                    </p>
                    <p className="text-xs text-stone-500">
                      {o.items.map((i) => `${i.quantity}x ${i.item_name_snapshot}`).join(', ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => serveMutation.mutate(o.id)}
                    className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
                  >
                    Mark Served
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Guest Service Requests */}
        <section className="rounded-2xl border border-stone-200 bg-white p-4">
          <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-stone-600">
            <BellRing className="h-4 w-4 text-amber-600" /> Guest Requests ({guestRequests.length})
          </h2>
          {guestRequests.length === 0 ? (
            <p className="mt-2 text-xs text-stone-500">No open table assistance requests.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {guestRequests.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3"
                >
                  <div>
                    <span className="font-bold">Table {r.table_number}</span> &bull;{' '}
                    <StatusBadge status={r.request_type} />
                    {r.message && <p className="mt-0.5 text-xs text-stone-600">{r.message}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => requestMutation.mutate({ id: r.id, status: 'RESOLVED' })}
                    className="rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Resolve
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Tables & Live Timers */}
        <section>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-stone-600">
            All Tables
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tablesQuery.data?.tables.map((t) => (
              <div key={t.id} className="rounded-2xl border border-stone-200 bg-white p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-base font-extrabold">Table {t.table_number}</h3>
                    <p className="text-xs text-stone-500">{t.floor_section}</p>
                  </div>
                  <StatusBadge status={t.status} />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {t.status === 'OCCUPIED' && t.session_started_at && (
                    <LiveTimer
                      startedAt={t.session_started_at}
                      warningMinutes={tablesQuery.data.thresholds.warningMinutes}
                      overdueMinutes={tablesQuery.data.thresholds.overdueMinutes}
                    />
                  )}
                  {t.current_order_value > 0 && (
                    <span className="text-xs font-bold text-stone-700">
                      {formatINR(t.current_order_value)}
                    </span>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickOrderTableId(t.id);
                      const first = menuQuery.data?.items.find((i) => i.is_available);
                      if (first) setSelectedItemId(first.id);
                      setQty(1);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-stone-900 px-2.5 py-1.5 text-xs font-semibold text-white"
                  >
                    <Plus className="h-3 w-3" /> Add Order
                  </button>
                  {t.status === 'OCCUPIED' && (
                    <button
                      type="button"
                      onClick={() =>
                        tableActionMutation.mutate({ tableId: t.id, action: 'cleaning' })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <Sparkles className="h-3 w-3" /> Cleaning
                    </button>
                  )}
                  {t.status === 'CLEANING' && (
                    <button
                      type="button"
                      onClick={() =>
                        tableActionMutation.mutate({ tableId: t.id, action: 'available' })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                    >
                      <CheckCircle2 className="h-3 w-3" /> Cleaned &amp; Available
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <ModalDialog
        open={Boolean(quickOrderTableId)}
        onClose={() => setQuickOrderTableId(null)}
        title="Manual Dine-In Order"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createDineInMutation.mutate();
          }}
          className="space-y-4"
        >
          <select
            value={selectedItemId}
            onChange={(e) => setSelectedItemId(e.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          >
            {menuQuery.data?.items
              .filter((i) => i.is_available)
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} — {formatINR(Number(i.base_price))}
                </option>
              ))}
          </select>
          <input
            type="number"
            min={1}
            max={20}
            value={qty}
            onChange={(e) => setQty(Number(e.target.value))}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setQuickOrderTableId(null)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Send to Kitchen
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
