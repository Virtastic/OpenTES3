// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 816: the Chamber of Song (the Skaal's Earth Stone) plays a row of notes, a puff of steam at each
// vent, and the player repeats them. The player's own scripts switch a puff on; the script on the vent, which ends it
// after 1.2 s, ran on the sim peer, whose vent was never on. Every vent went on steaming.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT } from './esmfacts';

const FILES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
const noData = { skip: MW === undefined || !FILES.every((f) => existsSync(join(MW!, f))) };
interface Db { scripts: Map<string, string>; kinds: Map<string, string>; actorAttached: Set<string> }
type Classes = Record<string, { run: string; attachedTo: string[] }>;

let scanned: Promise<{ db: Db; classes: Classes; code(id: string): string }> | undefined; // a minute's work: once for both
const retail = () => scanned ??= (async () => {
  const { scan, load } = await import(join(ROOT, 'server', 'tools', 'scan-quests.mjs')) as { scan(files: string[]): { scriptClasses: Classes }; load(files: string[]): Db };
  const files = FILES.map((f) => join(MW!, f)), db = load(files);
  return { db, classes: scan(files).scriptClasses, code: (id: string) => (db.scripts.get(id) ?? '').replace(/;.*/g, '').toLowerCase() };
})();

test('finding 816: nothing a player\'s own script switches on waits for the sim peer to switch it off (retail)', noData, async () => {
  const { db, classes, code } = await retail();
  const shownBy = new Map<string, string>(); // object -> a script of the player's own that enables it by name
  for (const [id, c] of Object.entries(classes)) if (c.run !== 'world')
    for (const m of code(id).matchAll(/^\s*"?([^"\n]+?)"?\s*->\s*enable\b/gm)) shownBy.set(m[1]!, id);
  assert.ok(shownBy.has('act_bm_steam_05'), 'the vents are among them');
  const split: string[] = [];
  for (const [id, c] of Object.entries(classes)) {
    if (c.run !== 'world' || db.actorAttached.has(id) || !/^\s*(disable|setdelete)\b/m.test(code(id))) continue;
    for (const o of c.attachedTo) if (shownBy.has(o)) split.push(`${o}: ${shownBy.get(o)} shows it, ${id} hides it on the sim peer`);
  }
  assert.equal(split.join('\n'), '');
});

test('a door that a script names to lock, open, hide or move it is changed by the player\'s own scripts, never for everybody (retail)', noData, async () => {
  const { db, classes, code } = await retail();
  const orders = /^\s*"?([^"\n]+?)"?\s*->\s*(lock|unlock|disable|enable|activate|move|moveworld|rotate|rotateworld|setangle|setpos|position|setdelete)\b/gm;
  const shared = new Set<string>(); let n = 0;
  for (const [id, c] of Object.entries(classes)) for (const m of code(id).matchAll(orders)) {
    if (db.kinds.get(m[1]!) !== 'DOOR') continue;
    n++;
    if (c.run === 'world') shared.add(`${id}: ${m[1]} ${m[2]}`);
  }
  assert.ok(n > 40, `${n} orders found`);
  assert.equal([...shared].join('\n'), '');
});
