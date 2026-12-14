import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { calculateOrderTotals, formatINR } from '@pehchaan/shared';
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LiveTimer } from '../../components/ui/LiveTimer';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { apiFetch } from '../../lib/api';
import { useRestaurantRealtime } from '../../lib/realtime';
import { useToast } from '../../lib/toast';
import { createIdempotencyKey, formatDateTime } from '../../lib/utils';

interface PosMenuItem {
  id: string;
  category_id: string;
  name: string;
  base_price: number;
  is_available: boolean;
}

interface PosCartLine {
  item: PosMenuItem;
  quantity: number;
}

export function PosCashierPage() {
  const { restaurantId = '' } = useParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  useRestaurantRealtime(restaurantId);

  const [tab, setTab] = useState<'register' | 'bills' | 'summary'>('register');
  const [search, setSearch] = useState('');
  const [catId, setCatId] = useState('ALL');
  const [cart, setCart] = useState<PosCartLine[]>([]);
  const [orderType, setOrderType] = useState<'DINE_IN' | 'TAKEAWAY'>('DINE_IN');
  const [tableId, setTableId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);

  const [payModalOrder, setPayModalOrder] = useState<{
    id: string;
    order_number: string;
    grand_total: number;
  } | null>(null);
  const [payModalTable, setPayModalTable] = useState<{
    tableId: string;
    tableNumber: string;
    orderNumbers: string[];
    orderCount: number;
    grandTotal: number;
  } | null>(null);
  const [payMethod, setPayMethod] = useState<'CASH' | 'UPI_MANUAL' | 'CARD_OFFLINE' | 'OTHER_OFFLINE'>('CASH');
  const [payRef, setPayRef] = useState('');
  const [markVerified, setMarkVerified] = useState(true);

  const [receiptOrderId, setReceiptOrderId] = useState<string | null>(null);
  const [consolidatedReceiptTarget, setConsolidatedReceiptTarget] = useState<{
    tableId: string;
    billNumber?: string | null;
  } | null>(null);

  const dashQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'dashboard'],
    queryFn: () =>
      apiFetch<{
        restaurant: { name: string; address: string; phone: string; gstin: string | null };
        settings: {
          tax_enabled: boolean;
          tax_label: string;
          tax_rate_percent: number;
          service_charge_enabled: boolean;
          service_charge_percent: number;
          allow_upi_manual: boolean;
          allow_other_offline_payments: boolean;
        };
      }>(`/restaurants/${restaurantId}/dashboard`),
    enabled: Boolean(restaurantId),
  });

  const menuQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'menu'],
    queryFn: () =>
      apiFetch<{
        categories: Array<{ id: string; name: string }>;
        items: PosMenuItem[];
      }>(`/restaurants/${restaurantId}/menu`),
    enabled: Boolean(restaurantId),
  });

  const tablesQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'tables'],
    queryFn: () =>
      apiFetch<{ tables: Array<{ id: string; table_number: string; status: string }> }>(
        `/restaurants/${restaurantId}/tables`
      ),
    enabled: Boolean(restaurantId),
    refetchInterval: 10000,
  });

  const ordersQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'pos-orders'],
    queryFn: () =>
      apiFetch<{
        orders: Array<{
          id: string;
          order_number: string;
          order_type: string;
          status: string;
          table_id: string | null;
          table_number: string | null;
          occupancy_started_at?: string | null;
          customer_name: string | null;
          grand_total: number;
          payment_status: string;
          payment_method: string | null;
          created_at: string;
          payments: Array<{ id: string; payment_status: string; payment_method: string; bill_number: string }>;
        }>;
      }>(`/restaurants/${restaurantId}/orders`),
    enabled: Boolean(restaurantId),
    refetchInterval: 10000,
  });

  const summaryQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'pos-summary'],
    queryFn: () =>
      apiFetch<{
        date: string;
        breakdown: Array<{
          payment_method: string;
          payment_status: string;
          count: number;
          total: number;
        }>;
        payments: Array<{
          id: string;
          bill_number: string;
          order_number: string;
          amount: number;
          payment_method: string;
          payment_status: string;
          created_at: string;
        }>;
      }>(`/restaurants/${restaurantId}/pos/daily-summary`),
    enabled: Boolean(restaurantId) && tab === 'summary',
  });

  const receiptQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'receipt', receiptOrderId],
    queryFn: () =>
      apiFetch<{
        receipt: {
          restaurant: {
            name: string;
            address: string;
            city: string;
            phone: string;
            gstin: string | null;
            logo_url: string | null;
          };
          order: {
            order_number: string;
            order_type: string;
            table_number: string | null;
            customer_name: string | null;
            subtotal: number;
            discount_amount: number;
            tax_amount: number;
            service_charge_amount: number;
            grand_total: number;
            payment_method: string | null;
            payment_status: string;
            created_at: string;
            items: Array<{
              id: string;
              item_name_snapshot: string;
              quantity: number;
              unit_price_snapshot: number;
              line_total: number;
            }>;
            payments: Array<{ bill_number: string }>;
          };
        };
      }>(`/restaurants/${restaurantId}/pos/orders/${receiptOrderId}/receipt`),
    enabled: Boolean(receiptOrderId),
  });

  const consolidatedBillQuery = useQuery({
    queryKey: [
      'restaurant',
      restaurantId,
      'table-bill',
      consolidatedReceiptTarget?.tableId,
      consolidatedReceiptTarget?.billNumber,
    ],
    queryFn: () =>
      apiFetch<{
        consolidatedBill: {
          restaurant: {
            name: string;
            address: string;
            city?: string;
            phone: string;
            gstin: string | null;
            logo_url: string | null;
          };
          table: { id: string; table_number: string };
          billNumber: string | null;
          sessionStartedAt: string | null;
          orders: Array<{
            id: string;
            order_number: string;
            status: string;
            payment_status: string;
            payment_method: string | null;
            grand_total: number;
            created_at: string;
          }>;
          items: Array<{
            id: string;
            item_name_snapshot: string;
            variant_name_snapshot?: string | null;
            quantity: number;
            unit_price_snapshot: number;
            line_total: number;
          }>;
          totals: {
            subtotal: number;
            discountAmount: number;
            taxAmount: number;
            serviceChargeAmount: number;
            grandTotal: number;
          };
          generatedAt: string;
        };
      }>(
        `/restaurants/${restaurantId}/pos/tables/${consolidatedReceiptTarget!.tableId}/bill${
          consolidatedReceiptTarget?.billNumber
            ? `?billNumber=${encodeURIComponent(consolidatedReceiptTarget.billNumber)}`
            : ''
        }`
      ),
    enabled: Boolean(consolidatedReceiptTarget?.tableId),
  });

  const settings = dashQuery.data?.settings;
  const totals = useMemo(
    () =>
      calculateOrderTotals({
        lines: cart.map((c) => ({
          unitPrice: Number(c.item.base_price),
          quantity: c.quantity,
          addonsTotalPerUnit: 0,
        })),
        discountAmount: Number(discountAmount || 0),
        taxEnabled: settings?.tax_enabled ?? true,
        taxRatePercent: Number(settings?.tax_rate_percent ?? 5),
        serviceChargeEnabled:
          orderType === 'DINE_IN' && Boolean(settings?.service_charge_enabled),
        serviceChargePercent: Number(settings?.service_charge_percent ?? 0),
      }),
    [cart, discountAmount, settings, orderType]
  );

  const createOrderMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ order: { id: string; order_number: string; grand_total: number } }>(
        `/restaurants/${restaurantId}/orders`,
        {
          method: 'POST',
          body: JSON.stringify({
            orderType,
            tableId: orderType === 'DINE_IN' ? tableId || tablesQuery.data?.tables[0]?.id : null,
            idempotencyKey: createIdempotencyKey('pos'),
            customerName: customerName.trim() || undefined,
            customerPhone: customerPhone.trim() || undefined,
            discountAmount: Number(discountAmount || 0),
            discountReason: discountAmount > 0 ? 'POS Authorized Discount' : undefined,
            autoAccept: true,
            items: cart.map((c) => ({
              menuItemId: c.item.id,
              quantity: c.quantity,
              addonIds: [],
            })),
          }),
        }
      ),
    onSuccess: (res) => {
      pushToast({ title: `POS Order ${res.order.order_number} created`, variant: 'success' });
      setCart([]);
      setDiscountAmount(0);
      setPayModalOrder({
        id: res.order.id,
        order_number: res.order.order_number,
        grand_total: Number(res.order.grand_total),
      });
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const recordPaymentMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ tableMovedToCleaning?: boolean }>(`/restaurants/${restaurantId}/pos/payments`, {
        method: 'POST',
        body: JSON.stringify({
          orderId: payModalOrder!.id,
          paymentMethod: payMethod,
          amount: Number(payModalOrder!.grand_total),
          markVerified,
          referenceCode: payRef.trim() || undefined,
        }),
      }),
    onSuccess: (res) => {
      pushToast({
        title: res.tableMovedToCleaning
          ? 'Payment recorded — Table moved to Cleaning & Waiter notified'
          : 'Payment recorded successfully',
        variant: 'success',
      });
      const oid = payModalOrder!.id;
      setPayModalOrder(null);
      setPayRef('');
      setReceiptOrderId(oid);
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const verifyPaymentMutation = useMutation({
    mutationFn: (paymentId: string) =>
      apiFetch<{ tableMovedToCleaning?: boolean }>(
        `/restaurants/${restaurantId}/pos/payments/${paymentId}/verify`,
        {
          method: 'POST',
        }
      ),
    onSuccess: (res) => {
      pushToast({
        title: res.tableMovedToCleaning
          ? 'Payment verified — Table moved to Cleaning & Waiter notified'
          : 'Payment verified',
        variant: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
    },
  });

  const recordTablePaymentMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        billNumber: string;
        totalPaid: number;
        settledOrderCount: number;
        settledOrderIds: string[];
        tableId: string;
        tableMovedToCleaning?: boolean;
      }>(`/restaurants/${restaurantId}/pos/tables/${payModalTable!.tableId}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod: payMethod,
          markVerified,
          referenceCode: payRef.trim() || undefined,
        }),
      }),
    onSuccess: (res) => {
      pushToast({
        title: res.tableMovedToCleaning
          ? `Settled ${res.settledOrderCount} order(s) under ${res.billNumber} • Table moved to Cleaning & Waiter notified`
          : `Settled ${res.settledOrderCount} order(s) under ${res.billNumber}`,
        variant: 'success',
      });
      const settledTableId = payModalTable!.tableId;
      setPayModalTable(null);
      setPayRef('');
      setConsolidatedReceiptTarget({ tableId: settledTableId, billNumber: res.billNumber });
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const activeTableBills = useMemo(() => {
    const groups = new Map<
      string,
      {
        tableId: string;
        tableNumber: string;
        startedAt: string | null;
        orders: NonNullable<typeof ordersQuery.data>['orders'];
        totalAmount: number;
      }
    >();
    for (const o of ordersQuery.data?.orders ?? []) {
      if (
        o.order_type !== 'DINE_IN' ||
        !o.table_id ||
        o.status === 'CANCELLED' ||
        o.status === 'REJECTED' ||
        o.payment_status !== 'PENDING'
      ) {
        continue;
      }
      const existing = groups.get(o.table_id);
      if (existing) {
        existing.orders.push(o);
        existing.totalAmount += Number(o.grand_total);
        if (!existing.startedAt && o.occupancy_started_at) {
          existing.startedAt = o.occupancy_started_at;
        }
      } else {
        groups.set(o.table_id, {
          tableId: o.table_id,
          tableNumber: o.table_number || '—',
          startedAt: o.occupancy_started_at || o.created_at,
          orders: [o],
          totalAmount: Number(o.grand_total),
        });
      }
    }
    return Array.from(groups.values()).sort((a, b) =>
      a.tableNumber.localeCompare(b.tableNumber, undefined, { numeric: true })
    );
  }, [ordersQuery.data?.orders]);

  const visibleMenu = useMemo(() => {
    const items = menuQuery.data?.items ?? [];
    return items.filter((i) => {
      if (!i.is_available) return false;
      if (catId !== 'ALL' && i.category_id !== catId) return false;
      if (search.trim() && !i.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [menuQuery.data?.items, catId, search]);

  const addToCart = (item: PosMenuItem) => {
    setCart((prev) => {
      const idx = prev.findIndex((p) => p.item.id === item.id);
      if (idx >= 0) {
        return prev.map((p, i) => (i === idx ? { ...p, quantity: p.quantity + 1 } : p));
      }
      return [...prev, { item, quantity: 1 }];
    });
  };

  return (
    <div className="min-h-[100dvh] bg-stone-100 text-stone-900">
      <header className="no-print border-b border-stone-200 bg-white px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to={`/admin/${restaurantId}`}
              className="rounded-xl border border-stone-200 p-2 hover:bg-stone-100"
              aria-label="Back to Admin"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="flex items-center gap-2 text-lg font-extrabold">
                <CreditCard className="h-5 w-5 text-emerald-600" /> Cashier &amp; POS Register
              </h1>
              <p className="text-xs text-stone-500">
                {dashQuery.data?.restaurant.name} &bull; Cash &amp; Staff-Verified Manual UPI/Offline Billing
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            {(
              [
                ['register', 'New Order POS'],
                ['bills', 'Open Bills & Receipts'],
                ['summary', 'Daily Cash Summary'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
                  tab === k ? 'bg-stone-900 text-white' : 'border border-stone-300 bg-white text-stone-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="no-print mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {tab === 'register' && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Menu Picker */}
            <div className="space-y-4 lg:col-span-7">
              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                  <input
                    type="search"
                    placeholder="Search items..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm"
                  />
                </div>
                <select
                  value={catId}
                  onChange={(e) => setCatId(e.target.value)}
                  className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="ALL">All Categories</option>
                  {menuQuery.data?.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                {visibleMenu.map((item) => {
                  const qtyInCart = cart.find((c) => c.item.id === item.id)?.quantity ?? 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => addToCart(item)}
                      className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-3.5 text-left transition hover:border-amber-500 hover:shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-stone-900">{item.name}</p>
                        {qtyInCart > 0 && (
                          <span className="shrink-0 rounded-full bg-amber-600 px-2 py-0.5 text-[11px] font-bold text-white">
                            &times;{qtyInCart}
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-sm font-bold text-amber-700">
                        {formatINR(Number(item.base_price))}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* POS Bill Panel */}
            <div className="rounded-2xl border border-stone-200 bg-white p-5 lg:col-span-5">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setOrderType('DINE_IN')}
                  className={`flex-1 rounded-xl border py-2 text-xs font-bold ${
                    orderType === 'DINE_IN'
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300'
                  }`}
                >
                  Dine-In
                </button>
                <button
                  type="button"
                  onClick={() => setOrderType('TAKEAWAY')}
                  className={`flex-1 rounded-xl border py-2 text-xs font-bold ${
                    orderType === 'TAKEAWAY'
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300'
                  }`}
                >
                  Takeaway
                </button>
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {orderType === 'DINE_IN' && (
                  <select
                    value={tableId || tablesQuery.data?.tables[0]?.id || ''}
                    onChange={(e) => setTableId(e.target.value)}
                    className="sm:col-span-2 rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  >
                    {tablesQuery.data?.tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        Table {t.table_number} ({t.status})
                      </option>
                    ))}
                  </select>
                )}
                <input
                  placeholder={orderType === 'TAKEAWAY' ? 'Customer Name (Required)' : 'Customer Name'}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
                <input
                  placeholder={orderType === 'TAKEAWAY' ? 'Phone (Required)' : 'Phone'}
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="mt-4 max-h-60 divide-y divide-stone-100 overflow-y-auto border-y border-stone-200 py-2">
                {cart.length === 0 ? (
                  <p className="py-6 text-center text-xs text-stone-400">
                    Tap dishes on the left to add them to the bill.
                  </p>
                ) : (
                  cart.map((c) => (
                    <div key={c.item.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate font-medium">{c.item.name}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev
                                .map((p) =>
                                  p.item.id === c.item.id
                                    ? { ...p, quantity: p.quantity - 1 }
                                    : p
                                )
                                .filter((p) => p.quantity > 0)
                            )
                          }
                          className="rounded border p-1"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center font-bold">{c.quantity}</span>
                        <button
                          type="button"
                          onClick={() => addToCart(c.item)}
                          className="rounded border p-1"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) => prev.filter((p) => p.item.id !== c.item.id))
                          }
                          className="ml-1 text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="mt-3 flex items-center justify-between text-xs">
                <label className="font-medium text-stone-600">Discount (INR)</label>
                <input
                  type="number"
                  min={0}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(Number(e.target.value))}
                  className="w-28 rounded-lg border border-stone-300 px-2.5 py-1 text-right text-sm"
                />
              </div>

              <div className="mt-4 space-y-1 text-sm">
                <div className="flex justify-between text-stone-500">
                  <span>Subtotal</span>
                  <span>{formatINR(totals.subtotal)}</span>
                </div>
                <div className="flex justify-between text-stone-500">
                  <span>Taxes &amp; Charges</span>
                  <span>{formatINR(totals.taxAmount + totals.serviceChargeAmount)}</span>
                </div>
                <div className="flex justify-between border-t border-stone-200 pt-2 text-lg font-extrabold">
                  <span>Grand Total</span>
                  <span>{formatINR(totals.grandTotal)}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={cart.length === 0 || createOrderMutation.isPending}
                onClick={() => createOrderMutation.mutate()}
                className="mt-4 w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Create Order &amp; Proceed to Payment
              </button>
            </div>
          </div>
        )}

        {tab === 'bills' && (
          <div className="space-y-6">
            {activeTableBills.length > 0 && (
              <section className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-stone-900">
                      Active Table Bills (Consolidated)
                    </h2>
                    <p className="text-xs text-stone-600">
                      Combine all orders placed during a table&apos;s session into one receipt and settle with one payment.
                    </p>
                  </div>
                </div>
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {activeTableBills.map((group) => (
                    <div
                      key={group.tableId}
                      className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-base font-extrabold text-stone-900">
                            Table {group.tableNumber}
                          </span>
                          <LiveTimer startedAt={group.startedAt} />
                        </div>
                        <p className="mt-2 text-xs text-stone-500">
                          {group.orders.length} order{group.orders.length > 1 ? 's' : ''}:{' '}
                          {group.orders.map((o) => o.order_number).join(', ')}
                        </p>
                        <p className="mt-3 text-xl font-extrabold text-stone-900">
                          {formatINR(group.totalAmount)}
                        </p>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setConsolidatedReceiptTarget({ tableId: group.tableId })}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-800 hover:bg-stone-50"
                        >
                          <Receipt className="h-3.5 w-3.5" /> Combined Bill
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPayModalTable({
                              tableId: group.tableId,
                              tableNumber: group.tableNumber,
                              orderNumbers: group.orders.map((o) => o.order_number),
                              orderCount: group.orders.length,
                              grandTotal: group.totalAmount,
                            })
                          }
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          Settle Table Bill
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <div className="rounded-2xl border border-stone-200 bg-white">
              <div className="table-wrapper">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500">
                    <tr>
                      <th scope="col" className="px-5 py-3">Order</th>
                      <th scope="col" className="px-4 py-3">Table / Guest</th>
                      <th scope="col" className="px-4 py-3">Total</th>
                      <th scope="col" className="px-4 py-3">Payment</th>
                      <th scope="col" className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {ordersQuery.data?.orders.map((o) => {
                      const latestPay = o.payments?.[0];
                      return (
                        <tr key={o.id}>
                          <td className="px-5 py-3.5">
                            <p className="font-bold">{o.order_number}</p>
                            <p className="text-xs text-stone-400">{formatDateTime(o.created_at)}</p>
                          </td>
                          <td className="px-4 py-3.5">
                            {o.order_type === 'DINE_IN'
                              ? `Table ${o.table_number || '—'}`
                              : `Takeaway • ${o.customer_name || 'Guest'}`}
                          </td>
                          <td className="px-4 py-3.5 font-bold">{formatINR(Number(o.grand_total))}</td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2">
                              <StatusBadge status={o.payment_status} />
                              {o.payment_method && (
                                <span className="text-xs text-stone-500">{o.payment_method}</span>
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-2">
                              {o.payment_status === 'PENDING' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPayModalOrder({
                                      id: o.id,
                                      order_number: o.order_number,
                                      grand_total: Number(o.grand_total),
                                    })
                                  }
                                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                                >
                                  Record Payment
                                </button>
                              )}
                              {o.payment_status === 'RECORDED' && latestPay && (
                                <button
                                  type="button"
                                  onClick={() => verifyPaymentMutation.mutate(latestPay.id)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Verify Payment
                                </button>
                              )}
                              {o.order_type === 'DINE_IN' && o.table_id && latestPay?.bill_number && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConsolidatedReceiptTarget({
                                      tableId: o.table_id!,
                                      billNumber: latestPay.bill_number,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-semibold"
                                >
                                  <Receipt className="h-3.5 w-3.5" /> Table Bill
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setReceiptOrderId(o.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold"
                              >
                                <Receipt className="h-3.5 w-3.5" /> Receipt
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'summary' && summaryQuery.data && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              {summaryQuery.data.breakdown.map((b, idx) => (
                <div key={idx} className="rounded-2xl border border-stone-200 bg-white p-5">
                  <p className="text-xs font-bold uppercase text-stone-500">
                    {b.payment_method} &bull; {b.payment_status}
                  </p>
                  <p className="mt-2 text-2xl font-extrabold">{formatINR(Number(b.total))}</p>
                  <p className="text-xs text-stone-500">{b.count} transaction(s)</p>
                </div>
              ))}
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <h2 className="text-base font-bold">Today&apos;s Recorded Payments ({summaryQuery.data.date})</h2>
              <div className="mt-3 divide-y divide-stone-100 text-sm">
                {summaryQuery.data.payments.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between py-2.5">
                    <span>
                      <strong>{p.bill_number}</strong> &bull; {p.order_number} &bull; {p.payment_method}
                    </span>
                    <div className="flex items-center gap-3">
                      <StatusBadge status={p.payment_status} />
                      <span className="font-bold">{formatINR(Number(p.amount))}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Record Manual Payment Modal */}
      <ModalDialog
        open={Boolean(payModalOrder)}
        onClose={() => setPayModalOrder(null)}
        title={`Record Manual Payment — ${payModalOrder?.order_number ?? ''}`}
        subtitle="Once all orders on a table are verified paid, the table moves to Cleaning and notifies the Waiter App."
      >
        {payModalOrder && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              recordPaymentMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="rounded-xl bg-stone-100 p-4 text-center">
              <p className="text-xs uppercase text-stone-500">Amount Due</p>
              <p className="text-2xl font-extrabold">{formatINR(payModalOrder.grand_total)}</p>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600">Payment Method</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              >
                <option value="CASH">Cash</option>
                {settings?.allow_upi_manual && (
                  <option value="UPI_MANUAL">UPI (Staff Manually Verified)</option>
                )}
                {settings?.allow_other_offline_payments && (
                  <>
                    <option value="CARD_OFFLINE">Offline Card Machine</option>
                    <option value="OTHER_OFFLINE">Other Offline Method</option>
                  </>
                )}
              </select>
            </div>

            <input
              placeholder="Reference / UTR / Receipt Note (optional)"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={markVerified}
                onChange={(e) => setMarkVerified(e.target.checked)}
              />
              Cashier independently verified receipt of funds
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayModalOrder(null)}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={recordPaymentMutation.isPending}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white"
              >
                Confirm &amp; Generate Receipt
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Printable GST Receipt Dialog */}
      <ModalDialog
        open={Boolean(receiptOrderId)}
        onClose={() => setReceiptOrderId(null)}
        title="Tax Invoice &amp; Receipt"
      >
        {receiptQuery.data?.receipt && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 font-mono text-xs">
              <div className="border-b border-dashed border-stone-300 pb-3 text-center">
                <h2 className="text-base font-bold">{receiptQuery.data.receipt.restaurant.name}</h2>
                <p>{receiptQuery.data.receipt.restaurant.address}</p>
                <p>{receiptQuery.data.receipt.restaurant.phone}</p>
                {receiptQuery.data.receipt.restaurant.gstin && (
                  <p className="mt-1 font-bold">
                    GSTIN: {receiptQuery.data.receipt.restaurant.gstin}
                  </p>
                )}
              </div>

              <div className="my-3 space-y-1 border-b border-dashed border-stone-300 pb-3">
                <p>
                  Bill No:{' '}
                  {receiptQuery.data.receipt.order.payments?.[0]?.bill_number || 'PENDING'}
                </p>
                <p>Order: {receiptQuery.data.receipt.order.order_number}</p>
                <p>
                  Type: {receiptQuery.data.receipt.order.order_type}{' '}
                  {receiptQuery.data.receipt.order.table_number
                    ? `(Table ${receiptQuery.data.receipt.order.table_number})`
                    : ''}
                </p>
                <p>Date: {formatDateTime(receiptQuery.data.receipt.order.created_at)}</p>
              </div>

              <div className="space-y-1.5 border-b border-dashed border-stone-300 pb-3">
                {receiptQuery.data.receipt.order.items.map((item) => (
                  <div key={item.id} className="flex justify-between">
                    <span>
                      {item.quantity}&times; {item.item_name_snapshot}
                    </span>
                    <span>{formatINR(Number(item.line_total))}</span>
                  </div>
                ))}
              </div>

              <div className="mt-3 space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatINR(Number(receiptQuery.data.receipt.order.subtotal))}</span>
                </div>
                {Number(receiptQuery.data.receipt.order.discount_amount) > 0 && (
                  <div className="flex justify-between">
                    <span>Discount</span>
                    <span>-{formatINR(Number(receiptQuery.data.receipt.order.discount_amount))}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Tax</span>
                  <span>{formatINR(Number(receiptQuery.data.receipt.order.tax_amount))}</span>
                </div>
                {Number(receiptQuery.data.receipt.order.service_charge_amount) > 0 && (
                  <div className="flex justify-between">
                    <span>Service Charge</span>
                    <span>
                      {formatINR(Number(receiptQuery.data.receipt.order.service_charge_amount))}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-stone-300 pt-2 text-sm font-bold">
                  <span>GRAND TOTAL</span>
                  <span>{formatINR(Number(receiptQuery.data.receipt.order.grand_total))}</span>
                </div>
                <p className="pt-2 text-center">
                  Payment: {receiptQuery.data.receipt.order.payment_method || 'UNPAID'} (
                  {receiptQuery.data.receipt.order.payment_status})
                </p>
              </div>
            </div>

            <div className="no-print flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white"
              >
                <Printer className="h-4 w-4" /> Print / Save PDF
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Settle Consolidated Table Bill Modal */}
      <ModalDialog
        open={Boolean(payModalTable)}
        onClose={() => setPayModalTable(null)}
        title={`Settle Table ${payModalTable?.tableNumber ?? ''} Bill`}
        subtitle="Settles all unpaid orders under one receipt, marks the table Cleaning, and notifies the Waiter App so staff can clean and make it available."
      >
        {payModalTable && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              recordTablePaymentMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="rounded-xl bg-stone-100 p-4 text-center">
              <p className="text-xs uppercase text-stone-500">
                Combined Total ({payModalTable.orderCount} order{payModalTable.orderCount > 1 ? 's' : ''})
              </p>
              <p className="text-2xl font-extrabold">{formatINR(payModalTable.grandTotal)}</p>
              <p className="mt-1 text-xs text-stone-500">
                {payModalTable.orderNumbers.join(', ')}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600">Payment Method</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              >
                <option value="CASH">Cash</option>
                {settings?.allow_upi_manual && (
                  <option value="UPI_MANUAL">UPI (Staff Manually Verified)</option>
                )}
                {settings?.allow_other_offline_payments && (
                  <>
                    <option value="CARD_OFFLINE">Offline Card Machine</option>
                    <option value="OTHER_OFFLINE">Other Offline Method</option>
                  </>
                )}
              </select>
            </div>

            <input
              placeholder="Reference / UTR / Receipt Note (optional)"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={markVerified}
                onChange={(e) => setMarkVerified(e.target.checked)}
              />
              Cashier independently verified receipt of funds
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayModalTable(null)}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={recordTablePaymentMutation.isPending}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
              >
                Confirm &amp; Issue Combined Receipt
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Consolidated Table Tax Invoice & Receipt Dialog */}
      <ModalDialog
        open={Boolean(consolidatedReceiptTarget)}
        onClose={() => setConsolidatedReceiptTarget(null)}
        title="Consolidated Table Tax Invoice & Receipt"
      >
        {consolidatedBillQuery.isLoading && (
          <p className="py-6 text-center text-sm text-stone-500">Loading consolidated table bill...</p>
        )}
        {consolidatedBillQuery.data?.consolidatedBill && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 font-mono text-xs">
              <div className="border-b border-dashed border-stone-300 pb-3 text-center">
                <h2 className="text-base font-bold">
                  {consolidatedBillQuery.data.consolidatedBill.restaurant.name}
                </h2>
                <p>{consolidatedBillQuery.data.consolidatedBill.restaurant.address}</p>
                <p>{consolidatedBillQuery.data.consolidatedBill.restaurant.phone}</p>
                {consolidatedBillQuery.data.consolidatedBill.restaurant.gstin && (
                  <p className="mt-1 font-bold">
                    GSTIN: {consolidatedBillQuery.data.consolidatedBill.restaurant.gstin}
                  </p>
                )}
              </div>

              <div className="my-3 space-y-1 border-b border-dashed border-stone-300 pb-3">
                <p>
                  Bill No: {consolidatedBillQuery.data.consolidatedBill.billNumber || 'PENDING'}
                </p>
                <p>
                  Table: Table {consolidatedBillQuery.data.consolidatedBill.table.table_number}
                </p>
                <p>
                  Orders ({consolidatedBillQuery.data.consolidatedBill.orders.length}):{' '}
                  {consolidatedBillQuery.data.consolidatedBill.orders
                    .map((o) => o.order_number)
                    .join(', ')}
                </p>
                <p>
                  Generated:{' '}
                  {formatDateTime(consolidatedBillQuery.data.consolidatedBill.generatedAt)}
                </p>
              </div>

              <div className="space-y-1.5 border-b border-dashed border-stone-300 pb-3">
                {consolidatedBillQuery.data.consolidatedBill.items.map((item) => (
                  <div key={item.id} className="flex justify-between">
                    <span>
                      {item.quantity}&times; {item.item_name_snapshot}
                      {item.variant_name_snapshot ? ` (${item.variant_name_snapshot})` : ''}
                    </span>
                    <span>{formatINR(Number(item.line_total))}</span>
                  </div>
                ))}
              </div>

              <div className="mt-3 space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>
                    {formatINR(
                      Number(consolidatedBillQuery.data.consolidatedBill.totals.subtotal)
                    )}
                  </span>
                </div>
                {Number(consolidatedBillQuery.data.consolidatedBill.totals.discountAmount) > 0 && (
                  <div className="flex justify-between">
                    <span>Discount</span>
                    <span>
                      -
                      {formatINR(
                        Number(consolidatedBillQuery.data.consolidatedBill.totals.discountAmount)
                      )}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Tax</span>
                  <span>
                    {formatINR(
                      Number(consolidatedBillQuery.data.consolidatedBill.totals.taxAmount)
                    )}
                  </span>
                </div>
                {Number(consolidatedBillQuery.data.consolidatedBill.totals.serviceChargeAmount) >
                  0 && (
                  <div className="flex justify-between">
                    <span>Service Charge</span>
                    <span>
                      {formatINR(
                        Number(
                          consolidatedBillQuery.data.consolidatedBill.totals.serviceChargeAmount
                        )
                      )}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-stone-300 pt-2 text-sm font-bold">
                  <span>COMBINED GRAND TOTAL</span>
                  <span>
                    {formatINR(
                      Number(consolidatedBillQuery.data.consolidatedBill.totals.grandTotal)
                    )}
                  </span>
                </div>
                <p className="pt-2 text-center">
                  Payment:{' '}
                  {consolidatedBillQuery.data.consolidatedBill.orders.every(
                    (o) => o.payment_status !== 'PENDING'
                  )
                    ? `${consolidatedBillQuery.data.consolidatedBill.orders[0]?.payment_method || 'PAID'} (${consolidatedBillQuery.data.consolidatedBill.orders[0]?.payment_status || 'VERIFIED'})`
                    : 'PENDING SETTLEMENT'}
                </p>
              </div>
            </div>

            <div className="no-print flex justify-end gap-2">
              {consolidatedBillQuery.data.consolidatedBill.orders.some(
                (o) => o.payment_status === 'PENDING'
              ) && (
                <button
                  type="button"
                  onClick={() => {
                    const bill = consolidatedBillQuery.data!.consolidatedBill;
                    const pendingOrders = bill.orders.filter(
                      (o) => o.payment_status === 'PENDING'
                    );
                    setConsolidatedReceiptTarget(null);
                    setPayModalTable({
                      tableId: bill.table.id,
                      tableNumber: bill.table.table_number,
                      orderNumbers: pendingOrders.map((o) => o.order_number),
                      orderCount: pendingOrders.length,
                      grandTotal: pendingOrders.reduce(
                        (s, o) => s + Number(o.grand_total),
                        0
                      ),
                    });
                  }}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white"
                >
                  Settle with 1 Payment
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white"
              >
                <Printer className="h-4 w-4" /> Print / Save PDF
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
