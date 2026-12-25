// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1759: THE HORKER THAT SHOWS THE WAY (BM_Water). It is the one actor placed in the game whose own record escorts the
// player. Every page that sees it reads that and says "it goes with me", which nobody talked it into: a mark, as for a forged claim,
// on each player who does the quest and on each friend beside them. What starts the swim is the order of its script.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentRef, groupWorld, settle, GROUP_CELL, type Friend } from './partygroup';
import { MW } from './esmfacts';

const HORKER = 30, OTHER = 31, KEY = `c:${HORKER}:1`;
const TO = { x: -219541, y: 217412, z: 0, duration: 0 };
const REFS = { [GROUP_CELL]: {
  [`c:${HORKER}:0`]: { id: 'bm_horker_swim_unique', ops: ['aiescort', 'disable', 'enable'], stages: ['bm_water:10', 'bm_water:50', 'bm_water:70'] },
  [`c:${OTHER}:0`]: { id: 'hroldar the strange_b', ops: ['aiescort'], stages: ['co_9a:10'] },
} };
const claim = (f: Friend, index: number): void =>
  f.c.sendEvent('ActorAI', { cellKey: GROUP_CELL, epoch: 0, ref: contentRef(index), follow: f.id, mine: true, escort: TO });

for (const together of [false, true]) test(`finding 1759: the horker's own escort is no forged claim, and its script's order starts the swim (${together ? 'with a friend' : 'alone'})`, async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, REFS);
  const marks: string[] = [];
  (w.server.world as unknown as { moderationNote: (a: string, k: string) => void }).moderationNote = (_a, k) => { marks.push(k); };
  const who = [await w.join('Avis')];
  if (together) { who.push(await w.join('Brannoc')); w.party(who[0]!, who[1]!); }
  const fact = (f: Friend) => w.server.world.viewerFacts?.(f.charId, GROUP_CELL)?.[KEY]?.t;
  for (const f of who) claim(f, HORKER);
  await settle(400);
  assert.deepEqual(marks, [], 'read off its record, by every page that sees it');
  assert.deepEqual(who.map(fact), who.map(() => undefined), 'and it starts nothing by itself');
  for (const f of who) f.c.sendEvent('ScriptEffect', { ref: contentRef(HORKER), cellKey: GROUP_CELL, kind: 'ai', script: 'swimmerscript', args: { package: 'escort', target: 'player', order: true, ...TO } });
  await settle(500);
  assert.deepEqual(who.map(fact), who.map(() => 'forked'), 'it swims ahead of them');
  for (const f of who) claim(f, OTHER);
  await settle(400);
  assert.deepEqual(marks, who.map(() => 'follow_claim'), 'an escort nobody asked for, of anybody else, is one');
});

test('finding 1759, retail: no other placed actor has a package about the player in its record', { skip: MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail ESMs' }, () => {
  const about = new Set<string>(), placed = new Set<string>();
  const str = (b: Buffer): string => b.toString('latin1').split('\0')[0]!.toLowerCase();
  for (const file of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    const b = readFileSync(join(MW!, file));
    for (let at = 0, size = 0; at + 16 <= b.length; at += 16 + size) {
      const type = b.toString('latin1', at, at + 4);
      size = b.readUInt32LE(at + 4);
      if (type !== 'NPC_' && type !== 'CREA' && type !== 'CELL') continue;
      let id = '', inRef = false;
      for (let s = at + 16, n = 0; s + 8 <= at + 16 + size; s += 8 + n) {
        const sub = b.toString('latin1', s, s + 4);
        n = b.readUInt32LE(s + 4);
        const v = b.subarray(s + 8, s + 8 + n);
        if (type === 'CELL') { if (sub === 'FRMR') inRef = true; else if (sub === 'NAME' && inRef) placed.add(str(v)); continue; }
        if (sub === 'NAME' && id === '') id = str(v);
        if ((sub === 'AI_F' || sub === 'AI_E') && str(v.subarray(14, 46)) === 'player') about.add(id);
      }
    }
  }
  assert.deepEqual([...about].filter((x) => placed.has(x)), ['bm_horker_swim_unique']);
  assert.deepEqual([...about].filter((x) => !placed.has(x)).sort(), ['rat_pack_rerlas', 'rat_rerlas', 'scrib_rerlas'], 'Rerlas Mon\'s pets: findings 1756 and 1757');
});
