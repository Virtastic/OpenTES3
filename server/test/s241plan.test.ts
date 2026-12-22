// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s241's last step is "an accepted invite brings the newcomer to the friend". On the prison ship the server
// refuses every invite (social.ts summonBlocked: isChargenCell), and until 2026-12-22 both players of s241 stood
// there, on the spot a new game starts at: 0 u apart, "landed beside the friend", nobody moved. So: both leave
// the ship, the friend goes indoors, and the newcomer must arrive in that room.
// Skips when the wasm-build tree is absent (the peer image's server/-only copy).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isChargenCell } from '../src/core/movement';

const FILE = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's241-new-player-to-friend.mjs');

test('s241: the two stand apart, off the prison ship, before the invite that must join them', { skip: existsSync(FILE) ? false : 'wasm-build/ is not in this build context' }, () => {
  assert.ok(isChargenCell('imperial prison ship') && !isChargenCell('seyda neen, census and excise warehouse'));
  const src = readFileSync(FILE, 'utf8');
  const steps = ['await leaveShip(ctx, c)', "'gvar:chargenstate:-1'", "friend.cmd('door:enter')", 'social:InviteSend:', 'social:InviteAccept:', 'JSON.stringify(room)}`, 60_000', 'd < 600'];
  const at = steps.map((s) => src.indexOf(s));
  steps.forEach((s, i) => assert.ok(at[i]! >= 0 && (i === 0 || at[i]! > at[i - 1]!), `step ${i + 1} is missing or out of order: ${s}`));
});
