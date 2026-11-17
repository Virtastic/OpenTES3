// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s431: AN HONEST PLAYER IS NEVER PUNISHED. Six ordinary things a player does on a good evening,
// each of which the movement/false-positives audit found refused, undone or flagged by a check
// meant for cheats. Ticket OT3-158 (journey scenarios); audit report
// movement-validation-and-false-positives.md findings F1 (same-cell trapdoor), F3 (a gold rise
// over 20,000 / a big stack freezes inventory saving), F4/F8 (speed), F6 (the fifth restore
// potion), F14 (no scenario reaches a check's honest edge) and character-progression finding 1
// (fast training).
//
// *** EXPECTED TO FAIL UNTIL BRANCH ot3-fix-falsepos IS MERGED. *** This scenario documents the
// intended behaviour. It needs, from that branch: HARNESS_REAL_CHECKS=1 (testhost keeps the
// production checks ON; without it `[limits] harness` turns most of them off and every step
// here would pass without testing anything) and the one refusal surface
// (omwmp_refused_total{check}, server/src/core/refusals.ts). Step 0 fails with exactly that
// message on a server that has neither.
//
// The steps (each is judged on its own; ALL verdicts are reported together at the end):
//   1. WITHDRAW 25,000 GOLD from the player's own chest in one take (the audit's F3 trigger).
//      The pack holds it and the SERVER'S RECORD holds it too (the F3 symptom was a pack the
//      server silently stopped saving).
//   2. BUY 1,000 ARROWS in one visit to a merchant: +1,000 of one item in one declaration.
//   3. TRAIN A SKILL FIVE TIMES IN A ROW: +1 five times, 1.5 s apart; the stored skill is +5.
//   4. DRINK FIVE RESTORE POTIONS for a 50-point Strength drain (every retail Restore
//      Attribute potion restores 10): the damage reaches 0 and STAYS 0.
//   5. RUN WITH A SPEED BUFF (three Exclusive Fortify Speed potions) for eight seconds: the
//      position never jumps backwards (no rubber-band) and the player gets somewhere.
//   6. USE A SAME-CELL TRAPDOOR (Vivec, Justice Offices): lands at the other end and stays.
// After each step: no refusal counter moved (the list in COUNTERS, read from /metrics) and the
// server logged no refusal / anomaly / held-inventory line naming this player.
//   7. THE CANARY. Last, one thing no honest player can do: a skill +60 in one step. A refusal
//      counter MUST move. Without it the zeros above could mean "nothing is checked".
//
// HONEST SETUP, AND WHERE IT IS NOT. What the player owns comes from the staff /give command
// (a server-seen credit, the honest stand-in for "earned it earlier"). The actions themselves
// use test hooks where a headless browser cannot click: the chest take is the whole-stack form
// chesttake:<net>:<id>* (a native move the container watch reports, added with this scenario);
// the purchase is 1,000 barter:buypaid hook units in one frame, inside a conversation, after the
// same arrows were sold to that merchant (no retail merchant stocks 1,000). buypaid takes the
// price out of the pack as the window does (d772655a): the plain barter:buy hook moved the purse
// without the player paying, and with no conversation, so its purse op was refused
// (world.merchant_gold_refused not_talking / exceeds_paid under merchantGoldCheck = "enforce")
// and that refusal line named the player, i.e. the honest step was judged punished for a
// purchase no honest player can make. omwmp_merchant_gold_refused_total stays LOGGED only; training is
// setskill: (+1 on the base, what the Training window does); the drain is damageattr:.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - with HARNESS_REAL_CHECKS=1 the setup itself (staff gives, a 25,000 gold put, 1,000 sells)
//     is accepted; counters are snapshotted AFTER setup, so a setup refusal is logged, not failed.
//   - 1,000 hook commands in one evalAsync batch are acked within the command deadline, and the
//     merchant's container watch reports them as one aggregated take.
//   - the mwscript: hook can PositionCell the player into Vivec, Justice Offices (s380's route).
//   - a software-rendered run does not stall long enough to trip the speed gate on its own
//     (that would be finding F4, which the fix branch also addresses).
// SERVER CONFIG: HARNESS_REAL_CHECKS=1 (serverEnv); [metrics] enabled with a token; the
// server's own sim peer (managedPeer), as production always has one.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 from a tree that has
// this commit's global.lua (the chesttake '*' form). Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, METRICS_RULES, METRICS_TOKEN, RETAIL, acctName, ownerToken, staffCommand } from './_phase.mjs';
import { GOLD, STEP, LONG, NL, cellOf, countOf, countUntil, dist, poseOf, srvMatching, storedDocs } from './_journey.mjs';

export const managedPeer = true;
export const serverEnv = { HARNESS_REAL_CHECKS: '1' };
export const serverRules = METRICS_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const WITHDRAW = 25_000, ARROW = 'iron arrow', ARROWS = 1_000;
const SKILL = 'acrobatics', TRAININGS = 5;
const ATTR = 'strength', DRAIN = 50, RESTORE = 'p_restore_strength_s';
const SPEED_POTION = 'p_fortify_speed_e';
// OT3-738: the run's lane, read from Morrowind.esm (LAND heights and every placed ref of the cells
// around; the method is on the ticket): from (-16300,-69120) in -2,-9 at heading 15 deg (east of north) the ground rises 64 -> 200
// and falls to 128 over 2,000 u (never water, no step over 48 u per 100 u), and no placed object
// stands within 750 u of the line. The spawn (the cell's centre in Seyda Neen) faces north into
// something solid: a run there "moved 41 u" while the same run reversed covered 263 u (sweep of 58613fc9).
const RUN_LANE = { x: -16300, y: -69120, z: 64, headingDeg: 15 };
const SCRIPT_NPC = 'fargoth'; // a Seyda Neen NPC whose script context runs the Position (s782)
// The cell mirror is the engine's lowercase key: every comparison below is case-insensitive (s380
// skipped on the case alone in the sweep of 2026-11-17, OT3-498).
// OT3-755: start beside in_v_s_trapdoor_01 (floor hatch, 120 u away; every other load door 400+ u)
// and ride it to its far end. Started at the other end, the player fell to z -207 under the ceiling
// hatch and the Secret Library door was the nearer by 1 u (sweep of ee5bc661, both tries).
const TRAPDOOR = { cell: 'Vivec, Justice Offices', from: [-450, -791, -30], to: [3282, -1885, -112] }; // the two same-cell DODT destinations
// What must not move for an honest player. merchant_gold is logged only (see the header).
const COUNTERS = ['omwmp_refused_total', 'omwmp_moves_refused_total', 'omwmp_implausible_moves_total', 'omwmp_cell_change_refused_total',
  'omwmp_far_travel_refused_total', 'omwmp_cell_load_refused_total', 'omwmp_cure_refused_total', 'omwmp_implausible_gains_total',
  'omwmp_contained_actions_total', 'omwmp_unowned_drops_refused_total'];
const LOGGED_ONLY = ['omwmp_merchant_gold_refused_total'];
const BAD_EVENT = /refus|anomal|implausible|inventory_held|quarantin|contain\.|snap_?back/i;
const J = (key) => `JSON.parse(window.omw.state.${key}||'{}')`;

async function metricsText(ctx) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/metrics`, { headers: { authorization: `Bearer ${METRICS_TOKEN}` } });
  if (!r.ok) throw new Error(`/metrics answered ${r.status}: is [metrics] enabled with the scenario's token?`);
  return r.text();
}
/** Every sample of the watched counters: "name{labels}" -> value. */
async function counters(ctx) {
  const out = {};
  for (const l of (await metricsText(ctx)).split(NL)) {
    const m = /^([a-zA-Z_:][\w:]*)(\{[^}]*\})?\s+(\S+)/.exec(l);
    if (m && (COUNTERS.includes(m[1]) || LOGGED_ONLY.includes(m[1]))) out[m[1] + (m[2] ?? '')] = Number(m[3]);
  }
  return out;
}
const moved = (before, after, names) => Object.keys(after).filter((k) => names.includes(k.replace(/\{.*$/, '')) && after[k] > (before[k] ?? 0))
  .map((k) => `${k} ${before[k] ?? 0} -> ${after[k]}`);
async function ask(c, cmd, key, what) {
  await c.eval(`if (window.omw.state) window.omw.state[${JSON.stringify(key)}] = null; 'cleared';`);
  await c.cmd(cmd);
  await c.waitFor(`typeof window.omw.state[${JSON.stringify(key)}] === 'string'`, 15_000, `${what} (${cmd} -> ${key})`);
  return String(await c.eval(`window.omw.state[${JSON.stringify(key)}]`));
}
const skillOf = async (c) => Number(await ask(c, `skillof:${SKILL}`, 'skillOf', 'the skill read answered'));
const damageOf = async (c) => Number((await ask(c, `attrof:${ATTR}`, 'attrOf', 'the attribute read answered')).split('/')[1]);
const invCount = (doc, id) => (doc?.inventory ?? []).filter((i) => String(i.id).toLowerCase() === id).reduce((s, i) => s + Number(i.n || 0), 0);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // --- 0. the server this needs.
  const surface = (await metricsText(ctx)).includes('omwmp_refused_total');
  assert.ok(surface, 'EXPECTED UNTIL ot3-fix-falsepos IS MERGED: this server has no refusal surface (omwmp_refused_total is not on /metrics) and no HARNESS_REAL_CHECKS switch, so its checks are off in the harness and nothing here can be measured');

  const a = await ctx.launchClient('honest', '', BOOT);
  const name = acctName(ctx, 'honest');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'Seyda Neen is peer-held (puppetedActors)');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', LONG, 'the client settled (baselineReady)');
  const token = await ownerToken(ctx);
  // The player's one stored record: the only doc that carries an inventory.
  const myDoc = async () => { const docs = (await storedDocs(ctx)).filter((d) => Array.isArray(d.inventory)); return docs.length === 1 ? docs[0] : null; };
  const staffGive = async (id, n) => {
    const had = await countOf(a, id);
    const r = await staffCommand(ctx, token, `/give ${name} ${/\s/.test(id) ? JSON.stringify(id) : id} ${n} s431 honest-player setup`); // 'iron arrow' has a space: quote it (OT3-295 command line)
    assert.equal(r.status, 200, `staff /give ${id} x${n} answered ${JSON.stringify(r)}`);
    const now = await countUntil(ctx, a, id, (x) => x >= had + n, STEP);
    assert.ok(now >= had + n, `staff /give ${id} x${n} did not reach the pack (${had} -> ${now}); the command answered ${JSON.stringify(r)}`);
  };

  // --- setup: what the player owns.
  const gold0 = await countOf(a, GOLD);
  for (const n of [10_000, 10_000, 5_000]) await staffGive(GOLD, n); // /give caps one command at 10,000
  await staffGive(ARROW, ARROWS);
  await staffGive(RESTORE, 5);
  await staffGive(SPEED_POTION, 3);
  // The gold into the player's own chest.
  const netsBefore = Object.keys(JSON.parse(await a.eval(`JSON.stringify(${J('netObjects')})`)));
  await a.cmd('chest:spawn');
  await a.waitFor(`Object.keys(${J('netObjects')}).length > ${netsBefore.length}`, STEP, 'the chest was never netted (chest:spawn)');
  const chestNet = Object.keys(JSON.parse(await a.eval(`JSON.stringify(${J('netObjects')})`))).find((k) => !netsBefore.includes(k));
  const chestGold = `(((${J('containerItems')})['n:${chestNet}']||{})[${JSON.stringify(GOLD)}]||0)`;
  const openChest = async () => { await a.cmd(`chest:open:${chestNet}`); await a.waitFor(`('n:${chestNet}' in ${J('containerItems')})`, STEP, 'the chest never answered an open'); };
  await openChest();
  await a.cmd(`chest:put:${GOLD}`);
  await a.waitFor(`${chestGold} >= ${WITHDRAW}`, STEP, `the chest never held the ${WITHDRAW} gold put in (setup; chest shows ${await a.eval(chestGold)})`);
  // The arrows into a merchant's stock. A purse op is accepted only from a player in conversation
  // with that merchant (worldstate.ts goldOpRefusal: not_talking), so trades happen inside one, and
  // only an NPC whose Dialogue window really opens keeps it (a granted lock with no window is
  // released, b3db7d27; the chargen boat guard's OnActivate takes the click, s161 4f1215ac).
  const npcs = JSON.parse(await a.eval("window.omw.state.cellNpcs||'[]'"));
  assert.ok(npcs.length > 0, 'no NPC in the cell to trade with (cellNpcs)');
  let npc = null;
  for (const cand of npcs.slice(0, 6)) {
    await a.cmd(`dlg:${cand}`);
    try {
      await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `A holds the dialogue lock on "${cand}"`);
      await a.waitFor('window.omw.state.uiMode === "Dialogue"', 10_000, `"${cand}" opened a Dialogue window`);
      npc = cand;
      break;
    } catch (e) {
      ctx.log(`"${cand}" does not talk (${String(e.message).split(NL)[0]}): next`);
      await a.cmd('dlg:release');
      await ctx.sleep(1_000);
    }
  }
  assert.ok(npc, `none of the cell's NPCs opened a conversation: ${JSON.stringify(npcs.slice(0, 6))}`);
  const trading = async (fn) => { // a conversation with the merchant, its Barter window, fn, then both closed
    await a.cmd(`dlg:${npc}`);
    await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `A talks to ${npc}`);
    await a.eval('window.omw.state.barterGold = ""; 1');
    await a.cmd(`barter:open:${npc}`);
    await a.waitFor('(window.omw.state.barterGold||"") !== "" && window.omw.state.barterGold !== "no-npc"', STEP, `no barter window opened on ${npc}`);
    try { await fn(); } finally {
      await a.cmd('barter:close'); // the BarterDone and the purse op go at the close, inside the conversation
      await ctx.sleep(1_500);
      // OT3-738: and the conversation window too, as a player leaves a merchant. dlg:release only
      // lets go of the lock: the Dialogue window stayed up for the rest of the run, and a body in
      // a UI mode does not move (step 5 "ran" 41 u in eight seconds, both tries on 1d545cd5).
      await a.cmd('svc:close:Dialogue');
      await a.cmd('dlg:release');
      await a.waitFor('String(window.omw.state.uiMode||"none") === "none"', STEP, 'the merchant\'s windows closed (uiMode none)');
    }
  };
  const arrows0 = (await countOf(a, ARROW)) - ARROWS;
  await trading(async () => {
    await a.evalAsync(`Promise.all(Array.from({ length: ${ARROWS} }, () => window.omw.send(${JSON.stringify('barter:sell:' + ARROW)}, 240000))).then(() => 'sent')`);
    assert.equal(await countUntil(ctx, a, ARROW, (n) => n === arrows0, STEP), arrows0, 'setup: the 1,000 arrows did not all leave the pack for the merchant');
  });
  await ctx.sleep(10_000); // every setup declaration and anything the server holds back is settled
  const setupNoise = srvMatching(ctx, BAD_EVENT).filter((e) => JSON.stringify(e).includes(name));
  if (setupNoise.length) ctx.log(`note: the SETUP drew ${setupNoise.length} refusal/anomaly line(s) (not judged): ${JSON.stringify(setupNoise.slice(-3))}`);

  // --- the judge: one step, then what moved.
  const bad = [];
  const step = async (title, fn) => {
    const c0 = await counters(ctx);
    const e0 = srvMatching(ctx, BAD_EVENT).length;
    let own = null;
    try { await fn(); } catch (e) { own = e.message.split(NL)[0]; }
    await ctx.sleep(8_000); // two inventory declarations (2 s), the progression beat, the server's answer
    const c1 = await counters(ctx);
    const refusedNow = moved(c0, c1, COUNTERS);
    const events = srvMatching(ctx, BAD_EVENT).slice(e0).filter((e) => JSON.stringify(e).includes(name));
    const soft = moved(c0, c1, LOGGED_ONLY);
    if (soft.length) ctx.log(`  (${title}: logged only: ${soft.join('; ')})`);
    const why = [own, refusedNow.length ? 'counters: ' + refusedNow.join('; ') : null, events.length ? 'server log: ' + events.slice(0, 3).map((e) => JSON.stringify(e).slice(0, 300)).join(' | ') : null].filter(Boolean);
    ctx.log(`${why.length ? 'PUNISHED' : 'ok      '} ${title}${why.length ? ': ' + why.join(' ;; ') : ''}`);
    if (why.length) bad.push(`${title}: ${why.join(' ;; ')}`);
  };

  // --- 1. withdraw 25,000 gold in one take.
  await step('1. withdraw 25,000 gold from own chest', async () => {
    const had = await countOf(a, GOLD);
    await openChest(); // arms the container watch (15 s)
    const res = await ask(a, `chesttake:${chestNet}:${GOLD}*`, 'chestTakeAll', 'the whole-stack take answered');
    assert.equal(res, `${GOLD}=${WITHDRAW}`, `the chest did not hand over the stack (chestTakeAll "${res}"): the engine predates this scenario's hook, or the chest was empty`);
    await ctx.sleep(6_000);
    assert.equal(await countOf(a, GOLD), had + WITHDRAW, `the gold was taken back out of the pack (${await countOf(a, GOLD)}, expected ${had + WITHDRAW})`);
    let stored = -1;
    for (const until = Date.now() + STEP; Date.now() < until;) { stored = invCount(await myDoc(), GOLD); if (stored === had + WITHDRAW) break; await ctx.sleep(2_000); }
    assert.equal(stored, had + WITHDRAW, `the SERVER'S RECORD holds ${stored} gold, the pack ${had + WITHDRAW}: the declaration after the withdrawal was not saved (F3)`);
  });
  ctx.log(`   (gold at start ${gold0})`);

  // --- 2. buy 1,000 arrows.
  await step('2. buy 1,000 arrows in one visit', async () => {
    const goldBefore = await countOf(a, GOLD);
    await trading(async () => {
      await a.evalAsync(`Promise.all(Array.from({ length: ${ARROWS} }, () => window.omw.send(${JSON.stringify('barter:buypaid:' + ARROW)}, 240000))).then(() => 'sent')`);
      await ctx.sleep(1_500);
    });
    // OT3-738: the hook says why it bought nothing ("is not in the stock", "costs N, the pack holds M").
    const hookSaid = () => [...new Set(a.logMatches(/\[mp\] barter:(buypaid|buy|sell): /))].slice(-3).join(' | ') || 'the hook printed nothing';
    assert.ok(await countOf(a, GOLD) < goldBefore, `the 1,000 arrows were not paid for (gold ${goldBefore} -> ${await countOf(a, GOLD)}): barter:buypaid did not take the price; the hook: ${hookSaid()}`);
    assert.equal(await countUntil(ctx, a, ARROW, (n) => n === arrows0 + ARROWS, STEP), arrows0 + ARROWS, 'the 1,000 arrows are not all in the pack after the purchase');
    await ctx.sleep(6_000);
    assert.equal(await countOf(a, ARROW), arrows0 + ARROWS, `arrows were taken back out of the pack (${await countOf(a, ARROW)} of ${arrows0 + ARROWS})`);
    let stored = -1;
    for (const until = Date.now() + STEP; Date.now() < until;) { stored = invCount(await myDoc(), ARROW); if (stored === arrows0 + ARROWS) break; await ctx.sleep(2_000); }
    assert.equal(stored, arrows0 + ARROWS, `the SERVER'S RECORD holds ${stored} arrows, the pack ${arrows0 + ARROWS}`);
  });

  // --- 3. train five times in a row.
  await step('3. train a skill five times in a row', async () => {
    const base = await skillOf(a);
    for (let i = 1; i <= TRAININGS; i++) { await a.cmd(`setskill:${SKILL}:${base + i}`); await ctx.sleep(1_500); }
    await ctx.sleep(4_000);
    assert.equal(await skillOf(a), base + TRAININGS, `the skill was put back on the client (${await skillOf(a)}, trained to ${base + TRAININGS})`);
    let stored = -1;
    for (const until = Date.now() + STEP; Date.now() < until;) { stored = Number((await myDoc())?.stats?.skills?.[SKILL] ?? -1); if (stored === base + TRAININGS) break; await ctx.sleep(2_000); }
    assert.equal(stored, base + TRAININGS, `the SERVER'S RECORD holds ${SKILL} ${stored}, not ${base + TRAININGS}: the fifth training in a row was not saved`);
  });

  // --- 4. five restore potions for a 50-point drain.
  await a.cmd(`damageattr:${ATTR}:${DRAIN}`); // the drain is setup: what a Greater Bonewalker leaves behind
  await ctx.sleep(8_000);
  assert.equal(await damageOf(a), DRAIN, 'setup: the damageattr: hook did not drain the attribute');
  await step('4. drink five restore potions (50-point drain)', async () => {
    for (let i = 0; i < 5; i++) { await a.cmd(`use:${RESTORE}`); await ctx.sleep(2_000); }
    const after = await damageOf(a);
    assert.equal(after, 0, `five ${RESTORE} left ${after} points of ${ATTR} damage (each restores 10)`);
    for (const until = Date.now() + 10_000; Date.now() < until;) {
      const d = await damageOf(a);
      assert.equal(d, 0, `the cure was undone: ${ATTR} damage came back to ${d} after the fifth potion (F6)`);
      await ctx.sleep(1_000);
    }
  });

  // --- 5. run with a speed buff. Setup (not judged, like the drain): to an open lane, facing along it.
  await a.cmd(`mwscript:${SCRIPT_NPC}:Player->Position ${RUN_LANE.x} ${RUN_LANE.y} ${RUN_LANE.z + 60} 0`);
  const onLane = `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${RUN_LANE.x}),p.y-(${RUN_LANE.y}))<300;})()`;
  await a.waitFor(onLane, STEP, `setup: the Position did not put the player on the run's lane (at ${JSON.stringify(await poseOf(a))})`);
  const laneRad = RUN_LANE.headingDeg * Math.PI / 180;
  await a.cmd(`face:${Math.round(RUN_LANE.x + Math.sin(laneRad) * 3000)},${Math.round(RUN_LANE.y + Math.cos(laneRad) * 3000)},${RUN_LANE.z + 200}`);
  await ctx.sleep(8_000); // the scripted move settles before the step's snapshot
  await step('5. run with a speed buff', async () => {
    const mode = String(await a.eval('window.omw.state.uiMode||"none"'));
    assert.equal(mode, 'none', `SCENARIO ASSUMPTION: a UI mode is up before the run (${mode}): a body in a window does not move`);
    for (let i = 0; i < 3; i++) { await a.cmd(`use:${SPEED_POTION}`); await ctx.sleep(500); }
    const start = await poseOf(a);
    await a.cmd('walk:0,1,8000:run');
    let prev = start, far = 0, back = null;
    for (const until = Date.now() + 9_500; Date.now() < until;) {
      await ctx.sleep(250);
      const p = await poseOf(a);
      if (!p) continue;
      const d = dist({ x: p.x, y: p.y }, { x: start.x, y: start.y });
      // A pull-back: the player is suddenly much nearer the start than a moment ago.
      if (d < far - 300 && !back) back = `from ${Math.round(far)} u out back to ${Math.round(d)} u (at ${Math.round(p.x)},${Math.round(p.y)}; previous ${Math.round(prev.x)},${Math.round(prev.y)})`;
      far = Math.max(far, d); prev = p;
    }
    assert.equal(back, null, `the player was rubber-banded while running: ${back}`);
    if (far <= 600) {
      // OT3-738: WHAT HELD IT. 41 u twice on ee5bc661 with no window up, no movement counter and no
      // server line: the client blocked (a wall, a knock-down: corrPath ~0) or pulled back to an
      // avatar that did not run (corrPath large). The peer's pose, our bars and the reverse run say which.
      const st = async (k) => String(await a.eval(`window.omw.state.${k}||""`));
      const diag = { from: start, to: prev, ft: await st('selfFt'), hp: await st('selfStats'), divergence: await st('selfDivergence'),
        corrPath: await st('selfCorrPath'), snap: await st('selfSnap'), ui: await st('uiMode'), cell: await cellOf(a) };
      const back0 = await poseOf(a);
      await a.cmd('walk:0,-1,3000:run');
      await ctx.sleep(3_500);
      const back1 = await poseOf(a);
      diag.reverseRun = back0 && back1 ? Math.round(dist({ x: back1.x, y: back1.y }, { x: back0.x, y: back0.y })) : null;
      diag.clientLines = [...new Set(a.logMatches(/\[mp\] (rubber|SELF SNAP|catch-?up)/i))].slice(-4);
      assert.fail(`eight seconds of running moved the player only ${Math.round(far)} u: movement was held; ${JSON.stringify(diag)}`);
    }
  });

  // --- 6. the same-cell trapdoor.
  const guide = JSON.parse(await a.eval("window.omw.state.cellNpcs||'[]'"))[0] ?? npc;
  await a.cmd(`mwscript:${guide}:Player->PositionCell ${TRAPDOOR.from[0]} ${TRAPDOOR.from[1]} ${TRAPDOOR.from[2] + 20} 0 ${JSON.stringify(TRAPDOOR.cell)}`);
  const there = await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(TRAPDOOR.cell.toLowerCase())}`, LONG, 'arrival').then(() => true, () => false);
  if (!there) bad.push(`6. same-cell trapdoor: SCENARIO ASSUMPTION failed, not judged: the mwscript: hook could not move the player to ${TRAPDOOR.cell} (cell is "${await cellOf(a)}")`);
  else {
    await ctx.sleep(8_000); // well past the 5 s "moving" grace, so only the door can explain the jump
    await step('6. use a same-cell trapdoor', async () => {
      await a.eval('window.omw.state.doorEnter = ""; 1');
      await a.cmd('door:enter');
      await a.waitFor('String(window.omw.state.doorEnter||"") !== ""', STEP, 'no load door was used (door:enter)');
      const used = String(await a.eval('window.omw.state.doorEnter'));
      assert.ok(used.toLowerCase().endsWith(`-> ${TRAPDOOR.cell.toLowerCase()}`), `SCENARIO ASSUMPTION: the nearest load door is not a same-cell one ("${used}")`);
      const near = (r) => `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p && Math.hypot(p.x-(${TRAPDOOR.to[0]}),p.y-(${TRAPDOOR.to[1]}),p.z-(${TRAPDOOR.to[2]}))<${r};})()`;
      await a.waitFor(near(512), STEP, 'the trapdoor did not land the player at its other end');
      for (const until = Date.now() + 10_000; Date.now() < until;) {
        assert.ok(await a.eval(near(1024)), `snapped back from the trapdoor's destination: ${JSON.stringify(await poseOf(a))} (F1)`);
        assert.equal((await cellOf(a)).toLowerCase(), TRAPDOOR.cell.toLowerCase(), 'left the cell after the trapdoor');
        await ctx.sleep(500);
      }
    });
  }

  // --- 7. the canary: the counters are alive.
  const c0 = await counters(ctx);
  const base = await skillOf(a);
  await a.cmd(`setskill:${SKILL}:${Math.min(100, base + 60)}`);
  let tripped = [];
  for (const until = Date.now() + 20_000; Date.now() < until && tripped.length === 0;) { await ctx.sleep(2_000); tripped = moved(c0, await counters(ctx), COUNTERS); }
  ctx.log(`canary (a +60 skill step): ${tripped.length ? tripped.join('; ') : 'NO counter moved'}`);
  assert.ok(tripped.length > 0, 'the canary was not refused: a skill +60 in one step moved no refusal counter, so the production checks are OFF on this server (HARNESS_REAL_CHECKS not honoured) and the honest steps above were never judged');

  assert.deepEqual(bad, [], `an honest player was refused, undone or flagged in ${bad.length} of 6 steps:\n  ` + bad.join('\n  '));
  assert.deepEqual(a.luaErrors(), [], 'Lua errors on the client');
  ctx.log('PASS: 25,000 gold withdrawn, 1,000 arrows bought, five trainings, five restore potions, a buffed run and a same-cell trapdoor: no refusal, no rubber-band, no flag; and the canary was refused');
}
