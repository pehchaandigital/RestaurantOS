import type { Response } from 'express';

export interface RealtimeEvent {
  type:
    | 'ORDER_CREATED'
    | 'ORDER_UPDATED'
    | 'TABLE_UPDATED'
    | 'OCCUPANCY_UPDATED'
    | 'SERVICE_REQUEST_CREATED'
    | 'SERVICE_REQUEST_UPDATED'
    | 'PAYMENT_UPDATED'
    | 'MENU_UPDATED';
  restaurantId: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

class RealtimeHub {
  private restaurantClients = new Map<string, Set<Response>>();
  private orderClients = new Map<string, Set<Response>>();
  private tableClients = new Map<string, Set<Response>>();

  subscribeRestaurant(restaurantId: string, res: Response): () => void {
    let set = this.restaurantClients.get(restaurantId);
    if (!set) {
      set = new Set();
      this.restaurantClients.set(restaurantId, set);
    }
    set.add(res);
    return () => {
      set?.delete(res);
      if (set && set.size === 0) {
        this.restaurantClients.delete(restaurantId);
      }
    };
  }

  subscribeOrder(orderId: string, res: Response): () => void {
    let set = this.orderClients.get(orderId);
    if (!set) {
      set = new Set();
      this.orderClients.set(orderId, set);
    }
    set.add(res);
    return () => {
      set?.delete(res);
      if (set && set.size === 0) {
        this.orderClients.delete(orderId);
      }
    };
  }

  subscribeTable(tableId: string, res: Response): () => void {
    let set = this.tableClients.get(tableId);
    if (!set) {
      set = new Set();
      this.tableClients.set(tableId, set);
    }
    set.add(res);
    return () => {
      set?.delete(res);
      if (set && set.size === 0) {
        this.tableClients.delete(tableId);
      }
    };
  }

  publish(
    event: Omit<RealtimeEvent, 'timestamp'> & { orderId?: string; tableId?: string | null }
  ): void {
    const fullEvent: RealtimeEvent = {
      type: event.type,
      restaurantId: event.restaurantId,
      payload: event.payload,
      timestamp: new Date().toISOString(),
    };
    const serialized = `event: ${fullEvent.type}\ndata: ${JSON.stringify(fullEvent)}\n\n`;

    const restSet = this.restaurantClients.get(event.restaurantId);
    if (restSet) {
      for (const client of restSet) {
        client.write(serialized);
      }
    }

    if (event.orderId) {
      const ordSet = this.orderClients.get(event.orderId);
      if (ordSet) {
        for (const client of ordSet) {
          client.write(serialized);
        }
      }
    }

    if (event.tableId) {
      const tblSet = this.tableClients.get(event.tableId);
      if (tblSet) {
        for (const client of tblSet) {
          client.write(serialized);
        }
      }
    }
  }
}

export const realtimeHub = new RealtimeHub();
