import { db } from './db.js';

export interface Order {
  id: string;
  total: number;
  status: 'open' | 'paid' | 'refunded';
}

export function getOrder(id: string): Order | undefined {
  return db.get(id);
}

export function listOrders(): Order[] {
  return db.list();
}
