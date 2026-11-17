// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s782: THE REST OF THE HONEST EDGE, WITH THE PRODUCTION CHECKS ON (OT3-498). Harness mode
// ([limits] harness) skips most checks, which is how whole-map refusals (OT3-330, OT3-453)
// shipped with every scenario green. HARNESS_REAL_CHECKS=1 (testhost.ts) keeps them on. Already
// covered on that profile: trainer-paced raises and a level step (s390), 25,000 gold out of a
// chest, 1,000 arrows, five trainings, five chained restore potions, a speed buff and the Vivec
// Justice Offices trapdoor (s431), the trapdoor alone (s380). This one plays the four cases the
// ticket lists that had none:
//   1. BIG QUEST GOLD: a dialogue result's "Player->AddItem gold_001 19000" (the mwscript: hook
//      runs the line as Fargoth's result script would), just under the 20,000 a declaration may
//      gain unexplained before it is counted implausible. The pack and the SERVER'S RECORD hold it.
//   2. TAKE ALL FROM A LARGE CHEST: twenty kinds of the player's own goods (staff /give: the
//      honest stand-in for "found them earlier") put into the player's chest one by one, then the
//      window's Take All (chesttake:<net>:**: every stack in one frame). Every kind is back in the
//      pack and in the record.
//   3. STAFF /send IN THE SAME CELL: A stands 1,600 u from B in Seyda Neen (put there by an
//      MWScript Position, setup), the dashboard operator sends A to B (`/send A B`, admin.ts
//      sendTeleport: a server-ordered move). A lands beside B and stays: a same-cell jump the
//      server itself ordered is never a cell_jump.
//   4. ICARIAN FLIGHT: the retail scroll, cast as a player does (selectench, the spell stance,
//      the use key), then a jump: the player rises far faster than any walk (Jump 1000; ~8,000 u/s
//      straight up measured on prod) and is never snapped back down.
// Judged per step as s431 does: no refusal counter moved (/metrics, the COUNTERS list) and the
// server logged no refusal / anomaly / held-inventory line naming the player; every verdict is
// reported together at the end. A step whose SETUP cannot be made is reported as a scenario
// assumption, not as a punishment.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "sc_icarianflight" is the Morrowind.esm id of the
// Scroll of Icarian Flight; the landing may kill the player (vanilla: the effect can end in the
// air) -- a death is not a refusal and is only logged; 1,600 u east of the Seyda Neen spawn is
// somewhere A can stand or swim; /give, /send and the chest hooks behave with the checks on as in
// s431's setup.
// SERVER CONFIG: HARNESS_REAL_CHECKS=1; [metrics] enabled with the scenario token; the managed peer.
// RETAIL DATA + an engine baked with TEST_HOOKS=1 from a tree with this commit's global.lua (the
// '**' take). Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, METRICS_RULES, METRICS_TOKEN, RETAIL, acctName, ownerToken, staffCommand } from './_phase.mjs';
import { GOLD, STEP, LONG, NL, countOf, countUntil, docByGlobal, hasExpr, poseOf, srvMatching } from './_journey.mjs';

export const managedPeer = true;
export const serverEnv = { HARNESS_REAL_CHECKS: '1' };
export const serverRules = METRICS_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const QUEST_GOLD = 19_000;
const SCRIPT_NPC = 'fargoth';
const GOODS = ['ingred_moon_sugar_01', 'ingred_scrib_jerky_01', 'ingred_muck_01', 'ingred_marshmerrow_01', 'ingred_diamond_01',
  'ingred_russula_01', 'ingred_coprinus_01', 'ingred_bc_hypha_facia', 'p_cure_blight_s', 'p_restore_strength_s',
  'p_restore_health_s', 'p_restore_health_c', 'p_invisibility_e', 'p_fortify_strength_q', 'p_fortify_health_e',
  'p_cure_common_s', 'misc_com_bucket_01', 'misc_uni_pillow_01', 'apparatus_a_mortar_01', 'sc_healing'];
const EACH = 3;
const SCROLL = 'sc_icarianflight';
const SEND_OFFSET = 1_600;
const MARK = 'FreedSlavesCounter', MARK_VALUE = 82; // tells A's stored record apart
const COUNTERS = ['omwmp_refused_total', 'omwmp_moves_refused_total', 'omwmp_implausible_moves_total', 'omwmp_cell_change_refused_total',
  'omwmp_far_travel_refused_total', 'omwmp_cell_load_refused_total', 'omwmp_cure_refused_total', 'omwmp_implausible_gains_total',
  'omwmp_contained_actions_total', 'omwmp_unowned_drops_refused_total'];
const BAD_EVENT = /refus|anomal|implausible|inventory_held|quarantin|contain\.|snap_?back/i;
const J = (key) => `JSON.parse(window.omw.state.${key}||'{}')`;

async function metricsText(ctx) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/metrics`, { headers: { authorization: `Bearer ${METRICS_TOKEN}` } });
  if (!r.ok) throw new Error(`/metrics answered ${r.status}: is [metrics] enabled with the scenario's token?`);
  return r.text();
}
async function counters(ctx) {
  const out = {};
  for (const l of (await metricsText(ctx)).split(NL)) {
    const m = /^([a-zA-Z_:][\w:]*)(\{[^}]*\})?\s+(\S+)/.exec(l);
    if (m && COUNTERS.includes(m[1])) out[m[1] + (m[2] ?? '')] = Number(m[3]);
  }
  return out;
}
const moved = (before, after) => Object.keys(after).filter((k) => after[k] > (before[k] ?? 0)).map((k) => `${k} ${before[k] ?? 0} -> ${after[k]}`);
async function ask(c, cmd, key, what) {
  await c.eval(`if (window.omw.state) window.omw.state[${JSON.stringify(key)}] = null; 'cleared';`);
  await c.cmd(cmd);
  await c.waitFor(`typeof window.omw.state[${JSON.stringify(key)}] === 'string'`, 15_000, `${what} (${cmd} -> ${key})`);
  return String(await c.eval(`window.omw.state[${JSON.stringify(key)}]`));
}
const invCount = (doc, id) => (doc?.inventory ?? []).filter((i) => String(i.id).toLowerCase() === id).reduce((s, i) => s + Number(i.n || 0), 0);
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  assert.ok((await metricsText(ctx)).includes('omwmp_refused_total'), 'this server has no refusal surface (omwmp_refused_total is not on /metrics): nothing here can be judged');

  const a = await ctx.launchClient('edge-a', '', BOOT);
  const nameA = acctName(ctx, 'edge-a');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A: Seyda Neen is peer-held (puppetedActors)');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', LONG, 'A: settled (baselineReady)');
  const token = await ownerToken(ctx);
  await a.cmd(`gvar:${MARK}:${MARK_VALUE}`);
  await a.waitFor(hasExpr('globalVars', MARK, MARK_VALUE), STEP, 'A: marker global set');
  const myDoc = () => docByGlobal(ctx, MARK, MARK_VALUE);
  const staffGive = async (id, n) => {
    const had = await countOf(a, id);
    const r = await staffCommand(ctx, token, `/give ${nameA} ${id} ${n} s782 honest-edge setup`);
    if (r.status !== 200) return `staff /give ${id} x${n} answered ${JSON.stringify(r)}`;
    const now = await countUntil(ctx, a, id, (x) => x >= had + n, STEP);
    return now >= had + n ? null : `staff /give ${id} x${n} did not reach the pack (${had} -> ${now})`;
  };

  const bad = [];
  const assumption = (title, why) => { ctx.log(`ASSUMPTION ${title}: ${why}`); bad.push(`${title}: SCENARIO ASSUMPTION failed, not judged: ${why}`); };
  const step = async (title, fn) => {
    const c0 = await counters(ctx);
    const e0 = srvMatching(ctx, BAD_EVENT).length;
    let own = null;
    try { await fn(); } catch (e) { own = e.message.split(NL)[0]; }
    await ctx.sleep(8_000); // two inventory declarations, the progression beat, the server's answer
    const refusedNow = moved(c0, await counters(ctx));
    const events = srvMatching(ctx, BAD_EVENT).slice(e0).filter((e) => JSON.stringify(e).includes(nameA));
    const why = [own, refusedNow.length ? 'counters: ' + refusedNow.join('; ') : null,
      events.length ? 'server log: ' + events.slice(0, 3).map((e) => JSON.stringify(e).slice(0, 300)).join(' | ') : null].filter(Boolean);
    ctx.log(`${why.length ? 'PUNISHED' : 'ok      '} ${title}${why.length ? ': ' + why.join(' ;; ') : ''}`);
    if (why.length) bad.push(`${title}: ${why.join(' ;; ')}`);
  };

  // --- setup for step 2 (the chest's goods) and step 4 (the scroll), before any judging.
  const setupErr = [];
  for (const id of GOODS) { const e = await staffGive(id, EACH); if (e) setupErr.push(e); }
  const scrollErr = await staffGive(SCROLL, 1);
  const netsBefore = Object.keys(JSON.parse(await a.eval(`JSON.stringify(${J('netObjects')})`)));
  await a.cmd('chest:spawn');
  await a.waitFor(`Object.keys(${J('netObjects')}).length > ${netsBefore.length}`, STEP, 'the chest was never netted (chest:spawn)');
  const chestNet = Object.keys(JSON.parse(await a.eval(`JSON.stringify(${J('netObjects')})`))).find((k) => !netsBefore.includes(k));
  const inChest = (id) => `(((${J('containerItems')})['n:${chestNet}']||{})[${JSON.stringify(id)}]||0)`;
  const openChest = async () => { await a.cmd(`chest:open:${chestNet}`); await a.waitFor(`('n:${chestNet}' in ${J('containerItems')})`, STEP, 'the chest never answered an open'); };
  await openChest();
  const given = GOODS.filter((id) => !setupErr.some((e) => e.includes(` ${id} `)));
  for (const id of given) {
    await a.cmd(`chest:put:${id}`);
    await a.waitFor(`${inChest(id)} >= ${EACH}`, STEP, `setup: the chest never held the ${id} put in`).catch((e) => setupErr.push(e.message.split(NL)[0]));
  }
  if (setupErr.length) ctx.log(`setup trouble (step 2 judges what made it in): ${setupErr.slice(0, 5).join(' | ')}`);
  await ctx.sleep(10_000); // every setup declaration settled before the first judged step

  // --- 1. big quest gold.
  await step(`1. a quest reward of ${QUEST_GOLD} gold (a dialogue result's AddItem)`, async () => {
    const had = await countOf(a, GOLD);
    await a.cmd(`mwscript:${SCRIPT_NPC}:Player->AddItem gold_001 ${QUEST_GOLD}`);
    const now = await countUntil(ctx, a, GOLD, (x) => x >= had + QUEST_GOLD, STEP);
    assert.equal(now, had + QUEST_GOLD, `the reward did not reach the pack (${had} -> ${now}; mwscript: ${a.logMatches(/mpTestRunScript/).slice(-1)[0] ?? 'no line'})`);
    await ctx.sleep(6_000);
    assert.equal(await countOf(a, GOLD), had + QUEST_GOLD, `the reward was taken back out of the pack (${await countOf(a, GOLD)})`);
    let stored = -1;
    for (const until = Date.now() + STEP; Date.now() < until;) { stored = invCount(await myDoc(), GOLD); if (stored === had + QUEST_GOLD) break; await ctx.sleep(2_000); }
    assert.equal(stored, had + QUEST_GOLD, `the SERVER'S RECORD holds ${stored} gold, the pack ${had + QUEST_GOLD}: the reward was held back`);
  });

  // --- 2. take all from a large chest.
  if (given.length < 10) assumption('2. take all from a large chest', `only ${given.length} kinds made it into the chest (${setupErr.slice(0, 2).join(' | ')})`);
  else {
    await step(`2. take all (${given.length} kinds) from a large chest`, async () => {
      const before = new Map();
      for (const id of given) before.set(id, await countOf(a, id));
      await openChest(); // arms the container watch
      const res = await ask(a, `chesttake:${chestNet}:**`, 'chestTakeAll', 'the Take All answered');
      assert.equal(res, `*=${given.length * EACH}/${given.length}`, `Take All moved "${res}" (want ${given.length * EACH} units in ${given.length} stacks): the engine predates this scenario's hook, or the chest lost goods`);
      await ctx.sleep(6_000);
      for (const id of given) assert.equal(await countOf(a, id), before.get(id) + EACH, `${id} was taken back out of the pack (${await countOf(a, id)}, want ${before.get(id) + EACH})`);
      let missing = given;
      for (const until = Date.now() + STEP; Date.now() < until && missing.length;) {
        const doc = await myDoc();
        missing = given.filter((id) => invCount(doc, id) < before.get(id) + EACH);
        if (missing.length) await ctx.sleep(2_000);
      }
      assert.deepEqual(missing, [], `the SERVER'S RECORD is short of ${missing.length} kind(s) after the Take All: ${missing.slice(0, 6).join(', ')}`);
    });
  }

  // --- 3. staff /send inside one cell. B stays at the spawn (on land); A is put 1,600 u east by an
  // MWScript Position (setup, counted before the step's snapshot), then staff sends A back to B,
  // so step 4 takes off from solid ground.
  const b = await ctx.launchClient('edge-b', '', BOOT);
  const nameB = acctName(ctx, 'edge-b');
  await b.waitFor('String(window.omw.state.baselineReady||"") === "1"', LONG, 'B: settled (baselineReady)');
  await ctx.sleep(3_000);
  const pb = await poseOf(b);
  await a.cmd(`mwscript:${SCRIPT_NPC}:Player->Position ${Math.round(pb.x + SEND_OFFSET)} ${Math.round(pb.y)} ${Math.round(pb.z + 100)} 0`);
  await ctx.sleep(10_000); // A's scripted move settles; its same_cell_jump_script count lands before the snapshot
  const pa = await poseOf(a);
  const cellA = String(await a.eval('window.omw.state.cell||""')), cellB = String(await b.eval('window.omw.state.cell||""'));
  if (!pa || !pb || cellA !== cellB || flat(pa, pb) < 1_100) {
    assumption('3. staff /send inside one cell', `A is not 1,100+ u from B in B's cell (A ${cellA} ${JSON.stringify(pa)}, B ${cellB} ${JSON.stringify(pb)})`);
  } else {
    await step(`3. staff /send A to B ${Math.round(flat(pa, pb))} u away in ${cellA}`, async () => {
      const r = await staffCommand(ctx, token, `/send ${nameA} ${nameB} s782 honest-edge`);
      assert.equal(r.status, 200, `/send answered ${JSON.stringify(r)}`);
      const near = `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${pb.x}),p.y-(${pb.y}))<300;})()`;
      await a.waitFor(near, STEP, `A did not land beside B (A at ${JSON.stringify(await poseOf(a))})`);
      for (const until = Date.now() + 10_000; Date.now() < until;) {
        const p = await poseOf(a);
        assert.ok(p && flat(p, pb) < 600, `A was snapped back from where staff sent it: ${JSON.stringify(p)}`);
        assert.equal(String(await a.eval('window.omw.state.cell||""')), cellA, 'A left the cell after the /send');
        await ctx.sleep(500);
      }
    });
  }
  b.close();

  // --- 4. Icarian Flight.
  if (scrollErr) assumption('4. Icarian Flight', scrollErr);
  else {
    await step('4. read the Scroll of Icarian Flight and jump', async () => {
      await a.cmd(`selectench:${SCROLL}`);
      await ctx.sleep(1_000);
      const sel = await ask(a, 'selected', 'selected', 'the selection answered');
      assert.equal(sel, `item:${SCROLL}`, `the scroll is not the selected enchanted item ("${sel}")`);
      await a.cmd('stance:spell');
      await ctx.sleep(500);
      await a.cmd('press:400'); // the cast
      await countUntil(ctx, a, SCROLL, (n) => n === 0, STEP);
      assert.equal(await countOf(a, SCROLL), 0, 'the scroll was not cast (still in the pack)');
      await a.cmd('stance:none');
      await ctx.sleep(1_000);
      const start = await poseOf(a);
      await a.cmd('jump');
      let top = start.z, drop = null, prev = start;
      for (const until = Date.now() + 12_000; Date.now() < until;) {
        await ctx.sleep(200);
        const p = await poseOf(a);
        if (!p) continue;
        // A snap: the player put back near the take-off spot while still high in the air a moment before.
        if (!drop && prev.z - start.z > 800 && p.z - start.z < 100 && prev.z - p.z > 2_000) drop = `from ${Math.round(prev.z)} to ${Math.round(p.z)} in one sample`;
        top = Math.max(top, p.z); prev = p;
      }
      ctx.log(`   Icarian Flight: rose ${Math.round(top - start.z)} u; dead after landing: ${await a.eval('String(window.omw.state.dead||window.omw.state.selfDead||"")')}`);
      assert.ok(top - start.z > 1_000, `the jump rose only ${Math.round(top - start.z)} u: the scroll's Jump did not take, or the rise was held`);
      assert.equal(drop, null, `the player was snapped down mid-flight: ${drop}`);
    });
  }

  assert.deepEqual(bad, [], `an honest player was refused, undone or flagged (or a setup failed) in ${bad.length} of 4 steps:\n  ` + bad.join('\n  '));
  assert.deepEqual(a.luaErrors(), [], 'Lua errors on the client');
  ctx.log(`PASS: ${QUEST_GOLD} quest gold, a Take All of ${GOODS.length} kinds, a staff /send inside one cell and Icarian Flight: no refusal, no snap-back, no flag`);
}
