// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

// The legal document HTML becomes plain text blocks: no tag, attribute,
// script or style survives, and lists keep their bullets and numbers.

import { decodeEntities, legalHtmlBlocks } from '@/lib/legal-html';

describe('legalHtmlBlocks', () => {
  it('keeps headings, paragraphs and inline text', () => {
    expect(
      legalHtmlBlocks(
        '<h1>Terms of Service</h1><p>Read <strong>these</strong> terms<br>carefully.</p><h2>1. Use</h2><p>Second</p>',
      ),
    ).toEqual([
      { kind: 'heading', text: 'Terms of Service' },
      { kind: 'paragraph', text: 'Read these terms\ncarefully.' },
      { kind: 'heading', text: '1. Use' },
      { kind: 'paragraph', text: 'Second' },
    ]);
  });

  it('numbers ordered lists and bullets unordered ones, nested included', () => {
    expect(
      legalHtmlBlocks(
        '<ol><li>One</li><li>Two<ul><li>Sub</li></ul></li></ol><ul><li><p>Para A</p><p>Para B</p></li></ul>',
      ),
    ).toEqual([
      { kind: 'item', text: 'One', marker: '1.' },
      { kind: 'item', text: 'Two', marker: '2.' },
      { kind: 'item', text: 'Sub', marker: '•' },
      { kind: 'item', text: 'Para A', marker: '•' },
      { kind: 'item', text: 'Para B', marker: '' },
    ]);
  });

  it('bullets a list item outside any list', () => {
    expect(legalHtmlBlocks('<li>Loose</li>')).toEqual([
      { kind: 'item', text: 'Loose', marker: '•' },
    ]);
  });

  it('drops scripts, styles, comments, attributes and empty blocks', () => {
    expect(
      legalHtmlBlocks(
        '<div onclick="x()"><script>alert(1)</script><style>p{}</style><!-- note --><p class="a">  Kept   text </p><p> </p><hr></div>Tail',
      ),
    ).toEqual([
      { kind: 'paragraph', text: 'Kept text' },
      { kind: 'paragraph', text: 'Tail' },
    ]);
  });

  it('reads plain text without tags', () => {
    expect(legalHtmlBlocks('Just text')).toEqual([{ kind: 'paragraph', text: 'Just text' }]);
    expect(legalHtmlBlocks('')).toEqual([]);
  });
});

describe('decodeEntities', () => {
  it('decodes named and numeric entities and keeps unknown ones', () => {
    expect(
      decodeEntities('A &amp; B &lt;x&gt; &quot;q&quot; &apos;s&nbsp;&#169; &#x41; &copy;'),
    ).toBe('A & B <x> "q" \'s © A &copy;');
  });

  it('drops a numeric entity outside Unicode', () => {
    expect(decodeEntities('a&#0;b&#x110000;c')).toBe('abc');
  });

  it('decodes an uppercase hex entity', () => {
    expect(decodeEntities('&#X42;')).toBe('B');
  });
});
