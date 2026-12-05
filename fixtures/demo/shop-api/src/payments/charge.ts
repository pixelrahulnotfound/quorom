import { db } from '../db.js';

export async function charge(orderId: string): Promise<{ orderId: string; status: string }> {
  const order = db.get(orderId);
  if (!order) throw new Error('order not found');
  db.put({ ...order, status: 'paid' });
  return { orderId, status: 'paid' };
}
