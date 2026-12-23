// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1940 to 1945: the page's own windows over the game on small and scaled screens (1366x768 at 125 and
// 150 %, 1280x720) and by keyboard. The sizes were measured in Chromium; here the rules and the key blocks are held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (f: string) => { const u = new URL('../../play/' + f, import.meta.url); return existsSync(u) ? readFileSync(u, 'utf8') : ''; };
const html = read('index.html');
const opts = html === '' ? { skip: 'play/ is not part of the server image' } : {};
/** Every declaration the page's own style gives `selector`, the last one of a property counts. */
function css(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[}\n])([^{}\n@]*)\{([^{}]*)\}/g)) {
    if (!m[1]!.split(',').some((s) => s.trim() === selector)) continue;
    for (const d of m[2]!.split(/;(?![^(]*\))/)) { const i = d.indexOf(':'); if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim(); }
  }
  return out;
}
const block = (name: string) => { const m = new RegExp(`/\\*${name}\\*/([\\s\\S]*?)/\\*END ${name}\\*/`).exec(html); assert.ok(m, `the ${name} block`); return m[1]!; };

test('1940: the open chat stays on the screen, and its channel tabs take a second line', opts, () => {
  assert.match(css('#omw-chat.active')['max-height'] ?? '', /^calc\(100vh - .*--omw-hud-reserve-b/, 'no higher than what is above the HUD');
  assert.equal(css('#omw-chat.active .feed')['min-height'], '0', 'the feed gives way');
  assert.equal(css('#omw-chat .bar')['flex'], 'none', 'the tabs, the field and the x do not');
  assert.equal(css('#omw-chat .chans')['flex-wrap'], 'wrap');
});
