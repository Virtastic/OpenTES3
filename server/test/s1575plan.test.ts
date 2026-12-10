// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 291: s1575 failed both tries in proof 13b because the seven siege wolves killed
// the toughened avatars (player.death A and B, respawn at -2,-9) before the checks ran: try 1 before
// the late joiner, try 2 while A was still looking for the wolves. Vanilla's player would fight or
// flee; the bots stand still. Pinned: each avatar is kept topped up (keepFull) from the moment it
// steps out, A's top-up pauses only for the claw window, no death is allowed before a verdict, and
// the late joiner C is toughened and kept full too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios', 's1575-skaal-werewolf-is-wolf-on-peer.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';

test('s1575: the avatars outlive the siege wolves while the checks run', { skip }, () => {
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /import \{[^}]*keepFull[^}]*\} from '\.\/_bm2\.mjs'/);
  srcMatch(s, /maxHp\[a\.name\] = await toughen\(ctx, a, 8\)/);
  srcMatch(s, /maxHp\[b\.name\] = await toughen\(ctx, b, 8\)/);
  srcMatch(s, /maxHp\[c\.name\] = await toughen\(ctx, c, 8\)/);
  const keepA = s.indexOf('keepFull(ctx, a)'), outA = s.indexOf('await goOut(ctx, a,');
  assert.ok(keepA > 0 && keepA < outA, 'A is kept full before it steps out among the wolves');
  assert.ok(s.indexOf('keepFull(ctx, b)') < s.indexOf('await goOut(ctx, b,'), 'B too');
  assert.ok(s.indexOf('keepFull(ctx, c)') < s.indexOf('await goOut(ctx, c,'), 'C too');
  const stopA = s.indexOf('await stopA()'), claw = s.indexOf('const h0 = peerHits().length');
  assert.ok(stopA > 0 && stopA < claw, "A's top-up stops only for the claw window");
  assert.ok(s.lastIndexOf("noDeath(ctx, a.name") > claw, 'a death of A before the claw verdict fails by name');
  assert.ok(s.indexOf("noDeath(ctx, b.name") > 0 && s.indexOf("noDeath(ctx, b.name") < s.indexOf("launchClient('ww-c'"), 'and of B before C joins');
});
