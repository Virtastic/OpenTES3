// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2375: s2032 plays one werewolf hunt (findings 631, 632, 636, 637, 704, 705, 889, 890). Without a browser, this pins what it
// takes from the retail masters: the hunt's scripts and numbers, who stands where, the places it moves to, and that the
// server's own tables count a hunter for one character.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, arrivalsInto, code, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

const FILE = scenarioFile('s2032');
const gone = skipWithout(FILE);
const skip = gone || (MW && existsSync(join(MW, 'Bloodmoon.esm')) && existsSync(join(MW, 'Tribunal.esm')) ? false : 'no retail Tribunal.esm + Bloodmoon.esm');
type At = { x: number; y: number; z: number };
type M = { HUT: string; TOMB: string; CAVES: string; ANCHORS: Record<string, string>; QUEST: string; DRAUGR: string; FIRST: string; HUNTER: string; ATRONACH: string;
  FIVE: number; NEEDED: number; ATRONACHS: number; AT: Record<'chestA' | 'chestB' | 'hall' | 'caves' | 'hut', At>; serverRules: string; managedPeer: boolean;
  huntersIn: (o: Record<string, string>, dead: Set<string>) => string[] };
const load = async () => await scenarioExports(FILE!) as unknown as M;

test('s2032: on the managed peer with the live script classes, a JOURNEY.md row, and only living hunters are counted', { skip: gone }, async () => {
  const m = await load();
  assert.equal(m.managedPeer, true);
  srcMatch(m.serverRules, /scriptClasses = true/);
  srcMatch(m.serverRules, /\[time\]\s*scale = 60/);
  srcMatch(journeyText(), journeyRow('s2032'), 'JOURNEY.md has the row');
  assert.deepEqual(m.huntersIn({ 7: 'skaal_hunter', 8: 'Skaal_Hunter', 9: 'skaal_hunter2', 10: 'skaal_hunter' }, new Set(['10'])), ['7', '8']);
});

test('s2032: the hunt places, counts and ends as the run waits for it', { skip }, async () => {
  const { db } = await retail(), m = await load();
  const place = code(scriptOn(db, 'active_bm_huntercentral').text), hunter = code(scriptOn(db, m.HUNTER).text), first = code(scriptOn(db, m.FIRST).text);
  srcMatch(place, new RegExp(`huntersdead >= ${m.NEEDED}`, 'i'));
  srcMatch(place, /huntersdead < 4/i);
  srcMatch(place, /huntercount >= 3/i);
  srcMatch(place, new RegExp(`PlaceAtMe[, ]+"?${m.HUNTER}"?`, 'i'));
  srcMatch(place, /set huntercount to \( ?huntercount \+ 1 ?\)/i);
  srcMatch(hunter, /set huntercount to \( ?huntercount - 1 ?\)/i);
  srcMatch(hunter, new RegExp(`Journal "?${m.QUEST}"? 50\\b`, 'i'));
  srcMatch(hunter, new RegExp(`Journal "?${m.QUEST}"? 105\\b`, 'i'));
  srcMatch(first, /set huntersdead to \( ?huntersdead \+ 1 ?\)/i);
  assert.doesNotMatch(first, /huntercount/i, 'the first five are not on the count');
  for (const s of [place, hunter, first]) assert.doesNotMatch(s, /PCWerewolf|IsWerewolf/i, 'the hunt does not ask for the beast form');
  const five = placesOf(db, m.FIRST).filter((p) => p.cell === m.TOMB.toLowerCase());
  assert.equal(five.length, m.FIVE);
  assert.equal(placesOf(db, m.HUNTER).length, 0, 'every skaal_hunter is one a script placed');
});

test('s2032: ten frost atronachs, all in the caverns, and the tenth writes BM_Draugr 80', { skip }, async () => {
  const { db } = await retail(), m = await load();
  const all = placesOf(db, m.ATRONACH).filter((p) => p.cell === m.CAVES.toLowerCase());
  assert.equal(all.length, m.ATRONACHS);
  const s = code(scriptOn(db, m.ATRONACH).text);
  srcMatch(s, /set deaddaedra to \( ?deaddaedra \+ 1 ?\)/i);
  srcMatch(s, new RegExp(`Journal "?${m.DRAUGR}"? 80\\b`, 'i'));
});

test('s2032: the places: one anchor in each cell, and spots a door or a chest gives', { skip }, async () => {
  const { db, doors } = await retail(), m = await load();
  for (const c of [m.HUT, m.TOMB, m.CAVES]) {
    const via = m.ANCHORS[c.toLowerCase()];
    assert.ok(via, `an anchor for ${c}`);
    assert.equal(placesOf(db, via).filter((p) => p.cell === c.toLowerCase()).length, 1, `${via} stands once in ${c}`);
  }
  assert.ok(arrivalsInto(doors, m.CAVES).some((a) => dist(a, m.AT.caves) < 10), 'A enters the caverns where the door sets a player down');
  assert.ok(arrivalsInto(doors, m.TOMB).some((a) => Math.hypot(a[0]! - m.AT.hall.x, a[1]! - m.AT.hall.y) < 200), 'the hall is by the way in');
  const chest = placesOf(db, 'chest_clawfang_unique').find((p) => p.cell === m.TOMB.toLowerCase());
  for (const k of ['chestA', 'chestB'] as const) assert.ok(chest?.pos && dist(chest.pos, m.AT[k]) < 200, `${k} is beside the totem's chest`);
});

test('s2032: by the server\'s tables a placed hunter counts for one character, the first five and the atronachs for their killers', { skip }, async () => {
  const { files } = await retail(), m = await load();
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => Record<string, unknown> };
  const t = scan(files) as { scriptClasses?: Record<string, { attachedTo?: string[]; analysis?: { globalsWritten?: string[] } }> };
  assert.ok(t.scriptClasses, 'the scanner gives script classes');
  const writers = (rec: string) => Object.values(t.scriptClasses!).filter((c) => c.attachedTo?.some((r) => r.toLowerCase() === rec)).flatMap((c) => c.analysis?.globalsWritten ?? []).map((g) => g.toLowerCase());
  assert.ok(writers(m.HUNTER).includes('huntercount'));
  assert.ok(writers(m.FIRST).includes('huntersdead') && !writers(m.FIRST).includes('huntercount'));
  assert.ok(writers(m.ATRONACH).includes('deaddaedra'));
});
