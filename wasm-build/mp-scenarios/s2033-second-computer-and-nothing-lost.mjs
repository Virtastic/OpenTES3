// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2033 (OT3-2375): A SECOND COMPUTER, AND THINGS THAT MUST NOT BE LOST. One journey, a verdict line for each finding
// (_verdicts.mjs), in the order that lets the next beat stand when one falls. What the build before each fix shows:
//   552  a new player takes the ring from the courtyard barrel, still in creation, and presses F5: the opening starts
//        again and the ring is in the barrel again. Before: the barrel is empty for that character ("moved:0", or the
//        take is undone), and the captain's door never opens without it.
//   652  A sells B three potions for 60 gold and drinks one in the moment of accepting: both have their own back, A one
//        potion less. Before: A keeps the 60 gold and B has two potions for the price of three.
//   903  A buys the pack rat from Rerlas Mon and puts three potions on it; the sim peer dies and comes back: the rat is
//        there and carries them. Before: rat and goods are deleted with the peer's session.
//   746  told to "Stay", older than a private creature's time (30 s here, 15 min live): it stands there and the rest
//        comes back off it. Before: swept two seconds after the word, goods and all. And until then it is A's: on 60271e3a
//        A's claim on it was gone 1.2 s after the purchase, so it stood in the bazaar and "Stay" had nothing to end.
//   743  Calvus Horatius, hired, given two potions, dies: A opens his body and has them back. Before: every open of the
//        body is refused ("not in your world") and the potions are gone.
//   550  A's character is opened on a second computer while the first still plays: journal, topics, kills and bounty are
//        all there; the first page is told and stays out. Before: an empty journal, no topics, no kills, bounty 0.
// SEAMS (logged when taken): snapto: from the ship to the barrel, and beside people; the loot: hook takes from barrel and
// body, share: moves the potions (a bot cannot click those windows); gold by a script's AddItem; PositionCell to the
// palace; the blow is hitn:. The purchase, "Stay" and the hire are clicked in the dialogue window. If Rerlas Mon cannot
// be bought from, scriptspawn: places the rat as her line does. If the killing cost no bounty, bounty: sets one.
// NOT HERE: no high mail finding was without a scenario (1102 and 1106 have s2082).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: ?start= takes the bazaar; the drink reaches the engine before the swap does
// (else the trade is refused as not held and is made again, three times at most); the rat, a creature, opens the share
// window and answers the Activate; one blow of 900 fells a companion of 250 health through its leader's friendly hits.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS, with the svc:open: hook of this commit (engine
// rebake): it takes a creature by name. Unrun at commit time. s2033plan.test.ts holds the lines and places to the data.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { NL, SCRIPT_CLASSES_RULES, acctName, killTally, killUntil, rowOf, scriptClassesEnv, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { GOLD, STEP, countOf, countUntil, give, mirror, pick, stageOf, trade } from './_journey.mjs';
import { chargenNameOwn, escapeWindows, leaveShip, snapTo, uiModeOf } from './_dayone.mjs';
import { aiProbeUntil, shareHolds } from './_companion.mjs';
import { moveNear } from './_dialogue.mjs';
import { restartPeer, until } from './_peerdown.mjs';
import { converse, jump, pair, runLine, seam, skipped } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

const TTL_MS = 30_000;
export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = () => ({ ...scriptClassesEnv(), OMW_PRIVATE_SPAWN_TTL_MS: String(TTL_MS) });
export const bootTimeoutMs = 420_000;
export const timeoutMs = 28 * 60_000; // expected: about 15

export const POTION = 'p_restore_health_s';
/** From the hatch to the courtyard barrel, in steps a server allows (1024 u). */
export const RING = { id: 'ring_keley', barrel: 'chargen barrel fatigue', cell: '-2,-9',
  way: [{ x: -9040, y: -73170, z: 300 }, { x: -9590, y: -72710, z: 300 }, { x: -10150, y: -72260, z: 300 }, { x: -10700, y: -71800, z: 200 }] };
export const BAZAAR = 'Mournhold, Great Bazaar', COURT = 'Mournhold, Royal Palace: Courtyard';
export const SELLER = { rec: 'rerlas mon', price: 100, quest: 'MS_BadPets', stage: 110,
  first: { topic: 'trained scribs and rats', info: '2693718122219617829' },
  sale: { topic: 'selling off', offer: '2720616721142520270', choice: 3, sold: '187517143312827253' } };
export const RAT = { rec: 'rat_pack_rerlas', greets: '1970915763165106390', stay: { choice: 1, info: '3053416069775816458' } };
export const CALVUS = { rec: 'calvus horatius', ref: 26068, health: 250, price: 250, topic: 'available for hire',
  offer: '9697308142613316392', choice: 3, taken: '180439746220217800', quest: 'Merc_Calvus' };
/** The courtyard end of the reception area's door: ground to stand on, away from the guard at the gate. */
export const COURT_AT = { x: 907, y: 217, z: 3780 }, GUARD = 'guard_helseth';
const ON_RAT = 3, ON_CALVUS = 2, FOR_SALE = 3, PAID = 60;

const st = (c, k) => c.eval(`String(window.omw.state[${JSON.stringify(k)}]||"")`);

/** One `item` out of the barrel or the body, as the game window takes it; the hook's answer. */
async function loots(ctx, c, rec, item) {
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${rec}:${item}`);
  await c.waitFor('String(window.omw.state.lootTest||"") !== ""', STEP, `${c.name}: loot:${rec} answered`).catch(() => {});
  await ctx.sleep(5_000); // a take the server refuses is undone by then
  return (await st(c, 'lootTest')) || 'no answer';
}

/** A new character, in creation: ashore, to the barrel, and the ring out of it. */
async function takesRing(ctx, d, when) {
  await d.dismissTour(15_000).catch(() => {});
  assert.notEqual(await st(d, 'chargenDone'), '1', `${when}: still in creation`);
  await escapeWindows(ctx, d);
  await leaveShip(ctx, d);
  if (/^Chargen/.test(await uiModeOf(d))) await chargenNameOwn(ctx, d, 'Nova'); // Jiub was quicker
  assert.equal(await countOf(d, RING.id), 0, `${when}: the pack starts without the ring`);
  for (const p of RING.way) await snapTo(ctx, d, p, { cell: RING.cell, within: 300, what: 'the way to the barrel' });
  await ctx.sleep(2_000);
  await escapeWindows(ctx, d);
  let said = await loots(ctx, d, RING.barrel, RING.id);
  if (said === 'no answer') { await escapeWindows(ctx, d); said = await loots(ctx, d, RING.barrel, RING.id); }
  return { said, n: await countOf(d, RING.id) };
}

/** What a character's records say on its own screen. */
async function recordOf(ctx, c) {
  await c.eval('window.omw.state.topics = null; 1');
  await c.cmd('topics');
  await c.waitFor('typeof window.omw.state.topics === "string"', 15_000, `${c.name}: topics answered`).catch(() => {});
  return { journal: await mirror(c, 'journalEngine'), topics: (await st(c, 'topics')).split(',').filter(Boolean),
    kills: await killTally(c), bounty: Number(await st(c, 'bounty')) || 0 };
}
/** What of `was` is not in `now`, in words; [] = all there. */
export function missingOf(was, now) {
  const out = [];
  for (const [q, n] of Object.entries(was.journal)) if (pick(now.journal, q) !== n) out.push(`journal ${q} ${n} reads ${pick(now.journal, q) ?? 'nothing'}`);
  const lost = was.topics.filter((t) => !now.topics.includes(t));
  if (lost.length) out.push(`${lost.length} of ${was.topics.length} topics (${lost.slice(0, 3).join(', ')})`);
  if (was.kills && !(now.kills?.rec === was.kills.rec && now.kills.n === was.kills.n)) out.push(`the kill of ${was.kills.rec} (${JSON.stringify(now.kills)})`);
  if (now.bounty !== was.bounty) out.push(`bounty ${was.bounty} reads ${now.bounty}`);
  return out;
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const v = verdicts(ctx, {
    552: 'a page reloaded in creation finds the ring in the courtyard barrel again',
    652: 'a trade whose giver drank one of the goods is undone for both sides',
    903: 'a bought pack rat and what it carries survive a restart of the sim peer',
    746: 'a pack rat told to stay is there later, with what it carries',
    743: 'the body of a dead companion opens for its owner, with what it was given',
    550: 'a character opened on a second computer brings its journal, topics, kills and bounty',
  });
  await v.play(async () => {
    // --- 552. a creation, reloaded. It touches nobody else.
    let d = null;
    try {
      d = await ctx.launchClient('itm-d', '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId: 'c' + randomBytes(12).toString('hex') });
      const first = await takesRing(ctx, d, 'first time');
      assert.ok(first.said === 'moved:1' && first.n === 1, `the barrel gave ${first.said}, ${first.n} ring(s) in the pack`);
    } catch (e) { v.skip(552, `the ring was not taken the first time: ${String(e.message).split(NL)[0]}`); d?.close(); d = null; }
    if (d) {
      await v.beat([552], 'the ring after F5', async () => {
        await d.eval('window.__omwAllowLeave = true; 1');
        await d.reload();
        await d.waitFor("window.omw && window.omw.state && window.omw.state.state === 'Joined' && window.omw.state.cell", 420_000, 'the reloaded page is in the world');
        const again = await takesRing(ctx, d, 'after F5');
        assert.ok(again.said === 'moved:1' && again.n === 1, `after the reload the barrel gave ${again.said}, ${again.n} ring(s) in the pack: the captain's door stays shut`);
        assert.deepEqual(d.luaErrors(), [], 'no Lua error in creation');
      });
      d.close();
    }

    // --- the two others, in the Great Bazaar.
    const { a, b, boot } = await v.need('A and B in the Great Bazaar', () => pair(ctx, 'itm', BAZAAR));
    await v.need('gold for both', async () => {
      for (const [c, n, side] of [[a, 500, 0], [b, 100, Math.PI / 2]]) {
        await moveNear(ctx, c, SELLER.rec, { side });
        const had = await countOf(c, GOLD);
        await runLine(ctx, c, SELLER.rec, `Player->AddItem ${GOLD} ${n}`);
        assert.ok(await countUntil(ctx, c, GOLD, (x) => x >= had + n) >= had + n, `${c.name} has its ${n} gold`);
      }
    });

    // --- 652. the trade that falls short.
    let short = null, was = null;
    try {
      for (let i = 0; i < 3 && !short; i++) {
        const has = await countOf(a, POTION);
        if (has < FOR_SALE) await give(ctx, a, POTION, FOR_SALE - has);
        await ctx.sleep(4_000); // the server has both packs as they are
        was = { a: await countOf(a, POTION), ag: await countOf(a, GOLD), b: await countOf(b, POTION), bg: await countOf(b, GOLD) };
        const done0 = srvEvents(ctx, 'trade.done').length, short0 = srvEvents(ctx, 'trade.short').length;
        const played = new Error('played by hand');
        await trade(ctx, a, b, acctName(ctx, 'itm-a'), acctName(ctx, 'itm-b'), [{ id: POTION, n: FOR_SALE }], [{ id: GOLD, n: PAID }], { between: async () => {
          await b.cmd('social:TradeConfirm:');
          await a.waitFor('Number(JSON.parse(window.omw.state.trade||"{}").theirStage) >= 2', STEP, 'B accepted');
          await Promise.all([a.cmd(`use:${POTION}`), a.cmd('social:TradeConfirm:')]);
          throw played;
        } }).catch((e) => { if (e !== played) throw e; });
        for (const by = Date.now() + 15_000; Date.now() < by && !short; await ctx.sleep(500)) short = srvEvents(ctx, 'trade.short').slice(short0)[0] ?? null;
        if (short) break;
        if (srvEvents(ctx, 'trade.done').length > done0) throw new Error('the swap went through whole: the drink came after it');
        ctx.log(`  the drink was filed before the swap, which was refused (try ${i + 1}): ${JSON.stringify(srvEvents(ctx, 'trade.cancelled').slice(-1))}`);
        await ctx.sleep(11_000);
      }
    } catch (e) { short = null; v.skip(652, `the short trade could not be staged: ${String(e.message).split(NL)[0]}`); }
    if (short) {
      await v.beat([652], 'both sides have their own again', async () => {
        await countUntil(ctx, b, GOLD, (n) => n === was.bg);
        await countUntil(ctx, a, GOLD, (n) => n === was.ag);
        await ctx.sleep(4_000);
        const now = { a: await countOf(a, POTION), ag: await countOf(a, GOLD), b: await countOf(b, POTION), bg: await countOf(b, GOLD) };
        assert.deepEqual(now, { ...was, a: was.a - 1 }, `potions and gold of A and B, ${JSON.stringify(was)} before, one drunk: ${JSON.stringify(now)}`);
      });
    } else v.skip(652, 'no swap ran short in three tries');
    const errsB = b.luaErrors();
    b.close(); // B's part is over: one page less to draw

    // --- 903. the pack rat, and the peer's death.
    const petKey = async () => Object.entries(await mirror(a, 'netObjects')).find(([, r]) => String(r).toLowerCase() === RAT.rec)?.[0] ?? null;
    const claimed = (net, on, since) => srvEvents(ctx, 'actor.follow_claim', 1e9)
      .some((e) => e.key === `n:${net}` && (e.follow != null) === on && Date.parse(e.ts) >= since);
    /** Does the server hold the rat as A's now? The last word counts: on 60271e3a the claim came and was taken back 1.2 s later. */
    const heldNow = (net) => srvEvents(ctx, 'actor.follow_claim', 1e9).filter((e) => e.key === `n:${net}`).at(-1)?.follow != null;
    const stillHeld = async (when) => { if (!heldNow(await petKey())) v.fail(746, `the rat follows nobody ${when}, and nobody told it to stay`); };
    const nearRat = () => moveNear(ctx, a, RAT.rec, { reach: 180 });
    const onRat = (want, act) => shareHolds(ctx, a, RAT.rec, POTION, want, { act });
    /** A rat of A's own, placed as her line places it. */
    const seamRat = async (why) => {
      seam(ctx, a, `the pack rat by quest: and scriptspawn: (${why})`);
      if (await stageOf(a, SELLER.quest) !== SELLER.stage) await a.cmd(`quest:${SELLER.quest}:${SELLER.stage}`);
      await a.cmd(`scriptspawn:${RAT.rec}`);
      return until(ctx, 60_000, 'no pack rat was placed for A', petKey);
    };
    /** `n` potions on the rat. Returns what the pack held before. */
    const load = async (n) => {
      const net = await petKey();
      await until(ctx, 60_000, 'the rat never followed A', async () => claimed(net, true, 0));
      const had = await countOf(a, POTION);
      const full = had >= n ? had : await give(ctx, a, POTION, n - had);
      await nearRat();
      assert.equal(await onRat(0, Array(n).fill(`share:give:${POTION}`)), 0, 'the rat starts with none');
      assert.equal(await countUntil(ctx, a, POTION, (x) => x === full - n), full - n, 'the potions left the pack');
      await nearRat();
      assert.equal(await onRat(n, []), n, `the rat carries ${n}`);
      return full;
    };
    let full = 0, carries = 0;
    try {
      const gold = await countOf(a, GOLD);
      await converse(ctx, a, SELLER.rec, [{ topic: SELLER.first.topic, expectInfo: SELLER.first.info },
        { topic: SELLER.sale.topic, expectInfo: SELLER.sale.offer }, { choice: SELLER.sale.choice, expectInfo: SELLER.sale.sold }])
        .catch((e) => ctx.log(`  the purchase: ${String(e.message).split(NL)[0]}`));
      const net = await until(ctx, 60_000, 'no rat came', petKey).catch(() => null);
      if (!net) await seamRat('the purchase placed none');
      else ctx.log(`bought: ${gold - await countOf(a, GOLD)} gold for ${RAT.rec} n:${net}`);
      full = await load(ON_RAT);
      carries = ON_RAT;
      await stillHeld('after the purchase');
    } catch (e) { v.skip(903, `no loaded pack rat to begin with: ${String(e.message).split(NL)[0]}`); }
    if (carries) {
      const held = await v.beat([903], 'the rat and its load after the restart', async () => {
        await restartPeer(ctx, a);
        await a.waitFor(standingExpr(RAT.rec), 60_000, 'the pack rat is gone after the sim peer came back');
        await nearRat();
        assert.equal(await onRat(ON_RAT, [`share:take:${POTION}`]), ON_RAT, 'what the rat carries after the restart');
        assert.equal(await countUntil(ctx, a, POTION, (x) => x === full - ON_RAT + 1), full - ON_RAT + 1, 'one potion taken back off it');
      });
      carries = held ? ON_RAT - 1 : 0;
      if (held) await stillHeld('after the restart');
    }

    // --- 746. "Stay".
    let told = 0;
    try {
      if (!carries) {
        if (!(await petKey())) await seamRat('the first is lost');
        await a.waitFor(standingExpr(RAT.rec), 60_000, 'A sees a pack rat');
        full = await load(ON_RAT - 1);
        carries = ON_RAT - 1;
      }
      await ctx.sleep(TTL_MS + 5_000); // older than its time, however the restart counts its age; it follows, so it stays
      const net = await petKey(), since = Date.now();
      await converse(ctx, a, RAT.rec, [{ greets: RAT.greets }, { choice: RAT.stay.choice, expectInfo: RAT.stay.info }]);
      await until(ctx, STEP, 'the server never heard that it stays', async () => claimed(net, false, since));
      told = Date.now();
    } catch (e) { v.skip(746, `"Stay" could not be said to a loaded rat: ${String(e.message).split(NL)[0]}`); }
    if (told) {
      await v.beat([746], 'the rat that was told to stay', async () => {
        await ctx.sleep(10_000); // five sweeps
        assert.ok(await petKey(), 'the pack rat was swept after "Stay"');
        await a.waitFor(standingExpr(RAT.rec), 5_000, 'the pack rat stands where it was told to');
        await nearRat();
        assert.equal(await onRat(carries, Array(carries).fill(`share:take:${POTION}`)), carries, 'what it carries');
        assert.equal(await countUntil(ctx, a, POTION, (x) => x === full), full, 'every potion is back in the pack, once');
      });
    }

    // --- 743. Calvus Horatius.
    let had = 0, fell = false;
    try {
      await escapeWindows(ctx, a);
      await jump(ctx, a, SELLER.rec, COURT, COURT_AT, 'the way through the city is not played');
      await a.waitFor(standingExpr(CALVUS.rec), 60_000, `A sees ${CALVUS.rec}`);
      const since = Date.now();
      await converse(ctx, a, CALVUS.rec, [{ topic: CALVUS.topic, expectInfo: CALVUS.offer }, { choice: CALVUS.choice, expectInfo: CALVUS.taken }]);
      await waitSrv(ctx, 'phase.escort', (l) => l.find((e) => Date.parse(e.ts) >= since && String(e.refKey).startsWith(`c:${CALVUS.ref}:`)), STEP, 'A has a Calvus of their own');
      const f = await aiProbeUntil(ctx, a, CALVUS.rec, (s) => /Follow/.test(s) && /player=true/.test(s), 60_000);
      assert.ok(f.ok, `he does not follow A (${f.said})`);
      had = await countOf(a, POTION);
      if (had < ON_CALVUS) had = await give(ctx, a, POTION, ON_CALVUS - had);
      assert.equal(await shareHolds(ctx, a, CALVUS.rec, POTION, 0, { act: Array(ON_CALVUS).fill(`share:give:${POTION}`) }), 0, 'he starts with none');
      assert.equal(await countUntil(ctx, a, POTION, (x) => x === had - ON_CALVUS), had - ON_CALVUS, 'the potions left the pack');
      await snapTo(ctx, a, COURT_AT, { within: 200, what: 'the far side of the courtyard' }); // away from the guard at the gate
      await until(ctx, 40_000, 'he came along', async () => { const r = await rowOf(a, CALVUS.rec); return r && Math.hypot(r.x - COURT_AT.x, r.y - COURT_AT.y) < 450; })
        .catch((e) => ctx.log(`  ${e.message}: struck where he is`));
      const kill = await killUntil(ctx, a, CALVUS.rec, { dmg: 900, every: 3_000, budgetMs: 60_000 });
      assert.equal(kill.how, 'corpse', `his death: ${JSON.stringify(kill)}`);
      fell = true;
    } catch (e) { v.skip(743, `no dead companion with something on him: ${String(e.message).split(NL)[0]}`); }
    if (fell) {
      await v.beat([743], 'the body of the companion', async () => {
        await ctx.sleep(4_000); // the peer is asked for the body
        const r = await rowOf(a, CALVUS.rec);
        await a.cmd(`snapto:${Math.round(r.x + 70)},${Math.round(r.y)},${Math.round(r.z + 8)}`);
        await ctx.sleep(2_000);
        const said = [];
        for (let i = 0; i < ON_CALVUS + 1 && await countOf(a, POTION) < had; i++) said.push(await loots(ctx, a, CALVUS.rec, POTION));
        assert.equal(await countOf(a, POTION), had, `what he was given, off his body (${said.join(', ')})`);
      });
    }

    // --- 550. the second computer.
    let old = null;
    try {
      await escapeWindows(ctx, a);
      if (await stageOf(a, SELLER.quest) === undefined) await a.cmd(`quest:${SELLER.quest}:${SELLER.stage}`);
      if (!(Number(await st(a, 'bounty')) > 0)) { seam(ctx, a, 'a bounty of 40 by the bounty: hook'); await a.cmd('bounty:40'); }
      await a.waitFor('Number(window.omw.state.bounty||0) > 0', STEP, 'A is wanted');
      await ctx.sleep(8_000); // everything said so far has reached the server
      old = await recordOf(ctx, a);
      ctx.log(`A: ${JSON.stringify(old.journal)}, ${old.topics.length} topics, kills ${JSON.stringify(old.kills)}, bounty ${old.bounty}`);
      assert.ok(Object.keys(old.journal).length > 0 && old.topics.length > 0, 'A has a journal and topics to lose');
      if (!old.kills) ctx.log('  A killed nobody on this run: the kill counts are not compared');
    } catch (e) { old = null; v.skip(550, `nothing to compare: ${String(e.message).split(NL)[0]}`); }
    let a2 = null;
    if (old) {
      await v.beat([550], 'the same character on a second computer', async () => {
        a2 = await ctx.launchClient('itm-a', '', boot); // the first page is still in the world
        await a2.waitFor('window.omw.state.restored === "1"', 120_000, 'the second page has the character');
        let gone = ['nothing read'];
        for (const by = Date.now() + 60_000; gone.length && Date.now() < by; await ctx.sleep(2_000)) gone = missingOf(old, await recordOf(ctx, a2));
        assert.deepEqual(gone, [], `the second computer is missing: ${gone.join('; ')}`);
        await a.waitFor('window.omw.state.state === "Failed" && /^SUPERSEDED/.test(String(window.omw.state.lastError||""))', STEP, 'the first page is told that the character is played elsewhere');
        await ctx.sleep(15_000);
        assert.equal(await st(a, 'state'), 'Failed', 'the first page came back by itself');
        assert.equal(await st(a2, 'state'), 'Joined', 'the second page was thrown out');
        assert.deepEqual(missingOf(old, await recordOf(ctx, a2)), [], 'and it keeps them');
      });
    }
    const errs = [...a.luaErrors(), ...errsB, ...(a2?.luaErrors() ?? [])];
    a.close();
    assert.equal(errs.length, 0, 'Lua errors:' + NL + errs.join(NL));
  });
}
