// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-659: the quest stages s198-party-kill-credit writes, replayed against the server.
// Release sweep 5 (phase tables on, as in production) failed the gate scenario with "stage 50: B
// should be paid 60, got 0". The server was right: helper gold is paid only for a stage the quest
// tables list (OT3-584), ms_lookout's stages are 10 20 30 40 100, and the scenario's daily-cap
// loop counted it up 50, 60, ... 110. In that same run B was paid 60 and C 40 at the real stages.
// This replays the scenario's own exports through Quests + HelperRewards wired as server.ts wires
// them with the tables loaded, so a scenario stage no content has fails here in a second, not
// four minutes into a sweep.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Quests } from '../src/core/quests';
import { HelperRewards, HELPER_GOLD, MENTOR_BONUS_GOLD, HELPER_DAILY_CAP } from '../src/core/helperrewards';
import { buildEffectTables } from '../src/phase/effectcheck';
import { PlayerStore } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import type { Player, Roster } from '../src/core/players';
import { tmpDataDir } from './helpers';

const ROOT = join(import.meta.dirname, '..', '..');
const SCENARIO = join(ROOT, 'wasm-build', 'mp-scenarios', 's198-party-kill-credit.mjs');
const opts = existsSync(SCENARIO) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const MWDATA = process.env.MWDATA_DIR ?? process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata');

// The journal records of the two quests the scenario writes, as phase-quests.json lists them
// (Morrowind.esm). The last test checks this against the retail data when it is on the box.
const RETAIL_STAGES: Record<string, number[]> = {
  ms_lookout: [10, 20, 30, 40, 100],
  mv_bountyhunter: [10, 20, 30, 40, 50, 60, 65, 70, 80, 90, 100, 110, 120, 130, 140],
};
const MENTOR = HELPER_GOLD + MENTOR_BONUS_GOLD;

interface Plan { QUEST: string; HELPED_STAGES: number[]; CAP_QUEST: string; CAP_STAGES: number[] }
const plan = async (): Promise<Plan> => await import(pathToFileURL(SCENARIO).href) as Plan;

/** s198's party: A level 1 (the writer), B level 10 and on no quest, C level 1; all co-present. */
function party() {
  const dir = tmpDataDir();
  const players = new PlayerStore(dir, 'w1');
  const cells = new CellStore(dir);
  const list: Player[] = [];
  const mk = (acct: string): Player => {
    const p = { id: list.length + 1, name: acct, accountKey: acct, charId: acct, rank: 0, inWorld: true, cellKey: '-2,-7',
      lastInputAt: Date.now(), peer: { sendEvent: () => undefined } } as unknown as Player;
    list.push(p);
    return p;
  };
  const gold: Record<string, number> = { a: 0, b: 0, c: 0 };
  const levels: Record<string, number> = { a: 1, b: 10, c: 1 };
  const helper = new HelperRewards({
    now: () => Date.now(), levelOf: (p) => levels[p.name] ?? 1, mentorOk: () => true,
    give: (p, n) => { gold[p.name] = (gold[p.name] ?? 0) + n; }, ledger: () => undefined,
  });
  // server.ts with the tables loaded: the scanner's stage lists, [] for a quest they do not have.
  const stages = buildEffectTables({ stages: {} }, Object.fromEntries(Object.entries(RETAIL_STAGES).map(([q, s]) => [q, { stages: s }]))).questStages;
  const quests = new Quests({
    roster: { inWorld: () => list, activeForAccount: (k: string) => list.find((p) => p.accountKey === k) } as unknown as Roster,
    cells, players, regressAllowed: () => false,
    partyMembers: () => ['a', 'b', 'c'],
    partyCreditRule: () => 'adjacent',
    helperReward: (w, h, q, i) => void helper.reward(w, h, q, i),
    questStages: (q) => stages.get(q) ?? [],
  });
  const a = mk('a'); mk('b'); mk('c');
  const entry = (questId: string, index: number) => new Map<string, unknown>([['questId', questId], ['index', index]]) as never;
  return {
    gold,
    /** A's own client reports a stage; returns what B and C were paid for it. */
    write(questId: string, index: number): { b: number; c: number } {
      const before = { ...gold };
      quests.handleEvent(a, 'JournalEntry', entry(questId, index));
      return { b: gold.b! - before.b!, c: gold.c! - before.c! };
    },
    setJournal: (acct: string, questId: string, idx: number) => players.update(acct, (d) => { (d.journal ??= {})[questId] = idx; }),
    stageOf: (acct: string, questId: string) => players.getCached(acct)?.journal?.[questId],
    close: async () => { await players.close(); await cells.close(); },
  };
}

test('s198: every stage the scenario writes pays the helpers it expects, up to the daily cap', opts, async () => {
  const { QUEST, HELPED_STAGES, CAP_QUEST, CAP_STAGES } = await plan();
  for (const [q, list] of [[QUEST, HELPED_STAGES], [CAP_QUEST, CAP_STAGES]] as const) {
    assert.ok(Array.isArray(list) && list.length > 0, `the scenario exports no stage list for ${q}`);
    for (const i of list) assert.ok(RETAIL_STAGES[q]?.includes(i), `s198 writes ${q} ${i}, a stage the content does not have: helper gold is not paid for it (OT3-584)`);
  }
  const w = party();
  w.setJournal('a', QUEST, 10); // the scenario's setup, written before the party exists
  w.setJournal('c', QUEST, 30);
  // 3. helper gold: B is not on the quest (and mentors a level 1), C is past the stage.
  assert.deepEqual(HELPED_STAGES, [20, 40], 'sections 3 and 4 are written for 20 (C past it) then 40 (C behind it)');
  let paid = w.write(QUEST, 20);
  assert.equal(paid.b, MENTOR, 'stage 20: B (L10, not on the quest, helping a L1)');
  assert.equal(paid.c, HELPER_GOLD, 'stage 20: C (past the stage)');
  assert.equal(w.stageOf('b', QUEST), undefined);
  assert.equal(w.stageOf('c', QUEST), 30);
  // 4. A passes C: C is credited the stage in its own journal, not paid.
  paid = w.write(QUEST, 40);
  assert.equal(paid.b, MENTOR, 'stage 40: B is still a helper');
  assert.equal(paid.c, 0, 'stage 40: C was credited, not paid');
  assert.equal(w.stageOf('c', QUEST), 40, "C's own journal moved to 40");
  // 5. the daily cap, as the scenario's loop walks it.
  const capStages = [...CAP_STAGES];
  while (w.gold.b! + MENTOR <= HELPER_DAILY_CAP) {
    assert.ok(capStages.length > 1, `CAP_STAGES runs out before the cap (B at ${w.gold.b}); the capped stage needs one more`);
    const stage = capStages.shift()!;
    paid = w.write(CAP_QUEST, stage);
    assert.equal(paid.b, MENTOR, `${CAP_QUEST} ${stage}: B should be paid ${MENTOR}`);
    assert.equal(paid.c, HELPER_GOLD, `${CAP_QUEST} ${stage}: C should be paid ${HELPER_GOLD}`);
  }
  const over = capStages.shift()!;
  paid = w.write(CAP_QUEST, over);
  assert.equal(paid.b, 0, `${CAP_QUEST} ${over}: B is at the daily cap (${w.gold.b} of ${HELPER_DAILY_CAP})`);
  assert.equal(paid.c, HELPER_GOLD, `${CAP_QUEST} ${over}: C is under its own cap and is still paid`);
  assert.equal(w.stageOf('b', CAP_QUEST), undefined, 'helper gold never writes the helper\'s journal');
  assert.equal(w.stageOf('c', CAP_QUEST), undefined);
  await w.close();
});

test('s198 before OT3-659: ms_lookout 50 is no stage of the quest, so the helper is paid nothing for it (sweep 5)', async () => {
  const w = party();
  w.setJournal('a', 'ms_lookout', 40);
  const paid = w.write('ms_lookout', 50);
  assert.equal(paid.b, 0, 'a made-up index paid the helper');
  assert.equal(w.write('ms_lookout', 100).b, MENTOR, 'the quest\'s next real stage does');
  await w.close();
});

test('the stage lists above are the retail journal records',
  existsSync(join(MWDATA, 'Morrowind.esm')) ? {} : { skip: 'no retail data (play/mwdata or MWDATA_DIR)' }, async () => {
  const scan = await import('../tools/scan-quests.mjs' as string) as {
    loadOrderFrom(dir: string): string[];
    load(files: string[]): { dials: Map<string, { id: string; type: number; infos: Map<string, { isName?: boolean; index: number }> }> };
  };
  const db = scan.load(scan.loadOrderFrom(MWDATA));
  for (const [q, want] of Object.entries(RETAIL_STAGES)) {
    const dial = [...db.dials.values()].find((d) => d.type === 4 && d.id === q);
    assert.ok(dial, `no journal record ${q} in the retail data`);
    const have = [...dial.infos.values()].filter((i) => !i.isName).map((i) => i.index).sort((x, y) => x - y);
    assert.equal(have.join(' '), want.join(' '), `${q}: the retail stages`);
  }
});

// OT3-997: gate g40b on 4a2a73a7 failed s198's step 3 with "walk:0,1 never moved the player 10 units":
// C was snapped onto the mark A and B stood on, and an actor overlapping another is stopped dead on
// every step towards it (actorconvexcallback.cpp), so B's walks north went nowhere. C joins off the
// mark, far enough that no two actor capsules (radius well under 64 u) can overlap.
test('s198: C joins the party beside the mark, never on the bodies already standing there', opts, async () => {
  const s = await import(pathToFileURL(SCENARIO).href);
  const src = (await import('node:fs')).readFileSync(SCENARIO, 'utf8');
  const spot = (src.match(/const SPOT = '(-?[\d.]+),(-?[\d.]+),/) ?? []).slice(1).map(Number);
  const c = String(s.C_SPOT).split(',').map(Number);
  assert.equal(spot.length, 2, 'SPOT is no longer an x,y,z literal');
  const [sx = NaN, sy = NaN] = spot, [cx = NaN, cy = NaN] = c;
  assert.ok(Math.hypot(cx - sx, cy - sy) >= 128, `C_SPOT ${s.C_SPOT} is within 128 u of the mark`);
  assert.equal(Math.floor(cx / 8192) + ',' + Math.floor(cy / 8192), '-2,-7', 'C_SPOT left cell -2,-7');
  srcMatch(src, /c\.cmd\('snapto:' \+ C_SPOT\)/, "C's step-3 snap is not C_SPOT");
  srcNoMatch(src, /c\.cmd\('snapto:' \+ SPOT\)/, 'C still snaps onto the mark');
});
