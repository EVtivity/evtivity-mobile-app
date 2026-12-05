// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import {
  CURRENT_LEGAL_KEY,
  DRIVER_LEGAL_KEY,
  type CurrentLegalVersions,
  type DriverLegal,
} from '@/lib/legal';

/**
 * The signed-in driver's legal documents in a language (the text in that
 * language, else English), with the driver's answers and what is owed.
 * Readable while a document is owed.
 */
export function useDriverLegal(lang: string, enabled = true) {
  return useQuery({
    queryKey: [...DRIVER_LEGAL_KEY, lang],
    queryFn: () => api.get<DriverLegal>(`/v1/portal/legal?lang=${encodeURIComponent(lang)}`),
    enabled,
    staleTime: 0,
  });
}

const NOTHING_OWED: CurrentLegalVersions = { documents: [], owed: [] };

/**
 * The active documents with their names in a language (else English) and what
 * a new account owes now (public). A server without legal documents answers
 * 404: nothing is owed there. Any other failure (503
 * LEGAL_ACCEPTANCE_UNAVAILABLE) is an error: the registration form waits.
 */
export function useCurrentLegalVersions(lang: string) {
  return useQuery({
    queryKey: [...CURRENT_LEGAL_KEY, lang],
    queryFn: async () => {
      try {
        return await api.get<CurrentLegalVersions>(
          `/v1/portal/legal/current?lang=${encodeURIComponent(lang)}`,
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return NOTHING_OWED;
        throw err;
      }
    },
    staleTime: 60_000,
  });
}
