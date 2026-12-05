import type { Order } from './orders.js';

const orders = new Map<string, Order>();

export const db = {
  get(id: string): Order | undefined {
    return orders.get(id);
  },
  list(): Order[] {
    return [...orders.values()];
  },
  put(order: Order): void {
    orders.set(order.id, order);
  },
  refund(_id: string): boolean {
    return true;
  },
};
