// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { api, ApiError } from '@/lib/api';
import type { QrCheck } from '@/lib/qr-link';

interface QrValidateReply {
  valid: boolean;
  stationId?: string;
  evseId?: number;
  reason?: string;
}

/**
 * The CSMS code check of a dynamic QR link (OCPP 2.1 C25.FR.07), the same
 * public route the web portal calls: POST /v1/portal/guest/qr/validate. A
 * valid reply also starts the station's EVSE hold (C25.FR.21). The scan token
 * in the reply is never kept: the account start does not need it, and the
 * guest checkout in the browser runs its own check.
 *
 * Unreachable server, timeout or rate limit: `offline` (the driver may retry
 * while the link is fresh). Any other refusal or a malformed reply: `invalid`.
 */
export async function checkQrLink(url: string): Promise<QrCheck> {
  try {
    const reply = await api.post<QrValidateReply>(
      '/v1/portal/guest/qr/validate',
      { url },
      { auth: false },
    );
    if (reply.valid && typeof reply.stationId === 'string' && typeof reply.evseId === 'number') {
      return { status: 'valid', stationId: reply.stationId, evseId: reply.evseId };
    }
    return reply.reason != null
      ? { status: 'invalid', reason: reply.reason }
      : { status: 'invalid' };
  } catch (err) {
    if (!(err instanceof ApiError) || err.isServerDown || err.status === 429) {
      return { status: 'offline' };
    }
    return { status: 'invalid' };
  }
}
