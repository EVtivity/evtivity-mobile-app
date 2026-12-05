// Copyright (c) 2024-2026 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

/** One block of a legal document's text, rendered as native text (never as HTML). */
export interface LegalTextBlock {
  kind: 'heading' | 'paragraph' | 'item';
  text: string;
  /** item: the bullet or number of its first block; empty for a further block of the same item. */
  marker?: string;
}

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const BLOCKS = new Set([
  'p',
  'div',
  'section',
  'article',
  'header',
  'footer',
  'blockquote',
  'pre',
  'table',
  'tr',
  'hr',
]);
const LISTS = new Set(['ul', 'ol']);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function codePoint(value: number): string {
  return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '';
}

/** Decodes the named entities above and every numeric one; an unknown named entity stays as written. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X'))
      return codePoint(parseInt(body.slice(2), 16));
    if (body.startsWith('#')) return codePoint(parseInt(body.slice(1), 10));
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/**
 * Turns the operator's legal document HTML (from the CSMS editor) into plain
 * text blocks: headings, paragraphs and list items with their bullet or
 * number. Every tag and attribute is dropped, so nothing in the text can run
 * or load anything; script and style contents and comments are removed.
 */
export function legalHtmlBlocks(html: string): LegalTextBlock[] {
  const source = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '');
  const blocks: LegalTextBlock[] = [];
  const lists: { ordered: boolean; count: number }[] = [];
  let kind: LegalTextBlock['kind'] = 'paragraph';
  let marker = '';
  let buffer = '';

  const flush = (): void => {
    const text = buffer
      .split('\n')
      .map((line) => line.trim())
      .join('\n')
      .trim();
    buffer = '';
    if (text === '') return;
    if (kind === 'item') {
      blocks.push({ kind, text, marker });
      // A further paragraph of the same item carries no second bullet.
      marker = '';
    } else {
      blocks.push({ kind, text });
    }
  };

  const addText = (raw: string): void => {
    buffer += decodeEntities(raw.replace(/\s+/g, ' '));
  };

  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>/g;
  let last = 0;
  for (let match = tagRe.exec(source); match != null; match = tagRe.exec(source)) {
    addText(source.slice(last, match.index));
    last = tagRe.lastIndex;
    const closing = match[1] === '/';
    // The pattern always captures the tag name.
    const name = String(match[2]).toLowerCase();
    if (name === 'br') {
      buffer += '\n';
    } else if (HEADINGS.has(name)) {
      flush();
      kind = closing ? 'paragraph' : 'heading';
    } else if (name === 'li') {
      flush();
      if (closing) {
        kind = 'paragraph';
        marker = '';
      } else {
        const list = lists[lists.length - 1];
        if (list != null) list.count += 1;
        kind = 'item';
        marker = list?.ordered === true ? `${String(list.count)}.` : '•';
      }
    } else if (LISTS.has(name)) {
      flush();
      if (closing) lists.pop();
      else lists.push({ ordered: name === 'ol', count: 0 });
    } else if (BLOCKS.has(name)) {
      flush();
    }
  }
  addText(source.slice(last));
  flush();
  return blocks;
}
