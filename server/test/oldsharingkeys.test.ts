// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-51/OT3-113: journal, quest globals, factions and crime are per character, so the
// [sharing] journal/questVars/factions/crime switches are gone. An old config.toml still
// carrying them loads, keeps map, and the server says once that they are ignored.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config';
import { onLog } from '../src/log';
import { tmpDataDir } from './helpers';

test('old [sharing] journal/questVars/factions/crime keys load and are reported as ignored', () => {
  const dir = tmpDataDir();
  writeFileSync(join(dir, 'config.toml'),
    '[sharing]\njournal = true\nquestVars = true\nfactions = true\ncrime = true\nmap = false\n', 'utf8');
  const events: { event: string; keys?: unknown }[] = [];
  const off = onLog((e) => events.push(e as never));
  let cfg;
  try { cfg = loadConfig(dir); } finally { off(); }
  const sharing = cfg.sharing as unknown as Record<string, unknown>;
  for (const k of ['journal', 'questVars', 'factions', 'crime']) assert.equal(sharing[k], undefined, k);
  assert.equal(cfg.sharing.map, false, 'map is still read');
  const warns = events.filter((e) => e.event === 'config.ignored_sharing');
  assert.equal(warns.length, 1, 'warned once');
  assert.deepEqual(warns[0]!.keys, ['journal', 'questVars', 'factions', 'crime']);
});

test('a config without the old keys does not warn', () => {
  const dir = tmpDataDir();
  writeFileSync(join(dir, 'config.toml'), '[sharing]\nmap = true\n', 'utf8');
  const events: string[] = [];
  const off = onLog((e) => events.push(e.event));
  try { loadConfig(dir); } finally { off(); }
  assert.ok(!events.includes('config.ignored_sharing'));
});
