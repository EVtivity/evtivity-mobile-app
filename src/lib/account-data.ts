// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { api, ApiError } from './api';

/** Query key of GET /v1/portal/driver/account/deletion. */
export const ACCOUNT_DELETION_KEY = ['portal-account-deletion'] as const;

/** What stops the driver from deleting the account now (the 409 codes of the delete route). */
export type AccountDeletionBlocker =
  | 'DRIVER_HAS_ACTIVE_SESSION'
  | 'DRIVER_HAS_OPEN_PAYMENT_HOLD'
  | 'DRIVER_HAS_UNPAID_BALANCE'
  | 'DRIVER_HAS_UNSETTLED_CHARGES';

export const ACCOUNT_DELETION_BLOCKERS: readonly AccountDeletionBlocker[] = [
  'DRIVER_HAS_ACTIVE_SESSION',
  'DRIVER_HAS_OPEN_PAYMENT_HOLD',
  'DRIVER_HAS_UNPAID_BALANCE',
  'DRIVER_HAS_UNSETTLED_CHARGES',
];

/** GET /v1/portal/driver/account/deletion. */
export interface AccountDeletionStatus {
  /** The proofs the deletion accepts: a factor the driver holds or a recovery code, else the password. */
  proofKinds: string[];
  /** email or sms: where a code proof is sent. */
  codeMethod: string | null;
  blockers: AccountDeletionBlocker[];
  /**
   * The prepaid credit on the driver's own RFID cards, null when none (absent
   * on an older server). It does not stop the deletion: the dialog warns that
   * the credit is lost and not refunded.
   */
  prepaidBalance?: { cents: number; currency: string } | null;
}

/**
 * The proofs this app can give: an authenticator code, an emailed or texted
 * code, a recovery code or the password. A passkey proof and the SSO proof
 * are given in the driver portal (the app has no passkey or SSO sign-in).
 */
export type AppProofKind = 'totp' | 'code' | 'recovery_code' | 'password';

// The first kind the account has is the default, as in the portal.
const APP_PROOF_ORDER: readonly AppProofKind[] = ['totp', 'code', 'recovery_code', 'password'];

/** The `proof` body of POST /v1/portal/driver/account/delete. */
export interface FactorProof {
  kind: AppProofKind;
  code?: string;
  challengeId?: number;
  password?: string;
  recoveryCode?: string;
}

/** The proof kinds of the account this app can offer, in the order shown. */
export function appProofKinds(kinds: readonly string[]): AppProofKind[] {
  return APP_PROOF_ORDER.filter((k) => kinds.includes(k));
}

/** True when the account takes proofs but none this app can give (a passkey only): the portal is the way. */
export function needsPortalProof(kinds: readonly string[]): boolean {
  return kinds.length > 0 && appProofKinds(kinds).length === 0;
}

const SIX_DIGITS = /^\d{6}$/;

/** The finished proof of a kind from what the driver typed, null while incomplete. */
export function buildFactorProof(
  kind: AppProofKind,
  input: { code: string; challengeId?: number; password: string; recoveryCode: string },
): FactorProof | null {
  if (kind === 'password') return input.password !== '' ? { kind, password: input.password } : null;
  if (kind === 'recovery_code') {
    const typed = input.recoveryCode.trim();
    return typed !== '' ? { kind, recoveryCode: typed } : null;
  }
  const code = input.code.trim();
  if (!SIX_DIGITS.test(code)) return null;
  if (kind === 'totp') return { kind, code };
  return input.challengeId != null ? { kind, code, challengeId: input.challengeId } : null;
}

/** The blocker a 409 of the delete route names, else null. */
export function deletionBlockerOf(err: unknown): AccountDeletionBlocker | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const code = err.code;
  return ACCOUNT_DELETION_BLOCKERS.find((b) => b === code) ?? null;
}

/** The proof kinds a 400 of a missing or wrong kind of proof lists, else null. */
export function refusedProofKinds(err: unknown): string[] | null {
  if (!(err instanceof ApiError) || err.status !== 400) return null;
  const kinds = (err.body as { proofKinds?: unknown } | null)?.proofKinds;
  return Array.isArray(kinds) ? kinds.filter((k): k is string => typeof k === 'string') : null;
}

/** What deleting the account needs now. Works while a legal document is owed. */
export function getAccountDeletionStatus(): Promise<AccountDeletionStatus> {
  return api.get<AccountDeletionStatus>('/v1/portal/driver/account/deletion');
}

/**
 * Sends an email or SMS code for the deletion proof (POST
 * /v1/portal/driver/mfa/factor-proof, kind code, purpose delete_account: the
 * API refuses a deletion proof prepared for another purpose) and returns its
 * challenge id. 429 MFA_RESEND_LIMITED is thrown.
 */
export async function sendProofCode(): Promise<number | undefined> {
  const reply = await api.post<{ challengeId?: number | string }>(
    '/v1/portal/driver/mfa/factor-proof',
    { kind: 'code', purpose: 'delete_account' },
  );
  return reply.challengeId != null ? Number(reply.challengeId) : undefined;
}

/**
 * Deletes the account (POST /v1/portal/driver/account/delete). Irreversible:
 * the API ends every session, so the caller clears the stored tokens after.
 */
export function deleteAccount(proof: FactorProof): Promise<{ erasedAt: string }> {
  return api.post<{ erasedAt: string }>('/v1/portal/driver/account/delete', { proof });
}

/** The file name of the data export, as the API names it: driver-data-YYYY-MM-DD.json. */
export function accountDataFileName(now: Date = new Date()): string {
  return `driver-data-${now.toISOString().slice(0, 10)}.json`;
}

const EXPORT_FILE = /^driver-data-.*\.json$/;

/** Deletes a file, best effort: a failure is logged and never thrown. */
function deleteQuietly(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch (err) {
    console.warn('Could not delete the data export file', err);
  }
}

/**
 * Removes every data export file left in the cache (an app killed while the
 * share sheet was open). Runs on sign-out, after an account deletion and on
 * app start. Fail-open: a failure is logged and never thrown, so it never
 * blocks a sign-out or the launch.
 */
export function sweepAccountDataFiles(): void {
  try {
    for (const entry of Paths.cache.list()) {
      if (entry instanceof File && EXPORT_FILE.test(entry.name)) deleteQuietly(entry);
    }
  } catch (err) {
    console.warn('Could not sweep the data export files', err);
  }
}

/**
 * Downloads the driver's data (GET /v1/portal/driver/account/export, through
 * the JSON client so a refusal such as 429 RATE_LIMITED comes back as an
 * ApiError), saves it as a JSON file in the cache and opens the share sheet,
 * so the driver can save or send it, then deletes the file. Throws when the
 * download or the share fails.
 */
export async function shareAccountData(): Promise<void> {
  const data = await api.get<unknown>('/v1/portal/driver/account/export');
  const name = accountDataFileName();
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  try {
    file.write(JSON.stringify(data, null, 2));
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      UTI: 'public.json',
      dialogTitle: name,
    });
  } finally {
    // The export holds personal data: it never stays on the device after the
    // share sheet closes (shared, cancelled or failed).
    deleteQuietly(file);
  }
}
