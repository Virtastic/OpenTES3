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
//      rises by the price, A's does not move; stored gold matches. The ring, the filled gem and
//      the gold are put on B's RECORD while B is logged out (staff /restoreitem soul=, the disk
//      path s1030 uses), so the server and the peer's avatar know the soul as B's engine does:
//      release 6's run gave the soul with givesoul: (B's engine only; the server kept the gem
//      empty, item_state_stale_unbelieved) and only 500 gold, and Galbedir's price for the
//      smallest Fire Damage on a ring is about 2,600 (fEnchantmentValueMult 1000 x 2.6 points),
//      so the window refused for gold (finding 050's note).
//   9. (last, findings 1690 and 1691, a VERDICT line each) A, then B, make the SAME spell under the same name: Light, 5 to
//      20 points, 60 s. Each pays the window's price once. Both log out and in: each one's stored book still names a made spell
//      of that name, and the server refused nothing. A's judges 1690 (a cheap spell with a range was refused and lost),
//      B's 1691 (the second maker's was); when A's is lost, B's says nothing about 1691.
//   8. No refusal (a dialogue lock held against the friend), anomaly, rubber-band or kick naming
//      either player, through the purchases too; no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a ?start= into the Balmora hall puts both within reach of Estirdalin and Galbedir;
//   - both serve a non-member (vanilla: they do), so service: is not 'refused';
//   - the dialogue lock lets two characters talk to one NPC at once (s1240's trainer did);
//   - Fire Bite (learnspell:) teaches Fire Damage to both windows, and a magnitude-1 effect on
//     expensive_ring_01 fits its enchantment capacity;
//   - B's relog puts B back in the hall within reach of Galbedir (the record's position).
// RETAIL DATA + managed peer + TEST_HOOKS (bot: with spellmake:/enchant:, give:, learnspell:) +
// the staff API (/restoreitem). Release 6 ran legs 1-6 to PASS (proof-r6); leg 7 as it is now is
// unrun. Needs an engine bake with 3b69f462c (the engine step) and 22ba3e2c2 (it compiles).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, ownerToken, staffCommand } from './_phase.mjs';
import { STEP, GOLD, joinFresh, srv } from './_journey.mjs';
import { bot, closeAll, countOf, goldOf, goodbye, openService, purseOf, talkTo } from './_dialogue.mjs';
import { verdicts } from './_verdicts.mjs';
import { invCount, markAs, nameOf, noiseFor, recordUntil } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const HALL = 'Balmora, Guild of Mages';
export const SPELLMAKER = 'estirdalin', ENCHANTER = 'galbedir';
export const MA = 1338, MB = 1339;
export const TEACHER = 'fire bite', EFFECT = 'FireDamage';
export const RING = 'expensive_ring_01', GEM = 'misc_soulgem_common', SOUL = 'mudcrab';
// Galbedir's price for one Fire Damage point for 10 s on a ring: ((1+1)*10+1) * 5 * 0.5 * 0.05 =
// 2.6 enchant points x fEnchantmentValueMult 1000, then his barter offer: about 2,600-3,000.
export const ENCHANT_GOLD = 5000;
export const SPELL_A = 'Ember of A', SPELL_B = 'Ember of B', RING_B = 'Ring of B';

export const LAMP = 'Lamp of Two', LAMP_TEACHER = 'light', LAMP_MAKE = `spellmake:Light:5-20x60:${LAMP}`;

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
  const v = verdicts(ctx, { 1690: 'a cheap spell with a range is kept', 1691: 'the second maker of the same spell keeps it' });
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HALL };
  const a = await ctx.launchClient('se-a', '', boot);
  let b = await ctx.launchClient('se-b', '', boot);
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

  // --- 7. B buys an enchantment. The ring, the filled gem and the gold go on B's record while B
  // is logged out (a disk edit kicks an online player, and a kick is noise), then B joins again.
  const token = await ownerToken(ctx);
  const leftBefore = srv(ctx, 'player.leave_world').filter((e) => e.name === names[1]).length;
  b.close();
  for (const until = Date.now() + STEP; Date.now() < until;) {
    if (srv(ctx, 'player.leave_world').filter((e) => e.name === names[1]).length > leftBefore) break;
    await ctx.sleep(500);
  }
  await ctx.sleep(2_000); // the logout flush
  for (const line of [`/restoreitem ${names[1]} ${RING} 1 s1335 the ring to enchant`,
    `/restoreitem ${names[1]} ${GEM} 1 soul=${SOUL} s1335 a filled gem`,
    `/restoreitem ${names[1]} ${GOLD} ${ENCHANT_GOLD} s1335 the enchanter's price`]) {
    const r = await staffCommand(ctx, token, line);
    assert.ok(r.status === 200 && r.ok !== false && /Restored /.test(String(r.message ?? '')) && !/disconnected/.test(String(r.message ?? '')),
      `staff ${line} answered ${JSON.stringify(r)}`);
  }
  b = await joinFresh(ctx, 'se-b', boot);
  // The engine's gem holds the soul the record holds (itemstates: answers "<n>x<cond>/<charge>/<soul>;...").
  const gemSoul = async () => {
    await b.eval("if (window.omw.state) window.omw.state.itemStates = null; 'cleared';");
    await b.cmd(`itemstates:${GEM}`);
    await b.waitFor("typeof window.omw.state.itemStates === 'string'", 10_000, `itemstates:${GEM} answered`);
    return String(await b.eval('window.omw.state.itemStates')).toLowerCase();
  };
  let soulNow = '';
  for (const until = Date.now() + STEP; Date.now() < until && !soulNow.includes(`/${SOUL}`);) { soulNow = await gemSoul(); await ctx.sleep(1_000); }
  assert.ok(soulNow.includes(`/${SOUL}`), `B's engine gem after the restore and the relog: ${soulNow} (want a ${SOUL})`);
  const before = { gold: await goldOf(b), ring: await countOf(b, RING), gem: await countOf(b, GEM), purseA: await purseOf(a, ENCHANTER) };
  assert.ok(before.ring >= 1 && before.gem >= 1, `B has no ring or gem to enchant with after the restore: ${JSON.stringify(before)}`);
  assert.ok(before.gold >= ENCHANT_GOLD, `B holds ${before.gold} gold after the restore of ${ENCHANT_GOLD}`);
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
  ctx.log('ok: two players used the spellmaker and the enchanter at once and in turn, closing cost nothing, and both bought: a spell each at once, an enchantment');
  await v.play(() => sameSpell(ctx, v, a, b, boot, names));
  ctx.log('PASS: the services for two players, and the same cheap spell made by both is in both books after a relog');
}

/** Leg 9: findings 1690 and 1691. */
async function sameSpell(ctx, v, a, b, boot, names) {
  const sides = [{ n: 1690, who: 'A', label: 'se-a', c: a, mark: MA, side: 0 }, { n: 1691, who: 'B', label: 'se-b', c: b, mark: MB, side: Math.PI }];
  for (const s of sides) {
    await v.need(`${s.who} makes the spell`, async () => {
      await s.c.cmd(`learnspell:${LAMP_TEACHER}`);
      const before = await goldOf(s.c);
      s.buy = await purchase(ctx, s.c, SPELLMAKER, 'SpellCreation', LAMP_MAKE, s.side);
      assert.ok(s.buy.price > 0, `${s.who}'s window showed no price: ${JSON.stringify(s.buy)}`);
      s.gold = before - s.buy.price;
      await ctx.sleep(8_000); // the record's answer, then the spellbook with it
      assert.equal(await goldOf(s.c), s.gold, `${s.who} did not pay ${s.buy.price} once`);
      ctx.log(`${s.who} made "${LAMP}" for ${s.buy.price}`);
    });
  }
  for (const s of sides) s.c.close();
  await ctx.sleep(5_000); // both logouts stored
  for (const s of sides) s.c = await v.need(`${s.who} logs in again`, () => joinFresh(ctx, s.label, boot));
  await ctx.sleep(8_000); // what the page declares after the restore
  const kept = async (s) => {
    const lamps = Object.entries(await recordInfo(s.c)).filter(([, r]) => r && r.name === LAMP).map(([id]) => id);
    const d = await recordUntil(ctx, s.mark, (x) => (x.spells ?? []).some((id) => lamps.includes(id)) && invCount(x, GOLD) === s.gold);
    assert.ok((d.spells ?? []).some((id) => lamps.includes(id)), `${s.who} paid ${s.buy.price} and the spell is gone after the relog (book: ${JSON.stringify(d.spells)}, made: ${lamps})`);
    assert.equal(invCount(d, GOLD), s.gold, `${s.who}'s stored gold after the relog`);
    const noise = noiseFor(ctx, [names[sides.indexOf(s)]]);
    assert.deepEqual(noise.map((e) => e.event), [], `the server objected: ${JSON.stringify(noise).slice(0, 400)}`);
  };
  if (await v.beat([1690], `the first maker keeps "${LAMP}" over a relog, paid once`, () => kept(sides[0]))) {
    await v.beat([1691], `the second maker keeps "${LAMP}" over a relog, paid once`, () => kept(sides[1]));
  } else v.skip(1691, 'the first maker\'s spell was lost already (1690)');
}
