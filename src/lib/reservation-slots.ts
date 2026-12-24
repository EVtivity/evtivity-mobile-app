// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { formatDayKey } from '@/lib/format';

export const SLOT_MINUTES = 30;
const SLOT_MS = SLOT_MINUTES * 60_000;

/** One day of the site's calendar with the start times that are still ahead. */
export interface SlotDay {
  key: string;
  slots: number[];
}

/**
 * The start times of the next `days` days, every 30 minutes, as instants. A
 * reservation counts on the clock of the site, wherever the phone is, so the
 * days are the days there.
 */
export function upcomingSlots(now: number, timeZone: string | undefined, days: number): SlotDay[] {
  const out: SlotDay[] = [];
  for (let at = Math.floor(now / SLOT_MS) * SLOT_MS + SLOT_MS; ; at += SLOT_MS) {
    const key = formatDayKey(at, timeZone);
    const last = out[out.length - 1];
    if (last?.key === key) last.slots.push(at);
    else if (out.length === days) return out;
    else out.push({ key, slots: [at] });
  }
}
