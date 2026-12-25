// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: every quest of the Imperial Legion (il_), the Imperial Cult (ic) and the Tribunal Temple (tt_), judged by
// test/questaudit.ts: can a stranger, a friend or the sim peer take away what a stage needs? Each flag below was read
// and is all right for the reason given. The table with a verdict per quest is docs/quest-audit/imperial-misc.md.
// The second test pins what party credit does at the stages of these lines that need care (findings 500-505).
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { auditPlans } from './questaudit';
import { retail, retailSkip, DIR } from './sideplan';

const skip = retailSkip(join(DIR, '_qmrun.mjs'));
const LINES = /^(il_|ic|tt_)/;

const KNOWN: [RegExp, string][] = [
  [/^local waitoneday\.localdayspassed /, 'a day counter: world class, kept per character (OT3-777)'],
  [/^script (bill_\w+|lettescript|bulfimscript|shrinebalur) \(both\)$/, 'attached to nothing, started by nothing: never runs, in vanilla either'],
];

test('quest audit: every Legion, Cult and Temple quest: nothing a stage needs can be taken by a stranger, a friend or the peer', { skip }, async () => {
  const rows = await auditPlans([], LINES);
  const of = (p: string): number => rows.filter((r) => r.id.startsWith(p)).length;
  assert.deepEqual([of('il_'), of('ic'), of('tt_')], [22, 96, 31]);
  const open = rows.flatMap((r) => r.flags.filter((f) => !KNOWN.some(([re]) => re.test(f))).map((f) => `${r.id}: ${f}`));
  assert.deepEqual(open.slice(0, 20), [], `${open.length} unexplained`);
  for (const [re, why] of KNOWN) assert.ok(rows.some((r) => r.flags.some((f) => re.test(f))), `no longer needed: ${re} (${why})`);
});

test('party credit on the retail Legion, Cult and Temple stages that need care (findings 500-505)', { skip }, async () => {
  const { files } = await retail();
  type Q = { stages: number[]; journey?: number[]; pick?: number[]; byDeath?: number[]; unwritten?: number[]; spells?: Record<string, { add?: string[] }> };
  const { scan, loadOverrides, DEFAULT_OVERRIDES } = await import('../tools/scan-quests.mjs' as string) as {
    scan: (f: string[], o: object) => { quests: Record<string, Q>; storyKills: Record<string, { reward?: unknown }[]> };
    loadOverrides: (f: string) => object; DEFAULT_OVERRIDES: string };
  const T = scan(files, { overrides: loadOverrides(DEFAULT_OVERRIDES) });
  const mine = Object.entries(T.quests).map(([k, v]) => [k.toLowerCase(), v] as const).filter(([k]) => LINES.test(k));
  const rows = (f: 'journey' | 'pick' | 'byDeath'): Record<string, number[]> => Object.fromEntries(mine.filter(([, v]) => v[f]?.length).map(([k, v]) => [k, v[f]!]).sort());
  assert.deepEqual(rows('journey'), { tt_sanctusshrine: [20] }, '501: the vow of silence is taken by the one who takes it');
  assert.deepEqual(rows('pick'), { ic0_imperialcult: [1], ic29_crusher: [50], ic2_muck: [15], il_widowland: [120], tt_falseincarnate: [100] },
    '504: the reward differs, so it is each member\'s own hand-in');
  assert.deepEqual(rows('byDeath'), { ic28_urjorad: [55], il_damsel: [200], il_gnisisblight: [200], il_maidentoken: [120], il_protectentius: [200], il_rescuehermit: [200], il_rescueknight: [200], il_rescuepilgrim: [200], il_rescueragash: [200], il_smuggler: [200], il_widowland: [120], tt_compassion: [200], tt_curingtouch: [200], tt_diseasecarrier: [110], tt_ministryheathen: [200], tt_supplymonk: [200] },
    '505: somebody died in the writer\'s world, so the ending is the writer\'s');
  const q = Object.fromEntries(mine);
  assert.deepEqual(q.tt_balur!.spells, { 100: { add: ['shrine_balur_sp'] } }, '502: the shrine\'s blessing goes with its stage');
  for (const [id, i] of [['ic5_corkbulb', 5], ['il_rescuepilgrim', 30], ['il_knightshield', 70], ['tt_hassour', 50]] as const)
    assert.ok(q[id]!.unwritten?.includes(i), `503: nothing writes ${id} ${i}, so it is no step a member skipped`);
  assert.ok(T.storyKills['dreugh_koal']?.some((r) => r.reward), '500: the Dreugh Warlord\'s shrine reward makes his death a story death');
});
