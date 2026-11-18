// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s670: A LEVELLED SPAWN COMES BACK IN A CELL THE PEER KEEPS LOADED, PACED BY THE CROWD (OT3-664).
// Most outdoor creatures are levelled-list spawns (5,082 lists against 333 placed creatures in
// Morrowind.esm). The peer's engine re-rolls a list only when it LOADS the cell
// (creaturelevlist.cpp insertObjectRendering), 72 game hours after the death on its own clock, so
// in a busy area the peer never unloads the corpse lay there for good and the hunting ground
// emptied. Now the holder flags a list spawn's death (ActorDeath `lev`, mp.isLevelledSpawn), the
// server paces it like any open-world mob ([respawn], OT3-641), and when it forgets the death it
// asks the holder to re-roll the list (ActorReroll -> mp.rerollLevelled): the corpse goes, a fresh
// creature rolled at the avatars' level (OT3-663) stands at the list's spot and is named like any
// list spawn.
//
// PROVES, with the busy delay set to ONE game hour (two real minutes at scale 30) for two
// characters and no killer hold:
//   1. A and B snap into -2,-7 (outside Seyda Neen's 3x3: the peer loads it for them and rolls
//      its lists, logged "[mp] levelled spawn <list> rolled at level N -> <creature>");
//   2. A kills the first creature a list rolled there (hitn:); the server records a LEVELLED
//      death (omwmp_actor_deaths_shared_total{kind="levelled"}): the holder said `lev`;
//   3. both stay in the area (the peer keeps -2,-7 loaded the whole time); past the busy delay B
//      steps out to Seyda Neen and back in (a cell entry is when the server reads the deaths): the
//      server forgets the death, asks the holder to re-roll (world.levelled_reroll_asked), the
//      peer says "[mp] levelled reroll <list> in -2,-7 (server pace)" and rolls the list again,
//      the holder answers (world.levelled_rerolled ok=true, omwmp_levelled_rerolls_total + 1), and
//      both screens see a standing creature of the new roll's record.
// The killer-still-there wait and the summon / PlaceAt exclusion are covered by the server suite
// (respawnpace-wired.test.ts); the reroll handler by the Lua runner.
//
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - s199's spot in -2,-7 is dry land, and the first roll there is within hitn: reach of A;
//   - the first rolled creature is no quest's actor and not on the unique list (a list spawn
//     never is), and the hits kill it (a mudcrab or a rat at level 1);
//   - B's hop out (to Seyda Neen) and back is an entry: a WorldCellState send for -2,-7.
// RETAIL DATA + the managed sim peer + an engine and a peer baked with OT3-664 and TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { METRICS_RULES, NL, RETAIL, SEYDA, deadOrGoneExpr, hitUntil, metric, seydaPair, srvEvents, standingExpr } from './_phase.mjs';
import { raisePool, snapTo, withEvidence } from './_dayone.mjs';

export const serverRules = METRICS_RULES + '\n[rules]\nrespawnCellKey = ""\n\n[respawn]\nbusyHours = 1\nbusyVisitors = 2\nkillerHoldHours = 0\n';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const CELL = '-2,-7';
const SPOT_A = { x: -12500, y: -53100, z: 512 }; // s199's spot in -2,-7, beside ex_bittercoast_lev+0
const SPOT_B = { x: -10400, y: -50200, z: 512 }; // the same cell, ~3400 u north-east
const SEYDA_SPOT = { x: -11000, y: -70000, z: 400 }; // the Seyda Neen docks road (-2,-9)
const BUSY_DELAY_MS = 120_000; // one game hour at [time] scale 30

const said = (e) => String(e.text ?? '').replace(/^.*\[mp\] /, '');
// OT3-664 (first run, d28601ee): the peer prints a RefId through operator<<(StringRefId), which
// quotes it (stringrefid.cpp toDebugString): the roll line ends `-> "Rat"`, and a two-word record
// `-> "kwama forager"`. `-> (\S+)` read `"rat"` and `forager"`, which no probe row is keyed by
// (actors.lua keys rows by the bare recordId), so the first step never found its creature.
const recOf = (line) => (String(line).match(/-> "?([^"]+?)"?\s*$/) || [])[1]?.toLowerCase();
const probeRow = async (c, rec) => (await c.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]||null)`)) ?? 'null';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['lev-a', 'lev-b']);
  const pair = [a, b];
  const peerSaid = (re, since = 0) => srvEvents(ctx, 'simpeer.output').filter((e) => Date.parse(e.ts) >= since && re.test(String(e.text ?? '')));

  // --- 1. both into -2,-7: the peer loads it and rolls its lists.
  for (const c of pair) await raisePool(c);
  const since = Date.now();
  await snapTo(ctx, a, SPOT_A, { cell: CELL, what: 's199\'s spot in -2,-7' });
  await snapTo(ctx, b, SPOT_B, { cell: CELL, what: 'the north-east of -2,-7' });
  let rolls = [];
  for (const until = Date.now() + 180_000; Date.now() < until && rolls.length === 0; await ctx.sleep(2_000)) {
    rolls = peerSaid(/\[mp\] levelled spawn \S+ rolled at level \d+.* -> \S+/, since).map(said);
  }
  assert.ok(rolls.length > 0, 'the peer rolled no levelled list after A and B arrived in -2,-7 (nothing to kill)');
  await ctx.sleep(8_000); // the rest of the ring loads a few cells per frame
  // The first rolled creature A's screen shows standing (the rolls of the ring cells are farther).
  // A record that stands ONCE on A's screen first (_markpick.mjs's rule, OT3-750): the probe row is
  // one body per record (first wins), and -2,-7 rolled two rats on d28601ee, so with a duplicated
  // record the swings and the dead check could read different bodies. A duplicated one is the
  // fallback; the server's levelled-death count below proves the kill either way.
  let rec = null;
  for (const until = Date.now() + 60_000; Date.now() < until && rec === null; await ctx.sleep(2_000)) {
    const probe = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'));
    const rolled = [...new Set(peerSaid(/\[mp\] levelled spawn \S+ rolled at level \d+.* -> \S+/, since).map(said).map(recOf).filter(Boolean))];
    const standing = rolled.filter((r) => probe[r] && probe[r].dead !== true);
    rec = standing.find((r) => (probe[r].n ?? 1) === 1) ?? standing[0] ?? null;
  }
  assert.ok(rec !== null, `none of the rolled creatures stands on A's screen:${NL}  ${rolls.join(NL + '  ')}`);
  const before = JSON.parse(await probeRow(a, rec));
  ctx.log(`rolled in and around -2,-7 (${rolls.length}); A hunts "${rec}" (n=${before?.n ?? '?'}, net ${before?.net ?? '?'}, ${Math.round(Math.hypot((before?.x ?? 0) - SPOT_A.x, (before?.y ?? 0) - SPOT_A.y))} u away)`);

  // --- 2. A kills it: a LEVELLED shared death.
  const lev0 = (await metric(ctx, 'omwmp_actor_deaths_shared_total', /kind="levelled"/)) ?? 0;
  const rerolls0 = (await metric(ctx, 'omwmp_levelled_rerolls_total')) ?? 0;
  const blows = await hitUntil(ctx, a, rec, deadOrGoneExpr(rec), { budgetMs: 120_000 });
  const killedAt = Date.now();
  await withEvidence(ctx, pair, /world\.kill|actor\.dropped/, async () => {
    assert.ok(blows >= 0, `"${rec}" did not die from A's blows in 120 s`);
    for (let i = 0; i < 20 && ((await metric(ctx, 'omwmp_actor_deaths_shared_total', /kind="levelled"/)) ?? 0) <= lev0; i++) await ctx.sleep(500);
    const lev = (await metric(ctx, 'omwmp_actor_deaths_shared_total', /kind="levelled"/)) ?? 0;
    assert.ok(lev > lev0, `"${rec}" died, but the server recorded no levelled death (${lev0} -> ${lev}): the holder did not flag the list spawn (ActorDeath lev, mp.isLevelledSpawn)`);
  });
  ctx.log(`ok: A killed "${rec}" (${blows} blows); recorded as a levelled spawn's death`);

  // --- 3. past the busy delay B steps out and back in: the server re-rolls the list on the peer.
  const wait = killedAt + BUSY_DELAY_MS + 20_000 - Date.now();
  ctx.log(`both stay in -2,-7 (the peer keeps it loaded); waiting ${Math.max(0, Math.round(wait / 1000))} s for the busy delay (one game hour)`);
  if (wait > 0) await ctx.sleep(wait);
  // Taken since the kill, not since the hop: any cell-state send for -2,-7 past the delay forgets it.
  await snapTo(ctx, b, SEYDA_SPOT, { cell: '-2,-9', what: 'the Seyda Neen road', within: 1_500 });
  await snapTo(ctx, b, SPOT_B, { cell: CELL, what: 'the north-east of -2,-7 again' });
  await withEvidence(ctx, pair, /world\.levelled_reroll|world\.revive_forgotten|actor\.dropped/, async () => {
    let answered = [];
    for (const until = Date.now() + 90_000; Date.now() < until && answered.length === 0; await ctx.sleep(2_000)) {
      answered = srvEvents(ctx, 'world.levelled_rerolled').filter((e) => e.cellKey === CELL && e.ok === true && Date.parse(e.ts) >= killedAt);
    }
    const asked = srvEvents(ctx, 'world.levelled_reroll_asked').filter((e) => e.cellKey === CELL && Date.parse(e.ts) >= killedAt);
    const peerLines = peerSaid(/\[mp\] levelled reroll/, killedAt).map(said);
    assert.ok(answered.length > 0, `no re-roll was answered for -2,-7 after B came back (asked: ${asked.length}; peer: ${peerLines.join(' | ') || 'nothing'})`);
    assert.ok(peerLines.some((l) => /levelled reroll \S+ in -2,-7 \(server pace\)/.test(l)), `the peer did not re-roll a list in -2,-7: ${peerLines.join(' | ') || 'nothing'}`);
    const rerolls = (await metric(ctx, 'omwmp_levelled_rerolls_total')) ?? 0;
    assert.ok(rerolls > rerolls0, `omwmp_levelled_rerolls_total did not move (${rerolls0} -> ${rerolls})`);
  });
  const fresh = peerSaid(/\[mp\] levelled spawn \S+ rolled at (level \d+|the dummy's level).* -> \S+/, killedAt).map(said);
  const rec2 = recOf(fresh.at(-1) ?? '');
  assert.ok(rec2, `the re-roll logged no new roll line: ${fresh.join(' | ') || 'none'}`);
  for (const c of pair) await c.waitFor(standingExpr(rec2), 60_000, `${c.name} sees the re-rolled "${rec2}" standing in -2,-7`);
  ctx.log(`ok: the list rolled again (${fresh.at(-1)}); both see "${rec2}" standing; corpse was net ${before?.net ?? '?'}, now ${JSON.parse(await probeRow(a, rec2))?.net ?? '?'}`);

  const errs = pair.flatMap((c) => c.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a levelled spawn killed in a busy area the peer kept loaded came back after the busy delay, re-rolled on the server\'s word');
}
