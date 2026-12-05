import { DEMO_ORG } from '@quorum/engine';
import type { Identity, OrgNode, ProfileRecord } from '@quorum/engine';
import type { Tenant } from './types';

export interface OrgSnapshot {
  nodes: OrgNode[];
  identities: Identity[];
  profiles: ProfileRecord[];
}

export interface OrgSource {
  load(tenant: Tenant): Promise<OrgSnapshot>;
}

export class DemoOrgSource implements OrgSource {
  async load(tenant: Tenant): Promise<OrgSnapshot> {
    if (tenant.cloudId !== 'demo-cloud') return emptyOrg();
    return {
      nodes: structuredClone(DEMO_ORG.nodes),
      identities: structuredClone(DEMO_ORG.identities),
      profiles: structuredClone(DEMO_ORG.profiles),
    };
  }
}

export function emptyOrg(): OrgSnapshot {
  return { nodes: [], identities: [], profiles: [] };
}
