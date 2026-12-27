// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import {
  DEFAULT_PASSWORD_POLICY,
  PASSWORD_RULE_IDS,
  normalizePasswordPolicy,
  passwordRuleResults,
  missingPasswordRules,
  type PasswordPolicy,
  type PasswordRule,
} from './password-policy.generated';

// The rules come from the CSMS, which enforces them with 400 WEAK_PASSWORD. The app reads the live
// policy from GET /v1/security/public (features/password-policy.ts) and shows it as a checklist.
export * from './password-policy.generated';

/** The policy of a GET /v1/security/public body, or the default when it has none. */
export function policyFromSecurityPublic(body: unknown): PasswordPolicy {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return DEFAULT_PASSWORD_POLICY;
  }
  const raw = (body as Record<string, unknown>).passwordPolicy;
  return raw != null && typeof raw === 'object' && !Array.isArray(raw)
    ? normalizePasswordPolicy(raw as Record<string, unknown>)
    : DEFAULT_PASSWORD_POLICY;
}

/** Rules in display order, without duplicates. */
export function inRuleOrder(rules: Iterable<PasswordRule>): PasswordRule[] {
  const set = new Set(rules);
  return PASSWORD_RULE_IDS.filter((rule) => set.has(rule));
}

/** Keeps the known rule ids of a WEAK_PASSWORD `missing` list, in display order. */
export function knownPasswordRules(missing: unknown): PasswordRule[] {
  if (!Array.isArray(missing)) return [];
  const known = new Set<string>(PASSWORD_RULE_IDS);
  return inRuleOrder(
    missing.filter((rule): rule is PasswordRule => typeof rule === 'string' && known.has(rule)),
  );
}

/**
 * The checklist under a new password field: the rules of the policy, the maximum length only once
 * the password exceeds it, and every rule a WEAK_PASSWORD reply named, marked unmet.
 */
export function passwordChecklist(
  password: string,
  policy: PasswordPolicy,
  serverMissing?: readonly PasswordRule[] | null,
): { rule: PasswordRule; met: boolean }[] {
  const refused = new Set(serverMissing ?? []);
  const results = new Map<PasswordRule, boolean>(
    passwordRuleResults(password, policy).map(({ rule, met }) => [rule, met && !refused.has(rule)]),
  );
  if (missingPasswordRules(password, policy).includes('maxLength')) results.set('maxLength', false);
  for (const rule of refused) results.set(rule, false);
  return inRuleOrder(results.keys()).map((rule) => ({ rule, met: results.get(rule) === true }));
}
