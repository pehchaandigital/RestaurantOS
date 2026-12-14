import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR, VALID_ORDER_TRANSITIONS, type OrderStatus } from '@pehchaan/shared';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { LiveTimer } from '../../components/ui/LiveTimer';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { apiFetch } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { formatDateTime } from '../../lib/utils';

interface OrderRow {
  id: string;
  order_number: string;
  order_type: 'DINE_IN' | 'TAKEAWAY';
  status: OrderStatus;
  table_number: string | null;
  customer_name: string | null;
  grand_total: number;
  payment_status: string;
  occupancy_started_at: string | null;
  created_at: string;
  items: Array<{ id: string; item_name_snapshot: string; quantity: number; line_total: number }>;
}

export function OrdersMonitorPage() {
  const { restaurantId = '' } = useParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const ordersQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'orders', statusFilter],
    queryFn: () => {
      const qs = statusFilter !== 'ALL' ? `?status=${statusFilter}` : '';
      return apiFetch<{ orders: OrderRow[] }>(`/restaurants/${restaurantId}/orders${qs}`);
    },
    enabled: Boolean(restaurantId),
    refetchInterval: 10000,
  });

  const transitionMutation = useMutation({
    mutationFn: ({ orderId, status }: { orderId: string; status: OrderStatus }) =>
      apiFetch(`/restaurants/${restaurantId}/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: (_d, vars) => {
      pushToast({ title: `Order updated to ${vars.status}`, variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const statuses = ['ALL', 'NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'COMPLETED', 'CANCELLED'];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-stone-900">Live Orders Monitor</h1>
        <p className="text-sm text-stone-500">
          Real-time order pipeline synchronized with Customer Menu, KDS, Waiters, and POS.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {statuses.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold ${
              statusFilter === s
                ? 'bg-stone-900 text-white'
                : 'border border-stone-200 bg-white text-stone-700'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {ordersQuery.data?.orders.map((order) => {
          const nextStatuses = VALID_ORDER_TRANSITIONS[order.status] ?? [];
          return (
            <article
              key={order.id}
              className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-base font-extrabold text-stone-900">
                      {order.order_number}
                    </h2>
                    <StatusBadge status={order.status} />
                    <StatusBadge status={order.payment_status} />
                    {order.occupancy_started_at && (
                      <LiveTimer startedAt={order.occupancy_started_at} />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    {order.order_type === 'DINE_IN'
                      ? `Table ${order.table_number || '—'}`
                      : `Takeaway • ${order.customer_name || 'Guest'}`}{' '}
                    &bull; {formatDateTime(order.created_at)}
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-lg font-extrabold text-stone-900">
                    {formatINR(Number(order.grand_total))}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2 text-xs text-stone-700">
                {order.items.map((item) => (
                  <span key={item.id} className="rounded-lg bg-stone-100 px-2.5 py-1 font-medium">
                    {item.quantity}&times; {item.item_name_snapshot}
                  </span>
                ))}
              </div>

              {nextStatuses.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-stone-100 pt-3">
                  {nextStatuses.map((next) => (
                    <button
                      key={next}
                      type="button"
                      onClick={() => transitionMutation.mutate({ orderId: order.id, status: next })}
                      className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                        next === 'REJECTED' || next === 'CANCELLED'
                          ? 'border border-red-200 bg-red-50 text-red-700'
                          : 'bg-stone-900 text-white hover:bg-stone-800'
                      }`}
                    >
                      Mark {next}
                    </button>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
