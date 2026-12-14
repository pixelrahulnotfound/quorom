import { describe, expect, it } from 'vitest';
import type { Store, Subscription } from '@quorum/db';
import { applyStripeEvent, assertReviewAllowed, BillingError, entitlementsFor } from '../src/billing.js';
import type { Env } from '../src/env.js';

describe('Stripe subscription synchronization', () => {
  it('does not overwrite subscription state or seats when checkout arrives after a subscription update', async () => {
    const subscription: Subscription = {
      tenantId: 'tenant-1',
      plan: 'team',
      status: 'trialing',
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      seats: 7,
      currentPeriodEnd: null,
      trialEndsAt: null,
      cancelAtPeriodEnd: false,
      updatedAt: new Date().toISOString(),
    };
    let tenantPlan = 'team';
    const store = {
      putSubscription: async (_tenantId: string, input: Partial<Subscription>) => {
        Object.assign(subscription, input);
        return subscription;
      },
      setTenantPlan: async (_tenantId: string, plan: string) => { tenantPlan = plan; },
    } as unknown as Store;
    const env = { STRIPE_TEAM_PRICE_ID: 'price_team' } as Env;

    await applyStripeEvent(store, env, {
      type: 'customer.subscription.created',
      data: { object: {
        id: 'sub_1',
        customer: 'cus_1',
        status: 'trialing',
        metadata: { tenant_id: 'tenant-1', plan: 'team' },
        items: { data: [{ quantity: 7, price: { id: 'price_team' } }] },
      } },
    });
    await applyStripeEvent(store, env, {
      type: 'checkout.session.completed',
      data: { object: { client_reference_id: 'tenant-1', customer: 'cus_1', subscription: 'sub_1' } },
    });

    expect(subscription.seats).toBe(7);
    expect(subscription.status).toBe('trialing');
    expect(tenantPlan).toBe('team');
  });

  it('blocks a workspace after its monthly review quota is exhausted', async () => {
    const store = {
      getSubscription: async () => null,
      getTenant: async () => ({ plan: 'open_source' }),
      countRunsSince: async () => 200,
    } as unknown as Store;

    const entitlements = await entitlementsFor(store, 'tenant-1');
    expect(entitlements.reviewQuota).toBe(200);
    await expect(assertReviewAllowed(store, 'tenant-1')).rejects.toBeInstanceOf(BillingError);
  });
});
