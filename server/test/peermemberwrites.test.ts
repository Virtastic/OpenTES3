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

// OT3-1063 finding 182 (the inverse of 179, finding 181's lead): a WORLD-class script that READS the
// local of an object carrying a CLIENT-class script sees only the peer's copy, which the client never
// writes. weatherpowerscript (TR_ShowPower) read act_dwe_powerbox00.PowerOn and kept the placed
// coherer disabled. The fab_cent trio stays (finding 181's verdict: a client-class kill would hit
// shared actors).
const PEER_READS_OK = new Set(['fab_cent_attack', 'cent_fab_attack', 'fab_cent_fight_die']);
test('finding 182 on retail: no world-class script reads a client-class object\'s local', { skip: !FILES.every(existsSync) && 'retail ESMs absent' }, () => {
  const { scriptClasses: cls } = scan(FILES) as { scriptClasses: Record<string, { run: string; attachedTo?: string[] }> };
  const db = load(FILES) as { scripts: Map<string, string> };
  const clientObj = new Set<string>();
  for (const e of Object.values(cls)) if (e.run === 'client') for (const o of e.attachedTo ?? []) clientObj.add(o);
  const bad: string[] = [];
  for (const [id, text] of db.scripts) {
    if (cls[id]?.run !== 'world' || PEER_READS_OK.has(id)) continue;
    const own = cls[id]!.attachedTo ?? [];
    for (const l of text.split(/\r?\n/).map(strip)) {
      for (const m of l.matchAll(/(?:"([^"]+)"|\b([a-z_][\w']*))\.([a-z_]\w*)/g)) {
        const o = m[1] ?? m[2]!;
        if (!own.includes(o) && clientObj.has(o)) bad.push(`${id} reads ${o}.${m[3]}`);
      }
    }
  }
  assert.ok(bad.length === 0, `world scripts reading client-class locals: ${[...new Set(bad)].join('; ')}`);
  assert.equal(cls.weatherpowerscript?.run, 'client');
});
