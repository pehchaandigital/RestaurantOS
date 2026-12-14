import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { apiFetch, getApiUrl, getStoredToken } from '../../lib/api';
import { useToast } from '../../lib/toast';
import type { RestaurantDashboardPayload } from './AdminLayout';

export function SettingsBrandingPage() {
  const { restaurantId = '' } = useParams();
  const { dashboard, refetchDashboard } = useOutletContext<{
    dashboard?: RestaurantDashboardPayload;
    refetchDashboard?: () => void;
  }>();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [profileForm, setProfileForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    city: '',
    state: '',
    gstin: '',
    logoUrl: '',
    coverImageUrl: '',
    brandPrimaryColor: '#1c1917',
    brandSecondaryColor: '#d97706',
    brandFont: 'Plus Jakarta Sans',
    customerMenuTheme: 'warm-bistro',
    subdomain: '',
    customDomain: '',
  });

  const [settingsForm, setSettingsForm] = useState({
    taxEnabled: true,
    taxLabel: 'GST',
    taxRatePercent: 5,
    serviceChargeEnabled: false,
    serviceChargePercent: 5,
    occupancyWarningMinutes: 45,
    occupancyOverdueMinutes: 60,
    allowUpiManual: true,
    allowOtherOfflinePayments: true,
    autoDeductInventoryOnAccept: false,
    kdsSoundEnabled: true,
    takeawayEnabled: true,
  });

  const [offerForm, setOfferForm] = useState({
    code: '',
    title: '',
    discountType: 'PERCENT' as 'PERCENT' | 'FLAT',
    discountValue: 10,
    minOrderAmount: 500,
  });

  const [supportForm, setSupportForm] = useState({
    subject: '',
    message: '',
    priority: 'MEDIUM' as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT',
  });

  useEffect(() => {
    if (dashboard?.restaurant) {
      const r = dashboard.restaurant;
      setProfileForm({
        name: r.name,
        phone: r.phone,
        email: r.email,
        address: r.address,
        city: r.city,
        state: r.state,
        gstin: r.gstin ?? '',
        logoUrl: r.logo_url ?? '',
        coverImageUrl: r.cover_image_url ?? '',
        brandPrimaryColor: r.brand_primary_color,
        brandSecondaryColor: r.brand_secondary_color,
        brandFont: r.brand_font,
        customerMenuTheme: r.customer_menu_theme,
        subdomain: r.subdomain ?? '',
        customDomain: r.custom_domain ?? '',
      });
    }
    if (dashboard?.settings) {
      const s = dashboard.settings;
      setSettingsForm({
        taxEnabled: s.tax_enabled,
        taxLabel: s.tax_label,
        taxRatePercent: Number(s.tax_rate_percent),
        serviceChargeEnabled: s.service_charge_enabled,
        serviceChargePercent: Number(s.service_charge_percent),
        occupancyWarningMinutes: s.occupancy_warning_minutes,
        occupancyOverdueMinutes: s.occupancy_overdue_minutes,
        allowUpiManual: s.allow_upi_manual,
        allowOtherOfflinePayments: s.allow_other_offline_payments,
        autoDeductInventoryOnAccept: s.auto_deduct_inventory_on_accept,
        kdsSoundEnabled: s.kds_sound_enabled,
        takeawayEnabled: s.takeaway_enabled,
      });
    }
  }, [dashboard]);

  const offersQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'offers'],
    queryFn: () =>
      apiFetch<{
        offers: Array<{
          id: string;
          code: string;
          title: string;
          discount_type: string;
          discount_value: number;
          is_active: boolean;
        }>;
      }>(`/restaurants/${restaurantId}/offers`),
    enabled: Boolean(restaurantId),
  });

  const saveProfileMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/profile`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...profileForm,
          gstin: profileForm.gstin || null,
          subdomain: profileForm.subdomain || null,
          customDomain: profileForm.customDomain || null,
        }),
      }),
    onSuccess: () => {
      pushToast({ title: 'Restaurant profile & branding updated', variant: 'success' });
      refetchDashboard?.();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const saveSettingsMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...settingsForm,
          taxRatePercent: Number(settingsForm.taxRatePercent),
          serviceChargePercent: Number(settingsForm.serviceChargePercent),
          occupancyWarningMinutes: Number(settingsForm.occupancyWarningMinutes),
          occupancyOverdueMinutes: Number(settingsForm.occupancyOverdueMinutes),
        }),
      }),
    onSuccess: () => {
      pushToast({ title: 'Operational settings saved', variant: 'success' });
      refetchDashboard?.();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const createOfferMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/offers`, {
        method: 'POST',
        body: JSON.stringify({
          ...offerForm,
          discountValue: Number(offerForm.discountValue),
          minOrderAmount: Number(offerForm.minOrderAmount),
        }),
      }),
    onSuccess: () => {
      pushToast({ title: 'Promo offer created', variant: 'success' });
      setOfferForm({ code: '', title: '', discountType: 'PERCENT', discountValue: 10, minOrderAmount: 500 });
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId, 'offers'] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const submitSupportMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/support-requests`, {
        method: 'POST',
        body: JSON.stringify(supportForm),
      }),
    onSuccess: () => {
      pushToast({ title: 'Support ticket sent to Pehchaan Digital', variant: 'success' });
      setSupportForm({ subject: '', message: '', priority: 'MEDIUM' });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const uploadAsset = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'logoUrl' | 'coverImageUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(getApiUrl(`/restaurants/${restaurantId}/upload`), {
      method: 'POST',
      headers: { Authorization: `Bearer ${getStoredToken() ?? ''}` },
      body: form,
    });
    const json = await res.json();
    if (res.ok) {
      setProfileForm((p) => ({ ...p, [target]: json.url }));
      pushToast({ title: 'Asset uploaded', variant: 'success' });
    } else {
      pushToast({ title: json?.error?.message || 'Upload failed', variant: 'error' });
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-extrabold text-stone-900">
          Restaurant Settings &amp; White-Label Branding
        </h1>
        <p className="text-sm text-stone-500">
          Branding mode:{' '}
          <strong>
            {dashboard?.restaurant.branding_mode === 'WHITE_LABEL'
              ? 'MODE B: WHITE-LABEL'
              : 'MODE A: PEHCHAAN BRANDED'}
          </strong>{' '}
          (managed by Pehchaan Digital Super Admin)
        </p>
      </div>

      {/* Profile & White-Label Theme */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveProfileMutation.mutate();
        }}
        className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6"
      >
        <h2 className="text-lg font-bold">Profile, GSTIN &amp; Storefront Theme</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-stone-600">Restaurant Name</label>
            <input
              value={profileForm.name}
              onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Contact Phone</label>
            <input
              value={profileForm.phone}
              onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">GSTIN (Optional)</label>
            <input
              value={profileForm.gstin}
              onChange={(e) => setProfileForm({ ...profileForm, gstin: e.target.value })}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-stone-600">Address</label>
            <input
              value={profileForm.address}
              onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Customer Menu Theme</label>
            <select
              value={profileForm.customerMenuTheme}
              onChange={(e) =>
                setProfileForm({ ...profileForm, customerMenuTheme: e.target.value })
              }
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="warm-bistro">Warm Bistro</option>
              <option value="modern-minimal">Modern Minimal</option>
              <option value="royal-spice">Royal Spice</option>
              <option value="midnight-lounge">Midnight Lounge (Dark)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Approved Font</label>
            <select
              value={profileForm.brandFont}
              onChange={(e) => setProfileForm({ ...profileForm, brandFont: e.target.value })}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="Plus Jakarta Sans">Plus Jakarta Sans</option>
              <option value="Inter">Inter</option>
              <option value="Outfit">Outfit</option>
              <option value="Playfair Display">Playfair Display</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Primary Brand Color</label>
            <input
              type="color"
              value={profileForm.brandPrimaryColor}
              onChange={(e) =>
                setProfileForm({ ...profileForm, brandPrimaryColor: e.target.value })
              }
              className="mt-1 h-10 w-full rounded-xl border border-stone-300 p-1"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Accent Color</label>
            <input
              type="color"
              value={profileForm.brandSecondaryColor}
              onChange={(e) =>
                setProfileForm({ ...profileForm, brandSecondaryColor: e.target.value })
              }
              className="mt-1 h-10 w-full rounded-xl border border-stone-300 p-1"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Logo Asset</label>
            <div className="mt-1 flex gap-2">
              <input
                value={profileForm.logoUrl}
                onChange={(e) => setProfileForm({ ...profileForm, logoUrl: e.target.value })}
                className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-xs"
              />
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold">
                <Upload className="h-3.5 w-3.5" />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void uploadAsset(e, 'logoUrl')}
                />
              </label>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Custom Subdomain</label>
            <input
              value={profileForm.subdomain}
              onChange={(e) => setProfileForm({ ...profileForm, subdomain: e.target.value })}
              placeholder="my-restaurant"
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">
              Custom Domain (Future-Ready)
            </label>
            <input
              value={profileForm.customDomain}
              onChange={(e) => setProfileForm({ ...profileForm, customDomain: e.target.value })}
              placeholder="order.myrestaurant.in"
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
        <button
          type="submit"
          className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Save Profile &amp; Theme
        </button>
      </form>

      {/* Operational Settings */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveSettingsMutation.mutate();
        }}
        className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6"
      >
        <h2 className="text-lg font-bold">Taxes, Occupancy Timers &amp; POS Controls</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-xs font-medium text-stone-600">Tax Label</label>
            <input
              value={settingsForm.taxLabel}
              onChange={(e) => setSettingsForm({ ...settingsForm, taxLabel: e.target.value })}
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">Tax Rate (%)</label>
            <input
              type="number"
              step="0.5"
              value={settingsForm.taxRatePercent}
              onChange={(e) =>
                setSettingsForm({ ...settingsForm, taxRatePercent: Number(e.target.value) })
              }
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">
              Occupancy Warning (mins)
            </label>
            <select
              value={settingsForm.occupancyWarningMinutes}
              onChange={(e) =>
                setSettingsForm({
                  ...settingsForm,
                  occupancyWarningMinutes: Number(e.target.value),
                })
              }
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              {[30, 45, 60, 90].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-600">
              Occupancy Overdue (mins)
            </label>
            <select
              value={settingsForm.occupancyOverdueMinutes}
              onChange={(e) =>
                setSettingsForm({
                  ...settingsForm,
                  occupancyOverdueMinutes: Number(e.target.value),
                })
              }
              className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              {[45, 60, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-sm">
          {(
            [
              ['taxEnabled', 'Enable Tax Calculation'],
              ['serviceChargeEnabled', 'Enable Dine-In Service Charge'],
              ['allowUpiManual', 'Allow Staff-Verified Manual UPI'],
              ['allowOtherOfflinePayments', 'Allow Offline Card/Other Payments'],
              ['autoDeductInventoryOnAccept', 'Auto-Deduct Recipe Stock on Order Accept'],
              ['takeawayEnabled', 'Allow Customer Takeaway Orders'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(settingsForm[key])}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, [key]: e.target.checked })
                }
              />
              {label}
            </label>
          ))}
        </div>

        <button
          type="submit"
          className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Save Operational Settings
        </button>
      </form>

      {/* Offers & Support */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-bold">Promo Codes &amp; Offers</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createOfferMutation.mutate();
            }}
            className="mt-3 grid gap-2 sm:grid-cols-2"
          >
            <input
              required
              placeholder="CODE (e.g. FEST20)"
              value={offerForm.code}
              onChange={(e) => setOfferForm({ ...offerForm, code: e.target.value.toUpperCase() })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Offer Title"
              value={offerForm.title}
              onChange={(e) => setOfferForm({ ...offerForm, title: e.target.value })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <select
              value={offerForm.discountType}
              onChange={(e) =>
                setOfferForm({
                  ...offerForm,
                  discountType: e.target.value as 'PERCENT' | 'FLAT',
                })
              }
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="PERCENT">Percentage (%)</option>
              <option value="FLAT">Flat INR (Rs.)</option>
            </select>
            <input
              type="number"
              required
              value={offerForm.discountValue}
              onChange={(e) =>
                setOfferForm({ ...offerForm, discountValue: Number(e.target.value) })
              }
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="sm:col-span-2 rounded-xl bg-stone-900 py-2 text-xs font-semibold text-white"
            >
              Add Offer
            </button>
          </form>
          <div className="mt-4 space-y-2 text-sm">
            {offersQuery.data?.offers.map((o) => (
              <div key={o.id} className="flex justify-between rounded-xl bg-stone-50 px-3 py-2">
                <span>
                  <strong>{o.code}</strong> &bull; {o.title}
                </span>
                <span className="text-xs font-semibold text-emerald-700">
                  {o.is_active ? 'Active' : 'Inactive'}
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-6">
          <h2 className="text-base font-bold">Contact Pehchaan Digital Support</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitSupportMutation.mutate();
            }}
            className="mt-3 space-y-3"
          >
            <input
              required
              placeholder="Subject"
              value={supportForm.subject}
              onChange={(e) => setSupportForm({ ...supportForm, subject: e.target.value })}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <textarea
              required
              rows={3}
              placeholder="Describe your request or hardware setup question..."
              value={supportForm.message}
              onChange={(e) => setSupportForm({ ...supportForm, message: e.target.value })}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Submit Support Ticket
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
