import type { ImpactReport, PersonaSpec, ReviewPolicy, RiskBreakdown } from '@quorum/shared';
import { isDependencyManifest, matchesAnyGlob, matchesGlob } from './glob';
import type { DiffFile, Identity, OrgNode, ParsedDiff, PrMeta, ProfileRecord, ReviewComment } from './types';

export interface CodeownersRule {
  pattern: string;
  owners: string[];
}

export function parseCodeowners(text: string | null): CodeownersRule[] {
  if (!text) return [];
  const rules: CodeownersRule[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const pattern = parts[0]!;
    const owners = parts.slice(1).filter((p) => p.startsWith('@'));
    if (owners.length > 0) rules.push({ pattern, owners });
  }
  return rules;
}

function codeownersPatternToGlob(pattern: string): string {
  let glob = pattern;
  if (glob.startsWith('/')) glob = glob.slice(1);
  else if (!glob.includes('/')) glob = `**/${glob}`;
  if (glob.endsWith('/')) glob += '**';
  return glob;
}

export function codeownersOwnersForPath(rules: CodeownersRule[], path: string): string[] {
  let owners: string[] = [];
  for (const rule of rules) {
    if (matchesGlob(path, codeownersPatternToGlob(rule.pattern))) owners = rule.owners;
  }
  return owners;
}

export function ownerKey(owner: string): string {
  return owner.replace(/^@/, '').toLowerCase();
}

function profileUsable(profile: ProfileRecord | undefined | null): profile is ProfileRecord {
  if (!profile || !profile.body) return false;
  if (profile.scope === 'person' && profile.consentStatus !== 'granted') return false;
  if (profile.consentStatus === 'revoked') return false;
  return true;
}

function findProfile(profiles: ProfileRecord[], id: string | null | undefined): ProfileRecord | null {
  if (!id) return null;
  const found = profiles.find((p) => p.id === id);
  return profileUsable(found) ? found : null;
}

function houseStyle(
  profiles: ProfileRecord[],
  kind: 'team_house_style' | 'org_house_style',
): ProfileRecord | null {
  const scope = kind === 'team_house_style' ? 'team' : 'org';
  const candidates = profiles.filter((p) => p.scope === scope && profileUsable(p));
  return candidates[0] ?? profiles.find((p) => profileUsable(p)) ?? null;
}

function nodeProfile(node: OrgNode | undefined, profiles: ProfileRecord[]): ProfileRecord | null {
  if (!node) return null;
  const direct = findProfile(profiles, node.profileId);
  if (direct) return direct;
  const owned = profiles.find(
    (p) => p.ownerIdentityId && node.identityId && p.ownerIdentityId === node.identityId && profileUsable(p),
  );
  return owned ?? null;
}

function displayLabel(levelName: string, level: number, profile: ProfileRecord | null, mode: 'role' | 'attributed'): string {
  if (mode === 'attributed' && profile && profile.scope === 'person' && profile.displayMode === 'attributed' && profile.consentStatus === 'granted') {
    return `L${level} · modeled on ${profile.name}'s documented preferences`;
  }
  return `L${level} · ${levelName} persona`;
}

function personaFor(
  level: ReviewPolicy['levels'][number],
  profile: ProfileRecord | null,
  displayMode: 'role' | 'attributed',
): PersonaSpec {
  return {
    level: level.level,
    id: level.id,
    name: level.name,
    label: profile?.name ?? level.name,
    displayLabel: displayLabel(level.name, level.level, profile, displayMode),
    mode: level.mode,
    focus: level.focus,
    enterWhen: level.enterWhen,
    humanRequired: level.humanRequired,
    blocking: level.blocking,
    maxComments: level.maxComments,
    profileVersionId: profile?.activeVersionId ?? null,
    profile: profile?.body ?? null,
    houseStyle: Boolean(profile && profile.scope !== 'person'),
  };
}

export interface ChainInput {
  policy: ReviewPolicy;
  pr: PrMeta;
  diff: ParsedDiff;
  impact: ImpactReport | null;
  risk: RiskBreakdown;
  org: { nodes: OrgNode[]; identities: Identity[]; profiles: ProfileRecord[] };
  codeowners: string | null;
  displayMode: 'role' | 'attributed';
}

export function resolveChain(input: ChainInput): PersonaSpec[] {
  const { policy, pr, diff, org, codeowners, displayMode } = input;
  const authorLogin = pr.authorLogin.toLowerCase();
  const authorIdentity = org.identities.find((i) => i.githubLogin.toLowerCase() === authorLogin);
  const authorNode = authorIdentity
    ? org.nodes.find((n) => n.type === 'person' && n.identityId === authorIdentity.id)
    : undefined;
  const changedPaths = diff.files.map((f) => f.path);
  const rules = parseCodeowners(codeowners);
  const levels = policy.levels.slice().sort((a, b) => a.level - b.level);

  return levels.map((level) => {
    const source = level.reviewerSource;
    let profile: ProfileRecord | null = null;

    if (source.kind === 'peer') {
      const siblings = org.nodes.filter(
        (n) =>
          n.type === 'person' &&
          n.parentId &&
          n.parentId === authorNode?.parentId &&
          n.identityId !== authorIdentity?.id,
      );
      const candidates = siblings
        .map((n) => ({ node: n, profile: nodeProfile(n, org.profiles) }))
        .filter((c): c is { node: OrgNode; profile: ProfileRecord } => Boolean(c.profile));
      if (candidates.length > 0) {
        if (source.selection === 'round_robin') {
          profile = candidates[pr.number % candidates.length]!.profile;
        } else if (source.selection === 'path_match') {
          let best = candidates[0]!;
          let bestScore = -1;
          for (const candidate of candidates) {
            const score = (candidate.profile.body?.rules ?? []).reduce((sum, rule) => {
              const globs = rule.appliesTo?.pathGlobs ?? [];
              return sum + (globs.some((g) => changedPaths.some((p) => matchesGlob(p, g))) ? 1 : 0);
            }, 0);
            if (score > bestScore) {
              best = candidate;
              bestScore = score;
            }
          }
          profile = best.profile;
        } else {
          const sorted = candidates.slice().sort((a, b) => {
            const at = String(a.node.attrs?.lastAssignedAt ?? '');
            const bt = String(b.node.attrs?.lastAssignedAt ?? '');
            return at.localeCompare(bt);
          });
          profile = sorted[0]!.profile;
        }
      }
    } else if (source.kind === 'manager_of_author') {
      let cursor = authorNode;
      for (let hop = 0; hop < source.hops && cursor?.parentId; hop += 1) {
        cursor = org.nodes.find((n) => n.id === cursor?.parentId);
        const found = nodeProfile(cursor, org.profiles);
        if (found) {
          profile = found;
          break;
        }
      }
    } else if (source.kind === 'codeowners') {
      const locByOwner = new Map<string, number>();
      for (const file of diff.files) {
        const owners = codeownersOwnersForPath(rules, file.path);
        for (const owner of owners) {
          const key = ownerKey(owner);
          locByOwner.set(key, (locByOwner.get(key) ?? 0) + file.additions + file.deletions);
        }
      }
      const topOwners = Array.from(locByOwner.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, source.maxOwners)
        .map(([key]) => key);
      for (const key of topOwners) {
        const identity = org.identities.find((i) => i.githubLogin.toLowerCase() === key);
        const node = identity ? org.nodes.find((n) => n.identityId === identity.id) : undefined;
        const found = nodeProfile(node, org.profiles);
        if (found) {
          profile = found;
          break;
        }
        const teamNode = org.nodes.find(
          (n) => n.type === 'team' && n.name.toLowerCase() === key.split('/').pop(),
        );
        const teamProfile = nodeProfile(teamNode, org.profiles);
        if (teamProfile) {
          profile = teamProfile;
          break;
        }
      }
    } else if (source.kind === 'node') {
      profile = nodeProfile(org.nodes.find((n) => n.id === source.nodeId), org.profiles);
    }

    if (!profile) profile = houseStyle(org.profiles, level.fallbackProfile);
    return personaFor(level, profile, displayMode);
  });
}

export interface EscalationInput {
  policy: ReviewPolicy;
  level: PersonaSpec;
  risk: RiskBreakdown;
  diff: ParsedDiff;
  impact: ImpactReport | null;
  changedLoc: number;
  novelty?: number;
  isFirstTimeAuthor?: boolean;
  priorFindings: Array<{ severity: string; confidence: number }>;
  trivial: boolean;
}

export function forcedLevelForPath(path: string, policy: ReviewPolicy): number | null {
  let forced: number | null = null;
  for (const pattern of policy.triggers.sensitivePaths) {
    if (pattern.forceLevel && matchesAnyGlob(path, [pattern.glob])) {
      forced = Math.max(forced ?? 1, pattern.forceLevel);
    }
  }
  return forced;
}

export function evaluateEscalation(input: EscalationInput): { enter: boolean; reasons: string[] } {
  const { policy, level, risk, diff, impact, changedLoc, priorFindings, trivial } = input;
  if (level.mode === 'skip') return { enter: false, reasons: ['mode:skip'] };
  if (trivial && level.level > policy.trivial.stopAtLevel) {
    return { enter: false, reasons: ['trivial'] };
  }
  if (level.level === 1) return { enter: true, reasons: ['always'] };

  const reasons: string[] = [];
  const changedPaths = diff.files.map((f) => f.path);
  const forced = changedPaths
    .map((p) => forcedLevelForPath(p, policy))
    .filter((v): v is number => v !== null);
  if (forced.some((v) => v >= level.level)) reasons.push('forced_sensitive_path');

  const enterWhen = level.enterWhen;
  if (enterWhen === 'always') {
    return { enter: true, reasons: reasons.length ? reasons : ['always'] };
  }

  const riskThreshold = level.humanRequired && level.level === 4 ? Math.max(policy.triggers.riskAtLeast, 80) : policy.triggers.riskAtLeast;

  for (const trigger of enterWhen) {
    if (trigger === 'risk_high' && risk.score >= riskThreshold) reasons.push('risk_high');
    if (trigger === 'sensitive_path' && changedPaths.some((p) => matchesAnyGlob(p, policy.triggers.sensitivePaths.map((s) => s.glob)))) {
      reasons.push('sensitive_path');
    }
    if (trigger === 'blast_radius' && impact && impact.impactedSymbolCount >= policy.triggers.blastRadiusSymbols) {
      reasons.push('blast_radius');
    }
    if (trigger === 'public_api' && impact?.publicApiChanged) reasons.push('public_api');
    if (trigger === 'dependency' && changedPaths.some((p) => isDependencyManifest(p))) reasons.push('dependency');
    if (trigger === 'large_change' && changedLoc >= policy.triggers.largeChangeLoc) reasons.push('large_change');
    if (trigger === 'first_time_author' && (input.isFirstTimeAuthor || input.novelty === 100)) reasons.push('first_time_author');
    if (trigger === 'prior_level_blocker' && priorFindings.some((f) => f.severity === 'blocker' || f.severity === 'major')) {
      reasons.push('prior_level_blocker');
    }
    if (trigger === 'low_confidence' && priorFindings.length > 0) {
      const mean = priorFindings.reduce((sum, f) => sum + f.confidence, 0) / priorFindings.length;
      if (mean < policy.triggers.lowConfidenceBelow) reasons.push('low_confidence');
    }
  }

  return { enter: reasons.length > 0, reasons: Array.from(new Set(reasons)) };
}

export function touchedLocByFile(diff: ParsedDiff): Map<string, number> {
  const map = new Map<string, number>();
  for (const file of diff.files) map.set(file.path, file.additions + file.deletions);
  return map;
}

export function topChangedFiles(diff: ParsedDiff, limit: number): DiffFile[] {
  return diff.files
    .slice()
    .sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions))
    .slice(0, limit);
}

export type { ReviewComment };
