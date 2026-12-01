// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { FleetInvitation, FleetInvitationAction } from '@/lib/fleet-invitations';
import { isFleetEnabled, useFeatures } from './app-info';

export const FLEET_INVITATIONS_KEY = ['fleet-invitations'] as const;

// The open fleet invitations of the driver. Read once the features say fleet
// management is on (an older server without the field counts as on); the
// server answers an empty list while the driver's email is not verified. A
// server without the route answers 404 and the entry points stay hidden (they
// show only once the list has loaded).
export function useFleetInvitations() {
  const features = useFeatures();
  return useQuery({
    queryKey: FLEET_INVITATIONS_KEY,
    queryFn: () => api.get<FleetInvitation[]>('/v1/portal/fleet-invitations'),
    enabled: features.data !== undefined && isFleetEnabled(features.data),
    staleTime: 30_000,
  });
}

// Accepts or declines an invitation
// (POST /v1/portal/fleet-invitations/:id/accept or /decline).
export function useAnswerFleetInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: FleetInvitationAction }) =>
      api.post<{ id: string; status: 'accepted' | 'declined' }>(
        `/v1/portal/fleet-invitations/${encodeURIComponent(id)}/${action}`,
        {},
      ),
    onSuccess: (_reply, { action }) => {
      // Joining a fleet can change how the driver pays: the profile billing
      // and every charger's pricing (which carries the billing) reload.
      if (action === 'accept') {
        void qc.invalidateQueries({ queryKey: ['driver-billing'] });
        void qc.invalidateQueries({ queryKey: ['pricing'] });
      }
    },
    // On error too: 404 FLEET_INVITATION_NOT_FOUND and 409
    // FLEET_INVITATION_NOT_PENDING mean the list is stale.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: FLEET_INVITATIONS_KEY });
    },
  });
}
