// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { COMMON_ERROR_CODES, ROUTE_ERROR_CODES } from '../../test-utils/api-error-codes.generated';
import en from '../i18n/en.json';
import de from '../i18n/de.json';
import es from '../i18n/es.json';
import zh from '../i18n/zh.json';
import zhTW from '../i18n/zh-TW.json';

// Every error code a route this app calls can answer has a text in all five
// languages. The codes come from the CSMS repo (api-error-codes.generated.ts),
// the routes from this app's source.

const ROOT = path.join(__dirname, '../../..');
const LOCALES = { en, de, es, zh, 'zh-TW': zhTW };
const METHODS: Readonly<Record<string, string>> = {
  get: 'GET',
  getData: 'GET',
  post: 'POST',
  put: 'PUT',
  patch: 'PATCH',
  del: 'DELETE',
};

interface AppCall {
  // Null when the path is not the argument of an api.* call (a plain fetch).
  method: string | null;
  // The path with `*` for each inserted value, without its query.
  path: string;
  where: string;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '__tests__') return [];
    const file = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(file);
    return /\.tsx?$/.test(e.name) && !e.name.endsWith('.generated.ts') ? [file] : [];
  });
}

function pathOf(node: ts.Node): string | null {
  let text: string;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
  else if (ts.isTemplateExpression(node)) {
    text = node.head.text + node.templateSpans.map((s) => `*${s.literal.text}`).join('');
  } else return null;
  const start = text.indexOf('/v1/');
  if (start === -1) return null;
  return text.slice(start).replace(/\?.*$/, '').replace(/\*+/g, '*');
}

function appCalls(): AppCall[] {
  const calls: AppCall[] = [];
  for (const dir of ['app', 'src']) {
    for (const file of sourceFiles(path.join(ROOT, dir))) {
      const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
      const source = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        kind,
      );
      const visit = (node: ts.Node): void => {
        const found = pathOf(node);
        if (found != null) {
          const call = node.parent;
          const method =
            ts.isCallExpression(call) &&
            ts.isPropertyAccessExpression(call.expression) &&
            call.expression.expression.getText() === 'api'
              ? (METHODS[call.expression.name.text] ?? null)
              : null;
          calls.push({ method, path: found, where: path.relative(ROOT, file) });
          return;
        }
        node.forEachChild(visit);
      };
      visit(source);
    }
  }
  return calls;
}

// The routes a call can reach: a named segment is the route's own segment or
// its parameter, an inserted value a parameter, or a named one without that.
function routesOf(call: AppCall): string[] {
  const parts = call.path.split('/');
  const candidates = Object.keys(ROUTE_ERROR_CODES)
    .map((route) => {
      const [method = '', url = ''] = route.split(' ');
      const segments = url.split('/');
      if (call.method != null && call.method !== method) return null;
      if (segments.length !== parts.length) return null;
      let misses = 0;
      for (const [i, segment] of segments.entries()) {
        const part = parts[i] ?? '';
        if (segment === part) continue;
        const isParameter = segment.startsWith(':');
        if (isParameter && part.includes('*')) continue;
        if (!isParameter && !part.includes('*')) return null;
        misses += 1;
      }
      return { route, misses };
    })
    .filter((c) => c != null);
  const fewest = Math.min(...candidates.map((c) => c.misses));
  return candidates.filter((c) => c.misses === fewest).map((c) => c.route);
}

const CALLS = appCalls();
const CODES = [
  ...new Set([
    ...COMMON_ERROR_CODES,
    ...CALLS.flatMap(routesOf).flatMap((route) => ROUTE_ERROR_CODES[route] ?? []),
  ]),
].sort();

describe('error texts', () => {
  it('finds the routes the app calls in the list of the API', () => {
    expect(CALLS.length).toBeGreaterThan(80);
    // A route missing here: regenerate api-error-codes.generated.ts (CSMS repo).
    expect(CALLS.filter((c) => routesOf(c).length === 0)).toEqual([]);
    expect(routesOf({ method: 'GET', path: '/v1/portal/chargers/roaming', where: '' })).toEqual([
      'GET /v1/portal/chargers/roaming',
    ]);
    expect(routesOf({ method: 'GET', path: '/v1/portal/chargers/*', where: '' })).toEqual([
      'GET /v1/portal/chargers/:stationId',
    ]);
    expect(
      routesOf({ method: 'POST', path: '/v1/portal/fleet-invitations/*/*', where: '' }),
    ).toHaveLength(2);
    expect(CODES).toEqual(expect.arrayContaining(['EVSE_IN_USE', 'RATE_LIMITED']));
  });

  it.each(Object.entries(LOCALES))('has a text for every code in %s', (_lang, locale) => {
    const texts = locale.errors as Record<string, string | undefined>;
    expect(CODES.filter((code) => (texts[code] ?? '').trim() === '')).toEqual([]);
  });

  it.each(Object.entries(LOCALES).filter(([lang]) => lang !== 'en'))(
    'translates every text in %s',
    (_lang, locale) => {
      const texts = locale.errors as Record<string, string>;
      const english = en.errors as Record<string, string>;
      expect(Object.keys(texts).sort()).toEqual(Object.keys(english).sort());
      expect(Object.keys(texts).filter((key) => texts[key] === english[key])).toEqual([]);
    },
  );

  it('names the same values in every language', () => {
    const names = (text: string): string[] => text.match(/\{\{\w+\}\}/g)?.sort() ?? [];
    for (const locale of Object.values(LOCALES)) {
      const groups = [
        [en.errorsWithValues, locale.errorsWithValues],
        [en.errorWait, locale.errorWait],
      ] as [Record<string, string>, Record<string, string>][];
      for (const [english, texts] of groups) {
        expect(Object.keys(texts)).toEqual(Object.keys(english));
        for (const key of Object.keys(english)) {
          expect(names(texts[key] ?? '')).toEqual(names(english[key] ?? ''));
          expect(names(texts[key] ?? '')).toHaveLength(1);
        }
      }
      // The plain texts have no value to fill in.
      expect(Object.values(locale.errors).filter((text) => text.includes('{{'))).toEqual([]);
    }
  });

  it('reads the English message of an error only where it is not shown', () => {
    const readers = ['app', 'src']
      .flatMap((dir) => sourceFiles(path.join(ROOT, dir)))
      .filter((file) => {
        const text = readFileSync(file, 'utf8');
        return /\bserverMessage\b|\b(err|error|e|cause)\??\.message\b/.test(text);
      })
      .map((file) => path.relative(ROOT, file))
      .sort();
    // The one function, and the card forms that rethrow an SDK error.
    expect(readers).toEqual([
      'src/features/payments/providers/adyen.tsx',
      'src/features/payments/providers/stripe.tsx',
      'src/lib/api.ts',
      'src/lib/field-errors.ts',
    ]);
  });
});
