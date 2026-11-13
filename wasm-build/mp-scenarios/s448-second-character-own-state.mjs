// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s448: A SECOND CHARACTER ON ONE ACCOUNT HAS ITS OWN STATE. Ticket OT3-439 ("second
// character"); OT3-51 (per-character record), s53 (slots exist, a switch lands on the new
// character and back). s53 stops at "the ids flip". This is the journey: you play one
// character, you make another, and nothing of the first leaks into the second.
//
// What it proves:
//   1. Character 1 gets a story-global marker (FreedSlavesCounter = 41) and a journal stage
//      (fg_rathunt 10), and gold in the pack.
//   2. A second slot is created in-world and switched to: the new character has NEITHER marker
//      (global back at its default, no fg_rathunt stage, no gold from character 1).
//   3. Character 2 gets its own marker (FreedSlavesCounter = 42) and stage (fg_rathunt 50).
//   4. Back on character 1: its marker 41, stage 10 and gold are still there, none of 2's.
//   5. THE SERVER'S RECORD (players.db): two stored characters under the account, one with
//      marker 41 / stage 10 and one with 42 / 50.
// THE HOOKS, plainly: gvar:, quest: and give: are the harness hooks (the values, not the
// separation, are what they set); charcreate:/charswitch: are the Characters tab's own commands
// (the tab is not driven by clicks here: s53 sends the same commands).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - after a switch (page reload) the client re-syncs the journal and globals mirrors, so the
//     scenario waits for journalSynced and a non-empty globals mirror before reading.
//   - a retail marker global (FreedSlavesCounter) exists for the retail boot.
// GATEWAY + the retail boot, no peer. Unrun at commit time.
import assert from 'node:assert/strict';
import { gatewayRules, grantLockerSession, startGatewayAndClient } from './_gateway.mjs';
import { RETAIL } from './_phase.mjs';
import { GOLD, STEP, LONG, countOf, docByGlobal, give, globalOf, hasExpr, pick, stageOf, storedDocs } from './_journey.mjs';

const GW_PORT = 19240;
export const bootTimeoutMs = 420_000;
export const serverRules = gatewayRules(GW_PORT);
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const MARK = 'FreedSlavesCounter', QUEST = 'fg_rathunt';

async function onCharacter(ctx, a, id, what) {
  await a.waitFor(`(window.omw.state.characterId||'') === ${JSON.stringify(id)}`, LONG, `${what}: the session landed on character ${id}`);
  await a.waitFor('window.omw.state.state === "Joined"', 120_000, `${what}: Joined`);
  await a.waitFor('window.omw.state.journalSynced === "true"', LONG, `${what}: journal synced`);
  await a.waitFor('(window.omw.state.globalVars||"") !== ""', LONG, `${what}: globals mirror live`);
  await ctx.sleep(4_000);
}
async function mark(a, value, stage) {
  await a.cmd(`gvar:${MARK}:${value}`);
  await a.waitFor(hasExpr('globalVars', MARK, value), STEP, `marker global ${value}`);
  await a.cmd(`quest:${QUEST}:${stage}`);
  await a.waitFor(hasExpr('journalEngine', QUEST, stage), STEP, `journal ${QUEST} ${stage}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const gw = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'two-chars', boot: BOOT });
  const a = gw.client;
  try {
    await a.waitFor("(window.omw.state.characterId||'') !== ''", STEP, 'Welcome carried a characterId');
    const first = String(await a.eval('window.omw.state.characterId'));
    await a.waitFor('window.omw.state.journalSynced === "true"', LONG, 'journal synced');
    await a.waitFor('(window.omw.state.globalVars||"") !== ""', LONG, 'globals mirror live');

    // --- 1. character 1's own state.
    await mark(a, 41, 10);
    await give(ctx, a, GOLD, 5);
    const gold1 = await countOf(a, GOLD);
    await ctx.sleep(6_000); // the globals, journal and inventory diffs reach the server

    // --- 2. a second character: fresh.
    await a.eval("window.omw.send('charcreate:Drelas Arano')");
    await a.waitFor("window.omw.state.characterCount === '2'", STEP, 'second slot appears');
    const second = JSON.parse(String(await a.eval('window.omw.state.characters'))).find((c) => c.name === 'Drelas Arano');
    assert.ok(second && second.id !== first, 'the created slot is missing from the list');
    await grantLockerSession(a, GW_PORT, gw.account);
    await a.eval(`window.omw.send('charswitch:${second.id}')`);
    await onCharacter(ctx, a, second.id, 'character 2');
    assert.notEqual(await globalOf(a, MARK), 41, "character 2 starts with character 1's marker global");
    assert.equal(await stageOf(a, QUEST), undefined, "character 2 starts with character 1's journal stage");
    assert.ok(await countOf(a, GOLD) < gold1, "character 2 starts with character 1's gold");
    ctx.log('ok: the second character is fresh');

    // --- 3. character 2's own state.
    await mark(a, 42, 50);
    await ctx.sleep(6_000);

    // --- 4. back on character 1.
    await grantLockerSession(a, GW_PORT, gw.account);
    await a.eval(`window.omw.send('charswitch:${first}')`);
    await onCharacter(ctx, a, first, 'character 1 again');
    assert.equal(await globalOf(a, MARK), 41, `character 1 came back with marker ${await globalOf(a, MARK)}, not 41`);
    assert.equal(await stageOf(a, QUEST), 10, `character 1 came back with ${QUEST} at ${await stageOf(a, QUEST)}, not 10`);
    assert.equal(await countOf(a, GOLD), gold1, "character 1's gold changed across the two switches");
    ctx.log('ok: character 1 kept its own marker, stage and gold');

    // --- 5. the server's record.
    const d1 = await docByGlobal(ctx, MARK, 41), d2 = await docByGlobal(ctx, MARK, 42);
    assert.ok(d1, "no stored character holds character 1's marker 41");
    assert.ok(d2, "no stored character holds character 2's marker 42");
    assert.notEqual(d1, d2, 'both markers are in one stored document');
    assert.equal(pick(d1.journal ?? {}, QUEST), 10, "character 1's stored journal is not at 10");
    assert.equal(pick(d2.journal ?? {}, QUEST), 50, "character 2's stored journal is not at 50");
    ctx.log(`stored characters in players.db: ${(await storedDocs(ctx)).length}`);
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
    ctx.log('PASS: two characters on one account keep their own marker, journal and pack, in the client and in the server record');
  } finally {
    gw.stop();
  }
}
