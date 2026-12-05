import { describe, expect, it } from 'vitest';
import { getOrder, listOrders } from '../src/orders.js';
import { db } from '../src/db.js';

describe('orders', () => {
  it('returns undefined for a missing order', () => {
    expect(getOrder('missing')).toBeUndefined();
  });

  it('lists stored orders', () => {
    db.put({ id: 'o-1', total: 500, status: 'open' });
    expect(listOrders().some((order) => order.id === 'o-1')).toBe(true);
  });
});
