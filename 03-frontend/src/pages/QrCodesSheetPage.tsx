import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../lib/api';

export function QrCodesSheetPage() {
  const { slug: routeSlug } = useParams();
  const slug = routeSlug || 'the-urban-fork';

  const query = useQuery({
    queryKey: ['public-qr-codes', slug],
    queryFn: () =>
      apiFetch<{
        restaurant: {
          id: string;
          name: string;
          slug: string;
          logo_url: string | null;
        };
        baseUrl: string;
        cards: Array<{
          tableId: string;
          tableNumber: string;
          label: string;
          floorSection: string;
          capacity: number;
          relativeUrl: string;
          url: string;
          qrDataUrl: string;
        }>;
      }>(`/public/qr-codes?slug=${encodeURIComponent(slug)}`, { skipAuth: true }),
  });

  const restaurant = query.data?.restaurant;
  const cards = query.data?.cards ?? [];

  return (
    <div className="min-h-[100dvh] bg-stone-50 px-4 py-8 text-stone-900">
      <div className="mx-auto max-w-4xl">
        <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to={routeSlug ? `/r/${slug}` : '/'}
              className="rounded-xl border border-stone-300 bg-white p-2 hover:bg-stone-100"
              aria-label="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-xl font-extrabold">
                {restaurant?.name || 'Restaurant'} — Table QR Codes ({cards.length})
              </h1>
              <p className="text-xs text-stone-500">
                Each QR automatically locks the customer to that exact restaurant &amp; table:{' '}
                <strong className="font-mono text-stone-800">{query.data?.baseUrl || '...'}</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800"
          >
            <Printer className="h-4 w-4" /> Print All {cards.length} QR Cards
          </button>
        </div>

        {query.isLoading && (
          <div className="grid gap-6 sm:grid-cols-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-72 animate-pulse rounded-2xl bg-stone-200" />
            ))}
          </div>
        )}

        {!query.isLoading && cards.length === 0 && (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-600">
            No active tables configured for <strong>{restaurant?.name || slug}</strong> yet. Add
            tables from the restaurant&apos;s <strong>Floor &amp; Timers</strong> dashboard to
            generate their QR codes.
          </div>
        )}

        <div className="grid gap-6 sm:grid-cols-2">
          {cards.map((card) => (
            <article
              key={card.tableId}
              className="break-inside-avoid rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-2xs"
            >
              {restaurant?.logo_url && (
                <img
                  src={restaurant.logo_url}
                  alt={restaurant.name}
                  className="mx-auto mb-2 h-10 w-10 rounded-lg object-cover"
                />
              )}
              <p className="text-xs font-bold uppercase tracking-wider text-amber-700">
                {restaurant?.name} &bull; {card.floorSection}
              </p>
              <img
                src={card.qrDataUrl}
                alt={`Scannable QR Code for ${card.label}`}
                className="mx-auto mt-3 h-52 w-52 rounded-xl border border-stone-200 p-2"
              />
              <h2 className="mt-3 text-base font-extrabold tracking-wide text-stone-900">
                {card.label}
              </h2>
              <p className="mt-1 break-all font-mono text-[11px] text-stone-500">{card.url}</p>

              <div className="no-print mt-4 flex justify-center gap-2">
                <Link
                  to={card.relativeUrl}
                  className="rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  Open {card.label} Menu
                </Link>
                <a
                  href={card.qrDataUrl}
                  download={`${slug}-table-${card.tableNumber}-qr.png`}
                  className="inline-flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-semibold hover:bg-stone-100"
                >
                  <Download className="h-3.5 w-3.5" /> PNG
                </a>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
