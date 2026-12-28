// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const APP = path.join(__dirname, '../../../app');
const files = (readdirSync(APP, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'));

// A form that copied the driver at its first render showed old values, and saved
// them over what the portal or an operator had changed.
it('no form starts from a copy of a stored record (useFormEdits)', () => {
  // An own state that starts with a value of the driver, a query or a list row.
  const copy = /useState(?:<[^(]*>)?\(\s*(?:\(\)\s*=>\s*)?[^);]*(?:\?\.|\.data\b)\w*/;
  expect(files.length).toBeGreaterThan(30);
  expect(copy.test("React.useState(driver?.firstName ?? '')")).toBe(true);
  expect(copy.test("React.useState(params.stationId ?? '')")).toBe(false);
  expect(files.filter((file) => copy.test(readFileSync(path.join(APP, file), 'utf8')))).toEqual([]);
});
