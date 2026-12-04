// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-322: deploy/ops/check-offbox-backup.sh takes the newest object name from the bucket listing
// and substitutes it into FETCH_CMD, which it evals. A name carrying shell syntax (written by
// whoever holds the bucket's write credentials) must not run on the checking machine.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(process.cwd(), '..', 'deploy', 'ops', 'check-offbox-backup.sh');

function run(listing: string, fetchCmd: string) {
  const dir = tmpDir('offbox-');
  const list = join(dir, 'listing.txt');
  writeFileSync(list, listing);
  const r = spawnSync('bash', [script], {
    env: { ...process.env, LIST_CMD: `cat ${list}`, FETCH_CMD: fetchCmd, PWNED: join(dir, 'pwned') },
    encoding: 'utf8',
  });
  return { ...r, dir };
}

test('a bucket object name with shell syntax is refused, not evaluated', existsSync(script) ? {} : { skip: 'deploy/ is not part of the server image' }, () => {
  const evil = '2099-01-01 00:00:00;sqlite-2099-01-01T00-00-00-000Z$(touch $PWNED).tar.gz\n';
  const r = run(evil, 'cp /dev/null {dest}');
  assert.equal(existsSync(join(r.dir, 'pwned')), false, 'the object name was executed');
  assert.notEqual(r.status, 0);
  srcMatch(r.stdout, /refusing an unexpected object name/);
});

test('a well-formed archive name still reaches FETCH_CMD', existsSync(script) ? {} : { skip: 'deploy/ is not part of the server image' }, () => {
  const now = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `sqlite-${now}.tar.gz`;
  // The fetch writes a real (empty) gzip tar to {dest} and records the name it was given.
  const r = run(`2099-01-01 00:00:00;${name}\n`, 'tar czf {dest} -T /dev/null && echo {} > "$PWNED"');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  srcMatch(r.stdout, /ok: archive readable/);
  assert.equal(spawnSync('cat', [join(r.dir, 'pwned')], { encoding: 'utf8' }).stdout.trim(), name);
});
