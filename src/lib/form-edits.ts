// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import React from 'react';

export interface FormEdits<T> {
  /** What the form shows: the stored record with the edits of the driver on it. */
  values: T;
  set: <K extends keyof T>(key: K, value: T[K]) => void;
  /** The fields that differ from the stored record: what a save sends. */
  changed: Partial<T>;
  /** Call it after the save, once the record holds the saved values. */
  saved: (sent: T) => void;
}

/**
 * The fields of a form that changes a stored record. The same driver has the
 * web portal open, and an operator can edit the driver, so the record changes
 * while the form is open: a field the driver edited keeps what was typed, every
 * other field follows the record, and a save sends the edited fields only. An
 * edit made while the save was on its way stays an edit. Another `recordId`
 * starts without edits; an empty one is a record that is not known yet.
 */
export function useFormEdits<T extends object>(record: T, recordId: string): FormEdits<T> {
  const [edits, setEdits] = React.useState<Partial<T>>({});
  const [editedId, setEditedId] = React.useState(recordId);
  if (editedId !== recordId) {
    setEditedId(recordId);
    if (editedId !== '') setEdits({});
  }
  const without = (all: Partial<T>, same: T): Partial<T> =>
    Object.fromEntries(
      Object.entries(all).filter(([key, value]) => value !== same[key as keyof T]),
    ) as Partial<T>;
  return {
    values: { ...record, ...edits },
    set: (key, value) => setEdits((all) => ({ ...all, [key]: value })),
    changed: without(edits, record),
    saved: (sent) => setEdits((all) => without(all, sent)),
  };
}
