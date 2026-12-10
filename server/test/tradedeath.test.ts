// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 370: A DEATH ENDS A TRADE, AND A CORPSE TRADES WITH NOBODY. Only the downed
// machine ([rules] downed = true, off by default) ended an open trade (server.ts onDown) and
// refused new ones (Trades `downed`). With the default config a player killed mid-trade kept the
// trade open through the 60 s death wait (core/deathwait.ts): the friend could still change and
// accept it against a corpse, and a dead player could be asked and accept a new one. The wiring:
// a new death ends the trade ('downed': "one of you went down"), and the death wait counts as
// down for the trade checks.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';

const server = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');

test('a new death ends the dying player\'s open trade (downed off too)', () => {
  const at = server.indexOf('onPlayerDeath: (player) => {');
  const body = server.slice(at, server.indexOf('hooks.playerDeath(', at));
  srcMatch(body, /deathWait\.onDeathReport\(player\)[\s\S]*trades\.end\(player, 'downed'\)/);
});

test('the trade checks treat a player waiting out a death as down', () => {
  const at = server.indexOf('const trades = new Trades({');
  const deps = server.slice(at, at + 4000);
  srcMatch(deps, /downed: \(id\) => \(downed\?\.isDowned\(id\) \?\? false\) \|\| deathWait\.isWaiting\(id\)/);
});
