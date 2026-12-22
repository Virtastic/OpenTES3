// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1240: TWO PLAYERS TRAIN WITH THE SAME TRAINER THROUGH THE REAL TRAINING WINDOW (OT3-1030, the
// "training" system). No scenario had ever clicked a Training row: s431/s782 raise the skill with
// setskill: (what the window does to the base), so the window's own price, the gold leaving the
// pack, the trainer's purse rising (OT3-668's service fee held to the pack), the two game hours
// the session takes (world.lua's clock detector -> a personal rest, OT3-108) and the server's
// skill-gain check against a real session had never run together, nor for two players at once.
//
// Arrille's Tradehouse, Seyda Neen: Raflod the Braggart (Morrowind.esm NPC_, class Scout, Thieves
// Guild, AIDT Training) is the trainer. NOT Elone (OT3-1469): she is Blades, and her own "service
// refusal" line (SameFaction = 0: "I don't offer services to the public") refuses every character
// outside the Blades, as in vanilla. Raflod's refusals are a disposition below 20 and the
// Elmussa Damori betrayal (HH_CaptureSpy >= 110), neither of which a fresh character meets.
//   1. A and B stand in the shop with 1,500 gold each; the server's record has the gold.
//   2. A trains one skill (the first row the window offers that this character can take): A's
//      skill +1 on A's engine, A's gold falls by the price, A's view of Elone's purse rises by it;
//      B's clock does not move with A's two hours ([time] scale 0: the shared sky is frozen, so
//      any jump on B is A's session leaking), the server files A's hours as A's own
//      (time.personal from A), and B's view of the purse is B's own ([economy] merchantPurse
//      "character", the default).
//   3. A and B train AT ONCE (both conversations open, both rows clicked together): each +1 on its
//      own engine, each paid its own price.
//   4. The server's stored records: A's skill +2 and B's +1 on the trained skills, each pack's gold
//      what its engine shows.
//   5. A RELOG of A: the skill and the gold are what the record says.
//   6. A SERVER RESTART (SIGTERM, both rejoin by themselves): both skills and both purses of gold
//      as before, on the engines and in the records.
//   7. No refusal, anomaly (merchant_gold_anomaly: an unpaid fee), rubber-band or kick naming
//      either player; no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a ?start= character's skills are below Elone's and below their governing attributes for at
//     least one of her three rows (the scenario tries each row; it fails naming every refusal);
//   - the Training window closes the conversation when the session ends (TrainingWindow::
//     onTrainingFinished exitCurrentGuiMode), so each session is its own talk;
//   - 1,500 gold pays three sessions (price = base x iTrainingMod 10, by disposition).
// RETAIL DATA + managed peer + TEST_HOOKS (bot: questbot, give:, gvar:, skillof:). Unrun at
// commit time. Scenario only: no client Lua or engine change, no rebake.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, GOLD, relogFresh, srv } from './_journey.mjs';
import { dialogueOf, goldOf, openService, purseOf, talkTo, train, closeAll } from './_dialogue.mjs';
import { heldByPeer } from './_dayone.mjs';
import { clockOf, invCount, markAs, nameOf, noiseFor, recordUntil, restartAndRejoin, skillIdOf, skillOf, storedSkill } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
export const serverRules = '\n[time]\nscale = 0\n';

export const SHOP = "Seyda Neen, Arrille's Tradehouse";
export const TRAINER = 'raflod the braggart';
export const PURSE = 'gold_100', PILES = 15; // 1,500 gold: three sessions at up to ~500 each
export const MA = 1240, MB = 1241;
const SETTLE_MS = 12_000; // the purse op at the window's close and the 2 s inventory beat

/** One session: talk, open Training, take the first offered row this character can be trained
 *  in (`prefer` first). Returns { skill, from, to, price }. */
export async function trainOnce(ctx, c, side, prefer = null) {
  await talkTo(ctx, c, TRAINER, { side });
  await openService(c, 'Training');
  const offered = ((await dialogueOf(c))?.trainings ?? []).map(skillIdOf);
  assert.ok(offered.length > 0, `${c.name}: ${TRAINER}'s Training window lists no skill`);
  const order = prefer && offered.includes(prefer) ? [prefer, ...offered.filter((s) => s !== prefer)] : offered;
  const refusals = [];
  for (const skill of order) {
    const gold0 = await goldOf(c);
    const r = await train(c, skill, { allowFail: true });
    if (r.ok) {
      await ctx.sleep(3_000); // the two hours' progress bar and the window's close
      const price = gold0 - await goldOf(c);
      ctx.log(`  ${c.name}: trained ${skill} ${r.from} -> ${r.to} for ${price} gold`);
      await closeAll(c);
      return { skill, from: Number(r.from), to: Number(r.to), price };
    }
    refusals.push(`${skill}: ${r.result} (${r.from} -> ${r.to})`);
    if (r.result === 'no-training') await openService(c, 'Training'); // a refusal box closed it
  }
  await closeAll(c);
  throw new Error(`${c.name}: ${TRAINER} trained none of ${JSON.stringify(offered)}: ${refusals.join('; ')}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: SHOP };
  let a = await ctx.launchClient('tr-a', '', boot);
  let b = await ctx.launchClient('tr-b', '', boot);
  const names = [nameOf(ctx, 'tr-a'), nameOf(ctx, 'tr-b')];

  // --- 1. in the shop, with gold the server has seen.
  for (const [c, m] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await markAs(c, m);
    await heldByPeer(c, SHOP);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(TRAINER)}]`, 120_000, `${c.name} sees ${TRAINER}`);
    for (let i = 0; i < PILES; i++) await c.cmd(`give:${PURSE}`);
  }
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s gold`);
  }
  const g0 = { a: await goldOf(a), b: await goldOf(b) };
  assert.ok(g0.a >= PILES * 100 && g0.b >= PILES * 100, `the starting gold did not arrive (A ${g0.a}, B ${g0.b})`);
  for (const [m, g] of [[MA, g0.a], [MB, g0.b]]) {
    const d = await recordUntil(ctx, m, (x) => invCount(x, GOLD) === g);
    assert.equal(invCount(d, GOLD), g, `the stored record ${m} holds ${invCount(d, GOLD)} gold, the engine ${g}`);
  }
  const purse0 = { a: await purseOf(a, TRAINER), b: await purseOf(b, TRAINER) };
  ctx.log(`start: gold A ${g0.a} B ${g0.b}; ${TRAINER}'s purse A ${purse0.a} B ${purse0.b}`);

  // --- 2. A alone; B's clock and B's purse view stay B's.
  const clockB0 = await clockOf(b);
  const personal0 = srv(ctx, 'time.personal').filter((e) => e.from === names[0]).length;
  const t1 = await trainOnce(ctx, a, 0);
  assert.equal(t1.to, t1.from + 1, `A's ${t1.skill} rose ${t1.from} -> ${t1.to}, not by one`);
  assert.equal(await skillOf(a, t1.skill), t1.to, `A's engine reads ${t1.skill} ${await skillOf(a, t1.skill)} after the session`);
  assert.ok(t1.price > 0, `A's session cost nothing (gold ${g0.a} -> ${g0.a - t1.price})`);
  await ctx.sleep(SETTLE_MS);
  assert.equal(await goldOf(a), g0.a - t1.price, 'A\'s payment did not hold once the session settled (refused and given back?)');
  const purseA1 = await purseOf(a, TRAINER);
  assert.equal(purseA1, purse0.a + t1.price, `A's view of ${TRAINER}'s purse ${purse0.a} -> ${purseA1}, not +${t1.price}`);
  assert.equal(await purseOf(b, TRAINER), purse0.b, `A's fee reached B's view of ${TRAINER}'s purse (per-character purse expected ${purse0.b})`);
  const clockB1 = await clockOf(b);
  assert.ok(Math.abs(clockB1 - clockB0) < 0.5, `A's two training hours moved B's clock ${clockB0.toFixed(2)} -> ${clockB1.toFixed(2)} (the shared sky is frozen)`);
  const personal = srv(ctx, 'time.personal').filter((e) => e.from === names[0]);
  assert.ok(personal.length > personal0 && personal.slice(personal0).some((e) => Math.abs(Number(e.hours) - 2) < 0.5),
    `the server filed no personal 2 h for A's session: ${JSON.stringify(personal.slice(personal0))} (the two hours are A's alone, OT3-108)`);
  ctx.log(`ok: A trained ${t1.skill} alone for ${t1.price}; B's clock and purse untouched`);

  // --- 3. both at once, at the same trainer.
  const gA = await goldOf(a), gB = await goldOf(b);
  const [t2, t3] = await Promise.all([trainOnce(ctx, a, 0, t1.skill), trainOnce(ctx, b, Math.PI, t1.skill)]);
  for (const [c, t, g] of [[a, t2, gA], [b, t3, gB]]) {
    assert.equal(t.to, t.from + 1, `${c.name}'s ${t.skill} rose ${t.from} -> ${t.to} in the shared session, not by one`);
    assert.ok(t.price > 0, `${c.name}'s session at once cost nothing`);
    await ctx.sleep(1_000);
    assert.equal(await goldOf(c), g - t.price, `${c.name} paid another figure than its own price`);
  }
  await ctx.sleep(SETTLE_MS);
  assert.equal(await goldOf(a), gA - t2.price, 'A\'s second fee did not hold');
  assert.equal(await goldOf(b), gB - t3.price, 'B\'s fee did not hold');
  ctx.log(`ok: at once, A ${t2.skill} for ${t2.price}, B ${t3.skill} for ${t3.price}`);

  // --- 4. the server's records.
  const want = {
    a: { gold: await goldOf(a), skills: { [t1.skill]: t1.skill === t2.skill ? t2.to : t1.to, [t2.skill]: t2.to } },
    b: { gold: await goldOf(b), skills: { [t3.skill]: t3.to } },
  };
  const holds = (d, w) => invCount(d, GOLD) === w.gold && Object.entries(w.skills).every(([k, v]) => storedSkill(d, k) === v);
  const view = (d, w) => JSON.stringify({ gold: invCount(d, GOLD), skills: Object.fromEntries(Object.keys(w.skills).map((k) => [k, storedSkill(d, k)])) });
  for (const [m, w, who] of [[MA, want.a, 'A'], [MB, want.b, 'B']]) {
    const d = await recordUntil(ctx, m, (x) => holds(x, w));
    assert.ok(holds(d, w), `${who}'s stored record is ${view(d, w)}, the engine ${JSON.stringify(w)}`);
  }
  ctx.log(`ok: stored A ${JSON.stringify(want.a)} B ${JSON.stringify(want.b)}`);

  // --- 5. A relogs.
  a = await relogFresh(ctx, a, 'tr-a', boot);
  for (const [k, v] of Object.entries(want.a.skills)) assert.equal(await skillOf(a, k), v, `A's ${k} after the relog`);
  assert.equal(await goldOf(a), want.a.gold, 'A\'s gold after the relog');
  ctx.log('ok: A\'s training and gold came back with the relog');

  // --- 6. a server restart.
  await restartAndRejoin(ctx, [a, b]);
  for (const [c, w] of [[a, want.a], [b, want.b]]) {
    for (const [k, v] of Object.entries(w.skills)) assert.equal(await skillOf(c, k), v, `${c.name}'s ${k} after the restart`);
    assert.equal(await goldOf(c), w.gold, `${c.name}'s gold after the restart`);
  }
  for (const [m, w, who] of [[MA, want.a, 'A'], [MB, want.b, 'B']]) {
    const d = await recordUntil(ctx, m, (x) => holds(x, w), 20_000);
    assert.ok(holds(d, w), `${who}'s stored record after the restart is ${view(d, w)}, not ${JSON.stringify(w)}`);
  }
  ctx.log('ok: both trainings and both purses survived the restart');

  // --- 7. quiet.
  const noise = noiseFor(ctx, names);
  assert.deepEqual(noise.map((e) => e.event), [], `the server took honest training for cheating: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players trained with one trainer through the Training window, alone and at once; each paid its own fee, the hours were personal, and the records held through a relog and a restart');
}
