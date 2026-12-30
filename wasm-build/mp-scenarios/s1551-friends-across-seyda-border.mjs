// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1551 (OT3-1063, findings 103-106): TWO FRIENDS EITHER SIDE OF SEYDA NEEN'S CELL BORDER.
// Seyda Neen straddles exterior cells -2,-9 and -1,-9 (the border is x = -8192). Friends a metre
// apart across it were "not together" wherever a check took the same cellKey as proximity:
//   - finding 103 (OT3-1559, server): a trade or duel ask was refused too_far;
//   - finding 104 (OT3-1560, client downed.lua): no revive prompt, a running hold cancelled too_far;
//   - finding 105 (OT3-1561, server): a notable item's party loot window skipped the friend;
//   - finding 106 (OT3-1562, client partyui.lua): no compass mark for the standing friend.
// What it proves, A on the -2,-9 side and B on the -1,-9 side, 60-160 u apart:
//   1. The duel ask across the border starts a duel (pvp.duel_start); B's blow downs A; B, still
//      on the -1,-9 side, is prompted, holds Activate, and the server logs downed.revived for A.
//   2. A and B party up. A loots a random_pos roll from the census courtyard barrel (made a
//      notable item for this run by an operator content-table.json) while B stands across the
//      border: the item's loot window (players.db lootWindows) names B as well as A.
//   3. Back at the border, A offers B the notable item through a real trade (ask, accept, offer,
//      lock, accept): the swap goes through (finding 103's ask, finding 105's window) and B holds
//      the item. B's compass strip draws A (finding 106; the hudCompassDrawn mirror).
// SERVER CONFIG: DOWNED_RULES (pvp, downed, reviveBy anyone) and an operator content-table.json
// whose notableItems are the random_pos roll's non-gold items, written before a restart.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM (unrun at commit time):
//   - snapto: to (-8250|-8110, -69250) lands both on dry ground (LAND ~570) east of Seyda Neen;
//     proof runs f694ab05 and 4af9ae17 (OT3-1564): at y -70600 the border is the bay's shore (LAND
//     below the water line), so A dropped into the water and drifted to x -8298..-8318 (z -85..-93).
//     A's settled spot is asserted near the border, and B kneels 10 u inside -1,-9;
//     the scenario asserts the cells after the settle and says where each stood;
//   - the per-character barrel copy's roll counts as the container's own items (worldstate.ts
//     noteLoot is not skipped as a "taking back what you stored");
//   - hitp: within a duel downs A with the party not yet formed (the duel comes first on purpose).
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRecords, zstr, sub } from '../../server/tools/esm-reader.mjs';
import { RETAIL, ROOT, acctName, partyUp } from './_phase.mjs';
import { DOWNED_RULES, BOOT, STEP, SPACE, duel, downA, downedOf, keysToGame, reviverState, serverEvents } from './_downed.mjs';
import { countOf, countUntil, srv, storedDocs, trade } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = DOWNED_RULES.replace('reviveHoldSec = 5', 'reviveHoldSec = 8');
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export const BORDER_X = -8192;
// OT3-1564 (proof run 4af9ae17, both tries: A at x -8298, z -93): y -70600 is the shore of the bay. Its
// LAND (Morrowind.esm VHGT) is -16 to -48 there, under the water at z 0: A dropped into the water and drifted
// west, and B stood on the rock terrain_rock_bc_18. y -69250 is dry ground on the hill: LAND 552 to 584 from
// x -8320 to -8064 (no cliff), the nearest reference is terrain_rock_bc_16 ~550 u north. The drop starts above it.
const Y = -69250;
export const A_AT = { x: -8250, y: Y, z: 900 }; // -2,-9, 58 u from the border, on dry ground
export const B_AT = { x: -8110, y: Y, z: 900 }; // -1,-9
const BARREL = 'chargen barrel fatigue';
const BARREL_AT = { x: -10700, y: -71800, z: 200 }; // s443's spot, in -2,-9
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
const poseOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')));
const nearExpr = (x, y, r) => `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${x}),p.y-(${y}))<${r};})()`;

/** The random_pos roll's non-gold items, read from Morrowind.esm. */
function randomPosItems() {
  for (const r of readRecords(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    if (r.type === 'LEVI' && zstr(sub(r, 'NAME')).toLowerCase() === 'random_pos') {
      return [...new Set(r.subs.filter(([k]) => k === 'INAM').map(([, v]) => zstr(v).toLowerCase()))].filter((id) => !id.startsWith('gold_'));
    }
  }
  return [];
}

async function snap(ctx, c, at, cell) {
  for (let i = 0; i < 3; i++) {
    await c.cmd(`snapto:${at.x},${at.y},${at.z}`);
    const ok = await c.waitFor(nearExpr(at.x, at.y, 60), STEP, `${c.name} snapped`).then(() => true, () => false);
    await ctx.sleep(3_000);
    if (ok && (await cellOf(c)) === cell) return;
  }
  assert.fail(`${c.name}: not in ${cell} at (${at.x},${at.y}) after snapto: (cell "${await cellOf(c)}", pose ${JSON.stringify(await poseOf(c))})`);
}

async function bothAtBorder(ctx, a, b) {
  await snap(ctx, a, A_AT, '-2,-9');
  await snap(ctx, b, B_AT, '-1,-9');
  const pa = await poseOf(a), pb = await poseOf(b);
  assert.ok(pa && pa.x > BORDER_X - 90, `SCENARIO ASSUMPTION: A settled near the border (x ${pa?.x}, z ${pa?.z}): the ground slid A west`);
  const d = Math.hypot(pa.x - pb.x, pa.y - pb.y);
  ctx.log(`A at ${JSON.stringify(pa)} (-2,-9), B at ${JSON.stringify(pb)} (-1,-9): ${Math.round(d)} u apart`);
  assert.ok(d < 400, `A and B stand together across the border (${Math.round(d)} u)`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // --- the run's notable items: the barrel's random_pos roll, then a restart to load them.
  const notable = randomPosItems();
  assert.ok(notable.length > 3, `SCENARIO ASSUMPTION: random_pos lists misc items (${notable.join(', ')})`);
  writeFileSync(join(ctx.serverDataDir, 'content-table.json'), JSON.stringify({ notableItems: notable }, null, 1));
  await ctx.serverRestart({ downMs: 1_000 });
  ctx.log(`content table: ${JSON.stringify(srv(ctx, 'content_table.loaded').at(-1) ?? null)}`);

  const [a, b] = [await ctx.launchClient('bord-a', '', BOOT), await ctx.launchClient('bord-b', '', BOOT)];
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${c.name}: the peer reports the bars (driving)`);
    await c.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, `${c.name} knows its id`);
  }
  const idA = Number(await a.eval('window.omw.state.playerId'));
  const idB = Number(await b.eval('window.omw.state.playerId'));
  const p = { a, b, idA, idB };
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on');

  // ---- 1. duel and revive across the border ---------------------------------------------
  await bothAtBorder(ctx, a, b);
  await b.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(String(${idA}))`, STEP, 'B puppets A across the border');
  await duel(ctx, p); // finding 103: the duel ask across the border
  await downA(ctx, p, { duel: false });
  const mark = ((await downedOf(b)).others || []).find((o) => o.id === idA);
  assert.ok(mark && typeof mark.x === 'number', `B has A's downed marker (${JSON.stringify(mark ?? null)})`);
  ctx.log(`A's body (the server's spot): ${JSON.stringify(mark)}`);
  // B stays on the -1,-9 side, within reviveRange (150) of the body.
  const tx = Math.max(Math.round(mark.x + 70), BORDER_X + 10), ty = Math.round(mark.y);
  assert.ok(Math.hypot(tx - mark.x, ty - mark.y) < 140, `SCENARIO ASSUMPTION: A fell close to the border (body x ${mark.x})`);
  await b.cmd(`snapto:${tx},${ty},${Math.round(mark.z + 8)}`);
  await b.waitFor(nearExpr(tx, ty, 40), STEP, 'B stands at the body, across the border');
  await ctx.sleep(2_000);
  assert.equal(await cellOf(b), '-1,-9', 'B is on the -1,-9 side of the border while reviving');
  const prompted = `(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.prompt&&d.prompt.id===${idA});})()`;
  for (let i = 0; i < 2; i++) {
    await b.cmd(`face:${Math.round(mark.x)},${Math.round(mark.y)},${Math.round(mark.z)}`);
    if (await b.waitFor(prompted, 15_000, 'B is prompted').then(() => true, () => false)) break;
    if (i === 1) assert.fail(`finding 104: B is not prompted to revive A across the border\n${await reviverState(b)}`);
  }
  const revived0 = serverEvents(ctx, 'downed.revived', idA).length;
  await keysToGame(b); // OT3-3455
  await b.keyHold(SPACE, 30_000, { until: () => serverEvents(ctx, 'downed.revived', idA).length > revived0 });
  assert.ok(serverEvents(ctx, 'downed.revived', idA).length > revived0,
    `finding 104: the hold across the border revived A (cancels: ${JSON.stringify(serverEvents(ctx, 'downed.revive_cancel', idA).slice(-2))}; ${await reviverState(b)})`);
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 15_000, 'A is up');
  ctx.log('ok: duel and revive across the border');

  // ---- 2. loot a notable item with B across the border -----------------------------------
  await partyUp(ctx, a, [[b, 'bord-b']]);
  await snap(ctx, b, B_AT, '-1,-9');
  await a.cmd(`snapto:${BARREL_AT.x},${BARREL_AT.y},${BARREL_AT.z}`);
  await a.waitFor(nearExpr(BARREL_AT.x, BARREL_AT.y, 150), STEP, 'A beside the barrel');
  await ctx.sleep(2_000);
  let item = '';
  const kept = [];
  for (let i = 0; i < 4 && !item; i++) {
    await a.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
    await a.cmd(`loot:${BARREL}:*`);
    await a.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `the loot: hook answered for ${BARREL}`);
    const res = String(await a.eval('window.omw.state.lootTest'));
    assert.equal(res, 'moved:1', `A: the barrel gave nothing more (loot: "${res}"; so far ${kept.join(', ') || 'none'})`);
    const got = String(await a.eval('window.omw.state.lootItem||""')).toLowerCase();
    kept.push(got);
    if (notable.includes(got)) item = got;
  }
  assert.ok(item, `A: the barrel gave no notable item (${kept.join(', ')})`);
  await ctx.sleep(8_000);
  assert.ok(await countOf(a, item) >= 1, `A keeps the looted ${item}`);
  let docA; // persistence is write-behind: poll the record
  for (const until = Date.now() + 60_000; !docA && Date.now() < until;) {
    docA = (await storedDocs(ctx)).find((d) => (d.lootWindows ?? {})[item]);
    if (!docA) await ctx.sleep(2_000);
  }
  assert.ok(docA, `A's record holds a loot window for ${item}`);
  const party = docA.lootWindows[item].party ?? [];
  ctx.log(`loot window for ${item}: ${JSON.stringify(docA.lootWindows[item])}`);
  assert.equal(party.length, 2, `finding 105: the loot window names A and B, who stood across the border (${JSON.stringify(party)})`);

  // ---- 3. trade it across the border; B's compass draws A --------------------------------
  await bothAtBorder(ctx, a, b);
  const hadB = await countOf(b, item);
  await trade(ctx, a, b, acctName(ctx, 'bord-a'), acctName(ctx, 'bord-b'), [{ id: item, n: 1 }], []);
  assert.equal(await countUntil(ctx, b, item, (n) => n === hadB + 1, 20_000), hadB + 1, `B holds the traded ${item}`);
  ctx.log('ok: trade across the border, the notable item inside its party window');
  await b.waitFor(`JSON.parse(window.omw.state.hudCompassDrawn||'[]').some(function(t){ return t.indexOf(${JSON.stringify('bord-a'.slice(0, 6))}) >= 0; })`,
    STEP, 'finding 106: B\'s compass strip draws A across the border')
    .catch(async (e) => { throw new Error(`${e.message}: ${await b.eval("window.omw.state.hudCompassDrawn||'[]'")}`); });

  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: trade, revive and the loot window work across the Seyda Neen border');
}
