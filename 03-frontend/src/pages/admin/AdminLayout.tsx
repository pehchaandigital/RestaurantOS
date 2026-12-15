import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  ChefHat,
  ClipboardList,
  CreditCard,
  ExternalLink,
  Grid2x2,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Radio,
  Settings,
  Users,
  UserCheck,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import { DemoBanner } from '../../components/ui/DemoBanner';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useRestaurantRealtime } from '../../lib/realtime';

export interface RestaurantDashboardPayload {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    status: string;
    is_demo: boolean;
    branding_mode: 'PEHCHAAN_BRANDED' | 'WHITE_LABEL';
    logo_url: string | null;
    cover_image_url: string | null;
    brand_primary_color: string;
    brand_secondary_color: string;
    brand_font: string;
    customer_menu_theme: string;
    phone: string;
    email: string;
    address: string;
    city: string;
    state: string;
    pincode: string;
    gstin: string | null;
    opening_hours: Record<string, string>;
    subdomain: string | null;
    custom_domain: string | null;
  };
  settings: {
    tax_enabled: boolean;
    tax_label: string;
    tax_rate_percent: number;
    service_charge_enabled: boolean;
    service_charge_percent: number;
    occupancy_warning_minutes: number;
    occupancy_overdue_minutes: number;
    alert_thresholds_minutes: number[];
    allow_upi_manual: boolean;
    allow_other_offline_payments: boolean;
    auto_deduct_inventory_on_accept: boolean;
    kds_sound_enabled: boolean;
    takeaway_enabled: boolean;
  };
  subscription: {
    plan_code: string;
    status: string;
    monthly_price_inr: number;
    max_tables: number;
    max_staff: number;
    current_period_end: string;
  } | null;
  platformSettings: {
    platform_name: string;
    powered_by_text: string;
    support_email: string;
    support_phone: string;
  } | null;
  stats: {
    todayRevenue: number;
    todayOrders: number;
    pendingOrders: number;
    completedOrders: number;
    avgOrderValue: number;
    occupiedTables: number;
    availableTables: number;
    activeReservations: number;
  };
}

export function AdminLayout() {
  const { restaurantId = '' } = useParams();
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const { connected } = useRestaurantRealtime(restaurantId);

  const dashQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'dashboard'],
    queryFn: () =>
      apiFetch<RestaurantDashboardPayload>(`/restaurants/${restaurantId}/dashboard`),
    enabled: Boolean(restaurantId),
  });

  const restaurant = dashQuery.data?.restaurant;

  const navItems = [
    { to: `/admin/${restaurantId}`, label: 'Overview', icon: LayoutDashboard, end: true },
    { to: `/admin/${restaurantId}/floor`, label: 'Floor & Timers', icon: Grid2x2 },
    { to: `/admin/${restaurantId}/orders`, label: 'Live Orders', icon: ClipboardList },
    { to: `/admin/${restaurantId}/menu`, label: 'Menu & Items', icon: BookOpen },
    { to: `/admin/${restaurantId}/reservations`, label: 'Reservations', icon: CalendarClock },
    { to: `/admin/${restaurantId}/inventory`, label: 'Inventory', icon: Package },
    { to: `/admin/${restaurantId}/customers`, label: 'Customers', icon: Users },
    { to: `/admin/${restaurantId}/staff`, label: 'Staff & Roles', icon: UserCheck },
    { to: `/admin/${restaurantId}/analytics`, label: 'Analytics', icon: BarChart3 },
    { to: `/admin/${restaurantId}/settings`, label: 'Settings & Brand', icon: Settings },
  ];

  return (
    <div className="min-h-[100dvh] bg-stone-50 text-stone-900">
      <DemoBanner isDemo={restaurant?.is_demo} />

      <div className="flex min-h-[100dvh]">
        {/* Mobile sidebar backdrop */}
        {sidebarOpen && (
          <div
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          />
        )}

        {/* Sidebar */}
        <aside
          className={`no-print fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-stone-200 bg-white transition-transform lg:static lg:translate-x-0 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex items-center justify-between border-b border-stone-200 px-4 py-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src={restaurant?.logo_url || '/demo-assets/urban-fork-logo.svg'}
                alt={restaurant?.name || 'Restaurant logo'}
                className="h-9 w-9 shrink-0 rounded-xl border border-stone-200 object-cover"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-stone-900">
                  {restaurant?.name || 'Loading...'}
                </p>
                <p className="truncate text-[11px] text-stone-500">
                  {restaurant?.branding_mode === 'WHITE_LABEL'
                    ? 'White-Label Tenant'
                    : 'Pehchaan Restaurant OS'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close navigation"
              className="rounded-lg p-1 text-stone-500 lg:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav aria-label="Restaurant Admin" className="flex-1 space-y-1 overflow-y-auto p-3">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-stone-900 text-white'
                      : 'text-stone-700 hover:bg-stone-100'
                  }`
                }
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {item.label}
              </NavLink>
            ))}

            <div className="pt-4">
              <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                Station Workspaces
              </p>
              <div className="mt-1.5 space-y-1">
                <Link
                  to={`/kds/${restaurantId}`}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
                >
                  <ChefHat className="h-4 w-4" /> Kitchen Display (KDS)
                </Link>
                <Link
                  to={`/waiter/${restaurantId}`}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-50"
                >
                  <UtensilsCrossed className="h-4 w-4" /> Waiter App
                </Link>
                <Link
                  to={`/pos/${restaurantId}`}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50"
                >
                  <CreditCard className="h-4 w-4" /> Cashier &amp; POS
                </Link>
                {restaurant && (
                  <>
                    <Link
                      to={`/r/${restaurant.slug}`}
                      target="_blank"
                      className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
                    >
                      <span>Customer QR Menu</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      to={`/r/${restaurant.slug}/qr-codes`}
                      target="_blank"
                      className="flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-50"
                    >
                      <span>Table QRs Sheet</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </>
                )}
              </div>
            </div>
          </nav>

          <div className="border-t border-stone-200 p-3 text-xs">
            <div className="flex items-center justify-between px-2 py-1 text-stone-500">
              <span className="inline-flex items-center gap-1.5">
                <Radio className={`h-3.5 w-3.5 ${connected ? 'text-emerald-600' : 'text-stone-400'}`} />
                {connected ? 'Realtime Connected' : 'Connecting...'}
              </span>
            </div>
            {user?.isSuperAdmin && (
              <Link
                to="/super-admin"
                className="mt-1 block rounded-xl bg-amber-50 px-3 py-2 text-center font-semibold text-amber-900 hover:bg-amber-100"
              >
                &larr; Super Admin Console
              </Link>
            )}
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-300 py-2 font-medium text-stone-700 hover:bg-stone-100"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out ({user?.fullName.split(' ')[0]})
            </button>
          </div>
        </aside>

        {/* Main area */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3 lg:hidden">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg border border-stone-200 p-2"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-bold">{restaurant?.name || 'Admin'}</span>
            <Link
              to={`/pos/${restaurantId}`}
              className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white"
            >
              POS
            </Link>
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
            <Outlet context={{ dashboard: dashQuery.data, refetchDashboard: dashQuery.refetch }} />
          </main>
        </div>
      </div>
    </div>
  );
}
