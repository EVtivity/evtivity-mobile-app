// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { Href } from 'expo-router';

/** The data the API attaches to a driver push (notification-dispatch). */
export interface PushData {
  eventType?: string;
  stationId?: string;
  /** Member invoice notices: the invoice or credit note the push is about. */
  invoiceId?: string;
}

export type PushTarget =
  | { pathname: '/charge/[stationId]'; params: { stationId: string } }
  | { pathname: '/account/invoices/[id]'; params: { id: string } }
  | '/support'
  | '/(tabs)'
  | '/account/payment-methods'
  | '/account/invoices'
  | '/account/vehicles'
  | '/(tabs)/account';

// Fleet billing notices are about how the driver pays: the payment methods
// screen shows the fleet the driver is billed to, or the cards to add.
const PAYMENT_EVENTS = new Set(['fleet.AccountBillingChanged', 'payment.AccountCreditLimit']);

export const AUTOCHARGE_STARTED = 'session.AutochargeStarted';

// A member invoice, its credit note and the overdue reminder open the invoice
// the push names, or the invoice list when the push carries no id.
const INVOICE_EVENTS = new Set([
  'invoice.MemberInvoice',
  'invoice.MemberCreditNote',
  'invoice.MemberOverdue',
]);

/** Where a tap on a push notification opens the app. */
export function pushTarget(data: PushData | null | undefined): PushTarget {
  const evt = data?.eventType ?? '';
  if (evt.startsWith('watch') && typeof data?.stationId === 'string' && data.stationId !== '') {
    return { pathname: '/charge/[stationId]', params: { stationId: data.stationId } };
  }
  if (INVOICE_EVENTS.has(evt)) {
    const id = data?.invoiceId;
    if (typeof id === 'string' && id !== '') {
      return { pathname: '/account/invoices/[id]', params: { id } };
    }
    return '/account/invoices';
  }
  if (evt.startsWith('support')) return '/support';
  // An Autocharge start opens the Vehicles screen, where the driver turns
  // Autocharge off if it was not them (the portal notice links there too).
  if (evt === AUTOCHARGE_STARTED) return '/account/vehicles';
  if (evt.startsWith('session')) return '/(tabs)';
  if (PAYMENT_EVENTS.has(evt)) return '/account/payment-methods';
  return '/(tabs)/account';
}

/** The part of a notification of the list that says what it is about. */
export interface NotificationSubject {
  eventType: string | null;
  reservationId?: string | null;
  sessionId?: string | null;
  supportCaseId?: string | null;
  invoiceId?: string | null;
  stationId?: string | null;
}

/**
 * Where a tap on a notification of the list opens the app: what it is about,
 * as in the portal, else (an older server names nothing) the list it belongs
 * to. Null when there is nothing to open.
 */
export function notificationTarget(n: NotificationSubject): Href | null {
  const evt = n.eventType ?? '';
  // Same target as the push: the driver turns Autocharge off there.
  if (evt === AUTOCHARGE_STARTED) return '/account/vehicles';
  if (n.reservationId != null) {
    return { pathname: '/reservations/[id]', params: { id: n.reservationId } };
  }
  if (n.supportCaseId != null) {
    return { pathname: '/support/[id]', params: { id: n.supportCaseId } };
  }
  if (n.invoiceId != null) {
    return { pathname: '/account/invoices/[id]', params: { id: n.invoiceId } };
  }
  if (n.sessionId != null) return { pathname: '/session/[id]', params: { id: n.sessionId } };
  if (n.stationId != null) {
    return { pathname: '/charge/[stationId]', params: { stationId: n.stationId } };
  }
  if (evt === 'fleet.InvitationExistingDriver') return '/account/fleet-invitations';
  if (evt.startsWith('support')) return '/support';
  if (evt.startsWith('reservation')) return '/reservations';
  if (evt.startsWith('session') || evt.startsWith('payment')) return '/(tabs)/activity';
  return null;
}

/** The router methods openRoute calls (expo-router `useRouter()` or `router`). */
export interface RouteOpener {
  push(href: Href, options: { withAnchor: boolean }): void;
  dismissTo(href: Href): void;
}

/**
 * Opens a route from outside its screen: a push tap or the notification list.
 * While the driver is in the support screens, the Support list goes back to
 * the list already open, so it is never pushed on top of a case (its back
 * would then return to the case). Every other route is pushed with its
 * navigator's anchor, so back from a detail screen lands on its list.
 */
export function openRoute(router: RouteOpener, target: Href, pathname: string): void {
  if (target === '/support' && (pathname === '/support' || pathname.startsWith('/support/'))) {
    router.dismissTo('/support');
    return;
  }
  router.push(target, { withAnchor: true });
}
