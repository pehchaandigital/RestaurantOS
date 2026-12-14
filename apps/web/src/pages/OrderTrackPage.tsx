import { useQuery } from '@tanstack/react-query';
import { formatINR } from '@pehchaan/shared';
import { ArrowLeft, CheckCircle2, Clock, Radio } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { StatusBadge } from '../components/ui/StatusBadge';
import { apiFetch } from '../lib/api';
import { useOrderRealtime } from '../lib/realtime';

const STEPS = ['NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'COMPLETED'] as const;

export function OrderTrackPage({ defaultSlug }: { defaultSlug?: string }) {
  const params = useParams();
  const slug = params.slug || defaultSlug || 'the-urban-fork';
  const orderId = params.orderId || '';
  const { connected } = useOrderRealtime(orderId);
  const backPath = defaultSlug ? '/menu' : `/r/${slug}`;

  const query = useQuery({
    queryKey: ['public-order', orderId],
    queryFn: () =>
      apiFetch<{
        order: {
          id: string;
          order_number: string;
          order_type: string;
          status: string;
          table_number: string | null;
          restaurant_name: string;
          subtotal: number;
          discount_amount: number;
          tax_amount: number;
          service_charge_amount: number;
          grand_total: number;
          payment_status: string;
          created_at: string;
          items: Array<{
            id: string;
            item_name_snapshot: string;
            variant_name_snapshot: string | null;
            quantity: number;
            line_total: number;
          }>;
        };
      }>(`/public/orders/${orderId}`, { skipAuth: true }),
    enabled: Boolean(orderId),
    refetchInterval: 10000,
  });

  const order = query.data?.order;
  const activeIdx = order ? STEPS.indexOf(order.status as (typeof STEPS)[number]) : -1;
  const tableNumQuery =
    order?.order_type === 'DINE_IN' && order.table_number
      ? `?table=${encodeURIComponent(order.table_number.replace(/^T/i, ''))}`
      : '';
  const menuBackUrl = `${backPath}${tableNumQuery}`;

  return (
    <div className="min-h-[100dvh] bg-stone-50 px-4 py-8">
      <div className="mx-auto max-w-xl">
        <Link
          to={menuBackUrl}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Menu
        </Link>

        {query.isLoading && (
          <div className="mt-6 h-64 animate-pulse rounded-3xl bg-stone-200" />
        )}

        {order && (
          <main className="mt-5 rounded-3xl border border-stone-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                  {order.restaurant_name}
                </p>
                <h1 className="mt-1 text-2xl font-extrabold text-stone-900">
                  Order {order.order_number}
                </h1>
                <p className="text-xs text-stone-500">
                  {order.order_type === 'DINE_IN' && order.table_number
                    ? `Table ${order.table_number}`
                    : 'Takeaway'}{' '}
                  &bull; Payment: {order.payment_status}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <StatusBadge status={order.status} />
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                  <Radio className="h-3 w-3" /> {connected ? 'Live Sync Active' : 'Polling Sync'}
                </span>
              </div>
            </div>

            {/* Progress Stepper */}
            {activeIdx >= 0 ? (
              <div className="mt-6 space-y-2.5">
                {STEPS.map((step, idx) => {
                  const done = idx <= activeIdx;
                  return (
                    <div key={step} className="flex items-center gap-3">
                      <div
                        className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs font-bold ${
                          done
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-stone-300 bg-white text-stone-400'
                        }`}
                      >
                        {done ? <CheckCircle2 className="h-4 w-4" /> : <Clock className="h-3.5 w-3.5" />}
                      </div>
                      <span
                        className={`text-sm ${
                          done ? 'font-semibold text-stone-900' : 'text-stone-400'
                        }`}
                      >
                        {step}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mt-6 rounded-xl bg-red-50 p-4 text-sm font-medium text-red-800">
                This order was {order.status.toLowerCase()}.
              </div>
            )}

            {/* Items */}
            <div className="mt-6 border-t border-stone-100 pt-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-stone-500">
                Ordered Items
              </h2>
              <ul className="mt-2.5 space-y-2 text-sm">
                {order.items.map((item) => (
                  <li key={item.id} className="flex justify-between">
                    <span>
                      {item.quantity}&times; {item.item_name_snapshot}
                      {item.variant_name_snapshot ? ` (${item.variant_name_snapshot})` : ''}
                    </span>
                    <span className="font-semibold">{formatINR(Number(item.line_total))}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-4 space-y-1 border-t border-stone-100 pt-3 text-sm">
                <div className="flex justify-between text-stone-500">
                  <span>Subtotal</span>
                  <span>{formatINR(Number(order.subtotal))}</span>
                </div>
                <div className="flex justify-between text-stone-500">
                  <span>Taxes &amp; Charges</span>
                  <span>
                    {formatINR(Number(order.tax_amount) + Number(order.service_charge_amount))}
                  </span>
                </div>
                <div className="flex justify-between text-base font-extrabold text-stone-900">
                  <span>Total</span>
                  <span>{formatINR(Number(order.grand_total))}</span>
                </div>
              </div>
            </div>
          </main>
        )}
      </div>
    </div>
  );
}
