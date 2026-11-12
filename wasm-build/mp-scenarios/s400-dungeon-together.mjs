// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s400: A DUNGEON TOGETHER (OT3-428; the audit's missing scenario 11, finding PJ1; package N01).
// The first thing two friends do after Seyda Neen is walk into Addamasartus, the smugglers' cave
// beside the town. Nothing proved that whole evening in one piece: s118 fights a townsperson in a
// shop (a private fork), s198 kills a creature outdoors, s320 loots a barrel in the town cell.
//
// PROVES, in order, for a PARTY OF TWO in an interior the SERVER'S OWN PEER holds as a room anchor:
//   1. both walk through the cave door (the engine's door transition) and the cave has a holder
//      that is neither of them; both puppet its actors;
//   2. both fight the first smuggler FOR REAL (W held, mouse button held: _realfight.mjs) and she
//      dies on both screens;
//   3. KILL CREDIT FOR BOTH: each character's own server tally for her record goes 0 -> 1
//      (OT3-51/82/90: a party member beside the kill shares it), and the server logged the kill;
//   4. they clear the back room (real swings, bounded; narrated, not asserted: step 2 is the
//      fight under test) and each loots THE SAME NEVER-OPENED CRATE: the server asks the holder for
//      its first contents (ContainerSeedAsk, OT3-278) and each character takes the same stack from
//      their OWN copy (OT3-82): both hold it afterwards, still hold it 8 s later, no take refused.
//
// SERVER CONFIG: respawnCellKey = "" (a death respawns where you fell, not at the harness's
// Example Suite village); everything else is the harness default plus `managedPeer` (the peer is
// spawned and anchored by the server, the only lifecycle that holds an interior).
//
// HOOKS USED (all existing, test builds): snapto:, door:enter, sethpbase:/sethp:, equip:,
// setskill:, stance:, face:, loot:<container>:<item>, count:. The blows are real input.
//
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - door:enter at the cave mouth picks ex_cave_door_01 (the only load door within ~200 u of
//     -6735,-67063, Morrowind.esm cell -1,-9) and the cell mirror then reads "Addamasartus";
//   - the peer anchors the cave within 180 s of the first player entering;
//   - "tanisie verethi" (Fight 90, level 1, first chamber) is in both probes from the entrance
//     and her death is SHARED (a hostile, not a forked townsperson); the checks accept dead OR
//     gone on each screen either way;
//   - the kill tally mirror (killCountOf) is armed for her record on both clients by the
//     server's WorldKillCount, as it is for s198's creature;
//   - crate_01_skooma (-1668,3877,-526) holds misc_uni_pillow_01 x4 in its record (fixed, not a
//     levelled roll), so a per-character copy cannot be empty for the second looter; the loot:
//     hook finds the crate by record in the player's cell (no reach limit in the hook; the two
//     stand beside it anyway so a server reach check passes);
//   - two level-1 characters with +60 health survive three level-1/2 smugglers.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { focus, armMelee, swingUntil, probeOf as probeRec } from './_realfight.mjs';
import { RETAIL, STEP, deadOrGoneExpr, partyUp, seydaPair, srvEvents } from './_phase.mjs';
import { cellOf, countOf, heldByPeer, raisePool, snapTo, tallyExpr, tallyOf, throughDoor, withEvidence } from './_journey.mjs';

export const serverRules = 'respawnCellKey = ""';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000; // two retail clients, three real fights, a cave to load twice

// Morrowind.esm. The spot outside is where the cave's own door puts a player who walks out.
const CAVE = 'Addamasartus';
const CAVE_MOUTH = { x: -6735, y: -67063, z: 400 }; // exterior cell -1,-9
const FIRST = 'tanisie verethi';
const BACK_ROOM = ['melar baram', 'mulvisie othril'];
const CRATE = { id: process.env.S400_CRATE || 'crate_01_skooma', item: process.env.S400_ITEM || 'misc_uni_pillow_01', at: { x: -1560, y: 3700, z: -500 } };

const refusedTakes = (c) => c.logMatches(/\[mp\] container op rejected/);

// Both swing at `rec` until it is dead or gone on either screen; then it must be so on both.
async function fightTogether(ctx, pair, rec, budgetMs) {
  const downOn = (c) => async () => (await c.eval(deadOrGoneExpr(rec))) === true;
  const down = async () => (await downOn(pair[0])()) || (await downOn(pair[1])());
  const res = await Promise.all(pair.map((c, i) => swingUntil(ctx, c, () => probeRec(c, rec), down, { budgetMs, side: i * Math.PI })));
  return { res, down: await down(), swings: res.map((r) => r.swings) };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['dng-a', 'dng-b']);
  const pair = [a, b];

  // --- the party, before anything is fought: A leads, B accepts.
  await partyUp(ctx, a, [[b, 'dng-b']]);
  for (const c of pair) await raisePool(c);
  ctx.log('ok: a party of two, pools raised');

  // --- 1. to the cave mouth and through its door, one after the other (as two people do).
  for (const c of pair) {
    await snapTo(ctx, c, CAVE_MOUTH, { cell: '-1,-9', what: 'the mouth of Addamasartus' });
    await throughDoor(ctx, c, /^addamasartus$/i, 'Addamasartus');
  }
  assert.equal((await cellOf(a)).toLowerCase(), (await cellOf(b)).toLowerCase(), 'the two are not in the same interior');
  await withEvidence(ctx, pair, /simpeer\.anchors|authority\.|simpeer\.cells_unsimulated|sim\.join_refused/, async () => {
    for (const c of pair) await heldByPeer(c, CAVE);
  });
  ctx.log(`ok: both inside "${await cellOf(a)}", held by ${await a.eval('window.omw.state.authorityHolder')}`);

  // --- 2. the first smuggler, for real, both at once.
  for (const c of pair) {
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(FIRST)}]`, 120_000, `${c.name} sees "${FIRST}" in the cave`)
      .catch(async (e) => { throw new Error(`${e.message}\n${c.name}'s actorProbe holds: ${await c.eval('Object.keys(JSON.parse(window.omw.state.actorProbe||"{}")).join(",")')}`); });
  }
  const before = { a: await tallyOf(a, FIRST), b: await tallyOf(b, FIRST) };
  const killsBefore = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === FIRST).length;
  for (const c of pair) { await focus(c); await armMelee(c); }
  const first = await fightTogether(ctx, pair, FIRST, 240_000);
  ctx.log(`"${FIRST}": A swung ${first.swings[0]}, B swung ${first.swings[1]}; down=${first.down}`);
  assert.ok(first.swings[0] + first.swings[1] > 0, `nobody swung at "${FIRST}": she was never in reach`);
  await withEvidence(ctx, pair, /world\.kill|phase\.fork|combat\.dropped|actor\.dropped|avatar blow/, async () => {
    assert.ok(first.down, `"${FIRST}" never died from ${first.swings[0] + first.swings[1]} real swings in a peer-held cave: the avatars' blows do not reach the room's holder`);
    for (const c of pair) await c.waitFor(deadOrGoneExpr(FIRST), STEP, `"${FIRST}" is dead (or gone) on ${c.name}'s screen`);
  });
  ctx.log(`ok: "${FIRST}" died in the cave for both`);

  // --- 3. kill credit for both, on the server's own tally.
  await withEvidence(ctx, pair, /world\.kill|quest\.kill_effect_bystander|phase\.fork/, async () => {
    for (const [c, k] of [[a, 'a'], [b, 'b']]) {
      await c.waitFor(tallyExpr(FIRST, before[k] + 1), STEP, `${c.name}'s own kill tally for "${FIRST}" went ${before[k]} -> ${before[k] + 1}`)
        .catch(async (e) => { throw new Error(`${e.message}\n${c.name}'s killCountOf mirror: ${await c.eval('window.omw.state.killCountOf||"(unset)"')}`); });
    }
    const kills = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === FIRST);
    assert.ok(kills.length > killsBefore, `the server logged no world.kill for "${FIRST}"`);
    ctx.log(`server: ${JSON.stringify(kills.at(-1))}`);
  });
  ctx.log('ok: both party members hold the kill on their own tally');

  // --- 4a. the back room: beside the crates, the two smugglers who guard them. Bounded and
  // narrated: a kill that does not come is not this scenario's verdict (step 2 was).
  for (const [i, c] of pair.entries()) await snapTo(ctx, c, { x: CRATE.at.x + i * 90, y: CRATE.at.y, z: CRATE.at.z }, { what: 'the back room of the cave', within: 500 });
  for (const rec of BACK_ROOM) {
    const seen = (await Promise.all(pair.map((c) => probeRec(c, rec)))).some(Boolean);
    if (!seen) { ctx.log(`note: "${rec}" is in neither probe from the back room; not fought`); continue; }
    const f = await fightTogether(ctx, pair, rec, 120_000);
    ctx.log(`"${rec}": swings A ${f.swings[0]}, B ${f.swings[1]}; down=${f.down}`);
  }
  for (const c of pair) {
    const hp = Number(String(await c.eval('window.omw.state.selfStats') || '1/1').split('/')[0]);
    assert.ok(hp > 0, `${c.name} died in the back room (selfStats ${await c.eval('window.omw.state.selfStats')}): the crate half cannot be judged`);
  }

  // --- 4b. the never-opened crate: the same stack for each, from each character's own copy.
  const seedsBefore = srvEvents(ctx, 'world.container_seed_ask').length;
  const got = {};
  await withEvidence(ctx, pair, /world\.container_|contain\.|object\.out_of_reach|world\.takes_full/, async () => {
    for (const c of pair) {
      const had = await countOf(c, CRATE.item);
      await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; "cleared"');
      await c.cmd(`loot:${CRATE.id}:${CRATE.item}`);
      await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot: hook answered for ${CRATE.id}`);
      const res = String(await c.eval('window.omw.state.lootTest'));
      assert.notEqual(res, 'no-corpse', `no "${CRATE.id}" in ${c.name}'s cell (set S400_CRATE / S400_ITEM to a container and an item it always holds)`);
      const item = String(await c.eval('window.omw.state.lootItem||""'));
      assert.equal(item, CRATE.item, `${c.name} opened the never-opened ${CRATE.id} and found no ${CRATE.item} in it (loot: said ${res}): `
        + (c === a ? 'the holder\'s seed did not carry the record\'s contents' : 'the first looter\'s take emptied the second looter\'s copy (loot is per character, OT3-82)'));
      let now = had;
      for (const until = Date.now() + STEP; Date.now() < until && !(now > had); await ctx.sleep(1_000)) now = await countOf(c, CRATE.item);
      assert.ok(now > had, `${c.name} took ${CRATE.item} from the fresh ${CRATE.id} and does not hold it (${had} -> ${now}): the take was undone ("still opening")`);
      got[c.name] = { had, now };
    }
    // Nothing is taken back once the server has answered every take.
    await ctx.sleep(8_000);
    for (const c of pair) {
      const later = await countOf(c, CRATE.item);
      assert.equal(later, got[c.name].now, `${c.name}'s ${CRATE.item} count changed after the take settled (${got[c.name].now} -> ${later})`);
      assert.deepEqual(refusedTakes(c), [], `${c.name}: a take from the fresh ${CRATE.id} was refused`);
    }
    const timeouts = srvEvents(ctx, 'world.container_seed_timeout');
    assert.equal(timeouts.length, 0, `the holder never answered a container seed: ${JSON.stringify(timeouts.at(-1))}`);
  });
  ctx.log(`crate: ${JSON.stringify(got)}; holder seeds asked ${srvEvents(ctx, 'world.container_seed_ask').length - seedsBefore}`);

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a party of two went into a peer-held cave, fought for real, both got the kill, and each looted their own copy of a fresh crate');
}
