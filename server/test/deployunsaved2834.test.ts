// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2834: what the running game could not save is only in its memory, and an update stops the game. So deploy/deploy-compose.sh
// asks before it ships anything and again just before the stop (deploy/lib/unsaved-host.sh), and goes on only when told to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { FakeHost, NEW, OLD, both, skipNoDeploy as skip } from './fakehost';

const run = (env: Record<string, string>, args: string[] = []) => { const h = new FakeHost(); return { h, r: h.deploy(args, env) }; };

test('finding 2834: play that could not be saved: refused before anything is shipped, and again just before the stop', skip, () => {
  const first = run({ FAKE_SAVES: 'bad' });
  assert.equal(first.r.status, 1, first.r.out); assert.deepEqual(first.h.serves(), both(OLD));
  srcMatch(first.r.out, /FAILED: the running game holds play it could not save \(1 failed saves in the last three minutes, the last at 20:00:44 UTC\): leave it running, make room .* and start this again [\s\S]*Nothing was changed/);
  srcNoMatch(first.r.calls, / stop | load/); srcNoMatch(first.r.out, /Nerevar/);
  const second = run({ FAKE_SAVES: 'ok bad' });
  assert.equal(second.r.status, 1, second.r.out); assert.deepEqual(second.h.serves(), both(OLD)); assert.deepEqual(second.h.tagged('prod'), both(OLD));
  srcMatch(second.r.out, /2\/8 ship[\s\S]*play it could not save[\s\S]*Nothing was stopped, the live game runs on/); srcNoMatch(second.r.calls, / stop -t/);
});

test('finding 2834: --lose-unsaved goes on and says so; the way back does not even ask, nor for room on the disk', skip, () => {
  const { h, r } = run({ FAKE_SAVES: 'bad' }, ['--lose-unsaved']);
  assert.equal(r.status, 0, r.out); assert.deepEqual(h.serves(), both(NEW)); assert.equal(r.out.match(/--lose-unsaved: the deploy goes on/g)?.length, 2);
  const back = h.deploy(['--rollback', OLD], { FAKE_SAVES: 'bad' });
  assert.equal(back.status, 0, back.out); assert.deepEqual(h.serves(), both(OLD)); srcNoMatch(back.calls, /--since 3m|data_kb|df -/);
});

test('finding 2834: a log that says nothing is not a good one; a chat that quotes such a line is none', skip, () => {
  const dumb = run({ FAKE_SAVES: 'dumb' });
  assert.equal(dumb.r.status, 1, dumb.r.out); srcMatch(dumb.r.out, /nobody could say whether the running game has saved everything \(the game has written no line/);
  assert.equal(run({}).r.status, 0);
});

test('finding 2834: the dry run says it too: each of the six events, none of them, and a log nobody can read', skip, () => {
  const dry = (says: string) => run({ FAKE_SAVES: says }, ['--dry-run']).r;
  for (const e of ['players.flush_failed', 'players.batch_with_failed', 'world.cell_flush_failed', 'world.global_flush_failed', 'world.kill_write_failed', 'accounts.flush_failed']) {
    const r = dry(e); assert.equal(r.status, 1, `${e}\n${r.out.slice(-1500)}`); srcMatch(r.out, /play it could not save \(1 failed saves/, e);
  }
  const none = dry('ok'); assert.equal(none.status, 0, none.out.slice(-1500)); srcMatch(none.out, /unsaved play    none/);
  const gone = dry('gone'); assert.equal(gone.status, 1, gone.out.slice(-1500)); srcMatch(gone.out, /docker cannot read the log of the game\): leave it running, look yourself/);
});

test('finding 2834: a build that counts for itself (OT3-3767) is believed, also when the log still has the failure', skip, () => {
  const said = (characters: number, places: number) => JSON.stringify({ unsaved: { characters, places } });
  const no = run({ FAKE_UNSAVED: said(2, 1) }); assert.equal(no.r.status, 1, no.r.out); srcMatch(no.r.out, /2 characters and 1 places/);
  const over = run({ FAKE_UNSAVED: said(0, 0), FAKE_SAVES: 'bad' }); assert.equal(over.r.status, 0, over.r.out);
});

test('finding 2834: the script knows every failed save the night watch knows', skip, () => {
  const list = (f: string) => /^FAILED='(.*)'$/m.exec(readFileSync(join(import.meta.dirname, '..', '..', 'deploy', f), 'utf8'))![1]!.replace('(slot_)?', '');
  assert.equal(list('lib/unsaved-host.sh'), list('ops/night-watch.sh'));
});
