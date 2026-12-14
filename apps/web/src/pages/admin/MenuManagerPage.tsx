import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR } from '@pehchaan/shared';
import { Edit2, Plus, Search, Trash2, Upload } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { apiFetch, getApiUrl, getStoredToken } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { useParams } from 'react-router-dom';

interface MenuItemRow {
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
  variants: Array<{ id?: string; name: string; price_delta: number; is_default: boolean }>;
  addons: Array<{ id?: string; name: string; price: number }>;
}

export function MenuManagerPage() {
  const { restaurantId = '' } = useParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCat, setNewCat] = useState({ name: '', description: '', sortOrder: 1 });

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemForm, setItemForm] = useState({
    categoryId: '',
    name: '',
    description: '',
    imageUrl: '/demo-assets/dish-curry.svg',
    basePrice: 250,
    foodType: 'VEG' as MenuItemRow['food_type'],
    prepTimeMinutes: 15,
    isAvailable: true,
    isFeatured: false,
    variants: [] as Array<{ name: string; priceDelta: number; isDefault: boolean }>,
    addons: [] as Array<{ name: string; price: number }>,
  });

  const menuQuery = useQuery({
    queryKey: ['restaurant', restaurantId, 'menu'],
    queryFn: () =>
      apiFetch<{
        categories: Array<{ id: string; name: string; description: string | null; sort_order: number }>;
        items: MenuItemRow[];
      }>(`/restaurants/${restaurantId}/menu`),
    enabled: Boolean(restaurantId),
  });

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId, 'menu'] });

  const createCatMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/restaurants/${restaurantId}/menu/categories`, {
        method: 'POST',
        body: JSON.stringify(newCat),
      }),
    onSuccess: () => {
      pushToast({ title: 'Category created', variant: 'success' });
      setCatModalOpen(false);
      setNewCat({ name: '', description: '', sortOrder: 1 });
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const saveItemMutation = useMutation({
    mutationFn: () => {
      const url = editingItemId
        ? `/restaurants/${restaurantId}/menu/items/${editingItemId}`
        : `/restaurants/${restaurantId}/menu/items`;
      return apiFetch(url, {
        method: editingItemId ? 'PATCH' : 'POST',
        body: JSON.stringify({
          ...itemForm,
          basePrice: Number(itemForm.basePrice),
          prepTimeMinutes: Number(itemForm.prepTimeMinutes),
        }),
      });
    },
    onSuccess: () => {
      pushToast({
        title: editingItemId ? 'Menu item updated' : 'Menu item created',
        variant: 'success',
      });
      setItemModalOpen(false);
      setEditingItemId(null);
      invalidate();
    },
    onError: (err) => pushToast({ title: err.message, variant: 'error' }),
  });

  const toggleAvailMutation = useMutation({
    mutationFn: ({ id, isAvailable }: { id: string; isAvailable: boolean }) =>
      apiFetch(`/restaurants/${restaurantId}/menu/items/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable }),
      }),
    onSuccess: invalidate,
  });

  const bulkAvailMutation = useMutation({
    mutationFn: (isAvailable: boolean) =>
      apiFetch(`/restaurants/${restaurantId}/menu/bulk-availability`, {
        method: 'POST',
        body: JSON.stringify({ itemIds: selectedIds, isAvailable }),
      }),
    onSuccess: () => {
      pushToast({ title: 'Bulk availability updated', variant: 'success' });
      setSelectedIds([]);
      invalidate();
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: (itemId: string) =>
      apiFetch(`/restaurants/${restaurantId}/menu/items/${itemId}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ title: 'Item deleted', variant: 'info' });
      invalidate();
    },
  });

  const filteredItems = useMemo(() => {
    const list = menuQuery.data?.items ?? [];
    return list.filter((i) => {
      if (catFilter !== 'ALL' && i.category_id !== catFilter) return false;
      if (search.trim() && !i.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [menuQuery.data?.items, catFilter, search]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await fetch(getApiUrl(`/restaurants/${restaurantId}/upload`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${getStoredToken() ?? ''}` },
        body: form,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || 'Upload failed');
      setItemForm((prev) => ({ ...prev, imageUrl: json.url }));
      pushToast({ title: 'Image uploaded', variant: 'success' });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Upload failed',
        variant: 'error',
      });
    }
  };

  const openCreateItem = () => {
    setEditingItemId(null);
    setItemForm({
      categoryId: menuQuery.data?.categories[0]?.id || '',
      name: '',
      description: '',
      imageUrl: '/demo-assets/dish-curry.svg',
      basePrice: 250,
      foodType: 'VEG',
      prepTimeMinutes: 15,
      isAvailable: true,
      isFeatured: false,
      variants: [],
      addons: [],
    });
    setItemModalOpen(true);
  };

  const openEditItem = (item: MenuItemRow) => {
    setEditingItemId(item.id);
    setItemForm({
      categoryId: item.category_id,
      name: item.name,
      description: item.description,
      imageUrl: item.image_url || '/demo-assets/dish-curry.svg',
      basePrice: Number(item.base_price),
      foodType: item.food_type,
      prepTimeMinutes: item.prep_time_minutes,
      isAvailable: item.is_available,
      isFeatured: item.is_featured,
      variants: item.variants.map((v) => ({
        name: v.name,
        priceDelta: Number(v.price_delta),
        isDefault: v.is_default,
      })),
      addons: item.addons.map((a) => ({ name: a.name, price: Number(a.price) })),
    });
    setItemModalOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900">Menu &amp; Catalog Management</h1>
          <p className="text-sm text-stone-500">
            {menuQuery.data?.categories.length ?? 0} categories &bull;{' '}
            {menuQuery.data?.items.length ?? 0} items
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCatModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold hover:bg-stone-100"
          >
            <Plus className="h-4 w-4" /> Add Category
          </button>
          <button
            type="button"
            onClick={openCreateItem}
            className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white hover:bg-stone-800"
          >
            <Plus className="h-4 w-4" /> Add Menu Item
          </button>
        </div>
      </div>

      {/* Filters & Bulk Actions */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <input
            type="search"
            placeholder="Search menu items..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-xl border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm"
          />
        </div>

        <select
          aria-label="Filter by category"
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
        >
          <option value="ALL">All Categories</option>
          {menuQuery.data?.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        {selectedIds.length > 0 && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs">
            <span className="font-semibold">{selectedIds.length} selected</span>
            <button
              type="button"
              onClick={() => bulkAvailMutation.mutate(true)}
              className="rounded bg-emerald-600 px-2 py-1 font-semibold text-white"
            >
              Mark Available
            </button>
            <button
              type="button"
              onClick={() => bulkAvailMutation.mutate(false)}
              className="rounded bg-stone-800 px-2 py-1 font-semibold text-white"
            >
              Mark Sold Out
            </button>
          </div>
        )}
      </div>

      {/* Items Table */}
      <div className="rounded-2xl border border-stone-200 bg-white">
        <div className="table-wrapper">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 bg-stone-50 text-xs uppercase tracking-wider text-stone-500">
              <tr>
                <th scope="col" className="px-4 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select all visible items"
                    checked={
                      filteredItems.length > 0 && selectedIds.length === filteredItems.length
                    }
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filteredItems.map((i) => i.id) : [])
                    }
                  />
                </th>
                <th scope="col" className="px-4 py-3">Dish</th>
                <th scope="col" className="px-4 py-3">Type</th>
                <th scope="col" className="px-4 py-3">Base Price</th>
                <th scope="col" className="px-4 py-3">Availability</th>
                <th scope="col" className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredItems.map((item) => (
                <tr key={item.id} className="hover:bg-stone-50/70">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${item.name}`}
                      checked={selectedIds.includes(item.id)}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          e.target.checked
                            ? [...prev, item.id]
                            : prev.filter((id) => id !== item.id)
                        )
                      }
                    />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={item.image_url || '/demo-assets/dish-curry.svg'}
                        alt={item.name}
                        className="h-10 w-10 rounded-lg object-cover"
                      />
                      <div>
                        <p className="font-semibold text-stone-900">{item.name}</p>
                        <p className="text-xs text-stone-500">
                          {item.variants.length} variants &bull; {item.addons.length} addons
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={item.food_type} />
                  </td>
                  <td className="px-4 py-3 font-semibold">{formatINR(Number(item.base_price))}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() =>
                        toggleAvailMutation.mutate({
                          id: item.id,
                          isAvailable: !item.is_available,
                        })
                      }
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        item.is_available
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {item.is_available ? 'In Stock' : 'Sold Out'}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditItem(item)}
                        className="rounded-lg border border-stone-200 p-1.5 hover:bg-stone-100"
                        aria-label={`Edit ${item.name}`}
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteItemMutation.mutate(item.id)}
                        className="rounded-lg border border-stone-200 p-1.5 text-red-600 hover:bg-red-50"
                        aria-label={`Delete ${item.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Category Modal */}
      <ModalDialog open={catModalOpen} onClose={() => setCatModalOpen(false)} title="New Menu Category">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createCatMutation.mutate();
          }}
          className="space-y-3"
        >
          <input
            required
            placeholder="Category Name (e.g. Chef Specials)"
            value={newCat.name}
            onChange={(e) => setNewCat({ ...newCat, name: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <input
            placeholder="Short description"
            value={newCat.description}
            onChange={(e) => setNewCat({ ...newCat, description: e.target.value })}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              Create Category
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Create / Edit Item Modal */}
      <ModalDialog
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItemId ? 'Edit Menu Item' : 'Add Menu Item'}
        maxWidthClass="w-full max-w-2xl"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveItemMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-stone-600">Item Name</label>
              <input
                required
                value={itemForm.name}
                onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">Category</label>
              <select
                required
                value={itemForm.categoryId}
                onChange={(e) => setItemForm({ ...itemForm, categoryId: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              >
                {menuQuery.data?.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">Base Price (INR)</label>
              <input
                type="number"
                min={0}
                step="0.01"
                required
                value={itemForm.basePrice}
                onChange={(e) => setItemForm({ ...itemForm, basePrice: Number(e.target.value) })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-stone-600">Dietary Type</label>
              <select
                value={itemForm.foodType}
                onChange={(e) =>
                  setItemForm({ ...itemForm, foodType: e.target.value as MenuItemRow['food_type'] })
                }
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              >
                <option value="VEG">Vegetarian</option>
                <option value="VEGAN">Vegan</option>
                <option value="NON_VEG">Non-Vegetarian</option>
                <option value="EGG">Contains Egg</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-600">Description</label>
              <textarea
                rows={2}
                value={itemForm.description}
                onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-stone-600">Dish Image</label>
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <input
                  value={itemForm.imageUrl}
                  onChange={(e) => setItemForm({ ...itemForm, imageUrl: e.target.value })}
                  className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-semibold hover:bg-stone-100">
                  <Upload className="h-3.5 w-3.5" /> Upload
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleImageUpload} />
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-sm">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={itemForm.isAvailable}
                onChange={(e) => setItemForm({ ...itemForm, isAvailable: e.target.checked })}
              />
              Available for ordering
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={itemForm.isFeatured}
                onChange={(e) => setItemForm({ ...itemForm, isFeatured: e.target.checked })}
              />
              Featured Chef&apos;s Pick
            </label>
          </div>

          {/* Variants */}
          <div className="border-t border-stone-200 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-stone-500">Variants</span>
              <button
                type="button"
                onClick={() =>
                  setItemForm({
                    ...itemForm,
                    variants: [...itemForm.variants, { name: '', priceDelta: 0, isDefault: false }],
                  })
                }
                className="text-xs font-semibold text-amber-700"
              >
                + Add Variant
              </button>
            </div>
            <div className="mt-2 space-y-2">
              {itemForm.variants.map((v, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    placeholder="e.g. Full Portion"
                    value={v.name}
                    onChange={(e) => {
                      const next = [...itemForm.variants];
                      next[idx] = { ...v, name: e.target.value };
                      setItemForm({ ...itemForm, variants: next });
                    }}
                    className="flex-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    placeholder="Price +/-"
                    value={v.priceDelta}
                    onChange={(e) => {
                      const next = [...itemForm.variants];
                      next[idx] = { ...v, priceDelta: Number(e.target.value) };
                      setItemForm({ ...itemForm, variants: next });
                    }}
                    className="w-28 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setItemForm({
                        ...itemForm,
                        variants: itemForm.variants.filter((_, i) => i !== idx),
                      })
                    }
                    className="text-xs text-red-600"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Addons */}
          <div className="border-t border-stone-200 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-stone-500">Addons</span>
              <button
                type="button"
                onClick={() =>
                  setItemForm({
                    ...itemForm,
                    addons: [...itemForm.addons, { name: '', price: 40 }],
                  })
                }
                className="text-xs font-semibold text-amber-700"
              >
                + Add Addon
              </button>
            </div>
            <div className="mt-2 space-y-2">
              {itemForm.addons.map((a, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    placeholder="e.g. Extra Butter"
                    value={a.name}
                    onChange={(e) => {
                      const next = [...itemForm.addons];
                      next[idx] = { ...a, name: e.target.value };
                      setItemForm({ ...itemForm, addons: next });
                    }}
                    className="flex-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    placeholder="Price"
                    value={a.price}
                    onChange={(e) => {
                      const next = [...itemForm.addons];
                      next[idx] = { ...a, price: Number(e.target.value) };
                      setItemForm({ ...itemForm, addons: next });
                    }}
                    className="w-28 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setItemForm({
                        ...itemForm,
                        addons: itemForm.addons.filter((_, i) => i !== idx),
                      })
                    }
                    className="text-xs text-red-600"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setItemModalOpen(false)}
              className="rounded-xl border border-stone-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveItemMutation.isPending}
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
            >
              {saveItemMutation.isPending ? 'Saving...' : 'Save Item'}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
