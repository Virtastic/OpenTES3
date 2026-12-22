// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2375: s2035 plays two friends through the people of five quests. This pins, without a browser, what it takes from the
// retail masters: every line is the first its speaker would say at that stage (tools/dialogue-filter.mjs) and does what the
// run waits for, everybody stands where the run looks and none of them attacks on sight, the doors lead where it walks, and
// the server's tables hold what each finding's rule reads. Skips without wasm-build/ or the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, code, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';

type P = { x: number; y: number; z: number };
type Scen = Record<'MARKET' | 'PIT' | 'SAVILE' | 'FALURA' | 'SLAVE' | 'PITMATE' | 'BRIDE' | 'SHIRT' | 'SHRINE' | 'CARNIUS' | 'ORE' | 'EEC' | 'COLONY' | 'VERESA'
  | 'FALCO' | 'THRONE' | 'KING' | 'DUEL' | 'BAZAAR' | 'SELLER' | 'RAT', string> & Record<'CARNIUS_AT' | 'POST' | 'KING_AT' | 'SELLER_AT', P> & {
  AT: Record<'savile' | 'outside' | 'inside' | 'sold', P>; PRESENTS: string[]; PRICE: number; RAT_PRICE: number;
  LINES: Record<string, [string, string, string]>; CHOICE: Record<'go' | 'stay' | 'onStay' | 'buy' | 'rat', number>; STAGES: [string, number][] };
type State = { journal?: Record<string, number>; items?: Record<string, number>; factions?: Record<string, number>; locals?: Record<string, number>; choice?: number; globals?: Record<string, number>; dead?: Record<string, number> };
type Ans = { info: string | null; result?: string; unsure: { id: string; why: string }[] };

const FILE = scenarioFile('s2035');
const gone = skipWithout(FILE);
const skip = gone || (MW && ['Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(MW!, f))) ? false : 'no retail Tribunal.esm + Bloodmoon.esm');
const scen = async () => await scenarioExports(FILE!) as unknown as Scen;
const near = (p: P, q: number[]) => Math.hypot(p.x - q[0]!, p.y - q[1]!, p.z - q[2]!);

test('s2035: on the managed peer, with script classes and a JOURNEY.md row', { skip: gone }, async () => {
  const m = await scenarioExports(FILE!);
  assert.equal(m['managedPeer'], true);
  srcMatch(String(m['serverRules']), /scriptClasses = true/);
  srcMatch(journeyText(), journeyRow('s2035'), 'JOURNEY.md has the row');
});

test('s2035: every line is the one its speaker says there, and does what the run waits for', { skip }, async () => {
  const m = await scen();
  const f = await import('../tools/dialogue-filter.mjs' as string) as { loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => Ans };
  const D = f.loadDialogue(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((x) => join(MW!, x)));
  const base = Object.fromEntries(m.STAGES); // the last stage of each quest stands
  const says = (key: string, cell: string, state: State): string => {
    const [npc, topic, info] = m.LINES[key]!;
    const r = f.answer(D, { npc, topic, cell, state: { ...state, journal: { ...base, ...state.journal } } });
    assert.equal(r.info, info, `${key}: ${npc} on "${topic}" (${JSON.stringify(r.unsure)})`);
    return code(r.result ?? '');
  };
  const gifts = says('presents', 'Tel Aruhn', { items: Object.fromEntries(m.PRESENTS.map((i) => [i, 1])) });
  for (const i of m.PRESENTS) {
    srcMatch(gifts, new RegExp(`player->removeitem "?${i}"? 1`, 'i'));
    srcMatch(gifts, new RegExp(`^\\s*additem "?${i}"? 1`, 'im'), `she gets the ${i}`);
  }
  srcMatch(gifts, /Journal "?B3_ZainabBride"? 45/i);
  const at45 = { [m.BRIDE]: 45 };
  const menu = says('walkAsk', 'Tel Aruhn', { journal: at45, locals: { follownow: 0 } });
  srcMatch(menu, new RegExp(`accompany me[^"]*" ${m.CHOICE.go}, "[^"]*wait here[^"]*" ${m.CHOICE.stay}`, 'i'));
  srcMatch(says('walkGo', 'Tel Aruhn', { journal: at45, locals: { follownow: 0 }, choice: m.CHOICE.go }), /^\s*AiFollowCell Player "Zainab Camp/im);
  srcMatch(says('walkStay', 'Tel Aruhn', { journal: at45, locals: { follownow: 0 }, choice: m.CHOICE.stay }), /^\s*AiWander 0/im);
  srcMatch(says('onAsk', 'Tel Aruhn', { journal: at45, locals: { follownow: 1 } }), new RegExp(`wait here[^"]*" ${m.CHOICE.onStay}`, 'i'));
  srcMatch(says('onStay', 'Tel Aruhn', { journal: at45, locals: { follownow: 1 }, choice: m.CHOICE.onStay }), /^\s*AiWander 0/im);
  srcMatch(says('saleAsk', 'Tel Aruhn', { items: { gold_001: m.PRICE } }), new RegExp(`Buy the slave\\." ${m.CHOICE.buy}`, 'i'));
  const sale = says('sale', 'Tel Aruhn', { items: { gold_001: m.PRICE }, choice: m.CHOICE.buy });
  srcMatch(sale, new RegExp(`Player->RemoveItem Gold_001 ${m.PRICE}`, 'i'));
  srcMatch(sale, new RegExp(`"${m.SLAVE}"->PositionCell ${m.AT.sold.x} ${m.AT.sold.y} ${m.AT.sold.z} \\d+ "${m.PIT}"[\\s\\S]*Set "${m.SLAVE}"\\.slaveStatus to 2`, 'i'));
  srcMatch(says('ore', m.SHRINE, { items: { [m.ORE]: 5 }, factions: { [m.EEC]: 0 } }), /Journal CO_1 50[\s\S]*StartScript ColonyTimer/i);
  srcMatch(says('duel', m.THRONE, {}), /Journal TR_Champion 20[\s\S]*StartScript KarrodMovement/i);
  assert.notEqual(f.answer(D, { npc: m.KING, topic: m.LINES['duel']![1], cell: m.THRONE, state: { journal: { ...base, [m.DUEL]: 20 } } }).info, m.LINES['duel']![2],
    'a friend moved to 20 does not hear the line that starts the duel');
  srcMatch(says('petAsk', m.BAZAAR, {}), new RegExp(`buy a rat\\." ${m.CHOICE.rat}`, 'i'));
  const rat = says('rat', m.BAZAAR, { items: { gold_001: m.RAT_PRICE }, choice: m.CHOICE.rat });
  srcMatch(rat, new RegExp(`PlaceAtPC,? ${m.RAT}`, 'i'));
  srcMatch(rat, new RegExp(`RemoveItem Gold_001 ${m.RAT_PRICE}`, 'i'));
});

test('s2035: the people, their tempers and the doors', { skip }, async () => {
  const m = await scen(), { db, doors, items } = await retail();
  for (const [rec, cell, spot, r] of [[m.SAVILE, m.MARKET, m.AT.savile, 200], [m.CARNIUS, m.SHRINE, m.CARNIUS_AT, 200], [m.KING, m.THRONE, m.KING_AT, 200],
    [m.SELLER, m.BAZAAR, m.SELLER_AT, 200], [m.FALCO, m.COLONY, null, 0], [m.VERESA, m.COLONY, m.POST, 6000], [m.FALURA, m.MARKET, m.AT.outside, 700],
    [m.SLAVE, m.PIT, null, 0], [m.PITMATE, m.PIT, null, 0]] as const) {
    const p = placesOf(db, rec);
    assert.equal(p.length, 1, `${rec} is placed once`);
    assert.equal(p[0]!.cell.toLowerCase(), cell.toLowerCase(), rec);
    if (spot) assert.ok(near(spot, p[0]!.pos!) <= r, `${rec} is ${Math.round(near(spot, p[0]!.pos!))} u from the spot the run uses`);
  }
  assert.ok(!items.get(m.FALURA)!.items.includes(m.SHIRT), 'the shirt she has afterwards is the present');
  // door:enter takes the nearest load door.
  const leads = (cell: string, p: P) => doors.filter((d) => d.cell === cell.toLowerCase()).sort((x, y) => near(p, x.pos) - near(p, y.pos))[0]!;
  const down = leads(m.MARKET, m.AT.outside), up = leads(m.PIT, m.AT.inside);
  assert.equal(down.dest, m.PIT.toLowerCase());
  assert.ok(near(m.AT.inside, down.arrive) < 5, 'the way in ends at AT.inside');
  assert.equal(up.dest, m.MARKET);
  assert.ok(near(m.AT.outside, up.arrive) < 5, 'the way out ends at AT.outside');
  assert.ok(near(m.AT.sold, [m.AT.inside.x, m.AT.inside.y, m.AT.inside.z]) < 800, 'the slave is set down within reach of the door');
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; sub: (r: unknown, k: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const fight = new Map<string, number>(); let ratFollows = false;
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(join(MW!, f))) {
    if (r.type !== 'NPC_' && r.type !== 'CREA') continue;
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    const ai = sub(r, 'AIDT');
    if (ai) fight.set(id, ai.readUInt8(2));
    if (id === m.RAT) ratFollows = r.subs.some(([k, v]) => k === 'AI_F' && zstr(v.subarray(14, 46)).toLowerCase() === 'player');
  }
  for (const n of [m.SAVILE, m.FALURA, m.SLAVE, m.PITMATE, m.CARNIUS, m.VERESA, m.FALCO, m.KING, m.SELLER, m.RAT]) assert.ok(fight.get(n)! < 80, `${n} attacks nobody on sight (Fight ${fight.get(n)})`);
  assert.ok(ratFollows, 'the rat follows its buyer by its own record');
});

test('s2035: the scripts and the tables the findings are about', { skip }, async () => {
  const m = await scen(), { db, files } = await retail();
  srcMatch(code(scriptOn(db, m.SLAVE).text), /slaveStatus == 2 \)\s*if \( doOnce == 0 \)\s*AIFollow Player/i);
  srcMatch(code(scriptOn(db, m.VERESA).text), /ColonyState < 3 \)\s*if \( GetDisabled == 0 \)\s*Disable[\s\S]*ColonyState >= 3 \)\s*if \( GetDisabled == 1 \)/i);
  const timer = code(db.scripts.get('colonytimer')!);
  srcMatch(timer, /ColonyState == 0 \)\s*set ColonyState to 1/i);
  srcMatch(timer, /ColonyState == 4 \)[\s\S]*?dayspassed > 3 \)\s*set dayspassed to 0\s*set ColonyState to 5\s*Journal Colony_update 30/i);
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => Record<string, unknown> };
  const t = scan(files) as { quests: Record<string, { scripts?: Record<string, string[]>; clock?: Record<string, string>; journey?: number[]; stages: number[] }>; refEffects: { stages: Record<string, { op: string; target?: string }[]> } };
  assert.deepEqual(t.quests['co_1']!.scripts!['50'], ['colonytimer'], 'finding 466');
  assert.equal(t.quests['colony_update']!.clock!['30'], 'colonytimer', 'finding 468');
  assert.ok(t.quests[m.DUEL]!.journey!.includes(20), 'finding 467');
  assert.ok(t.refEffects.stages[`${m.BRIDE}:20`]!.some((e) => e.op === 'enable' && e.target === m.FALURA), 'stage 20 frees her');
  for (const [q, n] of m.STAGES) assert.ok(t.quests[q]!.stages.includes(n), `${q} ${n} is a stage`);
});
