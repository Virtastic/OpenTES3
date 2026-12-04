// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 172-175: s1573 (the Gnisis secret shrine sinks after a relog) and s1574 (a
// Bamz-Amschend cave-in asks and takes its satchel after a relog, and stays spent). This pins,
// without a browser, their shape, their verdicts and, on the retail masters (skipped without
// them), the records, cells and script lines they rely on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const F73 = join(DIR, 's1573-gnisis-shrine-sinks-after-relog.mjs');
const F74 = join(DIR, 's1574-cavein-takes-satchel-after-relog.mjs');
const skip = existsSync(F73) && existsSync(F74) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Tribunal.esm')));

type M73 = { START: string; SHRINE: string; SINK_MIN: number; poseZ: (s: unknown) => number | null;
  sank: (a: number | null, b: number | null) => string | null; backUp: (a: number | null, b: number | null) => string | null };
type P = { x: number; y: number; z: number };
type M74 = { START: string; CAVEIN: string; SATCHEL: string; SAFE: number;
  safeSpot: (cave: P, me: P) => P | null; taken: (a: number, b: number) => string | null };

test('s1573/s1574: one file per id, in JOURNEY.md, relog, never pin scriptClasses on', { skip }, () => {
  for (const [id, f] of [['s1573', F73], ['s1574', F74]] as const) {
    const name = f.split('/').pop()!;
    assert.deepEqual(readdirSync(DIR).filter((x) => x.startsWith(`${id}-`)), [name]);
    srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), new RegExp(`^\\| ${id} \\| ${name.replace(/\./g, '\\.')} \\|`, 'm'));
    const s = readFileSync(f, 'utf8');
    srcMatch(s, /export const managedPeer = true/);
    srcMatch(s, /relog\(ctx, c, /);
    srcNoMatch(s, /SCRIPT_CLASSES_RULES|scriptClasses = true/, 'runs as live: the server default');
  }
});

test('s1573 verdicts: a 40-unit sink passes, no move fails, the entry puts it back up', { skip }, async () => {
  const m = await import(F73) as M73;
  assert.equal(m.poseZ('ac_shrine_gnisis_mv|0|0|0|1.0|2.0|337.0'), 337);
  assert.equal(m.poseZ('none'), null);
  assert.equal(m.sank(337, 297), null);
  assert.ok(m.sank(297, 297), 'no move is a fail (finding 175)');
  assert.ok(m.sank(null, 297));
  assert.equal(m.backUp(337, 336), null);
  assert.ok(m.backUp(337, 297));
});

test('s1574 verdicts: one satchel taken; the safe spot is SAFE from the cave-in and past 300', { skip }, async () => {
  const m = await import(F74) as M74;
  assert.ok(m.SAFE > 300, 'cavein_script kills within 300');
  assert.equal(m.taken(2, 1), null);
  assert.ok(m.taken(2, 2));
  assert.ok(m.taken(2, 0));
  const cave = { x: 100, y: 100, z: 0 };
  assert.equal(m.safeSpot(cave, { x: 100 + m.SAFE + 10, y: 100, z: 5 }), null, 'already far enough');
  for (const me of [{ x: 150, y: 120, z: 5 }, { x: 100, y: 100, z: 5 }]) {
    const s = m.safeSpot(cave, me)!;
    assert.ok(Math.abs(Math.hypot(s.x - cave.x, s.y - cave.y) - m.SAFE) <= 1);
    assert.equal(s.z, 5);
  }
});

test('s1573/s1574 on the retail masters: records, cells and the script lines the steps read', { skip: skip || (MW ? false : 'no retail Tribunal.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    scripts: Map<string, string>; attached: Map<string, string[]>; refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = load(defaultContentList(MW!));
  const m73 = await import(F73) as M73;
  const m74 = await import(F74) as M74;

  assert.deepEqual(db.attached.get('shrinegnisissecret'), [m73.SHRINE]);
  assert.deepEqual(db.refsById.get(m73.SHRINE)!.map((r) => r.cell), [m73.START.toLowerCase()]);
  const g = db.scripts.get('shrinegnisissecret')!;
  srcMatch(g, /if \( CellChanged == 1 \)\s+SetPos Z 337\s+Set doOnce to 0/i, 'the entry re-arm 175 relies on');
  srcMatch(g, /GetJournalIndex TT_MaskVivec >= 100/i);
  srcMatch(g, /Move Z -40/i);

  assert.deepEqual(db.attached.get('cavein_script'), [m74.CAVEIN]);
  assert.ok(db.refsById.get(m74.CAVEIN)!.some((r) => r.cell === m74.START.toLowerCase()), "a cave-in in Radac's Forge");
  const c = db.scripts.get('cavein_script')!;
  srcMatch(c, new RegExp(`GetItemCount "${m74.SATCHEL}" > 0 \\)\\s+set state to 1\\s+MessageBox "Place satchel charge\\?" "Yes" "No"`, 'i'));
  srcMatch(c, new RegExp(`button == 0 \\)\\s+player->RemoveItem "${m74.SATCHEL}" 1`, 'i'), 'Yes is button 0 and takes one');
  srcMatch(c, /GetDistance player < 300 \)\s+player->sethealth 0/i, 'the 300-unit blast SAFE steps out of');
  srcMatch(c, /if \( timer > 5 \)\s+set state to 3/i, 'the 5 s countdown the 10 s wait outlasts');
});
