// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1586: tests run a cut of play/index.html (the settings block, the online cfg write) in a vm.
// The page calls top-level helpers from inside those cuts (omwCacheExpiryLine, omwLookCfgLines),
// which the cut does not contain, so every such test threw ReferenceError. withPageFns() prepends
// the page's own source of each top-level `function omwXxx(` the cut calls and does not define,
// so the cut runs exactly the page's code, including helpers added later.

/** The source of `function NAME(...) { ... }` in the page, by brace matching (strings and comments skipped). */
export function pageFn(html: string, name: string): string | null {
  const at = html.search(new RegExp(`(^|\\n)\\s*function ${name}\\s*\\(`));
  if (at < 0) return null;
  const start = html.indexOf('function', at);
  let i = html.indexOf('{', start);
  let depth = 0;
  for (; i < html.length; i++) {
    const c = html[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < html.length && html[i] !== c; i++) if (html[i] === '\\') i++;
    } else if (c === '/' && html[i + 1] === '/') {
      i = html.indexOf('\n', i); if (i < 0) return null;
    } else if (c === '/' && html[i + 1] === '*') {
      i = html.indexOf('*/', i + 2) + 1; if (i <= 0) return null;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  return null;
}

/** `cut`, preceded by every page-level omw* function it calls but does not define (transitively). */
export function withPageFns(html: string, cut: string): string {
  const have = new Set<string>();
  const pre: string[] = [];
  const scan = (src: string): void => {
    for (const m of src.matchAll(/\b(omw[A-Za-z0-9_]*)\s*\(/g)) {
      const name = m[1]!;
      if (have.has(name)) continue;
      have.add(name);
      if (new RegExp(`function ${name}\\s*\\(`).test(cut)) continue;
      const fn = pageFn(html, name);
      if (fn) { pre.push(fn); scan(fn); }
    }
  };
  scan(cut);
  return pre.length ? `${pre.join('\n')}\n${cut}` : cut;
}
