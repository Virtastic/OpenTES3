// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2134: a harness run says whether its clients have the asset pack, and does not start when it is missing and nobody said so.
// The block is cut out of ci/jenkins/run-harness.sh and run with bash in a scratch dir, so the test needs no docker.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SCRIPT = join(import.meta.dirname, '..', '..', 'ci', 'jenkins', 'run-harness.sh');
const FILE = 'openmw-web-assets.bsa';

test('2134: with the pack as the live site, without it only when asked for', { skip: existsSync(SCRIPT) ? false : 'ci/ is not part of the server image' }, () => {
  const text = readFileSync(SCRIPT, 'utf8'), from = text.indexOf('PACK=play/moddata/'), to = text.indexOf('\nesac\n', from) + 6;
  assert.ok(from > 0 && to > from, 'run-harness.sh looks for the pack');
  assert.ok(!text.slice(0, from).split('\n').some((l) => !l.startsWith('#') && /docker (run|build)/.test(l)), 'before anything is built or started');
  assert.match(text, /docker run .*-v "\$HOST_SRC:\/repo" \$\{PACK_ARGS\}/, 'off hides it from the clients');
  const run = (retail: boolean, pack: 'none' | 'file' | 'empty' | 'link', want?: string) => {
    const dir = tmpDir('omw-harness-pack-');
    try {
      mkdirSync(join(dir, 'play', 'mwdata'), { recursive: true });
      if (retail) writeFileSync(join(dir, 'play', 'mwdata', 'Morrowind.esm'), 'x');
      if (pack === 'link') { mkdirSync(join(dir, 'else')); writeFileSync(join(dir, 'else', FILE), 'pack'); symlinkSync(join(dir, 'else'), join(dir, 'play', 'moddata')); }
      else if (pack !== 'none') { mkdirSync(join(dir, 'play', 'moddata')); writeFileSync(join(dir, 'play', 'moddata', FILE), pack === 'file' ? 'pack' : ''); }
      const env: Record<string, string> = { PATH: process.env.PATH ?? '/usr/bin:/bin' };
      if (want !== undefined) env.HARNESS_PACK = want;
      const r = spawnSync('bash', ['-euo', 'pipefail', '-c', `SRC=here\n${text.slice(from, to)}\necho "args=$PACK_ARGS"`], { cwd: dir, env, encoding: 'utf8' });
      return { code: r.status, out: r.stdout.trim().split('\n') };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  for (const want of [undefined, '', 'on']) {
    assert.deepEqual(run(true, 'file', want), { code: 0, out: ['==> asset pack: ON (4 bytes)', 'args='] });
    for (const how of ['none', 'empty', 'link'] as const) {
      const r = run(true, how, want);
      assert.equal(r.code, 1, `${want} ${how}`);
      assert.equal(r.out.length, 1);
      assert.match(r.out[0]!, /^FATAL: no asset pack.*HARNESS_PACK=off/);
    }
  }
  assert.deepEqual(run(true, 'file', 'off').out.at(-1), 'args=--tmpfs /repo/play/moddata');
  const off = run(true, 'none', 'off');
  assert.equal(off.code, 0);
  assert.match(off.out[0]!, /^==> asset pack: OFF/);
  assert.equal(off.out[1], 'args=');
  assert.equal(run(false, 'none').code, 0, 'the free demo needs none');
  assert.equal(run(true, 'file', 'of').code, 1);
});
