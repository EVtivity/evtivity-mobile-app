// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';
import {
  focusManager,
  useQuery,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { registerPushToken } from '@/lib/push';
import { useScreenFocused } from '@/lib/use-screen-query';
import type { MfaFactorState } from '@/lib/mfa';
import type { PriceDisplay } from '@/lib/price-display';
import type { UiTheme } from '@/lib/ui-theme';
import type { Driver, Vehicle, RfidToken } from '@/lib/types';
import type { DriverBilling } from '@/lib/fleet-billing';
import type { PortalInvoice, PortalInvoiceDetail } from '@/lib/invoices';
import type { DriverBillingAddress } from '@/lib/billing-address';
import {
  applyPrefsUpdate,
  type NotificationPrefs,
  type NotificationPrefsUpdate,
} from '@/lib/notification-prefs';

export type { NotificationPrefs, NotificationPrefsUpdate } from '@/lib/notification-prefs';

/** The fields of GET /v1/portal/auth/me this app reads beyond the login driver. */
interface DriverMe {
  billing?: DriverBilling;
  /** Null while fleet management is off. */
  billingAddress?: DriverBillingAddress | null;
}

// One request serves the driver billing and the billing address. A fleet
// change reaches the driver by push, so a minute of staleness is fine.
const DRIVER_ME_KEY = ['driver-billing'] as const;

function useDriverMe(enabled = true) {
  return useQuery({
    queryKey: DRIVER_ME_KEY,
    queryFn: () => api.get<DriverMe>('/v1/portal/auth/me'),
    enabled,
    staleTime: 60_000,
  });
}

// How the signed-in driver pays (GET /v1/portal/auth/me billing).
export function useDriverBilling(enabled = true): DriverBilling | undefined {
  return useDriverMe(enabled).data?.billing;
}

// The driver's billing address (GET /v1/portal/auth/me billingAddress) and
// whether the driver's fleet invoices them (the address then prints on it).
export function useDriverBillingAddress() {
  const query = useDriverMe();
  return {
    address: query.data?.billingAddress ?? undefined,
    billing: query.data?.billing,
    query,
  };
}

// The edited fields only; null clears one.
export function useUpdateBillingAddress() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<DriverBillingAddress>) =>
      api.patch<DriverBillingAddress>('/v1/portal/driver/billing-address', input),
    onSuccess: (billingAddress) => {
      // The form shows the stored address again as soon as it is saved.
      qc.setQueryData<DriverMe>(DRIVER_ME_KEY, (me) => me && { ...me, billingAddress });
      void qc.invalidateQueries({ queryKey: DRIVER_ME_KEY });
    },
  });
}

export const INVOICE_PAGE_SIZE = 20;

// The driver's invoices and credit notes, newest first, a page at a time.
export function useInvoices() {
  return useInfiniteQuery({
    queryKey: ['invoices'],
    queryFn: ({ pageParam }) =>
      api.get<{ data: PortalInvoice[]; total: number }>(
        `/v1/portal/invoices?page=${String(pageParam)}&limit=${String(INVOICE_PAGE_SIZE)}`,
      ),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.data.length, 0);
      return loaded < last.total && last.data.length > 0 ? pages.length + 1 : undefined;
    },
    staleTime: 60_000,
  });
}

export function useInvoice(id: string | undefined) {
  return useQuery({
    queryKey: ['invoice', id],
    queryFn: () =>
      api.get<PortalInvoiceDetail>(`/v1/portal/invoices/${encodeURIComponent(id ?? '')}`),
    enabled: id != null && id !== '',
    staleTime: 60_000,
  });
}

export interface MfaStatus extends MfaFactorState {
  mfaMethod: string | null;
  availableMethods: string[];
}

interface UpdateProfileInput {
  firstName?: string;
  lastName?: string;
  phone?: string;
  language?: string;
  timezone?: string;
  themePreference?: 'light' | 'dark';
  uiTheme?: UiTheme;
  distanceUnit?: 'miles' | 'km';
  // Null follows the company setting company.priceDisplay.
  priceDisplay?: PriceDisplay | null;
}

/**
 * Reads the profile again when its form comes into view and when the app comes
 * back to the front: the driver changes it in the portal too, an operator in the CSMS.
 */
export function useFreshDriver(): void {
  const focused = useScreenFocused();
  const refreshDriver = useAuth((s) => s.refreshDriver);
  React.useEffect(() => {
    if (!focused) return;
    void refreshDriver();
    return focusManager.subscribe((active) => {
      if (active) void refreshDriver();
    });
  }, [focused, refreshDriver]);
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProfileInput) =>
      api.patch<Driver>('/v1/portal/driver/profile', input),
    onSuccess: (driver) => {
      useAuth.getState().setDriver(driver);
      void qc.invalidateQueries({ queryKey: ['mfa-status'] });
    },
  });
}

export type MfaMethod = 'totp' | 'email' | 'sms';

export interface MfaSetupResult {
  qrDataUri?: string;
  secret?: string;
  challengeId?: number;
  /** Where the verification code went, masked (absent from older servers). */
  sentTo?: string;
}

/**
 * The driver's password, sent with the setup and the confirm of a first factor: a stolen
 * session alone cannot add one. v0.1.56 checks it with the confirm only.
 */
export interface PasswordProof {
  kind: 'password';
  password: string;
}

export function useMfaSetup() {
  return useMutation({
    mutationFn: (input: { method: MfaMethod; proof?: PasswordProof }) =>
      api.post<MfaSetupResult>('/v1/portal/driver/mfa/setup', input),
  });
}

export function useMfaConfirm() {
  const qc = useQueryClient();
  return useMutation({
    // Turning MFA on ends every session of the driver and returns a new one
    // for this device.
    mutationFn: async (input: {
      method: MfaMethod;
      code: string;
      challengeId?: number;
      proof?: PasswordProof;
    }) => {
      // recoveryCodes: ten single-use codes, shown this once (absent when the
      // driver already holds codes).
      const reply = await api.post<{ success: true; recoveryCodes?: string[] } & NewSessionReply>(
        '/v1/portal/driver/mfa/confirm',
        input,
        { renewsSession: true },
      );
      registerPushInNewSession(reply);
      return reply;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['mfa-status'] });
    },
  });
}

export function useNotificationPrefs() {
  return useQuery({
    queryKey: ['notification-prefs'],
    queryFn: () => api.get<NotificationPrefs>('/v1/portal/driver/notification-preferences'),
  });
}

export function useUpdateNotificationPrefs() {
  const qc = useQueryClient();
  return useMutation({
    // Only the changed cells, or a channel switch from the All control.
    mutationFn: (input: NotificationPrefsUpdate) =>
      api.put<NotificationPrefs>('/v1/portal/driver/notification-preferences', input),
    // Apply the toggle optimistically so the Switch moves on tap instead of
    // waiting for the round-trip, then reconcile with the server's response (or
    // roll back on failure).
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: ['notification-prefs'] });
      const previous = qc.getQueryData<NotificationPrefs>(['notification-prefs']);
      if (previous != null)
        qc.setQueryData(['notification-prefs'], applyPrefsUpdate(previous, input));
      return { previous };
    },
    onError: (_err, _input, context) => {
      if (context?.previous != null) qc.setQueryData(['notification-prefs'], context.previous);
    },
    onSuccess: (data) => {
      qc.setQueryData(['notification-prefs'], data);
    },
  });
}

export function useVehicles() {
  return useQuery({
    queryKey: ['vehicles'],
    queryFn: () => api.get<Vehicle[]>('/v1/portal/vehicles'),
  });
}

export interface VehicleLookup {
  makes: string[];
  models: { make: string; model: string }[];
}

// Known makes/models from the CSMS vehicle_efficiency_lookup table, so the
// add-vehicle form can pick from real data instead of free text.
export function useVehicleLookup() {
  return useQuery({
    queryKey: ['vehicle-lookup'],
    queryFn: () => api.get<VehicleLookup>('/v1/portal/vehicles/lookup'),
    staleTime: 10 * 60 * 1000,
  });
}

export function useAddVehicle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      make: string;
      model: string;
      year?: string;
      color?: string;
      bodyType?: string;
    }) => api.post<Vehicle>('/v1/portal/vehicles', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
  });
}

export function useDeleteVehicle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<void>(`/v1/portal/vehicles/${encodeURIComponent(id)}`),
    // On error too: a 404 VEHICLE_NOT_FOUND means the list is stale.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
  });
}

interface VehicleAppearance {
  color: string | null;
  bodyType: string | null;
}

/** Saves the color or the body type of a vehicle, or both (null removes one). */
export function useUpdateVehicleAppearance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...change }: { id: string } & Partial<VehicleAppearance>) =>
      api.patch<Vehicle>(`/v1/portal/vehicles/${encodeURIComponent(id)}`, change),
    onSuccess: (updated) => {
      qc.setQueryData<Vehicle[]>(
        ['vehicles'],
        (old) => old?.map((v) => (v.id === updated.id ? updated : v)) ?? old,
      );
    },
    // A 404 VEHICLE_NOT_FOUND means the list is stale.
    onError: () => {
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
  });
}

// Autocharge on or off (PATCH /v1/portal/vehicles/:id).
export function useSetVehicleAutocharge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; enabled: boolean }) =>
      api.patch<Vehicle>(`/v1/portal/vehicles/${encodeURIComponent(input.id)}`, {
        autochargeEnabled: input.enabled,
      }),
    onSuccess: (updated) => {
      // Write the server's row straight into the cache so the switch settles on
      // the new state without flipping back during a refetch.
      qc.setQueryData<Vehicle[]>(
        ['vehicles'],
        (old) => old?.map((v) => (v.id === updated.id ? updated : v)) ?? old,
      );
    },
    // 403 VEHICLE_BLOCKED_BY_OPERATOR (the operator blocked it since the list
    // loaded) and 404 VEHICLE_NOT_FOUND mean the list is stale: it then shows
    // the vehicle locked or gone.
    onError: () => {
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
    },
  });
}

export function useRfidTokens() {
  return useQuery({
    queryKey: ['rfid-tokens'],
    queryFn: () => api.get<RfidToken[]>('/v1/portal/tokens'),
  });
}

export function useAddRfidToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { idToken: string; tokenType?: string }) =>
      api.post<RfidToken>('/v1/portal/tokens', input),
    // On error too: re-adding a card the operator blocked answers 403
    // TOKEN_BLOCKED_BY_OPERATOR, and the list then shows it locked.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['rfid-tokens'] });
    },
  });
}

export function useToggleRfidToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; isActive: boolean }) =>
      api.patch<RfidToken>(`/v1/portal/tokens/${encodeURIComponent(input.id)}`, {
        isActive: input.isActive,
      }),
    onSuccess: (updated) => {
      // Write the server's row straight into the cache so the toggle settles on
      // the new state without flipping back to the stale value during refetch.
      qc.setQueryData<RfidToken[]>(
        ['rfid-tokens'],
        (old) => old?.map((t) => (t.id === updated.id ? updated : t)) ?? old,
      );
    },
    // 404 TOKEN_NOT_FOUND (not the driver's card) and 403
    // TOKEN_BLOCKED_BY_OPERATOR (the operator blocked it) mean the list is stale.
    onError: () => {
      void qc.invalidateQueries({ queryKey: ['rfid-tokens'] });
    },
  });
}

/** Renames a card: an empty label removes it, so the card number shows. */
export function useRenameRfidToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; label: string }) => {
      const label = input.label.trim();
      return api.patch<RfidToken>(`/v1/portal/tokens/${encodeURIComponent(input.id)}`, {
        label: label === '' ? null : label,
      });
    },
    onSuccess: (updated) => {
      qc.setQueryData<RfidToken[]>(
        ['rfid-tokens'],
        (old) => old?.map((t) => (t.id === updated.id ? updated : t)) ?? old,
      );
    },
    onError: () => {
      void qc.invalidateQueries({ queryKey: ['rfid-tokens'] });
    },
  });
}

/** A reply of a change that ends every session and returns a new one for this device. */
interface NewSessionReply {
  token?: string;
}

/**
 * Registers the push token again after a change that ended every session of
 * the driver, since that deleted it. api.ts has stored the new session.
 */
function registerPushInNewSession(reply: NewSessionReply): void {
  if (reply.token == null) return;
  void registerPushToken({ force: true, askPermission: false }).catch(() => undefined);
}

interface ChangePasswordReply extends NewSessionReply {
  success: true;
}

export function useChangePassword() {
  return useMutation({
    mutationFn: async (input: { currentPassword: string; newPassword: string }) => {
      const reply = await api.patch<ChangePasswordReply>('/v1/portal/driver/password', input, {
        renewsSession: true,
      });
      registerPushInNewSession(reply);
      return reply;
    },
  });
}

export function useMfaStatus() {
  return useQuery({
    queryKey: ['mfa-status'],
    queryFn: () => api.get<MfaStatus>('/v1/portal/driver/mfa'),
  });
}
