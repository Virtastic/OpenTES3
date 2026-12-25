// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s875: CURES UNDER [limits] cureCheck = "enforce" (OT3-328). The ticket's Done means asks that
// cureCheck can be ENFORCED with no false refusals; until now it ran only in observe, and every
// scenario that cures something (s159, s431 step 4, s450, s724, s728) runs it in observe or in
// harness mode (which skips it). This one turns it on and plays the honest cures, with the
// production checks ON (HARNESS_REAL_CHECKS, testhost.ts):
//   1. RESTORE POTIONS: a 30-point Strength drain (damageattr:, what a Bonewalker leaves), three
//      retail Restore Strength potions drunk one after another (each restores 10). The damage
//      reaches 0 and STAYS 0 (an enforce refusal puts it back through SelfAttrDamage).
//   2. A CURE DISEASE POTION: the common disease Ataxia (learnspell:, setup), one retail Cure
//      Common Disease potion drunk. The disease leaves the engine's spellbook and the stored
//      record, and stays gone. Then the same with the blood of a vampire and of a werewolf, common diseases for their
//      first three days (finding 1783, OT3-2971: the server handed them back, in observe too). NOT covered: a real bite,
//      which the simulator reports; learnspell: is the page's own word (curecauses.test.ts has the simulator's).
//   3. THE CANARY: one cure no honest player can make: a 5-point Luck drain cleared by nothing
//      (damageattr:luck:0, no potion, spell, rest, level or quest behind it). It MUST be refused
//      (state.cure_refused kind attr_nocause, omwmp_cure_refused_total moves) and the damage
//      MUST come back. Without it the zeros of steps 1-2 could mean "nothing is checked".
// Judged per honest step: no omwmp_cure_refused_total sample moved and no state.cure_refused
// line names the player. The items come from staff /give (a server-seen credit, the honest
// stand-in for "bought them earlier"); the drinking is the use: hook (what a click on the
// potion in the inventory does).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: p_restore_strength_s and p_cure_common_s are the
// Morrowind.esm ids of the Standard Restore Strength and Cure Common Disease potions (s431 uses
// the first); the content table this peer image was built with carries effect ids (OT3-322
// gen-content-table: without them every cause is "causes only" and step 3 still refuses, as a
// no-cause cure, but steps 1-2 prove less). RETAIL DATA + the managed sim peer + an engine baked
// with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, METRICS_RULES, METRICS_TOKEN, RETAIL, SEYDA, acctName, ownerToken, staffCommand } from './_phase.mjs';
import { STEP, LONG, NL, countOf, countUntil, srvMatching, storedDocs } from './_journey.mjs';

export const managedPeer = true;
export const serverEnv = { HARNESS_REAL_CHECKS: '1' };
export const serverRules = `${METRICS_RULES}\n[limits]\ncureCheck = "enforce"\n`;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const RESTORE = 'p_restore_strength_s', CURE = 'p_cure_common_s';
export const DISEASES = ['ataxia', 'vampire blood aundae', 'werewolf blood'];
const DRAIN = 30, CANARY = 'luck', CANARY_DRAIN = 5;

async function cureRefusedTotal(ctx) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/metrics`, { headers: { authorization: `Bearer ${METRICS_TOKEN}` } });
  if (!r.ok) throw new Error(`/metrics answered ${r.status}: is [metrics] enabled with the scenario's token?`);
  const out = {};
  for (const l of (await r.text()).split(NL)) {
    const m = /^(omwmp_cure_refused_total)(\{[^}]*\})?\s+(\S+)/.exec(l);
    if (m) out[m[1] + (m[2] ?? '')] = Number(m[3]);
  }
  return out;
}
const movedSince = (before, after) => Object.keys(after).filter((k) => after[k] > (before[k] ?? 0)).map((k) => `${k} ${before[k] ?? 0} -> ${after[k]}`);
async function ask(c, cmd, key, what) {
  await c.eval(`if (window.omw.state) window.omw.state[${JSON.stringify(key)}] = null; 'cleared';`);
  await c.cmd(cmd);
  await c.waitFor(`typeof window.omw.state[${JSON.stringify(key)}] === 'string'`, 15_000, `${what} (${cmd} -> ${key})`);
  return String(await c.eval(`window.omw.state[${JSON.stringify(key)}]`));
}
const damageOf = async (c, attr) => Number((await ask(c, `attrof:${attr}`, 'attrOf', `the ${attr} read answered`)).split('/')[1]);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  const a = await ctx.launchClient('cures', '', BOOT);
  const name = acctName(ctx, 'cures');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'Seyda Neen is peer-held (puppetedActors)');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', LONG, 'the client settled (baselineReady)');
  const token = await ownerToken(ctx);
  const myDoc = async () => { const docs = (await storedDocs(ctx)).filter((d) => Array.isArray(d.inventory)); return docs.length === 1 ? docs[0] : null; };
  const storedSpells = async () => (await myDoc())?.spells?.map((s) => String(s).toLowerCase()) ?? null;
  const staffGive = async (id, n) => {
    const had = await countOf(a, id);
    const r = await staffCommand(ctx, token, `/give ${name} ${id} ${n} s875 cure setup`);
    assert.equal(r.status, 200, `staff /give ${id} x${n} answered ${JSON.stringify(r)}`);
    const now = await countUntil(ctx, a, id, (x) => x >= had + n, STEP);
    assert.ok(now >= had + n, `staff /give ${id} x${n} did not reach the pack (${had} -> ${now})`);
  };
  const refusedLines = () => srvMatching(ctx, /^state\.cure_refused$/).filter((e) => JSON.stringify(e).includes(name));

  // --- setup.
  await staffGive(RESTORE, 3);
  await staffGive(CURE, DISEASES.length);
  await ctx.sleep(4_000);

  // --- the judge for an honest step.
  const bad = [];
  const honest = async (title, fn) => {
    const m0 = await cureRefusedTotal(ctx);
    const l0 = refusedLines().length;
    let own = null;
    try { await fn(); } catch (e) { own = String(e.message).split(NL)[0]; }
    await ctx.sleep(5_000); // a cure waits up to CURE_GRACE_MS for its cause before it is refused
    const moved = movedSince(m0, await cureRefusedTotal(ctx));
    const lines = refusedLines().slice(l0).map((e) => JSON.stringify(e).slice(0, 240));
    const verdict = [own, ...moved.map((m) => `counter ${m}`), ...lines].filter(Boolean);
    ctx.log(`${verdict.length ? 'FAIL' : 'ok  '} ${title}${verdict.length ? ': ' + verdict.join(' | ') : ''}`);
    if (verdict.length) bad.push(`${title}: ${verdict.join(' | ')}`);
  };

  // --- 1. three restore potions for a 30-point drain.
  await a.cmd(`damageattr:strength:${DRAIN}`);
  await ctx.sleep(8_000);
  assert.equal(await damageOf(a, 'strength'), DRAIN, 'setup: the damageattr: hook did not drain Strength');
  await honest('1. three Restore Strength potions (30-point drain)', async () => {
    for (let i = 0; i < 3; i++) { await a.cmd(`use:${RESTORE}`); await ctx.sleep(2_000); }
    assert.equal(await damageOf(a, 'strength'), 0, 'three potions did not clear the drain');
    for (const until = Date.now() + 10_000; Date.now() < until;) {
      const d = await damageOf(a, 'strength');
      assert.equal(d, 0, `the cure was undone under enforce: Strength damage came back to ${d}`);
      await ctx.sleep(1_000);
    }
  });

  // --- 2. a Cure Common Disease potion for each.
  for (const disease of DISEASES) {
    await a.cmd(`learnspell:${disease}`);
    let held = null;
    for (const until = Date.now() + 40_000; Date.now() < until && !held?.includes(disease);) { await ctx.sleep(2_000); held = await storedSpells(); }
    assert.ok(held?.includes(disease), `setup: ${disease} never reached the stored spellbook (spells: ${JSON.stringify(held)})`);
    await honest(`2. a Cure Common Disease potion against ${disease}`, async () => {
      await a.cmd(`use:${CURE}`);
      for (const until = Date.now() + 40_000; Date.now() < until && held?.includes(disease);) { await ctx.sleep(2_000); held = await storedSpells(); }
      assert.ok(held && !held.includes(disease), `${disease} is still in the stored spellbook after the potion (spells: ${JSON.stringify(held)})`);
      await ctx.sleep(8_000);
      held = await storedSpells();
      assert.ok(held && !held.includes(disease), `the cure was undone under enforce: ${disease} came back (spells: ${JSON.stringify(held)})`);
    });
  }

  // --- 3. the canary: a cure with no cause.
  await a.cmd(`damageattr:${CANARY}:${CANARY_DRAIN}`);
  await ctx.sleep(8_000);
  assert.equal(await damageOf(a, CANARY), CANARY_DRAIN, 'setup: the damageattr: hook did not drain the canary attribute');
  await ctx.sleep(25_000); // past CURE_CAUSE_MS (20 s): the potions of step 1-2 explain nothing now
  const m0 = await cureRefusedTotal(ctx);
  const l0 = refusedLines().length;
  await a.cmd(`damageattr:${CANARY}:0`);
  let back = -1;
  for (const until = Date.now() + 20_000; Date.now() < until && back !== CANARY_DRAIN;) { await ctx.sleep(1_000); back = await damageOf(a, CANARY); }
  const canaryMoved = movedSince(m0, await cureRefusedTotal(ctx));
  const canaryLines = refusedLines().slice(l0);
  ctx.log(`canary: ${canaryMoved.join(', ') || 'no counter moved'}; ${canaryLines.length} line(s); ${CANARY} damage ${back}`);

  assert.deepEqual(bad, [], `cureCheck = "enforce" refused an honest cure:\n  ${bad.join('\n  ')}`);
  assert.ok(canaryMoved.some((k) => /kind="attr_(nocause|mismatch)"/.test(k)), `the canary was not refused (attr_nocause, or attr_mismatch if some cause is still live) (moved: ${JSON.stringify(canaryMoved)}): is cureCheck enforce and HARNESS_REAL_CHECKS on?`);
  assert.equal(back, CANARY_DRAIN, `the refused no-cause cure was not put back (${CANARY} damage ${back}, drained ${CANARY_DRAIN})`);
  assert.deepEqual(a.luaErrors(), [], 'no Lua error');
  ctx.log('PASS: honest potion cures stand under cureCheck = "enforce", and a cure with no cause is refused and undone');
}
