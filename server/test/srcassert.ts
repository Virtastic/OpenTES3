// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Small-failure regex asserts. node:assert's match/doesNotMatch put the WHOLE input in
// the failure message; many tests match a whole C++/Lua source file, so one failure
// dumped hundreds of KB (CLAUDE.md: tests must fail small). These report the input's
// size, the longest leading part of the pattern that still matches, and one short
// excerpt at the first mismatch (or at the forbidden match).
import { AssertionError } from 'node:assert';

const EXCERPT = 160;

function lineAt(s: string, at: number): { line: number; text: string } {
  const start = s.lastIndexOf('\n', at - 1) + 1;
  const line = s.slice(0, start).split('\n').length;
  return { line, text: s.slice(at, at + EXCERPT) };
}

function compiles(src: string, flags: string): RegExp | null {
  try { return new RegExp(src, flags); } catch { return null; }
}

/** Where the match of `re` first breaks: the longest compilable prefix of its source that still matches. */
export function firstMismatch(s: string, re: RegExp): string {
  const flags = re.flags.replace(/[gy]/g, '');
  const src = re.source;
  let lo = 0;
  let hi = src.length;
  let best: { len: number; end: number } | null = null;
  // Prefix matching is not monotonic once a prefix fails to compile, so scan down
  // from the longest; bounded by the pattern length (patterns are short).
  for (let n = hi; n > lo; n--) {
    const r = compiles(src.slice(0, n), flags);
    if (!r) continue;
    const m = r.exec(s);
    if (m) { best = { len: n, end: m.index + m[0].length }; break; }
  }
  if (!best) {
    const head = src.slice(0, 60);
    return `no part of the pattern matches (pattern starts ${JSON.stringify(head)})`;
  }
  const at = lineAt(s, best.end);
  return `matched up to pattern char ${best.len}/${src.length}: ${JSON.stringify(src.slice(0, best.len).slice(-60))}; ` +
    `next expected ${JSON.stringify(src.slice(best.len, best.len + 60))}; ` +
    `input line ${at.line} has ${JSON.stringify(at.text)}`;
}

function fail(message: string | Error | undefined, detail: string, op: string, re: RegExp): never {
  if (message instanceof Error) throw message;
  throw new AssertionError({
    message: (message ? `${message}\n` : '') + detail,
    actual: undefined, expected: re, operator: op,
  });
}

/** assert.match without the whole-input dump. */
export function srcMatch(actual: unknown, re: RegExp, message?: string | Error): void {
  const s = typeof actual === 'string' ? actual : String(actual);
  if (typeof actual !== 'string') fail(message, `expected a string, got ${typeof actual} (${s.slice(0, EXCERPT)})`, 'match', re);
  const r = new RegExp(re.source, re.flags.replace(/[gy]/g, ''));
  if (r.test(s)) return;
  fail(message, `input (${s.length} chars) does not match ${String(re).slice(0, 200)}\n${firstMismatch(s, re)}`, 'match', re);
}

/** assert.doesNotMatch without the whole-input dump. */
export function srcNoMatch(actual: unknown, re: RegExp, message?: string | Error): void {
  const s = typeof actual === 'string' ? actual : String(actual);
  if (typeof actual !== 'string') fail(message, `expected a string, got ${typeof actual} (${s.slice(0, EXCERPT)})`, 'doesNotMatch', re);
  const m = new RegExp(re.source, re.flags.replace(/[gy]/g, '')).exec(s);
  if (!m) return;
  const at = lineAt(s, m.index);
  fail(message, `input (${s.length} chars) matches ${String(re).slice(0, 200)} at line ${at.line}: ${JSON.stringify(at.text)}`, 'doesNotMatch', re);
}
