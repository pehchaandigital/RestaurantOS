import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR } from '@pehchaan/shared';
import { AlertTriangle, ArrowDownUp, Plus, Truck } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { apiFetch } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { formatDateTime } from '../../lib/utils';

export function InventoryPage() {
  const { restaurantId = '' } = useParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [itemOpen, setItemOpen] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState<{ id: string; name: string; unit: string } | null>(
    null
  );

  const [itemForm, setItemForm] = useState({
    name: '',
    sku: '',
    unit: 'kg',
    currentStock: 10,
    reorderLevel: 5,
    costPerUnit: 200,
    supplierId: '',
  });

  const [supplierForm, setSupplierForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    address: '',
  });

  const [moveForm, setMoveForm] = useState({
    movementType: 'PURCHASE' as 'PURCHASE' | 'ADJUSTMENT' | 'WASTAGE' | 'RETURN',
    quantityDelta: 5,
    notes: '',
  });

  const invQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'inventory'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          name: string;
          sku: string | null;
          unit: string;
          current_stock: number;
          reorder_level: number;
          cost_per_unit: number;
          supplier_name: string | null;
          is_low_stock: boolean;
        }>;
        suppliers: Array<{ id: string; name: string; contact_person: string | null; phone: string | null }>;
        movements: Array<{
          id: string;
          item_name: string;
          unit: string;
          movement_type: string;
          quantity_delta: number;
          balance_after: number;
          notes: string | null;
          created_at: string;
        }>;
      }>(`/restaurants/${restaurantId}/inventory`),
    enabled: Boolean(restaurantId),
  });

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId, 'inventory'] });

  const addItemMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/inventory/items`, {
        method: 'POST',
        body: JSON.stringify({
          ...itemForm,
          currentStock: Number(itemForm.currentStock),
          reorderLevel: Number(itemForm.reorderLevel),
          costPerUnit: Number(itemForm.costPerUnit),
          supplierId: itemForm.supplierId || null,
        }),
      }),
    onSuccess: () => {
      pushToast({ title: 'Inventory item added', variant: 'success' });
      setItemOpen(false);
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const addSupplierMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/inventory/suppliers`, {
        method: 'POST',
        body: JSON.stringify(supplierForm),
      }),
    onSuccess: () => {
      pushToast({ title: 'Supplier saved', variant: 'success' });
      setSupplierOpen(false);
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const moveMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/inventory/movements`, {
        method: 'POST',
        body: JSON.stringify({
          inventoryItemId: moveTarget!.id,
          movementType: moveForm.movementType,
          quantityDelta: Number(moveForm.quantityDelta),
          notes: moveForm.notes || undefined,
        }),
      }),
    onSuccess: () => {
      pushToast({ title: 'Stock movement recorded', variant: 'success' });
      setMoveTarget(null);
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const lowStockCount = invQuery.data?.items.filter((i) => i.is_low_stock).length ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900">Inventory &amp; Stock Control</h1>
          <p className="text-sm text-stone-500">
            Track raw ingredients, suppliers, purchase entries, wastage, and low-stock alerts.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSupplierOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold"
          >
            <Truck className="h-4 w-4" /> Add Supplier
          </button>
          <button
            type="button"
            onClick={() => setItemOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" /> Add Ingredient
          </button>
        </div>
      </div>

      {lowStockCount > 0 && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950">
          <AlertTriangle className="h-5 w-5 text-amber-600" />
          <span>
            <strong>{lowStockCount}</strong> inventory item(s) are at or below their reorder level.
          </span>
        </div>
      )}

      <div className="rounded-2xl border border-stone-200 bg-white">
        <div className="table-wrapper">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase text-stone-500">
              <tr>
                <th scope="col" className="px-5 py-3">Ingredient</th>
                <th scope="col" className="px-4 py-3">Supplier</th>
                <th scope="col" className="px-4 py-3">Current Stock</th>
                <th scope="col" className="px-4 py-3">Reorder At</th>
                <th scope="col" className="px-4 py-3">Unit Cost</th>
                <th scope="col" className="px-5 py-3 text-right">Adjust / Purchase</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {invQuery.data?.items.map((item) => (
                <tr key={item.id} className={item.is_low_stock ? 'bg-amber-50/40' : ''}>
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-stone-900">{item.name}</p>
                    <p className="text-xs text-stone-400">{item.sku || 'No SKU'}</p>
                  </td>
                  <td className="px-4 py-3.5 text-stone-600">{item.supplier_name || '—'}</td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`font-bold ${
                        item.is_low_stock ? 'text-red-700' : 'text-stone-900'
                      }`}
                    >
                      {Number(item.current_stock)} {item.unit}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-stone-500">
                    {Number(item.reorder_level)} {item.unit}
                  </td>
                  <td className="px-4 py-3.5">{formatINR(Number(item.cost_per_unit))}</td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setMoveTarget({ id: item.id, name: item.name, unit: item.unit });
                        setMoveForm({ movementType: 'PURCHASE', quantityDelta: 5, notes: '' });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold hover:bg-stone-100"
                    >
                      <ArrowDownUp className="h-3.5 w-3.5" /> Record Movement
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Movements */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5">
        <h2 className="text-base font-bold">Recent Stock Movements</h2>
        <div className="mt-3 divide-y divide-stone-100 text-sm">
          {invQuery.data?.movements.slice(0, 12).map((m) => (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div>
                <span className="font-semibold text-stone-900">{m.item_name}</span>
                <span className="ml-2 rounded bg-stone-100 px-2 py-0.5 text-xs font-semibold">
                  {m.movement_type}
                </span>
                {m.notes && <span className="ml-2 text-xs text-stone-500">{m.notes}</span>}
              </div>
              <div className="text-xs">
                <span
                  className={`font-bold ${
                    Number(m.quantity_delta) >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {Number(m.quantity_delta) >= 0 ? '+' : ''}
                  {Number(m.quantity_delta)} {m.unit}
                </span>
                <span className="ml-3 text-stone-500">
                  Bal: {Number(m.balance_after)} {m.unit}
                </span>
                <span className="ml-3 text-stone-400">{formatDateTime(m.created_at)}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <ModalDialog open={itemOpen} onClose={() => setItemOpen(false)} title="Add Inventory Ingredient">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addItemMutation.mutate();
          }}
          className="space-y-3"
        >
          <input
            required
            placeholder="Ingredient Name"
            value={itemForm.name}
            onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              placeholder="SKU (optional)"
              value={itemForm.sku}
              onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Unit (kg, L, pcs, g)"
              value={itemForm.unit}
              onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Opening Stock"
              value={itemForm.currentStock}
              onChange={(e) => setItemForm({ ...itemForm, currentStock: Number(e.target.value) })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Reorder Level"
              value={itemForm.reorderLevel}
              onChange={(e) => setItemForm({ ...itemForm, reorderLevel: Number(e.target.value) })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              type="number"
              step="0.01"
              placeholder="Cost per unit (INR)"
              value={itemForm.costPerUnit}
              onChange={(e) => setItemForm({ ...itemForm, costPerUnit: Number(e.target.value) })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <select
              value={itemForm.supplierId}
              onChange={(e) => setItemForm({ ...itemForm, supplierId: e.target.value })}
              className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
            >
              <option value="">Select Supplier</option>
              {invQuery.data?.suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setItemOpen(false)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Save Ingredient
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={supplierOpen} onClose={() => setSupplierOpen(false)} title="Add Supplier">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            addSupplierMutation.mutate();
          }}
          className="space-y-3"
        >
          <input
            required
            placeholder="Supplier Name"
            value={supplierForm.name}
            onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            placeholder="Contact Person"
            value={supplierForm.contactPerson}
            onChange={(e) => setSupplierForm({ ...supplierForm, contactPerson: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            placeholder="Phone"
            value={supplierForm.phone}
            onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSupplierOpen(false)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Save Supplier
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(moveTarget)}
        onClose={() => setMoveTarget(null)}
        title={`Stock Movement — ${moveTarget?.name ?? ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            moveMutation.mutate();
          }}
          className="space-y-3"
        >
          <select
            value={moveForm.movementType}
            onChange={(e) =>
              setMoveForm({ ...moveForm, movementType: e.target.value as typeof moveForm.movementType })
            }
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          >
            <option value="PURCHASE">PURCHASE (+ Add Stock)</option>
            <option value="WASTAGE">WASTAGE (- Deduct Spoilage)</option>
            <option value="ADJUSTMENT">ADJUSTMENT (+/- Audit Delta)</option>
            <option value="RETURN">RETURN (+ Return to Stock)</option>
          </select>
          <input
            type="number"
            step="0.01"
            required
            placeholder={`Quantity (${moveTarget?.unit ?? 'units'})`}
            value={moveForm.quantityDelta}
            onChange={(e) => setMoveForm({ ...moveForm, quantityDelta: Number(e.target.value) })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            placeholder="Notes / Invoice Ref"
            value={moveForm.notes}
            onChange={(e) => setMoveForm({ ...moveForm, notes: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setMoveTarget(null)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Apply Movement
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
