// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 587: every error screen of the game page says what happened in plain words and has a button that
// does what the words say. Each fatalOverlay(...) and lockerStop(...) call of the page is evaluated here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageFn } from './pagecut';

const path = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const html = existsSync(path) ? readFileSync(path, 'utf8') : '';
const opts = html === '' ? { skip: 'play/index.html is not part of the server image' } : {};

/** The source of every `name(...)` call (not the definition, not a comment), by bracket matching. */
function calls(name: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(new RegExp(`(?<![\\w.'])${name}\\(`, 'g'))) {
    const line = html.slice(html.lastIndexOf('\n', m.index) + 1, m.index);
    if (/function\s*$/.test(line) || line.includes('//')) continue;
    let i = m.index + name.length, depth = 0;
    for (; i < html.length; i++) {
      const c = html[i]!;
      if (c === "'" || c === '"') { for (i++; html[i] !== c; i++) if (html[i] === '\\') i++; } else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
    }
    out.push(html.slice(m.index, i + 1));
  }
  return out;
}

type Shown = { title: string; text: string; button: string; href: string; left: string[] };
/** What the player sees when `call` runs; null for a call that only passes its caller's words on. */
function show(call: string, online: boolean): Shown | null {
  if (/^\w+\((title|msg)\b/.test(call)) return null;
  const left: string[] = [];
  let seen: Shown | null = null;
  const known: Record<string, unknown> = { String, Object, Number, window: { __omwMPEnabled: online, __omwLoading: null }, M: { peakMb: 1536 }, online: () => online, w: 'RuntimeError: Aborted(Assertion failed)',
    e: { message: 'HTTP 500', reason: { message: 'streamfs: read timeout x.bsa@0' } }, neededFailed: 'HTTP 500', missingReq: [{ name: 'Morrowind.esm' }], append: () => {},
    __rj: 'Network Error: https://x/e/abc/openmw.data', __ENGINE_DIR: 'e/abc/', __DEMO_DIR: 'demo/abc/', location: { set href(v: string) { left.push(v); }, reload: () => left.push('reload') },
    setTimeout: (f: () => void) => f(),
    fatalOverlay: (title: string, text: string, reload?: boolean, o: { actionLabel?: string; actionHref?: string } = {}) => {
      seen ??= { title, text, button: o.actionLabel ?? (reload === false ? '' : 'Reload'), href: o.actionHref ?? '', left };
    } };
  const scope = new Proxy(known, { has: () => true, get: (t, k) => (typeof k === 'symbol' ? undefined : t[k as string]) });
  new Function('scope', `with (scope) { ${pageFn(html, 'lockerStop') ?? ''}\n${pageFn(html, 'signedOut') ?? ''}\n${call}; }`)(scope);
  return seen;
}

test('587: every error screen of the game page has a button and plain words', opts, () => {
  const all = [...calls('fatalOverlay'), ...calls('lockerStop'), ...calls('signedOut')];
  assert.ok(all.length >= 18, `the calls were found (${all.length})`);
  const bad: string[] = [];
  for (const call of all) for (const online of [true, false]) {
    const s = show(call, online);
    if (!s) continue;
    const say = (why: string) => bad.push(`${why}: "${s.title}" / "${s.text}"`);
    if (!s.button) say('no button');
    if (s.left.length) say('goes away by itself');
    if (/locker|manifest|HTTP \d|RuntimeError|Aborted|Network Error|streamfs|https?:|\.data\b|undefined/i.test(s.title + s.text)) say('internal words');
    if (online && /your saves are safe/i.test(s.text)) say('speaks of saves online');
    if (/^Sign-in needed$/.test(s.title) && !/not_signed_in/.test(s.href)) say('blames the sign-in');
  }
  assert.deepEqual([...new Set(bad)], []);
});
