// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1338: A COMPANION AWAY FROM ITS HOME CELL STAYS WHERE IT IS, ACROSS A PEER RESTART AND FOR A
// FRIEND WHO WAS NOT THERE (OT3-1063, finding 048). Every engine loads a content actor at its
// placement in its home cell. A companion its player took indoors was, for a restarted peer (every
// deploy), back on its spot on the street: the house's grant named it, but its ref did not resolve
// with the street unloaded, so nothing put it in the house. And a friend who arrived after it
// crossed had it frozen on the street and nothing in the house (poses for a copy in another cell
// are dropped, OT3-840). The server now files the actor under both cells (awayActors / visitors),
// names its home on each grant entry, and every engine carries a copy still at home to where the
// rows say (actors.lua awayEntry, objects.lua applyAway / applyVisitor).
//
// The play:
//   1. A recruits a quest-free townsperson in Seyda Neen (a SHARED claim, as s117 / s1337) and
//      goes indoors with it.
//   2. The peer is killed like a crash (s119) and the server brings it back. The fresh peer must
//      carry the companion from the street into the house ("is away from its home ... carried
//      into <house> (grant away)"), and A still has it beside it, standing.
//   3. B joins only now, on the street: B's engine must carry its copy into the house ("(away)"
//      or "(visitor)"), so the street no longer shows the companion on its spot.
//   4. B walks through the same door: B sees the companion in the house, where A sees it.
//   5. A walks back out: the companion follows A onto the street (the restarted peer simulates it).
//      FINDING 049: B is far away when that happens (PositionCell to Balmora's Guild of Mages), so
//      the crossing's relay (to the hearers of the house and the street) never reaches B, whose
//      engine still has its copy in the house.
//   6. B comes back into the house (PositionCell to where it stood): the house's cell state names
//      no away/visitor row for the companion any more, so B's engine sends its copy home ("is not
//      away from its home any more: sent home") and B's house is empty of it. B walks out through
//      the door: on the street B sees the companion where A sees it, beside A (not frozen indoors,
//      not missing outside).
//
// Needs the engine bake (client Lua, TEST_HOOKS: dlg, follow, snapto, door:enter, mwscript:) and
// the peer with ceca56834 (finding 048) and 97457de56 (finding 049). Written, not yet run.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { goToCompanion } from './_companion.mjs';
import { PEACEFUL, peerLines, pickShared, srvEvents } from './_phase.mjs';
import { cellOf, poseOf } from './_journey.mjs';

export const managedPeer = true; // s117: only the production lifecycle anchors an interior; s119 restarts it
export const timeoutMs = 20 * 60_000;
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const NL = String.fromCharCode(10);
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const holderOf = async (c) => String(await c.eval('window.omw.state.authorityHolder||"none"'));
const hasActor = (rec) => `Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(rec)})`;
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const lc = (s) => String(s ?? '').toLowerCase();

async function waitHolder(ctx, c, pred, ms, what) {
  let h = 'none';
  for (const by = Date.now() + ms; Date.now() < by;) {
    h = await holderOf(c);
    if (pred(h)) return h;
    await ctx.sleep(500);
  }
  throw new Error(`${what}: holder=${h}`);
}

/** A recruits `rec` (dialogue lock, follow:, release) and the claim must be the shared one. */
async function recruit(ctx, a, rec) {
  for (let attempt = 1; ; attempt++) {
    await a.cmd(`dlg:${rec}`);
    const granted = await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}"`).then(() => true, () => false);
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
}

/** The carry lines (actors.lua carryAway) naming `rec`, from `lines`. */
const carried = (lines, rec) => lines.filter((l) => /\[mp\] actor .* is away from its home .*: carried into /.test(l) && lc(l).includes(`[mp] actor ${lc(rec)} (`));

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('ca-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the cell actors');
  await waitHolder(ctx, a, (h) => h !== 'none', 300_000, 'the server never brought its peer up');

  // 1. The recruit, and in with it.
  const rec = await pickShared(ctx, [a], PEACEFUL);
  const street = await cellOf(a);
  const start = (await probeOf(a))[rec];
  assert.ok(start, `need "${rec}" on A's probe`);
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(4_000);
  await a.waitFor(hasActor(rec), 60_000, `"${rec}" is an active actor on A's client`);
  await recruit(ctx, a, rec);
  await goToCompanion(ctx, a, rec, start);
  const atDoor = await poseOf(a); // the nearest load door from here is the way in (B uses it in step 4)
  await a.cmd('door:enter');
  await a.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(street)}`, STEP, 'A went through the door');
  const inside = await cellOf(a);
  ctx.log(`A: ${street} -> ${inside} with "${rec}"`);
  await a.waitFor(hasActor(rec), 60_000, `"${rec}" came indoors with A`);
  // The crossing is filed (ActorCellChange) and the house's 5 s snapshot names the companion.
  await ctx.sleep(15_000);
  const before = (await probeOf(a))[rec];
  assert.ok(before && before.dead !== true, `"${rec}" stands indoors before the restart`);

  // 2. The peer dies like a crash (s119: KILL, the engine ignores TERM) and the server restarts it.
  const carriesBefore = carried(peerLines(ctx), rec).length;
  let killed = '';
  try { killed = execSync('pgrep -x openmw | xargs -r kill -9; pgrep -x openmw | wc -l', { encoding: 'utf8' }).trim(); } catch (e) { killed = 'kill failed: ' + e.message; }
  ctx.log(`peer killed (openmw processes left: ${killed})`);
  await waitHolder(ctx, a, (h) => h === 'none', 120_000, 'the server never noticed its peer die (authority still held)');
  await waitHolder(ctx, a, (h) => h !== 'none', 300_000, 'the server never restarted its peer (or it never re-took the house)');
  assert.equal(await cellOf(a), inside, 'A is still indoors across the peer outage (outageGraceSec)');
  let lines = [];
  for (const until = Date.now() + 90_000; Date.now() < until;) {
    lines = carried(peerLines(ctx), rec).slice(carriesBefore);
    if (lines.some((l) => lc(l).includes(`carried into ${lc(inside)}`))) break;
    await ctx.sleep(2_000);
  }
  const peerSaid = lines.find((l) => lc(l).includes(`carried into ${lc(inside)}`));
  assert.ok(peerSaid, `the restarted peer never carried "${rec}" from its home into "${inside}" (finding 048: the grant entry did not resolve with the street unloaded). Its "[mp]" lines naming it: ${peerLines(ctx).filter((l) => lc(l).includes(lc(rec))).slice(-8).join(' || ') || 'none'}`);
  ctx.log(`peer: ${peerSaid.trim()}`);
  await a.waitFor(hasActor(rec), 60_000, `"${rec}" is still with A after the restart`);
  const afterA = (await probeOf(a))[rec];
  assert.ok(afterA.dead !== true, `"${rec}" is dead on A's screen after the restart`);
  assert.ok(flat(afterA, await poseOf(a)) < 1_000, `"${rec}" is ${Math.round(flat(afterA, await poseOf(a)))} u from A in the house after the restart`);

  // 3. B joins only now, on the street the companion came from.
  const b = await ctx.launchClient('ca-b', '', BOOT);
  await b.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'B puppeted the cell actors');
  if (lc(await cellOf(b)) !== lc(street)) await b.cmd(`snapto:${Math.round(start.x + 200)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await b.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(lc(street))}`, 60_000, `B stands in "${street}"`);
  await ctx.sleep(10_000); // the street's cell state (with `away`) has landed and been applied
  const bLines = b.logTail(4000).split(NL);
  const bCarry = carried(bLines, rec);
  const onStreet = (await probeOf(b))[rec];
  ctx.log(`B on the street: "${rec}" ${onStreet ? `stands at (${Math.round(onStreet.x)},${Math.round(onStreet.y)}) puppet=${onStreet.puppet}` : 'is not here'}; B's carry lines: ${bCarry.map((l) => l.trim()).join(' || ') || 'none'}`);
  assert.ok(!onStreet, `B's street still has "${rec}" (at ${onStreet && `${Math.round(onStreet.x)},${Math.round(onStreet.y)}`}): a friend who arrived after the crossing sees the companion frozen at home (finding 048)`);
  assert.ok(bCarry.some((l) => lc(l).includes(`carried into ${lc(inside)}`)), `B's engine never carried "${rec}" into "${inside}" (no "(away)"/"(visitor)" line)`);

  // 4. B through the same door: the companion is in the house, where A has it.
  await b.cmd(`snapto:${Math.round(atDoor.x)},${Math.round(atDoor.y)},${Math.round(atDoor.z + 8)}`);
  await ctx.sleep(4_000);
  await b.cmd('door:enter');
  await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(inside)}`, STEP, `B went through the door into "${inside}"`);
  await b.waitFor(hasActor(rec), 60_000, `B sees "${rec}" in "${inside}"`);
  await ctx.sleep(5_000); // a few of the holder's poses
  const [ra, rb] = await Promise.all([probeOf(a).then((p) => p[rec]), probeOf(b).then((p) => p[rec])]);
  assert.ok(ra && rb, `both see "${rec}" in the house (A ${!!ra}, B ${!!rb})`);
  assert.ok(rb.dead !== true, `"${rec}" is dead on B's screen`);
  assert.ok(flat(ra, rb) < 400, `A and B see "${rec}" ${Math.round(flat(ra, rb))} u apart in the house: B's copy is not the one the peer streams`);

  // 5. B goes far away first (finding 049): the walk home is relayed only to the two cells' hearers.
  const bInHouse = await poseOf(b);
  const FAR = { cell: 'Balmora, Guild of Mages', x: -254, y: 8, z: 40 }; // s1335's hall
  await b.cmd(`mwscript:${rec}:Player->PositionCell ${FAR.x} ${FAR.y} ${FAR.z} 0 ${JSON.stringify(FAR.cell)}`);
  await b.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(lc(FAR.cell))}`, 60_000, `B went far away, to "${FAR.cell}"`);
  await ctx.sleep(5_000);
  const bHomeBefore = b.logTail(4000).split(NL).filter((l) => /is not away from its home any more: sent home/.test(l) && lc(l).includes(`[mp] actor ${lc(rec)} (`)).length;

  // A walks back out: the restarted peer simulates the companion, and it follows.
  await a.cmd('door:enter');
  await a.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(inside)}`, STEP, 'A went back out');
  await a.waitFor(hasActor(rec), 90_000, `"${rec}" followed A back out onto the street`);
  const out = (await probeOf(a))[rec];
  const me = await poseOf(a);
  ctx.log(`"${rec}" outside at (${Math.round(out.x)},${Math.round(out.y)}), ${Math.round(flat(out, me))} u from A`);
  assert.ok(flat(out, me) < 600, `"${rec}" came out ${Math.round(flat(out, me))} u from A: it was not the companion that followed, but the copy on its spot`);
  await ctx.sleep(10_000); // the street's and the house's rows are cleared (noteActorAway), and A's walk settles

  // 6. B comes back into the house (finding 049): its copy is sent home, and B finds the companion
  // on the street beside A.
  await b.cmd(`mwscript:estirdalin:Player->PositionCell ${Math.round(bInHouse.x)} ${Math.round(bInHouse.y)} ${Math.round(bInHouse.z + 20)} 0 ${JSON.stringify(inside)}`);
  await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(inside)}`, 60_000, `B came back into "${inside}"`);
  let sentHome = [];
  for (const until = Date.now() + 30_000; Date.now() < until;) {
    sentHome = b.logTail(4000).split(NL).filter((l) => /is not away from its home any more: sent home/.test(l) && lc(l).includes(`[mp] actor ${lc(rec)} (`)).slice(bHomeBefore);
    if (sentHome.length > 0) break;
    await ctx.sleep(1_000);
  }
  const stillIn = (await probeOf(b))[rec];
  ctx.log(`B back in the house: "${rec}" ${stillIn ? `still stands at (${Math.round(stillIn.x)},${Math.round(stillIn.y)})` : 'is not here'}; B's send-home lines: ${sentHome.map((l) => l.trim()).join(' || ') || 'none'}`);
  assert.ok(!stillIn, `B's house still has "${rec}" frozen where it stood (finding 049: a copy away from home that no cell state files stays there)`);
  assert.ok(sentHome.length > 0, `B's engine never sent its copy of "${rec}" home (no "is not away from its home any more" line)`);
  await ctx.sleep(3_000);
  await b.cmd('door:enter'); // B stands where it arrived through that door: the nearest load door is the way out
  await b.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(lc(street))}`, STEP, `B walked out onto "${street}"`);
  await b.waitFor(hasActor(rec), 60_000, `B sees "${rec}" on the street`);
  await ctx.sleep(5_000); // a few of the holder's poses
  const [sa, sb] = await Promise.all([probeOf(a).then((p) => p[rec]), probeOf(b).then((p) => p[rec])]);
  assert.ok(sa && sb, `both see "${rec}" on the street (A ${!!sa}, B ${!!sb})`);
  assert.ok(flat(sa, sb) < 400, `A and B see "${rec}" ${Math.round(flat(sa, sb))} u apart on the street: B's copy is not the one the peer streams`);
  ctx.log(`ok 6 (finding 049): B, away when "${rec}" walked home, found the house empty of it and the companion beside A on the street`);
  ctx.log(`ok: "${rec}" stayed in "${inside}" across the peer restart, a friend who came later found it there, and it followed A back out`);
}
