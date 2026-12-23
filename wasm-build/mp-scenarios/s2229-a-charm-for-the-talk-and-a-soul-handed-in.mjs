// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2229: A CHARM LASTS AS LONG AS THE TALK IT WAS CAST FOR, AND A SOUL HANDED IN STAYS GONE (OT3-1063 findings 2420, 2421, 2423;
// OT3-3343, OT3-3344, OT3-3386). One player in Arrille's Tradehouse, two parts that do not need each other:
//   1. THE CHARM. 'charming touch' (Morrowind.esm: Charm 30, touch, 30 s, no dice) on Elone, a guest there. Her liking is read four times, all
//      printed: before (D0), after the first cast (D1 = D0 + 30), after a second cast while the first still runs (D2 = D0 + 30; D0 + 60 is
//      the fault of 2420), and in the talk, held open until 20 s past the spell's 30 (D0 + 30; D0 is the fault of 2421). After the goodbye D0 again.
//   2. THE SOULS. A owns one empty and two filled grand soul gems, the souls of two different creatures, and logs in. One soul is handed in
//      (Player->RemoveSoulGem, the command itself; no quest is played). 40 s later, and after one more login, page and record must
//      hold the OTHER soul and the empty gem, and not the soul that was handed in. Told apart by the soul, never by the count.
// One line each: VERDICT 2420, 2421, 2423. FAIL only for what the game did. A cast that never reached Elone, a talk that opened too late, a
// liking too high to show the difference, gems that were not there before the hand-in, a lost page: NOT JUDGED. Part 2 is played whatever part 1 did.
// WITHOUT THE MENDS (8093645c): 2420 and 2421 FAIL. 2423 should FAIL (the simulator's body gives up the empty gem and reports the soul again), but which
// gem goes depends on their order in the body: a PASS there is weaker proof than the FAIL would be.
// THE HOOKS: learnspell:, setskill:, setmp*:, stance:, face:, press: (the cast itself is real), snapto:, sethp*:, gvar:, give:, itemstates:, mwscript:,
// the quest bot (talk, disp, bye); staff /restoreitem soul= for the filled gems while A is away (a soul a page names is never taken, s466).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Elone can be touched from where moveNear() stands (Arrille cannot: s118, the counter); the talk opens within 28 s of the second cast.
// RETAIL DATA + managed peer + TEST_HOOKS, script classes on. About 10 minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, SEYDA, STEP, acctName, ownerToken, peerLines, realTables, staffCommand } from './_phase.mjs';
import { countUntil, give, pick, relogFresh, toughen } from './_journey.mjs';
import { MARK, markAs, recordOf } from './_systems.mjs';
import { dispositionOf, goodbye, moveNear, talkTo } from './_dialogue.mjs';
import { probeOf } from './_realfight.mjs';
import { castAt, prepareCast } from './_spell.mjs';
import { runLine } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

export const SPELL = 'charming touch', CHARM = 30, CHARM_S = 30; // Morrowind.esm SPEL: Charm (44), touch, 30 to 30, 30 s
export const NPC = 'elone', SHOP = "Seyda Neen, Arrille's Tradehouse";
export const GEM = 'misc_soulgem_grand', HANDED = 'atronach_storm', KEPT = 'atronach_flame';
export const LABEL = 'cg-a', MARKED = 2229;
const TALK_BY_S = CHARM_S - 2, HOLD_S = CHARM_S + 20, NEAR = 3; // the last: units of liking that are no difference
const boot = { ...BOOT, startCell: SHOP };
const first = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 300);

/** itemstates: "1xnil/nil/atronach_storm;1xnil/nil/nil" -> { atronach_storm: 1, empty: 1 }. */
export function soulsOf(said) {
  const out = {};
  for (const one of String(said ?? '').split(';')) {
    const m = /^(\d+)x[^/]*\/[^/]*\/(.*)$/.exec(one);
    if (m) { const k = m[2] === 'nil' || m[2] === '' ? 'empty' : m[2].toLowerCase(); out[k] = (out[k] ?? 0) + Number(m[1]); }
  }
  return out;
}
/** The same of a stored character: what no state names a soul for is empty. */
export function storedSouls(doc) {
  const n = (doc?.inventory ?? []).filter((i) => String(i.id).toLowerCase() === GEM).reduce((s, i) => s + Number(i.n ?? 1), 0);
  const out = {};
  let filled = 0;
  for (const s of pick(doc?.itemStates ?? {}, GEM) ?? []) {
    if (s?.soul) { const k = String(s.soul).toLowerCase(), c = Number(s.n ?? 1); out[k] = (out[k] ?? 0) + c; filled += c; }
  }
  if (n > filled) out.empty = n - filled;
  return out;
}
const same = (have, want) => [...new Set([...Object.keys(have), ...Object.keys(want)])].every((k) => (have[k] ?? 0) === (want[k] ?? 0));
const BEFORE = { [HANDED]: 1, [KEPT]: 1, empty: 1 }, AFTER = { [KEPT]: 1, empty: 1 };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  await journey(ctx, hands(ctx));
}

/** Everything the journey does to the game, apart from what it judges (s2229plan.test.ts plays the journey with a model of it). */
function hands(ctx) {
  let a = null;
  const landed = () => peerLines(ctx).filter((l) => l.toLowerCase().includes(`combatspellhit on peer: spell=${SPELL}`) && new RegExp(`resolved=${NPC}\\b`, 'i').test(l)).length;
  return {
    now: () => Date.now(),
    async start() {
      a = await ctx.launchClient(LABEL, '', boot);
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
      await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(SHOP.toLowerCase())}`, 180_000, `A starts in "${SHOP}"`);
      await markAs(a, MARKED);
      await toughen(ctx, a, 1);
    },
    async ready() { await prepareCast(a, ctx, SPELL, 'illusion'); },
    liking: () => dispositionOf(a, NPC),
    /** One real cast at Elone; false when the simulator never heard of it reaching her. */
    async cast() {
      await a.cmd('stance:spell');
      await moveNear(ctx, a, NPC, { reach: 110 });
      const n0 = landed();
      await castAt(a, ctx, await probeOf(a, NPC));
      for (let i = 0; i < 6 && landed() === n0; i++) await ctx.sleep(500);
      return landed() > n0;
    },
    async talk() { await a.cmd('stance:none'); await talkTo(ctx, a, NPC, { reach: 130 }); },
    talking: async () => String(await a.eval('window.omw.state.uiMode||""')) === 'Dialogue',
    bye: () => goodbye(a),
    /** One empty gem from the page, two filled ones from the server while A is away, and the login they come with. */
    async stock() {
      await give(ctx, a, GEM, 1);
      await recordUntilOne(ctx);
      a.close();
      await ctx.sleep(8_000);
      const token = await ownerToken(ctx);
      for (const soul of [HANDED, KEPT]) {
        const r = await staffCommand(ctx, token, `/restoreitem ${acctName(ctx, LABEL)} ${GEM} 1 soul=${soul} s2229 setup`);
        assert.ok(r.status === 200 && r.ok !== false && /Restored 1x/.test(String(r.message ?? '')), `staff /restoreitem of a gem with a ${soul} answered ${JSON.stringify(r)}`);
      }
      await this.login();
      await countUntil(ctx, a, GEM, (n) => n === 3);
    },
    async login() {
      a = await relogFresh(ctx, a, LABEL, boot);
      await a.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the hold on the logged-out spot is over');
      await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 120_000, "A's body stands on the simulator");
    },
    async page() {
      await a.eval("window.omw.state.itemStates = null; 'cleared'");
      await a.cmd(`itemstates:${GEM}`);
      await a.waitFor("typeof window.omw.state.itemStates === 'string'", 10_000, `itemstates:${GEM} answered`);
      return soulsOf(await a.eval('window.omw.state.itemStates'));
    },
    record: async () => storedSouls(await recordOf(ctx, MARKED)),
    handIn: () => runLine(ctx, a, NPC, `Player->RemoveSoulGem "${HANDED}"`),
    errors: () => (a ? a.luaErrors() : []),
  };
}
async function recordUntilOne(ctx) { // the empty gem is in the record before A leaves
  let have = {};
  for (let i = 0; i < 20; i++) { have = storedSouls(await recordOf(ctx, MARKED)); if (same(have, { empty: 1 })) return; await ctx.sleep(2_000); }
  assert.fail(`the record marked ${MARK} ${MARKED} never held the one empty gem (${JSON.stringify(have)})`);
}

/** The run itself: `h` is hands() or the plan test's model. */
export async function journey(ctx, h) {
  const v = verdicts(ctx, {
    2420: `${SPELL} cast twice counts once`, 2421: 'a Charm holds through the talk it was cast for and ends with it',
    2423: 'a soul that was handed in stays gone, and the other one stays',
  });
  await v.play(async () => {
    await v.need('the first login', () => h.start());
    try { await charm(ctx, v, h); } catch (e) { for (const n of [2420, 2421]) if (!judged(v, n)) v.skip(n, first(e)); }
    try { await souls(ctx, v, h); } catch (e) { if (!judged(v, 2423)) v.skip(2423, first(e)); }
    const lua = h.errors();
    assert.equal(lua.length, 0, `Lua errors: ${lua.slice(0, 3).join(' | ')}`);
  });
}
const judged = (v, n) => v.lines().some((l) => new RegExp(`^VERDICT ${n} (PASS|FAIL)`).test(l));

async function charm(ctx, v, h) {
  await h.ready();
  for (let round = 1; round <= 3 && !(judged(v, 2420) && judged(v, 2421)); round++) {
    if (round > 1) await ctx.sleep((CHARM_S + 8) * 1000); // nothing of the last round runs any more
    const d0 = await h.liking();
    if (!await h.cast()) { ctx.log(`  round ${round}: the first cast never reached ${NPC}`); continue; }
    const at1 = h.now(), d1 = await h.liking();
    ctx.log(`  round ${round}: ${NPC}'s liking ${d0} before, ${d1} after the first cast`);
    if (d1 < d0 + Math.min(CHARM, 100 - d0) - NEAR) { ctx.log(`  round ${round}: the Charm did not count on the page at all (${d0} -> ${d1}): not what these findings are about, look at it`); continue; }
    const twice = await h.cast(), at2 = h.now(), d2 = await h.liking();
    ctx.log(`  round ${round}: ${d2} after the second cast, ${Math.round((at2 - at1) / 1000)} s after the first${twice ? '' : ' (it never reached her)'}`);
    if (!judged(v, 2420) && twice && at2 - at1 < (CHARM_S - 5) * 1000) {
      const once = Math.min(100, d0 + CHARM), both = Math.min(100, d0 + 2 * CHARM);
      if (both - once <= 2 * NEAR) v.skip(2420, `${NPC} likes A too well (${d0}) to tell ${once} from ${both}`);
      else if (Math.abs(d2 - once) <= NEAR) v.ok(2420, `${d0} -> ${d1} -> ${d2}; piled up it would be ${both}`);
      else if (d2 > once + NEAR) v.fail(2420, `the second cast was added to the first: ${d0} -> ${d1} -> ${d2}, not ${once}`);
    }
    if (judged(v, 2421)) continue;
    const from = twice ? at2 : at1, with0 = d2;
    await h.talk();
    const opened = (h.now() - from) / 1000;
    if (opened > TALK_BY_S) { ctx.log(`  round ${round}: the talk opened ${Math.round(opened)} s after the cast, too late for a spell of ${CHARM_S} s`); await h.bye(); continue; }
    const start = await h.liking();
    if (start < with0 - NEAR) { ctx.log(`  round ${round}: the liking was ${start} as the talk opened, ${with0} before it`); await h.bye(); continue; }
    await ctx.sleep(Math.max(0, HOLD_S * 1000 - (h.now() - from)));
    const there = await h.talking(), d3 = await h.liking();
    if (!there) { ctx.log(`  round ${round}: the talk was closed before it was over`); continue; }
    await h.bye();
    await ctx.sleep(6_000);
    const d4 = await h.liking();
    ctx.log(`  round ${round}: ${start} as the talk opened, ${d3} in it ${Math.round((h.now() - from) / 1000) - 6} s after the cast, ${d4} after the goodbye`);
    if (d3 < start - NEAR) v.fail(2421, `the Charm ran out in the middle of the talk: ${start} -> ${d3} (${d0} without it)`);
    else if (d4 > d0 + NEAR) v.fail(2421, `the Charm did not end with the talk: ${d4} after the goodbye, ${d0} before the cast`);
    else v.ok(2421, `${start} -> ${d3} in the talk, ${d4} after it`);
  }
  for (const n of [2420, 2421]) if (!judged(v, n)) v.skip(n, 'no round of three was good enough to judge it (the lines above say why)');
}

async function souls(ctx, v, h) {
  await h.stock();
  await ctx.sleep(12_000); // the body on the simulator has its pack
  const page0 = await h.page(), rec0 = await h.record();
  ctx.log(`  before the hand-in: page ${JSON.stringify(page0)}, record ${JSON.stringify(rec0)}`);
  assert.ok(same(page0, BEFORE) && same(rec0, BEFORE), `A did not hold an empty gem and the two souls after the login (page ${JSON.stringify(page0)}, record ${JSON.stringify(rec0)})`);
  await h.handIn();
  await ctx.sleep(1_000);
  const gone = await h.page();
  const left = Object.values(gone).reduce((n, x) => n + x, 0);
  assert.ok(left === 2 && gone[KEPT] === 1, `the command did not take the one gem from the page (${JSON.stringify(gone)})`); // the soul may be back already: judged below
  ctx.log(`  one second after the hand-in: page ${JSON.stringify(gone)}`);
  const look = async (when) => {
    const page = await h.page(), rec = await h.record();
    ctx.log(`  ${when}: page ${JSON.stringify(page)}, record ${JSON.stringify(rec)}`);
    for (const [where, have] of [['page', page], ['record', rec]]) {
      if (have[HANDED]) v.fail(2423, `${when}: the ${HANDED} that was handed in is back on the ${where} (${JSON.stringify(have)})`);
      else if (!same(have, AFTER)) v.fail(2423, `${when}: the ${where} holds ${JSON.stringify(have)}, not the ${KEPT} and the empty gem`);
    }
    return same(page, AFTER) && same(rec, AFTER);
  };
  await ctx.sleep(40_000); // the simulator's reports, and the page's own word for its pack
  const held = await look('40 s after the hand-in');
  await h.login();
  await ctx.sleep(20_000);
  if (await look('after one more login') && held) v.ok(2423, `the ${KEPT} and the empty gem, on page and record, before and after a login`);
}
