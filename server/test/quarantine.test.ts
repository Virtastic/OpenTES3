// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-497: a quarantine is stored with an expiry, outlives a restart, and staff can list and lift it.
import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Moderation, QUARANTINE_TTL_MS } from '../src/core/moderation';
import { AdminAudit } from '../src/core/admin-audit';
import { Admin } from '../src/core/admin';
import type { Player } from '../src/core/players';
import { stateRefusalTell } from '../src/core/playerstate';

const cfg = { chatLog: false, retentionDays: 14, contextLines: 3 };

test('an anomaly of a quarantine kind quarantines; others do not; it survives a restart and expires', () => {
  const dir = tmpDir('quar-');
  const mod = new Moderation(dir, cfg);
  mod.setQuarantinePolicy(['level_jump']);
  mod.noteAnomaly('honest', 'move');
  assert.equal(mod.isQuarantined('honest'), false, 'a movement anomaly must not quarantine');
  mod.noteAnomaly('cheat', 'level_jump');
  assert.equal(mod.isQuarantined('cheat'), true);
  const row = mod.quarantine.get('cheat')!;
  assert.ok(Math.abs(row.untilMs - (row.sinceMs + QUARANTINE_TTL_MS)) < 1000, 'a day by default');

  const again = new Moderation(dir, cfg); // a restart: in-memory tallies are gone, the hold is not
  assert.deepEqual(again.anomaliesFor('cheat'), {});
  assert.equal(again.isQuarantined('cheat'), true, 'the quarantine must outlive a restart');
  assert.equal(again.isQuarantined('cheat', row.untilMs + 1), false, 'and lift itself at its expiry');
  assert.deepEqual(again.quarantine.list(), [], 'an expired row is gone');
});

test('/quarantine lists and lifts; /flags clear lifts too', async () => {
  const dir = tmpDir('quar-adm-');
  const moderation = new Moderation(dir, cfg);
  moderation.setQuarantinePolicy(['level_jump']);
  moderation.noteAnomaly('cheat', 'level_jump');
  moderation.noteAnomaly('other', 'level_jump');
  const told: unknown[] = [];
  const online = { id: 3, name: 'Cheat', accountKey: 'cheat', charId: 'c1', rank: 0, peer: { sendEvent: (_n: string, v: unknown) => told.push(v) } } as unknown as Player;
  const accounts = {
    keyForUsername: (n: string) => n.toLowerCase(),
    get: async (k: string) => (k === 'cheat' || k === 'other' ? { name: k === 'cheat' ? 'Cheat' : 'Other', rank: 0 } : undefined),
  };
  const roster = { findByName: () => undefined, activeForAccount: (k: string) => (k === 'cheat' ? online : undefined) };
  const admin = new Admin({ audit: new AdminAudit(dir), allow: () => true, motd: () => '', setMotd: () => {}, moderation, accounts, roster } as never);
  const staff = { id: 9, name: 'Mod', accountKey: 'mod', rank: 1 } as Player;

  const list = String(await admin.exec(staff, 'quarantine', []));
  srcMatch(list, /2 quarantined/);
  srcMatch(list, /cheat \(level_jump\)/);
  srcMatch(String(await admin.exec(staff, 'quarantine', ['lift', 'Cheat'])), /Lifted the quarantine of Cheat/);
  assert.equal(moderation.isQuarantined('cheat'), false);
  assert.equal(told.length, 1, 'the player online is told');
  srcMatch(String(await admin.exec(staff, 'quarantine', ['lift', 'Cheat'])), /not quarantined/);

  srcMatch(String(await admin.exec(staff, 'flags', ['Other'])), /QUARANTINED \(level_jump\)/);
  srcMatch(String(await admin.exec(staff, 'flags', ['Other', 'clear'])), /lifted the quarantine/);
  assert.equal(moderation.isQuarantined('other'), false);
  srcMatch(String(await admin.exec(staff, 'quarantine', ['list'])), /No account is quarantined/);
});

test('StateRefused reasons a player can act on have a sentence; a malformed body does not', () => {
  srcMatch(stateRefusalTell('PlayerSkills', 'raise_rate')!.text, /your skills/);
  srcMatch(stateRefusalTell('PlayerInventory', 'too_many_items')!.text, /inventory/);
  assert.equal(stateRefusalTell('PlayerSkills', 'shape'), undefined);
});
