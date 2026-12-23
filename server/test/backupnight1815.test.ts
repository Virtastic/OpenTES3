// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1815: what root restores belongs to the owner of the data dir, whom the server runs as. Finding 1816: a backup
// that did not finish leaves nothing that counts as an archive, and what it left goes at a later one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chownSync, chmodSync, existsSync, mkdirSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const tool = (args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, args, { cwd: join(import.meta.dirname, '..'), encoding: 'utf8', env: { ...process.env, ...env } });
function seed(): { base: string; data: string; out: string } {
  const base = tmpDir('bknight-'), data = join(base, 'data'), out = join(data, 'backups');
  mkdirSync(join(data, 'worlds', 'w'), { recursive: true }); mkdirSync(out);
  for (const f of ['players.db', 'worlds/w/world.db']) { const db = new DatabaseSync(join(data, f)); db.exec('CREATE TABLE t (v); INSERT INTO t VALUES (1)'); db.close(); }
  return { base, data, out };
}
const backup = (data: string, env?: Record<string, string>) => tool(['tools/backup-sqlite.mjs', '--data', data, '--keep', '12'], env);

test('finding 1815: a restore made by root is the server\'s to open', { skip: process.getuid?.() !== 0 && 'needs root, as docker run has it' }, () => {
  const { data, out } = seed();
  assert.equal(backup(data).status, 0);
  for (const d of [data, out]) chownSync(d, 1001, 1001);
  const r = tool(['tools/restore-sqlite.mjs', '--archive', join(out, readdirSync(out)[0]!), '--data', data, '--apply']);
  assert.equal(r.status, 0, r.stderr);
  for (const f of ['players.db', 'worlds', 'worlds/w', 'worlds/w/world.db']) assert.equal(statSync(join(data, f)).uid, 1001, f);
});

test('finding 1816: half an archive never has the name of a whole one', () => {
  const { base, data, out } = seed(), bin = join(base, 'bin');
  mkdirSync(bin); writeFileSync(join(bin, 'tar'), '#!/bin/sh\nprintf half > "$2"\nls > "$SEEN"\nexit 1\n'); chmodSync(join(bin, 'tar'), 0o755);
  const r = backup(data, { PATH: `${bin}:${process.env.PATH}`, SEEN: join(base, 'seen') });
  assert.notEqual(r.status, 0);
  assert.ok(existsSync(join(base, 'seen')));
  assert.doesNotMatch(spawnSync('cat', [join(base, 'seen')], { encoding: 'utf8' }).stdout, /[.]tar[.]gz$/m, 'not while it is being written either');
  assert.deepEqual(readdirSync(out), []);
  assert.ok(!existsSync(join(data, 'backup-status.json')));
});

test('finding 1816: what a killed backup left is removed two hours later, a running one\'s is not', () => {
  const { data, out } = seed(), at = Date.now() / 1000 - 3 * 3600;
  const old = 'snap-2026-12-25T01-37-00-000Z', now = 'snap-2026-12-25T04-37-00-000Z', part = 'sqlite-2026-12-25T01-37-00-000Z.tar.gz.part';
  for (const d of [old, now, 'pre-release']) { mkdirSync(join(out, d)); writeFileSync(join(out, d, 'players.db'), 'x'); }
  writeFileSync(join(out, part), 'x');
  for (const f of [old, part, 'pre-release']) utimesSync(join(out, f), at, at);
  assert.equal(backup(data).status, 0);
  const left = readdirSync(out);
  assert.ok(!left.includes(old) && !left.includes(part), left.join());
  assert.ok(left.includes(now) && left.includes('pre-release'), left.join());
});
