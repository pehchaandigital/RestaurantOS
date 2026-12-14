import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR } from '@pehchaan/shared';
import { Search, Star } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { apiFetch } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { formatDateTime } from '../../lib/utils';

export function CustomersPage() {
  const { restaurantId = '' } = useParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');

  const listQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'customers', search],
    queryFn: () =>
      apiFetch<{
        customers: Array<{
          id: string;
          full_name: string;
          phone: string;
          email: string | null;
          total_orders: number;
          total_spent: number;
          last_visit_at: string | null;
          is_repeat: boolean;
          notes: string | null;
        }>;
      }>(`/restaurants/${restaurantId}/customers${search ? `?q=${encodeURIComponent(search)}` : ''}`),
    enabled: Boolean(restaurantId),
  });

  const detailQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'customer', selectedId],
    queryFn: () =>
      apiFetch<{
        customer: { id: string; full_name: string; phone: string; notes: string | null };
        orders: Array<{
          id: string;
          order_number: string;
          order_type: string;
          status: string;
          grand_total: number;
          created_at: string;
        }>;
        favoriteItems: Array<{ name: string; count: number }>;
      }>(`/restaurants/${restaurantId}/customers/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const saveNotesMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/customers/${selectedId}`, {
        method: 'PATCH',
        body: JSON.stringify({ notes: notesDraft }),
      }),
    onSuccess: () => {
      pushToast({ title: 'Customer notes saved', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId, 'customers'] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900">Customer Directory</h1>
          <p className="text-sm text-stone-500">
            Tenant-isolated guest history, lifetime spend, and repeat visitor insights.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <input
            type="search"
            placeholder="Search name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-stone-200 bg-white">
        <div className="table-wrapper">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500">
              <tr>
                <th scope="col" className="px-5 py-3">Customer</th>
                <th scope="col" className="px-4 py-3">Phone</th>
                <th scope="col" className="px-4 py-3">Orders</th>
                <th scope="col" className="px-4 py-3">Total Spend</th>
                <th scope="col" className="px-4 py-3">Last Visit</th>
                <th scope="col" className="px-5 py-3 text-right">Profile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {listQuery.data?.customers.map((c) => (
                <tr key={c.id} className="hover:bg-stone-50">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-stone-900">{c.full_name}</span>
                      {c.is_repeat && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          <Star className="h-2.5 w-2.5" /> Repeat
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-stone-600">{c.phone}</td>
                  <td className="px-4 py-3.5 font-medium">{c.total_orders}</td>
                  <td className="px-4 py-3.5 font-semibold">{formatINR(Number(c.total_spent))}</td>
                  <td className="px-4 py-3.5 text-xs text-stone-500">
                    {formatDateTime(c.last_visit_at)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(c.id);
                        setNotesDraft(c.notes ?? '');
                      }}
                      className="rounded-lg border border-stone-300 px-3 py-1 text-xs font-semibold hover:bg-stone-100"
                    >
                      View History
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ModalDialog
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={detailQuery.data?.customer.full_name || 'Customer Profile'}
        subtitle={detailQuery.data?.customer.phone}
      >
        {detailQuery.data && (
          <div className="space-y-4">
            {detailQuery.data.favoriteItems.length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase text-stone-500">Favorite Items</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {detailQuery.data.favoriteItems.map((f) => (
                    <span
                      key={f.name}
                      className="rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900"
                    >
                      {f.name} ({f.count}&times;)
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold uppercase text-stone-500">Staff Notes</label>
              <textarea
                rows={2}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="Dietary preferences, VIP notes..."
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => saveNotesMutation.mutate()}
                className="mt-2 rounded-xl bg-stone-900 px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                Save Notes
              </button>
            </div>

            <div className="border-t border-stone-200 pt-3">
              <p className="text-xs font-bold uppercase text-stone-500">Recent Orders</p>
              <div className="mt-2 space-y-2 text-sm">
                {detailQuery.data.orders.map((o) => (
                  <div key={o.id} className="flex justify-between rounded-xl bg-stone-50 px-3 py-2">
                    <span>
                      <strong>{o.order_number}</strong> &bull; {o.order_type}
                    </span>
                    <span className="font-semibold">{formatINR(Number(o.grand_total))}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
