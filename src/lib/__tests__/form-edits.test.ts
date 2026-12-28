// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { act, renderHook } from '@testing-library/react-native';
import { useFormEdits } from '@/lib/form-edits';

const ADA = { firstName: 'Ada', city: 'London' };

async function open(record: typeof ADA, recordId: string) {
  return renderHook(
    ({ record: r, recordId: id }: { record: typeof ADA; recordId: string }) => useFormEdits(r, id),
    { initialProps: { record, recordId } },
  );
}

it('keeps what was typed, follows the rest and sends the edited field only', async () => {
  const { result, rerender } = await open(ADA, 'drv_1');
  await act(async () => result.current.set('firstName', 'Augusta'));
  await rerender({ record: { firstName: 'A.', city: 'Berlin' }, recordId: 'drv_1' });
  expect(result.current.values).toEqual({ firstName: 'Augusta', city: 'Berlin' });
  expect(result.current.changed).toEqual({ firstName: 'Augusta' });
});

it('sends nothing for a field typed back to the stored value', async () => {
  const { result } = await open(ADA, 'drv_1');
  await act(async () => result.current.set('firstName', 'Augusta'));
  await act(async () => result.current.set('firstName', 'Ada'));
  expect(result.current.changed).toEqual({});
});

it('follows a saved field again, and keeps an edit made during the save', async () => {
  const { result, rerender } = await open(ADA, 'drv_1');
  await act(async () => result.current.set('firstName', 'Augusta'));
  await act(async () => result.current.set('city', 'Paris'));
  const sent = result.current.values;
  await act(async () => result.current.set('city', 'Rome'));
  await act(async () => result.current.saved(sent));
  await rerender({ record: { firstName: 'Lady Ada', city: 'Paris' }, recordId: 'drv_1' });
  expect(result.current.values).toEqual({ firstName: 'Lady Ada', city: 'Rome' });
});

it('starts without edits for another record, and keeps them when the record gets known', async () => {
  const { result, rerender } = await open({ firstName: '', city: '' }, '');
  await act(async () => result.current.set('firstName', 'Augusta'));
  await rerender({ record: ADA, recordId: 'drv_1' });
  expect(result.current.values).toEqual({ firstName: 'Augusta', city: 'London' });
  await rerender({ record: { firstName: 'Grace', city: 'New York' }, recordId: 'drv_2' });
  expect(result.current.values).toEqual({ firstName: 'Grace', city: 'New York' });
  expect(result.current.changed).toEqual({});
});
