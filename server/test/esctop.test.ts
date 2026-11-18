// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-775: Escape closes the page overlay opened LAST (play/index.html omwEscTop). Social opened
// over the first-join tour took an Escape that closed the tour underneath (s871, s873), leaving
// Social up and the player busy. Executes the block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
type Open = Partial<Record<'tour' | 'keys' | 'chat' | 'social', boolean>>;
function escTop(): (stack: string[], open: Open) => string | null {
  const m = /\/\*ESCTOP\*\/([\s\S]*?)\/\*END ESCTOP\*\//.exec(html);
  assert.ok(m, 'ESCTOP block present');
  return new Function(`${m[1]}; return omwEscTop;`)() as (stack: string[], open: Open) => string | null;
}

test('Social opened over the tour: Escape closes Social first, then the tour', opts, () => {
  const top = escTop();
  assert.equal(top(['tour', 'social'], { tour: true, social: true }), 'social');
  assert.equal(top(['tour'], { tour: true }), 'tour');
});

test('the tour opened from Social (Keys -> tour) closes before Social; stale entries are skipped', opts, () => {
  const top = escTop();
  assert.equal(top(['social', 'tour'], { tour: true, social: true }), 'tour');
  assert.equal(top(['social', 'keys', 'chat'], { social: true, keys: false, chat: false }), 'social', 'closed overlays left in the stack are ignored');
  assert.equal(top([], {}), null);
});

test('nothing recorded: the old fixed order (tour, keys, chat, social)', opts, () => {
  const top = escTop();
  assert.equal(top([], { social: true, chat: true }), 'chat');
  assert.equal(top([], { social: true, tour: true }), 'tour');
});

test('the Escape handler asks omwEscTop, and each overlay records its open and close', opts, () => {
  assert.ok(html.includes('var escTop = omwEscTop(escStack,'), 'the handler uses it');
  for (const n of ['tour', 'keys', 'chat', 'social']) {
    assert.ok(html.includes(`escPush('${n}')`) && html.includes(`escDrop('${n}')`), `${n} is recorded`);
  }
});
