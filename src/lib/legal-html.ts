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
// Elements whose content is raw text up to their own closing tag: never shown.
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'noscript', 'iframe']);
// Elements whose content (nested markup included) the web does not show as text.
const HIDDEN_CONTENT = new Set(['template', 'select', 'option', 'object', 'svg']);
// Elements that never have content, so a hidden one hides nothing after it.
const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);

// A tag: its name, then attributes where a quoted value may hold a '>'.
const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR_RE = /([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const HIDING_STYLE = /(?:^|[;\s])(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i;

/** True when the attributes hide the element: the hidden attribute, or display:none or visibility:hidden. */
function hidesContent(attributes: string): boolean {
  for (const match of attributes.matchAll(ATTR_RE)) {
    const name = String(match[1]).toLowerCase();
    if (name === 'hidden') return true;
    if (name === 'style') {
      const value = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '').replace(
        /\/\*[\s\S]*?\*\//g,
        '',
      );
      if (HIDING_STYLE.test(value)) return true;
    }
  }
  return false;
}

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
 * or load anything. Comments and the content the web does not show are removed:
 * script, style, template, noscript, title, textarea, select, option, iframe,
 * object and svg, and any element with the hidden attribute or a display:none
 * or visibility:hidden style.
 */
export function legalHtmlBlocks(html: string): LegalTextBlock[] {
  const source = html.replace(/<!--[\s\S]*?-->/g, '');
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

  const tagRe = new RegExp(TAG_RE.source, 'g');
  // The hidden element being skipped and how deep its own tag name is nested in it.
  let skip: { name: string; depth: number } | null = null;
  let last = 0;
  for (let match = tagRe.exec(source); match != null; match = tagRe.exec(source)) {
    const closing = match[1] === '/';
    // The pattern always captures the tag name and the (possibly empty) attributes.
    const name = String(match[2]).toLowerCase();
    const attributes = String(match[3]);
    // An svg element may close itself (<svg/>); other elements ignore a trailing slash.
    const selfClosed = name === 'svg' && attributes.trimEnd().endsWith('/');
    if (skip != null) {
      last = tagRe.lastIndex;
      if (name === skip.name && !selfClosed) {
        skip.depth += closing ? -1 : 1;
        if (skip.depth === 0) skip = null;
      }
      continue;
    }
    addText(source.slice(last, match.index));
    last = tagRe.lastIndex;
    // A closing tag without its opening tag hides nothing, so only opening tags start a skip.
    if (!closing && RAW_TEXT.has(name)) {
      // Raw text ends only at its own closing tag; an unclosed one hides the rest.
      const end = new RegExp(`</${name}(?=[\\s/>])[^>]*>`, 'gi');
      end.lastIndex = last;
      last = end.exec(source) != null ? end.lastIndex : source.length;
      tagRe.lastIndex = last;
      continue;
    }
    if (
      !closing &&
      (HIDDEN_CONTENT.has(name) || hidesContent(attributes)) &&
      !VOID.has(name) &&
      !selfClosed
    ) {
      skip = { name, depth: 1 };
      continue;
    }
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
  // An unclosed hidden element hides the rest of the document.
  if (skip == null) addText(source.slice(last));
  flush();
  return blocks;
}
