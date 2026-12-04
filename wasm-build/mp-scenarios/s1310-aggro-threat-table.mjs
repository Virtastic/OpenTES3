// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1310: MMO AGGRO -- AN NPC FIGHTING ONE PLAYER TURNS ON ANOTHER WHO OUT-THREATENS THE FIRST
// (OT3-1077).
//
// The maintainer, live: "I cannot pull or get someone to attack me while they started a fight with
// someone else." OT3-478's threat-lite rank only gave the ONE avatar that hit last a distance bonus,
// so a ranged B never beat a melee A and damage never counted. The sim peer now keeps a threat table
// per actor copy (mwmp/aggro.hpp, mechanics/threat.cpp) and narrates it: "[mp] aggro target: <rec>
// ref=<cf>:<index> -> pid=N (threat) over pid=M (threat) [table]" on every switch, "aggro drop:"
// (pid, reason), "aggro reset:" (healed=0|1) and the per-blow "aggro hit:" (triage, on in the
// harness). Every step below reads THE PEER'S OWN WORD for the crab's target, and logs it.
//
// The actor: Seyda Neen's placed shore mudcrab (Morrowind.esm 341046, Fight 83: it attacks a player
// on sight; 15 hp), alone in its scene (s651's OT3-931 clearing of the shore spawns). It has 15 hp
// and no seam raises a peer actor's health, so the blows are 1 hp and the scenario's [aggro] makes
// a health point worth 10 threat (`damage`/`magic` = 10; the hysteresis is the shipped 110% / 130%;
// `forget` = 6 s so a leaver is dropped inside the run).
//   1. PULL: A 150 u from the crab, B 700 u off on the other side. A strikes once: the peer's target
//      line names A.
//   2. B TAKES IT: B strikes (1 hp) from range every 2 s. Its first blow puts B in the table at once
//      (the pull) but 16 < A's 21 x 1.3; by the third B's 38 beats it: the crab turns on B within
//      20 s of B's first blow (threat-lite never let a ranged player do this).
//   3. A TAKES IT BACK: A, in melee, strikes until its threat beats B's x 1.1 (two blows): the
//      target line names A again within 20 s.
//   4. B LEAVES: B snaps out of the cell (outside Addamasartus, -1,-9, ~8,500 u off): "aggro drop"
//      names B (range or left) within 30 s; the crab never names B again and stays on A (no reset).
//   5. A LEAVES TOO (relog): the table empties: "aggro drop" names A (disconnect) and "aggro reset"
//      says the crab forgave and healed (healed=1: it had lost health).
//   6. A PET'S THREAT IS ITS PLAYER'S: B, back 250 u from the crab (A 5,000 u off, past the leash),
//      summons a scamp (a real cast, s115's way) and never strikes: the crab (Fight 83) engages B on
//      sight and the scamp fights for B, so every "aggro hit:" line from the summon on is the
//      scamp's blow (the peer's "hit on peer: mudcrab by scamp_summon" says so), and each must be
//      credited to B (pid=B); the crab names no one else. A crab that loses health with no such
//      line is a FINDING: the pet's damage was not credited. (Proof d302fd67: the crab had named B
//      on sight BEFORE the summon, so the step's old "B strikes, then a target line names B" never
//      came -- B already was the target -- and B's strike landed on the crab the scamp had left at
//      1.6 hp and killed it. The scamp's own blow was credited to B: "+13.351 ... pid=3".)
//   7. GUARDS AND CRIME ARE VANILLA: A assaults a Seyda Neen imperial guard (A wanted), B strikes the
//      same guard harder; the peer never prints an "aggro target:" line for a guard.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine + peer bake).
import assert from 'node:assert/strict';
import { RETAIL, peerLines, relog, rowOf, seydaPair } from './_phase.mjs';
import { barsOf, dist, flankInCell, poseOf, toughen } from './_journey.mjs';
import { besideInCell, placedPose, spawnsNear } from './_realfight.mjs';
import { prepareCast, SUMMON_SCAMP } from './_spell.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n\n[aggro]\ndamage = 10.0\nmagic = 10.0\nforget = 6\n';
export const timeoutMs = 25 * 60_000;

const LABELS = ['agg-a', 'agg-b'];
const CRAB = 'mudcrab';
const CRAB_INDEX = 341046;
const CRAB_AT = { x: -15218, y: -67712, z: 200 }; // its home (s401, s622, s651)
const CLEAR_RADIUS = 2_000;
const GUARD = 'imperial guard';
const AWAY = { x: -6735, y: -67063, z: 377 }; // outside Addamasartus, -1,-9 (_journey CAVE.outside)
const TURN_MS = 20_000;

// ------------------------------------------------------------------ the peer's word
const lineRe = (rec, index) => new RegExp(`\\[mp\\] aggro (target|drop|reset|hit): ${rec} ref=-?\\d+:${index ?? '\\d+'}(.*)$`);
const CRAB_RE = lineRe(CRAB, CRAB_INDEX);
const aggroOf = (ctx, re = CRAB_RE) => peerLines(ctx).map((l) => l.match(re)).filter(Boolean)
  .map((m) => ({ kind: m[1], rest: m[2], line: m[0].replace(/^.*\[mp\] /, '') }));
const pidIn = (rest, re) => { const m = rest.match(re); return m ? Number(m[1]) : null; };
const targetPid = (e) => pidIn(e.rest, /-> pid=(\d+)/);
const subjectPid = (e) => pidIn(e.rest, /^ pid=(\d+)/);
/** The crab's target as the peer last said it (null: no table / reset since). */
function currentTarget(ctx) {
  let t = null;
  for (const e of aggroOf(ctx)) {
    if (e.kind === 'target') t = targetPid(e);
    else if (e.kind === 'reset') t = null;
  }
  return t;
}
const said = (evs) => evs.map((e) => e.line).slice(-12).join('\n    ') || 'none';
/** The first aggro event after `from` that `pred` takes, waiting up to `ms`; throws with the lines. */
async function waitAggro(ctx, from, pred, ms, what) {
  const until = Date.now() + ms;
  for (;;) {
    const evs = aggroOf(ctx).slice(from);
    const hit = evs.find(pred);
    if (hit) return hit;
    if (Date.now() > until) throw new Error(`${what}: not within ${Math.round(ms / 1000)} s. The peer's aggro lines for the crab since:\n    ${said(evs)}`);
    await ctx.sleep(500);
  }
}

// ------------------------------------------------------------------ the placed crab (s651)
const tapOf = async (c) => JSON.parse(await c.eval(`JSON.stringify({ nets: JSON.parse(window.omw.state.netObjects||"{}"),
  last: (window.__omwActorTap||{}).last||{}, now: Date.now() })`));
const placedOn = async (c) => { const v = await tapOf(c); return placedPose(v.last, CRAB_INDEX, { now: v.now }); };
const crabRow = async (c) => {
  const r = await rowOf(c, CRAB);
  return r && r.net == null && Math.hypot(r.x - CRAB_AT.x, r.y - CRAB_AT.y) <= 2_500 ? r : null;
};

/** s651's OT3-931 clearing: every mudcrab spawn within CLEAR_RADIUS of the placed crab's home is
 *  killed by A, striking only while A's probe row is that spawn (by net id). */
async function clearSpawns(ctx, a) {
  const done = [];
  for (let round = 0; round < 10; round++) {
    const v = await tapOf(a);
    const left = spawnsNear(v.nets, v.last, CRAB, CRAB_AT, CLEAR_RADIUS, { now: v.now, skip: done });
    if (left.length === 0) break;
    const x = left[0];
    done.push(x.id);
    const at = besideInCell(x, 80);
    await a.cmd(`snapto:${at.x},${at.y},${at.z}`);
    const isX = async () => { const r = await rowOf(a, CRAB); return r && String(r.net) === x.id ? r : null; };
    let row = null;
    for (const until = Date.now() + 15_000; !row && Date.now() < until; await ctx.sleep(500)) row = await isX();
    if (!row) { ctx.log(`  (spawn net ${x.id}: A's probe row never became it; left)`); continue; }
    for (let blow = 0; blow < 4 && row && !row.dead; blow++) {
      await a.cmd(`hitn:${CRAB}:100`);
      await ctx.sleep(1_500);
      row = await isX();
    }
    ctx.log(`  spawn net ${x.id} ${Math.round(x.d)} u from the placed crab's home: ${row?.dead ? 'killed' : 'not killed'}`);
  }
}

/** While `c`'s nearest CRAB row is a spawn (a net id) and not the placed crab, kill it by net id. */
async function killStrays(ctx, c) {
  for (let i = 0; i < 4; i++) {
    const r = await rowOf(c, CRAB);
    if (!r || r.net == null || r.dead) return;
    for (let blow = 0; blow < 4; blow++) {
      await c.cmd(`hitnet:${r.net}:100`);
      await ctx.sleep(1_500);
      const now = await rowOf(c, CRAB);
      if (!now || String(now.net) !== String(r.net) || now.dead) break;
    }
    ctx.log(`  ${c.name}: the nearest ${CRAB} was spawn net ${r.net}, not the placed one: struck by net id`);
  }
  const left = await rowOf(c, CRAB);
  assert.ok(!left || left.net == null || left.dead, `${c.name}: the nearest ${CRAB} is still spawn net ${left?.net}; hitn: would strike it, not the placed crab`);
}

const snap = (c, p, z) => c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(z ?? p.z)}`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  let [a, b] = await seydaPair(ctx, LABELS);
  const pidOf = async (c) => Number(await c.eval('window.omw.state.playerId||0'));
  let [pa, pb] = [await pidOf(a), await pidOf(b)];
  assert.ok(pa > 0 && pb > 0 && pa !== pb, `player ids A=${pa} B=${pb}`);
  const who = (pid) => (pid === pa ? 'A' : pid === pb ? 'B' : `pid ${pid}`);
  const step = (n, what) => ctx.log(`step ${n} (${what}): the crab's target on the peer = ${currentTarget(ctx) === null ? 'none' : who(currentTarget(ctx))}`);
  for (const c of [a, b]) {
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!(r&&!r.dead);})()`,
      90_000, `${c.name} sees the ${CRAB} standing`);
  }
  await Promise.all([toughen(ctx, a), toughen(ctx, b)]);
  await clearSpawns(ctx, a);
  let crab = null;
  for (const until = Date.now() + 60_000; !crab && Date.now() < until; await ctx.sleep(1_000)) crab = await placedOn(a);
  assert.ok(crab, `A receives no pose for the placed ${CRAB} (Morrowind.esm ${CRAB_INDEX}) near its home`);

  // 1. PULL.
  const side = flankInCell(crab, 150, 700);
  assert.ok(side, `no stand points 150 u / 700 u either side of the crab at ${Math.round(crab.x)},${Math.round(crab.y)} inside its cell`);
  const m1 = aggroOf(ctx).length;
  await snap(a, side.near, crab.z + 8);
  await snap(b, side.far, crab.z + 8);
  await ctx.sleep(3_000);
  // OT3-1602 (hbada13b8 webgpu, first try): a spawn clearSpawns could not reach ("A's probe row
  // never became it; left") stood nearer B than the placed crab, so B's hitn: went to it (peer:
  // CombatHit net=12 -> mudcrab ref=-1:110, B its target) and the placed crab never heard of B.
  // hitn: strikes the nearest row of the record; each player first kills any spawn that is it.
  for (const c of [a, b]) await killStrays(ctx, c);
  await a.cmd(`hitn:${CRAB}:1`);
  await waitAggro(ctx, m1, (e) => e.kind === 'target' && targetPid(e) === pa, TURN_MS, 'step 1: the crab never named A, who pulled it');
  step(1, 'A pulled it');

  // 2. B TAKES IT FROM RANGE.
  const m2 = aggroOf(ctx).length;
  let bBlows = 0;
  const bTook = (async () => {
    for (let i = 0; i < 8; i++) {
      if (aggroOf(ctx).slice(m2).some((e) => e.kind === 'target' && targetPid(e) === pb)) return;
      await b.cmd(`hitn:${CRAB}:1`); bBlows++;
      await ctx.sleep(2_000);
    }
  })();
  const turnB = await waitAggro(ctx, m2, (e) => e.kind === 'target' && targetPid(e) === pb, TURN_MS,
    `step 2: B (${Math.round(dist(side.far, crab))} u off) struck the crab A holds and it never turned on B`);
  await bTook;
  ctx.log(`  after ${bBlows} blow(s) of B's: ${turnB.line}`);
  step(2, 'B out-threatened A from range');
  const pa2 = await poseOf(a), pb2 = await poseOf(b), c2 = await placedOn(a);
  if (pa2 && pb2 && c2) ctx.log(`  the crab, as A draws it: ${Math.round(dist(c2, pa2))} u from A, ${Math.round(dist(c2, pb2))} u from B`);

  // 3. A TAKES IT BACK.
  const m3 = aggroOf(ctx).length;
  let aBlows = 0;
  for (let i = 0; i < 8; i++) {
    if (aggroOf(ctx).slice(m3).some((e) => e.kind === 'target' && targetPid(e) === pa)) break;
    await a.cmd(`hitn:${CRAB}:1`); aBlows++;
    await ctx.sleep(2_000);
  }
  const turnA = await waitAggro(ctx, m3, (e) => e.kind === 'target' && targetPid(e) === pa, TURN_MS,
    'step 3: A out-damaged B in melee and the crab never turned back to A');
  ctx.log(`  after ${aBlows} blow(s) of A's: ${turnA.line}`);
  step(3, 'A took it back');
  assert.ok(!(await crabRow(a))?.dead, 'the crab died before the leave step (1 hp blows: it has 15)');

  // 4. B LEAVES THE CELL.
  const m4 = aggroOf(ctx).length;
  await snap(b, AWAY);
  const dropB = await waitAggro(ctx, m4, (e) => e.kind === 'drop' && subjectPid(e) === pb, 30_000, 'step 4: B left the cell and its threat never went');
  ctx.log(`  ${dropB.line}`);
  await ctx.sleep(8_000);
  const after4 = aggroOf(ctx).slice(m4);
  assert.ok(!after4.some((e) => e.kind === 'target' && targetPid(e) === pb), `step 4: the crab named B after B left:\n    ${said(after4)}`);
  assert.ok(!after4.some((e) => e.kind === 'reset'), `step 4: the crab reset while A still fought it:\n    ${said(after4)}`);
  assert.equal(currentTarget(ctx), pa, `step 4: the crab is not on A after B left:\n    ${said(after4)}`);
  step(4, 'B left; it stays on A');

  // 5. A LEAVES TOO (relog): the table empties, the crab resets.
  const hpBefore = (await crabRow(a))?.hp;
  const m5 = aggroOf(ctx).length;
  a = await relog(ctx, a, LABELS[0]);
  const paOld = pa;
  pa = await pidOf(a); // a relog is a new session: a new player id (proof d302fd67: pid 2 -> 4)
  ctx.log(`  A relogged: pid ${paOld} -> ${pa}`);
  const reset = await waitAggro(ctx, m5, (e) => e.kind === 'reset', 120_000, 'step 5: A relogged (B gone) and the crab never reset');
  const after5 = aggroOf(ctx).slice(m5);
  ctx.log(`  crab hp before ${hpBefore}; ${said(after5)}`);
  assert.ok(after5.some((e) => e.kind === 'drop' && subjectPid(e) === paOld), `step 5: no drop of A's old session (pid ${paOld}) before the reset:\n    ${said(after5)}`);
  if (typeof hpBefore === 'number' && hpBefore < 15) assert.match(reset.rest, /healed=1/, `step 5: the crab (hp ${hpBefore}) did not heal on its reset ([aggro] resetHeal)`);
  step(5, 'everyone left: forgiven and healed');

  // 6. A PET'S THREAT IS ITS PLAYER'S.
  const here = (await placedOn(b)) ?? (await placedOn(a)) ?? crab;
  await snap(a, { x: here.x + 5_000, y: here.y, z: here.z + 8 }); // out of its way: past the leash, A drops off its table
  const near = besideInCell({ ...here, cell: `${Math.floor(here.x / 8192)},${Math.floor(here.y / 8192)}` }, 250);
  await snap(b, near);
  await b.waitFor(`String(window.omw.state.cell||"").toLowerCase() === "${Math.floor(here.x / 8192)},${Math.floor(here.y / 8192)}".toLowerCase()`, 60_000, 'B is back in the crab\'s cell');
  const m6 = aggroOf(ctx).length, p6 = peerLines(ctx).length;
  const hp6 = (await crabRow(b))?.hp;
  await prepareCast(b, ctx, SUMMON_SCAMP, 'conjuration');
  let actives = '';
  for (let i = 0; i < 4 && !actives.split(',').includes(SUMMON_SCAMP); i++) {
    await b.cmd('press:500');
    await ctx.sleep(1_800);
    await b.eval("if (window.omw.state) window.omw.state.actives = null; 'cleared';");
    await b.cmd('actives');
    await b.waitFor("typeof window.omw.state.actives === 'string'", 10_000, 'actives answered');
    actives = String(await b.eval('window.omw.state.actives'));
  }
  assert.ok(actives.split(',').includes(SUMMON_SCAMP), `step 6: B's ${SUMMON_SCAMP} never took (actives: ${actives})`);
  await b.waitFor('Object.values(JSON.parse(window.omw.state.netObjects||"{}")).some(function(r){return /scamp/i.test(String(r));})', 60_000, 'B sees its scamp');
  // From here on, every blow on the crab is the scamp's: B never strikes (the crab, Fight 83, fights
  // B on sight, and the scamp defends its leader). Lines since the mark B was in the cell.
  const SCAMP_HIT_RE = new RegExp(`\\[mp\\] hit on peer: ${CRAB} by scamp_summon ok=true`);
  const scampBlows = () => peerLines(ctx).slice(p6).filter((l) => SCAMP_HIT_RE.test(l)).length;
  let petHits = [];
  for (const until = Date.now() + 30_000; Date.now() < until; await ctx.sleep(1_000)) {
    petHits = aggroOf(ctx).slice(m6).filter((e) => e.kind === 'hit');
    if (petHits.length > 0 && (await crabRow(b))?.dead !== false) break; // struck, and dead or out of sight
    if (petHits.length >= 2) break;
  }
  await ctx.sleep(1_000);
  const after6 = aggroOf(ctx).slice(m6);
  petHits = after6.filter((e) => e.kind === 'hit');
  const blows = scampBlows();
  const hpNow = (await crabRow(b))?.hp;
  ctx.log(`  the scamp's fight: crab hp ${hp6} -> ${hpNow ?? 'dead/gone'}; the scamp landed ${blows} blow(s) on the peer; ${petHits.length} credited:\n    ${said(petHits)}`);
  ctx.log(`  the crab's target on the peer: ${currentTarget(ctx) === null ? 'none' : who(currentTarget(ctx))}`);
  assert.ok(petHits.every((e) => subjectPid(e) === pb), `step 6: a pet's blow credited to someone else than B (pid ${pb}):\n    ${said(petHits)}`);
  assert.ok(!after6.some((e) => e.kind === 'target' && targetPid(e) !== pb), `step 6: the crab named another target than B while B's scamp fought it:\n    ${said(after6)}`);
  if (blows > 0) assert.ok(petHits.length > 0, `FINDING step 6: the scamp struck the crab ${blows} time(s) on the peer and no blow was credited to B`);
  assert.ok(petHits.length > 0, `step 6: B's scamp never struck the crab in 30 s (crab hp ${hp6} -> ${hpNow}): the owner credit is unproven`);
  assert.ok(blows > 0, 'step 6: aggro hits were credited, but the peer never said the scamp struck (B does not strike in this step)');
  step(6, 'B\'s scamp fought, credited to B');

  // 7. GUARDS ARE VANILLA.
  const GUARD_RE = lineRe(GUARD);
  const m7 = aggroOf(ctx, GUARD_RE).length;
  const g = await rowOf(a, GUARD) ?? await rowOf(b, GUARD);
  assert.ok(g, `no ${GUARD} on either probe`);
  const gs = flankInCell(g, 120, 400) ?? { near: { x: g.x + 120, y: g.y }, far: { x: g.x - 400, y: g.y } };
  await snap(a, gs.near, g.z + 8);
  await snap(b, gs.far, g.z + 8);
  await ctx.sleep(3_000);
  await a.cmd(`hitn:${GUARD}:2`);
  for (const until = Date.now() + 20_000; Date.now() < until && !(Number(await a.eval('window.omw.state.bounty||"0"')) > 0);) await ctx.sleep(500);
  const bountyA = Number(await a.eval('window.omw.state.bounty||"0"'));
  for (let i = 0; i < 3; i++) { await b.cmd(`hitn:${GUARD}:5`); await ctx.sleep(2_000); }
  await ctx.sleep(6_000);
  const guardLines = aggroOf(ctx, GUARD_RE).slice(m7);
  ctx.log(`  A's bounty ${bountyA}; the peer's aggro lines for guards: ${said(guardLines)}`);
  assert.ok(bountyA > 0, 'step 7: A struck a guard and is not wanted (the crime case did not happen)');
  assert.ok(!guardLines.some((e) => e.kind === 'target' || e.kind === 'reset' || e.kind === 'drop'),
    `step 7: the threat table chose a guard's target (guards and crime fights are vanilla):\n    ${said(guardLines)}`);
  ctx.log('step 7 (guard): no threat-table decision for a guard');

  const bars = [await barsOf(a), await barsOf(b)];
  ctx.log(`bars at the end: A ${JSON.stringify(bars[0])} B ${JSON.stringify(bars[1])}`);
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log('PASS: pulled, taken from range, taken back in melee, dropped on leaving, reset when empty, a pet credited to its player, guards vanilla');
}
