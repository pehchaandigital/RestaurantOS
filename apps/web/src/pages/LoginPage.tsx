import React, { useEffect, useId, useState } from 'react';
import { ArrowLeft, Lock, ShieldCheck, Store } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';

const DEMO_ACCOUNTS = [
  {
    key: 'super',
    label: 'Pehchaan Digital Super Admin',
    email: 'superadmin@pehchaan.demo',
    role: 'super_admin',
    target: '/super-admin',
  },
  {
    key: 'admin',
    label: 'THE URBAN FORK — Owner / Admin',
    email: 'admin@urbanfork.demo',
    role: 'restaurant_admin',
    target: 'admin',
  },
  {
    key: 'kitchen',
    label: 'THE URBAN FORK — Kitchen Display (KDS)',
    email: 'kitchen@urbanfork.demo',
    role: 'kitchen',
    target: 'kds',
  },
  {
    key: 'waiter',
    label: 'THE URBAN FORK — Floor Waiter',
    email: 'waiter@urbanfork.demo',
    role: 'waiter',
    target: 'waiter',
  },
  {
    key: 'cashier',
    label: 'THE URBAN FORK — Cashier & POS',
    email: 'cashier@urbanfork.demo',
    role: 'cashier',
    target: 'pos',
  },
  {
    key: 'saffron',
    label: 'SAFFRON SPICE — Independent Tenant Admin',
    email: 'owner@saffronspice.demo',
    role: 'restaurant_admin',
    target: 'admin',
  },
];

export function LoginPage() {
  const { login } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [email, setEmail] = useState('admin@urbanfork.demo');
  const [password, setPassword] = useState('DemoPassword!123');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const emailId = useId();
  const passwordId = useId();

  useEffect(() => {
    const preset = searchParams.get('preset');
    const found = DEMO_ACCOUNTS.find((a) => a.key === preset);
    if (found) {
      setEmail(found.email);
      setPassword('DemoPassword!123');
    }
  }, [searchParams]);

  const routeAfterLogin = (
    user: Awaited<ReturnType<typeof login>>,
    preferredTarget?: string
  ) => {
    if (user.isSuperAdmin) {
      navigate('/super-admin');
      return;
    }
    const m = user.memberships[0];
    if (!m) {
      navigate('/');
      return;
    }
    if (preferredTarget === 'kds' || m.roleCode === 'kitchen') {
      navigate(`/kds/${m.restaurantId}`);
    } else if (preferredTarget === 'waiter' || m.roleCode === 'waiter') {
      navigate(`/waiter/${m.restaurantId}`);
    } else if (preferredTarget === 'pos' || m.roleCode === 'cashier') {
      navigate(`/pos/${m.restaurantId}`);
    } else {
      navigate(`/admin/${m.restaurantId}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(email, password);
      pushToast({
        title: `Welcome back, ${user.fullName}`,
        variant: 'success',
      });
      const preset = DEMO_ACCOUNTS.find((a) => a.email === email)?.target;
      routeAfterLogin(user, preset);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemo = async (acc: (typeof DEMO_ACCOUNTS)[number]) => {
    setEmail(acc.email);
    setPassword('DemoPassword!123');
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(acc.email, 'DemoPassword!123');
      pushToast({ title: `Signed in as ${acc.label}`, variant: 'success' });
      routeAfterLogin(user, acc.target);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quick sign-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-stone-100 px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-4xl">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Pehchaan OS Home
        </Link>

        <div className="mt-6 grid overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-xl lg:grid-cols-12">
          <main className="p-7 sm:p-10 lg:col-span-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-900 text-amber-400">
                <Store className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-stone-900">Sign in to Pehchaan OS</h1>
                <p className="text-xs text-stone-500">Role-based access for restaurant teams</p>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor={emailId} className="block text-sm font-medium text-stone-700">
                  Work Email
                </label>
                <input
                  id={emailId}
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 focus:border-amber-500"
                />
              </div>

              <div>
                <label htmlFor={passwordId} className="block text-sm font-medium text-stone-700">
                  Password
                </label>
                <input
                  id={passwordId}
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1.5 block w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 focus:border-amber-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-60"
              >
                <Lock className="h-4 w-4" />
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          </main>

          <aside className="border-t border-stone-200 bg-stone-50 p-7 sm:p-10 lg:col-span-6 lg:border-l lg:border-t-0">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-700">
              <ShieldCheck className="h-4 w-4" />
              Demo Mode Quick Access
            </div>
            <p className="mt-1.5 text-xs text-stone-600">
              Click any persona below to test role permissions and multi-tenant isolation. Demo
              password: <code className="rounded bg-stone-200 px-1.5 py-0.5">DemoPassword!123</code>
            </p>

            <div className="mt-4 space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.key}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleQuickDemo(acc)}
                  className="flex w-full items-center justify-between rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-left transition hover:border-amber-400 hover:bg-amber-50/40 disabled:opacity-50"
                >
                  <div>
                    <p className="text-sm font-semibold text-stone-900">{acc.label}</p>
                    <p className="text-xs text-stone-500">{acc.email}</p>
                  </div>
                  <span className="rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600">
                    {acc.role}
                  </span>
                </button>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
