import { useMutation, useQuery } from '@tanstack/react-query';
import { calculateOrderTotals, formatINR } from '@pehchaan/shared';
import {
  BellRing,
  Check,
  Droplets,
  Lock,
  Minus,
  Plus,
  QrCode,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { DemoBanner, ErrorBanner } from '../components/ui/DemoBanner';
import { ModalDialog } from '../components/ui/ModalDialog';
import { StatusBadge } from '../components/ui/StatusBadge';
import { apiFetch } from '../lib/api';
import { useTableRealtime } from '../lib/realtime';
import { useToast } from '../lib/toast';
import { createIdempotencyKey } from '../lib/utils';

interface MenuVariant {
  id: string;
  name: string;
  price_delta: number;
  is_default: boolean;
}

interface MenuAddon {
  id: string;
  name: string;
  price: number;
}

interface MenuItem {
  id: string;
  category_id: string;
  name: string;
  description: string;
  image_url: string | null;
  base_price: number;
  food_type: 'VEG' | 'VEGAN' | 'NON_VEG' | 'EGG';
  prep_time_minutes: number;
  is_available: boolean;
  is_featured: boolean;
  variants: MenuVariant[];
  addons: MenuAddon[];
}

interface CartLine {
  key: string;
  menuItem: MenuItem;
  variant: MenuVariant | null;
  addons: MenuAddon[];
  quantity: number;
  specialInstructions: string;
}

const THEME_CLASSES: Record<string, string> = {
  'warm-bistro': 'bg-stone-50 text-stone-900',
  'modern-minimal': 'bg-white text-zinc-900',
  'royal-spice': 'bg-amber-50/40 text-stone-900',
  'midnight-lounge': 'bg-zinc-950 text-zinc-100',
};

function FoodTypeDot({ type }: { type: MenuItem['food_type'] }) {
  const color =
    type === 'VEG' || type === 'VEGAN'
      ? 'border-emerald-600 text-emerald-600'
      : type === 'EGG'
      ? 'border-amber-600 text-amber-600'
      : 'border-red-600 text-red-600';
  const dot =
    type === 'VEG' || type === 'VEGAN'
      ? 'bg-emerald-600'
      : type === 'EGG'
      ? 'bg-amber-600'
      : 'bg-red-600';
  return (
    <span
      title={type}
      className={`inline-flex h-4 w-4 items-center justify-center rounded-sm border ${color}`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
    </span>
  );
}

export function PublicMenuPage({ defaultSlug }: { defaultSlug?: string }) {
  const params = useParams();
  const slug = params.slug || defaultSlug || 'the-urban-fork';
  const [searchParams] = useSearchParams();
  const tableParam = searchParams.get('table');
  const tokenParam = searchParams.get('token');
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const sessionKey = `pehchaan_table_session_${slug}`;
  const [tableSessionToken, setTableSessionToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`pehchaan_table_session_${slug}`);
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      setTableSessionToken(localStorage.getItem(sessionKey));
    } catch {
      setTableSessionToken(null);
    }
  }, [sessionKey]);

  const menuQuery = useQuery({
    queryKey: ['public-menu', slug, tableParam, tokenParam],
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (tableParam) qs.set('table', tableParam);
      if (tokenParam) qs.set('token', tokenParam);
      const qStr = qs.toString() ? `?${qs.toString()}` : '';
      let storedToken: string | null = null;
      try {
        storedToken = localStorage.getItem(sessionKey);
      } catch {
        storedToken = null;
      }

      const res = await apiFetch<{
        restaurant: {
          id: string;
          name: string;
          slug: string;
          is_demo: boolean;
          branding_mode: 'PEHCHAAN_BRANDED' | 'WHITE_LABEL';
          logo_url: string | null;
          cover_image_url: string | null;
          brand_primary_color: string;
          brand_secondary_color: string;
          brand_font: string;
          customer_menu_theme: string;
          address: string;
          city: string;
          phone: string;
        };
        settings: {
          tax_enabled: boolean;
          tax_label: string;
          tax_rate_percent: number;
          service_charge_enabled: boolean;
          service_charge_percent: number;
          takeaway_enabled: boolean;
        };
        platformSettings: {
          platform_name: string;
          powered_by_text: string;
        } | null;
        table: {
          id: string;
          table_number: string;
          display_label: string;
          floor_section: string;
          capacity: number;
          status: string;
        } | null;
        tableSessionToken: string | null;
        sessionConflict: {
          lockedTableId: string;
          lockedTableNumber: string;
          attemptedTableNumber: string;
          message: string;
        } | null;
        offers: Array<{
          code: string;
          title: string;
          discount_type: 'PERCENT' | 'FLAT';
          discount_value: number;
          min_order_amount: number;
        }>;
        categories: Array<{ id: string; name: string; description: string | null }>;
        items: MenuItem[];
        tableOrders?: Array<{
          id: string;
          order_number: string;
          status: string;
          grand_total: number;
          payment_status: string;
          payment_method: string | null;
          created_at: string;
          items: Array<{
            id: string;
            item_name_snapshot: string;
            variant_name_snapshot: string | null;
            quantity: number;
            line_total: string | number;
          }>;
        }>;
        tableRunningTotal?: number;
      }>(`/public/restaurants/${slug}${qStr}`, {
        skipAuth: true,
        headers: storedToken ? { 'X-Table-Session': storedToken } : undefined,
      });

      if (res.tableSessionToken && tableParam && !res.sessionConflict) {
        try {
          localStorage.setItem(sessionKey, res.tableSessionToken);
        } catch {
          // ignore
        }
        setTableSessionToken(res.tableSessionToken);
      } else if (!res.tableSessionToken && storedToken) {
        try {
          localStorage.removeItem(sessionKey);
        } catch {
          // ignore
        }
        setTableSessionToken(null);
      }

      return res;
    },
    refetchInterval: tableParam || tableSessionToken ? 8000 : false,
  });

  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState<string>('ALL');
  const [dietFilter, setDietFilter] = useState<string>('ALL');

  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [itemInstructions, setItemInstructions] = useState('');

  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  const [orderType, setOrderType] = useState<'DINE_IN' | 'TAKEAWAY'>('DINE_IN');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderInstructions, setOrderInstructions] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey('cust'));

  const data = menuQuery.data;
  const activeTable = data?.table ?? null;
  const effectiveTableId = activeTable?.id || '';
  useTableRealtime(activeTable?.id, slug);
  const tableOrders = data?.tableOrders ?? [];
  const tableRunningTotal = Number(data?.tableRunningTotal ?? 0);

  useEffect(() => {
    if (!activeTable && data?.settings?.takeaway_enabled) {
      setOrderType('TAKEAWAY');
    } else if (activeTable) {
      setOrderType('DINE_IN');
    }
  }, [activeTable, data?.settings?.takeaway_enabled]);

  const openCustomizer = (item: MenuItem) => {
    const defVariant = item.variants.find((v) => v.is_default) ?? item.variants[0] ?? null;
    setCustomizingItem(item);
    setSelectedVariantId(defVariant?.id ?? null);
    setSelectedAddonIds([]);
    setItemInstructions('');
  };

  const addConfiguredItemToCart = () => {
    if (!customizingItem) return;
    const variant =
      customizingItem.variants.find((v) => v.id === selectedVariantId) ?? null;
    const addons = customizingItem.addons.filter((a) => selectedAddonIds.includes(a.id));
    const key = `${customizingItem.id}::${variant?.id ?? 'base'}::${addons
      .map((a) => a.id)
      .sort()
      .join(',')}::${itemInstructions.trim()}`;

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        {
          key,
          menuItem: customizingItem,
          variant,
          addons,
          quantity: 1,
          specialInstructions: itemInstructions.trim(),
        },
      ];
    });
    pushToast({ title: `Added ${customizingItem.name} to cart`, variant: 'success' });
    setCustomizingItem(null);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.key === key ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const adjustItemCardQty = (itemId: string, delta: number) => {
    setCart((prev) => {
      let targetIdx = -1;
      for (let i = prev.length - 1; i >= 0; i -= 1) {
        if (prev[i]?.menuItem.id === itemId) {
          targetIdx = i;
          break;
        }
      }
      if (targetIdx < 0) return prev;
      return prev
        .map((c, idx) => (idx === targetIdx ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0);
    });
  };

  const filteredItems = useMemo(() => {
    if (!data) return [];
    return data.items.filter((item) => {
      if (selectedCat !== 'ALL' && item.category_id !== selectedCat) return false;
      if (dietFilter !== 'ALL' && item.food_type !== dietFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (
          !item.name.toLowerCase().includes(q) &&
          !item.description.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [data, selectedCat, dietFilter, search]);

  const totalsPreview = useMemo(() => {
    if (!data) return null;
    const lines = cart.map((c) => ({
      unitPrice: Number(c.menuItem.base_price) + Number(c.variant?.price_delta ?? 0),
      quantity: c.quantity,
      addonsTotalPerUnit: c.addons.reduce((s, a) => s + Number(a.price), 0),
    }));
    const rawSub = lines.reduce(
      (s, l) => s + (l.unitPrice + l.addonsTotalPerUnit) * l.quantity,
      0
    );
    const matchedOffer = data.offers.find(
      (o) => o.code.toUpperCase() === promoCode.trim().toUpperCase()
    );
    const discountAmount =
      matchedOffer && rawSub >= Number(matchedOffer.min_order_amount)
        ? matchedOffer.discount_type === 'PERCENT'
          ? (rawSub * Number(matchedOffer.discount_value)) / 100
          : Number(matchedOffer.discount_value)
        : 0;

    return calculateOrderTotals({
      lines,
      discountAmount,
      taxEnabled: Boolean(data.settings?.tax_enabled),
      taxRatePercent: Number(data.settings?.tax_rate_percent ?? 5),
      serviceChargeEnabled:
        orderType === 'DINE_IN' && Boolean(data.settings?.service_charge_enabled),
      serviceChargePercent: Number(data.settings?.service_charge_percent ?? 0),
    });
  }, [cart, data, promoCode, orderType]);

  const submitOrderMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ order: { id: string; order_number: string } }>(
        `/public/restaurants/${slug}/orders`,
        {
          method: 'POST',
          skipAuth: true,
          headers: tableSessionToken ? { 'X-Table-Session': tableSessionToken } : undefined,
          body: JSON.stringify({
            orderType,
            tableId: orderType === 'DINE_IN' ? effectiveTableId : null,
            qrToken: orderType === 'DINE_IN' ? tokenParam : null,
            idempotencyKey,
            customerName: customerName.trim() || undefined,
            customerPhone: customerPhone.trim() || undefined,
            specialInstructions: orderInstructions.trim() || undefined,
            discountCode: promoCode.trim() || undefined,
            items: cart.map((c) => ({
              menuItemId: c.menuItem.id,
              variantId: c.variant?.id ?? null,
              addonIds: c.addons.map((a) => a.id),
              quantity: c.quantity,
              specialInstructions: c.specialInstructions || undefined,
            })),
          }),
        }
      ),
    onSuccess: (res) => {
      setCart([]);
      setCartOpen(false);
      setIdempotencyKey(createIdempotencyKey('cust'));
      pushToast({
        title: `Order ${res.order.order_number} placed!`,
        variant: 'success',
      });
      navigate(defaultSlug ? `/menu/order/${res.order.id}` : `/r/${slug}/order/${res.order.id}`);
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const serviceRequestMutation = useMutation({
    mutationFn: (requestType: 'WAITER' | 'WATER' | 'BILL') =>
      apiFetch(`/public/restaurants/${slug}/service-requests`, {
        method: 'POST',
        skipAuth: true,
        headers: tableSessionToken ? { 'X-Table-Session': tableSessionToken } : undefined,
        body: JSON.stringify({
          tableId: effectiveTableId,
          qrToken: tokenParam || undefined,
          requestType,
        }),
      }),
    onSuccess: (_res, requestType) => {
      pushToast({
        title: `${requestType} request sent to your waiter`,
        variant: 'success',
      });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  if (menuQuery.isLoading) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <div className="h-44 animate-pulse rounded-3xl bg-stone-200" />
        <div className="mt-6 space-y-4">
          <div className="h-24 animate-pulse rounded-2xl bg-stone-200" />
          <div className="h-24 animate-pulse rounded-2xl bg-stone-200" />
        </div>
      </div>
    );
  }

  if (menuQuery.isError || !data) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <ErrorBanner
          message={
            menuQuery.error instanceof Error
              ? menuQuery.error.message
              : 'Unable to load restaurant menu'
          }
          onRetry={() => void menuQuery.refetch()}
        />
        <Link to="/" className="mt-4 inline-block text-sm font-medium underline">
          Return to Pehchaan OS Home
        </Link>
      </div>
    );
  }

  const { restaurant } = data;
  const isDarkTheme = restaurant.customer_menu_theme === 'midnight-lounge';
  const themeBg = THEME_CLASSES[restaurant.customer_menu_theme] || THEME_CLASSES['warm-bistro'];
  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);

  return (
    <div
      className={`min-h-[100dvh] pb-28 ${themeBg}`}
      style={{ fontFamily: `"${restaurant.brand_font}", "Plus Jakarta Sans", sans-serif` }}
    >
      <DemoBanner isDemo={restaurant.is_demo} />

      {/* Cover & Brand Header */}
      <header className="relative">
        <div className="relative z-0 h-40 w-full overflow-hidden bg-stone-900 sm:h-52">
          <img
            src={restaurant.cover_image_url || '/demo-assets/urban-fork-cover.svg'}
            alt={`${restaurant.name} cover`}
            className="h-full w-full object-cover"
          />
        </div>
        <div className="relative z-10 mx-auto -mt-12 max-w-4xl px-4">
          <div
            className={`rounded-3xl border p-5 shadow-xl ${
              isDarkTheme
                ? 'border-zinc-800 bg-zinc-900 text-zinc-100'
                : 'border-stone-200 bg-white text-stone-900'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <img
                  src={restaurant.logo_url || '/demo-assets/urban-fork-logo.svg'}
                  alt={`${restaurant.name} logo`}
                  className="h-14 w-14 rounded-2xl border border-stone-200 bg-white object-cover"
                />
                <div>
                  <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">
                    {restaurant.name}
                  </h1>
                  <p className="text-xs opacity-75">
                    {restaurant.address}, {restaurant.city}
                  </p>
                </div>
              </div>

              {activeTable ? (
                <div
                  className="inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-bold text-white shadow-xs"
                  style={{ backgroundColor: restaurant.brand_secondary_color }}
                >
                  <Lock className="h-3.5 w-3.5" />
                  Ordering from {activeTable.display_label}
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950">
                  <QrCode className="h-3.5 w-3.5 text-amber-700" />
                  Scan your Table QR to Order Dine-In
                </div>
              )}
            </div>

            {data.sessionConflict && (
              <div
                role="alert"
                className="mt-4 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-medium text-red-900"
              >
                {data.sessionConflict.message}
              </div>
            )}

            {/* Quick Waiter Assistance Bar */}
            {effectiveTableId && (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-stone-200/40 pt-3.5">
                <span className="text-xs font-medium opacity-70">Quick Table Service:</span>
                <button
                  type="button"
                  onClick={() => serviceRequestMutation.mutate('WAITER')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-stone-300/60 px-3 py-1 text-xs font-medium hover:bg-amber-500/10"
                >
                  <BellRing className="h-3.5 w-3.5 text-amber-600" /> Call Waiter
                </button>
                <button
                  type="button"
                  onClick={() => serviceRequestMutation.mutate('WATER')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-stone-300/60 px-3 py-1 text-xs font-medium hover:bg-sky-500/10"
                >
                  <Droplets className="h-3.5 w-3.5 text-sky-600" /> Request Water
                </button>
                <button
                  type="button"
                  onClick={() => serviceRequestMutation.mutate('BILL')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-stone-300/60 px-3 py-1 text-xs font-medium hover:bg-emerald-500/10"
                >
                  <Receipt className="h-3.5 w-3.5 text-emerald-600" /> Request Bill
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto mt-6 max-w-4xl px-4">
        {/* Live Table Food & Order Status */}
        {activeTable && tableOrders.length > 0 && (
          <section
            aria-label={`Live food status for ${activeTable.display_label}`}
            className={`mb-6 rounded-3xl border p-4 sm:p-5 ${
              isDarkTheme
                ? 'border-amber-500/30 bg-zinc-900/90 text-white'
                : 'border-amber-200 bg-amber-50/70 text-stone-900'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold sm:text-base">
                  Current Orders for {activeTable.display_label}
                </h2>
                <p className="text-xs opacity-70">
                  Live kitchen &amp; serving status • {tableOrders.length} order
                  {tableOrders.length > 1 ? 's' : ''} this session
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] uppercase tracking-wide opacity-65">Running Total</p>
                <p className="text-base font-extrabold">{formatINR(tableRunningTotal)}</p>
              </div>
            </div>

            <div className="mt-3 space-y-2.5">
              {tableOrders.map((ord) => (
                <div
                  key={ord.id}
                  className={`rounded-2xl border p-3 text-xs sm:text-sm ${
                    isDarkTheme
                      ? 'border-zinc-800 bg-zinc-950/60'
                      : 'border-stone-200/80 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold">{ord.order_number}</span>
                      <StatusBadge status={ord.status} />
                      <StatusBadge status={ord.payment_status} />
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-bold">{formatINR(Number(ord.grand_total))}</span>
                      <Link
                        to={defaultSlug ? `/menu/order/${ord.id}` : `/r/${slug}/order/${ord.id}`}
                        className="font-semibold text-amber-700 underline-offset-2 hover:underline"
                      >
                        Track
                      </Link>
                    </div>
                  </div>
                  {ord.items && ord.items.length > 0 && (
                    <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs opacity-80">
                      {ord.items.map((item) => (
                        <li key={item.id}>
                          {item.quantity}&times; {item.item_name_snapshot}
                          {item.variant_name_snapshot ? ` (${item.variant_name_snapshot})` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Search & Dietary Filters */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 opacity-50" />
            <input
              type="search"
              aria-label="Search menu items"
              placeholder="Search dishes, biryani, paneer, coolers..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`w-full rounded-2xl border py-2.5 pl-10 pr-4 text-sm ${
                isDarkTheme
                  ? 'border-zinc-700 bg-zinc-900 text-white'
                  : 'border-stone-200 bg-white text-stone-900'
              }`}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'VEG', 'VEGAN', 'NON_VEG'] as const).map((diet) => (
              <button
                key={diet}
                type="button"
                onClick={() => setDietFilter(diet)}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  dietFilter === diet
                    ? 'border-amber-600 bg-amber-600 text-white'
                    : isDarkTheme
                    ? 'border-zinc-700 bg-zinc-900 text-zinc-300'
                    : 'border-stone-200 bg-white text-stone-700'
                }`}
              >
                {diet === 'ALL' ? 'All' : diet.replace('_', '-')}
              </button>
            ))}
          </div>
        </div>

        {/* Category Pills */}
        <div className="mt-4 flex gap-2 overflow-x-auto pb-2">
          <button
            type="button"
            onClick={() => setSelectedCat('ALL')}
            className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold ${
              selectedCat === 'ALL'
                ? 'bg-stone-900 text-white'
                : 'border border-stone-300/60 bg-white/80 text-stone-700'
            }`}
          >
            All Categories
          </button>
          {data.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCat(cat.id)}
              className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold ${
                selectedCat === cat.id
                  ? 'bg-stone-900 text-white'
                  : 'border border-stone-300/60 bg-white/80 text-stone-700'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* Active Offers Strip */}
        {data.offers.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {data.offers.map((o) => (
              <button
                key={o.code}
                type="button"
                onClick={() => {
                  setPromoCode(o.code);
                  pushToast({ title: `Promo ${o.code} selected for checkout`, variant: 'info' });
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-900"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                <strong>{o.code}</strong>: {o.title}
              </button>
            ))}
          </div>
        )}

        {/* Menu Grid */}
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {filteredItems.map((item) => {
            const itemCartQty = cart
              .filter((c) => c.menuItem.id === item.id)
              .reduce((sum, c) => sum + c.quantity, 0);

            return (
              <article
                key={item.id}
                className={`flex gap-3.5 rounded-2xl border p-4 transition ${
                  isDarkTheme
                    ? 'border-zinc-800 bg-zinc-900'
                    : 'border-stone-200 bg-white shadow-xs'
                } ${!item.is_available ? 'opacity-60' : ''}`}
              >
                <img
                  src={item.image_url || '/demo-assets/dish-curry.svg'}
                  alt={item.name}
                  className="h-24 w-24 shrink-0 rounded-xl object-cover"
                />
                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <FoodTypeDot type={item.food_type} />
                      {item.is_featured && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          Chef&apos;s Pick
                        </span>
                      )}
                    </div>
                    <h2 className="mt-1 text-base font-bold leading-snug">{item.name}</h2>
                    <p className="mt-0.5 line-clamp-2 text-xs opacity-70">{item.description}</p>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-sm font-bold">{formatINR(Number(item.base_price))}</span>
                    {item.is_available && itemCartQty > 0 ? (
                      <div className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white p-0.5 text-stone-900 shadow-2xs">
                        <button
                          type="button"
                          onClick={() => adjustItemCardQty(item.id, -1)}
                          aria-label={`Decrease ${item.name} quantity`}
                          className="rounded-lg p-1.5 text-stone-700 hover:bg-stone-100"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span
                          aria-label={`${item.name} quantity`}
                          className="min-w-6 text-center text-xs font-extrabold tabular-nums"
                        >
                          {itemCartQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustItemCardQty(item.id, 1)}
                          aria-label={`Increase ${item.name} quantity`}
                          className="rounded-lg p-1.5 text-white"
                          style={{ backgroundColor: restaurant.brand_secondary_color }}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!item.is_available}
                        onClick={() => openCustomizer(item)}
                        className="rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white disabled:bg-stone-400"
                        style={{
                          backgroundColor: item.is_available
                            ? restaurant.brand_secondary_color
                            : undefined,
                        }}
                      >
                        {item.is_available ? '+ Add' : 'Sold Out'}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Mode A vs Mode B Branding Footer */}
        <footer className="mt-12 border-t border-stone-200/60 pt-6 text-center text-xs opacity-70">
          {restaurant.branding_mode === 'PEHCHAAN_BRANDED' ? (
            <p>
              <strong>{data.platformSettings?.platform_name || 'Pehchaan Restaurant OS'}</strong>{' '}
              &bull; {data.platformSettings?.powered_by_text || 'Powered by Pehchaan Digital'}
            </p>
          ) : (
            <p>&copy; {new Date().getFullYear()} {restaurant.name}. All rights reserved.</p>
          )}
        </footer>
      </main>

      {/* Floating Cart Button */}
      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-30 mx-auto max-w-md px-4">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex w-full items-center justify-between rounded-2xl px-5 py-3.5 text-white shadow-xl"
            style={{ backgroundColor: restaurant.brand_primary_color }}
          >
            <span className="flex items-center gap-2 text-sm font-bold">
              <ShoppingBag className="h-4 w-4" />
              {cartCount} {cartCount === 1 ? 'Item' : 'Items'} in Cart
            </span>
            <span className="text-sm font-extrabold">
              {totalsPreview ? formatINR(totalsPreview.grandTotal) : ''} &rarr;
            </span>
          </button>
        </div>
      )}

      {/* Item Variant & Addon Customizer Dialog */}
      <ModalDialog
        open={Boolean(customizingItem)}
        onClose={() => setCustomizingItem(null)}
        title={customizingItem?.name || ''}
        subtitle={customizingItem?.description}
      >
        {customizingItem && (
          <div className="space-y-5">
            {customizingItem.variants.length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-stone-500">
                  Select Size / Portion
                </p>
                <div className="mt-2 space-y-2">
                  {customizingItem.variants.map((v) => (
                    <label
                      key={v.id}
                      className="flex cursor-pointer items-center justify-between rounded-xl border border-stone-200 p-3 hover:bg-stone-50"
                    >
                      <span className="flex items-center gap-2.5 text-sm font-medium">
                        <input
                          type="radio"
                          name="variant"
                          checked={selectedVariantId === v.id}
                          onChange={() => setSelectedVariantId(v.id)}
                        />
                        {v.name}
                      </span>
                      <span className="text-sm font-semibold">
                        {formatINR(Number(customizingItem.base_price) + Number(v.price_delta))}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {customizingItem.addons.length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-stone-500">
                  Add-ons
                </p>
                <div className="mt-2 space-y-2">
                  {customizingItem.addons.map((a) => {
                    const checked = selectedAddonIds.includes(a.id);
                    return (
                      <label
                        key={a.id}
                        className="flex cursor-pointer items-center justify-between rounded-xl border border-stone-200 p-3 hover:bg-stone-50"
                      >
                        <span className="flex items-center gap-2.5 text-sm font-medium">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedAddonIds((prev) =>
                                checked ? prev.filter((x) => x !== a.id) : [...prev, a.id]
                              )
                            }
                          />
                          {a.name}
                        </span>
                        <span className="text-sm font-semibold">+{formatINR(Number(a.price))}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-stone-500">
                Special Instructions (Optional)
              </label>
              <input
                placeholder="e.g., Less spicy, no onion/garlic"
                value={itemInstructions}
                onChange={(e) => setItemInstructions(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="button"
              onClick={addConfiguredItemToCart}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 py-3 text-sm font-bold text-white hover:bg-stone-800"
            >
              <Check className="h-4 w-4" /> Add to Order
            </button>
          </div>
        )}
      </ModalDialog>

      {/* Cart & Checkout Dialog */}
      <ModalDialog
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title="Your Order Summary"
        subtitle={`${restaurant.name}${activeTable ? ` • Ordering from ${activeTable.display_label}` : ''}`}
      >
        <div className="space-y-4">
          {activeTable ? (
            <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-amber-700" />
                Ordering from {activeTable.display_label} ({activeTable.floor_section})
              </span>
              <span className="text-[11px] uppercase tracking-wider text-amber-700">Locked</span>
            </div>
          ) : (
            data.settings?.takeaway_enabled && (
              <div className="rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs text-stone-700">
                <strong>Takeaway Order:</strong> To place a Dine-In order, scan the QR code on your table.
              </div>
            )
          )}

          <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 p-3">
            {cart.map((c) => {
              const unit =
                Number(c.menuItem.base_price) +
                Number(c.variant?.price_delta ?? 0) +
                c.addons.reduce((s, a) => s + Number(a.price), 0);
              return (
                <div key={c.key} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{c.menuItem.name}</p>
                    {c.variant && <p className="text-xs text-stone-500">{c.variant.name}</p>}
                    {c.addons.length > 0 && (
                      <p className="text-xs text-stone-500">
                        + {c.addons.map((a) => a.name).join(', ')}
                      </p>
                    )}
                    <p className="text-xs font-medium text-stone-700">
                      {formatINR(unit * c.quantity)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Decrease quantity for ${c.menuItem.name}`}
                      onClick={() => updateCartQty(c.key, -1)}
                      className="rounded-lg border border-stone-300 p-1"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-5 text-center text-sm font-bold">{c.quantity}</span>
                    <button
                      type="button"
                      aria-label={`Increase quantity for ${c.menuItem.name}`}
                      onClick={() => updateCartQty(c.key, 1)}
                      className="rounded-lg border border-stone-300 p-1"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {orderType === 'DINE_IN' && !activeTable && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-950">
              Please scan the QR code on your table to place a Dine-In order.
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-stone-600">
                Your Name {orderType === 'TAKEAWAY' ? '(Required)' : '(Optional)'}
              </label>
              <input
                required={orderType === 'TAKEAWAY'}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Aarav"
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">
                Phone Number {orderType === 'TAKEAWAY' ? '(Required)' : '(Optional)'}
              </label>
              <input
                required={orderType === 'TAKEAWAY'}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+91 98..."
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {orderType === 'DINE_IN' && !activeTable && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-950">
              Please scan the QR code on your table to place a Dine-In order.
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              placeholder="Promo code (e.g. WELCOME10)"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value)}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Kitchen notes (optional)"
              value={orderInstructions}
              onChange={(e) => setOrderInstructions(e.target.value)}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>

          {totalsPreview && (
            <div className="space-y-1.5 rounded-xl bg-stone-50 p-3.5 text-sm">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal</span>
                <span>{formatINR(totalsPreview.subtotal)}</span>
              </div>
              {totalsPreview.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span>-{formatINR(totalsPreview.discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-stone-600">
                <span>
                  {data.settings?.tax_label || 'GST'} ({data.settings?.tax_rate_percent ?? 5}%)
                </span>
                <span>{formatINR(totalsPreview.taxAmount)}</span>
              </div>
              {totalsPreview.serviceChargeAmount > 0 && (
                <div className="flex justify-between text-stone-600">
                  <span>Service Charge</span>
                  <span>{formatINR(totalsPreview.serviceChargeAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-stone-200 pt-2 text-base font-extrabold text-stone-900">
                <span>Grand Total</span>
                <span>{formatINR(totalsPreview.grandTotal)}</span>
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={
              submitOrderMutation.isPending ||
              cart.length === 0 ||
              (orderType === 'DINE_IN' && !effectiveTableId)
            }
            onClick={() => submitOrderMutation.mutate()}
            className="w-full rounded-xl bg-amber-600 py-3 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {submitOrderMutation.isPending ? 'Submitting Order...' : 'Submit Order to Kitchen'}
          </button>
        </div>
      </ModalDialog>
    </div>
  );
}
