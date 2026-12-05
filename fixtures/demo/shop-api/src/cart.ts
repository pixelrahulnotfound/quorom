import { getOrder } from './orders.js';

export function cartTotal(orderId: string): number {
  const order = getOrder(orderId);
  return order ? order.total : 0;
}
