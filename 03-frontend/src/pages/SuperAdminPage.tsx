import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR } from '@pehchaan/shared';
import {
  Activity,
  Building2,
  CheckCircle2,
  ExternalLink,
  Headphones,
  LogOut,
  Plus,
  Settings,
  Shield,
  Sliders,
  UserPlus,
} from 'lucide-react';
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ModalDialog } from '../components/ui/ModalDialog';
import { StatusBadge } from '../components/ui/StatusBadge';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { formatDateTime } from '../lib/utils';

type TabKey = 'restaurants' | 'settings' | 'support' | 'audit';

interface SuperAdminRestaurant {
  id: string;
  name: string;
  slug: string;
  status: string;
  is_demo: boolean;
  branding_mode: 'PEHCHAAN_BRANDED' | 'WHITE_LABEL';
  city: string;
  state: string;
  phone: string;
  email: string;
  plan_code: string;
  subscription_status: string;
  monthly_price_inr: number;
  total_orders: number;
  table_count: number;
  staff_count: number;
}

export function SuperAdminPage() {
  const { user, logout } = useAuth();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [tab, setTab] = useState<TabKey>('restaurants');
  const [createOpen, setCreateOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<SuperAdminRestaurant | null>(null);
  const [subTarget, setSubTarget] = useState<SuperAdminRestaurant | null>(null);

  const [newForm, setNewForm] = useState({
    name: '',
    slug: '',
    phone: '+91-98200-00000',
    email: '',
    address: '',
    city: 'Mumbai',
    state: 'Maharashtra',
    gstin: '',
    brandingMode: 'PEHCHAAN_BRANDED' as 'PEHCHAAN_BRANDED' | 'WHITE_LABEL',
    planCode: 'GROWTH' as 'TRIAL' | 'STARTER' | 'GROWTH' | 'ENTERPRISE',
    initialTableCount: 6,
    adminName: '',
    adminEmail: '',
    adminPassword: 'DemoPassword!123',
  });

  const [adminForm, setAdminForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: 'DemoPassword!123',
  });

  const [subForm, setSubForm] = useState({
    planCode: 'GROWTH' as 'TRIAL' | 'STARTER' | 'GROWTH' | 'ENTERPRISE',
    status: 'ACTIVE' as 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED',
  });

  const overviewQuery = useQuery({
    queryKey: ['super-admin', 'overview'],
    queryFn: () =>
      apiFetch<{
        stats: {
          totalRestaurants: number;
          activeRestaurants: number;
          suspendedRestaurants: number;
          demoRestaurants: number;
          totalOrders: number;
          totalCustomers: number;
          platformGmv: number;
        };
      }>('/super-admin/overview'),
  });

  const restaurantsQuery = useQuery({
    queryKey: ['super-admin', 'restaurants'],
    queryFn: () => apiFetch<{ restaurants: SuperAdminRestaurant[] }>('/super-admin/restaurants'),
  });

  const settingsQuery = useQuery({
    queryKey: ['super-admin', 'settings'],
    queryFn: () =>
      apiFetch<{
        settings: {
          platform_name: string;
          powered_by_text: string;
          support_email: string;
          support_phone: string;
          default_trial_days: number;
          maintenance_mode: boolean;
        };
      }>('/super-admin/settings'),
    enabled: tab === 'settings',
  });

  const supportQuery = useQuery({
    queryKey: ['super-admin', 'support'],
    queryFn: () =>
      apiFetch<{
        supportRequests: Array<{
          id: string;
          restaurant_name: string;
          subject: string;
          message: string;
          priority: string;
          status: string;
          created_at: string;
        }>;
      }>('/super-admin/support-requests'),
    enabled: tab === 'support',
  });

  const auditQuery = useQuery({
    queryKey: ['super-admin', 'audit'],
    queryFn: () =>
      apiFetch<{
        auditLogs: Array<{
          id: string;
          restaurant_name: string | null;
          actor_email: string | null;
          action: string;
          entity_type: string;
          created_at: string;
        }>;
      }>('/super-admin/audit-logs'),
    enabled: tab === 'audit',
  });

  const createMutation = useMutation({
    mutationFn: (payload: typeof newForm) =>
      apiFetch('/super-admin/restaurants', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      pushToast({ title: 'Restaurant onboarded successfully', variant: 'success' });
      setCreateOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['super-admin'] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const patchRestaurantMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
      apiFetch(`/super-admin/restaurants/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      pushToast({ title: 'Restaurant updated', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['super-admin'] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const assignAdminMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: typeof adminForm }) =>
      apiFetch(`/super-admin/restaurants/${id}/assign-admin`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      pushToast({ title: 'Restaurant administrator assigned', variant: 'success' });
      setAssignTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['super-admin'] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const updateSubMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: typeof subForm }) =>
      apiFetch(`/super-admin/restaurants/${id}/subscription`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      pushToast({ title: 'Subscription updated', variant: 'success' });
      setSubTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['super-admin'] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const [platformForm, setPlatformForm] = useState<{
    platformName: string;
    poweredByText: string;
    supportEmail: string;
    supportPhone: string;
    defaultTrialDays: number;
    maintenanceMode: boolean;
  } | null>(null);

  React.useEffect(() => {
    if (settingsQuery.data?.settings && !platformForm) {
      const s = settingsQuery.data.settings;
      setPlatformForm({
        platformName: s.platform_name,
        poweredByText: s.powered_by_text,
        supportEmail: s.support_email,
        supportPhone: s.support_phone,
        defaultTrialDays: s.default_trial_days,
        maintenanceMode: s.maintenance_mode,
      });
    }
  }, [settingsQuery.data, platformForm]);

  const saveSettingsMutation = useMutation({
    mutationFn: (payload: NonNullable<typeof platformForm>) =>
      apiFetch('/super-admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => pushToast({ title: 'Platform settings saved', variant: 'success' }),
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const stats = overviewQuery.data?.stats;

  return (
    <div className="min-h-[100dvh] bg-stone-50 text-stone-900">
      <header className="border-b border-stone-200 bg-stone-950 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 text-stone-950">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold">Pehchaan Digital — Super Admin</h1>
              <p className="text-xs text-stone-400">
                Multi-Tenant Platform Governance &bull; {user?.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-stone-950 hover:bg-amber-400"
            >
              <Plus className="h-4 w-4" /> Onboard Restaurant
            </button>
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-700 px-3 py-2 text-xs font-medium text-stone-200 hover:bg-stone-800"
            >
              <LogOut className="h-4 w-4" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { label: 'Total Restaurants', value: stats?.totalRestaurants ?? '—' },
            {
              label: 'Active / Suspended',
              value: stats ? `${stats.activeRestaurants} / ${stats.suspendedRestaurants}` : '—',
            },
            { label: 'Total Platform Orders', value: stats?.totalOrders ?? '—' },
            { label: 'Registered Customers', value: stats?.totalCustomers ?? '—' },
            { label: 'Platform GMV', value: stats ? formatINR(stats.platformGmv) : '—' },
          ].map((card) => (
            <div key={card.label} className="rounded-2xl border border-stone-200 bg-white p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
                {card.label}
              </p>
              <p className="mt-2 text-2xl font-bold text-stone-900">{card.value}</p>
            </div>
          ))}
        </section>

        <nav aria-label="Super Admin Sections" className="mt-8 flex flex-wrap gap-2 border-b border-stone-200 pb-3">
          {(
            [
              ['restaurants', 'Restaurants & Subscriptions', Building2],
              ['settings', 'Platform Settings', Settings],
              ['support', 'Support Tickets', Headphones],
              ['audit', 'Audit Logs', Activity],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
                tab === key
                  ? 'bg-stone-900 text-white'
                  : 'bg-white text-stone-700 hover:bg-stone-100'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>

        {tab === 'restaurants' && (
          <section className="mt-6 rounded-2xl border border-stone-200 bg-white">
            <div className="table-wrapper">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wider text-stone-500">
                  <tr>
                    <th scope="col" className="px-5 py-3.5">Restaurant</th>
                    <th scope="col" className="px-4 py-3.5">Status</th>
                    <th scope="col" className="px-4 py-3.5">Branding</th>
                    <th scope="col" className="px-4 py-3.5">Plan</th>
                    <th scope="col" className="px-4 py-3.5">Usage</th>
                    <th scope="col" className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {restaurantsQuery.data?.restaurants.map((r) => (
                    <tr key={r.id} className="hover:bg-stone-50/70">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-stone-900">{r.name}</span>
                          {r.is_demo && (
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                              DEMO
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-500">
                          /{r.slug} &bull; {r.city}, {r.state}
                        </p>
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="px-4 py-4">
                        <select
                          aria-label={`Branding mode for ${r.name}`}
                          value={r.branding_mode}
                          onChange={(e) =>
                            patchRestaurantMutation.mutate({
                              id: r.id,
                              data: { brandingMode: e.target.value },
                            })
                          }
                          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium"
                        >
                          <option value="PEHCHAAN_BRANDED">Pehchaan Branded</option>
                          <option value="WHITE_LABEL">White-Label</option>
                        </select>
                      </td>
                      <td className="px-4 py-4">
                        <button
                          type="button"
                          onClick={() => {
                            setSubTarget(r);
                            setSubForm({
                              planCode: (r.plan_code as typeof subForm.planCode) || 'GROWTH',
                              status:
                                (r.subscription_status as typeof subForm.status) || 'ACTIVE',
                            });
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-semibold hover:bg-stone-100"
                        >
                          <Sliders className="h-3.5 w-3.5 text-amber-600" />
                          {r.plan_code} ({formatINR(Number(r.monthly_price_inr || 0))}/mo)
                        </button>
                      </td>
                      <td className="px-4 py-4 text-xs text-stone-600">
                        {r.total_orders} orders &bull; {r.table_count} tables &bull; {r.staff_count} staff
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Link
                            to={`/r/${r.slug}/qr-codes`}
                            target="_blank"
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
                          >
                            Table QRs <ExternalLink className="h-3 w-3" />
                          </Link>
                          <Link
                            to={`/admin/${r.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                          >
                            Admin <ExternalLink className="h-3 w-3" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              setAssignTarget(r);
                              setAdminForm({
                                fullName: '',
                                email: '',
                                phone: '',
                                password: 'DemoPassword!123',
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100"
                          >
                            <UserPlus className="h-3.5 w-3.5" /> Assign Admin
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              patchRestaurantMutation.mutate({
                                id: r.id,
                                data: {
                                  status: r.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                                },
                              })
                            }
                            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                              r.status === 'ACTIVE'
                                ? 'bg-red-50 text-red-700 hover:bg-red-100'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            {r.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === 'settings' && platformForm && (
          <section className="mt-6 max-w-2xl rounded-2xl border border-stone-200 bg-white p-6">
            <h2 className="text-base font-bold">Platform Branding &amp; Defaults</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveSettingsMutation.mutate(platformForm);
              }}
              className="mt-4 space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-stone-600">Platform Name</label>
                  <input
                    value={platformForm.platformName}
                    onChange={(e) =>
                      setPlatformForm({ ...platformForm, platformName: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600">Powered By Label</label>
                  <input
                    value={platformForm.poweredByText}
                    onChange={(e) =>
                      setPlatformForm({ ...platformForm, poweredByText: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600">Support Email</label>
                  <input
                    type="email"
                    value={platformForm.supportEmail}
                    onChange={(e) =>
                      setPlatformForm({ ...platformForm, supportEmail: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600">Support Phone</label>
                  <input
                    value={platformForm.supportPhone}
                    onChange={(e) =>
                      setPlatformForm({ ...platformForm, supportPhone: e.target.value })
                    }
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={saveSettingsMutation.isPending}
                className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800"
              >
                Save Platform Settings
              </button>
            </form>
          </section>
        )}

        {tab === 'support' && (
          <section className="mt-6 space-y-3">
            {supportQuery.data?.supportRequests.length === 0 ? (
              <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                No support requests submitted yet.
              </div>
            ) : (
              supportQuery.data?.supportRequests.map((sr) => (
                <div
                  key={sr.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-5"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-stone-900">{sr.subject}</span>
                      <StatusBadge status={sr.status} />
                    </div>
                    <p className="mt-1 text-sm text-stone-600">{sr.message}</p>
                    <p className="mt-1 text-xs text-stone-400">
                      {sr.restaurant_name} &bull; {formatDateTime(sr.created_at)}
                    </p>
                  </div>
                  {sr.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      onClick={() =>
                        apiFetch(`/super-admin/support-requests/${sr.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: 'RESOLVED' }),
                        }).then(() =>
                          queryClient.invalidateQueries({ queryKey: ['super-admin', 'support'] })
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Mark Resolved
                    </button>
                  )}
                </div>
              ))
            )}
          </section>
        )}

        {tab === 'audit' && (
          <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5">
            <h2 className="text-base font-bold">Platform Audit Trail</h2>
            <div className="mt-4 divide-y divide-stone-100 text-sm">
              {auditQuery.data?.auditLogs.map((log) => (
                <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <span className="font-mono text-xs font-semibold text-amber-800">{log.action}</span>
                    <span className="ml-2 text-stone-600">
                      {log.restaurant_name ? `[${log.restaurant_name}]` : '[Platform]'} by{' '}
                      {log.actor_email || 'system'}
                    </span>
                  </div>
                  <span className="text-xs text-stone-400">{formatDateTime(log.created_at)}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Onboard Restaurant Modal */}
      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Onboard New Restaurant"
        subtitle="Creates restaurant tenant, settings, subscription, and initial admin login."
        maxWidthClass="w-full max-w-2xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate(newForm);
          }}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-stone-600">Restaurant Name</label>
              <input
                required
                value={newForm.name}
                onChange={(e) => {
                  const name = e.target.value;
                  const slug = name
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '');
                  setNewForm({ ...newForm, name, slug });
                }}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">URL Slug</label>
              <input
                required
                value={newForm.slug}
                onChange={(e) => setNewForm({ ...newForm, slug: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">Restaurant Email</label>
              <input
                required
                type="email"
                value={newForm.email}
                onChange={(e) => setNewForm({ ...newForm, email: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">Phone</label>
              <input
                required
                value={newForm.phone}
                onChange={(e) => setNewForm({ ...newForm, phone: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-600">Street Address</label>
              <input
                required
                value={newForm.address}
                onChange={(e) => setNewForm({ ...newForm, address: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">City</label>
              <input
                required
                value={newForm.city}
                onChange={(e) => setNewForm({ ...newForm, city: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">State</label>
              <input
                required
                value={newForm.state}
                onChange={(e) => setNewForm({ ...newForm, state: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">Subscription Plan</label>
              <select
                value={newForm.planCode}
                onChange={(e) =>
                  setNewForm({ ...newForm, planCode: e.target.value as typeof newForm.planCode })
                }
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              >
                <option value="TRIAL">TRIAL (Free 14d)</option>
                <option value="STARTER">STARTER (Rs. 1,499/mo)</option>
                <option value="GROWTH">GROWTH (Rs. 2,999/mo)</option>
                <option value="ENTERPRISE">ENTERPRISE (Rs. 5,999/mo)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">Branding Mode</label>
              <select
                value={newForm.brandingMode}
                onChange={(e) =>
                  setNewForm({
                    ...newForm,
                    brandingMode: e.target.value as typeof newForm.brandingMode,
                  })
                }
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              >
                <option value="PEHCHAAN_BRANDED">Pehchaan Branded</option>
                <option value="WHITE_LABEL">White-Label</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">
                Initial Tables (Auto Table QRs)
              </label>
              <input
                type="number"
                min={0}
                max={50}
                value={newForm.initialTableCount}
                onChange={(e) =>
                  setNewForm({
                    ...newForm,
                    initialTableCount: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                  })
                }
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="border-t border-stone-200 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Primary Restaurant Admin Account
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <input
                placeholder="Admin Full Name"
                value={newForm.adminName}
                onChange={(e) => setNewForm({ ...newForm, adminName: e.target.value })}
                className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <input
                placeholder="admin@restaurant.in"
                type="email"
                value={newForm.adminEmail}
                onChange={(e) => setNewForm({ ...newForm, adminEmail: e.target.value })}
                className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <input
                placeholder="Initial Password (min 8)"
                type="password"
                value={newForm.adminPassword}
                onChange={(e) => setNewForm({ ...newForm, adminPassword: e.target.value })}
                className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800"
            >
              {createMutation.isPending ? 'Creating...' : 'Create Restaurant'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Assign Admin Modal */}
      <ModalDialog
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={`Assign Admin — ${assignTarget?.name ?? ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (assignTarget) assignAdminMutation.mutate({ id: assignTarget.id, data: adminForm });
          }}
          className="space-y-3"
        >
          <input
            required
            placeholder="Administrator Full Name"
            value={adminForm.fullName}
            onChange={(e) => setAdminForm({ ...adminForm, fullName: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="email"
            placeholder="Admin Email"
            value={adminForm.email}
            onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="password"
            placeholder="Password (min 8 chars)"
            value={adminForm.password}
            onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAssignTarget(null)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Assign Administrator
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Subscription Modal */}
      <ModalDialog
        open={Boolean(subTarget)}
        onClose={() => setSubTarget(null)}
        title={`Manage Subscription — ${subTarget?.name ?? ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (subTarget) updateSubMutation.mutate({ id: subTarget.id, data: subForm });
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium text-stone-600">Plan Tier</label>
            <select
              value={subForm.planCode}
              onChange={(e) =>
                setSubForm({ ...subForm, planCode: e.target.value as typeof subForm.planCode })
              }
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="TRIAL">TRIAL</option>
              <option value="STARTER">STARTER (Rs. 1,499/mo)</option>
              <option value="GROWTH">GROWTH (Rs. 2,999/mo)</option>
              <option value="ENTERPRISE">ENTERPRISE (Rs. 5,999/mo)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Subscription Status</label>
            <select
              value={subForm.status}
              onChange={(e) =>
                setSubForm({ ...subForm, status: e.target.value as typeof subForm.status })
              }
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="TRIALING">TRIALING</option>
              <option value="PAST_DUE">PAST_DUE</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSubTarget(null)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Update Subscription
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
