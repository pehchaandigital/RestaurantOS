import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR } from '@pehchaan/shared';
import {
  CheckCircle2,
  Copy,
  Download,
  Play,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useOutletContext, useParams, Link } from 'react-router-dom';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { LiveTimer } from '../../components/ui/LiveTimer';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { apiFetch, downloadWithAuth } from '../../lib/api';
import { useToast } from '../../lib/toast';
import type { RestaurantDashboardPayload } from './AdminLayout';

interface FloorTable {
  id: string;
  table_number: string;
  floor_section: string;
  capacity: number;
  status: 'AVAILABLE' | 'RESERVED' | 'OCCUPIED' | 'CLEANING';
  qr_token: string;
  qr_version: number;
  assigned_waiter_name: string | null;
  current_customer_count: number | null;
  session_id: string | null;
  session_started_at: string | null;
  active_order_count: number;
  current_order_value: number;
  elapsed_seconds: number;
  alert_level: 'NORMAL' | 'WARNING' | 'OVERDUE';
  qr_url: string;
  qr_data_url: string;
  upcoming_reservation_name: string | null;
  upcoming_reservation_time: string | null;
}

export function FloorManagerPage() {
  const { restaurantId = '' } = useParams();
  const { dashboard } = useOutletContext<{ dashboard?: RestaurantDashboardPayload }>();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [sectionFilter, setSectionFilter] = useState<string>('ALL');
  const [addOpen, setAddOpen] = useState(false);
  const [qrModalTable, setQrModalTable] = useState<FloorTable | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FloorTable | null>(null);
  const [newTable, setNewTable] = useState({
    tableNumber: '',
    floorSection: 'Main Dining',
    capacity: 4,
  });

  const tablesQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'tables'],
    queryFn: () =>
      apiFetch<{
        serverNow: string;
        thresholds: { warningMinutes: number; overdueMinutes: number };
        tables: FloorTable[];
      }>(`/restaurants/${restaurantId}/tables`),
    enabled: Boolean(restaurantId),
    refetchInterval: 15000,
  });

  const serverOffsetMs = useMemo(() => {
    if (!tablesQuery.data?.serverNow) return 0;
    return Date.parse(tablesQuery.data.serverNow) - Date.now();
  }, [tablesQuery.data?.serverNow]);

  const sections = useMemo(() => {
    const list = tablesQuery.data?.tables ?? [];
    return ['ALL', ...Array.from(new Set(list.map((t) => t.floor_section)))];
  }, [tablesQuery.data?.tables]);

  const visibleTables = useMemo(() => {
    const list = tablesQuery.data?.tables ?? [];
    if (sectionFilter === 'ALL') return list;
    return list.filter((t) => t.floor_section === sectionFilter);
  }, [tablesQuery.data?.tables, sectionFilter]);

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });

  const createTableMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/tables`, {
        method: 'POST',
        body: JSON.stringify(newTable),
      }),
    onSuccess: () => {
      pushToast({ title: `Table ${newTable.tableNumber} added`, variant: 'success' });
      setAddOpen(false);
      setNewTable({ tableNumber: '', floorSection: 'Main Dining', capacity: 4 });
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const startOccMutation = useMutation({
    mutationFn: (tableId: string) =>
      apiFetch(`/restaurants/${restaurantId}/tables/${tableId}/occupancy/start`, {
        method: 'POST',
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      pushToast({ title: 'Walk-in occupancy timer started', variant: 'success' });
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const cleaningMutation = useMutation({
    mutationFn: (tableId: string) =>
      apiFetch(`/restaurants/${restaurantId}/tables/${tableId}/occupancy/cleaning`, {
        method: 'POST',
      }),
    onSuccess: () => {
      pushToast({ title: 'Occupancy session ended; table marked Cleaning', variant: 'info' });
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const availableMutation = useMutation({
    mutationFn: (tableId: string) =>
      apiFetch(`/restaurants/${restaurantId}/tables/${tableId}/occupancy/available`, {
        method: 'POST',
      }),
    onSuccess: () => {
      pushToast({ title: 'Table is now Available', variant: 'success' });
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const regenQrMutation = useMutation({
    mutationFn: (tableId: string) =>
      apiFetch(`/restaurants/${restaurantId}/tables/${tableId}/qr/regenerate`, {
        method: 'POST',
      }),
    onSuccess: () => {
      pushToast({ title: 'Table QR code regenerated', variant: 'success' });
      setQrModalTable(null);
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const deleteTableMutation = useMutation({
    mutationFn: (tableId: string) =>
      apiFetch(`/restaurants/${restaurantId}/tables/${tableId}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ title: 'Table removed', variant: 'info' });
      setDeleteTarget(null);
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const warningMins = tablesQuery.data?.thresholds.warningMinutes ?? 45;
  const overdueMins = tablesQuery.data?.thresholds.overdueMinutes ?? 60;

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900">
            Floor Management &amp; Smart Occupancy
          </h1>
          <p className="text-sm text-stone-500">
            Alert thresholds: {warningMins}m warning &bull; {overdueMins}m overdue
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to={
              dashboard?.restaurant.slug
                ? `/r/${dashboard.restaurant.slug}/qr-codes`
                : '/qr-codes'
            }
            target="_blank"
            className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100"
          >
            <QrCode className="h-4 w-4" /> Table QRs Sheet ({tablesQuery.data?.tables.length ?? 0})
          </Link>
          <button
            type="button"
            onClick={() => {
              setQrModalTable(null);
              setTimeout(() => window.print(), 50);
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-stone-100"
          >
            <Printer className="h-4 w-4" /> Print All QR Cards
          </button>
          <button
            type="button"
            onClick={() =>
              void downloadWithAuth(
                `/restaurants/${restaurantId}/tables/qr/zip`,
                `${dashboard?.restaurant.slug || 'restaurant'}-qr-codes.zip`
              )
            }
            className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-stone-100"
          >
            <Download className="h-4 w-4" /> Download All QRs (ZIP)
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800"
          >
            <Plus className="h-4 w-4" /> Add Table
          </button>
        </div>
      </div>

      {/* Color Legend & Section Tabs */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {sections.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => setSectionFilter(sec)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold ${
                sectionFilter === sec
                  ? 'bg-stone-900 text-white'
                  : 'border border-stone-200 bg-white text-stone-700'
              }`}
            >
              {sec === 'ALL' ? 'All Sections' : sec}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-stone-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Available
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Occupied
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Overdue
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-500" /> Reserved
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-stone-400" /> Cleaning
          </span>
        </div>
      </div>

      {/* Floor Grid */}
      <div className="no-print grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visibleTables.map((t) => {
          const isOverdue = t.status === 'OCCUPIED' && t.alert_level === 'OVERDUE';
          const borderClass =
            isOverdue
              ? 'border-red-300 bg-red-50/40'
              : t.status === 'OCCUPIED'
              ? 'border-amber-300 bg-amber-50/30'
              : t.status === 'RESERVED'
              ? 'border-blue-300 bg-blue-50/30'
              : t.status === 'CLEANING'
              ? 'border-stone-300 bg-stone-100/80'
              : 'border-emerald-200 bg-white';

          return (
            <article key={t.id} className={`flex flex-col justify-between rounded-2xl border p-4 ${borderClass}`}>
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-extrabold text-stone-900">
                      Table {t.table_number}
                    </h2>
                    <p className="text-xs text-stone-500">
                      {t.floor_section} &bull; <Users className="inline h-3 w-3" /> {t.capacity} seats
                    </p>
                  </div>
                  <StatusBadge status={isOverdue ? 'OVERDUE' : t.status} />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {t.status === 'OCCUPIED' && t.session_started_at && (
                    <LiveTimer
                      startedAt={t.session_started_at}
                      warningMinutes={warningMins}
                      overdueMinutes={overdueMins}
                      serverClockOffsetMs={serverOffsetMs}
                    />
                  )}
                  {t.active_order_count > 0 && (
                    <span className="rounded-lg bg-white/90 px-2 py-1 text-xs font-semibold text-stone-800 shadow-2xs">
                      {t.active_order_count} active &bull; {formatINR(t.current_order_value)}
                    </span>
                  )}
                </div>

                {t.assigned_waiter_name && (
                  <p className="mt-2 text-xs text-stone-600">Waiter: {t.assigned_waiter_name}</p>
                )}
                {t.upcoming_reservation_name && (
                  <p className="mt-1 text-xs font-medium text-blue-700">
                    Reserved: {t.upcoming_reservation_name} ({t.upcoming_reservation_time?.slice(0, 5)})
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5 border-t border-stone-200/70 pt-3">
                {t.status === 'AVAILABLE' && (
                  <button
                    type="button"
                    onClick={() => startOccMutation.mutate(t.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    <Play className="h-3 w-3" /> Start Walk-in
                  </button>
                )}
                {t.status === 'OCCUPIED' && (
                  <button
                    type="button"
                    onClick={() => cleaningMutation.mutate(t.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-stone-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-stone-700"
                  >
                    <Sparkles className="h-3 w-3" /> Mark Cleaning
                  </button>
                )}
                {(t.status === 'CLEANING' || t.status === 'RESERVED') && (
                  <button
                    type="button"
                    onClick={() => availableMutation.mutate(t.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3 w-3" /> Mark Available
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQrModalTable(t)}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  <QrCode className="h-3.5 w-3.5" /> QR Card
                </button>
                {t.status === 'AVAILABLE' && (
                  <button
                    type="button"
                    aria-label={`Delete table ${t.table_number}`}
                    onClick={() => setDeleteTarget(t)}
                    className="ml-auto rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Add Table Dialog */}
      <ModalDialog open={addOpen} onClose={() => setAddOpen(false)} title="Add Restaurant Table">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createTableMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-stone-600">Table Number</label>
            <input
              required
              placeholder="e.g. T13"
              value={newTable.tableNumber}
              onChange={(e) => setNewTable({ ...newTable, tableNumber: e.target.value })}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Floor / Section</label>
            <input
              required
              value={newTable.floorSection}
              onChange={(e) => setNewTable({ ...newTable, floorSection: e.target.value })}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Seating Capacity</label>
            <input
              type="number"
              min={1}
              max={30}
              required
              value={newTable.capacity}
              onChange={(e) => setNewTable({ ...newTable, capacity: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Create Table
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Printable QR Card Dialog */}
      <ModalDialog
        open={Boolean(qrModalTable)}
        onClose={() => setQrModalTable(null)}
        title={`Printable Table QR — ${qrModalTable?.table_number ?? ''}`}
      >
        {qrModalTable && (
          <div className="space-y-4 text-center">
            <div className="mx-auto max-w-xs rounded-3xl border-2 border-stone-900 bg-white p-6 shadow-md">
              {dashboard?.restaurant.logo_url && (
                <img
                  src={dashboard.restaurant.logo_url}
                  alt="Restaurant logo"
                  className="mx-auto h-12 w-12 rounded-xl object-cover"
                />
              )}
              <h2 className="mt-2 text-base font-extrabold text-stone-900">
                {dashboard?.restaurant.name}
              </h2>
              <p className="text-xs font-semibold uppercase tracking-widest text-amber-700">
                Table {qrModalTable.table_number} &bull; {qrModalTable.floor_section}
              </p>
              <img
                src={qrModalTable.qr_data_url}
                alt={`QR Code for Table ${qrModalTable.table_number}`}
                className="mx-auto my-3 h-48 w-48 rounded-xl border border-stone-200 p-2"
              />
              <p className="text-xs text-stone-500">Scan to browse menu &amp; order from your phone</p>
            </div>

            <p className="no-print truncate rounded-lg bg-stone-100 px-3 py-1.5 font-mono text-[11px] text-stone-600">
              {qrModalTable.qr_url}
            </p>

            <div className="no-print flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(qrModalTable.qr_url);
                  pushToast({ title: `Copied Table ${qrModalTable.table_number} QR URL`, variant: 'success' });
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3.5 py-2 text-xs font-semibold"
              >
                <Copy className="h-3.5 w-3.5" /> Copy Link
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Printer className="h-3.5 w-3.5" /> Print Card
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadWithAuth(
                    `/restaurants/${restaurantId}/tables/${qrModalTable.id}/qr/download`,
                    `table-${qrModalTable.table_number}.png`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3.5 py-2 text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5" /> Download PNG
              </button>
              <a
                href={qrModalTable.qr_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900"
              >
                Open Customer URL
              </a>
              <button
                type="button"
                onClick={() => regenQrMutation.mutate(qrModalTable.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Regenerate Token
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteTableMutation.mutate(deleteTarget.id)}
        title={`Remove Table ${deleteTarget?.table_number ?? ''}?`}
        message="Unused tables can be archived. Active tables with open sessions or orders cannot be deleted."
        confirmLabel="Remove Table"
        destructive
        loading={deleteTableMutation.isPending}
      />

      {/* Print-Only Sheet of All Table QR Cards (when single modal is closed) */}
      {!qrModalTable && (
        <div className="hidden print:grid grid-cols-2 gap-6 p-4">
          {tablesQuery.data?.tables.map((t) => (
              <div
                key={t.id}
                className="break-inside-avoid rounded-2xl border-2 border-stone-900 bg-white p-5 text-center"
              >
                {dashboard?.restaurant.logo_url && (
                  <img
                    src={dashboard.restaurant.logo_url}
                    alt="Restaurant logo"
                    className="mx-auto h-10 w-10 rounded-lg object-cover"
                  />
                )}
              <h2 className="mt-2 text-sm font-extrabold text-stone-900">
                {dashboard?.restaurant.name}
              </h2>
              <p className="text-xs font-bold uppercase tracking-widest text-amber-700">
                Table {t.table_number} &bull; {t.floor_section}
              </p>
              <img
                src={t.qr_data_url}
                alt={`QR Code for Table ${t.table_number}`}
                className="mx-auto my-2 h-40 w-40 rounded-lg border border-stone-200 p-1.5"
              />
              <p className="text-[11px] text-stone-500">Scan to view menu &amp; order</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
