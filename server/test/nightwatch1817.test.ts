// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1817: the world says once a minute in the log how fast it runs, and deploy/ops/night-watch.sh shows that, the
// free disk and the failed saves with the value at which to act. Stand-ins for docker and df.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { minuteLine, startMinuteLine } from '../src/core/minuteline';
import { onLog } from '../src/log';
import { tmpDir } from './tmpdirs';

const SCRIPT = fileURLToPath(new URL('../../deploy/ops/night-watch.sh', import.meta.url));
const skip = existsSync(SCRIPT) ? false : 'deploy/ is not here (the peer image)';

test('finding 1817: the slowest simulator counts; with nothing to simulate there is no speed', () => {
  assert.deepEqual(minuteLine({ players: 143, waiting: 2, simReal: [1, 0.874, 0.99] }, 31.4), { players: 143, waiting: 2, simReal: 0.87, loopP99Ms: 31 });
  assert.deepEqual(minuteLine({ players: 0, waiting: 0, simReal: [] }, 0), { players: 0, waiting: 0, loopP99Ms: 0 });
});

test('finding 1817: the line comes at every interval, until it is stopped', async () => {
  const got: unknown[] = [], off = onLog((e) => { if (e.event === 'world.minute') got.push(e); });
  const stop = startMinuteLine(() => ({ players: 1, waiting: 0, simReal: [1] }), 20);
  await new Promise((r) => setTimeout(r, 200)); stop(); const n = got.length;
  await new Promise((r) => setTimeout(r, 100)); off();
  assert.ok(n >= 2, String(n)); assert.equal(got.length, n);
});

/** `looks`: what the server logged before each look. */
function watch(looks: string[][], freeMb: number[], every = '0', dead = false, backupMin?: number): string[] {
  const root = tmpDir('nightwatch-'), bin = join(root, 'bin'); mkdirSync(bin);
  looks.forEach((l, i) => writeFileSync(join(root, `log${i}`), l.map((x) => x + '\n').join('')));
  freeMb.forEach((f, i) => writeFileSync(join(root, `df${i}`), `Filesystem 1M Used Available Use% Mounted\n/dev/x 1 1 ${f} 1% /\n`));
  const next = (k: string): string => `n=$(cat "${root}/${k}.n" 2>/dev/null || echo 0); echo $((n + 1)) > "${root}/${k}.n"; `;
  writeFileSync(join(bin, 'docker'), `#!/bin/sh\necho "$@" >> "${root}/asked"\n${dead ? 'echo "Error response from daemon: is not running" >&2; exit 1' : `${next('log')}cat "${root}/log$n"`}\n`);
  writeFileSync(join(bin, 'df'), `#!/bin/sh\n${next('df')}cat "${root}/df$n"\n`); writeFileSync(join(bin, 'sleep'), '#!/bin/sh\n');
  for (const f of ['docker', 'df', 'sleep']) chmodSync(join(bin, f), 0o755);
  if (backupMin !== undefined) { const at = Date.now() / 1000 - backupMin * 60, f = join(root, 'backup-status.json'); writeFileSync(f, '{}'); utimesSync(f, at, at); writeFileSync(join(root, 'cron'), ''); }
  const r = spawnSync('bash', ['-s'], { input: `exec bash ${SCRIPT}`, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env['PATH']}`, RUNS: String(freeMb.length), EVERY: every, DATA: root, CRON: join(root, 'cron') } });
  assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr, '');
  return r.stdout.trim().split('\n').slice(1);
}
const minute = (s: number | undefined, n = 143): string => `{"ts":"x","level":"info","event":"world.minute","players":${n},"waiting":2,${s === undefined ? '' : `"simReal":${s},`}"loopP99Ms":31}`;
const failed = '{"level":"error","event":"players.flush_failed","players":["Nerevar"],"error":"Error: database or disk is full"}';
const chat = '{"event":"chat.line","player":"Nerevar","ip":"10.1.2.3","text":"\\"event\\":\\"fine"}';

test('finding 1817: a good minute, a slow one, a full disk, failed saves', { skip }, () => {
  const out = watch([[chat, minute(1), minute(0.97)], [minute(0.85)], [minute(0.6)], [failed, minute(1), failed], [minute(undefined, 0)]], [14541, 4000, 9000, 9000, 2000]);
  assert.match(out[0]!, /speed 0\.97 \(0\.90\)  disk  14\.2 GB free \(3\)  failed saves 0 \(0\)  \| 143 players, 2 waiting, loop 31 ms, backup \? min ago \| ok$/);
  assert.match(out[1]!, /look again: speed disk$/);
  assert.match(out[2]!, /ACT: the world is slow: \/live maxPlayers <heads now>;$/);
  assert.match(out[3]!, /failed saves 2 .*ACT: saves fail: do NOT restart, read why;$/);
  assert.match(out[4]!, /speed - .*failed saves 2 .*\| 0 players.*ACT: make room on the disk; saves fail/, 'the failures of the hour stay');
  assert.doesNotMatch(out.join('\n'), /Nerevar|10\.1/);
});

test('finding 1817: five slow minutes are one to act on; an hour later the failed saves are forgotten; silence is shown', { skip }, () => {
  const slow = watch(Array.from({ length: 6 }, (_, i) => [minute(i === 5 ? 0.95 : 0.8)]), Array(6).fill(9000), '60');
  assert.deepEqual(slow.map((l) => (l.includes('ACT') ? 'act' : l.endsWith('ok') ? 'ok' : 'look')), ['look', 'look', 'look', 'look', 'act', 'ok']);
  const hour = watch([[failed, minute(1)], ...Array.from({ length: 61 }, () => [minute(1)])], Array(62).fill(9000), '60');
  assert.match(hour[59]!, /failed saves 1 /); assert.match(hour[60]!, /failed saves 0 .*ok$/);
  const quiet = watch([[minute(1)], [chat], [], []], Array(4).fill(9000), '60');
  assert.match(quiet[2]!, /speed 1 /); assert.match(quiet[3]!, /speed \? .*\| \? players/);
});

test('finding 1817: a container that is not running is something to act on', { skip }, () => {
  assert.match(watch([], [9000], '60', true)[0]!, /speed \? .*ACT: docker does not answer for opentes3-mp: is it running\?;$/);
});

test('finding 1817: an hourly backup that has stopped is something to act on', { skip }, () => {
  assert.match(watch([[minute(1)]], [9000], '60', false, 59)[0]!, /backup 59 min ago \| ok$/);
  assert.match(watch([[minute(1)]], [9000], '60', false, 121)[0]!, /backup 121 min ago \| ACT: the hourly backup does not run: see 1\.1;$/);
});
