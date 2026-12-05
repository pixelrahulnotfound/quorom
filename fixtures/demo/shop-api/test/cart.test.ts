import { describe, expect, it } from 'vitest';
import { cartTotal } from '../src/cart.js';
import { db } from '../src/db.js';

describe('cart', () => {
  it('returns zero for a missing order', () => {
    expect(cartTotal('missing')).toBe(0);
  });

  it('sums a stored order', () => {
    db.put({ id: 'o-2', total: 900, status: 'open' });
    expect(cartTotal('o-2')).toBe(900);
  });
});
