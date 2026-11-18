// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s723: THE WEREWOLF SIEGE OF THE SKAAL VILLAGE, PER CHARACTER. Ticket OT3-646 (Bloodmoon beat 3a).
// Bloodmoon.esm, quest BM_SkaalAttack: once the draugr are dealt with (BM_Draugr 100) Tharsten's
// greeting (INFO 283812497113506022) sets the global SkaalAttack to 1 and says goodbye;
// skaalGuardScript then makes skaal_guard2 force a greeting (INFO 16757142681618426741: journal 10).
// Outside, in -20,25, seven werewolf NPCs (bm_werewolf_skaal1a3..1g3, skaalwere1-6Script) DISABLE
// themselves below stage 10 and, at 10, Enable, BecomeWerewolf and attack the village guards; each
// death raises werewolfdead, and at 7 the script writes 20, disables Tharsten, kills skaal_guard2
// (SetHealth 0) and sets SkaalAttack 3. A villager's greeting (INFO 22973296701317213466) then
// writes 25, and in the Greathall two bm_werewolf_skaal2a (wereskaalScript: shown from 20) turn and
// attack; the second death writes 30, moves Korst, and gives the player "werewolf blood".
// Every one of those enables, deaths and disables must be the defending character's alone.
//
// What it proves (A and B start in the Greathall; A at BM_Draugr 100: SEAM for the draugr beat):
//   1. Tharsten's greeting to A is the SkaalAttack one (its INFO id, the window ends in goodbye);
//      the guard's forced greeting writes BM_SkaalAttack 10 for A (talked to directly if it never
//      comes, logged). B's journal and SkaalAttack stay 0.
//   2. Outside, A sees the seven werewolves standing and B sees none of them (disabled on B's screen);
//      A kills all seven with real blows (hitn:): A reaches 20, A's SkaalAttack is 3.
//   3. B, back in the Greathall, still sees Tharsten and skaal_guard2 standing; A does not see Tharsten.
//   4. A hears "into the Greathall" from a villager (25), kills the two werewolves inside (30): A's
//      stored spellbook has "werewolf blood", B's does not; B never saw the Greathall werewolves.
//   5. A relogs with 30; B plays the whole siege to the same result.
// THE HOOKS, plainly: quest: for BM_Draugr (SEAM), hitn: for the blows (s445), sethpbase:/sethp: to
// survive (toughen), mwscript: PositionCell/Position between the hall and the village (scriptMove).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - Player->Position -159100 211900 3100 0 lands inside the village in -20,25, within reach of the
//     seven werewolves' positions (all within ~700 u of it);
//   - the werewolves' scripts run on the client of the character whose journal they read, so their
//     Enable/BecomeWerewolf and the SetHealth 0 are that character's facts and the peer simulates
//     them in that character's phase;
//   - a Skaal villager left standing outside (Engar Ice-Mane, skaal_guard_a1..a4) gives the
//     "SkaalAttack == 3" greeting; ex_s_window is an enabled ref of the village for the move inside.
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, deadOrGoneExpr, disabledExpr, goneExpr, hitUntil, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, relogFresh, toughen } from './_journey.mjs';
import { goodbye, stageExpr, stageOf, talkTo } from './_dialogue.mjs';
import {
  globalsOf, goInto, goOut, noLuaErrors, pairIn, seamStage, skipWithoutBloodmoon, stageIs, storedOf, storedSpells,
  storedStage, storedUntil, tablesEnv,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 75 * 60_000;
const HALL = 'Skaal Village, The Greathall', VILLAGE = '-20,25';
const HALL_AT = { x: 0, y: 150, z: -230 }, IN_VILLAGE = { x: -159100, y: 211900, z: 3100 };
const HALL_VIA = 'furn_chieftains_chair', VILLAGE_VIA = 'ex_s_window';
const THARSTEN = 'tharsten heart-fang', GUARD = 'skaal_guard2';
// Skaal-faction NPCs placed in -20,25: the first one standing gives the "SkaalAttack == 3" greeting.
const VILLAGERS = ['engar ice-mane', 'skaal_guard_a1', 'skaal_guard_a2', 'skaal_guard_a3', 'skaal_guard_a4'];
const WOLVES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => `bm_werewolf_skaal1${x}3`);
const HALL_WOLF = 'bm_werewolf_skaal2a';
const QUEST = 'bm_skaalattack', BLOOD = 'werewolf blood';
const WATCHED = ['skaalattack', 'werewolfdead', 'pcwerewolf'];
const MARKS = [726, 727];

// a8e57a07 rerun (diag/s723.md): OT3-794 works (A sees the wolves at stage 10), but both players
// died during A's seven-wolf fight (215 health, 60-point blows) and hitUntil(deadOrGoneExpr) read
// the respawns as wolves gone (BM_SkaalAttack stayed 10). The s726 pattern now: both toughened 8
// steps and refilled every 1.5 s through the fight, 900-point blows every 1 s, killUntil per wolf
// (a striker's death is not a kill), noDeaths after each wolf naming the peer's last blows, and a
// wolf's blow on any avatar but the fighter's (B, who cannot see A's wolves) fails as a game bug.
const maxHp = {}; // client name -> its toughened maximum
function keepFull(ctx, c) {
  let on = true;
  const run = (async () => { while (on) { if (maxHp[c.name]) await c.cmd(`sethp:${maxHp[c.name]}`).catch(() => {}); await ctx.sleep(1_500); } })();
  return async () => { on = false; await run; };
}
const peerLines = (ctx) => String(ctx.serverLogTail(1e9)).split('\n').filter((l) => /hit on peer: /.test(l));
/** The peer's wolf blows on avatars other than the fighter's own (the fighter is whoever strikes the wolves). */
function wolfBlowsOnOthers(ctx) {
  const lines = peerLines(ctx);
  const fighters = new Set(lines.map((l) => /hit on peer: bm_werewolf_skaal\w* by (Generated:\w+)/.exec(l)?.[1]).filter(Boolean));
  return lines.filter((l) => { const m = /hit on peer: (Generated:\w+) by bm_werewolf_skaal/.exec(l); return m && fighters.size > 0 && !fighters.has(m[1]); })
    .slice(-4).map((l) => l.slice(0, 220));
}

async function siege(ctx, c, dx, others = []) {
  await seamStage(ctx, c, 'bm_draugr', 100, 'the draugr beat before the siege is not played');
  const hello = await talkTo(ctx, c, THARSTEN, { side: dx ? Math.PI : 0 });
  assert.equal(String(hello.info), '283812497113506022', `${c.name}: Tharsten's greeting was INFO ${hello.info}, not the SkaalAttack one`);
  await goodbye(c).catch(() => {});
  const forced = await c.waitFor(stageExpr(QUEST, 10), 30_000, 'forced').then(() => true, () => false);
  if (!forced) {
    ctx.log(`  (${c.name}: skaal_guard2 forced no greeting in 30 s; talking to him)`);
    await talkTo(ctx, c, GUARD, { side: 0 });
  }
  await stageIs(c, QUEST, 10, "the guard's alarm");
  await goodbye(c).catch(() => {});
  if (!maxHp[c.name]) maxHp[c.name] = await toughen(ctx, c, 8);
  await goOut(ctx, c, HALL_VIA, { ...IN_VILLAGE, x: IN_VILLAGE.x + dx }, VILLAGE);
  for (const w of WOLVES) await c.waitFor(standingExpr(w), LONG, `${c.name} does not see ${w} (skaalwere*Script's Enable at stage 10)`);
  const stops = [c, ...others].map((x) => keepFull(ctx, x));
  try {
    for (const w of WOLVES) {
      const k = await killUntil(ctx, c, w, { dmg: 900, every: 1_000, budgetMs: 60_000 });
      noDeaths(ctx, [c, ...others], `fighting ${w}`);
      const onOthers = others.length ? wolfBlowsOnOthers(ctx) : [];
      assert.equal(onOthers.length, 0, `GAME BUG: ${c.name}'s phased werewolves struck another avatar on the peer (${others.map((o) => o.name).join(', ')}, no quest, cannot see them): ${onOthers.join(' | ')}`);
      assert.ok(k.n >= 0, `${c.name}: ${w} never died from ${c.name}'s blows (${k.why ?? k.how})`);
      assert.equal(String(await c.eval('window.omw.state.cell||""')), VILLAGE, `${c.name} is not in ${VILLAGE} after killing ${w}`);
    }
  } finally { for (const st of stops) await st(); }
  await stageIs(c, QUEST, 20, 'the seventh werewolf', LONG);
}
async function toughenedBase(c) {
  const m = String(await c.eval('window.omw.state.selfStats||""')).match(/^(-?[\d.]+)\/(-?[\d.]+)$/);
  return m ? Math.round(Number(m[2])) : 220;
}
async function greathall(ctx, c, dx) {
  const probe = JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
  const villager = VILLAGERS.find((v) => probe[v] && probe[v].dead !== true);
  assert.ok(villager, `${c.name}: no Skaal villager stands in ${VILLAGE} after the fight (${JSON.stringify(VILLAGERS.map((v) => [v, probe[v]?.dead]))})`);
  await talkTo(ctx, c, villager, { side: dx ? Math.PI : 0 });
  await stageIs(c, QUEST, 25, 'the villager\'s "into the Greathall" greeting');
  await goodbye(c).catch(() => {});
  await goInto(ctx, c, VILLAGE_VIA, HALL, { ...HALL_AT, x: HALL_AT.x + dx });
  // The s726 pattern here too: the fighter refilled every 1.5 s, 900-point blows every 1 s, a death
  // or leaving the hall failing by name. Both Greathall wolves are the same record
  // (BM_werewolf_skaal2a x2, Bloodmoon.esm), so the probe's one row per record cannot count them
  // (killUntil would stop at the first corpse); the end is wereskaalScript's stage 30, which a
  // respawn can never fake, and mpTestHit strikes the nearest LIVE body.
  const wk = () => srvEvents(ctx, 'world.kill').filter((e) => String(e.refId ?? '').toLowerCase() === HALL_WOLF).length;
  const k0 = wk();
  const stopFull = keepFull(ctx, c);
  const n = await hitUntil(ctx, c, HALL_WOLF, stageExpr(QUEST, 30), { dmg: 900, every: 1_000, budgetMs: 120_000 }).finally(stopFull);
  noDeaths(ctx, [c], 'fighting the Greathall werewolves');
  assert.equal(String(await c.eval('window.omw.state.cell||""')).toLowerCase(), HALL.toLowerCase(), `${c.name} is not in the Greathall after its werewolves`);
  assert.ok(n >= 0, `${c.name}: the two Greathall werewolves did not both die (${QUEST} ${await stageOf(c, QUEST)}; server kills ${wk() - k0})`);
}

/** d28601ee (diag/s723.md): B, never toughened, died 16-17 s after landing in the village (both
 *  tries) and the run reported it 3 minutes later as "no ref of ex_s_window" from Seyda Neen. A
 *  death now fails where it happens, naming who died and the peer's last hits on avatars (the
 *  likely killers: the peer's armed bm_werewolf_skaal1*, OT3-794). */
function noDeaths(ctx, players, when) {
  const names = players.map((c) => c.name);
  const d = srvEvents(ctx, 'player.death').filter((e) => names.includes(e.name));
  if (d.length === 0) return;
  const hits = peerLines(ctx).filter((l) => /hit on peer: Generated:/.test(l)).slice(-4).map((l) => l.slice(0, 220));
  const onOthers = wolfBlowsOnOthers(ctx);
  assert.fail(`${d.map((e) => e.name).join(', ')} died ${when} (${JSON.stringify(d.slice(-1)[0])}); the peer's last hits on avatars: ${hits.join(' | ') || '(none in the tail)'}${onOthers.length ? `; GAME BUG candidates, wolf blows on an avatar that is not the wolves' fighter: ${onOthers.join(' | ')}` : ''}`);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer(VILLAGE)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, HALL, 'sv', MARKS);
  for (const c of [a, b]) assert.equal(await stageOf(c, QUEST), undefined, `${c.name} already has ${QUEST}`);
  const gB0 = await globalsOf(b, WATCHED);

  // --- 1-2. A's alarm and the fight outside, B beside A (B toughened first: it stands among them).
  maxHp[b.name] = await toughen(ctx, b, 8);
  await goOut(ctx, b, HALL_VIA, { ...IN_VILLAGE, x: IN_VILLAGE.x + 250 }, VILLAGE);
  await siege(ctx, a, 0, [b]);
  noDeaths(ctx, [a, b], "during A's siege");
  assert.equal(String(await b.eval('window.omw.state.cell||""')), VILLAGE, `B is not in ${VILLAGE} after A's siege (the checks below would read another place)`);
  for (const w of WOLVES) assert.ok(await b.eval(`(${disabledExpr(w)}) || (${goneExpr(w)})`), `B (no quest) sees ${w}: A's werewolves leaked into B's village`);
  assert.equal(await stageOf(b, QUEST), undefined, `A's siege wrote B's ${QUEST}`);
  assert.deepEqual(await globalsOf(b, WATCHED), gB0, "A's siege moved B's SkaalAttack / werewolfdead");
  ctx.log('ok: A fought off seven werewolves only A could see (BM_SkaalAttack 20)');

  // --- 3. the hall after the fight, for each.
  noDeaths(ctx, [a, b], 'before the hall');
  await goInto(ctx, b, VILLAGE_VIA, HALL, { ...HALL_AT, x: HALL_AT.x + 250 });
  await b.waitFor(standingExpr(THARSTEN), LONG, "B lost Tharsten to A's siege");
  await b.waitFor(standingExpr(GUARD), LONG, "skaal_guard2 is dead on B's screen (A's SetHealth 0 reached B)");
  assert.equal(await b.eval(standingExpr(HALL_WOLF)), false, 'B sees a Greathall werewolf before anyone reached stage 20 in B\'s world');

  // --- 4. the Greathall wolves are A's; the blood is A's.
  await greathall(ctx, a, 0);
  await a.waitFor(`(${disabledExpr(THARSTEN)}) || (${goneExpr(THARSTEN)})`, LONG, 'A still sees Tharsten after the siege (the script disabled him for A)');
  const da = await storedUntil(ctx, MARKS[0], (d) => storedSpells(d).includes(BLOOD));
  assert.ok(storedSpells(da).includes(BLOOD), `A's stored spellbook has no "${BLOOD}" (wereskaalScript's AddSpell): ${JSON.stringify(storedSpells(da))}`);
  assert.equal(storedStage(da, QUEST), 30, "A's stored BM_SkaalAttack is not 30");
  const db = await storedOf(ctx, MARKS[1]);
  assert.ok(!storedSpells(db).includes(BLOOD), "B's stored spellbook got A's werewolf blood");
  assert.equal(storedStage(db, QUEST), undefined, "B's stored record holds A's siege");
  assert.equal(await stageOf(b, QUEST), undefined, "A's Greathall fight wrote B's journal");

  // --- 5. A relogs; B's siege.
  a = await relogFresh(ctx, a, 'sv-a', { ...BOOT, startCell: HALL });
  await stageIs(a, QUEST, 30, 'after the relog');
  await siege(ctx, b, 250);
  await greathall(ctx, b, 250);
  assert.ok(storedSpells(await storedUntil(ctx, MARKS[1], (d) => storedSpells(d).includes(BLOOD))).includes(BLOOD), "B's own siege did not give B the werewolf blood");
  assert.equal(await stageOf(a, QUEST), 30, "B's siege moved A's journal");
  noDeaths(ctx, [a, b], 'during the run');
  noLuaErrors(a, b);
  ctx.log('PASS: the siege of the Skaal village was each defender\'s own: wolves, deaths, Tharsten and the blood');
}
