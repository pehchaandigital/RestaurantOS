import { useQuery } from '@tanstack/react-query';
import { formatDurationHHMMSS, formatINR } from '@pehchaan/shared';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch, downloadWithAuth } from '../../lib/api';

export function AnalyticsPage() {
  const { restaurantId = '' } = useParams();
  const [days, setDays] = useState(30);

  const query = useQuery({
    queryKey: ['restaurant', restaurantId, 'analytics', days],
    queryFn: () =>
      apiFetch<{
        isDemoData: boolean;
        summary: {
          totalRevenue: number;
          totalOrders: number;
          avgOrderValue: number;
          todayRevenue: number;
          weeklyRevenue: number;
          monthlyRevenue: number;
        };
        dailyRevenue: Array<{ date: string; orders: number; revenue: number }>;
        bestSelling: Array<{ name: string; quantity: number; revenue: number }>;
        leastSelling: Array<{ name: string; quantity: number; revenue: number }>;
        categoryPerformance: Array<{ category: string; items_sold: number; revenue: number }>;
        peakHours: Array<{ hour: number; orders: number }>;
        paymentBreakdown: Array<{ payment_method: string; count: number; total: number }>;
        occupancy: {
          avgDurationSeconds: number;
          totalSessions: number;
          activeSessions: number;
          turnoverPerTable: number;
          currentOccupancyRatePercent: number;
          longestSessions: Array<{
            id: string;
            table_number: string;
            duration_seconds: number;
            status: string;
          }>;
        };
        lowStockAlerts: Array<{ id: string; name: string; current_stock: number; unit: string }>;
      }>(`/restaurants/${restaurantId}/analytics?days=${days}`),
    enabled: Boolean(restaurantId),
  });

  const data = query.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-extrabold text-stone-900">
              Sales &amp; Occupancy Analytics
            </h1>
            {data?.isDemoData && (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
                SEEDED DEMO ANALYTICS
              </span>
            )}
          </div>
          <p className="text-sm text-stone-500">
            Live metrics computed directly from PostgreSQL orders, payments, and occupancy sessions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {([7, 30, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                days === d
                  ? 'bg-stone-900 text-white'
                  : 'border border-stone-300 bg-white text-stone-700'
              }`}
            >
              Last {d}d
            </button>
          ))}
          <button
            type="button"
            onClick={() =>
              void downloadWithAuth(
                `/restaurants/${restaurantId}/analytics/export.csv`,
                'pehchaan-orders-export.csv'
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {data && (
        <>
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <p className="text-xs font-semibold uppercase text-stone-500">Revenue ({days}d)</p>
              <p className="mt-2 text-2xl font-extrabold">{formatINR(data.summary.totalRevenue)}</p>
              <p className="mt-1 text-xs text-stone-500">
                Weekly: {formatINR(data.summary.weeklyRevenue)}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <p className="text-xs font-semibold uppercase text-stone-500">Order Volume</p>
              <p className="mt-2 text-2xl font-extrabold">{data.summary.totalOrders}</p>
              <p className="mt-1 text-xs text-stone-500">
                Avg Order: {formatINR(data.summary.avgOrderValue)}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <p className="text-xs font-semibold uppercase text-stone-500">Avg Occupancy Time</p>
              <p className="mt-2 font-mono text-2xl font-extrabold">
                {formatDurationHHMMSS(data.occupancy.avgDurationSeconds)}
              </p>
              <p className="mt-1 text-xs text-stone-500">
                Turnover/table: {data.occupancy.turnoverPerTable}&times;
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <p className="text-xs font-semibold uppercase text-stone-500">Live Occupancy Rate</p>
              <p className="mt-2 text-2xl font-extrabold">
                {data.occupancy.currentOccupancyRatePercent}%
              </p>
              <p className="mt-1 text-xs text-stone-500">
                {data.occupancy.activeSessions} active table sessions
              </p>
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-stone-200 bg-white p-5">
              <h2 className="text-base font-bold text-stone-900">Daily Revenue Trend (INR)</h2>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.dailyRevenue}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke="#d97706"
                      fill="#fef3c7"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-5">
              <h2 className="text-base font-bold text-stone-900">Best-Selling Dishes</h2>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.bestSelling}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="quantity" fill="#1c1917" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <section className="rounded-2xl border border-stone-200 bg-white p-5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-stone-500">
                Category Performance
              </h2>
              <div className="mt-3 space-y-2.5 text-sm">
                {data.categoryPerformance.map((c) => (
                  <div key={c.category} className="flex items-center justify-between">
                    <span className="truncate font-medium">{c.category}</span>
                    <span className="font-bold">{formatINR(Number(c.revenue))}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-stone-500">
                Payment Methods
              </h2>
              <div className="mt-3 space-y-2.5 text-sm">
                {data.paymentBreakdown.length === 0 ? (
                  <p className="text-xs text-stone-500">No recorded payments yet.</p>
                ) : (
                  data.paymentBreakdown.map((p) => (
                    <div key={p.payment_method} className="flex items-center justify-between">
                      <span className="font-medium">
                        {p.payment_method} ({p.count})
                      </span>
                      <span className="font-bold">{formatINR(Number(p.total))}</span>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-stone-500">
                Longest Table Sessions
              </h2>
              <div className="mt-3 space-y-2.5 text-sm">
                {data.occupancy.longestSessions.map((s) => (
                  <div key={s.id} className="flex items-center justify-between">
                    <span className="font-medium">
                      Table {s.table_number} ({s.status})
                    </span>
                    <span className="font-mono font-bold">
                      {formatDurationHHMMSS(Number(s.duration_seconds))}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
