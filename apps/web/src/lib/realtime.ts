import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { getApiUrl, getStoredToken } from './api';

export function useRestaurantRealtime(
  restaurantId: string | undefined,
  onEvent?: (type: string, payload: Record<string, unknown>) => void
) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!restaurantId) return;
    const token = getStoredToken();
    if (!token) return;

    const url = getApiUrl(
      `/realtime/restaurants/${restaurantId}/stream?authToken=${encodeURIComponent(token)}`
    );
    const source = new EventSource(url);

    source.addEventListener('CONNECTED', () => setConnected(true));
    source.onerror = () => setConnected(false);

    const events = [
      'ORDER_CREATED',
      'ORDER_UPDATED',
      'TABLE_UPDATED',
      'OCCUPANCY_UPDATED',
      'SERVICE_REQUEST_CREATED',
      'SERVICE_REQUEST_UPDATED',
      'PAYMENT_UPDATED',
      'MENU_UPDATED',
    ];

    const handler = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as { type: string; payload: Record<string, unknown> };
        onEvent?.(parsed.type, parsed.payload);
      } catch {
        // ignore parse errors
      }
      void queryClient.invalidateQueries({ queryKey: ['restaurant', restaurantId] });
    };

    for (const evName of events) {
      source.addEventListener(evName, handler);
    }

    return () => {
      setConnected(false);
      source.close();
    };
  }, [restaurantId, queryClient, onEvent]);

  return { connected };
}

export function useOrderRealtime(orderId: string | undefined) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!orderId) return;
    const url = getApiUrl(`/realtime/public/orders/${orderId}/stream`);
    const source = new EventSource(url);

    source.addEventListener('CONNECTED', () => setConnected(true));
    source.onerror = () => setConnected(false);

    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: ['public-order', orderId] });
    };

    source.addEventListener('ORDER_UPDATED', invalidate);
    source.addEventListener('PAYMENT_UPDATED', invalidate);

    return () => {
      setConnected(false);
      source.close();
    };
  }, [orderId, queryClient]);

  return { connected };
}

export function useTableRealtime(tableId: string | undefined, slug: string) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!tableId || !slug) return;
    const url = getApiUrl(`/realtime/public/tables/${tableId}/stream`);
    const source = new EventSource(url);

    source.addEventListener('CONNECTED', () => setConnected(true));
    source.onerror = () => setConnected(false);

    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: ['public-menu', slug] });
    };

    source.addEventListener('ORDER_CREATED', invalidate);
    source.addEventListener('ORDER_UPDATED', invalidate);
    source.addEventListener('PAYMENT_UPDATED', invalidate);

    return () => {
      setConnected(false);
      source.close();
    };
  }, [tableId, slug, queryClient]);

  return { connected };
}
