// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useScreenQuery } from '@/lib/use-screen-query';

// What a push notification said, for the drawer. The text and what it is about
// are absent from older servers.
export interface PortalNotification {
  id: number;
  channel: string;
  subject: string | null;
  eventType: string | null;
  /** The message as plain text. */
  body?: string | null;
  reservationId?: string | null;
  sessionId?: string | null;
  supportCaseId?: string | null;
  invoiceId?: string | null;
  /** The charger that is free again, by its OCPP station id. */
  stationId?: string | null;
  createdAt: string;
}

// `enabled` is false until the drawer opens, so the 50-row list is never fetched
// just to render the badge on a tab mount (the badge uses useUnreadCount).
export function useNotifications(enabled = true) {
  return useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.getData<PortalNotification>('/v1/portal/notifications?limit=50'),
    enabled,
    staleTime: 30_000,
  });
}

export function useUnreadCount() {
  return useScreenQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () =>
      api.get<{ count: number }>('/v1/portal/notifications/unread-count').then((r) => r.count),
    refetchInterval: 60_000,
  });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<{ success: true }>('/v1/portal/notifications/mark-read'),
    onSuccess: () => {
      qc.setQueryData(['notifications', 'unread-count'], 0);
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}
