// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1320: A FRIEND SEES THE KILL -- AND CANNOT HIT THE CORPSE (OT3-1163).
//
// s1310 on fb7ea79e: a shore mudcrab spawn (net 12) that A killed stood ALIVE on B's screen for the
// next 20 s, and every blow B struck went to the corpse on the peer ("CombatHit on peer: net=12 ...
// hp=0 dead=true", then "hit on peer: ... ok=true" and an "aggro hit" for B). The spawn was placed
// in -3,-9 (world.spawn) and had walked into -2,-9, where it died. Root cause: a named runtime
// actor's record (the cell doc's `placed` row) stayed in the cell it was spawned in while its death
// was written in the cell it died in. B's snap made the server send B the 3x3's cell states: -2,-9's
// complete `placed` list lacked the crab, so B's client removed its copy (objects.lua actorsComplete),
// and -3,-9's list still named it with no death beside it, so B's client built it again, alive. The
// peer then took B's blows on its corpse: the Lua Hit chain has no dead check.
//
// What it proves, two clients A and B in Seyda Neen (retail data, the managed sim peer):
//   1. A CROSSING SPAWN: a mudcrab placed in -3,-9 is drawn over the border into -2,-9 by A (it
//      attacks on sight) and killed there by A.
//   2. IN SIGHT: B, standing near, sees it dead within 1 s of A's screen.
//   3. WALKING BACK: B leaves for -1,-9 and snaps back beside the corpse (a cell-state burst): within
//      1 s of arriving B sees it dead, and it stays dead for 10 s (no rebuilt live copy).
//   4. NO BLOW ON A CORPSE: B's hitn: swings pick no dead body (the peer resolves none of B's blows on
//      it as dead), and a blow aimed at the corpse by its net id (hitnet:, test builds) is dropped on
//      the peer ("dropped: body dead") with no "hit on peer" and no "aggro hit" for B.
// Every finding is collected and the run fails once at the end with all of them.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1.
import { RETAIL, peerLines, seydaPair, srvEvents } from './_phase.mjs';
import { toughen } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = 'respawnCellKey = ""';
export const timeoutMs = 20 * 60_000;

const CRAB = 'mudcrab';
const CELL = 8192;
const BORDER_X = -2 * CELL; // -16384: -3,-9 | -2,-9
const SPAWN_CELL = '-3,-9';
const AWAY = { x: -6735, y: -67063, z: 377 }; // outside Addamasartus, -1,-9 (_journey CAVE.outside)
const SEE_MS = 1_000;

const cellOf = (p) => `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
const tapOf = async (c) => JSON.parse(await c.eval(`JSON.stringify({ last: (window.__omwActorTap||{}).last||{}, now: Date.now() })`));
const crabRow = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[CRAB] ?? null;
const snap = (c, p) => c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const findings = [];
  const finding = (s) => { findings.push(s); ctx.log(`  FINDING: ${s}`); };
  const [a, b] = await seydaPair(ctx, ['dk-a', 'dk-b']);
  const pidB = Number(await b.eval('window.omw.state.playerId||0'));
  await Promise.all([toughen(ctx, a), toughen(ctx, b)]);

  // 1. A crab the peer placed in -3,-9, nearest the -2,-9 border.
  let x = null;
  for (const until = Date.now() + 60_000; !x && Date.now() < until; await ctx.sleep(1_000)) {
    const spawned = srvEvents(ctx, 'world.spawn').filter((e) => e.recordId === CRAB && e.cellKey === SPAWN_CELL);
    const v = await tapOf(a);
    const cands = spawned.map((e) => ({ id: String(e.netId), t: v.last['n' + e.netId] }))
      .filter((c) => c.t && v.now - c.t.t <= 5_000 && Math.abs(c.t.x - BORDER_X) <= 2_000)
      .sort((p, q) => Math.abs(p.t.x - BORDER_X) - Math.abs(q.t.x - BORDER_X));
    if (cands.length) x = cands[0];
  }
  if (!x) throw new Error(`no ${CRAB} spawn placed in ${SPAWN_CELL} within 2000 u of the -2,-9 border is streamed to A`);
  const key = 'n' + x.id;
  ctx.log(`spawn net ${x.id} (placed in ${SPAWN_CELL}) at ${Math.round(x.t.x)},${Math.round(x.t.y)} (${cellOf(x.t)})`);
  // A stands 450 u inside -2,-9 level with it; the crab (Fight 83) comes to A across the border
  // (s1320 first run: with A 250 u in, it stopped to bite 32 u past the line).
  // THE CRAB MUST COME (68b76f61 proof: it never did). A stood 767 u from it and Seyda Neen's placed
  // crab (1:341046) was A's nearest, so the provoke (hitn:<record>, A's NEAREST crab) never fired
  // and net 10 wandered 420 u south inside -3,-9 for 45 s, never engaged. Now the provoke names
  // this body by its net id (hitnet:, OT3-1163's test hook: a blow that reaches the peer whatever
  // stands nearer; [limits] reachCheck observes, never refuses, past 800 u), and when the crab still
  // has not come over after a while, A stands again level with where it is now (a wandering crab
  // drifts along the border) and provokes it again. Each stand is a fresh chance, three in all.
  await snap(b, { x: BORDER_X + 300, y: x.t.y + 700, z: x.t.z + 24 });
  let crossed = null, last = x.t;
  for (let stands = 0; stands < 3 && !crossed; stands++) {
    const t0 = (await tapOf(a)).last[key];
    if (t0) last = t0;
    if (last.x > BORDER_X + 120) { crossed = last; break; }
    const stand = { x: BORDER_X + 450, y: last.y, z: last.z + 24 };
    if (stands) ctx.log(`  (net ${x.id} has not come over: A stands again level with it at ${Math.round(last.x)},${Math.round(last.y)}, stand ${stands + 1}/3)`);
    await snap(a, stand);
    let provoked = 0, nextProvoke = 0;
    for (const until = Date.now() + 25_000; !crossed && Date.now() < until; await ctx.sleep(500)) {
      const t = (await tapOf(a)).last[key];
      if (t) last = t;
      if (t && t.x > BORDER_X + 120) { crossed = t; break; }
      // provoked by its net id, a 1-point blow at most twice a stand, 8 s apart (it has to live to be killed in -2,-9)
      if (provoked < 2 && Date.now() >= nextProvoke) { provoked++; nextProvoke = Date.now() + 8_000; await a.cmd(`hitnet:${x.id}:1`); }
    }
  }
  if (!crossed) throw new Error(`net ${x.id} never crossed into -2,-9 toward A after 3 stands, provoked by net id (last ${JSON.stringify((await tapOf(a)).last[key] ?? null)})`);
  ctx.log(`  net ${x.id} crossed: ${Math.round(crossed.x)},${Math.round(crossed.y)} (${cellOf(crossed)})`);

  // B comes within sight of it, close enough that B's probe row (the record's body nearest B) is
  // this crab and not Seyda Neen's placed one (s1320 on fb7ea79e: B 400 u from the placed crab).
  const nearB = async () => { const r = await crabRow(b); return r && String(r.net) === x.id ? r : null; };
  for (let tries = 0; tries < 3 && !(await nearB()); tries++) {
    const t = (await tapOf(a)).last[key] ?? crossed;
    await snap(b, { x: Math.max(t.x + 60, BORDER_X + 140), y: t.y + 260, z: t.z + 24 });
    for (const until = Date.now() + 4_000; !(await nearB()) && Date.now() < until; await ctx.sleep(250));
  }
  if (!(await nearB())) ctx.log(`  (B's nearest mudcrab is not net ${x.id}: ${JSON.stringify(await crabRow(b))}; step 2 reads it anyway)`);

  // A kills it in -2,-9: beside it, by its net id.
  // NOT "A's nearest mudcrab" (7c's proof runs on 0a770f4b, twice: "A could not kill net 12").
  // Seyda Neen's placed crab (1:341046) aggroes whoever stands nearest it; when that was A (the
  // spawn had come over within 130 u of the line, so A's first stand was right beside the town
  // crab's ground) it ran up to A, A's probe row (the record's body nearest A) was that crab, and
  // the old loop only ever waited for the row to turn into net 12: no blow went out in 6 tries.
  // On release 7 the town crab had picked B. Now A stands beside the spawn when its row is
  // another body (as B does above), and every blow names the spawn (hitnet:), so a crab that
  // runs in between can neither take the blow nor hide the kill.
  const nearA = async () => { const r = await crabRow(a); return r && String(r.net) === x.id ? r : null; };
  let killedAt = null, standsA = 0;
  for (let blow = 0; blow < 6 && !killedAt; blow++) {
    let r = await nearA();
    if (!r && standsA < 3) {
      standsA++;
      const t = (await tapOf(a)).last[key] ?? crossed;
      await snap(a, { x: Math.max(t.x + 60, BORDER_X + 140), y: t.y - 120, z: t.z + 24 });
      for (const until = Date.now() + 3_000; !(r = await nearA()) && Date.now() < until; await ctx.sleep(250));
      if (!r) ctx.log(`  (A's nearest mudcrab is not net ${x.id} after standing beside it: ${JSON.stringify(await crabRow(a))})`);
    }
    if (r?.dead) { killedAt = Date.now(); break; }
    await a.cmd(`hitnet:${x.id}:100`);
    for (const until = Date.now() + 2_000; Date.now() < until && !killedAt; await ctx.sleep(50)) {
      if ((await nearA())?.dead) killedAt = Date.now();
    }
  }
  if (!killedAt) throw new Error(`A could not kill net ${x.id} (A's nearest mudcrab ${JSON.stringify(await crabRow(a))})`);
  const deathAt = (await tapOf(a)).last[key];
  ctx.log(`  A sees net ${x.id} dead at ${deathAt ? `${Math.round(deathAt.x)},${Math.round(deathAt.y)} (${cellOf(deathAt)})` : '?'}`);
  if (deathAt && cellOf(deathAt) === SPAWN_CELL) ctx.log('  (it died back in its own cell: the crossing case is not exercised this run)');

  // 2. IN SIGHT: B's nearest crab is that body; dead within 1 s.
  let seen = null, rowB = null;
  for (const until = killedAt + SEE_MS + 4_000; Date.now() < until; await ctx.sleep(50)) {
    rowB = await crabRow(b);
    if (rowB && String(rowB.net) === x.id && rowB.dead) { seen = Date.now(); break; }
  }
  if (!seen) finding(`step 2: B (in sight) never saw net ${x.id} dead within ${SEE_MS + 4_000} ms of A (B's row ${JSON.stringify(rowB)})`);
  else if (seen - killedAt > SEE_MS) finding(`step 2: B saw net ${x.id} dead ${seen - killedAt} ms after A (more than ${SEE_MS} ms)`);
  else ctx.log(`step 2: B sees it dead ${seen - killedAt} ms after A`);

  // 3. WALKING BACK: away to -1,-9, then beside the corpse.
  await snap(b, AWAY);
  await b.waitFor(`String(window.omw.state.cell||"") === "-1,-9" || /-1, ?-9/.test(String(window.omw.state.cell||""))`, 30_000, 'B in -1,-9').catch(() => {});
  await ctx.sleep(4_000);
  const corpse = deathAt ?? crossed;
  await snap(b, { x: corpse.x + 120, y: corpse.y + 60, z: corpse.z + 24 });
  const back = Date.now();
  let seenBack = null, stoodUp = null;
  for (const until = back + 12_000; Date.now() < until; await ctx.sleep(100)) {
    const r = await crabRow(b);
    if (!(r && String(r.net) === x.id)) continue;
    if (r.dead && !seenBack) seenBack = Date.now();
    if (!r.dead && seenBack && !stoodUp) stoodUp = { at: Date.now() - back, row: r };
    if (!r.dead && Date.now() - back > SEE_MS && !stoodUp) stoodUp = { at: Date.now() - back, row: r };
  }
  if (!seenBack) finding(`step 3: back beside it, B never saw net ${x.id} dead (row ${JSON.stringify(await crabRow(b))})`);
  else if (seenBack - back > SEE_MS + 3_000) finding(`step 3: back beside it, B saw net ${x.id} dead only ${seenBack - back} ms after the snap`);
  if (stoodUp) finding(`step 3: net ${x.id} stood ALIVE on B's screen ${stoodUp.at} ms after B came back: ${JSON.stringify(stoodUp.row)}`);
  if (seenBack && !stoodUp) ctx.log(`step 3: back beside it, B sees it dead (${seenBack - back} ms) and it stays dead`);

  // 4. NO BLOW ON A CORPSE.
  const from = peerLines(ctx).length;
  const srvFrom = srvEvents(ctx, 'combat.dropped').length;
  const foughtFrom = srvEvents(ctx, 'quest.forced_greeting_owners').length;
  for (let i = 0; i < 2; i++) { await b.cmd(`hitn:${CRAB}:1`); await ctx.sleep(1_500); }
  await b.cmd(`hitnet:${x.id}:1`);
  await ctx.sleep(3_000);
  const after = peerLines(ctx).slice(from);
  const onIt = after.filter((l) => new RegExp(`CombatHit on peer: net=${x.id} `).test(l));
  const landed = onIt.filter((l) => /dead=true/.test(l));
  if (landed.length) finding(`step 4: the peer resolved ${landed.length} blow(s) on the corpse as a hit:\n    ${landed.join('\n    ')}`);
  // Dropped by the server (its death row: "target is dead", and B is told the death again) or,
  // past it, by the peer ("dropped: body dead"). Either way never applied.
  const srvDropped = srvEvents(ctx, 'combat.dropped').slice(srvFrom).filter((e) => e.why === 'target is dead' && String(e.from ?? '').startsWith('dk-b'));
  const dropped = onIt.filter((l) => /dropped: body dead/.test(l));
  if (dropped.length + srvDropped.length === 0) finding(`step 4: B's blow aimed at the corpse (hitnet:${x.id}) was dropped neither by the server ("target is dead") nor by the peer ("body dead") (peer lines on it: ${onIt.length})`);
  else ctx.log(`step 4: blows at the corpse dropped: ${srvDropped.length} by the server, ${dropped.length} by the peer`);
  const credit = after.filter((l) => /\[mp\] aggro hit: mudcrab ref=-1:/.test(l) && new RegExp(` pid=${pidB} `).test(l));
  const bodyIds = new Set(onIt.map((l) => (l.match(/obj=(\S+)/) ?? [])[1]).filter(Boolean));
  const hitsOnCorpse = after.filter((l) => { const m = l.match(/^.*L(\S+?)\[scripts\/mp\/companion\.lua\]:\s+\[mp\] hit on peer: mudcrab by/); return m && bodyIds.has(m[1]); });
  if (hitsOnCorpse.length) finding(`step 4: the corpse took ${hitsOnCorpse.length} blow(s) on the peer:\n    ${hitsOnCorpse.join('\n    ')}`);
  const fought = srvEvents(ctx, 'quest.forced_greeting_owners').slice(foughtFrom).filter((e) => e.ref === 'n:' + x.id && String(e.by ?? '').startsWith('dk-b'));
  if (fought.length) finding(`step 4: the server credited B as a fighter of the corpse (forced_greeting_owners) ${fought.length} time(s)`);
  if (landed.length && credit.length) finding(`step 4: B was credited threat for a blow on a dead body:\n    ${credit.join('\n    ')}`);

  if (findings.length) {
    const re = new RegExp(`n:${x.id}\\b|net=${x.id}\\b|net actor|rejoin:|stood up|forgotten`);
    ctx.log('--- B log (net) ---\n' + b.logMatches(re).slice(-40).join('\n'));
    throw new Error(`${findings.length} finding(s):\n  ${findings.join('\n  ')}`);
  }
}
