import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { apiFetch } from '../../lib/api';
import { useToast } from '../../lib/toast';

export function StaffManagerPage() {
  const { restaurantId = '' } = useParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    roleCode: 'waiter' as 'restaurant_admin' | 'manager' | 'kitchen' | 'waiter' | 'cashier',
    assignedSection: 'Main Dining',
    password: 'DemoPassword!123',
  });

  const staffQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'staff'],
    queryFn: () =>
      apiFetch<{
        staff: Array<{
          id: string;
          employee_code: string | null;
          full_name: string;
          email: string | null;
          phone: string | null;
          role_code: string;
          assigned_section: string | null;
          is_on_duty: boolean;
        }>;
      }>(`/restaurants/${restaurantId}/staff`),
    enabled: Boolean(restaurantId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/staff`, {
        method: 'POST',
        body: JSON.stringify(form),
      }),
    onSuccess: () => {
      pushToast({ title: 'Staff member added & login provisioned', variant: 'success' });
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId, 'staff'] });
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const toggleDutyMutation = useMutation({
    mutationFn: ({ id, isOnDuty }: { id: string; isOnDuty: boolean }) =>
      apiFetch(`/restaurants/${restaurantId}/staff/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isOnDuty }),
      }),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId, 'staff'] }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900">Staff &amp; Role Access</h1>
          <p className="text-sm text-stone-500">Manage team logins, sections, and shift duty status.</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
        >
          <Plus className="h-4 w-4" /> Add Staff Member
        </button>
      </div>

      <div className="rounded-2xl border border-stone-200 bg-white">
        <div className="table-wrapper">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500">
              <tr>
                <th scope="col" className="px-5 py-3">Name</th>
                <th scope="col" className="px-4 py-3">Role</th>
                <th scope="col" className="px-4 py-3">Section</th>
                <th scope="col" className="px-4 py-3">Contact</th>
                <th scope="col" className="px-5 py-3 text-right">Duty Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {staffQuery.data?.staff.map((s) => (
                <tr key={s.id}>
                  <td className="px-5 py-3.5 font-semibold">{s.full_name}</td>
                  <td className="px-4 py-3.5 uppercase text-xs font-semibold text-amber-800">
                    {s.role_code.replace('_', ' ')}
                  </td>
                  <td className="px-4 py-3.5 text-stone-600">{s.assigned_section || '—'}</td>
                  <td className="px-4 py-3.5 text-xs text-stone-500">
                    {s.email} {s.phone ? `• ${s.phone}` : ''}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        toggleDutyMutation.mutate({ id: s.id, isOnDuty: !s.is_on_duty })
                      }
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        s.is_on_duty
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-stone-100 text-stone-600'
                      }`}
                    >
                      {s.is_on_duty ? 'On Duty' : 'Off Duty'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ModalDialog open={open} onClose={() => setOpen(false)} title="Add Restaurant Staff Member">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <input
            required
            placeholder="Full Name"
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="email"
            placeholder="Work Email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              value={form.roleCode}
              onChange={(e) =>
                setForm({ ...form, roleCode: e.target.value as typeof form.roleCode })
              }
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="manager">Manager</option>
              <option value="kitchen">Kitchen Staff (KDS)</option>
              <option value="waiter">Waiter</option>
              <option value="cashier">Cashier (POS)</option>
              <option value="restaurant_admin">Restaurant Admin</option>
            </select>
            <input
              placeholder="Assigned Section"
              value={form.assignedSection}
              onChange={(e) => setForm({ ...form, assignedSection: e.target.value })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <input
            required
            type="password"
            placeholder="Initial Password (min 8 chars)"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Add Staff
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
