// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s429: TWO CHARACTERS, ONE QUEST ITEM. Each finds their own copy in the same chest and on the
// same body. Ticket OT3-158 (journey scenarios); audit findings OT3-337 (a co-fighter never gets
// Sunder) and OT3-338 (a proof item on a body cannot be looted by the second player); the
// quest-item table derived from the game data (server/tools/quest-items.mjs, fix-worldevents).
// s320 proves two players can both loot an ordinary fresh barrel; s209 proves a quest GIFT is
// per character. Nothing proved the case every shared quest hits: one unique item, two players
// who both need it.
//
// THE TABLE. A harness server has no content-table.json, so its quest-item set is the eight
// hand-listed defaults and neither item below is in it. The scenario writes the REAL table for
// this run (gen-content-table.mjs over play/mwdata, the tool the image build runs: questItems,
// questCarriers, questContainers) into the server's data dir and restarts the server before
// anyone joins; the server's content_table.loaded line must then report the derived set.
//
// WHAT WAS CHOSEN, AND WHY (the audit names Dagoth Vemyn / Sunder and com_chest_02_helvi; both
// are deep in the game: Vemynal is a Sixth House citadel, the chest is in Caldera's Governor's
// Hall, behind locks and guards). The generator's output on retail data was searched for the
// nearest equivalents to a start cell:
//   - CONTAINER `chargen barrel fatigue` in Seyda Neen (-2,-9), the barrel in the census
//     courtyard: questContainers lists it for `ring_keley` (the Engraved Ring of Healing,
//     Fargoth's ring: ms_fargothring checks it; one copy placed in the world).
//   - HOSTILE NPC `tanisie verethi` in Addamasartus, the cave beside Seyda Neen (Fight 90,
//     level 1): questCarriers lists her for `key_addamasartusslaves_01` (the slaves' key).
// Both are checked against the generated table at run time; if the data disagrees the scenario
// stops with that as the reason.
//
// What it proves:
//   1. CONTAINER. A takes the ring from the barrel (loot: hook: the barrel is activated, the
//      item moves into the pack locally and the container diff reports it, as the game window
//      does). B then takes the ring from THE SAME barrel. Both hold exactly one more ring 8 s
//      later and still 10 s after that; no take was refused on either client.
//   2. BODY. Both walk into the cave. A kills the slaver (hitn: relay hook); both see her dead.
//      A takes the key from the body, then B takes the key from the same body: both hold one,
//      it stays, nothing was refused. B is not in A's party and never hit her.
// NOT COVERED: that the same character cannot take a second copy after a relog (the per-
// character copy loses it, worldstate.ts) -- unit-tested in server/test, not asserted here.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the barrel still holds the ring on a `?start=` character's engine and in the holder's seed
//     (the chargen sequence that normally hands it over is bypassed by ?start=).
//   - B's own engine still shows the item in its copy of the barrel/body after A's take (a
//     per-character take is relayed to nobody), so B's local move has something to move.
//   - the unique-actor strip (ActorStripLoot keep list) leaves the key on the body on both
//     engines; if B's body is empty the failure names it.
//   - neither player dies to the other two slavers meanwhile (two +60 health steps first).
// SERVER CONFIG: the generated content-table.json (written by the scenario, then a restart);
// the server's own sim peer (managedPeer: the cave is an interior); [rules] respawnCellKey = "".
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT, deadExpr, killUntil } from './_phase.mjs';
import { CAVE, STEP, LONG, cellOf, countOf, countUntil, enterCave, srv, toughen } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const BARREL = { id: 'chargen barrel fatigue', item: 'ring_keley', at: { x: -10700, y: -71800, z: 200 }, cell: '-2,-9' };
const BODY = { id: 'tanisie verethi', item: 'key_addamasartusslaves_01' };

/** The real content table for this run's server; returns the parsed doc. */
function writeContentTable(ctx) {
  const data = join(ROOT, 'play', 'mwdata');
  const esms = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(data, f)).filter((p) => existsSync(p));
  const out = join(ctx.serverDataDir, 'content-table.json');
  execFileSync(process.execPath, [join(ROOT, 'server', 'tools', 'gen-content-table.mjs'), '--out', out, ...esms], { stdio: 'pipe' });
  return JSON.parse(readFileSync(out, 'utf8'));
}
const refused = (c) => c.logMatches(/\[mp\] container op rejected/);

/** `c` takes `item` out of the nearest `rec` (a container, or a dead actor) and keeps it. */
async function takeAndKeep(ctx, c, who, rec, item) {
  const had = await countOf(c, item);
  const refusedBefore = refused(c).length;
  await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
  await c.cmd(`loot:${rec}:${item}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${who}: the loot: hook never answered for ${rec} (lootTest mirror)`);
  const res = String(await c.eval('window.omw.state.lootTest'));
  assert.notEqual(res, 'no-corpse', `${who}: there is no ${rec} (container or body) in ${who}'s cell "${await cellOf(c)}"`);
  assert.equal(res, 'moved:1', `${who}: ${who}'s own copy of ${rec} did not hold a ${item} to take (loot: answered "${res}"): the item is not there for a second character`);
  const now = await countUntil(ctx, c, item, (n) => n === had + 1, 8_000);
  assert.equal(now, had + 1, `${who}: holds ${now} ${item} right after taking it from ${rec} (had ${had})`);
  await ctx.sleep(10_000); // the server's answer and any undo have landed
  assert.equal(await countOf(c, item), had + 1, `${who}: the ${item} taken from ${rec} was taken back (count ${await countOf(c, item)}, expected ${had + 1})`);
  assert.equal(refused(c).length, refusedBefore, `${who}: the take of ${item} from ${rec} was refused: ${refused(c).slice(-2).join(' | ')}`);
  ctx.log(`ok: ${who} took the ${item} from ${rec} and kept it`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // --- the real quest-item table, then a restart so the server boots with it.
  const table = writeContentTable(ctx);
  assert.ok((table.questContainers?.[BARREL.id] ?? []).includes(BARREL.item), `SCENARIO ASSUMPTION: the generated table does not list ${BARREL.item} in ${BARREL.id} (questContainers: ${JSON.stringify(table.questContainers?.[BARREL.id] ?? null)})`);
  assert.ok((table.questCarriers?.[BODY.id] ?? []).includes(BODY.item), `SCENARIO ASSUMPTION: the generated table does not list ${BODY.item} on ${BODY.id} (questCarriers: ${JSON.stringify(table.questCarriers?.[BODY.id] ?? null)})`);
  await ctx.serverRestart({ downMs: 1_000 });
  const loaded = srv(ctx, 'content_table.loaded').at(-1);
  ctx.log(`content table: ${JSON.stringify(loaded ?? null)}`);
  assert.ok(loaded && Number(loaded.questItems) >= table.questItems.length, `the restarted server did not load the generated table (${table.questItems.length} quest items written; content_table.loaded says ${JSON.stringify(loaded ?? null)})`);

  const a = await ctx.launchClient('qi2-a', '', BOOT);
  const b = await ctx.launchClient('qi2-b', '', BOOT);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: Seyda Neen is peer-held (puppetedActors)`);

  // --- 1. the same barrel, one ring each.
  for (const c of [a, b]) {
    await c.cmd(`snapto:${BARREL.at.x},${BARREL.at.y},${BARREL.at.z}`);
    await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(BARREL.cell)}`, STEP, `${c.name}: not in ${BARREL.cell} beside the barrel after snapto:`);
  }
  await ctx.sleep(2_000);
  await takeAndKeep(ctx, a, 'A', BARREL.id, BARREL.item);
  await takeAndKeep(ctx, b, 'B', BARREL.id, BARREL.item);
  ctx.log('ok: both characters took their own ring from the same barrel');

  // --- 2. the same body, one key each.
  await Promise.all([toughen(ctx, a), toughen(ctx, b)]);
  await enterCave(ctx, a);
  await enterCave(ctx, b);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: ${CAVE.cell} is simulated (the managed peer holds the room)`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(BODY.id)}]`, LONG, `${c.name} does not see ${BODY.id} in ${CAVE.cell}`);
  }
  const n = (await killUntil(ctx, a, BODY.id, { dmg: 40, budgetMs: 120_000 })).n /* OT3-756: seen alive then gone counts (the private corpse is hidden fast) */;
  assert.ok(n >= 0, `${BODY.id} never died on A's screen from A's blows (hitn: hook)`);
  await b.waitFor(deadExpr(BODY.id), STEP, `B does not see ${BODY.id} dead: the death was not shared (a private fight?), so there is no common body`);
  ctx.log(`A killed ${BODY.id} in ${n} blow(s); B sees the body`);
  await ctx.sleep(3_000); // the unique-actor strip and the holder's corpse seed have landed
  await takeAndKeep(ctx, a, 'A', BODY.id, BODY.item);
  await takeAndKeep(ctx, b, 'B', BODY.id, BODY.item);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two characters each took the one quest item from the same fresh container and from the same hostile body');
}
