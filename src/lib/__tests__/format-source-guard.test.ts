// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '../../..');

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) ? [relative(ROOT, join(ROOT, path))] : [];
  });
}

function matches(pattern: RegExp, allowed: string[]): string[] {
  return [...sources('app'), ...sources('src')]
    .filter((path) => !allowed.includes(path))
    .filter((path) => pattern.test(readFileSync(join(ROOT, path), 'utf8')));
}

describe('source guards', () => {
  it('formats dates, times, numbers and money only in format.ts', () => {
    // price-basis, number and timezone-options are copies of the CSMS modules; i18n reads the device language;
    // TrendAreaChart writes the coordinates of an SVG path.
    expect(
      matches(/toLocale(String|DateString|TimeString)|Intl\.\w+Format|\.toFixed\(/, [
        'src/lib/format.ts',
        'src/lib/price-basis.generated.ts',
        'src/lib/number.generated.ts',
        'src/lib/timezone-options.generated.ts',
        'src/lib/i18n/index.ts',
        'src/components/charts/TrendAreaChart.tsx',
      ]),
    ).toEqual([]);
  });

  it('polls only for the screen the driver sees (useScreenQuery)', () => {
    const polling = matches(/^\s*refetchInterval:/m, ['src/lib/session-refresh.ts']);
    expect(polling.length).toBeGreaterThan(0);
    for (const path of polling) {
      const parts = readFileSync(join(ROOT, path), 'utf8').split(/\buse(?=Query\(|ScreenQuery\()/);
      const plain = parts.filter((p) => p.startsWith('Query(') && /^\s*refetchInterval:/m.test(p));
      expect([path, plain]).toEqual([path, []]);
    }
  });

  it('never replaces the values on a screen by a failed refresh', () => {
    expect(matches(/\.isError \|\| \w+(\.data)? == null/, [])).toEqual([]);
  });
});
