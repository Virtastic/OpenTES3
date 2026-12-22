// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1337: WHAT YOU HAND YOUR COMPANION STAYS WHAT IT CARRIES, THROUGH A DOOR AND A RELOG (OT3-1063,
// findings 044, 045, 046). A live actor's inventory is a container row in the doc of the cell the
// share window was opened in, and a client applies a row by its ref wherever the actor stands. A
// follower handed potions on the street kept that row on the street when it followed its player
// indoors (044: only a runtime actor's row moved), the next share indoors seeded a second row, and
// back on the street the old list came back: what was taken back indoors could be taken again.
// The street's last actor snapshot also still named the follower (045), and its script locals
// stayed filed there (046), so the street's next grant could pull it back out of the house.
//
// The play: A recruits a quest-free townsperson in Seyda Neen, hands it 3 potions on the street,
// goes indoors with it, takes 1 back there, relogs indoors, walks back out with it and opens the
// share on the street again. It must hold 2, not 3, and A's pack must hold what it gave minus
// what is still with the companion: nothing doubled, nothing lost.
//
// Needs a test-hook engine bake with share:give:/share:take: and svc:open:Companion (player.lua,
// global.lua mpTestBarter) and a peer build with the three fixes. Written, not yet run.
import assert from 'node:assert/strict';
import { goToCompanion } from './_companion.mjs';
import { PEACEFUL, pickShared, srvEvents } from './_phase.mjs';
import { countOf, give, relogFresh } from './_journey.mjs';

export const managedPeer = true; // s117: only the production lifecycle anchors an interior
const STEP = 30_000;
const LABEL = 'cs-a';
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const POTION = 'p_restore_health_s';
const GIVEN = 3;
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
const rowsOf = async (c) => JSON.parse(await c.eval('window.omw.state.containerItems||"{}"'));
const hasActor = (rec) => `Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(rec)})`;

/** How many `id` a container row holds ({id: n} or [{id, n}]). */
function rowCount(row, id) {
  if (!row) return 0;
  const want = id.toLowerCase();
  if (Array.isArray(row)) return row.filter((e) => String(e?.id ?? '').toLowerCase() === want).reduce((s, e) => s + Number(e.n ?? 0), 0);
  let n = 0;
  for (const [k, v] of Object.entries(row)) if (k.toLowerCase() === want) n += Number(v);
  return n;
}

/** Open the share on `rec`; the row key is the one the window's ContainerOpen brought (new, or `key`). */
async function openShare(ctx, c, rec, key) {
  const before = new Set(Object.keys(await rowsOf(c)));
  await c.cmd(`svc:open:Companion:${rec}`);
  const until = Date.now() + STEP;
  for (;;) {
    const rows = await rowsOf(c);
    const got = key ?? Object.keys(rows).find((k) => !before.has(k));
    if (got && rows[got] !== undefined) return got;
    const said = String(await c.eval('window.omw.state.barterGold||""'));
    if (said.startsWith('bad-mode') || said === 'no-npc') throw new Error(`${c.name}: the share window did not open on "${rec}" (${said})`);
    if (Date.now() > until) throw new Error(`${c.name}: the share on "${rec}" never brought its row (keys: ${Object.keys(rows).join(', ')})`);
    await ctx.sleep(1_000);
  }
}
async function closeShare(ctx, c) {
  await c.cmd('svc:close:Companion');
  await ctx.sleep(4_000); // the close reconciles the moves (ContainerOp) and the server answers with the row
}
async function rowUntil(ctx, c, key, n) {
  let have = -1;
  for (const until = Date.now() + STEP; Date.now() < until;) {
    have = rowCount((await rowsOf(c))[key], POTION);
    if (have === n) return have;
    await ctx.sleep(1_000);
  }
  return have;
}

/** Through the nearest load door; returns the cell it led to. */
async function throughDoor(ctx, c, what) {
  const from = await cellOf(c);
  await c.cmd('door:enter');
  await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(from)}`, STEP, `${c.name} went through the door (${what})`);
  const to = await cellOf(c);
  ctx.log(`${c.name}: ${from} -> ${to} (${what})`);
  return to;
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient(LABEL, '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the cell actors');

  // The recruit, as s117 (a quest-free townsperson, in a conversation, a SHARED claim).
  const rec = await pickShared(ctx, [a], PEACEFUL);
  const start = (await probeOf(a))[rec];
  assert.ok(start, `need "${rec}" on A's probe`);
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(4_000);
  await a.waitFor(hasActor(rec), 60_000, `"${rec}" is an active actor on A's client`);
  for (let attempt = 1; ; attempt++) {
    await a.cmd(`dlg:${rec}`);
    const granted = await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}"`).then(() => true).catch(() => false);
    if (granted) break;
    if (attempt >= 3) throw new Error(`the dialogue lock on "${rec}" was never granted (mirror: ${await a.eval('window.omw.state.dialogueLock')})`);
    await ctx.sleep(3_000);
  }
  await ctx.sleep(500);
  const claimsAt = srvEvents(ctx, 'actor.follow_claim').length;
  await a.cmd(`follow:${rec}`);
  await a.cmd('dlg:release');
  let claim = null;
  for (const until = Date.now() + 20_000; !claim && Date.now() < until;) {
    claim = srvEvents(ctx, 'actor.follow_claim').slice(claimsAt).find((e) => e.follow !== null && e.follow !== undefined) ?? null;
    if (!claim) await ctx.sleep(500);
  }
  assert.ok(claim, `no actor.follow_claim for A's recruit of "${rec}"`);
  assert.ok(claim.by !== 'fork', `"${rec}" forked for A (phase-relevant): pick a quest-free NPC`);
  await goToCompanion(ctx, a, rec, start);

  // 1. On the street: 3 potions to the companion.
  const had = await give(ctx, a, POTION, GIVEN);
  const key = await openShare(ctx, a, rec);
  ctx.log(`the share on "${rec}" is row ${key}`);
  const firstSeen = rowCount((await rowsOf(a))[key], POTION);
  for (let i = 0; i < GIVEN; i++) { await a.cmd(`share:give:${POTION}`); await ctx.sleep(300); }
  await closeShare(ctx, a);
  const onStreet = await rowUntil(ctx, a, key, firstSeen + GIVEN);
  assert.equal(onStreet, firstSeen + GIVEN, `the street's row holds the ${GIVEN} potions handed over (${firstSeen} before)`);
  assert.equal(await countOf(a, POTION), had - GIVEN, 'the potions left the pack');

  // 2. Indoors with it; one back.
  const inside = await throughDoor(ctx, a, 'in with the companion');
  await a.waitFor(hasActor(rec), 60_000, `"${rec}" came indoors with A`);
  await openShare(ctx, a, rec, key);
  const indoorsSeen = await rowUntil(ctx, a, key, firstSeen + GIVEN);
  assert.equal(indoorsSeen, firstSeen + GIVEN, `indoors the companion still carries the ${GIVEN} (the row moved with it, finding 044)`);
  await a.cmd(`share:take:${POTION}`);
  await ctx.sleep(500);
  await closeShare(ctx, a);
  assert.equal(await rowUntil(ctx, a, key, firstSeen + GIVEN - 1), firstSeen + GIVEN - 1, 'indoors the row lost the one taken back');

  // 3. A relog indoors: the companion survives it and still carries 2.
  a = await relogFresh(ctx, a, LABEL, BOOT);
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(inside)}`, 120_000, 'A is back indoors after the relog');
  await a.waitFor(hasActor(rec), 120_000, `"${rec}" is still with A after the relog`);
  assert.equal(await countOf(a, POTION), had - GIVEN + 1, 'A kept the potion taken back over the relog');

  // 4. Back out to the street with it, and the share again.
  await throughDoor(ctx, a, 'back out with the companion');
  await a.waitFor(hasActor(rec), 60_000, `"${rec}" followed A back out`);
  const back = (await probeOf(a))[rec];
  ctx.log(`"${rec}" outside at (${Math.round(back.x)},${Math.round(back.y)})`);
  await openShare(ctx, a, rec, key);
  await ctx.sleep(3_000); // the street's state and the window's answer have both landed
  const outSeen = rowCount((await rowsOf(a))[key], POTION);
  assert.equal(outSeen, firstSeen + GIVEN - 1,
    `back on the street the companion carries ${firstSeen + GIVEN - 1}, not the street's old ${firstSeen + GIVEN} (finding 044: the row stayed behind)`);
  // Take everything it holds of ours back: the pack ends where it began, no potion doubled.
  for (let i = 0; i < GIVEN - 1; i++) { await a.cmd(`share:take:${POTION}`); await ctx.sleep(300); }
  if (firstSeen === 0) await a.cmd(`share:take:${POTION}`); // one more than it holds: nothing must come of it
  await ctx.sleep(500);
  await closeShare(ctx, a);
  assert.equal(await countOf(a, POTION), had, 'every potion came back once: nothing doubled, nothing lost');
  ctx.log(`ok: "${rec}" carried what A left it through the door, the relog and back out`);
}
