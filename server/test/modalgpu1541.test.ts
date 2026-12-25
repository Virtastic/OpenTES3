// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1541: a tab whose session had ended (this character was opened in another tab, a kick) reloaded itself when the
// graphics card was lost, signed in again and took the character from the tab it is played in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { indexUrl } from './rendererboot';
import { walk } from './gpulostwalk';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };

test('finding 1541: a tab that stands on "your session has ended" stays there when the graphics card is lost', opts, async () => {
  for (const o of [{}, { webgpu: false }, { webgl: false }]) {
    const w = walk(o); await w.start(); await w.pass(200);
    w.ended();
    w.lose(); await w.pass(60);
    assert.equal(w.loads(), 1, JSON.stringify(o));
    assert.equal(w.inWorld(), false, 'nobody is left standing in the world');
  }
});

test('finding 1541: a tab that plays still comes back by itself', opts, async () => {
  const w = walk(); await w.start(); await w.pass(200);
  w.lose();
  assert.ok(await w.until('webgpu', 30) > 0);
});
