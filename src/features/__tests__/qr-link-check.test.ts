// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

const mockPost = jest.fn();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof import('@/lib/api')>('@/lib/api'),
  api: { post: (...args: unknown[]) => mockPost(...args) },
}));

import { ApiError } from '@/lib/api';
import { checkQrLink } from '../qr-link';

describe('checkQrLink', () => {
  beforeEach(() => mockPost.mockReset());

  it('returns the checked station and connector, never the scan token', async () => {
    mockPost.mockResolvedValue({ valid: true, stationId: 'CS-1', evseId: 2, qrToken: 't' });
    expect(await checkQrLink('u')).toEqual({ status: 'valid', stationId: 'CS-1', evseId: 2 });
  });

  it('calls an invalid or malformed reply invalid', async () => {
    mockPost.mockResolvedValue({ valid: false, reason: 'invalid_totp' });
    expect(await checkQrLink('u')).toEqual({ status: 'invalid', reason: 'invalid_totp' });
    mockPost.mockResolvedValue({ valid: true });
    expect(await checkQrLink('u')).toEqual({ status: 'invalid' });
    mockPost.mockRejectedValue(new ApiError(400, { code: 'VALIDATION_ERROR' }));
    expect(await checkQrLink('u')).toEqual({ status: 'invalid' });
  });

  it('calls an unreachable server, a timeout or a rate limit offline', async () => {
    for (const err of [
      new ApiError(0, null),
      new ApiError(503, null),
      new ApiError(429, null),
      new Error('x'),
    ]) {
      mockPost.mockRejectedValue(err);
      expect(await checkQrLink('u')).toEqual({ status: 'offline' });
    }
  });
});
