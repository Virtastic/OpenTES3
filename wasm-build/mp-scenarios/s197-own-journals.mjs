// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s197: TWO PLAYERS, ONE QUEST, TWO STORIES (OT3-51; gate module 07, QA-PLAYTEST-V2 section 1).
// v2's core promise: every character keeps its own journal. A and B are on the same quest
// (MS_FargothRing, Morrowind.esm) at DIFFERENT stages, both advance through the engine's own
// journal path (setJournalIndex -> onQuestUpdate -> JournalEntry) and both finish, and at every
// step the other player's ENGINE journal (types.Player.quests, not the Lua cache) stays exactly
// where it was. That is what the server's journal() does since OT3-51: the entry is filed on the
// writer's own character doc and relayed to NOBODY (core/quests.ts, "never relayed"). The two
// are not in a party, so OT3-90's party credit cannot move anyone either.
//
// Asserted, in order:
//   1. A at 10, B at 50: neither sees the other's stage.
//   2. A reaches 50 (B's stage): B's journal does not move, B originated nothing new.
//   3. B finishes (100): A stays at 50.
//   4. A finishes (100): B is still 100 (it did not regress or re-receive anything).
//   5. Each journalSent counts only that player's own writes (no echo).
//   6. players.db: each character doc holds only its own stages (the server's record, so a
//      relog cannot hand one player the other's log).
//
// Replaces s60-journal, which asserted the v1 SHARED journal (RETIRED.md).
// RETAIL DATA REQUIRED: the Example Suite has no Journal dialogue records.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP = 20_000;
const SETTLE_MS = 4_000; // proving that NOTHING arrives
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const QUEST = 'ms_fargothring';

const stageExpr = (stage) =>
  `Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(QUEST)}&&v===${stage})`;
const stageOf = async (c) => {
  const j = JSON.parse(await c.eval('window.omw.state.journalEngine||"{}"'));
  for (const [k, v] of Object.entries(j)) if (k.toLowerCase() === QUEST) return v;
  return undefined;
};
const sent = async (c) => Number(await c.eval('window.omw.state.journalSent'));

// The character docs, keyed by nothing we know up front: return every doc's stage for QUEST.
function docStages(ctx) {
  try {
    const db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'), { readOnly: true });
    const rows = db.prepare('SELECT doc FROM players').all();
    db.close();
    return rows.map((r) => JSON.parse(r.doc)).filter((d) => d.journal && QUEST in d.journal)
      .map((d) => ({ stage: d.journal[QUEST], log: (d.journalLog ?? []).filter((e) => e.q === QUEST).map((e) => e.i) }));
  } catch (e) { return [{ error: e.message }]; }
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required for journal quests)');
    return;
  }
  const [a, b] = await Promise.all([ctx.launchClient('own-a', '', BOOT), ctx.launchClient('own-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name} consumed JournalSync`);
  assert.equal(await stageOf(a), undefined, 'a fresh character starts without the quest');
  assert.equal(await stageOf(b), undefined, 'a fresh character starts without the quest');

  // 1. Different stages of the same quest.
  await a.cmd(`quest:${QUEST}:10`);
  await b.cmd(`quest:${QUEST}:50`);
  await a.waitFor(stageExpr(10), STEP, 'A reached 10');
  await b.waitFor(stageExpr(50), STEP, 'B reached 50');
  await ctx.sleep(SETTLE_MS);
  assert.equal(await stageOf(a), 10, "B's stage 50 reached A's journal (journals are per character, OT3-51)");
  assert.equal(await stageOf(b), 50, "A's stage 10 reached B's journal");
  const [sa1, sb1] = [await sent(a), await sent(b)];
  ctx.log(`ok: A at 10, B at 50, neither moved (journalSent A=${sa1} B=${sb1})`);

  // 2. A catches up to B's stage: B must not hear it (an echo would also bump B's journalSent).
  await a.cmd(`quest:${QUEST}:50`);
  await a.waitFor(stageExpr(50), STEP, 'A reached 50');
  await ctx.sleep(SETTLE_MS);
  assert.equal(await stageOf(b), 50, 'B moved when A advanced');
  assert.equal(await sent(b), sb1, 'B originated a JournalEntry it did not write (echo of an inbound entry)');
  ctx.log('ok: A advanced to 50; B untouched');

  // 3. B finishes first: A stays behind.
  await b.cmd(`quest:${QUEST}:100`);
  await b.waitFor(stageExpr(100), STEP, 'B finished (100)');
  await ctx.sleep(SETTLE_MS);
  assert.equal(await stageOf(a), 50, "B finishing the quest moved A's journal");
  ctx.log('ok: B finished; A still at 50');

  // 4. A finishes too, on its own.
  await a.cmd(`quest:${QUEST}:100`);
  await a.waitFor(stageExpr(100), STEP, 'A finished (100)');
  await ctx.sleep(SETTLE_MS);
  assert.equal(await stageOf(b), 100, 'B drifted after A finished');

  // 5. Each client sent exactly its own writes: A 3 (10, 50, 100), B 2 (50, 100).
  const [sa, sb] = [await sent(a), await sent(b)];
  ctx.log(`journalSent: A=${sa} B=${sb}`);
  assert.equal(sa - sa1, 2, `A should have sent 2 entries after the first (50, 100), sent ${sa - sa1}`);
  assert.equal(sb - sb1, 1, `B should have sent 1 entry after the first (100), sent ${sb - sb1}`);

  // 6. The server's record: two docs, each with ONLY its own stages in its dated log. The
  // journal write is debounced, so poll briefly for both docs to reach 100.
  let docs = [];
  for (const until = Date.now() + 30_000; Date.now() < until; await ctx.sleep(1_000)) {
    docs = docStages(ctx);
    if (docs.length === 2 && docs.every((d) => d.stage === 100)) break;
  }
  ctx.log(`docs: ${JSON.stringify(docs)}`);
  assert.equal(docs.length, 2, 'expected two character docs holding the quest');
  const logs = docs.map((d) => JSON.stringify(d.log)).sort();
  assert.deepEqual(logs, [JSON.stringify([10, 50, 100]), JSON.stringify([50, 100])].sort(),
    "a character's dated journal log holds a stage only the other player wrote");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: same quest, different stages, both finished, journals never crossed');
}
