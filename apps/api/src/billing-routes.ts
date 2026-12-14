import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from './deps.js';
import { atLeast, authenticate, type Principal } from './auth.js';
import { applyStripeEvent, BillingError, createCheckoutSession, createPortalSession, entitlementsFor, verifyStripeSignature } from './billing.js';

export function registerBillingRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { store, env } = deps;

  async function guard(request: FastifyRequest, role: Principal['role'] = 'viewer', scope = 'review:read'): Promise<Principal> {
    const principal = await authenticate(store, env, request);
    if (!atLeast(principal.role, role)) throw new BillingError(403, 'forbidden', `${role} role required`);
    if (!principal.scopes.includes(scope) && !principal.scopes.includes('admin')) throw new BillingError(403, 'forbidden', `missing scope ${scope}`);
    return principal;
  }

  app.get('/v1/billing', async (request) => {
    const principal = await guard(request, 'viewer');
    return entitlementsFor(store, principal.tenantId);
  });

  app.post('/v1/billing/checkout', async (request) => {
    const principal = await guard(request, 'admin', 'billing:write');
    const body = z.object({ seats: z.number().int().positive().max(500).optional() }).parse(request.body ?? {});
    const [user, subscription, members] = await Promise.all([
      principal.userId ? store.getUser(principal.userId) : Promise.resolve(null),
      store.getSubscription(principal.tenantId),
      store.listMemberships(principal.tenantId),
    ]);
    const seats = body.seats ?? Math.max(1, subscription?.seats ?? members.length);
    if (subscription?.stripeCustomerId && subscription.stripeSubscriptionId && subscription.status === 'active') {
      const portal = await createPortalSession(env, subscription.stripeCustomerId);
      return { url: portal.url, mode: 'portal' as const };
    }
    const checkout = await createCheckoutSession(env, {
      tenantId: principal.tenantId,
      email: user?.email ?? 'owner@example.com',
      seats,
    });
    return { url: checkout.url, mode: 'checkout' as const };
  });

  app.post('/v1/billing/portal', async (request) => {
    const principal = await guard(request, 'admin', 'billing:write');
    const subscription = await store.getSubscription(principal.tenantId);
    if (!subscription?.stripeCustomerId) throw new BillingError(409, 'no_customer', 'No Stripe customer on file. Start a subscription first.');
    const portal = await createPortalSession(env, subscription.stripeCustomerId);
    return { url: portal.url };
  });

  app.post('/webhooks/stripe', async (request, reply) => {
    if (!env.STRIPE_WEBHOOK_SECRET) return reply.code(503).send({ error: { code: 'billing_disabled', message: 'STRIPE_WEBHOOK_SECRET is not configured' } });
    const rawBody = (request as FastifyRequest & { rawBody?: string }).rawBody ?? '';
    const signature = request.headers['stripe-signature'];
    if (typeof signature !== 'string' || !verifyStripeSignature(env.STRIPE_WEBHOOK_SECRET, rawBody, signature)) {
      return reply.code(401).send({ error: { code: 'invalid_signature', message: 'Invalid Stripe signature' } });
    }
    let event: { id?: string; type: string; data: { object: Record<string, unknown> } };
    try {
      event = JSON.parse(rawBody) as typeof event;
    } catch {
      return reply.code(400).send({ error: { code: 'invalid_body', message: 'Invalid JSON' } });
    }
    if (!event.type) return reply.code(400).send({ error: { code: 'invalid_event', message: 'Missing event type' } });
    const deliveryId = event.id ?? `stripe-${Date.now()}`;
    if (!(await store.claimDelivery('stripe', deliveryId, event.type))) return reply.code(202).send({ duplicate: true });
    await applyStripeEvent(store, env, event);
    return { received: true };
  });
}
