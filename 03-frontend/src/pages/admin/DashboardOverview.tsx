import { formatINR } from '@pehchaan/shared';
import {
  CalendarClock,
  ChefHat,
  ClipboardList,
  CreditCard,
  Grid2x2,
  IndianRupee,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { SkeletonCard } from '../../components/ui/DemoBanner';
import type { RestaurantDashboardPayload } from './AdminLayout';

export function DashboardOverview() {
  const { restaurantId = '' } = useParams();
  const { dashboard } = useOutletContext<{
    dashboard?: RestaurantDashboardPayload;
  }>();

  if (!dashboard) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
    );
  }

  const { stats, restaurant, subscription } = dashboard;

  const cards = [
    { label: "Today's Revenue", value: formatINR(stats.todayRevenue), icon: IndianRupee },
    { label: "Today's Orders", value: String(stats.todayOrders), icon: ShoppingBag },
    { label: 'Pending Orders', value: String(stats.pendingOrders), icon: ClipboardList },
    { label: 'Completed Today', value: String(stats.completedOrders), icon: TrendingUp },
    { label: 'Avg Order Value', value: formatINR(stats.avgOrderValue), icon: CreditCard },
    { label: 'Occupied Tables', value: String(stats.occupiedTables), icon: Grid2x2 },
    { label: 'Available Tables', value: String(stats.availableTables), icon: Grid2x2 },
    { label: 'Active Reservations', value: String(stats.activeReservations), icon: CalendarClock },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-stone-900">
            {restaurant.name} — Operations Overview
          </h1>
          <p className="text-sm text-stone-500">
            {restaurant.address}, {restaurant.city} &bull; Plan:{' '}
            <strong>{subscription?.plan_code || 'ACTIVE'}</strong>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to={`/kds/${restaurantId}`}
            className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-stone-100"
          >
            <ChefHat className="h-4 w-4 text-indigo-600" /> Open Kitchen Display
          </Link>
          <Link
            to={`/pos/${restaurantId}`}
            className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800"
          >
            <CreditCard className="h-4 w-4 text-amber-400" /> Open Cashier POS
          </Link>
        </div>
      </div>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-2xl border border-stone-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                {c.label}
              </p>
              <c.icon className="h-4 w-4 text-amber-600" />
            </div>
            <p className="mt-2.5 text-2xl font-extrabold text-stone-900">{c.value}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <Link
          to={`/admin/${restaurantId}/floor`}
          className="rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-amber-400"
        >
          <h2 className="text-base font-bold text-stone-900">Smart Floor &amp; Timers</h2>
          <p className="mt-1 text-sm text-stone-600">
            Monitor live server-synced occupancy timers, clear tables, and download/print QR table
            cards.
          </p>
        </Link>
        <Link
          to={`/admin/${restaurantId}/menu`}
          className="rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-amber-400"
        >
          <h2 className="text-base font-bold text-stone-900">Menu &amp; Availability</h2>
          <p className="mt-1 text-sm text-stone-600">
            Manage categories, variants, addons, pricing, and instant out-of-stock toggles.
          </p>
        </Link>
        <Link
          to={`/admin/${restaurantId}/analytics`}
          className="rounded-2xl border border-stone-200 bg-white p-5 transition hover:border-amber-400"
        >
          <h2 className="text-base font-bold text-stone-900">Sales &amp; Turnover Analytics</h2>
          <p className="mt-1 text-sm text-stone-600">
            Review real-time revenue charts, best sellers, table turnover, and export CSV reports.
          </p>
        </Link>
      </section>
    </div>
  );
}
