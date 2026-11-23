// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s401: BUY A WEAPON, EQUIP IT, KILL A MUDCRAB TOGETHER (OT3-430, the fight half; the audit's
// missing scenario 6; package N01). The first armed fight of two new players, end to end with
// the weapon they BOUGHT (every other fight scenario is handed its sword by equip:, which grants
// one): s320 buys and never fights, s109 fights and never shops, s913 loots a corpse alone.
//
// PROVES, for two partied characters:
//   1. each buys a blade from the same smith in a peer-held shop (the merchant's stock comes
//      from the holder's seed, OT3-278) and holds exactly the one they bought once the window
//      has closed and the server has answered;
//   2. each EQUIPS THAT ITEM (use:, the inventory click; nothing is granted) and it is in hand;
//   3. back outdoors both fight Seyda Neen's mudcrab for real (_realfight.mjs: W, the mouse
//      button) with the bought blade; it dies on both screens and BOTH get it on their own
//      server tally;
//   4. OWN CORPSE COPY (OT3-82): each takes from the corpse the way the game window does
//      (loot:, s913). When A found something, B finds the same thing in B's copy, both hold it
//      10 s later, and no take is reported for something that did not move.
//
// A PURCHASE IS A TAKE FROM THE MERCHANT'S STOCK, BY DESIGN (OT3-278): while the barter window is
// open the merchant's inventory is a shared container (objects.lua lootStore allowLive), and the
// bought item leaves it as a ContainerOpRequest take (the server removes it from the stock,
// first buyer wins) that settles with the trade's purse delta; BarterDone (OT3-314) only
// classifies. So step 1 EXPECTS one '[mp] loot: take 1 x <blade> from <smith>' per buyer, and the
// corpse rule of step 4 reads only the take lines logged after the corpse step began (it read the
// whole session and failed on the purchase at 1e15ed9f).
//
// WHY NOT ARRILLE: Seyda Neen's only merchant keeps his weapons on owned shelves, not in his own
// inventory, and the barter:buy hook (the nearest existing hook: nothing can click a row of the
// MyGUI trade window) moves items out of the merchant's INVENTORY only. The nearest merchant who
// carries blades himself is the smith of Fort Pelagiad (shadbak gra-burbug: imperial broadsword
// and imperial shortsword, both restocking), two cells east. The two go there and come back.
// NOT COVERED, because no hook can do it: the price. barter:buy moves the item and the merchant's
// purse (global.lua mpTestBarter); the buyer's gold is not charged. The real window's gold path
// is still unproven by any scenario (a dialogue/window-driving hook is being added elsewhere).
//
// SERVER CONFIG: harness defaults, respawnCellKey = "" and `managedPeer` (interiors are held only
// by the server's own peer).
//
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - door:enter from 6074,-56065 (cell 0,-7) picks ex_imp_loaddoor_03 into "Pelagiad, Fort
//     Pelagiad", and door:enter from where that door puts you (196 u from the front door, every
//     other door 1000+ u away) leads back out to cell 0,-7;
//   - the peer anchors the fort interior and, on the way back, Seyda Neen again (it may have
//     dropped -2,-9 after anchorIdleSec = 60 s with nobody there);
//   - barter:open:<npc> works on the smith from across the room (the hook takes the nearest
//     living NPC of that record among nearby.actors, no reach limit), and the stock mirror
//     (containerItems) lists his blades; after A's purchase the restock (OT3-126) puts the
//     broadsword back for B, else B buys the shortsword;
//   - use:<weapon> equips it (UseItem on a weapon is the inventory click);
//   - Morrowind.esm's placed mudcrab (ref 341046 at -15218,-67712, cell -2,-9; Fight 83) is
//     alive, in both probes from 200 u away, and its death is shared (s913, _phase.mjs
//     SHARED_MARK);
//   - a mudcrab's levelled meat roll may be empty: then the corpse half asserts only that no
//     take was reported (s913's rule) and says so.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { focus, leashed, swingUntil, probeOf as probeRec } from './_realfight.mjs';
import { RETAIL, SEYDA, STEP, deadExpr, deadOrGoneExpr, goneExpr, partyUp, seydaPair, srvEvents } from './_phase.mjs';
import { cellOf, closeWindows, countOf, heldByPeer, snapTo, tallyExpr, tallyOf, throughDoor, withEvidence } from './_dayone.mjs';

export const serverRules = 'respawnCellKey = ""';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000; // two retail clients, three cell loads each, a real fight

// Morrowind.esm.
const FORT_DOOR_OUTSIDE = { x: 6074, y: -56065, z: 1860 }; // where the fort's door puts you, cell 0,-7
const FORT = /^pelagiad, fort pelagiad$/i;
const SMITH = 'shadbak gra-burbug';
// What he carries himself, with the skill each is swung with (setskill ids).
const BLADES = [{ id: 'imperial broadsword', skill: 'longblade' }, { id: 'imperial shortsword', skill: 'shortblade' }];
const CRAB = 'mudcrab';
const CRAB_AT = { x: -15218, y: -67712, z: 200 };
// OT3-897: how far from CRAB_AT a probe row may stand and still be the placed crab (it chases a
// player it bites a few hundred units; the cell's west edge, where a shore spawn of -3,-9
// stood on 358f964e, is 1166 u off).
const CRAB_LEASH = 900;

const takeLines = (c) => c.logMatches(/\[mp\] loot: take/);
const stockOf = async (c) => {
  const all = Object.values(JSON.parse(await c.eval('window.omw.state.containerItems||"{}"')));
  return all.find((s) => BLADES.some((w) => (s[w.id] || 0) > 0)) ?? null;
};
const stockHasBlade = `Object.values(JSON.parse(window.omw.state.containerItems||"{}")).some(function(s){ return ${JSON.stringify(BLADES.map((w) => w.id))}.some(function(id){ return (s[id]||0) > 0; }); })`;

// One purchase through the barter window the hook opens; returns the blade bought.
async function buyBlade(ctx, c) {
  await c.eval("window.omw.state.barterGold = ''; 'cleared'");
  await c.cmd(`barter:open:${SMITH}`);
  await c.waitFor('(window.omw.state.barterGold||"") !== ""', STEP, `${c.name} opened a barter window on the smith`);
  assert.notEqual(await c.eval('window.omw.state.barterGold'), 'no-npc', `${c.name}: no living "${SMITH}" among the nearby actors`);
  await c.waitFor(stockHasBlade, STEP, `${c.name}: the smith's stock lists a blade (the holder's seed of a merchant nobody opened; restocked for the second buyer)`)
    .catch(async (e) => { throw new Error(`${e.message}\n${c.name}'s containerItems: ${String(await c.eval('window.omw.state.containerItems||"{}"')).slice(0, 600)}`); });
  const stock = await stockOf(c);
  const blade = BLADES.find((w) => (stock[w.id] || 0) > 0);
  const had = await countOf(c, blade.id);
  const takeMark = takeLines(c).length;
  await c.cmd(`barter:buy:${blade.id}`);
  let now = had;
  for (const until = Date.now() + STEP; Date.now() < until && !(now > had); await ctx.sleep(1_000)) now = await countOf(c, blade.id);
  assert.ok(now > had, `${c.name}: barter:buy moved no ${blade.id} into the pack (${had} -> ${now})`);
  await c.cmd('barter:close');
  await closeWindows(ctx, c);
  // The trade is settled against what the server accepted (objects.lua barterSettle, 10 s): a
  // purchase the server refused is taken back in this window.
  await ctx.sleep(12_000);
  const kept = await countOf(c, blade.id);
  assert.equal(kept, had + 1, `${c.name} bought one ${blade.id} and holds ${kept - had} of it after the trade settled (removed again = the stock had no state; s320)`);
  // The purchase reached the server as a take from the merchant's stock (OT3-278), once.
  const takes = takeLines(c).slice(takeMark);
  assert.equal(takes.filter((l) => l.includes(`take 1 x ${blade.id} from ${SMITH}`)).length, 1,
    `${c.name}: the purchase was not reported as one take of ${blade.id} from ${SMITH}'s stock: ${JSON.stringify(takes)}`);
  return blade;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['buy-a', 'buy-b']);
  const pair = [a, b];
  await partyUp(ctx, a, [[b, 'buy-b']]);

  // --- 1. to the smith: the fort's door, the shop held by the peer, one blade each.
  for (const c of pair) {
    await snapTo(ctx, c, FORT_DOOR_OUTSIDE, { cell: '0,-7', what: 'the door of Fort Pelagiad' });
    await throughDoor(ctx, c, FORT, 'Fort Pelagiad');
  }
  await withEvidence(ctx, pair, /simpeer\.anchors|authority\.|simpeer\.cells_unsimulated/, async () => {
    for (const c of pair) await heldByPeer(c, 'Fort Pelagiad');
  });
  const bought = {};
  await withEvidence(ctx, pair, /world\.container_|contain\.|world\.merchant_|item\.(barter_claim_refused|unexplained_increase)|trade\./, async () => {
    for (const c of pair) bought[c.name] = await buyBlade(ctx, c);
  });
  ctx.log(`ok: bought ${pair.map((c) => `${c.name}: ${bought[c.name].id}`).join(', ')}`);
  for (const ev of ['contain.trade_refused', 'item.barter_claim_refused', 'item.unexplained_increase']) {
    const n = srvEvents(ctx, ev).length;
    if (n) ctx.log(`note: the server logged ${n} x ${ev} during the purchases: ${JSON.stringify(srvEvents(ctx, ev).at(-1)).slice(0, 300)}`);
  }

  // --- 2. the bought blade in hand (nothing granted: the count stays one).
  for (const c of pair) {
    const w = bought[c.name];
    await c.cmd(`use:${w.id}`);
    await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(w.id)}) >= 0`, STEP, `${c.name} equipped the ${w.id} they bought (equippedIds: use: is the inventory click)`);
    assert.equal(await countOf(c, w.id), 1, `${c.name} holds more than the one ${w.id} they bought`);
    await c.cmd(`setskill:${w.skill}:100`); // a fresh character misses most swings; the miss is not under test
  }

  // --- 3. back to Seyda Neen's shore and the mudcrab.
  for (const c of pair) {
    await throughDoor(ctx, c, /^0,-7$/, 'the Pelagiad exterior (cell 0,-7)');
    await snapTo(ctx, c, { x: CRAB_AT.x + 200, y: CRAB_AT.y, z: CRAB_AT.z }, { cell: SEYDA, what: 'the shore west of Seyda Neen', within: 600 });
  }
  await withEvidence(ctx, pair, /simpeer\.anchors|authority\.|simpeer\.cells_unsimulated/, async () => {
    for (const c of pair) await heldByPeer(c, 'Seyda Neen');
  });
  // The placed crab, not any mudcrab: a row within CRAB_LEASH of its home (OT3-897).
  const alive = `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!r&&r.dead!==true&&Math.hypot(r.x-(${CRAB_AT.x}),r.y-(${CRAB_AT.y}))<=${CRAB_LEASH};})()`;
  for (const c of pair) {
    await c.waitFor(alive, 120_000, `${c.name} sees the living placed ${CRAB} on the shore`)
      .catch(async (e) => { throw new Error(`${e.message}\n${c.name}'s actorProbe holds: ${await c.eval('Object.keys(JSON.parse(window.omw.state.actorProbe||"{}")).join(",")')}; its ${CRAB} row: ${JSON.stringify(await probeRec(c, CRAB))}`); });
  }
  const before = { a: await tallyOf(a, CRAB), b: await tallyOf(b, CRAB) };
  for (const c of pair) {
    await closeWindows(ctx, c);
    await focus(c);
    await c.cmd('stance:weapon');
    await c.waitFor('window.omw.state.stance === "weapon"', 15_000, `${c.name} drew the blade`);
    assert.ok(String(await c.eval('window.omw.state.equippedIds||""')).includes(bought[c.name].id), `${c.name} is not holding the bought ${bought[c.name].id} going into the fight`);
  }
  // OT3-897: GONE COUNTS ONLY IN THE CRAB'S OWN CELL. The probe lists the actors of the cell the
  // player stands in, so a player who crossed into -3,-9 read "no mudcrab" there as the kill
  // (358f964e: B's snap landed over the edge, and the fight ended with nobody having swung).
  const downOn = (c) => async () => (await c.eval(`(${deadExpr(CRAB)}) || ((${goneExpr(CRAB)}) && String(window.omw.state.cell||"") === ${JSON.stringify(SEYDA)})`)) === true;
  const down = async () => (await downOn(a)()) || (await downOn(b)());
  const crabOf = (c) => leashed(() => probeRec(c, CRAB), CRAB_AT, CRAB_LEASH);
  const fights = await Promise.all(pair.map((c, i) => swingUntil(ctx, c, crabOf(c), down, { budgetMs: 240_000, side: i * Math.PI })));
  ctx.log(`${CRAB}: A swung ${fights[0].swings}, B swung ${fights[1].swings}`);
  if (fights[0].swings + fights[1].swings === 0) {
    const rows = await Promise.all(pair.map(async (c) => `${c.name} in ${await cellOf(c)}: ${JSON.stringify(await probeRec(c, CRAB))}`));
    assert.fail(`nobody swung: the ${CRAB} was never in reach (the placed one lives at ${CRAB_AT.x},${CRAB_AT.y}; a row more than ${CRAB_LEASH} u from it is another crab): ${rows.join('; ')}`);
  }
  await withEvidence(ctx, pair, /world\.kill|combat\.dropped|actor\.dropped|avatar blow|quest\.kill_effect_bystander/, async () => {
    assert.ok(await down(), `the ${CRAB} never died from ${fights[0].swings + fights[1].swings} real swings with the bought blades`);
    for (const c of pair) await c.waitFor(`((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}]||{}).dead === true) || ${deadOrGoneExpr(CRAB)}`, STEP, `the ${CRAB} is dead on ${c.name}'s screen`);
    for (const [c, k] of [[a, 'a'], [b, 'b']]) {
      await c.waitFor(tallyExpr(CRAB, before[k] + 1), STEP, `${c.name}'s own kill tally for ${CRAB} went ${before[k]} -> ${before[k] + 1}`)
        .catch(async (e) => { throw new Error(`${e.message}\n${c.name}'s killCountOf mirror: ${await c.eval('window.omw.state.killCountOf||"(unset)"')}`); });
    }
  });
  ctx.log('ok: the mudcrab died to the bought blades and both hold the kill');

  // --- 4. each character's own copy of the corpse.
  await ctx.sleep(5_000); // the corpse settles and the canonical loot replaces each engine's own roll (s913)
  const took = {};
  const corpseMark = Object.fromEntries(pair.map((c) => [c.name, takeLines(c).length])); // the purchases' takes are step 1's
  await withEvidence(ctx, pair, /world\.container_|contain\.|quest\.corpse_loot|object\.out_of_reach/, async () => {
    for (const c of pair) {
      await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; "cleared"');
      await c.cmd(`loot:${CRAB}:*`);
      await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot: hook answered for the ${CRAB} corpse`);
      const res = String(await c.eval('window.omw.state.lootTest'));
      assert.notEqual(res, 'no-corpse', `${c.name} has no dead ${CRAB} to loot although the probe showed it dead`);
      const item = String(await c.eval('window.omw.state.lootItem||""'));
      await ctx.sleep(1_500);
      took[c.name] = { item, n: item ? await countOf(c, item) : 0 };
    }
    ctx.log(`corpse: ${JSON.stringify(took)}`);
    const [ta, tb] = [took[a.name], took[b.name]];
    if (!ta.item) {
      // The canonical roll was empty: then nothing may be reported as taken, by either (s913).
      assert.equal(tb.item, '', `A's copy of the corpse was empty and B's held ${tb.item}: the two copies start from different rolls`);
      for (const c of pair) assert.deepEqual(takeLines(c).slice(corpseMark[c.name]), [], `${c.name}: an empty corpse produced a take report`);
      ctx.log('note: the mudcrab\'s meat roll was empty; the both-take-their-own-copy branch was not exercised');
    } else {
      assert.equal(tb.item, ta.item, `A took ${ta.item} and B's copy of the same corpse held "${tb.item || 'nothing'}": the first looter emptied it for the second (loot is per character, OT3-82)`);
      assert.ok(ta.n >= 1 && tb.n >= 1, `a looter does not hold the ${ta.item} they took (A ${ta.n}, B ${tb.n})`);
      await ctx.sleep(10_000);
      for (const c of pair) {
        assert.equal(await countOf(c, took[c.name].item), took[c.name].n, `${c.name}'s looted ${took[c.name].item} was taken away again within 10 s (credited, then reconciled: the prod 2026-10-15 fault)`);
        for (const l of takeLines(c).slice(corpseMark[c.name])) assert.ok(l.includes(took[c.name].item), `${c.name}: a take was reported for something that did not move: ${l}`);
      }
    }
  });

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: two friends bought blades, equipped them, killed a mudcrab together and each looted their own copy (in "${await cellOf(a)}")`);
}
