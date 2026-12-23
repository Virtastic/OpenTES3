// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2047: what a newcomer reads when the game cannot start named the parts it is made of: "64-bit WebAssembly memory",
// "COOP: same-origin and COEP: require-corp", "WebGL 2", "file streamer", "/e/<12 letters>/openmw.js". Every panel that can come
// before the world is read here out of the page: words for a player, and what to do next.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { STRINGS } from '../src/l10n/index.js';

const file = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(file) ? {} : { skip: 'play/ is not part of the server image' };
const CODE = /64-bit|COOP|COEP|\bheaders?\b|WebGL 2|WebGPU|streamer|[Ss]treaming|\/e\/|\.js\b|\.data\b|HTTP \d|manifest|\blocker\b|gamedata|\bengine\b/;

/** The strings between the brackets of every call of `name`, joined as the page joins them. */
function panels(js: string, name: string): string[] {
  const out: string[] = [];
  for (let at = js.indexOf(name + '('); at >= 0; at = js.indexOf(name + '(', at + 1)) {
    if (/function $/.test(js.slice(Math.max(0, at - 9), at))) continue;
    let depth = 0, text = '';
    for (let i = at + name.length; i < js.length; i++) {
      const c = js[i]!;
      if (c === "'") { let j = i + 1, s = ''; while (js[j] !== "'") { if (js[j] === '\\') j++; s += js[j++]; } text += s + ' '; i = j; continue; }
      if (c === '/' && js[i + 1] === '/') { i = js.indexOf('\n', i); continue; }
      if (c === '(') depth++;
      if (c === ')' && --depth === 0) break;
    }
    out.push(text.replace(/\s+/g, ' ').trim());
  }
  return out;
}

test('2047: no panel before the world names a part of the machine', opts, () => {
  const js = readFileSync(file, 'utf8');
  // What only somebody who runs a server by hand can meet: the copy in git, with no engine beside it.
  const own = (t: string): boolean => /is not installed on this server/.test(t);
  const later = (t: string): boolean => /^The game engine crashed/.test(t); // in the middle of a game
  const all = [...panels(js, 'omwPreflightFail'), ...panels(js, 'fatalOverlay'), ...panels(js, 'lockerStop')].filter((t) => t.length > 20 && !own(t) && !later(t));
  assert.ok(all.length >= 25, `only ${all.length} panels found`);
  for (const t of all) assert.doesNotMatch(t.replace(/^[a-z0-9-]+ /, ''), CODE, t);
  for (const k of ['unsupported_browser', 'unsupported_memory64', 'unsupported_phone', 'no_providers_answer']) assert.doesNotMatch(STRINGS.en['page.door.' + k] ?? '', CODE, k);
});
