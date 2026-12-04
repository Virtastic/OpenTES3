// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 179 (generalising 178): a WORLD-class script's PlayGroup/LoopGroup or its write to
// another object's local ("ref".var) never reaches a client. On retail, every world-class script that
// writes a member some CLIENT-class script reads must itself run on the client (or be listed here as
// cosmetic / covered). Fails before: frelenecelldoor, bardoor1script, hircinechestscript and
// bill_gts_cursed_chest were world class with client-class readers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
// @ts-expect-error plain ESM tool, no types
import { scan, load, memberWritesOf } from '../tools/scan-quests.mjs';

const MW = process.env.OMW_MWDATA ?? new URL('../../play/mwdata', import.meta.url).pathname;
const FILES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => `${MW}/${f}`);
// World-class PlayGroup/LoopGroup users that stay on the peer: cosmetic (finding 178's audit).
const COSMETIC_ANIM = new Set(['drowned', 'sprigganeffect']);
const strip = (l: string) => l.replace(/;.*$/, '').trim().toLowerCase();

test('finding 179 on retail: no world-class script feeds a client-class reader or animates for nobody', { skip: !FILES.every(existsSync) && 'retail ESMs absent' }, () => {
  const { scriptClasses: cls } = scan(FILES) as { scriptClasses: Record<string, { run: string; attachedTo?: string[] }> };
  const db = load(FILES) as { scripts: Map<string, string> };
  // object id -> the run classes of the scripts attached to it
  const runsOn = new Map<string, string[]>();
  for (const [id, e] of Object.entries(cls)) for (const o of e.attachedTo ?? []) (runsOn.get(o) ?? runsOn.set(o, []).get(o)!).push(e.run);
  const bad: string[] = [];
  for (const [id, text] of db.scripts) {
    if (cls[id]?.run !== 'world') continue;
    const own = cls[id]!.attachedTo ?? [];
    for (const [obj, v] of memberWritesOf(text) as [string, string][]) {
      if (own.includes(obj)) continue;
      if ((runsOn.get(obj) ?? []).includes('client')) bad.push(`${id} writes ${obj}.${v} (a client-class reader)`);
    }
    if (!COSMETIC_ANIM.has(id) && text.split(/\r?\n/).some((l) => /\b(playgroup|loopgroup)\b/.test(strip(l)))) bad.push(`${id} animates on the peer only`);
  }
  assert.deepEqual(bad, []);
  for (const id of ['frelenecelldoor', 'bardoor1script', 'hircinechestscript', 'bill_gts_cursed_chest']) assert.equal(cls[id]?.run, 'client', id);
});
