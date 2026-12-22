// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245: deploy/ops/save-logs.sh, against a stand-in journalctl that keeps its place in the cursor file as the real one does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDataDir } from './helpers';

const SCRIPT = fileURLToPath(new URL('../../deploy/ops/save-logs.sh', import.meta.url));
const skip = existsSync(SCRIPT) ? false : 'deploy/ is not here (the peer image)';

function rig() {
  const root = tmpDataDir(), bin = join(root, 'bin'), out = join(root, 'logs');
  mkdirSync(bin);
  writeFileSync(join(bin, 'journalctl'), `#!/usr/bin/env bash
for a in "$@"; do case $a in CONTAINER_NAME=*) c=\${a#*=};; --cursor-file=*) f=\${a#*=};; esac; done
from=0; [ ! -f "$f" ] || from=$(cat "$f")
tail -n +$((from + 1)) "${root}/$c.journal"
wc -l < "${root}/$c.journal" > "$f"
[ ! -f "${root}/broken" ]
`);
  chmodSync(join(bin, 'journalctl'), 0o755);
  const say = (c: string, ...lines: string[]) => writeFileSync(join(root, `${c}.journal`), lines.map((l) => l + '\n').join(''), { flag: 'a' });
  say('opentes3-mp'); say('opentes3');
  const run = (env: Record<string, string> = {}) => spawnSync('bash', [SCRIPT, out], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env['PATH']}`, MIN_FREE_MB: '0', ...env } });
  const files = () => (existsSync(out) ? readdirSync(out).filter((f) => !f.startsWith('.')).sort() : []);
  const text = (c: string) => files().filter((f) => f.startsWith(`${c}-2`)).map((f) => gunzipSync(readFileSync(join(out, f))).toString()).join('');
  /** The next run is in another hour: the names carry the time. */
  const age = (days: number) => { for (const f of files()) { const t = Date.now() / 1000 - days * 86_400; utimesSync(join(out, f), t, t); } };
  return { root, out, say, run, files, text, age };
}
const second = () => new Promise((r) => setTimeout(r, 1100));

test('save-logs: every line once, over many runs; no empty files; nobody else can read them', { skip }, async () => {
  const x = rig();
  x.say('opentes3-mp', 'one', 'two');
  assert.equal(x.run().status, 0);
  await second();
  assert.equal(x.run().status, 0);
  assert.equal(x.files().length, 1, 'nothing new, no file');
  x.say('opentes3-mp', 'three'); x.say('opentes3', 'a page');
  await second();
  assert.equal(x.run().status, 0);
  assert.equal(x.text('opentes3-mp'), 'one\ntwo\nthree\n');
  assert.equal(x.text('opentes3'), 'a page\n');
  assert.equal(statSync(x.out).mode & 0o777, 0o700);
  for (const f of x.files()) assert.equal(statSync(join(x.out, f)).mode & 0o777, 0o600, f);
});

test('save-logs: a run that failed, or found the disk nearly full, loses nothing', { skip }, async () => {
  const x = rig();
  x.say('opentes3-mp', 'one');
  writeFileSync(join(x.root, 'broken'), '');
  assert.equal(x.run().status, 1);
  assert.deepEqual(x.files(), []);
  spawnSync('rm', [join(x.root, 'broken')]);
  const full = x.run({ MIN_FREE_MB: '999999999' });
  assert.equal(full.status, 1);
  assert.match(full.stderr, /free, nothing saved/);
  assert.equal(x.run().status, 0);
  assert.equal(x.text('opentes3-mp'), 'one\n');
});

test('save-logs: old files go after KEEP_DAYS, and the oldest when they are too many', { skip }, async () => {
  const x = rig();
  x.say('opentes3-mp', 'one'); x.run(); x.age(20);
  x.run({ KEEP_DAYS: '14' });
  assert.deepEqual(x.files(), []);
  for (const [name, days] of [['opentes3-mp-2026a.log.gz', 3], ['opentes3-mp-2026b.log.gz', 2], ['opentes3-mp-2026c.log.gz', 1]] as const) {
    writeFileSync(join(x.out, name), Buffer.alloc(2 * 1048576));
    const t = Date.now() / 1000 - days * 86_400; utimesSync(join(x.out, name), t, t);
  }
  x.run({ MAX_MB: '4' });
  assert.deepEqual(x.files(), ['opentes3-mp-2026b.log.gz', 'opentes3-mp-2026c.log.gz']);
});
