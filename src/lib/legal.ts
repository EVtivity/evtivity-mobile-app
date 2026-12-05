// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { api, ApiError } from './api';

/** The two legal documents an operator publishes for drivers. */
export type LegalDocumentType = 'terms_of_service' | 'privacy_policy';

/** none: shown only; acknowledge: confirm having read it; accept: agree to it. */
export type LegalRequirement = 'none' | 'acknowledge' | 'accept';

/** A document the driver or a new account must still accept or acknowledge. */
export interface OwedLegalDocument {
  type: LegalDocumentType;
  versionId: string;
  versionNumber: number;
  requirement: Exclude<LegalRequirement, 'none'>;
}

/** GET /v1/portal/legal/current (public): what a new account owes. */
export interface CurrentLegalVersions {
  documents: {
    type: LegalDocumentType;
    requirement: LegalRequirement;
    current: { id: string; number: number; publishedAt: string } | null;
  }[];
  owed: OwedLegalDocument[];
}

/** One document of GET /v1/portal/legal (signed in). */
export interface DriverLegalDocument {
  type: LegalDocumentType;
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

/** GET /v1/portal/legal: both documents with the driver's answers and what is owed. */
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
): { documentType: LegalDocumentType; versionId: string }[] {
  return owed.map((o) => ({ documentType: o.type, versionId: o.versionId }));
}

/** The translation key of a document's name. */
export function legalDocumentNameKey(type: LegalDocumentType): string {
  return type === 'terms_of_service' ? 'account.termsOfService' : 'account.privacyPolicy';
}

/** The public page of a document (the brand's or the portal's), empty when none is known. */
export function legalDocumentUrl(
  type: LegalDocumentType,
  urls: { terms: string; privacy: string },
): string {
  return type === 'terms_of_service' ? urls.terms : urls.privacy;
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
      documentType: doc.type,
      versionId: doc.current.id,
    });
    owed = reply.owed;
  }
  return owed;
}
