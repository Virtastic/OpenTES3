// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1030: THE DAEDRIC SHRINE QUESTS FOR TWO PLAYERS. Shared steps for s1260-s1266, one scenario
// per Daedric Prince. Library, not a scenario (leading underscore).
//
// A shrine quest is not dialogue: the Prince is an activator (active_dae_<prince>) whose local
// script (DaedraMolagBal, DaedraMehrunes, ...) wakes on OnActivate, says its lines with
// Player->Say one after another while SayDone holds, writes the journal, enables the quest's
// actors (Menta Na, Staada and her minions, Farvyn Oreyn) and, when the character comes back with
// the deed done, adds the artifact with player->AddItem. The scanner classes every one of these
// scripts `run: client` (reads-player): each character's own engine runs the statue's locals, so
// the questions a shrine asks of the multiplayer layer are:
//   - is the statue's answer the activating character's alone (B beside A hears nothing, keeps no
//     stage, gets no key or artifact; the statue's locals on B's engine never moved);
//   - is the Enable a fact of A's phase (B in the same cell does not see A's Menta Na), and is the
//     kill of that actor A's (B's copy stands for B when B's turn comes);
//   - is the artifact one per character, never duplicated, never leaked, kept by a relog and on the
//     server's record.
// Every scenario plays the same shape: A takes the quest at the statue while B stands beside it,
// A does the deed and is rewarded, then B plays the same quest to the same reward, then both relog.
// The walk between the shrine and the quest's place is a SEAM (PositionCell / Position by the
// mwscript: hook on a static of the cell the player stands in), logged. The statue, the deaths, the
// loot and the artifacts are the game's own.
// WRITTEN WITHOUT A RUN (no harness in the authoring session).
import assert from 'node:assert/strict';
import { activateAnswer } from './_hookanswer.mjs';
import { bot } from './_dialogue.mjs';
import { STEP, countOf, countUntil, hasExpr } from './_journey.mjs';
import { localsOf } from './_mwread.mjs';
import { BOOT, killUntil, privateKillProof, srvEvents } from './_phase.mjs';
import { scriptMove } from './_contract.mjs';
import { MARK, MARKS, findings, relogBoth, seam, stageNow, stageWithin, stored, storedHas, storedStage } from './_trib.mjs';

export { findings, seam, stageNow };
/** The longest a statue may take to say its lines and write the stage (four Says on a slow box). */
export const SAY_MS = 300_000;
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const cellNow = async (c) => String(await c.eval('window.omw.state.cell||""')).toLowerCase();

// OT3-1030 (s1260/s1261/s1263/s1264 on 68b76f61, the first run): A SHRINE IS FULL OF ITS
// WORSHIPPERS. Yansirramus (Ghamborz gro-Bagdub), Yasammidan (Mindeli Saren), Assurdirapal (Durz
// gra-Rimph) and Ihinipalit (Ormax Geles and his summoned bonewalker) each hold a Fight-90 cultist who
// attacks a level-1 character on sight. With _trib's pair() both were booted before either was
// checked, the cultist killed A while B loaded, the respawn put A in Seyda Neen and the run timed out
// waiting for "starts in the shrine" (cell -2,-9); where toughen bought time (s1261), the cultist
// killed both at the statue on B's turn ("no enabled active_dae_mehrunes in -2,-9"). A player in the
// game kills them; the run does too, with the kill seams' hitn: blows, logged as a CLEARED seam.
/** The AI Fight at which an actor attacks on sight (_qmrun's HOSTILE_FIGHT). */
const HOSTILE_FIGHT = 80;
/** Kills every living hostile (Fight >= 80) `c`'s probe lists near it, nearest first, never one of
 *  `keep` (the quest's own actors), `max` at most. Logged as one CLEARED seam; '' when none stood. */
export async function clearFoes(ctx, c, { keep = [], max = 8, why = 'they kill a fresh character on sight' } = {}) {
  const skip = new Set(keep.map((r) => String(r).toLowerCase()));
  const killed = [], failed = [];
  for (let n = 0; n < max; n++) {
    const probe = JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');
    const me = JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');
    const d = (r) => (me && Number.isFinite(Number(r.x)) ? Math.hypot(r.x - me.x, r.y - me.y, (r.z ?? 0) - (me.z ?? 0)) : 0);
    const [rec] = Object.entries(probe)
      .filter(([k, r]) => r && !k.includes(':') && !skip.has(k.toLowerCase()) && r.dead !== true && !r.far
        && Number.isFinite(Number(r.fight)) && Number(r.fight) >= HOSTILE_FIGHT)
      .sort(([, x], [, y]) => d(x) - d(y)).map(([k]) => k);
    if (!rec) break;
    skip.add(rec.toLowerCase());
    const k = await killUntil(ctx, c, rec, { dmg: 400, every: 1_000, budgetMs: 45_000 }).catch((e) => ({ n: -1, why: e.message }));
    if (k.n >= 0) killed.push(`${rec} (Fight ${probe[rec].fight})`); else failed.push(`${rec} (${k.how ?? ''}${k.why ? `: ${k.why}` : ''})`);
  }
  if (!killed.length && !failed.length) return '';
  const note = `CLEARED in "${await cellNow(c)}" (Fight >= ${HOSTILE_FIGHT}: ${why}): killed ${killed.join(', ') || 'none'} by hitn:${failed.length ? `; not killed: ${failed.join(' | ')}` : ''}`;
  seam(ctx, c, note);
  return note;
}

/** _trib's pair() for a cell with hostiles: A booted, checked in `startCell` and the cell cleared
 *  (clearFoes) before B is booted, then B the same; journals synced, each marked for players.db. */
export async function pairCleared(ctx, tag, startCell, { keep = [] } = {}) {
  const boot = { ...BOOT, startCell };
  const out = {};
  for (const [s, m] of [['a', MARKS.a], ['b', MARKS.b]]) {
    const c = out[s] = await ctx.launchClient(`${tag}-${s}`, '', boot);
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(startCell.toLowerCase())}`, 180_000,
      `${c.name} starts in "${startCell}" (cell is "${await c.eval('window.omw.state.cell||""')}")`);
    await ctx.sleep(2_000); // the probe's first rows
    await clearFoes(ctx, c, { keep });
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: marker global set`);
  }
  return { a: out.a, b: out.b, boot };
}

/** The script message box on `c`'s screen: { msgbox, msgboxText, msgboxButtons } (bot:msgbox). */
export const boxOf = (c) => bot(c, 'msgbox', { what: 'the message box on screen', allowFail: true });

/** The hand's Activate on the statue `rec` until `quest` reads `stage` on `c`'s engine. The Says
 *  run one per frame while SayDone holds, so the stage comes seconds or minutes after the click.
 *  `button`: the message box button to press when the statue asks (DaedraMehrunes' "prove your
 *  worth": 0). The Activate is said again every 90 s without the stage (a frame where SayDone did
 *  not hold resets `talk`: the script's `if ( state == 0 ) set talk to 0`), and logged. */
export async function atStatue(ctx, c, rec, quest, stage, { button = null, budgetMs = SAY_MS, what = 'the statue' } = {}) {
  const until = Date.now() + budgetMs;
  for (let n = 1; ; n++) {
    const got = await activateAnswer(ctx, c, rec);
    assert.ok(!got.missed, `${c.name}: no enabled ${rec} in "${await cellNow(c)}" for the hand's Activate`);
    if (n > 1) ctx.log(`  (${c.name}: ${what} activated again, try ${n}: ${quest} reads ${await stageNow(c, quest)})`);
    for (const again = Date.now() + 90_000; Date.now() < Math.min(again, until);) {
      if (await stageWithin(c, quest, stage, 2_000)) return;
      if (button !== null) {
        const r = await boxOf(c);
        if (r?.ok && r.msgbox && (r.msgboxButtons ?? []).length > button) {
          ctx.log(`  ${c.name}: ${what} asks ${JSON.stringify(r.msgboxText)} ${JSON.stringify(r.msgboxButtons)}: pressing ${button} ("${r.msgboxButtons[button]}")`);
          await bot(c, `msgbox:${button}`, { what: `button ${button} of ${what}'s box` });
        }
      }
    }
    if (Date.now() >= until) {
      throw new Error(`${c.name}: ${what} (${rec}) never wrote ${quest} ${stage} in ${Math.round(budgetMs / 1000)} s (engine journal ${await stageNow(c, quest)}, console ${c.logMatches(/mpTestActivate|\[mp\].*(Say|script)/i).slice(-2).join(' | ')})`);
    }
  }
}

/** The statue's locals on a bystander's engine after another character's audience: `state` and
 *  `talk` still 0 (the script is `run: client`; a relayed activation or a shared local would move
 *  them). A finding when they moved; a note when the read is not possible. */
export async function statueQuiet(ctx, f, c, rec, what) {
  const l = await localsOf(c, rec).catch((e) => ({ error: e.message }));
  if (l.error || !l.scripted) { ctx.log(`  (${c.name}: no local read of ${rec}: ${l.error ?? JSON.stringify(l)})`); return; }
  const moved = ['state', 'talk'].filter((k) => (l.vars?.[k] ?? 0) !== 0).map((k) => `${k}=${l.vars[k]}`);
  if (moved.length) f.add(`${c.name}'s own ${rec} moved when ${what}: ${moved.join(', ')} (the statue's locals are each engine's own)`);
  else ctx.log(`ok: ${c.name}'s ${rec} locals still at rest (${JSON.stringify(l.vars)})`);
}

/** Into `cell` (an interior name, or "x,y" for an exterior) at `at`, the way a quest script moves
 *  the player: an MWScript line run on the nearest ref of the CURRENT cell's anchor (`anchors`
 *  maps a lower-cased cell to a static placed there). Logged as a SEAM. */
export async function go(ctx, c, anchors, cell, at, why) {
  const here = await cellNow(c);
  const via = anchors[here];
  assert.ok(via, `${c.name}: no anchor record known for "${here}" (the scenario's ANCHOR map)`);
  const ext = /^-?\d+,-?\d+$/.test(cell);
  const [x, y, z] = [at.x, at.y, at.z].map(Math.round);
  const line = ext ? `Player->Position ${x} ${y} ${z} 0` : `Player->PositionCell ${x} ${y} ${z} 0 ${JSON.stringify(cell)}`;
  seam(ctx, c, `into "${cell}" by ${ext ? 'Position' : 'PositionCell'} on ${via} (${why})`);
  await scriptMove(ctx, c, via, line, new RegExp(`^${esc(cell)}$`, 'i'), `moved into "${cell}"`);
}

/** `c` kills the story actor `rec` with real blows through the peer (hitn:), and the kill is
 *  proven: a corpse on `c`'s screen, or (OT3-756) the server hid c's private corpse / paid its
 *  quest loot. Returns { n, how, proof }. */
export async function slay(ctx, c, rec, { dmg = 400, budgetMs = 240_000, item = null } = {}) {
  const k = await killUntil(ctx, c, rec, { dmg, every: 1_500, budgetMs });
  assert.ok(k.n >= 0, `${c.name} never killed ${rec} (${k.how}${k.why ? `: ${k.why}` : ''}; ${c.name}'s deaths: ${JSON.stringify(srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).slice(-2))})`);
  const proof = k.how === 'corpse' ? { corpse: true } : await privateKillProof(ctx, c, rec, k.marks, { item });
  ctx.log(`ok: ${c.name} killed ${rec} (${k.n} blows, ${k.how}; ${JSON.stringify(proof)})`);
  return { ...k, proof };
}

/** `item` from the body or container `rec` into `c`'s pack: already there when the server paid
 *  the body's quest loot (quest.corpse_loot, OT3-756), else the loot: hook (the window's take).
 *  Returns how it came. */
export async function takeFrom(ctx, c, rec, item) {
  if ((await countUntil(ctx, c, item, (n) => n >= 1, 15_000)) >= 1) return 'paid';
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${rec}:${item}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 30_000, `${c.name}: the loot: hook never answered for ${rec}`);
  const res = String(await c.eval('window.omw.state.lootTest'));
  assert.equal(res, 'moved:1', `${c.name}: ${c.name}'s own ${rec} held no ${item} to take (loot: answered "${res}")`);
  assert.equal(await countUntil(ctx, c, item, (n) => n >= 1, 15_000), 1, `${c.name}: the ${item} taken from ${rec} is not in the pack`);
  return 'looted';
}

/** After `holder`'s reward: exactly one `item` for the holder, `otherHas` (0: none leaked) for
 *  `other`, and the server explained it (no item.unexplained_increase). Findings, so one run
 *  names every leak. */
export async function oneEach(ctx, f, holder, other, item, what, otherHas = 0) {
  await ctx.sleep(4_000);
  const h = await countOf(holder, item);
  if (h !== 1) f.add(`${holder.name} holds ${h} ${item} after ${what} (one expected)`);
  if (other) {
    const o = await countOf(other, item);
    if (o !== otherHas) f.add(`${other.name} holds ${o} ${item} after ${holder.name}'s ${what} (${otherHas} expected): ${o > otherHas ? 'the reward leaked to the other character' : "the other character's own copy was taken"}`);
  }
  const odd = srvEvents(ctx, 'item.unexplained_increase').filter((e) => String(e.item ?? '').toLowerCase() === item.toLowerCase());
  if (odd.length) f.add(`the server could not explain ${item} (${what}): ${JSON.stringify(odd.slice(-1))}`);
}

/** Both relog with fresh browsers; each must come back at `stage` holding one `artifact` (and
 *  not `gone`, an item the reward took), and the server's stored records must agree. Returns the
 *  new handles. */
export async function closeOut(ctx, f, a, b, tag, boot, { quest, stage, artifact, gone = null }) {
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, tag, boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    assert.equal(await stageNow(c, quest), stage, `${c.name}'s journal after the relog: ${quest} ${await stageNow(c, quest)}`);
    const n = await countUntil(ctx, c, artifact, (x) => x >= 1, 30_000);
    if (n !== 1) f.add(`${c.name} came back from the relog with ${n} ${artifact} (one expected)`);
    if (gone && (await countOf(c, gone)) > 0) f.add(`${c.name} came back holding ${gone}, which the reward took`);
    const d = await stored(ctx, m);
    assert.equal(storedStage(d, quest), stage, `${c.name}'s stored ${quest}: ${storedStage(d, quest)}`);
    if (!storedHas(d, artifact)) f.add(`${c.name}'s stored record holds no ${artifact}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  return [a, b];
}
