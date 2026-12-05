import { getOrder } from './orders.js';

export function checkout(orderId: string): { orderId: string; total: number } {
  const order = getOrder(orderId);
  if (!order) throw new Error('order not found');
  return { orderId: order.id, total: order.total };
}
