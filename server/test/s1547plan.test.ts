// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 097): s1547 plays a friend credited HR_Stronghold 50 by A's payment in a party, whose own
// Strong_Build_Start_R then builds the stronghold on their own days. This pins, without a browser, the
// scenario's shape (a unique id, the JOURNEY.md row, the party before the payment, only B resting) and, on the
// retail masters (skipped without them), what the run leans on: the scanner's tables list the build timer
// as HR_Stronghold 50's quest-driver script (so party credit starts it), 10 -> 50 is adjacent (no stage
// between, so the default 'adjacent' rule credits B), and the timer writes 55 and Stronghold 1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1547-stronghold-credited-friend-builds.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1547: one scenario of that id, party before the payment, only B rests, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1547-/.test(f)), ['s1547-stronghold-credited-friend-builds.mjs']);
  const s = src();
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /export const serverEnv = scriptClassesEnv/, 'the scanner\'s tables: stageScripts come from them');
  srcMatch(s, /export const SCRIPT = 'strong_build_start_r'/);
  const order = ['social:PartyAccept', 'expectInfo: INFO.paid', "reaches(b, REDORAN.quest, 50", 'quest.party_credit_scripts', "b.cmd('rest:24')", 'stored(ctx, MARKS.b)'].map((k) => s.lastIndexOf(k));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), `the beats run in order: ${order.join(', ')}`);
  srcNoMatch(s, /a\.cmd\('rest:/, 'A never rests: A\'s timer must not be what writes 55');
  srcMatch(s, /seam\(ctx, a, `\$\{CONTRACT\} by give:/);
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  srcMatch(journey, /^\| s1547 \| s1547-stronghold-credited-friend-builds\.mjs \|/m, 'JOURNEY.md has the s1547 row');
});

test('s1547 on the retail masters: the build timer is HR_Stronghold 50\'s driver script, 10 -> 50 is adjacent', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, () => {
  const out = mkdtempSync(join(tmpdir(), 's1547-'));
  try {
    const r = spawnSync(process.execPath, [join(process.cwd(), 'tools', 'scan-quests.mjs'), '--out-dir', out, '--data-dir', MW!], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr.slice(-2000));
    const q = JSON.parse(readFileSync(join(out, 'phase-quests.json'), 'utf8')) as Record<string, { stages?: number[]; scripts?: Record<string, string[]> }>;
    const hr = q.hr_stronghold!;
    assert.deepEqual(hr.scripts?.['50'], ['strong_build_start_r'], 'party credit of 50 starts the build timer');
    assert.ok(hr.stages!.includes(10) && hr.stages!.includes(50) && !hr.stages!.some((s) => s > 10 && s < 50), '10 -> 50 is adjacent');
    assert.deepEqual(q.a2_6_incarnate?.scripts?.['50'], ['all_hortator', 'all_nerevarine']);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
