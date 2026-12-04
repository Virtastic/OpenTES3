// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1578 / finding 184 (s1481 leg 7): the cast on tanisie verethi is a client-class script's ORDER
// (matchmakefons ExplodeSpell). With [sharing] scriptClasses off (the default) the client never classes
// the script and the server refuses orders, so the scenario must switch the table on and wait for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's1481-aggro-leave-return-visible.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';

test('s1481 leg 7: the order runs with [sharing] scriptClasses on and the class table applied', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as { serverRules?: string; serverEnv?: unknown };
  const rules = String(m.serverRules ?? '');
  assert.match(rules, /\[sharing\]\s*\nscriptClasses = true/);
  assert.match(rules, /\[aggro\]\s*\nforget = 6/, 'the aggro reset of legs 2 and 5 is kept');
  assert.equal(typeof m.serverEnv, 'function');
  const s = readFileSync(FILE, 'utf8');
  const wait = s.indexOf('waitClasses(c)');
  assert.ok(wait > 0 && wait < s.indexOf('await a.cmd(`mwscriptas:'), 'both clients applied the class table before the order');
});
