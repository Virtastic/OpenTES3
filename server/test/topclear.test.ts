// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-996: the page's "Mouse released" banner sat at top:40px, over the engine's compass strip
// (partyui.lua, top centre since OT3-296; a row taller per stacked mark since OT3-980). The page's
// top-centre notes now start at --omw-top-clear, which omwTopClear works out from the strip's box
// (hudCompassBox, GUI units) and the GUI scale. Executes omwTopClear against the strip partyui.lua
// would draw, at every scale omwHudLayout allows.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const puUrl = new URL('../../openmw/files/data/scripts/mp/partyui.lua', import.meta.url);
const plUrl = new URL('../../openmw/files/data/scripts/mp/player.lua', import.meta.url);
const have = existsSync(indexUrl) && existsSync(puUrl) && existsSync(plUrl);
const opts = have ? {} : { skip: 'play/ and openmw/ are not part of the server image' };
const html = have ? readFileSync(indexUrl, 'utf8') : '';
const pu = have ? readFileSync(puUrl, 'utf8') : '';
const pl = have ? readFileSync(plUrl, 'utf8') : '';

type Box = { x?: number; y: number; w?: number; h: number };
function topClear(): (s: { box: unknown; scale: unknown }) => number {
  const m = /\/\*TOPCLEAR\*\/([\s\S]*?)\/\*END TOPCLEAR\*\//.exec(html);
  assert.ok(m, 'TOPCLEAR block present');
  return new Function(`${m[1]}; return omwTopClear;`)() as (s: { box: unknown; scale: unknown }) => number;
}
// The strip's geometry, read from partyui.lua (GUI units).
function strip(): { top: number; h: number; row: number } {
  const a = /M\.C_W, M\.C_H, M\.C_TOP = (\d+), (\d+), (\d+)/.exec(pu);
  const b = /M\.C_ROW, M\.C_EM, M\.C_GAP = (\d+),/.exec(pu);
  assert.ok(a && b, 'compass constants found');
  return { top: Number(a[3]), h: Number(a[2]), row: Number(b[1]) };
}
// partyui.compassBox for a strip of n rows.
function box(n: number): Box {
  const g = strip();
  return { x: -130, y: g.top, w: 260, h: g.h + (n - 1) * g.row };
}
// The hint's top as the page declares it, with --omw-top-clear resolved (no safe-area inset).
function hintTop(clear: number): number {
  const m = /hint\.style\.cssText = 'position:fixed;left:50%;top:([^;]+);/.exec(html);
  assert.ok(m, 'hint style found');
  const decl = m[1]!;
  if (/^\d+px$/.test(decl)) return parseFloat(decl); // the old fixed slot
  srcMatch(decl, /var\(--omw-top-clear, 40px\)/, 'the hint starts at --omw-top-clear');
  return Math.max(clear, 12);
}

test('top clear: every top-centre note starts below the compass strip, at every scale and row count', opts, () => {
  const f = topClear();
  for (const scale of [0.5, 1, 1.25, 1.5, 2, 3, 4]) {
    for (const rows of [1, 2, 3, 6]) {
      const b = box(rows);
      const bottom = (b.y + b.h) * scale;
      const clear = f({ box: JSON.stringify(b), scale });
      assert.ok(clear >= bottom + 4, `scale ${scale}, ${rows} rows: notes at ${clear}px, strip ends at ${bottom}px`);
      assert.ok(hintTop(clear) >= bottom + 4, `the hint itself clears the strip (scale ${scale}, ${rows} rows)`);
      assert.ok(clear <= Math.max(40, bottom + 16), 'and hangs right under it, not halfway down the screen');
    }
  }
  // The playtest shot's case: one row at scale 2 ends at 60px, under the old top:40px banner.
  assert.ok(f({ box: JSON.stringify(box(1)), scale: 2 }) > 60);
});

test('top clear: no strip (hidden, no party, no mirror) keeps the old 40px slot', opts, () => {
  const f = topClear();
  assert.equal(f({ box: '', scale: 2 }), 40);
  assert.equal(f({ box: undefined, scale: 1 }), 40);
  assert.equal(f({ box: '{not json', scale: 1 }), 40);
  assert.equal(f({ box: JSON.stringify({ y: 8, h: 0 }), scale: 1 }), 40);
  assert.equal(f({ box: JSON.stringify(box(1)), scale: 0.5 }), 40, 'a small strip never pulls the notes up');
  assert.equal(f({ box: JSON.stringify(box(1)), scale: 'x' }), Math.max(40, Math.ceil(strip().top + strip().h + 8)), 'unknown scale: 1');
});

test('top clear: the poll sets it from the engine strip, and the hint, the pad note and the story toast use it', opts, () => {
  srcMatch(html, /rootVar\('--omw-top-clear', omwTopClear\(\{ box: compassBox\(m\.hudCompassBox \|\| null\), scale: hl\.scale \}\) \+ 'px'\)/);
  srcMatch(html, /hint\.style\.cssText = 'position:fixed;left:50%;top:max\(var\(--omw-top-clear, 40px\), calc\(env\(safe-area-inset-top, 0px\) \+ 12px\)\);'/);
  srcMatch(html, /n\.style\.top = 'calc\(var\(--omw-top-clear, 40px\) \+ 44px\)'/, 'the controller note, under the hint');
  srcMatch(html, /#omw-pw-toast\{ position:fixed; left:50%; top:var\(--omw-top-clear, 40px\);/, 'the party story toast');
  srcNoMatch(html, /hint\.style\.cssText = 'position:fixed;left:50%;top:40px/);
  // The engine side: partyui.compassBox is the drawn strip's box, and player.lua mirrors it.
  srcMatch(pu, /function M\.compassBox\(marks\)\n\s*return \{ x = -M\.C_W \/ 2, y = M\.C_TOP, w = M\.C_W, h = M\.compassH\(marks\) \}/);
  srcMatch(pu, /local h = M\.compassH\(marks\)/, 'the drawn strip uses the same height');
  srcMatch(pl, /mp\.set\('hudCompassBox', json\.encode\(partyui\.compassBox\(marks\)\)\)/);
  srcMatch(pl, /mp\.set\('hudCompassDrawn', '\[\]'\); mp\.set\('hudCompassBox', ''\)/, 'cleared when the strip hides');
});
