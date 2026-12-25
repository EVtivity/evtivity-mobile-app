// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { portRefusalKey } from '@/lib/port-refusal';
import { evseDisplayStatus } from '@/lib/status';
import type { ConnectorStatus } from '@/lib/types';

const evse = (statuses: ConnectorStatus[], reserved = false, reservedByMe = false) => ({
  connectors: statuses.map((status) => ({ status })),
  reserved,
  reservedByMe,
});

it('gives a port the status of the connector in use, whichever it is', () => {
  expect(evseDisplayStatus(evse(['available', 'charging']))).toBe('charging');
  expect(evseDisplayStatus(evse(['unavailable', 'available']))).toBe('available');
  expect(evseDisplayStatus(evse(['faulted', 'unavailable']))).toBe('faulted');
  expect(evseDisplayStatus(evse([]))).toBe('unavailable');
});

it('refuses nothing at a port the driver can start on', () => {
  expect(portRefusalKey(evse(['available']), { selectable: true, sessions: 'known' })).toBeNull();
});

it('names another driver’s reservation first', () => {
  expect(portRefusalKey(evse(['reserved'], true), { selectable: false, sessions: 'known' })).toBe(
    'errors.CONNECTOR_RESERVED',
  );
});

it('calls a port in use only once it is known that the session is not the driver’s own', () => {
  const busy = evse(['suspended_ev']);
  expect(portRefusalKey(busy, { selectable: false, sessions: 'asking' })).toBe(
    'charge.checkStatus',
  );
  expect(portRefusalKey(busy, { selectable: false, sessions: 'known' })).toBe('charge.portInUse');
  expect(portRefusalKey(busy, { selectable: false, sessions: 'unknown' })).toBe(
    'errors.CONNECTOR_NOT_AVAILABLE',
  );
  expect(portRefusalKey(evse(['faulted']), { selectable: false, sessions: 'known' })).toBe(
    'errors.CONNECTOR_NOT_AVAILABLE',
  );
});
