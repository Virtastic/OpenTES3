// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2229: A CHARM LASTS AS LONG AS THE TALK IT WAS CAST FOR, AND A SOUL HANDED IN STAYS GONE (OT3-1063 findings 2420, 2421, 2423;
// OT3-3343, OT3-3344, OT3-3386). One player in Arrille's Tradehouse, two parts that do not need each other:
//   1. THE CHARM. The scroll 'sc_vaerminaspromise' (Morrowind.esm: Charm 0 to 48 by touch, 60 s) read at Elone, a guest there, again and again while
//      the last one still runs. Each reading has its own strength: one that takes the place of the last makes her like A LESS than before sooner or
//      later; piled up (the fault of 2420) it never does. Then a talk is held open until 20 s past the 60: her liking stays (fallen back: the fault of
//      2421), and is as before after the goodbye. (Until 28 December this cast 'charming touch', which costs 225 magicka: it never went off.)
//   2. THE SOULS. A owns one empty and two filled grand soul gems, the souls of two different creatures, and logs in. One soul is handed in
//      (Player->RemoveSoulGem, the command itself; no quest is played). 40 s later, and after one more login, page and record must
//      hold the OTHER soul and the empty gem, and not the soul that was handed in. Told apart by the soul, never by the count.
// One line each: VERDICT 2420, 2421, 2423. FAIL only for what the game did. A cast that never reached Elone, a talk that opened too late, a
// liking too high to show the difference, gems that were not there before the hand-in, a lost page: NOT JUDGED. Part 2 is played whatever part 1 did.
// WITHOUT THE MENDS (8093645c): 2420 and 2421 FAIL. 2423 should FAIL (the simulator's body gives up the empty gem and reports the soul again), but which
// gem goes depends on their order in the body: a PASS there is weaker proof than the FAIL would be.
// THE HOOKS: selectench:, stance:, face:, the mouse (the cast itself is real), snapto:, sethp*:, gvar:, give:, itemstates:, mwscript:,
// the quest bot (talk, disp, bye); staff /restoreitem soul= for the filled gems while A is away (a soul a page names is never taken, s466).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Elone can be touched from where moveNear() stands (Arrille cannot: s118, the counter); the talk opens within 58 s of the last cast.
// RETAIL DATA + managed peer + TEST_HOOKS, script classes on. About 10 minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, SEYDA, STEP, acctName, ownerToken, peerLines, realTables, staffCommand } from './_phase.mjs';
import { countOf, countUntil, give, pick, relogFresh, toughen } from './_journey.mjs';
import { MARK, markAs, recordOf } from './_systems.mjs';
import { dispositionOf, goodbye, moveNear, talkTo } from './_dialogue.mjs';
import { focus, probeOf } from './_realfight.mjs';
import { runLine } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

export const SCROLL = 'sc_vaerminaspromise', CHARM = 48, CHARM_S = 60; // Morrowind.esm BOOK and its ENCH: Charm (44), touch, 0 to 48, 60 s
export const CASTS = 6, ENOUGH = 8; // readings in a round; so many without one fall in her liking are no chance any more (1 in 40,000 at best)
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
  let a = null, ready = false;
  const landed = () => peerLines(ctx).filter((l) => /combatspellhit on peer: spell=/i.test(l) && new RegExp(`resolved=${NPC}\\b`, 'i').test(l)).length;
  return {
    now: () => Date.now(),
    async start() {
      a = await ctx.launchClient(LABEL, '', boot);
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
      await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(SHOP.toLowerCase())}`, 180_000, `A starts in "${SHOP}"`);
      await markAs(a, MARKED);
      await toughen(ctx, a, 1);
    },
    async ready() { await give(ctx, a, SCROLL, 3 * CASTS); },
    liking: () => dispositionOf(a, NPC),
    /** One real cast at Elone; false when the simulator never heard of it reaching her. */
    async cast() {
      if (!ready) { await a.cmd('stance:none'); await ctx.sleep(1_500); await focus(a); ready = true; } // focus() clicks: never with a scroll in hand
      await a.cmd(`selectench:${SCROLL}`);
      await a.cmd('stance:spell');
      await moveNear(ctx, a, NPC, { reach: 110 });
      const n0 = landed();
      const at = await probeOf(a, NPC), had = await countOf(a, SCROLL);
      await a.cmd(`face:${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z + 60)}`);
      await ctx.sleep(400);
      await a.mouseHold(300); // the player's own button: the press: hook holds the use key down each frame and read fifteen scrolls in half a second
      for (let i = 0; i < 6 && landed() === n0; i++) await ctx.sleep(500);
      const read = had - await countOf(a, SCROLL);
      if (read !== 1) ctx.log(`  (one press read ${read} scrolls, ${landed() - n0} reached ${NPC})`);
      return landed() > n0;
    },
    async talk() { ready = false; await a.cmd('stance:none'); await talkTo(ctx, a, NPC, { reach: 130 }); },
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
    2420: 'a Charm cast again takes the place of the one that runs', 2421: 'a Charm holds through the talk it was cast for and ends with it',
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
  let after = 0; // readings that followed one still running, none of which made her like A less
  for (let round = 1; round <= 3 && !(judged(v, 2420) && judged(v, 2421)); round++) {
    if (round > 1) await ctx.sleep((CHARM_S + 8) * 1000); // nothing of the last round runs any more
    const d0 = await h.liking(), read = [d0];
    let from = null, last = d0;
    for (let i = 0; i < CASTS && !(judged(v, 2420) && last > d0 + 4 * NEAR); i++) {
      if (!await h.cast()) { ctx.log(`  round ${round}: reading ${i + 1} never reached ${NPC}`); continue; }
      const running = from !== null && h.now() - from < (CHARM_S - 5) * 1000;
      from = h.now();
      const d = await h.liking();
      read.push(d);
      if (running) {
        after++;
        if (d < last) { if (!judged(v, 2420)) v.ok(2420, `a weaker reading took the place of a stronger one: ${read.join(' -> ')}`); }
        else if (after >= ENOUGH && !judged(v, 2420)) v.fail(2420, `${after} readings on top of one that ran, and she never liked A less: they pile up (${read.join(' -> ')})`);
      }
      last = d;
    }
    ctx.log(`  round ${round}: ${NPC}'s liking ${read.join(' -> ')}`);
    if (from === null || judged(v, 2421)) continue;
    if (last <= d0 + 2 * NEAR) { ctx.log(`  round ${round}: the last reading was too weak to see it end`); continue; }
    const with0 = last;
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
