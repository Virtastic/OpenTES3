// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 187 (OT3-1671): s1595 (the Shishi platform lowers again after a relog). This pins,
// without a browser, its shape, its verdicts and, on the retail masters (skipped without them), the
// records, the cell and the script lines it relies on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const F = join(DIR, 's1595-shishi-platform-lowers-after-relog.mjs');
const skip = existsSync(F) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));

type M = { START: string; SKULL: string; PLATFORM: string; SINK_MIN: number; poseZ: (s: unknown) => number | null;
  lowered: (a: number | null, b: number | null) => string | null; backUp: (a: number | null, b: number | null) => string | null };

test('s1595: one file, in JOURNEY.md, relog, never pin scriptClasses on', { skip }, () => {
  const name = F.split('/').pop()!;
  assert.deepEqual(readdirSync(DIR).filter((x) => x.startsWith('s1595-')), [name]);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), new RegExp(`^\\| s1595 \\| ${name.replace(/\./g, '\\.')} \\|`, 'm'));
  const s = readFileSync(F, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /relog\(ctx, c, /);
  srcNoMatch(s, /SCRIPT_CLASSES_RULES|scriptClasses = true/, 'runs as live: the server default');
});

test('s1595 verdicts: a 250-unit drop passes, no move fails, the relog puts it back up', { skip }, async () => {
  const m = await import(F) as M;
  assert.equal(m.poseZ(`${m.PLATFORM}|0|0|0|1.0|2.0|300.0`), 300);
  assert.equal(m.poseZ('none'), null);
  assert.equal(m.lowered(300, 50), null);
  assert.ok(m.lowered(50, 50), 'no move is a fail (finding 187)');
  assert.ok(m.lowered(null, 50));
  assert.ok(m.SINK_MIN <= 250 / 2, 'well under the vanilla 5 s x 50');
  assert.equal(m.backUp(300, 298), null);
  assert.ok(m.backUp(300, 50));
});

test('s1595 on the retail masters: skull, platform, cell and the Shishi_door lines', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    scripts: Map<string, string>; attached: Map<string, string[]>; refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = load(defaultContentList(MW!));
  const m = await import(F) as M;
  assert.deepEqual(db.attached.get('shishi_door'), [m.SKULL]);
  assert.deepEqual(db.refsById.get(m.SKULL)!.map((r) => r.cell), [m.START.toLowerCase()]);
  assert.deepEqual(db.refsById.get(m.PLATFORM)!.map((r) => r.cell), [m.START.toLowerCase()]);
  const s = db.scripts.get('shishi_door')!;
  srcMatch(s, /if \( OnActivate == 1 \)\s+if \( doOnce == 0 \)/i);
  srcMatch(s, /"in_velothi_platform_Shishi"->Move Z -50/i);
  srcMatch(s, /if \( timer > 5 \)\s+Set doOnce to 2/i);
});
