// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { api, ApiError, portalPageUrl } from './api';

/**
 * The stable key of a legal document: terms_of_service and privacy_policy for
 * the two system documents, any other key for a document the operator added.
 */
export type LegalDocumentKey = string;

/** The keys of the two system documents. */
export const TERMS_OF_SERVICE_KEY = 'terms_of_service';
export const PRIVACY_POLICY_KEY = 'privacy_policy';

/** none: shown only; acknowledge: confirm having read it; accept: agree to it. */
export type LegalRequirement = 'none' | 'acknowledge' | 'accept';

/** A document the driver or a new account must still accept or acknowledge. */
export interface OwedLegalDocument {
  key: LegalDocumentKey;
  versionId: string;
  versionNumber: number;
  requirement: Exclude<LegalRequirement, 'none'>;
}

/** GET /v1/portal/legal/current (public): the active documents in order and what a new account owes. */
export interface CurrentLegalVersions {
  documents: {
    key: LegalDocumentKey;
    /** In the requested language, else English. */
    name: string;
    system: boolean;
    requirement: LegalRequirement;
    current: { id: string; number: number; publishedAt: string } | null;
  }[];
  owed: OwedLegalDocument[];
}

/** One document of GET /v1/portal/legal (signed in). */
export interface DriverLegalDocument {
  key: LegalDocumentKey;
  /** In the requested language, else English. */
  name: string;
  system: boolean;
  requirement: LegalRequirement;
  current: { id: string; number: number; publishedAt: string; html: string } | null;
  acceptance: {
    versionId: string;
    versionNumber: number;
    kind: 'accepted' | 'acknowledged';
    acceptedAt: string;
  } | null;
  owed: boolean;
}

/** GET /v1/portal/legal: the active documents in order with the driver's answers and what is owed. */
export interface DriverLegal {
  documents: DriverLegalDocument[];
  owed: OwedLegalDocument[];
}

/**
 * Where the signed-in app stands on the legal documents: clear (nothing owed),
 * owed (the acceptance step blocks the app) or unavailable (the documents could
 * not be checked: the app stays closed with a retry, as the API does).
 */
export type LegalGateState = 'clear' | 'owed' | 'unavailable';

/** Query key prefix of the signed-in driver's legal documents. */
export const DRIVER_LEGAL_KEY = ['portal-legal'] as const;

/** Query key of the public current versions a registration answers. */
export const CURRENT_LEGAL_KEY = ['portal-legal-current'] as const;

/**
 * The gate state from GET /v1/portal/auth/me: owed while legalOwed lists a
 * document. A server without the field (before legal documents) owes nothing.
 */
export function legalGateFromMe(me: { legalOwed?: unknown } | null | undefined): LegalGateState {
  const owed = me?.legalOwed;
  return Array.isArray(owed) && owed.length > 0 ? 'owed' : 'clear';
}

function hasCode(err: unknown, status: number, code: string): boolean {
  return err instanceof ApiError && err.status === status && err.code === code;
}

/** 403 LEGAL_ACCEPTANCE_REQUIRED: the driver owes a document (a renewal published mid-session). */
export function isLegalAcceptanceRequired(err: unknown): boolean {
  return hasCode(err, 403, 'LEGAL_ACCEPTANCE_REQUIRED');
}

/** 503 LEGAL_ACCEPTANCE_UNAVAILABLE: the documents cannot be checked now; retry. */
export function isLegalUnavailable(err: unknown): boolean {
  return hasCode(err, 503, 'LEGAL_ACCEPTANCE_UNAVAILABLE');
}

/** The documents the step asks for: owed and published. */
export function owedDocuments(legal: DriverLegal): DriverLegalDocument[] {
  return legal.documents.filter((d) => d.owed && d.current != null);
}

/** The answers a registration sends for the owed documents. */
export function legalAcceptancesFor(
  owed: readonly OwedLegalDocument[],
): { documentKey: LegalDocumentKey; versionId: string }[] {
  return owed.map((o) => ({ documentKey: o.key, versionId: o.versionId }));
}

/** The name of a document from the list it belongs to; the key when the list lacks it. */
export function legalDocumentName(
  key: LegalDocumentKey,
  documents: readonly { key: LegalDocumentKey; name: string }[],
): string {
  return documents.find((d) => d.key === key)?.name ?? key;
}

/**
 * The public page of a document, empty when none is known. The system
 * documents keep their pages (the brand's or the portal's /terms-of-service
 * and /privacy-policy); a document the operator added has /legal/<key> on the
 * portal.
 */
export function legalDocumentUrl(
  key: LegalDocumentKey,
  urls: { terms: string; privacy: string },
  portalUrl: string | null | undefined,
): string {
  if (key === TERMS_OF_SERVICE_KEY) return urls.terms;
  if (key === PRIVACY_POLICY_KEY) return urls.privacy;
  return portalPageUrl(portalUrl, `legal/${encodeURIComponent(key)}`) ?? '';
}

interface AcceptReply {
  owed: OwedLegalDocument[];
}

/**
 * Answers each document of the step (accepted or acknowledged as its
 * requirement says; the API decides the kind). The X-Client header every
 * request carries records the answer with the channel app. Returns what is
 * still owed after the last answer. A 409 LEGAL_DOCUMENT_VERSION_STALE (a newer
 * version was published meanwhile) or any other failure is thrown: the caller
 * loads the documents again.
 */
export async function answerLegalDocuments(
  docs: readonly DriverLegalDocument[],
): Promise<OwedLegalDocument[]> {
  let owed: OwedLegalDocument[] = [];
  for (const doc of docs) {
    if (doc.current == null) continue;
    const reply = await api.post<AcceptReply>('/v1/portal/legal/accept', {
      documentKey: doc.key,
      versionId: doc.current.id,
    });
    owed = reply.owed;
  }
  return owed;
}
