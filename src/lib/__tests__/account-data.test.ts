// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockShare = jest.fn();
const mockCreate = jest.fn();
const mockWrite = jest.fn();
const mockDelete = jest.fn();
const mockList = jest.fn();

jest.mock('expo-file-system', () => {
  class File {
    readonly uri: string;
    readonly name: string;
    exists = true;
    constructor(dir: { uri: string }, name: string) {
      this.uri = `${dir.uri}/${name}`;
      this.name = name;
    }
    delete(): void {
      mockDelete(this.uri);
    }
    create(...args: unknown[]): void {
      mockCreate(this.uri, ...args);
    }
    write(...args: unknown[]): void {
      mockWrite(this.uri, ...args);
    }
  }
  return { File, Paths: { cache: { uri: 'file:///cache', list: () => mockList() } } };
});
jest.mock('expo-sharing', () => ({ shareAsync: (...args: unknown[]) => mockShare(...args) }));
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

import { File, Paths } from 'expo-file-system';
import { ApiError } from '@/lib/api';
import {
  accountDataFileName,
  appProofKinds,
  buildFactorProof,
  deleteAccount,
  deletionBlockerOf,
  getAccountDeletionStatus,
  needsPortalProof,
  refusedProofKinds,
  sendProofCode,
  shareAccountData,
  sweepAccountDataFiles,
} from '@/lib/account-data';

const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('proof kinds', () => {
  it('offers the kinds this app can give, in the portal order', () => {
    expect(appProofKinds(['password'])).toEqual(['password']);
    expect(appProofKinds(['recovery_code', 'passkey', 'code', 'totp'])).toEqual([
      'totp',
      'code',
      'recovery_code',
    ]);
    expect(appProofKinds(['sso'])).toEqual([]);
  });

  it('sends a passkey-only account to the portal', () => {
    expect(needsPortalProof(['passkey'])).toBe(true);
    expect(needsPortalProof(['passkey', 'recovery_code'])).toBe(false);
    expect(needsPortalProof([])).toBe(false);
  });
});

describe('buildFactorProof', () => {
  const empty = { code: '', password: '', recoveryCode: '' };

  it('needs a password, a recovery code or six digits', () => {
    expect(buildFactorProof('password', empty)).toBeNull();
    expect(buildFactorProof('password', { ...empty, password: 'pw' })).toEqual({
      kind: 'password',
      password: 'pw',
    });
    expect(buildFactorProof('recovery_code', { ...empty, recoveryCode: '  ' })).toBeNull();
    expect(buildFactorProof('recovery_code', { ...empty, recoveryCode: ' ab-cd ' })).toEqual({
      kind: 'recovery_code',
      recoveryCode: 'ab-cd',
    });
    expect(buildFactorProof('totp', { ...empty, code: '12345' })).toBeNull();
    expect(buildFactorProof('totp', { ...empty, code: ' 123456 ' })).toEqual({
      kind: 'totp',
      code: '123456',
    });
  });

  it('sends an emailed or texted code only with its challenge', () => {
    expect(buildFactorProof('code', { ...empty, code: '123456' })).toBeNull();
    expect(buildFactorProof('code', { ...empty, code: '123456', challengeId: 7 })).toEqual({
      kind: 'code',
      code: '123456',
      challengeId: 7,
    });
  });
});

describe('refusals', () => {
  it('reads the blocker of a 409', () => {
    expect(deletionBlockerOf(new ApiError(409, { code: 'DRIVER_HAS_UNPAID_BALANCE' }))).toBe(
      'DRIVER_HAS_UNPAID_BALANCE',
    );
    expect(deletionBlockerOf(new ApiError(409, { code: 'DRIVER_HAS_UNSETTLED_CHARGES' }))).toBe(
      'DRIVER_HAS_UNSETTLED_CHARGES',
    );
    expect(deletionBlockerOf(new ApiError(409, { code: 'DRIVER_ERASED' }))).toBeNull();
    expect(deletionBlockerOf(new ApiError(400, { code: 'DRIVER_HAS_ACTIVE_SESSION' }))).toBeNull();
    expect(deletionBlockerOf(new Error('x'))).toBeNull();
  });

  it('reads the proof kinds of a 400', () => {
    expect(
      refusedProofKinds(new ApiError(400, { code: 'VALIDATION_ERROR', proofKinds: ['totp', 1] })),
    ).toEqual(['totp']);
    expect(refusedProofKinds(new ApiError(400, { code: 'INVALID_PASSWORD' }))).toBeNull();
    expect(refusedProofKinds(new ApiError(400, null))).toBeNull();
    expect(refusedProofKinds(new ApiError(409, { proofKinds: ['totp'] }))).toBeNull();
    expect(refusedProofKinds('x')).toBeNull();
  });
});

describe('calls', () => {
  it('reads the deletion status', async () => {
    mockGet.mockResolvedValue({ proofKinds: ['password'], codeMethod: null, blockers: [] });
    await expect(getAccountDeletionStatus()).resolves.toEqual({
      proofKinds: ['password'],
      codeMethod: null,
      blockers: [],
    });
    expect(mockGet).toHaveBeenCalledWith('/v1/portal/driver/account/deletion');
  });

  it('sends a proof code and returns its challenge id as a number', async () => {
    mockPost.mockResolvedValueOnce({ challengeId: '12' });
    await expect(sendProofCode()).resolves.toBe(12);
    expect(mockPost).toHaveBeenCalledWith('/v1/portal/driver/mfa/factor-proof', {
      kind: 'code',
      purpose: 'delete_account',
    });
    mockPost.mockResolvedValueOnce({});
    await expect(sendProofCode()).resolves.toBeUndefined();
  });

  it('deletes the account with the proof', async () => {
    mockPost.mockResolvedValue({ erasedAt: '2026-12-04T00:00:00Z' });
    await deleteAccount({ kind: 'password', password: 'pw' });
    expect(mockPost).toHaveBeenCalledWith('/v1/portal/driver/account/delete', {
      proof: { kind: 'password', password: 'pw' },
    });
  });
});

describe('shareAccountData', () => {
  it('names the file by date', () => {
    expect(accountDataFileName(new Date('2026-12-04T23:00:00Z'))).toBe(
      'driver-data-2026-12-04.json',
    );
    expect(accountDataFileName()).toMatch(/^driver-data-\d{4}-\d{2}-\d{2}\.json$/);
  });

  it('saves the export as JSON in the cache and opens the share sheet', async () => {
    mockGet.mockResolvedValue({ profile: { firstName: 'A' } });
    mockShare.mockResolvedValue(undefined);
    await shareAccountData();
    expect(mockGet).toHaveBeenCalledWith('/v1/portal/driver/account/export');
    const uri = `file:///cache/${accountDataFileName()}`;
    expect(mockCreate).toHaveBeenCalledWith(uri, { overwrite: true });
    expect(mockWrite).toHaveBeenCalledWith(uri, '{\n  "profile": {\n    "firstName": "A"\n  }\n}');
    expect(mockShare).toHaveBeenCalledWith(uri, {
      mimeType: 'application/json',
      UTI: 'public.json',
      dialogTitle: accountDataFileName(),
    });
    // The export holds personal data: gone once the sheet closes.
    expect(mockDelete).toHaveBeenCalledWith(uri);
    expect(mockDelete.mock.invocationCallOrder[0]).toBeGreaterThan(
      mockShare.mock.invocationCallOrder[0] ?? Infinity,
    );
  });

  it('deletes the file when the share fails or is cancelled with an error', async () => {
    mockGet.mockResolvedValue({});
    const failed = new Error('share failed');
    mockShare.mockRejectedValue(failed);
    await expect(shareAccountData()).rejects.toBe(failed);
    expect(mockDelete).toHaveBeenCalledWith(`file:///cache/${accountDataFileName()}`);
  });

  it('deletes the file when writing it fails', async () => {
    mockGet.mockResolvedValue({});
    mockWrite.mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    await expect(shareAccountData()).rejects.toThrow('disk full');
    expect(mockShare).not.toHaveBeenCalled();
    expect(mockDelete).toHaveBeenCalledWith(`file:///cache/${accountDataFileName()}`);
  });

  it('keeps the share result when the file cannot be deleted, and logs it', async () => {
    mockGet.mockResolvedValue({});
    mockShare.mockResolvedValue(undefined);
    mockDelete.mockImplementationOnce(() => {
      throw new Error('locked');
    });
    await expect(shareAccountData()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('passes a refusal on (429 RATE_LIMITED) without writing a file', async () => {
    const limited = new ApiError(429, { code: 'RATE_LIMITED' });
    mockGet.mockRejectedValue(limited);
    await expect(shareAccountData()).rejects.toBe(limited);
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockShare).not.toHaveBeenCalled();
  });
});

describe('sweepAccountDataFiles', () => {
  const cache = Paths.cache as unknown as { uri: string };
  const fileIn = (name: string, exists = true) => {
    const f = new File(cache as never, name) as File & { exists: boolean };
    f.exists = exists;
    return f;
  };

  it('removes every leftover data export and nothing else', () => {
    mockList.mockReturnValue([
      fileIn('driver-data-2026-12-01.json'),
      fileIn('driver-data-2026-12-04.json'),
      fileIn('INV-2026-0001.pdf'),
      fileIn('driver-data-2026-12-03.json', false),
      { name: 'driver-data-folder.json', uri: 'file:///cache/dir' },
    ]);
    sweepAccountDataFiles();
    expect(mockDelete.mock.calls).toEqual([
      ['file:///cache/driver-data-2026-12-01.json'],
      ['file:///cache/driver-data-2026-12-04.json'],
    ]);
  });

  it('never throws: a failed listing or delete is logged', () => {
    mockList.mockImplementationOnce(() => {
      throw new Error('no cache');
    });
    expect(() => sweepAccountDataFiles()).not.toThrow();
    mockList.mockReturnValue([fileIn('driver-data-2026-12-01.json')]);
    mockDelete.mockImplementationOnce(() => {
      throw new Error('locked');
    });
    expect(() => sweepAccountDataFiles()).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
