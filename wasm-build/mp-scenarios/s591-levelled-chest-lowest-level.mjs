// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s591: A LEVELLED CONTAINER ROLLS AT THE LOWEST LEVEL PRESENT, AND EACH PLAYER LOOTS THEIR OWN
// COPY OF THE ROLL (OT3-599; needs OT3-655). The container-loot half of s199.
//
// Levelled ITEM lists (LEVI: the random_* entries of every barrel, crate and chest) roll on the
// sim peer, the cell's holder, when the container is resolved: the first time a player opens it,
// the server asks the holder for its seed (ContainerSeedAsk, OT3-278) and the holder resolves
// its copy (OT3-655: before that nothing on the peer resolved a container, so the seed held the
// fixed items only). Before OT3-599 the roll used the vanilla player's level, on the peer the
// idle level-1 dummy; now ContainerStore::addInitialItemImp asks for the avatars in the
// container's cell and takes the LOWEST level among them, and says so:
//   "[mp] levelled item <list> rolled at level N (avatars in cell) -> <item>"
//
// Unlike a levelled SPAWN (s199's stated limit: a list rolls once, when the first body loads the
// cell), a container rolls when it is first OPENED, so this scenario can put both bodies in the
// cell first and make the veteran the opener:
//   1. L stays level 1. H climbs to 13 one level at a time (the server refuses a jump, #369);
//      each step is waited for on the server's own roster (/status), and the peer says it gave
//      H's avatar the level ("[mp] avatar doc stats: ... level=13").
//   2. Both stand in Seyda Neen (-2,-9). H snaps beside the census courtyard barrel (`chargen
//      barrel fatigue`: Fargoth's ring and two random_pos rolls, never opened in a new world; the
//      barrel s433/s443 use, OT3-621); L stays ~2,700 u away at the start point, same cell.
//   3. H opens the barrel (the loot: hook with an item it does not hold: the open is reported,
//      nothing is taken). The server asks the holder for the seed; the peer logs the rolls.
//   4. EVERY roll of the barrel's lists reports level 1: not 13, although the veteran opened it
//      and stands nearest (lowest present, not opener, not nearest).
//   5. The roll is the world's: H's state of the barrel lists the rolled item; H takes it and
//      keeps it (the server commits the take: H's own copy of the barrel loses it, no refusal).
//      L walks over, opens the same barrel and takes the SAME rolled item from its own copy
//      (per-character loot, OT3-82): both hold one.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the loot: hook with an item id the barrel does not hold answers "moved:0" after reporting
//     the open (global.lua mpTestLoot calls objects.onActivate, then looks for the item).
//   - the avatar's level reaches the peer as an "avatar doc stats" line on each PlayerLevel (the
//     mid-session AvatarState carries the whole stats doc; avatar.lua prints it on a change).
//   - (confirmed, bake-9 sweep) the roll lines, the seed ask, H's state and H's take.
//   - the open's state of a content container is filed under the client's object key; the row
//     under the server's ref key is the cell state's snapshot (see barrelExpr). The barrel's
//     live row is the one holding ring_keley that is not a "c:" key (nobody takes the ring).
//   - both random_pos rolls coming up empty (5 % each: 1 run in 400) fails step 5 by name.
// RETAIL DATA + the managed sim peer + an engine and peer baked with OT3-599 and OT3-655, and
// TEST_HOOKS=1. Unrun at commit time (no harness in the authoring session).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA, STEP, peerLines, srvEvents, waitSrv } from './_phase.mjs';
import { countOf } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const HIGH = Number(process.env.S591_HIGH || 13);
const BARREL = process.env.S591_BARREL || 'chargen barrel fatigue';
const BARREL_AT = (process.env.S591_BARREL_AT || '-10700,-71800,200').split(',').map(Number); // beside it (s433's spot)
const LISTS = (process.env.S591_LISTS || 'random_pos').toLowerCase().split(','); // the barrel's levelled lists (Morrowind.esm)
const FIXED = 'ring_keley'; // the barrel's one fixed item: names its entry in the containerItems mirror
const NOTHING = 's591_open_only'; // no such item: the loot: hook reports the open and takes nothing

const ROLL = /\[mp\] levelled item "?(.+?)"? rolled at level (\d+) \(avatars in cell\) -> ?"?([^"]*)"?/;
const idOf = (s) => { const t = String(s ?? '').trim().toLowerCase(); return /^[a-z0-9_ .'\-[\]]+$/.test(t) ? t : ''; };
/** Every levelled ITEM roll the peer logged so far, oldest first. */
const rollsOf = (ctx) => peerLines(ctx).map((l) => ROLL.exec(l)).filter(Boolean)
  .map((m) => ({ list: m[1].toLowerCase(), level: Number(m[2]), item: idOf(m[3]), line: m[0] }));
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
const nearExpr = (x, y, r) => `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${x}),p.y-(${y}))<${r};})()`;
/** In-page: `body` evaluated with `s` = this client's LIVE state of the barrel ({ itemId: n }, or
 *  undefined). containerItems holds two kinds of rows (bake-9 sweep: the peer showed L's pack
 *  with the item and this scenario still read "lists 1"): the state an OPEN answered, filed under the client's own
 *  object key ("o:<id>") and kept current by every ContainerUpdate, and the cell state's
 *  snapshot of each seeded container, filed under the server's ref key ("c:<ref>:<file>") when
 *  the character entered the cell and never touched again. A second opener has both, and the
 *  snapshot still lists what it took. `key` is the server's ref key: that row is skipped. */
const barrelExpr = (key, body) => `(function(){var all=JSON.parse(window.omw.state.containerItems||"{}"),s;`
  + `for(var k in all){if(k!==${JSON.stringify(key)}&&k.indexOf("c:")!==0&&all[k]&&all[k][${JSON.stringify(FIXED)}]>0){s=all[k];break;}}return ${body};})()`;
const barrelOf = async (c, key) => JSON.parse(String(await c.eval(barrelExpr(key, 'JSON.stringify(s||null)'))));
const refused = (c) => c.logMatches(/\[mp\] container op rejected/);

/** One loot: call on the barrel; 'no-corpse' is retried while the cell's objects load. */
async function loot(ctx, c, item) {
  for (let tries = 0; ; tries++) {
    await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
    await c.cmd(`loot:${BARREL}:${item}`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot: hook never answered for ${BARREL}`);
    const res = String(await c.eval('window.omw.state.lootTest'));
    if (res !== 'no-corpse' || tries >= 5) return res;
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', STEP, `${c.name}: the cell is loaded`).catch(() => {});
    await ctx.sleep(2_000);
  }
}

/** Stand beside the barrel. */
async function goToBarrel(c) {
  const [x, y, z] = BARREL_AT;
  await c.cmd(`snapto:${x},${y},${z}`);
  await c.waitFor(nearExpr(x, y, 150), STEP, `${c.name}: did not arrive beside ${BARREL} (snapto:${BARREL_AT.join(',')})`);
  assert.equal(await cellOf(c), SEYDA, `${c.name}: the spot beside ${BARREL} is not in ${SEYDA}`);
}

/** Take `item` out of this character's copy of the barrel and keep it; the server's commit is
 *  read off the client's state of the barrel (its own ContainerUpdate lowers the count). */
async function takeAndKeep(ctx, c, key, item, who) {
  await c.waitFor(barrelExpr(key, `!!s && (s[${JSON.stringify(item)}]||0) >= 1`), 60_000,
    `${who}: its state of the barrel never listed the rolled ${item} (state: ${JSON.stringify(await barrelOf(c, key))})`);
  const inBarrel = (await barrelOf(c, key))[item];
  const had = await countOf(c, item);
  // The state rewrites the local copy a frame or more after it lands (objects.lua reconcile):
  // until the item is in the local barrel the hook answers moved:0.
  let res = '';
  for (const until = Date.now() + 60_000; Date.now() < until;) {
    res = await loot(ctx, c, item);
    if (/^moved:[1-9]/.test(res)) break;
    await ctx.sleep(1_000);
  }
  assert.match(res, /^moved:[1-9]/, `${who}: the barrel's local copy never held the rolled ${item} to take (loot: answered "${res}"; state ${JSON.stringify(await barrelOf(c, key))})`);
  try {
    await c.waitFor(barrelExpr(key, `!!s && (s[${JSON.stringify(item)}]||0) < ${inBarrel}`), STEP, `${who}: the server committed the take of ${item} (its state of the barrel still lists ${inBarrel})`);
  } catch (e) {
    throw new Error(`${e.message}\n  refusals on ${who}: ${refused(c).slice(-3).join(' | ') || 'none'}\n  state: ${JSON.stringify(await barrelOf(c, key))}`);
  }
  assert.deepEqual(refused(c), [], `${who}: a take from the barrel was refused: ${refused(c).slice(-2).join(' | ')}`);
  const now = await countOf(c, item);
  assert.ok(now > had, `${who}: the ${item} taken from the barrel is not in the pack (${had} -> ${now}: taken back?)`);
  return now - had;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [l, h] = await Promise.all([ctx.launchClient('lc-low', '', BOOT), ctx.launchClient('lc-high', '', BOOT)]);
  for (const c of [l, h]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: Seyda Neen is peer-held`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, `${c.name}: the cell has a holder`);
    assert.equal(await cellOf(c), SEYDA, `${c.name} did not start in ${SEYDA}`);
  }

  // --- 1. H climbs to HIGH, each step waited for on the server's roster; the peer hears it.
  const serverLevel = async (c) => (await ctx.serverStatus()).players.find((p) => p.name === c.name)?.level;
  for (let lvl = 2; lvl <= HIGH; lvl++) {
    await h.cmd(`setlevel:${lvl}`);
    let got;
    for (const until = Date.now() + STEP; Date.now() < until;) {
      got = await serverLevel(h);
      if (got === lvl) break;
      await ctx.sleep(300);
    }
    if (got !== lvl) {
      const said = srvEvents(ctx, 'state.implausible_gain').filter((e) => String(e.player) === h.name).slice(-3).map((e) => JSON.stringify(e)).join(' | ') || 'none';
      throw new Error(`the server never took H's level ${lvl} (its roster says ${got}); refusals: ${said}`);
    }
  }
  const lowLevel = (await serverLevel(l)) ?? 1;
  assert.equal(lowLevel, 1, `L is not level 1 on the server (${lowLevel})`);
  const avatarSaid = new RegExp(`avatar doc stats: .*level=${HIGH}\\b`);
  for (const until = Date.now() + 60_000; !peerLines(ctx).some((x) => avatarSaid.test(x));) {
    if (Date.now() > until) {
      const seen = peerLines(ctx).filter((x) => /avatar doc stats:/.test(x)).slice(-4).join('\n    ') || 'none';
      throw new Error(`the peer never gave H's avatar level ${HIGH} ("[mp] avatar doc stats: ... level=${HIGH}"): a roll at level 1 would prove nothing\n  peer said:\n    ${seen}`);
    }
    await ctx.sleep(500);
  }
  ctx.log(`H is level ${HIGH} on the server and on the peer; L is level ${lowLevel}`);

  // --- 2. both in the cell; the veteran beside the barrel, the sprout at the start point.
  await goToBarrel(h);
  assert.equal(await cellOf(l), SEYDA, 'L left the cell');
  const [pl, ph] = [JSON.parse(await l.eval('window.omw.state.pose||"null"')), JSON.parse(await h.eval('window.omw.state.pose||"null"'))];
  ctx.log(`H stands ${Math.round(Math.hypot(ph.x - BARREL_AT[0], ph.y - BARREL_AT[1]))} u from the barrel spot, L ${Math.round(Math.hypot(pl.x - BARREL_AT[0], pl.y - BARREL_AT[1]))} u`);

  // --- 3. the veteran opens it; the holder rolls.
  const before = rollsOf(ctx).length;
  const asksBefore = srvEvents(ctx, 'world.container_seed_ask').length;
  const opened = await loot(ctx, h, NOTHING);
  assert.notEqual(opened, 'no-corpse', `there is no ${BARREL} in "${await cellOf(h)}" (set S591_BARREL, S591_BARREL_AT and S591_LISTS)`);
  assert.equal(opened, 'moved:0', `the open-only loot: took something (answered "${opened}")`);
  let ask;
  try {
    ask = await waitSrv(ctx, 'world.container_seed_ask', (ev) => ev.slice(asksBefore).find((e) => e.cellKey === SEYDA && String(e.player) === h.name), 60_000,
      `H's first open of ${BARREL} asked the holder for its seed`);
  } catch (e) {
    throw new Error(`${e.message}\n  (no ask: the barrel already had a row, the cell has no holder, or the open never left H: lastDropOut=${await h.eval('String(window.omw.state.lastDropOut||"")')})`);
  }
  const key = String(ask.key);
  let rolls = [];
  const mine = () => rollsOf(ctx).slice(before).filter((r) => LISTS.includes(r.list));
  for (const until = Date.now() + 90_000; Date.now() < until; await ctx.sleep(500)) {
    rolls = mine();
    if (rolls.length > 0) break;
  }
  if (rolls.length === 0) {
    const other = rollsOf(ctx).slice(before).map((r) => r.line).slice(-6).join('\n    ') || 'none';
    const seed = peerLines(ctx).filter((x) => /container seed ask/.test(x)).slice(-3).join(' | ') || 'none';
    throw new Error(`the holder logged no levelled roll of ${LISTS.join('/')} after H opened ${BARREL} (seed asked for ${key}).\n`
      + `  other item rolls since the open:\n    ${other}\n  peer on the seed: ${seed}\n`
      + '  (no roll at all: a peer without OT3-655 never resolves the container, or an engine without OT3-599 does not say the roll)');
  }
  // The state reaches H once the seed is in: by then every roll of the barrel has been logged.
  await h.waitFor(barrelExpr(key, '!!s'), 60_000, `H never got a state of the barrel it opened (containerItems: ${await h.eval('String(window.omw.state.containerItems||"")')})`);
  rolls = mine();
  ctx.log(`the holder's rolls for ${BARREL} (${rolls.length}):\n  ${rolls.map((r) => r.line).join('\n  ')}`);

  // --- 4. the lowest level present, not the opener's.
  const high = rolls.filter((r) => r.level >= HIGH);
  assert.equal(high.length, 0, `a roll used the veteran's level ${HIGH} with a level-${lowLevel} player in the cell:\n  ${high.map((r) => r.line).join('\n  ')}`);
  assert.ok(rolls.every((r) => r.level === lowLevel), `every roll must use the lowest level present (${lowLevel}): ${rolls.map((r) => r.level).join(', ')}`);

  // --- 5. the roll is the world's, and each character loots their own copy of it.
  const state = await barrelOf(h, key);
  const rolled = [...new Set(rolls.map((r) => r.item).filter(Boolean))];
  assert.ok(rolled.length > 0, `both rolls of ${BARREL} came up empty (a 1 in 400 chance: run it again): ${rolls.map((r) => r.line).join(' | ')}`);
  for (const id of rolled) assert.ok((state[id] || 0) >= 1, `the holder rolled ${id} but H's state of the barrel does not list it: ${JSON.stringify(state)}`);
  const item = rolled.find((id) => !id.startsWith('gold_')) ?? rolled[0];
  const tookH = await takeAndKeep(ctx, h, key, item, 'H');
  ctx.log(`ok: H took ${tookH} ${item} from its copy`);
  await goToBarrel(l);
  const opensL = await loot(ctx, l, NOTHING);
  assert.equal(opensL, 'moved:0', `L's open-only loot: answered "${opensL}"`);
  const tookL = await takeAndKeep(ctx, l, key, item, 'L');
  ctx.log(`ok: L took ${tookL} ${item} from its own copy`);
  assert.ok(await countOf(h, item) >= tookH, "L's take removed the item from H's pack");
  // A second opener is served from the seed. (Distinct lines: the server folds a repeated peer line
  // into a count a second later, so the number of entries is not the number of rolls.)
  const again = [...new Set(mine().map((r) => `${r.list}@${r.level}->${r.item}`))].filter((x) => !rolls.some((r) => `${r.list}@${r.level}->${r.item}` === x));
  assert.deepEqual(again, [], `the barrel rolled again for the second opener: ${again.join(' | ')}`);
  for (const c of [l, h]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`PASS: ${rolls.length} roll(s) of ${LISTS.join('/')} at level ${lowLevel} with a level-${HIGH} opener beside the barrel; both looted their own ${item}`);
}
