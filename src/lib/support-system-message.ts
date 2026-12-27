// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import type { TFunction } from 'i18next';
import { parseSupportSystemMessage } from './support-system-message.generated';

const VALUE_NAMES = {
  statusChanged: 'support.status',
  priorityChanged: 'support.priorities',
  categoryChanged: 'support.categories',
} as const;

/** A system message of a support case in the reader's language; an unknown text as it is stored. */
export function supportSystemMessageLabel(t: TFunction, body: string): string {
  const message = parseSupportSystemMessage(body);
  if (message == null) return body;
  if (
    message.kind === 'statusChanged' ||
    message.kind === 'priorityChanged' ||
    message.kind === 'categoryChanged'
  ) {
    const names = VALUE_NAMES[message.kind];
    const name = (value: string): string =>
      t(`${names}.${value}`, { defaultValue: value.replace(/_/g, ' ') });
    return t(`support.system.${message.kind}`, {
      from: name(message.from),
      to: name(message.to),
    });
  }
  const { kind, ...values } = message;
  return t(`support.system.${kind}`, { replace: values });
}
