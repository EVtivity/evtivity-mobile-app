// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockPost = jest.fn();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: { post: (...args: unknown[]) => mockPost(...args) },
}));

import { ApiError } from '@/lib/api';
import {
  answerLegalDocuments,
  isLegalAcceptanceRequired,
  isLegalUnavailable,
  legalAcceptancesFor,
  legalDocumentNameKey,
  legalDocumentUrl,
  legalGateFromMe,
  owedDocuments,
  type DriverLegal,
  type DriverLegalDocument,
  type OwedLegalDocument,
} from '@/lib/legal';

const terms: DriverLegalDocument = {
  type: 'terms_of_service',
  requirement: 'accept',
  current: { id: 'ldv_t2', number: 2, publishedAt: '2026-12-01T00:00:00Z', html: '<p>T</p>' },
  acceptance: null,
  owed: true,
};
const privacy: DriverLegalDocument = {
  type: 'privacy_policy',
  requirement: 'acknowledge',
  current: { id: 'ldv_p1', number: 1, publishedAt: '2026-11-01T00:00:00Z', html: '<p>P</p>' },
  acceptance: {
    versionId: 'ldv_p1',
    versionNumber: 1,
    kind: 'acknowledged',
    acceptedAt: '2026-11-02T00:00:00Z',
  },
  owed: false,
};
const owedTerms: OwedLegalDocument = {
  type: 'terms_of_service',
  versionId: 'ldv_t2',
  versionNumber: 2,
  requirement: 'accept',
};

beforeEach(() => {
  mockPost.mockReset();
});

describe('legalGateFromMe', () => {
  it('is owed while legalOwed lists a document, else clear', () => {
    expect(legalGateFromMe({ legalOwed: [owedTerms] })).toBe('owed');
    expect(legalGateFromMe({ legalOwed: [] })).toBe('clear');
    // A server before legal documents sends no field.
    expect(legalGateFromMe({})).toBe('clear');
    expect(legalGateFromMe({ legalOwed: 'x' })).toBe('clear');
    expect(legalGateFromMe(null)).toBe('clear');
    expect(legalGateFromMe(undefined)).toBe('clear');
  });
});

describe('error checks', () => {
  it('matches the status and the code together', () => {
    expect(
      isLegalAcceptanceRequired(new ApiError(403, { code: 'LEGAL_ACCEPTANCE_REQUIRED' })),
    ).toBe(true);
    expect(
      isLegalAcceptanceRequired(new ApiError(400, { code: 'LEGAL_ACCEPTANCE_REQUIRED' })),
    ).toBe(false);
    expect(isLegalAcceptanceRequired(new ApiError(403, { code: 'FORBIDDEN' }))).toBe(false);
    expect(isLegalAcceptanceRequired(new Error('x'))).toBe(false);
    expect(isLegalUnavailable(new ApiError(503, { code: 'LEGAL_ACCEPTANCE_UNAVAILABLE' }))).toBe(
      true,
    );
    expect(isLegalUnavailable(new ApiError(503, {}))).toBe(false);
  });
});

describe('documents', () => {
  it('owedDocuments keeps the owed and published ones', () => {
    const legal: DriverLegal = {
      documents: [terms, privacy, { ...privacy, owed: true, current: null }],
      owed: [owedTerms],
    };
    expect(owedDocuments(legal)).toEqual([terms]);
  });

  it('legalAcceptancesFor sends each owed current version', () => {
    expect(legalAcceptancesFor([owedTerms])).toEqual([
      { documentType: 'terms_of_service', versionId: 'ldv_t2' },
    ]);
  });

  it('names and links each document', () => {
    expect(legalDocumentNameKey('terms_of_service')).toBe('account.termsOfService');
    expect(legalDocumentNameKey('privacy_policy')).toBe('account.privacyPolicy');
    const urls = { terms: 'https://t', privacy: 'https://p' };
    expect(legalDocumentUrl('terms_of_service', urls)).toBe('https://t');
    expect(legalDocumentUrl('privacy_policy', urls)).toBe('https://p');
  });
});

describe('answerLegalDocuments', () => {
  it('answers each document with its current version and returns what is still owed', async () => {
    mockPost
      .mockResolvedValueOnce({ owed: [{ ...owedTerms, type: 'privacy_policy' }] })
      .mockResolvedValueOnce({ owed: [] });
    const owed = await answerLegalDocuments([terms, { ...privacy, owed: true }]);
    expect(mockPost).toHaveBeenNthCalledWith(1, '/v1/portal/legal/accept', {
      documentType: 'terms_of_service',
      versionId: 'ldv_t2',
    });
    expect(mockPost).toHaveBeenNthCalledWith(2, '/v1/portal/legal/accept', {
      documentType: 'privacy_policy',
      versionId: 'ldv_p1',
    });
    expect(owed).toEqual([]);
  });

  it('skips an unpublished document and owes nothing for an empty list', async () => {
    expect(await answerLegalDocuments([{ ...terms, current: null }])).toEqual([]);
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('passes a stale version refusal on (409 LEGAL_DOCUMENT_VERSION_STALE)', async () => {
    const stale = new ApiError(409, {
      code: 'LEGAL_DOCUMENT_VERSION_STALE',
      details: { currentVersion: { id: 'ldv_t3', number: 3 } },
    });
    mockPost.mockRejectedValueOnce(stale);
    await expect(answerLegalDocuments([terms])).rejects.toBe(stale);
  });
});
