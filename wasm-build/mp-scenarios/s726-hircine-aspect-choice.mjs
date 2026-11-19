// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s726: HIRCINE'S HUNT, THE ASPECT AND THE PRIZE, PER CHARACTER. Ticket OT3-646 (Bloodmoon beat 5).
// Bloodmoon.esm, in "Solstheim, Mortrag Glacier: Huntsman's Hall": with BM_WildHunt 82 (Karstaag
// dead) the disabled bm_hircine2's own script (hircine2Script) waits for the player within 512 u,
// enables Hircine, writes 85 and puts up a three-button MessageBox (Strength / Speed / Guile); the
// button writes 87 / 88 / 89, Hircine disables himself and ENABLES one aspect: bm_hircine_straspect
// (carries bm_amulstr1), bm_hircine_spdaspect (bm_amulspd1) or bm_hircine_huntaspect
// (bm_hunterspear_unique), each with key_hircine3. The aspect's death writes 92 / 93 / 94; the gate
// bm_mazegate_03 (mazegate3Script) lets a holder of key_hircine3 through at >= 92: PositionCell out
// to "Solstheim, Mortrag Glacier", bm_ex_iceberg_collapsed enabled, BM_WildHunt 100. A private hunt:
// one character's aspect, kill and prize must not exist for another.
//
// What it proves (A and B in the hall; Karstaag taken out of both worlds with setenabled: so his
// giantScript cannot write 80 over 82 or kill the bystander; A at 82: SEAMS for the maze beats):
//   1. A walks up to Hircine's place: A's box comes up with three buttons; B, beside A with no quest,
//      gets no box and no journal entry.
//   2. A presses button 0 (Strength) by its click: 87; the Strength aspect stands for A and is not on
//      B's screen.
//   3. A kills it with real blows (hitn:): 92; A loots bm_amulstr1 and key_hircine3 from its body
//      (loot:); B's pack and journal do not move.
//   4. A activates the gate: A is outside in the Mortrag Glacier with BM_WildHunt 100; the server holds
//      A's `enabled` fact on the collapsed iceberg and B holds none.
//   5. The stored records agree and survive A's relog.
//   6. B plays the same beat choosing Speed (button 1): 88, its own aspect (the Speed one) for B
//      only, 93, bm_amulspd1, the gate, 100: a different prize, the same mechanism.
// THE HOOKS, plainly: quest: (SEAM), setenabled: (Karstaag out, SEAM), snapto: in the hall, bot:msgbox
// (s450), hitn: (s445), loot: (s460), activate: (s211), sethpbase:/sethp: (toughen).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - ?start="Solstheim, Mortrag Glacier: Huntsman's Hall" lands in the hall; snapto: (330,5616,-960)
//     stands within 512 u of bm_hircine2's placed position (278,5616,-974);
//   - a DISABLED ref's local script runs (vanilla relies on it: Hircine enables himself);
//   - the Say lines finish (SayDone) on a page without voice output, else the box never comes;
//   - the aspect's corpse can be looted with loot: for both items.
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, deadOrGoneExpr, hitUntil, killUntil, ownerToken, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, countOf, countUntil, relogFresh, toughen } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import {
  boxOf, factSet, noLuaErrors, pairIn, pressBox, refsOf, seam, seamStage, skipWithoutBloodmoon, stageIs, storedOf,
  storedStage, tablesEnv, waitBox,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
const HALL = "Solstheim, Mortrag Glacier: Huntsman's Hall", OUTSIDE = /^(solstheim, mortrag glacier|-2[56],2[56])$/i;
const HIRCINE_AT = { x: 330, y: 5616, z: -960 }, GATE = 'bm_mazegate_03', GIANT = 'bm_frost_giant';
const HUNT = 'bm_wildhunt', KEY = 'key_hircine3', ICEBERG_CELL = '-26,26';
const CHOICES = [ // button -> stage, aspect, prize
  { button: 0, stage: 87, done: 92, aspect: 'bm_hircine_straspect', prize: 'bm_amulstr1' },
  { button: 1, stage: 88, done: 93, aspect: 'bm_hircine_spdaspect', prize: 'bm_amulspd1' },
];
const MARKS = [732, 733];
let bHunt0; // B's BM_WildHunt once Karstaag is down (see run())
// OT3-822 (RC 780a3d98): Karstaag is a story actor, so A's kill is a `reset` death (worldstate.ts
// UNIQUE_RESET_HOURS, OT3-270): A keeps him dead through A's own fact, and for everyone else he
// stands again 2 game hours later (240 s at scale 30). A's turn plus the relog took 3m40s, B's
// turn began 22 s before the reset, face()'s one standing check found him dead, and he stood up
// in the middle of Hircine's speech (DisablePlayerControls) and killed B (5 blows). B now waits
// out the reset, then kills its own Karstaag (its own dead fact; giantScript OnDeath writes 82).
const RESET_HOURS = 2;
let giantDeadH; // game hour of A's kill (gameTime.abs)
const gameHours = async (c) => { try { return Number(JSON.parse(await c.eval('window.omw.state.gameTime||"{}"')).abs); } catch { return NaN; } };
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
// cd895b59 rerun (diag/s726.md): Hircine's box works (A chose Strength, B got its own box), but
// the aspect (level 100, 1850-2000 health, blows of 80-140) killed the 215-health fighter striking
// 60 a blow, and hitUntil(deadOrGoneExpr) read the respawn as "gone". Now fighters are toughened
// 8 steps and refilled every 1.5 s through the fight, strike 900 every 1 s (as for Karstaag), the
// kill is killUntil's (a striker's own death or departure is not a kill), and a death or leaving
// the hall fails by name.
const maxHp = {}; // client name -> its toughened maximum
const noDeath = (ctx, name, when) => {
  const d = srvEvents(ctx, 'player.death').filter((e) => e.name === name);
  if (d.length === 0) return;
  const hits = String(ctx.serverLogTail(1e9)).split('\n').filter((l) => /hit on peer: Generated:/.test(l)).slice(-4).map((l) => l.slice(0, 240));
  assert.fail(`${name} died ${when} (${d.length}x, last ${JSON.stringify(d.slice(-1)[0])}); the peer's last blows on avatars: ${hits.join(' | ') || '(none in the tail)'}`);
};
function keepFull(ctx, c) {
  let on = true;
  const run = (async () => { while (on) { if (maxHp[c.name]) await c.cmd(`sethp:${maxHp[c.name]}`).catch(() => {}); await ctx.sleep(1_500); } })();
  return async () => { on = false; await run; };
}
/** hircine2Script as this engine runs it (lscript:, OT3-619): where it stands (speech 6: waiting
 *  for the player within 512 u at 82; 7-9: enable and the first line; 10: the box) and how far
 *  the player is. Sweep of 1d545cd5 ended with 82 and no box twice and could not say which. */
async function hircineScript(ctx, c) {
  const n = `h${Date.now() % 1e9}`;
  await c.cmd(`lscript:bm_hircine2:${n}`);
  for (const until = Date.now() + 10_000; Date.now() < until; await ctx.sleep(500)) {
    const r = JSON.parse(String(await c.eval('window.omw.state.localScript||"{}"')));
    if (r.nonce === n) return { enabled: r.enabled, d: r.d, speech: r.vars?.speech, timer: r.vars?.timer, scripted: r.scripted, cell: await cellOf(c) };
  }
  return { cell: await cellOf(c), lscript: 'no answer' };
}

async function face(ctx, c, ch, other) {
  const g0 = await countOf(c, ch.prize);
  if (giantDeadH !== undefined && !other) { // B's turn (OT3-822): never start Hircine's scene inside Karstaag's reset window
    // OT3-831 (6700e570, both tries): the reset stands him up at giantDeadH + 2 h, before `due`, and
    // he (Fight 90, blows of 80-125) beat the idle, unrefilled B (515) to death in 10 s. B is kept
    // full through the whole wait and the wait ends the moment he stands for B.
    const due = giantDeadH + RESET_HOURS + 0.25;
    const stopFull = keepFull(ctx, c);
    let stands = false;
    try {
      for (const until = Date.now() + 10 * 60_000; Date.now() < until; await ctx.sleep(2_000)) {
        if (await c.eval(standingExpr(GIANT))) { stands = true; break; }
        noDeath(ctx, c.name, 'waiting out Karstaag\'s reset');
        const now = await gameHours(c);
        if (!Number.isFinite(now) || now >= due) break;
      }
      if (!stands) stands = await c.waitFor(standingExpr(GIANT), 60_000, 'x').then(() => true, () => false);
    } finally { await stopFull(); }
    ctx.log(`  ${c.name}: game hour ${await gameHours(c)} (Karstaag died at ${giantDeadH}, reset after ${RESET_HOURS} h): he ${stands ? 'stands again' : 'is still down'} for ${c.name}; BM_WildHunt ${await stageOf(c, HUNT)}`);
    noDeath(ctx, c.name, 'waiting out Karstaag\'s reset');
  }
  if (await c.eval(standingExpr(GIANT))) { // B's turn: Karstaag stands again in B's world (a respawn or a per-character death)
    ctx.log(`  (${c.name} sees ${GIANT} standing: killed first)`);
    const stopFull = keepFull(ctx, c);
    const k = await killUntil(ctx, c, GIANT, { dmg: 900, every: 1_000, budgetMs: 60_000 }).finally(stopFull);
    noDeath(ctx, c.name, `fighting ${GIANT}`);
    assert.ok(k.n >= 0, `${c.name}: ${GIANT} never died from ${c.name}'s blows (${k.why ?? k.how})`);
  }
  // OT3-831: >= 82 already (B's own kill of Karstaag, or an engine without OT3-831 that replays A's) is not regressed.
  if (Number(await stageOf(c, HUNT) ?? 0) < 82) await seamStage(ctx, c, HUNT, 82, 'the maze, Carius and Heart-Fang are not played');
  await snapTo(ctx, c, HIRCINE_AT, { cell: HALL, within: 300, what: "Hircine's place" });
  const box = await waitBox(ctx, c, { buttons: 3, ms: 120_000 });
  if (!box) noDeath(ctx, c.name, "waiting for Hircine's box"); // OT3-822: a death names itself, not a missing box
  assert.ok(box, `${c.name}: Hircine's three-button box never came (BM_WildHunt ${await stageOf(c, HUNT)}; on screen ${JSON.stringify((await boxOf(c)).msgboxButtons)}; hircine2Script ${JSON.stringify(await hircineScript(ctx, c))})`);
  await stageIs(c, HUNT, 85, "Hircine's question");
  if (other) {
    const ob = await boxOf(other);
    assert.ok(!ob.msgbox, `${other.name} (not on the hunt) got a box beside Hircine: ${JSON.stringify(ob.msgboxButtons)}`);
    assert.equal(await stageOf(other, HUNT), bHunt0, `${c.name}'s Hircine wrote ${other.name}'s ${HUNT}`);
  }
  await pressBox(c, ch.button);
  await stageIs(c, HUNT, ch.stage, `the answer (button ${ch.button})`);
  await c.waitFor(standingExpr(ch.aspect), 120_000, `${c.name}: ${ch.aspect} never stood (hircine2Script's Enable after the speech)`);
  if (other) assert.equal(await other.eval(standingExpr(ch.aspect)), false, `${other.name} sees ${c.name}'s ${ch.aspect}`);
  const stopFull = keepFull(ctx, c);
  const k = await killUntil(ctx, c, ch.aspect, { dmg: 900, every: 1_000, budgetMs: 120_000 }).finally(stopFull);
  noDeath(ctx, c.name, `fighting ${ch.aspect}`);
  assert.ok(k.n >= 0, `${c.name}: ${ch.aspect} never died from ${c.name}'s blows (${k.why ?? k.how})`);
  assert.equal((await cellOf(c)).toLowerCase(), HALL.toLowerCase(), `${c.name} is not in the hall after killing ${ch.aspect}`);
  await stageIs(c, HUNT, ch.done, 'the aspect\'s death');
  for (const it of [ch.prize, KEY]) await c.cmd(`loot:${ch.aspect}:${it}`);
  assert.ok(await countUntil(ctx, c, ch.prize, (x) => x > g0) > g0, `${c.name}: ${ch.prize} did not come off the aspect`);
  assert.ok(await countUntil(ctx, c, KEY, (x) => x > 0) > 0, `${c.name}: ${KEY} did not come off the aspect`);
  await c.cmd(`activate:${GATE}`);
  await c.waitFor(`${OUTSIDE}.test(String(window.omw.state.cell||""))`, LONG, `${c.name}: the gate did not let ${c.name} out (cell "${await cellOf(c)}")`);
  await stageIs(c, HUNT, 100, 'through the gate', LONG);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer('-26,26')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, HALL, 'hh', MARKS);
  const token = await ownerToken(ctx);
  const iceberg = refsOf(ICEBERG_CELL, 'bm_ex_iceberg_collapsed');
  for (const c of [a, b]) assert.equal(await stageOf(c, HUNT), undefined, `${c.name} already has ${HUNT}`);
  // KARSTAAG FIRST, ON THE PEER. Sweeps of 1d545cd5 and 468af73c: setenabled: hid him on each
  // client only (a client's toggle of a content actor in a peer-held cell is refused, OT3-166;
  // bm_frost_giant is not phase-relevant), the peer's Karstaag (1500 health, blows of 80-125,
  // Fight 90) killed both 215-health avatars in the hall, and both respawned in Seyda Neen
  // ("hircine2Script {scripted:false, cell:-2,-9}"). A kills him with real blows instead
  // (900 a blow, under [limits] maxHitDamage 1000), before anyone is toughened or snapped.
  seam(ctx, a, `${GIANT} killed by A's blows before the hunt (Karstaag's fight is the beat before; alive he kills a fresh character and rewrites 82 to 80 within 1028 u)`);
  await a.waitFor(standingExpr(GIANT), LONG, `${a.name} does not see ${GIANT} in the hall`);
  const giantBlows = await hitUntil(ctx, a, GIANT, deadOrGoneExpr(GIANT), { dmg: 900, every: 1_000, budgetMs: 60_000 });
  assert.ok(giantBlows >= 0, `${a.name}: ${GIANT} never died from A's blows`);
  giantDeadH = await gameHours(a);
  await b.waitFor(deadOrGoneExpr(GIANT), LONG, `${b.name} still sees ${GIANT} standing after A killed him`);
  // B's own engine runs giantScript too (client class): within 1028 u of a living Karstaag B's
  // journal reads 80 by B's own proximity, as in vanilla. B's journal from here on is the baseline
  // A's hunt must not move.
  bHunt0 = await stageOf(b, HUNT);
  ctx.log(`  Karstaag down in ${giantBlows} blows; journals now A ${await stageOf(a, HUNT)}, B ${bHunt0}`);
  assert.ok(!(Number(bHunt0 ?? 0) >= 82), `A's kill of Karstaag wrote B's ${HUNT} ${bHunt0} (his OnDeath ran as B's on B's engine)`);
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  await snapTo(ctx, b, { ...HIRCINE_AT, y: HIRCINE_AT.y - 250 }, { cell: HALL, within: 300, what: 'beside Hircine\'s place' });

  // --- 1-4. A's hunt, B beside.
  const bPrize = await countOf(b, CHOICES[0].prize);
  await face(ctx, a, CHOICES[0], b);
  await ctx.sleep(5_000);
  assert.equal(await stageOf(b, HUNT), bHunt0, `A's hunt wrote B's ${HUNT}`);
  assert.equal(await countOf(b, CHOICES[0].prize), bPrize, "B received A's prize");
  assert.equal(await countOf(b, KEY), 0, "B received A's key");
  if (iceberg.length) {
    let ea = new Set(), eb = new Set();
    for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
      [ea, eb] = [await factSet(ctx, token, 'hh-a', ICEBERG_CELL, 'enabled'), await factSet(ctx, token, 'hh-b', ICEBERG_CELL, 'enabled')];
      if (iceberg.every((k) => ea.has(k))) break;
    }
    assert.ok(iceberg.every((k) => ea.has(k)), `A holds no enabled fact on the collapsed iceberg ${JSON.stringify(iceberg)}`);
    assert.ok(!iceberg.some((k) => eb.has(k)), "the collapsed iceberg was enabled for B too");
  } else ctx.log('WARN: phase-refs.json lists no bm_ex_iceberg_collapsed ref in -26,26: the enabled-fact check is skipped');
  ctx.log('ok: A chose Strength, killed its aspect, took the amulet and left the glacier (BM_WildHunt 100)');

  // --- 5. records and a relog.
  await ctx.sleep(5_000);
  assert.equal(storedStage(await storedOf(ctx, MARKS[0]), HUNT), 100, "A's stored BM_WildHunt is not 100");
  assert.equal(storedStage(await storedOf(ctx, MARKS[1]), HUNT), bHunt0, "B's stored record holds A's hunt");
  a = await relogFresh(ctx, a, 'hh-a', { ...BOOT, startCell: HALL });
  await stageIs(a, HUNT, 100, 'after the relog');
  assert.ok((await countOf(a, CHOICES[0].prize)) >= 1, "A lost Hircine's prize across the relog");

  // --- 6. B's hunt, the other choice.
  await face(ctx, b, CHOICES[1], null);
  assert.equal(await countOf(b, CHOICES[0].prize), bPrize, "B, who chose Speed, got the Strength prize");
  assert.equal(await stageOf(a, HUNT), 100, "B's hunt moved A's journal");
  noLuaErrors(a, b);
  ctx.log('PASS: Hircine\'s Hunt ended privately for each: their own question, aspect, prize and way out');
}
