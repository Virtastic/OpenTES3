// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2391 (OT3-1055) without a browser: what is held, a fault or no verdict for each player, the tables of its red control, and that the walk, the dreams, the attack and the thanks are the retail files'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, code, infoOf, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts, lineWrites, standsAt } from './partsplan';
import { srcMatch } from './srcassert';

type P = { x: number; y: number; z: number };
type Wrong = null | [boolean, string];
interface Scen {
  CLUB: { cell: string; via: string; at: P }; HALL: { cell: string; via: string; at: P }; SHOP: { cell: string; at: P }; ZOMBIE: string;
  DRALAS: { rec: string; topic: string; cell: string; at: P; quest: string; from: string; via: string; BOUND: string[]; FREED: string; AGAIN: string };
  undreamt(q: Record<string, object>): Record<string, object>;
  judgeParted(s: { credited: boolean; away: boolean; back: boolean }): Wrong;
  judgeSlept(s: { boxes: number; had: number; now: number; want: number }): string | null;
  judgeAwake(s: { had: number; now: number; refused: boolean; want: number }): Wrong;
  judgeThanks(s: { infos: string[]; stage: number | null; rise: number }, want: string): string | null;
}
const file = scenarioFile('s2391'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2391: its parts, and who left the party in the middle of the walk', { skip: gone }, async () => {
  await checkParts('s2391');
  const { judgeParted: j } = await load();
  assert.equal(j({ credited: true, away: true, back: true }), null);
  assert.equal(j({ credited: true, away: true, back: false })![0], true, 'before finding 1186');
  assert.equal(j({ credited: true, away: false, back: true })![0], false, 'he was there all along: nothing was tested');
  assert.equal(j({ credited: false, away: true, back: true })![0], false);
});

test('s2391: a dream is one each: asleep, awake beside, and on the tables without dreams', { skip: gone }, async () => {
  const { judgeSlept: s, judgeAwake: w, undreamt } = await load();
  assert.equal(s({ boxes: 1, had: 5, now: 10, want: 10 }), null);
  assert.match(s({ boxes: 0, had: 5, now: 10, want: 10 })!, /handed over/);
  assert.match(s({ boxes: 1, had: 10, now: 10, want: 10 })!, /before they slept/);
  assert.match(s({ boxes: 0, had: 5, now: 5, want: 10 })!, /has 5 instead of 10/);
  assert.equal(w({ had: 5, now: 5, refused: true, want: 10 }), null);
  assert.equal(w({ had: 5, now: 10, refused: false, want: 10 })![0], true, 'the red control');
  assert.equal(w({ had: 5, now: 5, refused: false, want: 10 })![0], false, 'no credit at work: nothing was refused');
  const q = { a1_dreams: { stages: [1, 5], dreams: [1, 5] }, other: { stages: [1] } };
  assert.deepEqual(undreamt(q), { a1_dreams: { stages: [1, 5] }, other: { stages: [1] } });
  assert.ok('dreams' in q.a1_dreams, 'the real ones stay as they are');
});

test('s2391: her thanks, once', { skip: gone }, async () => {
  const { judgeThanks: j, DRALAS: D } = await load();
  assert.equal(j({ infos: ['9', D.FREED], stage: 1, rise: 1 }, 'thanks'), null);
  assert.equal(j({ infos: [D.AGAIN], stage: 1, rise: 1 }, 'again'), null);
  assert.ok(j({ infos: [D.AGAIN], stage: 1, rise: 1 }, 'thanks'), "thanked for the friend's asking");
  for (const rise of [0, 2]) assert.ok(j({ infos: [D.FREED], stage: 1, rise }, 'thanks'));
  assert.ok(j({ infos: [D.FREED], stage: null, rise: 1 }, 'thanks'));
});

test('s2391: the walk may be asked for again at 18, and there is a way on from every place', { skip }, async () => {
  const { db } = await retail(), { CLUB, HALL, SHOP, DRALAS: D } = await load();
  lineWrites(db, 'travel together', '11390266152058014181', 'huleeya', 'A1_7HuleeyaInformant', 18);
  assert.ok(infoOf(db, 'travel together', '11390266152058014181')!.conds.some((c) => c.name === 'a1_7huleeyainformant' && c.value === 15), 'from 15 on, 18 too');
  srcMatch(code(String(db.scripts.get('huleeyafollow'))), /GetPCCell "Vivec, Jobasha's Rare Books" == 1[\s\S]*Journal,? "?A1_7HuleeyaInformant"?,? 20/i);
  for (const [via, cell] of [[CLUB.via, CLUB.cell], [HALL.via, HALL.cell], ['huleeya', CLUB.cell], ['jobasha', SHOP.cell], [D.via, D.from]] as const)
    assert.ok(placesOf(db, via).some((p) => p.cell === cell.toLowerCase()), `${via} in ${cell}`);
});

test('s2391: the dreams, the attack and the freed Sleeper are as the retail files have them', { skip }, async () => {
  const { db } = await retail(), { DRALAS: D, ZOMBIE } = await load(), s = code(String(db.scripts.get('sleepers')));
  srcMatch(s, /A1_6_AddhiranirrInformant >= 45 \)\s+if \( GetJournalIndex A1_Dreams < 5 \)/i);
  srcMatch(s, /A1_10_MehraMilo >= 50 \)\s+if \( GetJournalIndex A1_Dreams < 10 \)/i);
  srcMatch(s, /GetJournalIndex A2_2_6thHouse < 50 \)\s+return/i);
  srcMatch(s, /Journal A1_SleepersAwake 3/i);
  srcMatch(s, new RegExp(`PlaceAtPC ${ZOMBIE} 1 128 1`, 'i'));
  srcMatch(code(String(db.scripts.get('dbattackscript'))), /GetJournalIndex TR_dbAttack >= 50 \)\s+return/i);
  standsAt(db, D.rec, D.cell, [D.at.x, D.at.y, D.at.z]);
  lineWrites(db, D.topic, D.FREED, D.rec, D.quest, 1);
  srcMatch(infoOf(db, D.topic, D.FREED)!.result, /player->ModReputation 1/i);
  assert.ok(infoOf(db, D.topic, D.FREED)!.conds.some((c) => c.name === 'c3_destroydagoth' && c.value === 50));
  for (const id of [D.AGAIN, ...D.BOUND]) { const i = infoOf(db, D.topic, id)!; assert.equal(i.actor?.toLowerCase(), D.rec, id); assert.doesNotMatch(code(i.result), /Journal|ModReputation/i, id); }
  assert.ok(infoOf(db, D.topic, D.AGAIN)!.conds.some((c) => c.name === D.quest && c.value === 1));
});
