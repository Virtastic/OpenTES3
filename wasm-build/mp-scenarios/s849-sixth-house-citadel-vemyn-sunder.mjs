// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s849: A SIXTH HOUSE CITADEL FOR TWO PLAYERS: DAGOTH VEMYN AND SUNDER, AND THE ASH VAMPIRES AS
// PER-CHARACTER STORY KILLS (OT3-849; Phase 1 audit gap 5; OT3-337 "a co-fighter never gets
// Sunder", which s429 only proved on a stand-in).
//
// THE DATA (Morrowind.esm, checked with the scanner's tables at commit time):
//   - Dagoth Vemyn (CREA, level 30, 300 health, AI Fight 90) stands in "Vemynal, Hall of Torque"
//     (ref 383960, at -235,-1323,-298) and carries `sunder` (content-table questCarriers:
//     dagoth vemyn -> [sunder]; sunder is in questItems). Dagoth Odros (CREA, 440 health, Fight 90)
//     stands in "Odrosal, Dwemer Training Academy" (ref 257945, at 0,-3136,-192).
//   - Both refs are phase-relevant (phase-refs.json: ops ["kill"], stages c3_destroydagoth:20/50):
//     their deaths are STORIED. Neither is a story actor (no licence; storyActors does not list
//     them) and Fight >= 80, so neither forks: they fight in the SHARED world (forkrule.lua).
//   - Each carries the `ashvampire` script: OnDeath weakens dagoth_ur_1/2 (-5 Str/Wil/Spd, -50
//     health ...). OT3-900: only the owners of the death (their dead facts) get a weaker Dagoth Ur (s964).
//
// THE DESIGNED BEHAVIOUR this asserts (server/src/core/worldstate.ts actorDeath, phase/fork.ts
// sharedDeath, core/killeffects.ts deathOwners, core/questloot.ts):
//   - a storied shared death is a `dead` fact for its OWNERS (OT3-812): the fighters (killer and
//     whoever landed a blow in the last 30 s: KillEffects.ASSIST_MS), their party, and every
//     witness only when no human fought it. A witness who did not fight gets nothing.
//   - its quest items (questCarriers) are each owner's: looted from their own view of the shared
//     corpse while it lies there (OT3-785 sharedCorpseOf), or paid after questCorpseLootSeconds
//     (180) to whoever has not taken one. Once per character ("cell|ref|item" on the doc).
//   - the shared body is `reset` 2 game hours later (applied at a cell entry) and stands again
//     for everyone who holds no fact; an owner's `dead` fact keeps it gone for them.
//
// What it proves:
//   1. VEMYNAL. A and B (no party) stand by Dagoth Vemyn. B lands one light blow, then A kills
//      him with real hitn: blows. No fork (phase.fork) for him; the server logs world.kill. Both
//      A and B hold a `dead` fact on his ref: B is a credited co-fighter, not a bystander.
//   2. SUNDER FOR BOTH. A takes Sunder from the corpse (loot: hook, the container window's
//      take), then B takes Sunder from THE SAME corpse. Each holds exactly one, kept 10 s later,
//      nothing refused.
//   3. ODROSAL. Both go to the Training Academy (PositionCell: SEAM, the walk through Odrosal is
//      not played). A kills Dagoth Odros alone; B stands by and never strikes. A holds `dead` on
//      his ref, B holds no fact on it (a witness who did not fight is no owner).
//   4. THE RESET. Once the game clock is 2.25 h past Odros's death: both go back to the Hall of
//      Torque, where Vemyn stands for neither (both own his death); then B returns to the
//      Academy and Dagoth Odros STANDS on B's screen, and A, following, does not see him
//      standing while B does.
//   5. ONCE. By the end (well past the 180 s grace) the server paid neither of them a second
//      Sunder (no quest.corpse_loot for sunder: both took it themselves) and each still holds
//      exactly one. B's stored facts never gained Odros; A's still hold both.
//
// SEAMS (logged): the start cell (?start= the Hall of Torque: Vemynal's outer fortress and the
// way in are not played), health by toughen and sethp: refills through the fights, the blows by
// hitn: (900 points, under [limits] maxHitDamage 1000), the takes by loot:, the trips by
// PositionCell (jump()).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Vemynal, Hall of Torque" is a valid ?start= cell and the managed peer anchors it (Dagoth
//     Felmis and Dagoth Soler are there too: puppetedActors > 0).
//   - the static in_dwrv_corr1_00 stands in both rooms (at 0,0,128) for the mwscript: hook.
//   - snapto: beside Vemyn and PositionCell beside Odros land on a floor.
//   - two level-1 characters toughened by 8 steps and refilled every 1.5 s outlast two level-30
//     ash vampires and the ash creatures nearby (a death fails by name).
//   - the unique-actor strip leaves sunder on the corpse (ActorStripLoot keep: questCarriers first).
// SERVER CONFIG: the scanner's real tables (questCarriers, phase-refs), [rules] respawnCellKey =
// "". killEffectCheck stays the default ("observe"): OT3-812 gives the fact and the quest loot to
// the owners in every mode.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. UNRUN at commit time:
// unproven until the next sweep.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, acctName, deadExpr, deadOrGoneExpr, factsOf, killUntil, ownerToken, realTables, rowOf, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { LONG, STEP, barsOf, cellOf, countOf, countUntil, toughen } from './_journey.mjs';
import { closeWindows, snapTo } from './_dayone.mjs';
import { jump, seam } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

const HALL = 'Vemynal, Hall of Torque';
const ACADEMY = 'Odrosal, Dwemer Training Academy';
const ANCHOR = 'in_dwrv_corr1_00'; // the entry corridor static of both rooms (0,0,128)
const VEMYN = { rec: 'dagoth vemyn', ref: /^c:383960:\d+$/, at: { x: -235, y: -1323, z: -298 } };
const ODROS = { rec: 'dagoth odros', ref: /^c:257945:\d+$/, at: { x: 0, y: -3136, z: -192 } };
const SUNDER = 'sunder';
const DMG = 900; // under [limits] maxHitDamage (1000)
const CO_BLOW = 40; // B's one blow on Vemyn: enough to be a fighter, far from a kill (300 health)
const RESET_HOURS = 2; // OT3-270: a storied shared corpse stands again 2 game hours later
const besideOf = (t, dx, dy = 0) => ({ x: t.at.x + dx, y: t.at.y + dy, z: t.at.z + 20 });

// f8a771dc full sweep (both tries): BOTH CHARACTERS DIED BEFORE ANY FIGHT OF OURS. Dagoth Felmis
// (Fight 90) stands at (-16,-522), 600 u from the hall's entry where ?start= puts them, and hit
// both level-1 avatars (35 health) every ~2 s for 10-30 points through the two-minute toughen
// ladder: A died 3x, B 3x (09:11:57-09:13:17), all before keepFull started; the Vemyn beat itself
// then passed (one blow, both dead facts) and noDeath counted the earlier deaths. The scenario's
// fault, not the product's. Now the keep-alive runs from the first second (refilling to the live
// maximum until toughen sets the target), A clears the hostiles nearest the entry (Felmis, the
// skeleton) before the ladder, the Academy's flame atronach (standing over Odros) before Odros,
// and a death counts from the moment the fights begin (earlier ones are logged).
const HALL_FOES = ['dagoth felmis', 'skeleton_vemynal']; // the entry's hostiles (Morrowind.esm)
const ACADEMY_FOES = ['atronach_flame']; // at (-2,-3161,200), over Odros
const maxHp = {}; // client name -> its toughened maximum
const refill = async (c) => {
  const m = maxHp[c.name] ?? (await barsOf(c))?.b;
  if (m > 0) await c.cmd(`sethp:${m}`);
};
/** s716's pattern: refill every 1.5 s through a fight; returns the stop function. */
function keepFull(ctx, c) {
  let on = true;
  const run = (async () => { while (on) { await refill(c).catch(() => {}); await ctx.sleep(1_500); } })();
  return async () => { on = false; await run; };
}
const deathsOf = (ctx, name) => srvEvents(ctx, 'player.death').filter((e) => e.name === name);
const deathBase = {}; // client name -> deaths before the fights began (logged, not failed)
const noDeath = (ctx, c, when) => {
  const d = deathsOf(ctx, c.name).slice(deathBase[c.name] ?? 0);
  assert.equal(d.length, 0, `${c.name} died ${when} (${d.length}x, last ${JSON.stringify(d.slice(-1)[0] ?? null)}): the scenario's fight, not the product, unless the log says otherwise`);
};
const gameHours = async (c) => { try { return Number(JSON.parse(await c.eval('window.omw.state.gameTime||"{}"')).abs); } catch { return NaN; } };
/** The fact kind `who` holds on a ref of `cell` matching `refRe` (factsOf's listing), or null. */
const factOn = (facts, cell, refRe) => {
  for (const c of (facts?.cells ?? [])) {
    if (String(c.cellKey).toLowerCase() !== cell.toLowerCase()) continue;
    for (const f of (c.facts ?? [])) if (refRe.test(String(f.refKey))) return f.fact?.t ?? 'unknown';
  }
  return null;
};
const refused = (c) => c.logMatches(/\[mp\] container op rejected/);

/** `c` takes `item` out of its own view of `rec`'s corpse and keeps it (s429's takeAndKeep). */
async function takeAndKeep(ctx, c, rec, item) {
  const had = await countOf(c, item);
  const refusedBefore = refused(c).length;
  await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
  await c.cmd(`loot:${rec}:${item}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot: hook never answered for ${rec}`);
  const res = String(await c.eval('window.omw.state.lootTest'));
  assert.notEqual(res, 'no-corpse', `${c.name}: no corpse of ${rec} on ${c.name}'s screen in "${await cellOf(c)}" (an owner loots the shared corpse from their own view while it lies there: OT3-785)`);
  assert.equal(res, 'moved:1', `${c.name}: ${c.name}'s view of ${rec}'s corpse held no ${item} to take (loot: answered "${res}"): the quest item is not every credited character's (OT3-337)`);
  const now = await countUntil(ctx, c, item, (n) => n === had + 1, 8_000);
  assert.equal(now, had + 1, `${c.name} holds ${now} ${item} right after taking it from ${rec} (had ${had})`);
  await ctx.sleep(10_000); // the server's answer and any undo have landed
  assert.equal(await countOf(c, item), had + 1, `${c.name}: the ${item} taken from ${rec} was taken back`);
  assert.equal(refused(c).length, refusedBefore, `${c.name}: the take of ${item} was refused: ${refused(c).slice(-2).join(' | ')}`);
  ctx.log(`ok: ${c.name} took ${item} from ${rec}'s corpse and kept it`);
}

/** `c` kills each of `foes` still standing on its screen (hitn: 900), tolerant: a foe it cannot
 *  kill in 30 s is logged, not failed (they are the room, not the story). */
async function clearFoes(ctx, c, foes) {
  for (const rec of foes) {
    if (!(await c.eval(standingExpr(rec)))) { ctx.log(`  (${rec} is not standing on ${c.name}'s screen: nothing to clear)`); continue; }
    const r = await killUntil(ctx, c, rec, { dmg: DMG, every: 1_000, budgetMs: 30_000 });
    ctx.log(`  cleared ${rec}: ${r.n >= 0 ? `${r.n} blow(s), ${r.how}` : `NOT killed (${r.why ?? r.how})`}`);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: HALL };
  const a = await ctx.launchClient('cv-a', '', boot);
  const b = await ctx.launchClient('cv-b', '', boot);
  seam(ctx, a, `both start in "${HALL}" (?start=): Vemynal's outer fortress is not played`);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: "${HALL}" is simulated (the managed peer holds it)`);
    await c.waitFor(standingExpr(VEMYN.rec), LONG, `${c.name} sees ${VEMYN.rec} standing in "${await cellOf(c)}"`);
  }
  const loaded = srvEvents(ctx, 'content_table.loaded').at(-1);
  ctx.log(`content table: ${JSON.stringify(loaded ?? null)}`);
  const token = await ownerToken(ctx);
  const [nameA, nameB] = [acctName(ctx, 'cv-a'), acctName(ctx, 'cv-b')];

  const stops = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    seam(ctx, a, `A clears the hostiles by the hall's entry first (${HALL_FOES.join(', ')}): they are no part of the beat`);
    await clearFoes(ctx, a, HALL_FOES);
    seam(ctx, a, 'health raised by 8 toughen steps for both, refilled by sethp: through each fight');
    [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
    for (const c of [a, b]) {
      deathBase[c.name] = deathsOf(ctx, c.name).length;
      if (deathBase[c.name]) ctx.log(`  (${c.name} died ${deathBase[c.name]}x before the fights began: ${JSON.stringify(deathsOf(ctx, c.name).slice(-1)[0])})`);
    }
    // --- 1. Vemynal: B's blow, A's kill, both own the death.
    await snapTo(ctx, a, besideOf(VEMYN, 180), { cell: HALL, within: 700, what: `beside ${VEMYN.rec}` });
    await snapTo(ctx, b, besideOf(VEMYN, 180, 160), { cell: HALL, within: 700, what: `beside ${VEMYN.rec}` });
    for (const c of [a, b]) await closeWindows(ctx, c).catch((e) => ctx.log(`  (${c.name}: ${e.message})`));
    const forks0 = srvEvents(ctx, 'phase.fork').length;
    const kills0 = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === VEMYN.rec).length;
    const hp0 = (await rowOf(b, VEMYN.rec))?.hp;
    await b.cmd(`hitn:${VEMYN.rec}:${CO_BLOW}`);
    if (typeof hp0 === 'number') {
      await b.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(VEMYN.rec)}];return !!r&&Number(r.hp)<${hp0};})()`, 15_000,
        `B's blow landed on ${VEMYN.rec} (health below ${hp0} on B's screen)`)
        .catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await rowOf(b, VEMYN.rec))}; combat.dropped ${JSON.stringify(srvEvents(ctx, 'combat.dropped').slice(-2))}`); });
    } else {
      ctx.log(`  (no health in B's probe row of ${VEMYN.rec}: B's blow is taken on trust; B's dead fact below is the proof)`);
      await ctx.sleep(1_500);
    }
    const k = await killUntil(ctx, a, VEMYN.rec, { dmg: DMG, every: 1_000, budgetMs: 25_000 }); // inside B's 30 s assist window
    assert.ok(k.n >= 0, `${VEMYN.rec} never died on A's screen from A's blows (${k.why ?? k.how}; A's bars ${JSON.stringify(await barsOf(a))})`);
    const kill = await waitSrv(ctx, 'world.kill', (ev) => { const m = ev.filter((e) => String(e.refId).toLowerCase() === VEMYN.rec); return m.length > kills0 && m.at(-1); }, STEP,
      `the server logged no shared death of ${VEMYN.rec} (world.kill)`);
    ctx.log(`A killed ${VEMYN.rec} in ${k.n} blow(s) (${k.how}): ${JSON.stringify(kill)}`);
    const vemynForks = srvEvents(ctx, 'phase.fork').slice(forks0).filter((e) => String(e.refId).toLowerCase() === VEMYN.rec);
    assert.equal(vemynForks.length, 0, `${VEMYN.rec} (Fight 90, no story actor) was forked, not fought in the shared world: ${JSON.stringify(vemynForks)}`);
    await ctx.sleep(4_000); // the facts are written
    const [fa1, fb1] = [await factsOf(ctx, token, nameA), await factsOf(ctx, token, nameB)];
    assert.equal(factOn(fa1, HALL, VEMYN.ref), 'dead', `the killer A holds no dead fact on ${VEMYN.rec}: ${JSON.stringify(fa1).slice(0, 500)}`);
    assert.equal(factOn(fb1, HALL, VEMYN.ref), 'dead', `the co-fighter B holds no dead fact on ${VEMYN.rec} (OT3-812 deathOwners: a fighter of the last 30 s owns the death): ${JSON.stringify(fb1).slice(0, 500)}`);
    ctx.log(`ok: ${VEMYN.rec}'s death is A's and B's (dead facts)`);
    noDeath(ctx, a, `in the ${VEMYN.rec} fight`);
    noDeath(ctx, b, `in the ${VEMYN.rec} fight`);

    // --- 2. Sunder, one each, from the same corpse.
    for (const c of [a, b]) await c.waitFor(deadExpr(VEMYN.rec), STEP, `${c.name} sees ${VEMYN.rec}'s corpse (the shared body lies there for its owners: OT3-785)`)
      .catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await rowOf(c, VEMYN.rec))}; quest.corpse_loot ${JSON.stringify(srvEvents(ctx, 'quest.corpse_loot').slice(-3))}`); });
    await ctx.sleep(3_000); // the unique-actor strip (keep: sunder) and the holder's corpse seed have landed
    await takeAndKeep(ctx, a, VEMYN.rec, SUNDER);
    await takeAndKeep(ctx, b, VEMYN.rec, SUNDER);
    ctx.log('ok: A and B each took their own Sunder from the same corpse');

    // --- 3. Odrosal: A alone kills Dagoth Odros; B watches.
    for (const [c, dx] of [[a, 200], [b, 420]]) {
      await jump(ctx, c, ANCHOR, ACADEMY, besideOf(ODROS, dx), 'the walk through Odrosal is not played');
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: "${ACADEMY}" is simulated (the managed peer holds it)`);
      await c.waitFor(standingExpr(ODROS.rec), LONG, `${c.name} sees ${ODROS.rec} standing in "${await cellOf(c)}"`);
      await closeWindows(ctx, c).catch((e) => ctx.log(`  (${c.name}: ${e.message})`));
    }
    seam(ctx, a, `A clears ${ACADEMY_FOES.join(', ')} before ${ODROS.rec} (no part of the beat)`);
    await clearFoes(ctx, a, ACADEMY_FOES);
    const odrosForks0 = srvEvents(ctx, 'phase.fork').length;
    const ko = await killUntil(ctx, a, ODROS.rec, { dmg: DMG, every: 1_000, budgetMs: 60_000 });
    assert.ok(ko.n >= 0, `${ODROS.rec} never died on A's screen from A's blows (${ko.why ?? ko.how}; A's bars ${JSON.stringify(await barsOf(a))})`);
    const odrosAtH = await gameHours(a);
    await waitSrv(ctx, 'world.kill', (ev) => ev.find((e) => String(e.refId).toLowerCase() === ODROS.rec), STEP, `the server logged no shared death of ${ODROS.rec}`);
    assert.equal(srvEvents(ctx, 'phase.fork').slice(odrosForks0).filter((e) => String(e.refId).toLowerCase() === ODROS.rec).length, 0, `${ODROS.rec} was forked, not fought in the shared world`);
    ctx.log(`A killed ${ODROS.rec} in ${ko.n} blow(s) at game hour ${odrosAtH}; B on B's screen: ${JSON.stringify(await rowOf(b, ODROS.rec))}`);
    await ctx.sleep(4_000);
    const [fa2, fb2] = [await factsOf(ctx, token, nameA), await factsOf(ctx, token, nameB)];
    assert.equal(factOn(fa2, ACADEMY, ODROS.ref), 'dead', `the killer A holds no dead fact on ${ODROS.rec}: ${JSON.stringify(fa2).slice(0, 500)}`);
    assert.equal(factOn(fb2, ACADEMY, ODROS.ref), null, `B, who never struck ${ODROS.rec}, holds a fact on him (a witness is no owner: OT3-812): ${JSON.stringify(fb2).slice(0, 500)}`);
    ctx.log(`ok: ${ODROS.rec}'s death is A's alone`);
    noDeath(ctx, a, `in the ${ODROS.rec} fight`);
    noDeath(ctx, b, `beside the ${ODROS.rec} fight`);

    // --- 4. the reset: 2 game hours on, gone for the owners, standing for B in the Academy.
    const due = odrosAtH + RESET_HOURS + 0.25;
    for (const until = Date.now() + 12 * 60_000; Date.now() < until;) {
      const now = await gameHours(b);
      if (Number.isFinite(now) && now >= due) break;
      await ctx.sleep(5_000);
    }
    ctx.log(`game hour ${await gameHours(b)} (${ODROS.rec} died at ${odrosAtH}; the shared corpse resets after ${RESET_HOURS} h)`);
    for (const [c, dx] of [[a, 180], [b, 180]]) {
      await jump(ctx, c, ANCHOR, HALL, besideOf(VEMYN, dx, c === b ? 160 : 0), `back to ${VEMYN.rec}'s hall`);
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: "${HALL}" is simulated again`);
    }
    await ctx.sleep(5_000);
    for (const c of [a, b]) {
      assert.ok(await c.eval(deadOrGoneExpr(VEMYN.rec)), `${VEMYN.rec} stands again on ${c.name}'s screen after the reset, though ${c.name} owns his death: ${JSON.stringify(await rowOf(c, VEMYN.rec))}`);
    }
    ctx.log(`ok: ${VEMYN.rec} stays gone for both owners after the reset`);
    await jump(ctx, b, ANCHOR, ACADEMY, besideOf(ODROS, 420), `B back to ${ODROS.rec}'s room`);
    await b.waitFor(standingExpr(ODROS.rec), 120_000, `${ODROS.rec} does not stand again on B's screen after the reset (B never owned his death)`)
      .catch(async (e) => { throw new Error(`${e.message}: ${JSON.stringify(await rowOf(b, ODROS.rec))}; B's facts ${JSON.stringify(await factsOf(ctx, token, nameB)).slice(0, 400)}`); });
    await jump(ctx, a, ANCHOR, ACADEMY, besideOf(ODROS, 200), `A back to ${ODROS.rec}'s room`);
    await ctx.sleep(5_000);
    assert.ok(await b.eval(standingExpr(ODROS.rec)), `${ODROS.rec} is no longer standing on B's screen once A came in: ${JSON.stringify(await rowOf(b, ODROS.rec))}`);
    assert.ok(await a.eval(deadOrGoneExpr(ODROS.rec)), `${ODROS.rec} stands again on A's screen, though A owns his death: ${JSON.stringify(await rowOf(a, ODROS.rec))}`);
    ctx.log(`ok: ${ODROS.rec} stands for B and stays gone for A`);
    noDeath(ctx, a, 'by the end');
    noDeath(ctx, b, 'by the end');
  } finally {
    for (const stop of stops) await stop();
  }

  // --- 5. once: no second Sunder, the facts as they were.
  const paid = srvEvents(ctx, 'quest.corpse_loot').filter((e) => String(e.item).toLowerCase() === SUNDER && [a.name, b.name, nameA, nameB].includes(e.name));
  assert.equal(paid.length, 0, `the server paid a Sunder after the grace to a character who had taken one: ${JSON.stringify(paid)}`);
  for (const c of [a, b]) assert.equal(await countOf(c, SUNDER), 1, `${c.name} holds ${await countOf(c, SUNDER)} Sunder at the end, not exactly one`);
  const [fa3, fb3] = [await factsOf(ctx, token, nameA), await factsOf(ctx, token, nameB)];
  assert.equal(factOn(fa3, HALL, VEMYN.ref), 'dead', `A's dead fact on ${VEMYN.rec} is gone by the end`);
  assert.equal(factOn(fa3, ACADEMY, ODROS.ref), 'dead', `A's dead fact on ${ODROS.rec} is gone by the end`);
  assert.equal(factOn(fb3, HALL, VEMYN.ref), 'dead', `B's dead fact on ${VEMYN.rec} is gone by the end`);
  assert.equal(factOn(fb3, ACADEMY, ODROS.ref), null, `B gained a fact on ${ODROS.rec} by the end`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: Dagoth Vemyn died for A and the co-fighter B, each took their own Sunder once; Dagoth Odros died for A alone and stood again for B');
}
