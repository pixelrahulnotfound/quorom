import type { ForgeClaims } from './auth';
import type { Tenant } from './types';

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: string;
    tenant?: Tenant;
    claims?: ForgeClaims;
  }
}
