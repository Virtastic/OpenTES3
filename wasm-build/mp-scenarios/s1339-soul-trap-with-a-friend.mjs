// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1339: SOUL TRAP END TO END, WITH A FRIEND LANDING THE KILL (OT3-1063, findings 050 and 051).
// In Morrowind a creature that dies while your Soul Trap is on it fills the smallest fitting empty
// gem in YOUR pack, whoever struck the last blow, and the game says sSoultrapSuccess. Here the
// creature dies on the sim peer, the caster there is the player's avatar, and the soul reaches the
// player's own gem through the peer's item-state report (MP_SelfItemStates); since 0b2346b78 that
// handler says the game's own line (finding 051). No scenario ever cast the spell: s466 and s1030
// put souls on the record by staff command, s1335 by /restoreitem.
//
//   1. A and B in Seyda Neen (the peer holds it), each marked (players.db tells them apart), each
//      holding ONE EMPTY common soul gem (give:, an empty gem is an ordinary claim).
//   2. A learns Soul Trap (Morrowind.esm 'soul trap': Soultrap, touch, 60 s) and casts it FOR REAL
//      (_spell.mjs: the spell stance and the use key) at the shore's placed mudcrab until the peer
//      logs 'CombatSpellHit on peer: spell=soul trap ... resolved=mudcrab'.
//   3. B, not the caster, kills the crab inside the 60 s (hitn: blows relayed to the one body).
//   4. A's engine: its gem holds 'mudcrab' (itemstate:), and A's chat log carries the GMST line
//      exactly once ("Your have trapped a soul": Morrowind.esm's own words, typo and all).
//      B's engine: its gem stays empty and its chat log has no such line (the soul is the caster's).
//   5. players.db: A's stored gem holds 'mudcrab' (itemStates), B's holds none.
//   6. A relogs (a fresh tab: what it holds came from the server): the gem still holds 'mudcrab',
//      and the rejoin, whose item-state report only restates the soul, says the line NOT again.
//   7. No item-state refusal (item_state_stale_unbelieved / _raise_unbelieved), implausible gain or
//      kick naming either player; no Lua errors; no fatal modal.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the avatar holds A's gem by the time the crab dies (the inventory diff, s466's 6 s);
//   - Soultrap counts as a harmful cast on the shared crab (no fork; Fight 83 already hostile);
//   - the peer runs actors.cpp soulTrap for a death from a relayed hitn: blow, as for a swing;
//   - the crab outlives the cast (15 health; A casts before anyone strikes).
// RETAIL DATA + managed peer + TEST_HOOKS (learnspell:, setskill:, setmp*:, stance:, face:, press:,
// give:, itemstate:, hitn:, snapto:, gvar:). Written, not run: needs the engine bake with 0b2346b78.
import assert from 'node:assert/strict';
import { RETAIL, SEYDA, STEP, BOOT, deadOrGoneExpr, killUntil, peerLines, seydaPair, srvEvents } from './_phase.mjs';
import { countOf, countUntil, give, pick, relogFresh, srvMatching } from './_journey.mjs';
import { MARK, markAs, recordUntil } from './_systems.mjs';
import { raisePool, snapTo } from './_dayone.mjs';
import { probeOf } from './_realfight.mjs';
import { castAt, prepareCast } from './_spell.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const SPELL = 'soul trap'; // Morrowind.esm SPEL: Soultrap (58), touch, 60 s, cost 6
export const GEM = 'misc_soulgem_common';
export const CRAB = 'mudcrab';
export const CRAB_AT = { x: -15218, y: -67712, z: 200 }; // Morrowind.esm ref 341046, cell -2,-9 (s401, s1311)
export const CRAB_LEASH = 900;
export const TRAP_SECONDS = 60;
// Morrowind.esm GMST sSoultrapSuccess, word for word (what global.lua says via core.getGMST).
export const SOUL_LINE = 'Your have trapped a soul';
export const MA = 1339, MB = 1340;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The state string is Lua tostring() of the engine's itemData ("nil/nil/mudcrab"); s466's reader.
async function soulOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.itemState = null; 'cleared';");
  await c.cmd(`itemstate:${id}`);
  await c.waitFor("typeof window.omw.state.itemState === 'string'", 10_000, `${c.name}: ${id} state answered`);
  const s = String(await c.eval('window.omw.state.itemState'));
  if (s === 'none') return { raw: s, soul: null, held: false };
  const soul = s.split('/')[2];
  return { raw: s, soul: !soul || soul === 'nil' ? null : soul.toLowerCase(), held: true };
}
async function soulUntil(ctx, c, id, want, ms = 20_000) {
  let st = null;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) {
    st = await soulOf(c, id);
    if (st.soul === want) break;
  }
  return st;
}
const linesOf = async (c) => {
  const log = JSON.parse(String(await c.eval('window.omw.state.chatLog||"[]"')) || '[]');
  return log.filter((m) => m && String(m.text || '').includes(SOUL_LINE)).length;
};
const storedSoul = (doc) => String(pick(doc?.itemStates ?? {}, GEM)?.[0]?.soul ?? '').toLowerCase();
const spellLines = (ctx) => peerLines(ctx).filter((l) => l.includes(`CombatSpellHit on peer: spell=${SPELL}`)
  && new RegExp(`resolved=${esc(CRAB)}`, 'i').test(l)).length;
const NOISE = /item_state_stale_unbelieved|item_state_raise_unbelieved|implausible|inventory_refused|kick/i;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await seydaPair(ctx, ['st-a', 'st-b']);
  const noise0 = srvMatching(ctx, NOISE).length;

  // --- 1. marks, health for the crab's bites, one empty gem each.
  await markAs(a, MA);
  await markAs(b, MB);
  for (const c of [a, b]) {
    await raisePool(c);
    assert.equal(await countOf(c, GEM), 0, `a fresh ${c.name} already holds a ${GEM}`);
    await give(ctx, c, GEM, 1);
    const st = await soulOf(c, GEM);
    assert.ok(st.held && st.soul === null, `${c.name}'s new ${GEM} is not an empty gem (${st.raw})`);
    assert.equal(await linesOf(c), 0, `${c.name}'s chat log carries "${SOUL_LINE}" before any trap`);
  }
  await ctx.sleep(6_000); // the inventory diff reaches the avatars: the peer's soulTrap looks in the AVATAR's pack (s466)

  // --- 2. A casts Soul Trap at the crab, for real.
  for (const [i, c] of [a, b].entries()) {
    await snapTo(ctx, c, { x: CRAB_AT.x + 160, y: CRAB_AT.y + i * 140, z: CRAB_AT.z }, { cell: SEYDA, what: 'the shore west of Seyda Neen', within: 600 });
  }
  const crabAlive = `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!r&&r.dead!==true&&Math.hypot(r.x-(${CRAB_AT.x}),r.y-(${CRAB_AT.y}))<=${CRAB_LEASH};})()`;
  for (const c of [a, b]) await c.waitFor(crabAlive, 120_000, `${c.name} sees the living placed ${CRAB}`);
  await prepareCast(a, ctx, SPELL, 'mysticism');
  const spells0 = spellLines(ctx);
  let landedAt = 0;
  for (let i = 0; i < 5 && !landedAt; i++) {
    const t = await probeOf(a, CRAB);
    assert.ok(t && !t.dead, `A lost sight of the living ${CRAB} before its cast (try ${i + 1})`);
    const p = JSON.parse(String(await a.eval('window.omw.state.pose||"null"')));
    if (!p || Math.hypot(t.x - p.x, t.y - p.y) > 120) { // Soul Trap is a touch spell: within reach
      await snapTo(ctx, a, { x: t.x + 90, y: t.y, z: t.z }, { what: `beside the ${CRAB} (touch range)`, within: 200 });
    }
    await castAt(a, ctx, t);
    if (spellLines(ctx) > spells0) landedAt = Date.now();
  }
  assert.ok(landedAt, `A's ${SPELL} never reached the ${CRAB} on the peer (no 'CombatSpellHit on peer: spell=${SPELL} ... resolved=${CRAB}')`);
  ctx.log(`ok: 2. A's ${SPELL} resolved on the ${CRAB} on the peer`);

  // --- 3. B kills it inside the trap's 60 s.
  const k = await killUntil(ctx, b, CRAB, { dmg: 60, every: 1_000, budgetMs: 40_000 });
  const killSec = (Date.now() - landedAt) / 1000;
  assert.ok(k.n >= 0, `B never killed the ${CRAB} (${k.how}${k.why ? ': ' + k.why : ''})`);
  assert.ok(killSec < TRAP_SECONDS - 2, `the ${CRAB} died ${killSec.toFixed(0)} s after the cast: past the trap's ${TRAP_SECONDS} s, so no soul is owed (rerun)`);
  await a.waitFor(deadOrGoneExpr(CRAB), STEP, `the ${CRAB} is dead on A's screen too`);
  ctx.log(`ok: 3. B killed the ${CRAB} in ${k.n} blows, ${killSec.toFixed(0)} s into A's trap`);

  // --- 4. the soul is A's, said once; B gets neither.
  const stA = await soulUntil(ctx, a, GEM, CRAB, 30_000);
  assert.equal(stA.soul, CRAB, `A's ${GEM} holds soul ${stA.soul} (${stA.raw}), not the ${CRAB}: the trapped soul never reached the caster's gem`);
  await a.waitFor(`JSON.parse(window.omw.state.chatLog||"[]").some(function(m){return m && String(m.text||"").indexOf(${JSON.stringify(SOUL_LINE)})>=0;})`,
    STEP, `A's screen says "${SOUL_LINE}" (finding 051: the peer's item-state report must announce the capture)`);
  await ctx.sleep(8_000); // a second report (the avatar reports again) must not say it twice
  assert.equal(await linesOf(a), 1, `A was told "${SOUL_LINE}" ${await linesOf(a)} times for one soul`);
  const stB = await soulOf(b, GEM);
  assert.ok(stB.held && stB.soul === null, `B's ${GEM} is not the empty gem it was (${stB.raw}): the soul went to the striker, not the caster`);
  assert.equal(await linesOf(b), 0, `B, who cast nothing, was told "${SOUL_LINE}"`);
  ctx.log(`ok: 4. A's gem holds the ${CRAB} and A was told once; B's gem is empty and B was told nothing`);

  // --- 5. the record agrees.
  const dA = await recordUntil(ctx, MA, (d) => storedSoul(d) === CRAB);
  assert.equal(storedSoul(dA), CRAB, `players.db: A's stored ${GEM} holds "${storedSoul(dA)}", not the ${CRAB} (${JSON.stringify(pick(dA?.itemStates ?? {}, GEM))})`);
  const dB = await recordUntil(ctx, MB, () => true, 1_000);
  assert.equal(storedSoul(dB), '', `players.db: B's stored ${GEM} holds "${storedSoul(dB)}": B trapped nothing`);
  ctx.log('ok: 5. players.db holds the soul on A\'s gem only');

  // --- 6. A relogs: the soul stays, the line is not said again.
  await ctx.sleep(3_000);
  a = await relogFresh(ctx, a, 'st-a', BOOT);
  await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'A: the peer reports the bars after the relog');
  assert.equal(await countUntil(ctx, a, GEM, (n) => n === 1), 1, `A does not hold its one ${GEM} after the relog`);
  const stR = await soulUntil(ctx, a, GEM, CRAB, 20_000);
  assert.equal(stR.soul, CRAB, `after the relog A's ${GEM} holds ${stR.soul} (${stR.raw}), not the ${CRAB}`);
  await ctx.sleep(10_000); // past the rejoined avatar's first item-state report (it restates the soul)
  assert.equal(await linesOf(a), 0, `the relog's restated soul was announced again ("${SOUL_LINE}" x${await linesOf(a)}): only a capture is news`);
  ctx.log('ok: 6. the soul survived A\'s relog and nothing was said again');

  // --- 7. no refusals, no errors.
  const noise = srvMatching(ctx, NOISE).slice(noise0)
    .filter((e) => [a.name, b.name, 'st-a', 'st-b'].some((n) => JSON.stringify(e).includes(n)));
  assert.deepEqual(noise.map((e) => e.event), [], `the server refused or flagged a player's items: ${JSON.stringify(noise).slice(0, 600)}`);
  assert.equal(srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === CRAB).length, 0, `the ${CRAB} forked: it is a shared hostile`);
  for (const c of [a, b]) assert.equal(await c.eval(`!!document.getElementById('mp-error-modal')`), false, `${c.name}: the fatal modal was shown`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: A's real ${SPELL} on the ${CRAB}, B's kill: the soul is in A's gem on A's engine and in players.db, said once ("${SOUL_LINE}"), kept over a relog and not said again; B's gem stayed empty and B was told nothing (mark ${MARK})`);
}
