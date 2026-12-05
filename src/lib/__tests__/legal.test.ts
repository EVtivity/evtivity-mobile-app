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
  legalDocumentName,
  legalDocumentUrl,
  legalGateFromMe,
  owedDocuments,
  type DriverLegal,
  type DriverLegalDocument,
  type OwedLegalDocument,
} from '@/lib/legal';

const terms: DriverLegalDocument = {
  key: 'terms_of_service',
  name: 'Terms of Service',
  system: true,
  requirement: 'accept',
  current: { id: 'ldv_t2', number: 2, publishedAt: '2026-12-01T00:00:00Z', html: '<p>T</p>' },
  acceptance: null,
  owed: true,
};
const privacy: DriverLegalDocument = {
  key: 'privacy_policy',
  name: 'Privacy Policy',
  system: true,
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
const houseRules: DriverLegalDocument = {
  key: 'house_rules',
  name: 'Charging House Rules',
  system: false,
  requirement: 'accept',
  current: { id: 'ldv_h1', number: 1, publishedAt: '2026-12-02T00:00:00Z', html: '<p>H</p>' },
  acceptance: null,
  owed: true,
};
const owedTerms: OwedLegalDocument = {
  key: 'terms_of_service',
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

  it('owedDocuments keeps the API order, an added document included', () => {
    const legal: DriverLegal = {
      documents: [{ ...privacy, owed: true }, houseRules, terms],
      owed: [],
    };
    expect(owedDocuments(legal).map((d) => d.key)).toEqual([
      'privacy_policy',
      'house_rules',
      'terms_of_service',
    ]);
  });

  it('legalAcceptancesFor sends each owed current version by key, in order', () => {
    expect(
      legalAcceptancesFor([
        owedTerms,
        { key: 'house_rules', versionId: 'ldv_h1', versionNumber: 1, requirement: 'accept' },
      ]),
    ).toEqual([
      { documentKey: 'terms_of_service', versionId: 'ldv_t2' },
      { documentKey: 'house_rules', versionId: 'ldv_h1' },
    ]);
  });

  it('names a document from its list, else by its key', () => {
    const docs = [terms, houseRules];
    expect(legalDocumentName('house_rules', docs)).toBe('Charging House Rules');
    expect(legalDocumentName('terms_of_service', docs)).toBe('Terms of Service');
    expect(legalDocumentName('parking', docs)).toBe('parking');
  });

  it('links the system documents to their pages and an added one to /legal/<key>', () => {
    const urls = { terms: 'https://t', privacy: 'https://p' };
    expect(legalDocumentUrl('terms_of_service', urls, 'https://portal.test')).toBe('https://t');
    expect(legalDocumentUrl('privacy_policy', urls, 'https://portal.test')).toBe('https://p');
    expect(legalDocumentUrl('house_rules', urls, 'https://portal.test/')).toBe(
      'https://portal.test/legal/house_rules',
    );
    // No http(s) portal: no page.
    expect(legalDocumentUrl('house_rules', urls, undefined)).toBe('');
    expect(legalDocumentUrl('house_rules', urls, 'javascript:alert(1)//')).toBe('');
  });
});

describe('answerLegalDocuments', () => {
  it('answers each document with its current version and returns what is still owed', async () => {
    mockPost
      .mockResolvedValueOnce({ owed: [{ ...owedTerms, key: 'privacy_policy' }] })
      .mockResolvedValueOnce({ owed: [] });
    const owed = await answerLegalDocuments([terms, { ...privacy, owed: true }]);
    expect(mockPost).toHaveBeenNthCalledWith(1, '/v1/portal/legal/accept', {
      documentKey: 'terms_of_service',
      versionId: 'ldv_t2',
    });
    expect(mockPost).toHaveBeenNthCalledWith(2, '/v1/portal/legal/accept', {
      documentKey: 'privacy_policy',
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
