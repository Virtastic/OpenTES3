// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065 (hotfix 13 boot hang): a client sat at 'booting' with Chrome at 100% CPU for 9+ min
// and the 420 s Joined wait never fired. waitFor checked its deadline only between polls, and a
// poll (Runtime.evaluate on a blocked main thread) could take bsend's full 300 s, plus 300 s
// more for the catch's location.href eval. Pins the bound: every poll is raced against the
// deadline, and an expired poll kills the tab at the CDP level and fails the wait at once.
import test from 'node:test';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const HARNESS = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-harness.mjs');
const opts = existsSync(HARNESS) ? {} : { skip: 'wasm-build/ is not part of the server image' };

test('waitFor bounds every poll by its own deadline and kills a hung tab', opts, () => {
  const src = readFileSync(HARNESS, 'utf8');
  const wf = src.slice(src.indexOf('handle.waitFor = async'), src.indexOf("console.log(`[harness] ${name}: booting"));
  srcMatch(src, /const evalBounded = \(expr, ms\) =>[\s\S]*?Promise\.race\(\[p, expiry\]\)/);
  srcMatch(src, /Runtime\.terminateExecution[\s\S]{0,400}Target\.closeTarget/); // stall-evidence.mjs sends it (harness-stall.test.ts)
  srcMatch(wf, /deadline - Date\.now\(\)\) \+ HARD_EVAL_SLACK_MS/);
  srcMatch(wf, /await bounded\(expr\)/);
  srcMatch(wf, /e\.mainThreadBlocked\) throw/);
  srcNoMatch(wf, /await handle\.eval\(/, 'an unbounded eval inside waitFor can outlive the deadline by 300 s');
});
