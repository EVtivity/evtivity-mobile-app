// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The ui barrel pulls in reanimated (no native worklets under jest). Load only
// the primitives this component renders.
jest.mock('@/components/ui', () => ({
  Text: jest.requireActual('@/components/ui/Text').Text,
  StatusBadge: jest.requireActual('@/components/ui/StatusBadge').StatusBadge,
}));

const mockLive: { current: unknown } = { current: undefined };
jest.mock('@/features/sessions', () => ({
  useSession: (id: string) => ({ data: id !== '' ? mockLive.current : undefined }),
}));

import React from 'react';
import { render } from '@testing-library/react-native';
import en from '@/lib/i18n/en.json';
import { initTestI18n } from '@/test-utils/i18n';
import { SessionRow } from '@/components/SessionRow';
import type { ChargingSession } from '@/lib/types';

const SESSION: ChargingSession = {
  id: 'ses_1',
  stationId: 'CS-1',
  stationName: 'CS-1',
  status: 'completed',
  startedAt: '2026-01-02T10:00:00Z',
  endedAt: '2026-01-02T11:00:00Z',
  energyDeliveredWh: 10_000,
  finalCostCents: 1234,
  currency: 'EUR',
  taxCents: 197,
};

beforeAll(async () => {
  await initTestI18n();
});

describe('SessionRow', () => {
  it('shows site, station, unit, EVSE and connector type on one line', async () => {
    const { getByTestId } = await render(
      <SessionRow
        session={{
          ...SESSION,
          stationName: 'EM4-MASTER-01',
          siteName: 'Parkhaus Lindenhof',
          unitName: 'Box 3',
          evseId: 5,
          connectorId: 1,
          connectorType: 'CCS2',
        }}
      />,
    );
    const line = getByTestId('session-row-path-ses_1');
    expect(line).toHaveTextContent('Parkhaus Lindenhof / EM4-MASTER-01 / Box 3 / Port 5 / CCS2');
    expect(line.props.numberOfLines).toBe(1);
  });

  it('leaves out the unit and names the connector by its number when its type is unknown', async () => {
    const { getByTestId } = await render(
      <SessionRow session={{ ...SESSION, evseId: 2, connectorId: 1, connectorType: null }} />,
    );
    expect(getByTestId('session-row-path-ses_1')).toHaveTextContent('CS-1 / Port 2 / Connector 1');
  });

  it('says the cost includes tax when tax was charged', async () => {
    const { getByTestId } = await render(<SessionRow session={SESSION} />);
    expect(getByTestId('session-row-cost-ses_1')).toHaveTextContent('€12.34 incl. tax');
  });

  it('shows the plain amount without tax', async () => {
    const { getByTestId } = await render(<SessionRow session={{ ...SESSION, taxCents: null }} />);
    expect(getByTestId('session-row-cost-ses_1')).toHaveTextContent('€12.34', { exact: true });
  });

  it('shows the plain amount for a zero cost', async () => {
    const { getByTestId } = await render(
      <SessionRow session={{ ...SESSION, finalCostCents: 0 }} />,
    );
    expect(getByTestId('session-row-cost-ses_1')).toHaveTextContent('€0.00', { exact: true });
  });

  it('formats the cost in the session currency', async () => {
    const { getByTestId } = await render(
      <SessionRow session={{ ...SESSION, currency: 'GBP', taxCents: null }} />,
    );
    expect(getByTestId('session-row-cost-ses_1')).toHaveTextContent('£12.34', { exact: true });
  });

  it('says why a session went wrong, also when the server calls it completed', async () => {
    const { getByTestId, getByText } = await render(
      <SessionRow session={{ ...SESSION, stoppedReason: 'PowerLoss' }} />,
    );
    expect(getByText('Ended by a Fault')).toBeTruthy();
    expect(getByTestId('session-row-end-ses_1')).toHaveTextContent(en.sessionEndReason.power_loss);
  });

  it('says nothing about an ordinary end, nor when the server names no reason', async () => {
    for (const stoppedReason of ['EVDisconnected', null, undefined]) {
      const { queryByTestId, getByText, unmount } = await render(
        <SessionRow session={{ ...SESSION, stoppedReason }} />,
      );
      expect(queryByTestId('session-row-end-ses_1')).toBeNull();
      expect(getByText('Completed')).toBeTruthy();
      await unmount();
    }
  });

  it('shows Not Charged for a session that failed without a cost', async () => {
    const { getByTestId } = await render(
      <SessionRow
        session={{
          ...SESSION,
          status: 'faulted',
          finalCostCents: undefined,
          taxCents: null,
          stoppedReason: 'PreAuthDeclined',
        }}
      />,
    );
    expect(getByTestId('session-row-cost-ses_1')).toHaveTextContent('Not Charged', { exact: true });
    expect(getByTestId('session-row-end-ses_1')).toHaveTextContent(en.sessionEndReason.payment);
  });

  it('says what was refunded, and that a payment failed', async () => {
    const row = (payment: ChargingSession['payment']): React.JSX.Element => (
      <SessionRow session={{ ...SESSION, payment }} />
    );
    const { getByTestId, queryByTestId, rerender } = await render(
      row({ status: 'partially_refunded', refundedCents: 300 }),
    );
    expect(getByTestId('session-row-payment-ses_1')).toHaveTextContent('Refunded: €3.00');
    await rerender(row({ status: 'failed', refundedCents: 0 }));
    expect(getByTestId('session-row-payment-ses_1')).toHaveTextContent('Payment failed');
    for (const none of [{ status: 'captured', refundedCents: 0 }, null, undefined]) {
      await rerender(row(none));
      expect(queryByTestId('session-row-payment-ses_1')).toBeNull();
    }
  });

  it.each([
    [{ pausedBy: 'charger' }, 'Paused by the Charger'],
    [{ pausedBy: 'vehicle', idleStartedAt: '2026-01-02T10:30:00Z' }, 'Idle'],
    // An older server names only the car.
    [{ idleStartedAt: '2026-01-02T10:30:00Z' }, 'Idle'],
    [{ pausedBy: null }, 'Charging'],
  ])('says who paused a running session: %j', async (live, text) => {
    mockLive.current = { status: 'active', ...live };
    const { getByText } = await render(
      <SessionRow session={{ ...SESSION, status: 'active', endedAt: null }} />,
    );
    expect(getByText(text)).toBeTruthy();
    mockLive.current = undefined;
  });

  it('shows the fleet and the billing state of a session billed on account', async () => {
    const { getByTestId } = await render(
      <SessionRow
        session={{ ...SESSION, accountBilling: { state: 'invoiced', fleetName: 'Acme' } }}
      />,
    );
    expect(getByTestId('session-row-fleet-ses_1')).toHaveTextContent(
      'Billed to Acme: Invoiced to the fleet',
      { exact: true },
    );
  });

  it('shows no fleet line while fleet management is off (no fleet name)', async () => {
    const { queryByTestId } = await render(
      <SessionRow
        session={{
          ...SESSION,
          accountBilling: { state: 'invoiced', fleetName: null, invoicedTo: 'fleet' },
        }}
      />,
    );
    expect(queryByTestId('session-row-fleet-ses_1')).toBeNull();
  });

  it('says the fleet invoices the driver when it bills its members', async () => {
    const { getByTestId } = await render(
      <SessionRow
        session={{
          ...SESSION,
          accountBilling: {
            state: 'invoiced',
            fleetName: 'Acme',
            invoicedTo: 'member',
            invoiceId: 'inv_1',
            invoiceNumber: 'INV-1',
          },
        }}
      />,
    );
    expect(getByTestId('session-row-fleet-ses_1')).toHaveTextContent(
      'Billed to you via Acme: Invoiced to you',
      { exact: true },
    );
  });

  it('shows no fleet line for a card session', async () => {
    const { queryByTestId } = await render(<SessionRow session={SESSION} />);
    expect(queryByTestId('session-row-fleet-ses_1')).toBeNull();
  });

  it('shows the running cost, and that the car stopped charging', async () => {
    const running = {
      ...SESSION,
      status: 'active' as const,
      finalCostCents: undefined,
      taxCents: null,
    };
    const { getByTestId, getByText, rerender } = await render(<SessionRow session={running} />);
    expect(getByText('Charging')).toBeTruthy();
    mockLive.current = {
      status: 'active',
      currentCostCents: 329,
      taxCents: 25,
      idleStartedAt: '2026-01-02T10:40:00Z',
    };
    await rerender(<SessionRow session={{ ...running }} />);
    expect(getByTestId('session-row-cost-ses_1')).toHaveTextContent('€3.29 incl. tax');
    expect(getByText('Idle')).toBeTruthy();
  });

  describe('a running session', () => {
    const listed: ChargingSession = {
      ...SESSION,
      status: 'active',
      endedAt: null,
      energyDeliveredWh: 3050,
    };
    const live = { status: 'active', endedAt: null, energyDeliveredWh: 12190 };
    const show = async (session: object): Promise<ReturnType<typeof render>> => {
      mockLive.current = session;
      return render(<SessionRow session={listed} />);
    };
    afterEach(() => {
      mockLive.current = undefined;
    });

    it('moves on with its energy, not only its cost', async () => {
      const { getByText, queryByText } = await show({ ...live, currentCostCents: 512 });
      expect(getByText(/12\.19/)).toBeTruthy();
      expect(queryByText(/3\.05/)).toBeNull();
    });

    it('keeps the energy of the list until a reading arrives', async () => {
      const { getByText } = await show({ ...live, energyDeliveredWh: null });
      expect(getByText(/3\.05/)).toBeTruthy();
    });

    it('says Free like the session itself', async () => {
      const { getByTestId } = await show({ ...live, currentCostCents: 0, isFree: true });
      expect(getByTestId('session-row-cost-ses_1')).toHaveTextContent('Free');
    });

    it('is over as soon as the session is, before the list is read again', async () => {
      const { getByText, getByTestId, queryByText } = await show({
        ...live,
        status: 'failed',
        startedAt: listed.startedAt,
        endedAt: new Date(new Date(listed.startedAt).getTime() + 8 * 60_000).toISOString(),
        currentCostCents: 512,
        finalCostCents: 530,
        stoppedReason: 'UsageLimit',
      });
      expect(queryByText('Charging')).toBeNull();
      expect(getByTestId('session-row-cost-ses_1')).toHaveTextContent(/5\.30/);
      expect(getByText(/8m/)).toBeTruthy();
      expect(getByTestId('session-row-end-ses_1')).toBeTruthy();
    });
  });
});
