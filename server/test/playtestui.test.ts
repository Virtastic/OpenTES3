// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-976: one of the UI faults the agent playtest's screenshots showed (s995 on 17eabffd), on
// the page's side: a notice ("Party invitation sent.") in the feed was a bare semi-transparent
// line the game's nameplates read through, kept on screen for good. Executes the page's
// NOTICELIFE block; the wiring is asserted on the source. (The nameplates' own de-overlap is
// nameplates.lua, in the Lua runner. OT3-976's other page fix, keeping the corner key reminder
// off the party frame, went with the reminder itself: OT3-1033, keyhelppage.test.ts.)

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

type GoneFn = (isNotice: boolean, at: unknown, now: number, open: boolean) => boolean;
function notice(): { gone: GoneFn; ms: number } {
  const m = /\/\*NOTICELIFE\*\/([\s\S]*?)\/\*END NOTICELIFE\*\//.exec(html);
  assert.ok(m, 'NOTICELIFE block present');
  return new Function(`${m[1]}; return { gone: omwNoticeGone, ms: OMW_NOTICE_MS };`)() as { gone: GoneFn; ms: number };
}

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
  srcMatch(html, /#omw-chat \.feed \.ln\.c-server\{[^}]*background:rgba\(10,8,5,\.62\)/);
  srcMatch(html, /#omw-chat \.feed \.ln\.c-server\.gone\{ opacity:0; \}/);
  srcMatch(html, /#omw-chat \.feed \.ln\.c-server\.shut\{ display:none; \}/);
  srcMatch(html, /noticeStamp\(c, now\); \/\/ OT3-976/, 'appendFeed stamps the lines it adds');
  srcMatch(html, /noticeStamp\(c, prev\[c\.textContent\]\)/, 'renderFeed keeps each notice\'s stamp');
  srcMatch(html, /noticeSweep\(\); \/\/ OT3-976\n  \}, 1000\);/, 'swept with the idle check, once a second');
});
