// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-976: two of the three UI faults the agent playtest's screenshots showed (s995 on 17eabffd),
// on the page's side: the "Enter chat · O social" reminder (OT3-763) hangs at the left edge from
// the bottom while the party frame hangs there from the top, so on a short window the reminder
// landed across the frame, between two members' rows; and a notice ("Party invitation sent.") in
// the feed was a bare semi-transparent line the game's nameplates read through, kept on screen
// for good. Executes the page's KEYHINT and NOTICELIFE blocks; the wiring is asserted on the
// source. (The nameplates' own de-overlap is nameplates.lua, in the Lua runner.)

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

type Frame = { top: number; bottom: number } | null;
type Place = { top?: number; hide?: boolean } | null;
type PlaceFn = (s: { frame: Frame; viewH: number; reserveB: number; hintH: number; gap?: number }) => Place;
function place(): PlaceFn {
  const m = /\/\*KEYHINT\*\/([\s\S]*?)\/\*END KEYHINT\*\//.exec(html);
  assert.ok(m, 'KEYHINT block present');
  return new Function(`${m[1]}; return omwKeyHintPlace;`)() as PlaceFn;
}
type GoneFn = (isNotice: boolean, at: unknown, now: number, open: boolean) => boolean;
function notice(): { gone: GoneFn; ms: number } {
  const m = /\/\*NOTICELIFE\*\/([\s\S]*?)\/\*END NOTICELIFE\*\//.exec(html);
  assert.ok(m, 'NOTICELIFE block present');
  return new Function(`${m[1]}; return { gone: omwNoticeGone, ms: OMW_NOTICE_MS };`)() as { gone: GoneFn; ms: number };
}

/** The reminder's box on screen for a placement: the stylesheet's (bottom: 10px + reserve) or the top given. */
function hintBox(p: Place, viewH: number, reserveB: number, hintH: number): { top: number; bottom: number } | null {
  if (p && p.hide) return null;
  if (p && typeof p.top === 'number') return { top: p.top, bottom: p.top + hintH };
  const bottom = viewH - 10 - reserveB;
  return { top: bottom - hintH, bottom };
}
const overlaps = (a: { top: number; bottom: number }, b: { top: number; bottom: number }) => a.top < b.bottom && b.top < a.bottom;

test('the playtest shot: the reminder no longer lands between the party members', opts, () => {
  const fn = place();
  // p1-lead-coast-coast.png: a 273 px tall window, the frame at top 96 down to ~240 (header, two
  // members with bars), the HUD reserve 84, the reminder ~24 px tall.
  const g = { frame: { top: 96, bottom: 240 }, viewH: 273, reserveB: 84, hintH: 24 };
  assert.ok(overlaps(hintBox(null, g.viewH, g.reserveB, g.hintH)!, g.frame), 'the old spot is across the frame (the bug)');
  const p = fn(g);
  const box = hintBox(p, g.viewH, g.reserveB, g.hintH);
  assert.ok(box, 'the reminder still shows');
  assert.ok(!overlaps(box!, g.frame), `clear of the frame: ${JSON.stringify(box)}`);
  assert.deepEqual(p, { top: 96 - 6 - 24 }, 'no room below the frame: just above it, as its header');
});

test('below the frame when that clears the HUD bars; unchanged when nothing is in the way', opts, () => {
  const fn = place();
  // A 560 px window: the frame (96..300) and the old spot (442..466) do not meet: unchanged.
  assert.equal(fn({ frame: { top: 96, bottom: 300 }, viewH: 560, reserveB: 84, hintH: 24 }), null);
  // No party (no frame), or a frame with no height: the stylesheet's spot.
  assert.equal(fn({ frame: null, viewH: 273, reserveB: 84, hintH: 24 }), null);
  assert.equal(fn({ frame: { top: 96, bottom: 96 }, viewH: 273, reserveB: 84, hintH: 24 }), null);
  // A long frame on a 480 px window (96..380) meets the old spot (362..386): there is room below
  // it above the bars (386 + 24 = 410 > 480 - 84 = 396) -> above it instead.
  const p1 = fn({ frame: { top: 96, bottom: 380 }, viewH: 480, reserveB: 84, hintH: 24 });
  assert.deepEqual(p1, { top: 66 });
  // A frame ending just over the old spot (386..410) with room below it above the bars (420): just below.
  const p2 = fn({ frame: { top: 96, bottom: 388 }, viewH: 480, reserveB: 60, hintH: 24 });
  assert.deepEqual(p2, { top: 394 });
  // No room anywhere (a frame from the top of the window to the bars): hidden, never across it.
  assert.deepEqual(fn({ frame: { top: 10, bottom: 260 }, viewH: 300, reserveB: 30, hintH: 24 }), { hide: true });
});

test('whatever the window and the frame, the reminder is never across the frame', opts, () => {
  const fn = place();
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 2000; i++) {
    const viewH = 200 + Math.floor(rnd() * 900), reserveB = 40 + Math.floor(rnd() * 120), hintH = 18 + Math.floor(rnd() * 20);
    const top = 40 + Math.floor(rnd() * 120), frame = { top, bottom: top + 20 + Math.floor(rnd() * 500) };
    const p = fn({ frame, viewH, reserveB, hintH });
    const box = hintBox(p, viewH, reserveB, hintH);
    if (!box) continue;
    assert.ok(!overlaps(box, frame), `case ${i}: ${JSON.stringify({ viewH, reserveB, hintH, frame, p })}`);
    if (p) assert.ok(box.top >= 0 && box.bottom <= viewH, `case ${i}: a moved reminder stays on screen`);
    if (p && typeof p.top === 'number' && p.top > frame.top) assert.ok(box.bottom <= viewH - reserveB, `case ${i}: below the frame only above the bars`);
  }
});

test('the page applies it from the poll, for its own frame and the engine\'s (hudPartyBox)', opts, () => {
  assert.match(html, /keyHintPlaceTick\(m, hl\.scale\); \/\/ OT3-976/, 'run after the HUD layout, with the GUI scale');
  const fnSrc = /function keyHintPlaceTick\(m, uiScale\)\{([\s\S]*?)\n  \}/.exec(html);
  assert.ok(fnSrc, 'keyHintPlaceTick present');
  const body = fnSrc[1] ?? '';
  assert.match(body, /classList\.contains\('omw-hud-party'\)/, 'the engine frame while it is on');
  assert.match(body, /m\.hudPartyBox/);
  assert.match(body, /getElementById\('omw-party'\)/, "else the page's own frame");
  assert.match(html, /#omw-keyhint\.off-frame\{ opacity:0; visibility:hidden; \}/);
  // The frame's own markup never carries the reminder: it is a sibling overlay.
  const party = /pf\.innerHTML = ([\s\S]*?)\.join\(''\);/.exec(html);
  assert.ok(party && !/keyhint|hint_chat|hint_social/.test(party[1] ?? ''));
});

test('a notice leaves the closed feed after OMW_NOTICE_MS; open, the feed shows it', opts, () => {
  const { gone, ms } = notice();
  assert.equal(ms, 10000);
  const t = 1_000_000;
  assert.equal(gone(true, t, t + 1000, false), false, 'a fresh notice shows');
  assert.equal(gone(true, String(t), t + ms - 1, false), false, 'the stamp is read from the attribute (a string)');
  assert.equal(gone(true, t, t + ms, false), true, 'then goes');
  assert.equal(gone(true, t, t + ms * 5, true), false, 'the open feed (Enter) shows every line');
  assert.equal(gone(true, 0, t, false), true, 'a restored or rebuilt line of no known age is old');
  assert.equal(gone(true, null, t, false), true);
  assert.equal(gone(false, 0, t + ms * 100, false), false, "player lines keep OT3-145's dimmed-never-gone");
  assert.equal(gone(true, t + 5000, t, false), true, 'a stamp from the future (clock moved) does not pin it');
});

test('a notice sits on a backing the plates do not read through, stamped on append, kept on rebuild', opts, () => {
  assert.match(html, /#omw-chat \.feed \.ln\.c-server\{[^}]*background:rgba\(10,8,5,\.62\)/);
  assert.match(html, /#omw-chat \.feed \.ln\.c-server\.gone\{ opacity:0; \}/);
  assert.match(html, /#omw-chat \.feed \.ln\.c-server\.shut\{ display:none; \}/);
  assert.match(html, /noticeStamp\(c, now\); \/\/ OT3-976/, 'appendFeed stamps the lines it adds');
  assert.match(html, /noticeStamp\(c, prev\[c\.textContent\]\)/, 'renderFeed keeps each notice\'s stamp');
  assert.match(html, /noticeSweep\(\); \/\/ OT3-976\n  \}, 1000\);/, 'swept with the idle check, once a second');
});
