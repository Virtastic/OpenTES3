// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1652 (proof 16cdd7c5, s1575 both tries: "no werewolf order reached the peer"): a scenario that
// judges script ORDERS (world.script_order, omwmp_script_orders_total) must run with [sharing]
// scriptClasses on. The switch is off in config.default.toml; without it no engine has a class table,
// MWMP::ordersPuppet never holds, and no order is ever made, whatever the code under test does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), '..', 'wasm-build', 'mp-scenarios');
const skip = existsSync(DIR) ? false : 'wasm-build/ is not in this build context';

test('every scenario that judges script orders turns [sharing] scriptClasses on', { skip }, () => {
  const missing: string[] = [];
  for (const f of readdirSync(DIR).filter((n) => /^s\d+.*\.mjs$/.test(n))) {
    const src = readFileSync(join(DIR, f), 'utf8');
    const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    if (!/'world\.script_order'|omwmp_script_orders_total/.test(code)) continue;
    if (!/export const serverRules\s*=[^;]*(SCRIPT_CLASSES_RULES|scriptClasses\s*=\s*true)/.test(code)) missing.push(f);
  }
  assert.deepEqual(missing, [], 'these judge orders with the class table off (no order can exist)');
});
