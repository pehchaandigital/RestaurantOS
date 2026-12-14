import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { apiFetch } from '../../lib/api';
import { useToast } from '../../lib/toast';

export function ReservationsPage() {
  const { restaurantId = '' } = useParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const today = new Date().toISOString().slice(0, 10);

  const [dateFilter, setDateFilter] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    customerName: '',
    customerPhone: '',
    partySize: 4,
    reservationDate: today,
    reservationTime: '20:00',
    durationMinutes: 90,
    tableId: '',
    specialRequests: '',
  });

  const resQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'reservations', dateFilter],
    queryFn: () =>
      apiFetch<{
        reservations: Array<{
          id: string;
          customer_name: string;
          customer_phone: string;
          party_size: number;
          reservation_date: string;
          reservation_time: string;
          status: string;
          table_number: string | null;
          special_requests: string | null;
        }>;
      }>(`/restaurants/${restaurantId}/reservations${dateFilter ? `?date=${dateFilter}` : ''}`),
    enabled: Boolean(restaurantId),
  });

  const tablesQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'tables'],
    queryFn: () =>
      apiFetch<{ tables: Array<{ id: string; table_number: string; capacity: number }> }>(
        `/restaurants/${restaurantId}/tables`
      ),
    enabled: Boolean(restaurantId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/reservations`, {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          partySize: Number(form.partySize),
          durationMinutes: Number(form.durationMinutes),
          tableId: form.tableId || null,
        }),
      }),
    onSuccess: () => {
      pushToast({ title: 'Reservation confirmed', variant: 'success' });
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/restaurants/${restaurantId}/reservations/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: (_d, v) => {
      pushToast({ title: `Reservation marked ${v.status}`, variant: 'info' });
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900">Reservations &amp; Seating</h1>
          <p className="text-sm text-stone-500">
            Conflict-protected table bookings synced with the Floor Manager.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm">
            <Calendar className="h-4 w-4 text-stone-500" />
            <input
              type="date"
              aria-label="Filter by reservation date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="outline-none"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                className="text-xs text-stone-500 underline"
              >
                All
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" /> New Booking
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {resQuery.data?.reservations.map((r) => (
          <article key={r.id} className="rounded-2xl border border-stone-200 bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-stone-900">{r.customer_name}</h2>
                <p className="text-xs text-stone-500">{r.customer_phone}</p>
              </div>
              <StatusBadge status={r.status} />
            </div>

            <div className="mt-3 flex flex-wrap gap-3 text-xs font-medium text-stone-700">
              <span>{r.reservation_date.slice(0, 10)}</span>
              <span>at {r.reservation_time.slice(0, 5)}</span>
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5" /> {r.party_size} guests
              </span>
              {r.table_number && (
                <span className="rounded bg-blue-50 px-2 py-0.5 text-blue-800">
                  Table {r.table_number}
                </span>
              )}
            </div>

            {r.special_requests && (
              <p className="mt-2 text-xs italic text-stone-500">&ldquo;{r.special_requests}&rdquo;</p>
            )}

            <div className="mt-4 flex flex-wrap gap-2 border-t border-stone-100 pt-3">
              {r.status === 'PENDING' && (
                <button
                  type="button"
                  onClick={() => statusMutation.mutate({ id: r.id, status: 'CONFIRMED' })}
                  className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white"
                >
                  Confirm
                </button>
              )}
              {(r.status === 'PENDING' || r.status === 'CONFIRMED') && (
                <>
                  <button
                    type="button"
                    onClick={() => statusMutation.mutate({ id: r.id, status: 'SEATED' })}
                    className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white"
                  >
                    Seat Guest
                  </button>
                  <button
                    type="button"
                    onClick={() => statusMutation.mutate({ id: r.id, status: 'NO_SHOW' })}
                    className="rounded-lg border border-stone-300 px-3 py-1 text-xs font-medium"
                  >
                    No-Show
                  </button>
                  <button
                    type="button"
                    onClick={() => statusMutation.mutate({ id: r.id, status: 'CANCELLED' })}
                    className="rounded-lg bg-red-50 px-3 py-1 text-xs font-semibold text-red-700"
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </div>

      <ModalDialog open={open} onClose={() => setOpen(false)} title="Create Table Reservation">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              required
              placeholder="Guest Full Name"
              value={form.customerName}
              onChange={(e) => setForm({ ...form, customerName: e.target.value })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Phone Number"
              value={form.customerPhone}
              onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              type="date"
              required
              value={form.reservationDate}
              onChange={(e) => setForm({ ...form, reservationDate: e.target.value })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              type="time"
              required
              value={form.reservationTime}
              onChange={(e) => setForm({ ...form, reservationTime: e.target.value })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              type="number"
              min={1}
              max={30}
              required
              placeholder="Party Size"
              value={form.partySize}
              onChange={(e) => setForm({ ...form, partySize: Number(e.target.value) })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <select
              value={form.tableId}
              onChange={(e) => setForm({ ...form, tableId: e.target.value })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="">Any Available Table</option>
              {tablesQuery.data?.tables.map((t) => (
                <option key={t.id} value={t.id}>
                  Table {t.table_number} ({t.capacity} seats)
                </option>
              ))}
            </select>
          </div>
          <input
            placeholder="Special requests (e.g. Window seat, birthday)"
            value={form.specialRequests}
            onChange={(e) => setForm({ ...form, specialRequests: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Confirm Booking
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
