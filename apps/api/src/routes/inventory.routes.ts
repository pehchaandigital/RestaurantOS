import { Router } from 'express';
import { inventoryItemSchema, stockMovementSchema } from '@pehchaan/shared';
import { z } from 'zod';
import type { DbClient } from '../db/client.js';
import type { RequestWithAuth } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { requireRestaurantAccess } from '../middleware/rbac.js';
import { writeAuditLog } from '../utils/audit.js';

export function createInventoryRouter(db: DbClient): Router {
  const router = Router();

  router.get(
    '/:restaurantId/inventory',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'kitchen'], 'inventory:read'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const items = await db.query(
        `SELECT i.*, s.name AS supplier_name,
                (i.current_stock <= i.reorder_level) AS is_low_stock
         FROM inventory_items i
         LEFT JOIN suppliers s ON s.id = i.supplier_id
         WHERE i.restaurant_id = $1
         ORDER BY (i.current_stock <= i.reorder_level) DESC, i.name ASC`,
        [restaurantId]
      );
      const suppliers = await db.query(
        'SELECT * FROM suppliers WHERE restaurant_id = $1 ORDER BY name ASC',
        [restaurantId]
      );
      const movements = await db.query(
        `SELECT sm.*, i.name AS item_name, i.unit
         FROM stock_movements sm
         JOIN inventory_items i ON i.id = sm.inventory_item_id
         WHERE sm.restaurant_id = $1
         ORDER BY sm.created_at DESC
         LIMIT 60`,
        [restaurantId]
      );
      const recipes = await db.query(
        `SELECT r.id, r.menu_item_id, m.name AS menu_item_name,
                COALESCE(json_agg(json_build_object(
                  'id', ri.id,
                  'inventory_item_id', ri.inventory_item_id,
                  'item_name', inv.name,
                  'quantity_required', ri.quantity_required,
                  'unit', ri.unit
                )) FILTER (WHERE ri.id IS NOT NULL), '[]'::json) AS ingredients
         FROM recipes r
         JOIN menu_items m ON m.id = r.menu_item_id
         LEFT JOIN recipe_ingredients ri ON ri.recipe_id = r.id
         LEFT JOIN inventory_items inv ON inv.id = ri.inventory_item_id
         WHERE r.restaurant_id = $1
         GROUP BY r.id, m.name`,
        [restaurantId]
      );

      res.json({
        items: items.rows,
        suppliers: suppliers.rows,
        movements: movements.rows,
        recipes: recipes.rows,
      });
    })
  );

  router.post(
    '/:restaurantId/inventory/suppliers',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'inventory:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = z
        .object({
          name: z.string().trim().min(2).max(120),
          contactPerson: z.string().trim().max(100).optional().nullable(),
          phone: z.string().trim().max(25).optional().nullable(),
          email: z.string().trim().email().optional().nullable(),
          address: z.string().trim().max(250).optional().nullable(),
        })
        .parse(req.body);

      const sup = await db.queryOne(
        `INSERT INTO suppliers (restaurant_id, name, contact_person, phone, email, address)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          restaurantId,
          body.name,
          body.contactPerson ?? null,
          body.phone ?? null,
          body.email ?? null,
          body.address ?? null,
        ]
      );
      res.status(201).json({ supplier: sup });
    })
  );

  router.post(
    '/:restaurantId/inventory/items',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'inventory:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = inventoryItemSchema.parse(req.body);

      const item = await db.transaction(async (tx) => {
        const created = await tx.queryOne<{ id: string }>(
          `INSERT INTO inventory_items (
            restaurant_id, supplier_id, name, sku, unit, current_stock, reorder_level, cost_per_unit, last_restocked_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW()) RETURNING *`,
          [
            restaurantId,
            body.supplierId ?? null,
            body.name,
            body.sku ?? null,
            body.unit,
            body.currentStock,
            body.reorderLevel,
            body.costPerUnit,
          ]
        );

        if (body.currentStock > 0) {
          await tx.query(
            `INSERT INTO stock_movements (
              restaurant_id, inventory_item_id, movement_type, quantity_delta, balance_after, unit_cost, notes, created_by_profile_id
            ) VALUES ($1, $2, 'PURCHASE', $3, $3, $4, 'Opening inventory entry', $5)`,
            [restaurantId, created!.id, body.currentStock, body.costPerUnit, req.actor?.id ?? null]
          );
        }

        return created;
      });

      res.status(201).json({ item });
    })
  );

  router.post(
    '/:restaurantId/inventory/movements',
    requireRestaurantAccess(['restaurant_admin', 'manager', 'kitchen'], 'inventory:write'),
    asyncHandler(async (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = stockMovementSchema.parse(req.body);

      const outcome = await db.transaction(async (tx) => {
        const item = await tx.queryOne<{
          id: string;
          name: string;
          current_stock: string;
          cost_per_unit: string;
        }>(
          'SELECT id, name, current_stock::text, cost_per_unit::text FROM inventory_items WHERE id = $1 AND restaurant_id = $2',
          [body.inventoryItemId, restaurantId]
        );
        if (!item) throw new AppError(404, 'NOT_FOUND', 'Inventory item not found');

        const signedDelta =
          body.movementType === 'WASTAGE' || body.movementType === 'CONSUMPTION'
            ? -Math.abs(body.quantityDelta)
            : body.movementType === 'PURCHASE' || body.movementType === 'RETURN'
            ? Math.abs(body.quantityDelta)
            : body.quantityDelta;

        const currentStock = Number(item.current_stock);
        const balanceAfter = Math.round((currentStock + signedDelta) * 1000) / 1000;
        if (balanceAfter < 0) {
          throw new AppError(
            400,
            'INSUFFICIENT_STOCK',
            `Cannot reduce ${item.name} below 0 (available: ${currentStock})`
          );
        }

        await tx.query(
          `UPDATE inventory_items
           SET current_stock = $1,
               cost_per_unit = COALESCE($2, cost_per_unit),
               last_restocked_at = CASE WHEN $3 = 'PURCHASE' THEN NOW() ELSE last_restocked_at END,
               updated_at = NOW()
           WHERE id = $4`,
          [balanceAfter, body.unitCost ?? null, body.movementType, item.id]
        );

        const movement = await tx.queryOne(
          `INSERT INTO stock_movements (
            restaurant_id, inventory_item_id, movement_type, quantity_delta, balance_after, unit_cost, notes, created_by_profile_id
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
          [
            restaurantId,
            item.id,
            body.movementType,
            signedDelta,
            balanceAfter,
            body.unitCost ?? Number(item.cost_per_unit),
            body.notes ?? null,
            req.actor?.id ?? null,
          ]
        );

        await writeAuditLog(tx, {
          restaurantId,
          actorProfileId: req.actor?.id ?? null,
          actorEmail: req.actor?.email ?? null,
          action: 'INVENTORY_MOVEMENT',
          entityType: 'inventory_item',
          entityId: item.id,
          metadata: { movementType: body.movementType, delta: signedDelta, balanceAfter },
        });

        return { movement, balanceAfter };
      });

      res.status(201).json(outcome);
    })
  );

  // Recipe Mapping for optional ingredient auto-deduction
  router.put(
    '/:restaurantId/inventory/recipes',
    requireRestaurantAccess(['restaurant_admin', 'manager'], 'inventory:write'),
    asyncHandler(async (req, res) => {
      const restaurantId = String(req.params.restaurantId);
      const body = z
        .object({
          menuItemId: z.string().uuid(),
          ingredients: z
            .array(
              z.object({
                inventoryItemId: z.string().uuid(),
                quantityRequired: z.number().positive(),
                unit: z.string().trim().min(1).max(30),
              })
            )
            .min(1),
        })
        .parse(req.body);

      const recipe = await db.transaction(async (tx) => {
        const menuItem = await tx.queryOne<{ id: string }>(
          'SELECT id FROM menu_items WHERE id = $1 AND restaurant_id = $2',
          [body.menuItemId, restaurantId]
        );
        if (!menuItem) throw new AppError(400, 'INVALID_ITEM', 'Menu item not found for restaurant');

        const rec = await tx.queryOne<{ id: string }>(
          `INSERT INTO recipes (restaurant_id, menu_item_id)
           VALUES ($1, $2)
           ON CONFLICT (menu_item_id) DO UPDATE SET updated_at = NOW()
           RETURNING id`,
          [restaurantId, body.menuItemId]
        );

        await tx.query('DELETE FROM recipe_ingredients WHERE recipe_id = $1', [rec!.id]);
        for (const ing of body.ingredients) {
          await tx.query(
            `INSERT INTO recipe_ingredients (restaurant_id, recipe_id, inventory_item_id, quantity_required, unit)
             VALUES ($1, $2, $3, $4, $5)`,
            [restaurantId, rec!.id, ing.inventoryItemId, ing.quantityRequired, ing.unit]
          );
        }
        return rec;
      });

      res.json({ recipe });
    })
  );

  return router;
}
