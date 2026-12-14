import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type OrderStatus } from '@pehchaan/shared';
import {
  AlertTriangle,
  ArrowLeft,
  ChefHat,
  Flame,
  Radio,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LiveTimer } from '../../components/ui/LiveTimer';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { apiFetch } from '../../lib/api';
import { useRestaurantRealtime } from '../../lib/realtime';
import { useToast } from '../../lib/toast';

interface KdsOrder {
  id: string;
  order_number: string;
  order_type: 'DINE_IN' | 'TAKEAWAY';
  status: OrderStatus;
  table_number: string | null;
  customer_name: string | null;
  special_instructions: string | null;
  priority: boolean;
  created_at: string;
  items: Array<{
    id: string;
    item_name_snapshot: string;
    variant_name_snapshot: string | null;
    quantity: number;
    addons_snapshot: Array<{ name: string }>;
    special_instructions: string | null;
  }>;
}

function playNewOrderBeep() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // ignore audio block
  }
}

export function KitchenDisplayPage() {
  const { restaurantId = '' } = useParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [muted, setMuted] = useState(false);
  const [filter, setFilter] = useState<'ACTIVE' | 'NEW' | 'ACCEPTED' | 'PREPARING' | 'READY'>('ACTIVE');

  const onEvent = useCallback(
    (type: string) => {
      if (type === 'ORDER_CREATED' && !muted) {
        playNewOrderBeep();
      }
    },
    [muted]
  );

  const { connected } = useRestaurantRealtime(restaurantId, onEvent);

  const ordersQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'kds-orders'],
    queryFn: () => apiFetch<{ orders: KdsOrder[] }>(`/restaurants/${restaurantId}/orders`),
    enabled: Boolean(restaurantId),
    refetchInterval: 8000,
  });

  const statusMutation = useMutation({
    mutationFn: ({
      orderId,
      status,
      priority,
    }: {
      orderId: string;
      status: OrderStatus;
      priority?: boolean;
    }) =>
      apiFetch(`/restaurants/${restaurantId}/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, priority }),
      }),
    onSuccess: (_d, vars) => {
      pushToast({ title: `Ticket moved to ${vars.status}`, variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const kdsOrders = useMemo(() => {
    const all = ordersQuery.data?.orders ?? [];
    const activeKitchenStatuses: OrderStatus[] = ['NEW', 'ACCEPTED', 'PREPARING', 'READY'];
    return all.filter((o) => {
      if (filter === 'ACTIVE') return activeKitchenStatuses.includes(o.status);
      return o.status === filter;
    });
  }, [ordersQuery.data?.orders, filter]);

  return (
    <div className="min-h-[100dvh] bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900/95 px-4 py-3.5 backdrop-blur sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to={`/admin/${restaurantId}`}
              className="rounded-xl border border-slate-700 p-2 text-slate-300 hover:bg-slate-800"
              aria-label="Back to Admin"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <ChefHat className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">Kitchen Display System (KDS)</h1>
              <p className="flex items-center gap-2 text-xs text-slate-400">
                <Radio className={`h-3.5 w-3.5 ${connected ? 'text-emerald-400' : 'text-amber-400'}`} />
                {connected ? 'Live Realtime Stream' : 'Syncing...'} &bull; {kdsOrders.length} tickets
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['ACTIVE', 'NEW', 'ACCEPTED', 'PREPARING', 'READY'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
                  filter === tab
                    ? 'bg-indigo-600 text-white'
                    : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {tab}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              {muted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4 text-emerald-400" />}
              {muted ? 'Muted' : 'Sound On'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {kdsOrders.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-800 bg-slate-900/50 py-20 text-center">
            <ChefHat className="mx-auto h-10 w-10 text-slate-600" />
            <p className="mt-3 text-lg font-bold text-slate-300">Kitchen Queue Clear</p>
            <p className="mt-1 text-sm text-slate-500">
              Incoming QR and POS orders appear here automatically.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {kdsOrders.map((order) => {
              const ageMins = Math.floor(
                (Date.now() - Date.parse(order.created_at)) / 60000
              );
              const isDelayed = ageMins >= 15 && order.status !== 'READY';

              return (
                <article
                  key={order.id}
                  className={`flex flex-col justify-between rounded-2xl border p-5 ${
                    isDelayed
                      ? 'border-red-500/70 bg-red-950/30'
                      : order.priority
                      ? 'border-amber-500/70 bg-slate-900'
                      : 'border-slate-800 bg-slate-900'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-lg font-extrabold text-white">
                            {order.order_number}
                          </span>
                          {order.priority && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                              <Flame className="h-3 w-3" /> RUSH
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-sm font-semibold text-amber-400">
                          {order.order_type === 'DINE_IN'
                            ? `Table ${order.table_number || '—'}`
                            : `TAKEAWAY • ${order.customer_name || 'Guest'}`}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1.5">
                        <StatusBadge status={order.status} />
                        <LiveTimer startedAt={order.created_at} warningMinutes={12} overdueMinutes={20} />
                      </div>
                    </div>

                    {isDelayed && (
                      <div className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-red-500/20 px-2.5 py-1 text-xs font-semibold text-red-300">
                        <AlertTriangle className="h-3.5 w-3.5" /> Delayed ({ageMins}m elapsed)
                      </div>
                    )}

                    <ul className="mt-4 space-y-2.5">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="rounded-xl bg-slate-800/70 px-3 py-2 text-sm"
                        >
                          <div className="flex items-start justify-between gap-2 font-semibold text-white">
                            <span>
                              <span className="mr-2 inline-block rounded bg-indigo-600 px-2 py-0.5 text-xs font-bold">
                                {item.quantity}&times;
                              </span>
                              {item.item_name_snapshot}
                            </span>
                          </div>
                          {item.variant_name_snapshot && (
                            <p className="mt-0.5 text-xs text-slate-300">
                              Portion: {item.variant_name_snapshot}
                            </p>
                          )}
                          {Array.isArray(item.addons_snapshot) && item.addons_snapshot.length > 0 && (
                            <p className="mt-0.5 text-xs text-amber-300">
                              + {item.addons_snapshot.map((a) => a.name).join(', ')}
                            </p>
                          )}
                          {item.special_instructions && (
                            <p className="mt-1 text-xs font-medium text-rose-300">
                              Note: {item.special_instructions}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>

                    {order.special_instructions && (
                      <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                        Order Note: {order.special_instructions}
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-800 pt-3">
                    {order.status === 'NEW' && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            statusMutation.mutate({ orderId: order.id, status: 'ACCEPTED' })
                          }
                          className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
                        >
                          Accept Order
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            statusMutation.mutate({ orderId: order.id, status: 'REJECTED' })
                          }
                          className="rounded-xl border border-red-500/50 px-3 py-2.5 text-xs font-bold text-red-300 hover:bg-red-950"
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {order.status === 'ACCEPTED' && (
                      <button
                        type="button"
                        onClick={() =>
                          statusMutation.mutate({
                            orderId: order.id,
                            status: 'PREPARING',
                            priority: !order.priority ? undefined : order.priority,
                          })
                        }
                        className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white hover:bg-indigo-500"
                      >
                        Start Preparing
                      </button>
                    )}
                    {order.status === 'PREPARING' && (
                      <button
                        type="button"
                        onClick={() =>
                          statusMutation.mutate({ orderId: order.id, status: 'READY' })
                        }
                        className="flex-1 rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                      >
                        Mark Ready for Pickup
                      </button>
                    )}
                    {order.status === 'READY' && (
                      <div className="w-full rounded-xl bg-emerald-950 py-2 text-center text-xs font-bold text-emerald-300">
                        Ready for Waiter / Counter
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
