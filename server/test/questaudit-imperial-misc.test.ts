// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: every plan of the quest-matrix presets `imperial` and `misc` (Legion, Imperial Cult, East Empire
// Company, Blades, vampire clans, Daedric shrines, towns and wilderness), judged by test/questaudit.ts: can a
// stranger, a friend or the sim peer take away what a stage needs? A flag is what a rule could not clear;
// each one below was read and is all right for the reason given. A new flag is a new defect, or a new line here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { auditPlans } from './questaudit';
import { retail, retailSkip, DIR } from './sideplan';
import { join } from 'node:path';

const skip = retailSkip(join(DIR, '_qmrun.mjs'));

/** Flags that hold for any plan, with the reason. */
const KNOWN: [RegExp, string][] = [
  [/^local waitoneday\.localdayspassed /, 'a day counter: world class, kept per character (OT3-777)'],
  [/^kill cattle_\w+: not placed$/, 'levelled spawns in the clan lairs: whoever kills one has the credit'],
  [/^kill gateway_haunt: not storied$/, 'Respawn-flagged, so one player\'s kill is everybody\'s until it is back; the kill is optional (town_sadrith 35 banishes it by dialogue)'],
  [/^script (jeannescript|ratscript|da_bullnetchscript|example_npc_stuff\w*) \(both\)$/, 'attached to nothing: never runs, in vanilla either'],
];

test('quest audit: every imperial and misc plan: nothing a stage needs can be taken by a stranger, a friend or the peer', { skip }, async () => {
  const rows = await auditPlans(['imperial', 'misc']);
  assert.equal(rows.length, 249);
  const open = rows.flatMap((r) => r.flags.filter((f) => !KNOWN.some(([re]) => re.test(f))).map((f) => `${r.id}: ${f}`));
  assert.deepEqual(open.slice(0, 20), [], `${open.length} unexplained`);
  for (const [re, why] of KNOWN) assert.ok(rows.some((r) => r.flags.some((f) => re.test(f))), `no longer needed: ${re} (${why})`);
});

// Finding 495 on the retail data: EB_Unrequited's shop watch runs on the character's own client.
test('finding 495 on the retail masters: gadaynscript is client class', { skip }, async () => {
  const { files } = await retail();
  const { scan, loadOverrides, DEFAULT_OVERRIDES } = await import('../tools/scan-quests.mjs' as string) as {
    scan: (f: string[], o: object) => { scriptClasses: Record<string, { run: string }> }; loadOverrides: (f: string) => object; DEFAULT_OVERRIDES: string };
  assert.equal(scan(files, { overrides: loadOverrides(DEFAULT_OVERRIDES) }).scriptClasses['gadaynscript']?.run, 'client');
});
