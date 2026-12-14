import { Router } from 'express';
import type { RequestWithAuth } from '../middleware/auth.js';
import { requireRestaurantAccess } from '../middleware/rbac.js';
import { realtimeHub } from '../realtime/hub.js';

export function createRealtimeRouter(): Router {
  const router = Router();

  // Authenticated restaurant stream (Admin, KDS, Waiter, POS, Floor Manager)
  router.get(
    '/restaurants/:restaurantId/stream',
    requireRestaurantAccess(),
    (req: RequestWithAuth, res) => {
      const restaurantId = String(req.params.restaurantId ?? '');
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      res.write(`event: CONNECTED\ndata: ${JSON.stringify({ restaurantId })}\n\n`);
      const unsubscribe = realtimeHub.subscribeRestaurant(restaurantId, res);
      const heartbeat = setInterval(() => {
        res.write(': ping\n\n');
      }, 25000);

      req.on('close', () => {
        clearInterval(heartbeat);
        unsubscribe();
      });
    }
  );

  // Public customer order-tracking stream (scoped strictly to single order UUID)
  router.get('/public/orders/:orderId/stream', (req, res) => {
    const orderId = String(req.params.orderId ?? '');
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: CONNECTED\ndata: ${JSON.stringify({ orderId })}\n\n`);
    const unsubscribe = realtimeHub.subscribeOrder(orderId, res);
    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  // Public customer table-scoped order status stream
  router.get('/public/tables/:tableId/stream', (req, res) => {
    const tableId = String(req.params.tableId ?? '');
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: CONNECTED\ndata: ${JSON.stringify({ tableId })}\n\n`);
    const unsubscribe = realtimeHub.subscribeTable(tableId, res);
    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  return router;
}
