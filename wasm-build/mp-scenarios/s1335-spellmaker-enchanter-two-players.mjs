// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1335: TWO PLAYERS AT THE SPELLMAKER AND THE ENCHANTER, AT ONCE AND IN TURN (OT3-1063, the
// single-player game with friends: pass 10 read the code of these two services for two players,
// this plays it). In Morrowind one player has Estirdalin (Spellmaking) and Galbedir (Enchanting)
// in Balmora's Guild of Mages to themselves. With a friend, each must get the real window while
// the other is in a window of the same NPC or the other one, and closing a window without buying
// must cost neither of them anything nor move a purse.
//
//   1. A and B in Balmora, Guild of Mages, 500 gold each (the server has seen it).
//   2. AT ONCE, TWO NPCS: A opens Estirdalin's SpellCreation window while B opens Galbedir's
//      Enchanting window; both open (the bot's service:); both close.
//   3. IN TURN, SWAPPED: A at Galbedir (Enchanting), B at Estirdalin (SpellCreation).
//   4. AT ONCE, ONE NPC: A and B both open Estirdalin's SpellCreation window at the same moment
//      (s1240 does this with a trainer): both open.
//   5. Nothing bought: each player's gold and each player's view of both purses are what they
//      were; the stored gold matches the engines.
//   6. BOTH BUY A SPELL AT ONCE, ONE NPC (finding 033: the bot's spellmake:, the window's own
//      effect list, name and Buy): A and B, who both know Fire Bite, each make a Fire Damage spell
//      at Estirdalin at the same moment. Each pays exactly the price its window showed; each one's
//      view of Estirdalin's purse rises by its own price and not by the friend's (per-character
//      purse); each knows its own spell, registered with the server under its own name; the stored
//      gold matches the engines.
//   7. B BUYS AN ENCHANTMENT while A stands by (the bot's enchant:): a ring and a common soul gem
//      holding a mudcrab, one Fire Damage effect. B pays the price shown; the ring and the gem are
//      used up and the new item is B's, registered under its name; B's view of Galbedir's purse
//      rises by the price, A's does not move; stored gold matches.
//   8. No refusal (a dialogue lock held against the friend), anomaly, rubber-band or kick naming
//      either player, through the purchases too; no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a ?start= into the Balmora hall puts both within reach of Estirdalin and Galbedir;
//   - both serve a non-member (vanilla: they do), so service: is not 'refused';
//   - the dialogue lock lets two characters talk to one NPC at once (s1240's trainer did);
//   - Fire Bite (learnspell:) teaches Fire Damage to both windows, and a magnitude-1 effect on
//     expensive_ring_01 fits its enchantment capacity;
//   - the soul is givesoul:'s, so it is on B's engine only (the server never takes a soul it did
//     not hand out, core/playerstate.ts); honest play gets it from a trapped creature. A refusal
//     or anomaly about the gem or the new ring in leg 7 is a finding either way: say which.
// RETAIL DATA + managed peer + TEST_HOOKS (bot: with spellmake:/enchant:, give:, givesoul:,
// learnspell:). Unrun at commit time. Needs an engine bake with 3b69f462c (the engine step).
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, GOLD } from './_journey.mjs';
import { bot, closeAll, countOf, goldOf, goodbye, openService, purseOf, talkTo } from './_dialogue.mjs';
import { invCount, markAs, nameOf, noiseFor, recordUntil } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const HALL = 'Balmora, Guild of Mages';
export const SPELLMAKER = 'estirdalin', ENCHANTER = 'galbedir';
export const MA = 1338, MB = 1339;
export const TEACHER = 'fire bite', EFFECT = 'FireDamage';
export const RING = 'expensive_ring_01', GEM = 'misc_soulgem_common', SOUL = 'mudcrab';
export const SPELL_A = 'Ember of A', SPELL_B = 'Ember of B', RING_B = 'Ring of B';

const recordInfo = async (c) => JSON.parse(await c.eval('window.omw.state.netRecordInfo||"{}"'));
const namedExpr = (name) =>
  `Object.values(JSON.parse(window.omw.state.netRecordInfo||"{}")).some(function(v){return v && v.name === ${JSON.stringify(name)};})`;

/** Talk to `npc`, open its `mode` window, fill it and Buy (the bot's spellmake: / enchant:). */
async function purchase(ctx, c, npc, mode, verb, side) {
  await talkTo(ctx, c, npc, { side });
  await openService(c, mode);
  const r = await bot(c, verb, { what: `${verb} at ${npc}` });
  await goodbye(c).catch(() => {});
  await closeAll(c);
  return r;
}

/** Talk to `npc` and open its `mode` window; then close it without buying. */
async function visit(ctx, c, npc, mode, side) {
  await talkTo(ctx, c, npc, { side });
  const r = await openService(c, mode);
  await ctx.sleep(2_000); // the window stays up a moment, as a player's would
  await goodbye(c).catch(() => {});
  await closeAll(c);
  return r;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HALL };
  const a = await ctx.launchClient('se-a', '', boot);
  const b = await ctx.launchClient('se-b', '', boot);
  const names = [nameOf(ctx, 'se-a'), nameOf(ctx, 'se-b')];

  // --- 1. in the hall, with gold.
  for (const [c, m] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await markAs(c, m);
    for (let i = 0; i < 5; i++) await c.cmd('give:gold_100');
  }
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s gold`);
  }
  const g0 = { a: await goldOf(a), b: await goldOf(b) };
  assert.ok(g0.a >= 500 && g0.b >= 500, `the gold did not arrive (A ${g0.a}, B ${g0.b})`);
  const purses0 = {};
  for (const [k, c] of [['a', a], ['b', b]]) {
    purses0[k] = { s: await purseOf(c, SPELLMAKER), e: await purseOf(c, ENCHANTER) };
  }

  // --- 2. at once, two NPCs.
  await Promise.all([visit(ctx, a, SPELLMAKER, 'SpellCreation', 0), visit(ctx, b, ENCHANTER, 'Enchanting', Math.PI)]);
  ctx.log('ok: A at the spellmaker and B at the enchanter at once');
  // --- 3. in turn, swapped.
  await visit(ctx, a, ENCHANTER, 'Enchanting', 0);
  await visit(ctx, b, SPELLMAKER, 'SpellCreation', Math.PI);
  ctx.log('ok: swapped, in turn');
  // --- 4. at once, one NPC.
  await Promise.all([visit(ctx, a, SPELLMAKER, 'SpellCreation', 0), visit(ctx, b, SPELLMAKER, 'SpellCreation', Math.PI)]);
  ctx.log('ok: both at the spellmaker at once');

  // --- 5. nothing bought, nothing paid.
  await ctx.sleep(8_000);
  for (const [k, c] of [['a', a], ['b', b]]) {
    assert.equal(await goldOf(c), g0[k], `${c.name} paid for a window it closed`);
    assert.equal(await purseOf(c, SPELLMAKER), purses0[k].s, `${c.name}'s view of Estirdalin's purse moved`);
    assert.equal(await purseOf(c, ENCHANTER), purses0[k].e, `${c.name}'s view of Galbedir's purse moved`);
  }
  for (const [m, g, who] of [[MA, g0.a, 'A'], [MB, g0.b, 'B']]) {
    const d = await recordUntil(ctx, m, (x) => invCount(x, GOLD) === g);
    assert.equal(invCount(d, GOLD), g, `${who}'s stored gold is ${invCount(d, GOLD)}, the engine ${g}`);
  }

  // --- 6. both buy a spell at Estirdalin at once.
  for (const c of [a, b]) await c.cmd(`learnspell:${TEACHER}`);
  const [pa, pb] = await Promise.all([
    purchase(ctx, a, SPELLMAKER, 'SpellCreation', `spellmake:${EFFECT}:2:${SPELL_A}`, 0),
    purchase(ctx, b, SPELLMAKER, 'SpellCreation', `spellmake:${EFFECT}:3:${SPELL_B}`, Math.PI),
  ]);
  ctx.log(`bought at once: A "${SPELL_A}" for ${pa.price} (gold ${pa.goldDelta}), B "${SPELL_B}" for ${pb.price} (gold ${pb.goldDelta})`);
  for (const [r, who] of [[pa, 'A'], [pb, 'B']]) {
    assert.ok(r.price > 0, `${who}'s spellmaking window showed no price: ${JSON.stringify(r)}`);
    assert.equal(r.goldDelta, -r.price, `${who} paid ${-r.goldDelta} for a spell its window priced ${r.price}`);
  }
  await ctx.sleep(8_000);
  const g1 = { a: g0.a - pa.price, b: g0.b - pb.price };
  assert.equal(await goldOf(a), g1.a, 'A\'s gold after the spell is not its price off');
  assert.equal(await goldOf(b), g1.b, 'B\'s gold after the spell is not its price off');
  assert.equal(await purseOf(a, SPELLMAKER), purses0.a.s + pa.price, `A's view of Estirdalin's purse did not rise by A's price ${pa.price}`);
  assert.equal(await purseOf(b, SPELLMAKER), purses0.b.s + pb.price, `B's view of Estirdalin's purse did not rise by B's price ${pb.price} alone`);
  for (const [c, name] of [[a, SPELL_A], [b, SPELL_B]]) {
    await c.waitFor(namedExpr(name), STEP, `${c.name}'s spell "${name}" registered with the server`);
  }
  for (const [c, other] of [[a, SPELL_B], [b, SPELL_A]]) {
    assert.ok(!Object.values(await recordInfo(c)).some((v) => v && v.name === other), `${c.name} holds the friend's spell "${other}" though nothing named it to it`);
  }
  for (const [m, g, who] of [[MA, g1.a, 'A'], [MB, g1.b, 'B']]) {
    const d = await recordUntil(ctx, m, (x) => invCount(x, GOLD) === g);
    assert.equal(invCount(d, GOLD), g, `${who}'s stored gold is ${invCount(d, GOLD)} after the spell, the engine ${g}`);
  }
  ctx.log('ok: both bought a spell at Estirdalin at once, each paid its own price, the purses are per character');

  // --- 7. B buys an enchantment.
  await b.cmd(`give:${RING}`);
  await b.cmd(`givesoul:${GEM}:${SOUL}`);
  for (let i = 0; i < 5; i++) await b.cmd('give:gold_100');
  await b.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, 'the server acknowledged B\'s ring, gem and gold');
  const before = { gold: await goldOf(b), ring: await countOf(b, RING), gem: await countOf(b, GEM), purseA: await purseOf(a, ENCHANTER) };
  assert.ok(before.ring >= 1 && before.gem >= 1, `B has no ring or gem to enchant with: ${JSON.stringify(before)}`);
  const purseB0 = await purseOf(b, ENCHANTER);
  const pe = await purchase(ctx, b, ENCHANTER, 'Enchanting', `enchant:${RING}:${GEM}:${EFFECT}:1:${RING_B}`, Math.PI);
  ctx.log(`B enchanted "${RING_B}" for ${pe.price} (gold ${pe.goldDelta})`);
  assert.ok(pe.price > 0, `the enchanting window showed no price: ${JSON.stringify(pe)}`);
  assert.equal(pe.goldDelta, -pe.price, `B paid ${-pe.goldDelta} for an enchantment its window priced ${pe.price}`);
  await ctx.sleep(8_000);
  const gB = before.gold - pe.price;
  assert.equal(await goldOf(b), gB, 'B\'s gold after the enchantment is not its price off');
  assert.equal(await countOf(b, RING), before.ring - 1, 'the ring was not used up');
  assert.equal(await countOf(b, GEM), before.gem - 1, 'the soul gem was not used up');
  await b.waitFor(namedExpr(RING_B), STEP, `B's new ring "${RING_B}" registered with the server`);
  assert.equal(await purseOf(b, ENCHANTER), purseB0 + pe.price, `B's view of Galbedir's purse did not rise by ${pe.price}`);
  assert.equal(await purseOf(a, ENCHANTER), before.purseA, 'B\'s enchantment moved A\'s view of Galbedir\'s purse');
  {
    const d = await recordUntil(ctx, MB, (x) => invCount(x, GOLD) === gB);
    assert.equal(invCount(d, GOLD), gB, `B's stored gold is ${invCount(d, GOLD)} after the enchantment, the engine ${gB}`);
  }
  ctx.log('ok: B bought an enchantment with A in the hall; the price, the used ring and gem and the purses match');

  // --- 8. quiet.
  const noise = noiseFor(ctx, names);
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected to a service window: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players used the spellmaker and the enchanter at once and in turn, closing cost nothing, and both bought: a spell each at once, an enchantment');
}
