// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 396): finding 395's sweep listed 23 stage rows whose writer sets its own local
// that another client script reads. Three classes are the party's own quest facts a credited friend
// needs to continue THEIR copy of the quest, so party credit mirrors the speaker's write of them
// (name@refKey, finding 395's path): the Telvanni councillors' mageMonopolyVote (CountMonopolyVotes
// counts them for HT_Monopoly), the stronghold wives' agreedWife (StrongholdWifeTeleport and Viras
// Guls), Gualtierus Spurius's fightmod (smugScript calms the smugglers after BM_Smugglers 93's
// deal). The rest (a mercenary contract, a duel's fight day, Heart-Fang's werewolf fight, the
// hunters' tracker, Taren's walk, the Bamz fight watcher) must NOT be copied: copying starts a
// contract, a fight or a scripted scene for someone who never agreed (doc 396).
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore -- a plain .mjs tool, no types
import { speakerCreditLocals } from '../tools/scan-quests.mjs';

const COUNT = `Begin CountMonopolyVotes
if ( "Miner Arobar".mageMonopolyVote == 1 )
\tSet MonopolyVotes to ( MonopolyVotes + 1 )
endif
End`;
const TELEPORT = `Begin StrongholdWifeTeleport
if ( "aryni orethi".agreedWife == 1 )
\t"aryni orethi"->PositionCell 100 310 -940 260 "Indarys Manor, Raram's House"
endif
End`;
const SMUG = `Begin smugScript
short fightOnce
if ( "gualtierus spurius".fightmod == 1 )
\tsetfight 30
endif
End`;
const CALVUS = `Begin Contract_Calvus
if ( "Calvus Horatius".Contract_Calvus == 1)
\tset setup to 1
endif
End`;
const BAR = `Begin barAssScript
if ( DaysPassed > "King Hlaalu Helseth".FightDay )
\tset dayCheck to 1
endif
End`;
const CHEST = `Begin hircinechestScript
if ( "tharsten heart-fang2".fangtalk == 0 )
\tset "tharsten heart-fang2".fangtalk to 1
endif
End`;

const info = (q: string, i: number, local: string, src: string) =>
  [`${q}:${i}`, { quest: q, index: i, effects: [{ op: 'set', args: [local, '1'], source: src }] }] as const;
const stages = Object.fromEntries([
  info('ht_monopoly', 32, 'mageMonopolyVote', 'info:appeal to fairness:1'),
  info('hr_stronghold', 231, 'agreedWife', 'info:need wives:2'),
  info('bm_smugglers', 93, 'fightmod', 'info:make a deal:3'),
  info('merc_calvus', 1, 'Contract_Calvus', 'info:available for hire:4'),
  info('tr_champion', 20, 'FightDay', 'info:fight my champion:5'),
  info('bm_wildhunt', 64, 'fangtalk', 'info:fight through:6'),
]);
const infoActor = new Map([
  ['info:appeal to fairness:1', 'miner arobar'], ['info:need wives:2', 'aryni orethi'], ['info:make a deal:3', 'gualtierus spurius'],
  ['info:available for hire:4', 'calvus horatius'], ['info:fight my champion:5', 'king hlaalu helseth'], ['info:fight through:6', 'tharsten heart-fang2'],
]);
const scripts = new Map([['countmonopolyvotes', COUNT], ['strongholdwifeteleport', TELEPORT], ['smugscript', SMUG], ['contract_calvus', CALVUS], ['barassscript', BAR], ['hircinechestscript', CHEST]]);
const classes = {
  countmonopolyvotes: { run: 'client', attachedTo: [] }, strongholdwifeteleport: { run: 'client', attachedTo: [] },
  smugscript: { run: 'client', attachedTo: ['smuggler1'] }, contract_calvus: { run: 'client', attachedTo: [] },
  barassscript: { run: 'client', attachedTo: ['active_assassin_unique'] }, hircinechestscript: { run: 'client', attachedTo: ['bm_hircine_chest'] },
};
const placed = new Map([
  ['c:10:0', { id: 'miner arobar', cell: 'sadrith mora, telvanni council house' }], ['c:11:0', { id: 'aryni orethi', cell: 'x' }],
  ['c:12:2', { id: 'gualtierus spurius', cell: 'y' }], ['c:13:0', { id: 'calvus horatius', cell: 'z' }],
  ['c:14:1', { id: 'king hlaalu helseth', cell: 'w' }], ['c:15:2', { id: 'tharsten heart-fang2', cell: 'v' }],
]);

test('finding 396: a vote, a wife\'s word and a smuggler\'s deal are credited with the stage (speaker\'s ref only)', () => {
  assert.equal(typeof speakerCreditLocals, 'function', 'scan-quests.mjs exports speakerCreditLocals');
  const out = speakerCreditLocals(stages, infoActor, scripts, classes, placed);
  assert.deepEqual(out.ht_monopoly, { 32: ['magemonopolyvote@c:10:0'] });
  assert.deepEqual(out.hr_stronghold, { 231: ['agreedwife@c:11:0'] });
  assert.deepEqual(out.bm_smugglers, { 93: ['fightmod@c:12:2'] });
});

test('finding 396: a mercenary contract, a duel day and a scripted fight\'s state are never credited', () => {
  const out = speakerCreditLocals(stages, infoActor, scripts, classes, placed);
  for (const q of ['merc_calvus', 'tr_champion', 'bm_wildhunt']) assert.equal(out[q], undefined, `${q} stays the writer's`);
});
