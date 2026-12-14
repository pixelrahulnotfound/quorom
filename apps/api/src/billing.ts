import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Store, Subscription } from '@quorum/db';
import { planFor, PLAN_CATALOG, type PlanDefinition } from '@quorum/shared';
import type { Env } from './env.js';

export class BillingError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface Entitlements {
  plan: PlanDefinition;
  subscription: Subscription | null;
  trialing: boolean;
  active: boolean;
  reviewQuota: number | null;
  reviewsUsed: number;
  privateRepos: boolean;
  githubAppPublishing: boolean;
}

const STRIPE_API = 'https://api.stripe.com/v1';

async function stripeRequest(env: Env, method: 'GET' | 'POST', path: string, form?: Record<string, string>): Promise<Record<string, unknown>> {
  if (!env.STRIPE_SECRET_KEY) throw new BillingError(503, 'billing_disabled', 'Billing is not configured');
  const response = await fetch(`${STRIPE_API}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'content-type': 'application/x-www-form-urlencoded',
      'user-agent': 'quorum-billing',
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const text = await response.text();
  const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (!response.ok) {
    const error = (body.error as { message?: string } | undefined)?.message ?? `Stripe ${method} ${path} failed: ${response.status}`;
    throw new BillingError(502, 'stripe_error', error);
  }
  return body;
}

export function billingEnabled(env: Env): boolean {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_TEAM_PRICE_ID);
}

export async function createCheckoutSession(
  env: Env,
  input: { tenantId: string; email: string; seats: number },
): Promise<{ url: string }> {
  if (!billingEnabled(env)) throw new BillingError(503, 'billing_disabled', 'Billing is not configured');
  const form: Record<string, string> = {
    mode: 'subscription',
    'line_items[0][price]': env.STRIPE_TEAM_PRICE_ID!,
    'line_items[0][quantity]': String(Math.max(1, input.seats)),
    client_reference_id: input.tenantId,
    customer_email: input.email,
    'subscription_data[metadata][tenant_id]': input.tenantId,
    'subscription_data[metadata][plan]': 'team',
    'subscription_data[trial_period_days]': String(PLAN_CATALOG.team.trialDays),
    allow_promotion_codes: 'true',
    success_url: env.STRIPE_APP_SUCCESS_URL ?? `${env.WEB_BASE_URL}/app/billing?checkout=success`,
    cancel_url: env.STRIPE_APP_CANCEL_URL ?? `${env.WEB_BASE_URL}/app/billing?checkout=cancel`,
  };
  const body = await stripeRequest(env, 'POST', '/checkout/sessions', form);
  return { url: String(body.url ?? '') };
}

export async function createPortalSession(env: Env, customerId: string): Promise<{ url: string }> {
  const body = await stripeRequest(env, 'POST', '/billing_portal/sessions', {
    customer: customerId,
    return_url: `${env.WEB_BASE_URL}/app/billing`,
  });
  return { url: String(body.url ?? '') };
}

export function verifyStripeSignature(secret: string, rawBody: string, header: string | undefined, toleranceSeconds = 300): boolean {
  if (!header) return false;
  const parts = header.split(',').reduce<Record<string, string[]>>((acc, entry) => {
    const index = entry.indexOf('=');
    if (index <= 0) return acc;
    const key = entry.slice(0, index);
    const value = entry.slice(index + 1);
    (acc[key] ??= []).push(value);
    return acc;
  }, {});
  const timestamp = parts.t?.[0];
  const signatures = parts.v1 ?? [];
  if (!timestamp) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
  return signatures.some((signature) => {
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}

interface StripeEvent {
  type: string;
  data: { object: Record<string, unknown> };
}

interface StripeSubscriptionObject {
  id: string;
  customer: string;
  status: string;
  current_period_end?: number;
  trial_end?: number | null;
  cancel_at_period_end?: boolean;
  metadata?: { tenant_id?: string; plan?: string };
  items?: { data?: Array<{ quantity?: number; price?: { id?: string } }> };
}

function planFromPrice(env: Env, priceId: string | undefined, metadataPlan: string | undefined): string {
  if (metadataPlan === 'enterprise') return 'enterprise';
  if (metadataPlan === 'team' || metadataPlan === 'business') return 'team';
  if (priceId && priceId === env.STRIPE_TEAM_PRICE_ID) return 'team';
  return 'team';
}

export async function applyStripeEvent(store: Store, env: Env, event: StripeEvent): Promise<void> {
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as { client_reference_id?: string; customer?: string; subscription?: string };
    const tenantId = session.client_reference_id;
    if (tenantId) {
      await store.putSubscription(tenantId, {
        stripeCustomerId: session.customer ?? null,
        stripeSubscriptionId: session.subscription ?? null,
      });
    }
    return;
  }

  if (event.type.startsWith('customer.subscription.')) {
    const subscription = event.data.object as unknown as StripeSubscriptionObject;
    const tenantId = subscription.metadata?.tenant_id ?? (await store.findSubscriptionByStripeId(subscription.id))?.tenantId;
    if (!tenantId) return;
    const priceId = subscription.items?.data?.[0]?.price?.id;
    const plan = planFromPrice(env, priceId, subscription.metadata?.plan);
    const seats = subscription.items?.data?.[0]?.quantity ?? 1;
    const status = event.type === 'customer.subscription.deleted' ? 'canceled' : subscription.status;
    await store.putSubscription(tenantId, {
      plan,
      status,
      stripeCustomerId: subscription.customer,
      stripeSubscriptionId: subscription.id,
      seats,
      currentPeriodEnd: subscription.current_period_end ? new Date(subscription.current_period_end * 1000).toISOString() : null,
      trialEndsAt: subscription.trial_end ? new Date(subscription.trial_end * 1000).toISOString() : null,
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
    });
    await store.setTenantPlan(tenantId, status === 'canceled' ? 'open_source' : plan);
    return;
  }

  if (event.type === 'invoice.payment_failed') {
    const invoice = event.data.object as { subscription?: string };
    if (!invoice.subscription) return;
    const existing = await store.findSubscriptionByStripeId(invoice.subscription);
    if (existing) await store.putSubscription(existing.tenantId, { status: 'past_due' });
  }
}

export async function entitlementsFor(store: Store, tenantId: string): Promise<Entitlements> {
  const [subscription, tenant] = await Promise.all([store.getSubscription(tenantId), store.getTenant(tenantId)]);
  let rawPlan = subscription?.plan ?? tenant?.plan ?? 'open_source';
  const trialing = subscription?.status === 'trialing';
  const trialExpired = trialing && subscription?.trialEndsAt ? new Date(subscription.trialEndsAt).getTime() < Date.now() : false;
  if (subscription && (subscription.status === 'canceled' || subscription.status === 'unpaid' || trialExpired)) {
    rawPlan = 'open_source';
  }
  const plan = planFor(rawPlan);
  const now = new Date();
  const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const reviewsUsed = await store.countRunsSince(tenantId, periodStart);
  return {
    plan,
    subscription,
    trialing: trialing && !trialExpired,
    active: Boolean(subscription && ['active', 'trialing'].includes(subscription.status)) || rawPlan === 'open_source',
    reviewQuota: plan.maxMonthlyReviews,
    reviewsUsed,
    privateRepos: plan.features.privateRepos,
    githubAppPublishing: plan.features.githubAppPublishing,
  };
}

export async function assertReviewAllowed(store: Store, tenantId: string): Promise<void> {
  const entitlements = await entitlementsFor(store, tenantId);
  if (entitlements.reviewQuota !== null && entitlements.reviewsUsed >= entitlements.reviewQuota) {
    throw new BillingError(402, 'quota_exceeded', `Monthly review limit (${entitlements.reviewQuota}) reached for the ${entitlements.plan.name} plan`);
  }
}
