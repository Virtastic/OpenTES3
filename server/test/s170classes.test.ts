// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s170 with HARNESS_SCRIPT_CLASSES=1 (the Christmas gate): the line it puts in the operator's config.toml is read by the real config loader.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'wasm-build', 'mp-scenarios');
const gone = existsSync(join(DIR, '_gateway.mjs')) ? false : 'wasm-build is not in this image';

test('withScriptClasses: on after it, whatever the file said before, and the rest of the file stays', { skip: gone }, async () => {
  const { withScriptClasses } = await import(join(DIR, '_gateway.mjs')) as { withScriptClasses: (toml: string) => string };
  const base = '[server]\npassword = "x"\nmaxPlayers = 77\n';
  const files = ['', base, base.trimEnd(), `${base}[sharing]\nscriptClasses = false\n[limits]\nmaxConnsPerIp = 9\n`,
    `[sharing] # ours\n[limits]\nmaxConnsPerIp = 9\n${base}`, `${base}[sharing]\nscriptClasses = true\n`];
  for (const before of files) {
    const dir = mkdtempSync(join(tmpdir(), 's170classes-'));
    try {
      writeFileSync(join(dir, 'config.toml'), withScriptClasses(before));
      const c = loadConfig(dir);
      assert.equal(c.sharing.scriptClasses, true, JSON.stringify(before));
      if (before.includes('maxPlayers')) assert.equal(c.server.maxPlayers, 77);
      if (before.includes('maxConnsPerIp')) assert.equal(c.limits.maxConnsPerIp, 9);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test('s170 sets the switch while the server is stopped and asks each client for the table it applied', { skip: gone }, () => {
  const s = readFileSync(join(DIR, 's170-fresh-install.mjs'), 'utf8');
  const stopped = s.indexOf("'the restart is in the log');\n"), set = s.indexOf('withScriptClasses(before)'), up = s.indexOf('gw = bootGateway(ctx, dataDir);', stopped);
  assert.ok(stopped > 0 && set > stopped && up > set, 'between the exit and the second start');
  assert.ok(s.indexOf('await waitClasses(client)') > 0, 'the client says it');
});

test('withRunConfig: the run\'s own settings reach the configs that s170, s241 and s243 write themselves (finding 1950)', { skip: gone }, async () => {
  const { withRunConfig } = await import(join(DIR, '_gateway.mjs')) as { withRunConfig: (toml: string, extra?: string) => string };
  const own = '[locker]\npublicBase = "http://127.0.0.1:8910"\n\n[limits]\nmaxConnsPerIp = 9\n';
  assert.equal(withRunConfig(own, ''), own, 'nothing set: nothing changes');
  const extra = '[limits]\\ncompressMessages = false\\nmaxConnsPerIp = 12\\n[sharing]\\nscriptClasses = true';
  for (const before of ['', own]) {
    const dir = mkdtempSync(join(tmpdir(), 'runconfig-'));
    try {
      writeFileSync(join(dir, 'config.toml'), withRunConfig(before, extra));
      const c = loadConfig(dir);
      assert.deepEqual([c.limits.compressMessages, c.limits.maxConnsPerIp, c.sharing.scriptClasses], [false, 12, true]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  for (const n of ['s170-fresh-install', 's241-new-player-to-friend', 's243-open-beta-hosted-files']) {
    assert.match(readFileSync(join(DIR, `${n}.mjs`), 'utf8'), /withRunConfig\((existsSync|\[)/, n);
  }
});
