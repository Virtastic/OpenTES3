// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (findings 643, 644): AN ACTOR A SCRIPT SHOWS MUST REALLY STAND UP. A client-class script runs on
// its character's own client only, and the server refuses a client's Enable in a cell the sim peer holds
// unless the ref is a phase ref (worldstate.ts `enabled`). So with [sharing] scriptClasses on, an actor that
// only a client-class script shows, and that is no phase ref, is never shown to anybody. On the retail
// masters that was Tarhiel (`agronian guy`), the wizard who falls out of the sky outside Seyda Neen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { retail, retailSkip, DIR } from './sideplan';
import { join } from 'node:path';

const skip = retailSkip(join(DIR, '_qmrun.mjs'));
/** Actors the rule names that are all right, with the reason. */
const KNOWN: [RegExp, string][] = [
  [/^diseaseashchancre: kwama warrior blighted in gnisis, lower eggmine$/, 'its Enable is for the Inanius Egg Mine; these two stand in Gnisis'],
  [/^colonyspriggan[23]: bm_spriggan_co[23] in -24,19$/, "Raven Rock's 2nd and 3rd spriggan: OT3-2007 makes them phase refs"],
];
type Db = { scripts: Map<string, string>; actorIds: Set<string>; refsById: Map<string, { refKey: string; cell: string }[]> };
type Tables = { scriptClasses: Record<string, { run: string; attachedTo: string[] }>; refs: Record<string, Record<string, unknown>> };

test('finding 644 on the retail masters: an actor a client-class script shows is a phase ref', { skip }, async () => {
  const { files, db: raw } = await retail();
  const db = raw as unknown as Db;
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => Tables };
  const t = scan(files); // with the hand-kept overrides (script-class-overrides.json), as the image build does
  const lost: string[] = [];
  let shown = 0;
  for (const [id, text] of db.scripts) {
    const c = t.scriptClasses[id];
    if (c?.run !== 'client') continue;
    for (const m of text.replace(/;.*$/gm, '').matchAll(/^[ \t]*(?:"?([^"\r\n>]+?)"?[ \t]*->[ \t]*)?enable\b/gim)) {
      for (const target of m[1] ? [m[1].trim().toLowerCase()] : c.attachedTo) {
        if (!db.actorIds.has(target)) continue;
        for (const r of db.refsById.get(target) ?? []) {
          shown++;
          if (!t.refs[r.cell]?.[r.refKey]) lost.push(`${id}: ${target} in ${r.cell}`);
        }
      }
    }
  }
  assert.ok(shown > 50, `the scan read ${shown} shown actors`);
  const open = [...new Set(lost)].filter((l) => !KNOWN.some(([re]) => re.test(l)));
  assert.deepEqual(open.slice(0, 10), []);
  // Tarhiel's fall is one event for everybody near (finding 027): his platform is one shared static, and the
  // engine's Fall is not an effect the server knows. The peer drops its one copy, as with script classes off.
  assert.equal(t.scriptClasses.fallingscript?.run, 'both');
});
