import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ChefHat,
  Clock,
  CreditCard,
  LayoutDashboard,
  QrCode,
  ShieldCheck,
  Sparkles,
  Store,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth';

export function LandingPage() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ['public-restaurants'],
    queryFn: () =>
      apiFetch<{
        restaurants: Array<{
          id: string;
          name: string;
          slug: string;
          is_demo: boolean;
          logo_url: string | null;
          city: string;
          state: string;
          branding_mode: string;
        }>;
      }>('/public/restaurants', { skipAuth: true }),
  });

  const urbanFork = data?.restaurants.find((r) => r.slug === 'the-urban-fork');

  return (
    <div className="min-h-[100dvh] bg-stone-50 text-stone-900">
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:px-6 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-stone-900 text-amber-400 shadow-sm">
              <Store className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <span className="block truncate text-sm font-bold tracking-tight text-stone-900 sm:text-base">
                Pehchaan Restaurant OS
              </span>
              <span className="block text-[11px] font-medium text-stone-500">
                by Pehchaan Digital
              </span>
            </div>
          </div>

          <nav aria-label="Primary" className="flex shrink-0 items-center gap-2 sm:gap-3">
            <Link
              to="/r/the-urban-fork"
              className="hidden rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 sm:inline-flex"
            >
              Demo QR Menu
            </Link>
            {user ? (
              <Link
                to={
                  user.isSuperAdmin
                    ? '/super-admin'
                    : user.memberships[0]
                    ? `/admin/${user.memberships[0].restaurantId}`
                    : '/login'
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-stone-900 px-3 py-2 text-xs font-semibold text-white hover:bg-stone-800 sm:gap-2 sm:px-4 sm:text-sm"
              >
                Open Workspace <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-stone-900 px-3 py-2 text-xs font-semibold text-white hover:bg-stone-800 sm:gap-2 sm:px-4 sm:text-sm"
              >
                Sign In <ArrowRight className="h-4 w-4" />
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-7xl px-4 pb-16 pt-12 sm:px-6 lg:pt-16">
          <div className="grid items-center gap-10 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">
                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                Multi-Tenant Hospitality SaaS for Indian Restaurants
              </div>
              <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-stone-900 sm:text-5xl">
                Run QR ordering, kitchen, floor timers &amp; POS in one unified OS.
              </h1>
              <p className="mt-4 max-w-2xl text-lg leading-relaxed text-stone-600">
                Built by <strong>Pehchaan Digital</strong> for modern dine-in restaurants, cafes,
                and hospitality groups. Real-time order synchronization, server-accurate smart table
                occupancy timers, GST billing, inventory, and white-label storefronts.
              </p>

              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  to="/menu?table=1"
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-amber-700"
                >
                  <QrCode className="h-4 w-4" />
                  Launch Live Demo Menu (Table 1 QR)
                </Link>
                <Link
                  to="/qr-codes"
                  className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 hover:bg-amber-100"
                >
                  6 Scannable Table QRs
                </Link>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-stone-800 hover:bg-stone-100"
                >
                  Explore Staff &amp; Admin Portals
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-xl shadow-stone-200/50">
                <div className="flex items-center justify-between border-b border-stone-100 pb-4">
                  <div className="flex items-center gap-3">
                    <img
                      src={urbanFork?.logo_url || '/demo-assets/urban-fork-logo.svg'}
                      alt="THE URBAN FORK logo"
                      className="h-12 w-12 rounded-xl border border-stone-200 object-cover"
                    />
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                        Live Flagship Demo
                      </p>
                      <h2 className="text-lg font-bold text-stone-900">
                        {urbanFork?.name || 'THE URBAN FORK'}
                      </h2>
                      <p className="text-xs text-stone-500">
                        Bandra West, Mumbai &bull; 6 Tables &bull; 26 Dishes
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <Link
                    to="/r/the-urban-fork"
                    className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 hover:border-amber-400 hover:bg-amber-50/40"
                  >
                    <QrCode className="h-5 w-5 text-amber-600" />
                    <p className="mt-2 font-semibold">Customer Menu</p>
                    <p className="text-xs text-stone-500">QR ordering &amp; live tracking</p>
                  </Link>
                  <Link
                    to="/login?preset=admin"
                    className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 hover:border-amber-400 hover:bg-amber-50/40"
                  >
                    <LayoutDashboard className="h-5 w-5 text-stone-800" />
                    <p className="mt-2 font-semibold">Restaurant Admin</p>
                    <p className="text-xs text-stone-500">Floor, menu, analytics</p>
                  </Link>
                  <Link
                    to="/login?preset=kitchen"
                    className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 hover:border-amber-400 hover:bg-amber-50/40"
                  >
                    <ChefHat className="h-5 w-5 text-indigo-600" />
                    <p className="mt-2 font-semibold">Kitchen Display</p>
                    <p className="text-xs text-stone-500">Live KDS prep queue</p>
                  </Link>
                  <Link
                    to="/login?preset=cashier"
                    className="rounded-xl border border-stone-200 bg-stone-50 p-3.5 hover:border-amber-400 hover:bg-amber-50/40"
                  >
                    <CreditCard className="h-5 w-5 text-emerald-600" />
                    <p className="mt-2 font-semibold">POS &amp; Billing</p>
                    <p className="text-xs text-stone-500">GST bills &amp; manual UPI/cash</p>
                  </Link>
                </div>

                <div className="mt-4 rounded-xl bg-stone-900 p-3.5 text-xs text-stone-200">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-amber-400">Multi-Tenant Showcase</span>
                    <Link to="/r/saffron-spice" className="underline hover:text-white">
                      View White-Label Tenant: Saffron Spice &rarr;
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Clock,
                title: 'Smart Occupancy Timers',
                desc: 'Server-timestamped HH:MM:SS timers start on first accepted dine-in order and persist across refreshes.',
              },
              {
                icon: ShieldCheck,
                title: 'Strict Tenant Isolation',
                desc: 'PostgreSQL Row Level Security + server RBAC keep every restaurant completely isolated.',
              },
              {
                icon: Users,
                title: 'Waiter, KDS & Cashier Sync',
                desc: 'Real-time event streams sync table requests, kitchen status, and billing instantly.',
              },
              {
                icon: Store,
                title: 'White-Label Ready',
                desc: 'Toggle between Pehchaan-branded mode and full restaurant white-label colors, fonts, and themes.',
              },
            ].map((f) => (
              <div key={f.title} className="rounded-2xl border border-stone-200 bg-white p-5">
                <f.icon className="h-6 w-6 text-amber-600" />
                <h3 className="mt-3 text-base font-semibold text-stone-900">{f.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-stone-600">{f.desc}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
