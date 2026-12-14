import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Download, Printer } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';

export function QrCodesSheetPage() {
  const query = useQuery({
    queryKey: ['public-qr-codes'],
    queryFn: () =>
      apiFetch<{
        baseUrl: string;
        cards: Array<{
          tableNumber: number;
          label: string;
          url: string;
          qrDataUrl: string;
        }>;
      }>('/public/qr-codes', { skipAuth: true }),
  });

  return (
    <div className="min-h-[100dvh] bg-stone-50 px-4 py-8 text-stone-900">
      <div className="mx-auto max-w-4xl">
        <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="rounded-xl border border-stone-300 bg-white p-2 hover:bg-stone-100"
              aria-label="Back to home"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-xl font-extrabold">
                Scannable Restaurant Table QR Codes (Tables 1–6)
              </h1>
              <p className="text-xs text-stone-500">
                Ready for mobile scanning on your Wi-Fi network:{' '}
                <strong className="font-mono text-stone-800">{query.data?.baseUrl || '...'}</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800"
          >
            <Printer className="h-4 w-4" /> Print All 6 QR Cards
          </button>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          {query.data?.cards.map((card) => (
            <article
              key={card.tableNumber}
              className="break-inside-avoid rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-2xs"
            >
              <img
                src={card.qrDataUrl}
                alt={`Scannable QR Code for ${card.label}`}
                className="mx-auto h-52 w-52 rounded-xl border border-stone-200 p-2"
              />
              <h2 className="mt-3 text-base font-extrabold tracking-wide text-stone-900">
                {card.label}
              </h2>
              <p className="mt-1 break-all font-mono text-[11px] text-stone-500">{card.url}</p>

              <div className="no-print mt-4 flex justify-center gap-2">
                <a
                  href={`/menu?table=${card.tableNumber}`}
                  className="rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  Open Table {card.tableNumber} Menu
                </a>
                <a
                  href={card.qrDataUrl}
                  download={`table-${card.tableNumber}-qr.png`}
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
