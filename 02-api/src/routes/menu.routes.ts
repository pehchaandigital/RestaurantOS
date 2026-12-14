import { Router } from 'express';
import { categorySchema, menuItemSchema } from '@pehchaan/shared';
import { z } from 'zod';
import type { DbClient } from '../db/client.js';
import type { RequestWithAuth } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { requireRestaurantAccess } from '../middleware/rbac.js';
import { realtimeHub } from '../realtime/hub.js';
import { writeAuditLog } from '../utils/audit.js';

export function createMenuRouter(db: DbClient): Router {
  const router = Router();

  // Full menu tree for restaurant admin/staff
  router.get(
    '/:restaurantId/menu',
    requireRestaurantAccess(undefined, 'menu:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const categories = await db.query(
        'SELECT * FROM menu_categories WHERE restaurant_id = $1 ORDER BY sort_order ASC, name ASC',
        [restaurantId]
      );
      const items = await db.query(
        'SELECT * FROM menu_items WHERE restaurant_id = $1 ORDER BY sort_order ASC, name ASC',
        [restaurantId]
      );
      const variants = await db.query(
        'SELECT * FROM menu_variants WHERE restaurant_id = $1 ORDER BY sort_order ASC',
        [restaurantId]
      );
      const addons = await db.query(
        'SELECT * FROM addons WHERE restaurant_id = $1 ORDER BY name ASC',
        [restaurantId]
      );

      res.json({
        categories: categories.rows,
        items: items.rows.map((item) => ({
          ...item,
          variants: variants.rows.filter((v) => v.menu_item_id === item.id),
          addons: addons.rows.filter((a) => a.menu_item_id === item.id),
        })),
      });
    })
  );

  // Categories CRUD
  router.post(
    '/:restaurantId/menu/categories',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'menu:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = categorySchema.parse(req.body);
      const cat = await db.queryOne(
        `INSERT INTO menu_categories (restaurant_id, name, description, sort_order, is_active)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [restaurantId, body.name, body.description ?? null, body.sortOrder, body.isActive]
      );
      realtimeHub.publish({ type: 'MENU_UPDATED', restaurantId, payload: { category: cat } });
      res.status(201).json({ category: cat });
    })
  );

  router.patch(
    '/:restaurantId/menu/categories/:categoryId',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'menu:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const categoryId = String(req.params.categoryId);
      const body = categorySchema.partial().parse(req.body);

      const sets: string[] = [];
      const vals: unknown[] = [];
      if (body.name !== undefined) {
        vals.push(body.name);
        sets.push(`name = $${vals.length}`);
      }
      if (body.description !== undefined) {
        vals.push(body.description);
        sets.push(`description = $${vals.length}`);
      }
      if (body.sortOrder !== undefined) {
        vals.push(body.sortOrder);
        sets.push(`sort_order = $${vals.length}`);
      }
      if (body.isActive !== undefined) {
        vals.push(body.isActive);
        sets.push(`is_active = $${vals.length}`);
      }
      if (sets.length === 0) throw new AppError(400, 'NO_CHANGES', 'No category updates provided');
      vals.push(categoryId, restaurantId);

      const updated = await db.queryOne(
        `UPDATE menu_categories SET ${sets.join(', ')}, updated_at = NOW()
         WHERE id = $${vals.length - 1} AND restaurant_id = $${vals.length} RETURNING *`,
        vals
      );
      if (!updated) throw new AppError(404, 'NOT_FOUND', 'Category not found');
      realtimeHub.publish({ type: 'MENU_UPDATED', restaurantId, payload: { category: updated } });
      res.json({ category: updated });
    })
  );

  router.delete(
    '/:restaurantId/menu/categories/:categoryId',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'menu:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const categoryId = String(req.params.categoryId);
      const deleted = await db.queryOne(
        'DELETE FROM menu_categories WHERE id = $1 AND restaurant_id = $2 RETURNING id',
        [categoryId, restaurantId]
      );
      if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Category not found');
      realtimeHub.publish({ type: 'MENU_UPDATED', restaurantId, payload: { deletedCategoryId: categoryId } });
      res.json({ ok: true });
    })
  );

  // Menu Items CRUD
  router.post(
    '/:restaurantId/menu/items',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'menu:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = menuItemSchema.parse(req.body);

      const created = await db.transaction(async (tx) => {
        const cat = await tx.queryOne<{ id: string }>(
          'SELECT id FROM menu_categories WHERE id = $1 AND restaurant_id = $2',
          [body.categoryId, restaurantId]
        );
        if (!cat) throw new AppError(400, 'INVALID_CATEGORY', 'Category does not belong to restaurant');

        const item = await tx.queryOne<{ id: string }>(
          `INSERT INTO menu_items (
            restaurant_id, category_id, name, description, image_url, base_price,
            food_type, prep_time_minutes, is_available, is_featured, sort_order
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
          [
            restaurantId,
            body.categoryId,
            body.name,
            body.description,
            body.imageUrl ?? null,
            body.basePrice,
            body.foodType,
            body.prepTimeMinutes,
            body.isAvailable,
            body.isFeatured,
            body.sortOrder,
          ]
        );

        for (const [idx, v] of body.variants.entries()) {
          await tx.query(
            `INSERT INTO menu_variants (restaurant_id, menu_item_id, name, price_delta, is_default, is_available, sort_order)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [restaurantId, item!.id, v.name, v.priceDelta, v.isDefault, v.isAvailable, idx]
          );
        }

        for (const a of body.addons) {
          await tx.query(
            `INSERT INTO addons (restaurant_id, menu_item_id, name, price, is_available)
             VALUES ($1, $2, $3, $4, $5)`,
            [restaurantId, item!.id, a.name, a.price, a.isAvailable]
          );
        }

        await writeAuditLog(tx, {
          restaurantId,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
          action: 'MENU_ITEM_CREATED',
          entityType: 'menu_item',
          entityId: item!.id,
          metadata: { name: body.name, basePrice: body.basePrice },
        });

        const variants = await tx.query('SELECT * FROM menu_variants WHERE menu_item_id = $1', [item!.id]);
        const addons = await tx.query('SELECT * FROM addons WHERE menu_item_id = $1', [item!.id]);
        return { ...item, variants: variants.rows, addons: addons.rows };
      });

      realtimeHub.publish({ type: 'MENU_UPDATED', restaurantId, payload: { item: created } });
      res.status(201).json({ item: created });
    })
  );

  router.patch(
    '/:restaurantId/menu/items/:itemId',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'menu:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const itemId = String(req.params.itemId);
      const body = menuItemSchema.partial().parse(req.body);

      const updated = await db.transaction(async (tx) => {
        const existing = await tx.queryOne<{ id: string }>(
          'SELECT id FROM menu_items WHERE id = $1 AND restaurant_id = $2',
          [itemId, restaurantId]
        );
        if (!existing) throw new AppError(404, 'NOT_FOUND', 'Menu item not found');

        if (body.categoryId) {
          const cat = await tx.queryOne<{ id: string }>(
            'SELECT id FROM menu_categories WHERE id = $1 AND restaurant_id = $2',
            [body.categoryId, restaurantId]
          );
          if (!cat) throw new AppError(400, 'INVALID_CATEGORY', 'Invalid category');
        }

        const sets: string[] = [];
        const vals: unknown[] = [];
        const mapping: Array<[keyof typeof body, string]> = [
          ['categoryId', 'category_id'],
          ['name', 'name'],
          ['description', 'description'],
          ['imageUrl', 'image_url'],
          ['basePrice', 'base_price'],
          ['foodType', 'food_type'],
          ['prepTimeMinutes', 'prep_time_minutes'],
          ['isAvailable', 'is_available'],
          ['isFeatured', 'is_featured'],
          ['sortOrder', 'sort_order'],
        ];
        for (const [k, col] of mapping) {
          if (body[k] !== undefined) {
            vals.push(body[k]);
            sets.push(`${col} = $${vals.length}`);
          }
        }
        if (sets.length > 0) {
          vals.push(itemId, restaurantId);
          await tx.query(
            `UPDATE menu_items SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${vals.length - 1} AND restaurant_id = $${vals.length}`,
            vals
          );
        }

        if (body.variants !== undefined) {
          await tx.query('DELETE FROM menu_variants WHERE menu_item_id = $1 AND restaurant_id = $2', [
            itemId,
            restaurantId,
          ]);
          for (const [idx, v] of body.variants.entries()) {
            await tx.query(
              `INSERT INTO menu_variants (restaurant_id, menu_item_id, name, price_delta, is_default, is_available, sort_order)
               VALUES ($1, $2, $3, $4, $5, $6, $7)`,
              [restaurantId, itemId, v.name, v.priceDelta, v.isDefault, v.isAvailable, idx]
            );
          }
        }

        if (body.addons !== undefined) {
          await tx.query('DELETE FROM addons WHERE menu_item_id = $1 AND restaurant_id = $2', [
            itemId,
            restaurantId,
          ]);
          for (const a of body.addons) {
            await tx.query(
              `INSERT INTO addons (restaurant_id, menu_item_id, name, price, is_available)
               VALUES ($1, $2, $3, $4, $5)`,
              [restaurantId, itemId, a.name, a.price, a.isAvailable]
            );
          }
        }

        const item = await tx.queryOne('SELECT * FROM menu_items WHERE id = $1', [itemId]);
        const variants = await tx.query('SELECT * FROM menu_variants WHERE menu_item_id = $1', [itemId]);
        const addons = await tx.query('SELECT * FROM addons WHERE menu_item_id = $1', [itemId]);
        return { ...item, variants: variants.rows, addons: addons.rows };
      });

      realtimeHub.publish({ type: 'MENU_UPDATED', restaurantId, payload: { item: updated } });
      res.json({ item: updated });
    })
  );

  router.delete(
    '/:restaurantId/menu/items/:itemId',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'menu:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const itemId = String(req.params.itemId);
      const deleted = await db.queryOne(
        'DELETE FROM menu_items WHERE id = $1 AND restaurant_id = $2 RETURNING id',
        [itemId, restaurantId]
      );
      if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Menu item not found');
      realtimeHub.publish({ type: 'MENU_UPDATED', restaurantId, payload: { deletedItemId: itemId } });
      res.json({ ok: true });
    })
  );

  // Bulk Availability Toggle
  router.post(
    '/:restaurantId/menu/bulk-availability',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'menu:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = z
        .object({
          itemIds: z.array(z.string().uuid()).min(1),
          isAvailable: z.boolean(),
        })
        .parse(req.body);

      await db.query(
        `UPDATE menu_items SET is_available = $1, updated_at = NOW()
         WHERE restaurant_id = $2 AND id = ANY($3::uuid[])`,
        [body.isAvailable, restaurantId, body.itemIds]
      );

      realtimeHub.publish({ type: 'MENU_UPDATED', restaurantId, payload: { bulk: true } });
      res.json({ ok: true });
    })
  );

  return router;
}
