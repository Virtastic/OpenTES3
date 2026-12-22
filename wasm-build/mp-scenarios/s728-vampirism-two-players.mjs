// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s728: VAMPIRISM END TO END, FOR TWO PLAYERS (OT3-649). Vanilla: a vampire's blow may pass on
// Porphyric Hemophilia ("Vampire Blood Quarra/Aundae/Berne", SPEL type 3, fDiseaseXferChance 2.5);
// VampireCheck (a global script Main starts with Startup at CharGenState 1, OT3-823) notes the Day it was caught, counts
// three changes of the Day global, and on the next frame the player sleeps (GetPCSleep) wakes
// them (state 10) and starts Vampire_<Clan>_PC: the blood is replaced by the clan's abilities,
// PCVampire = 1, VampClan set. Most people then answer a PcVampire greeting, the sun burns
// outdoors, the clan's own lair (Vampire_<Clan> local scripts: setfight 30 when the PLAYER has
// the clan's Specials) leaves them alone, and Molag Bal's statue in Bal Ur (VampireMolag, quest
// MS_VampireCure) cures it: Journal 50 + StartScript Vampire_Cure_PC (PCVampire = -1).
// Only s150 and s222 mentioned vampirism; neither played it.
//
// What it proves (A turns, B is the friend beside A; Quarra is the clan, Hleran Ancestral Tomb
// the infection, Druscashti the clan lair, all Morrowind.esm):
//   1. INFECTION BY A REAL BLOW. Both start in Arrille's Tradehouse (Seyda Neen) and are
//      toughened there; A then stands among the four quarra vampires of Hleran Ancestral Tomb (level 5, peer-held; their Vampire_Quarra script gives them the blood) and takes
//      their blows on the avatar until the peer passes the disease: the server's record holds
//      "vampire blood quarra" with spellSrc 'p' (the world gave it: handleAvatarEffectsBatch).
//   2. INCUBATION BY RESTING. In Arrille's Tradehouse (B there) A sleeps 24 h at a time (the
//      engine's rest + clock per hour, the sleep: hook; under restSky "shared" whole days reach
//      A's own calendar, so Day moves for A only). VampireCheck's locals are read after each
//      night (gscript:): hasDisease 1, dayCount rising. A relogs after the FIRST night: the
//      disease and the running script's count survive (OT3-342, OT3-466). After three days A
//      sleeps hour by hour until the script wakes A a vampire: PCVampire 1 on A's engine and in
//      the stored globals, the clan abilities in the stored spellbook, appearance.vampireSpell.
//   3. THE FACE. B's puppet of A carries the Vampirism effect (puppets[].vamp, this ticket's
//      mirror field; false before).
//   4. TOWNSPEOPLE. B greets Arrille and is answered normally (topics, not a PcVampire greeting);
//      A is answered by one of the generic PcVampire greetings; B greets him again afterwards
//      and is still answered normally (his Fight/Flee changes are shared: OT3-353).
//   5. A RELOG AS A VAMPIRE keeps PCVampire 1, the abilities, and B's view of the face.
//   6. THE SUN. Indoors A's bars hold for 20 s; through the tradehouse door, outdoors in the
//      daylight of the shared sky, the peer's Sun Damage takes health within 40 s.
//   7. THE CLAN LAIR. A and B stand by pelf in Druscashti, Upper Level: B is attacked. Whether A
//      is spared is RECORDED, and asserted last (the clan scripts run on the peer, whose `player`
//      is not A: one shared Fight per NPC, OT3-353 / DECISIONS OT3-412).
//   8. THE CURE in Bal Ur, Underground: the statue's OnActivate (activate:, the hand's Activate)
//      plays VampireMolag for real twice: Journal 30, then Journal 50 + Vampire_Cure_PC. A's
//      engine and the stored record go back to normal (PCVampire -1, no clan abilities, no
//      appearance.vampireSpell), and back in the tradehouse B's puppet of A has no Vampirism.
//   9. A FINAL RELOG keeps the cure; B's record never held any of it; no Lua errors.
// THE HOOKS, plainly (each logged as SEAM when used):
//   - toughen (sethpbase:/sethp:, s445) so a level-1 character lives through the blows, and
//     sethp: refills while the vampires work (the fight is theirs; A never swings);
//   - FALLBACK, only if 6 minutes of blows pass no disease (2.5 % a hit): mwscript: AddSpell of
//     the blood on A's engine, a WARNING, and step 1's 'p' assertion is skipped;
//   - the GetPCSleep wake: OT3-714 makes sleep: rest one hour per frame with GetPCSleep held (as
//     the rest window does), so VampireCheck counts each day and wakes A itself. If 8 one-hour
//     sleeps after day 3 still do not wake A, StartScript Vampire_Quarra_PC (what state 10
//     starts) through mwscript: so the rest runs, and a FINDING fails the scenario at the end;
//   - moves between cells: mwscript: Player->PositionCell (_contract.mjs scriptMove, s460);
//   - MS_VampireCure 20 (Derar Hlervu's line) and 40 (Molag Grunda and Nomeg Gwai killed in
//     Dubdilla) by the quest: hook; A is kept full with sethp: from the arrival in Bal Ur to
//     Journal 50 (OT3-824: the cell's golden saint, Fight 90, bonelord, Fight 100, and levelled
//     dremora are vanilla hostiles, and VampireMolag's three voiced lines outlast A's health).
// THE CLOCK: [time] scale = 0 freezes the shared clock at a new world's 09:00 (cellstore
// default), full sun (getSunPercentage is 1 from 08:00), so step 6 does not depend on how long
// the run took; only rests move a character's own calendar.
// FINDINGS ASSERTED LAST (so one cannot hide the rest): VampireCheck's count lost in the relog,
// a townsperson answering A normally or B as a vampire, A attacked in the clan lair.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the managed peer holds Hleran Ancestral Tomb once A is in it, and PositionCell to
//     (-338,450,-190) lands on its floor beside quarra vampire 1; the four
//     vampires attack a non-vampire avatar on sight (Fight 90 from their script on the peer).
//   - VampireCheck on a ?start= character (OT3-823): Main starts it ONLY at CharGenState 1 (a real
//     new character, #mpnew=1 -> --new-game). ?start= is --skip-menu --start, the engine's bypass
//     new game (CharGenState -1), so Main's block never runs, as in vanilla OpenMW. If it is not
//     running the scenario starts it (SEAM, not a finding); the relog step then proves it is kept.
//   - the tradehouse's nearest load door from (-220,40) is the street door (in_nord_doorf_02).
//   - VampireMolag's Player->Say lines finish (SayDone) in a headless browser.
// NEEDS: an engine baked with TEST_HOOKS=1 AND this ticket's global.lua mirror field (client
// Lua: a rebake), retail Morrowind.esm, the managed sim peer. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, LONG, barsOf, cellOf, docByGlobal, hasExpr, pick, relogFresh, srv, toughen } from './_journey.mjs';
import { bot, goodbye, stageExpr, talkTo, moveNear } from './_dialogue.mjs';
import { scriptMove, seam } from './_contract.mjs';
import { heldByPeer, snapTo, throughDoor } from './_dayone.mjs';

export const managedPeer = true;
export const serverRules = '\n[time]\nscale = 0\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 75 * 60_000;

const MARK = 'FreedSlavesCounter', MA = 81, MB = 82;
const TOMB = 'Hleran Ancestral Tomb', TOMB_RE = /^hleran ancestral tomb$/i, TOMB_VIA = 'in_velothismall_ndoor_01';
const VAMPS = ['quarra vampire 1', 'quarra vampire 3', 'quarra vampire 2', 'quarra vampire 4'];
const BLOOD = 'vampire blood quarra';
/** OT3-791: a death of either character fails the run by name (it moves them to the respawn point). */
function noDeaths(ctx, where) {
  const deaths = srv(ctx, 'player.death').filter((e) => /^vamp-[ab]-/.test(String(e.name)));
  if (deaths.length === 0) return;
  // The killer: the peer's "hit on peer: <avatar> by <who>" lines are simpeer.output TEXT (srv and
  // srvMatching match event names), so the raw tail is grepped for blows on avatars.
  const hits = String(ctx.serverLogTail(1e9)).split('\n').filter((l) => /hit on peer: Generated:/.test(l)).slice(-4).map((l) => l.slice(0, 240));
  assert.fail(`${deaths.map((e) => `${e.name} died${e.killedBy ? ` (killed by ${JSON.stringify(e.killedBy)})` : ''}`).join('; ')} before ${where}; the peer's last blows on avatars: ${hits.join(' | ') || '(none in the tail)'}`);
}
const SHOP = "Seyda Neen, Arrille's Tradehouse", SHOP_RE = /^seyda neen, arrille's tradehouse$/i, SHOP_VIA = 'arrille';
const SHOP_SPOT = '-200 40 140'; // between Arrille's counter and the street door (in_nord_doorf_02 at -256,126)
const LAIR = 'Druscashti, Upper Level', LAIR_RE = /^druscashti, upper level$/i, LAIR_VIA = 'door_dwrv_load00';
const BALUR = 'Bal Ur, Underground', BALUR_RE = /^bal ur, underground$/i;
const STATUE = 'active_dae_molagbal2', CURE = 'ms_vampirecure';
const MERCHANT = 'arrille';
const ABILITIES = ['vampire attributes', 'vampire skills', 'vampire immunities', 'vampire sun damage', 'vampire touch', 'vampire quarra specials'];
// The generic PcVampire greetings (Morrowind.esm Greeting 0/1/2, no speaker or faction filter).
const VAMP_GREETINGS = new Set(['12105171323147159', '142495423193649005', '578128438312667949', '30413105531090563',
  '127216720183781120', '1168020397697927416', '1901771442409431438', '22154188692129820500',
  '11657146863060720256', '263042661832839078']);
const INFECT_MS = 6 * 60_000;

const lower = (xs) => (xs ?? []).map((s) => String(s).toLowerCase());
/** The stored character marked `mark` (players.db; the write-behind may lag the marker by a few s). */
async function recordOf(ctx, mark) {
  let d = await docByGlobal(ctx, MARK, mark);
  for (const until = Date.now() + 20_000; !d && Date.now() < until;) { await ctx.sleep(1_000); d = await docByGlobal(ctx, MARK, mark); }
  assert.ok(d, `the stored record marked ${MARK} = ${mark} was not found`);
  return d;
}
const vampView = (d) => ({
  pcvampire: pick(d.globals ?? {}, 'pcvampire'), vampclan: pick(d.globals ?? {}, 'vampclan'),
  blood: lower(d.spells).includes(BLOOD), abilities: ABILITIES.filter((s) => lower(d.spells).includes(s)),
  face: d.appearance?.vampireSpell ?? null, src: d.spellSrc?.[BLOOD] ?? null,
});
/** Poll the stored record until `pred(view)`; the last view either way. */
async function recordUntil(ctx, mark, pred, ms = 40_000) {
  let v = vampView(await recordOf(ctx, mark));
  for (const until = Date.now() + ms; !pred(v) && Date.now() < until;) { await ctx.sleep(2_000); v = vampView(await recordOf(ctx, mark)); }
  return v;
}
/** VampireCheck as A's engine holds it (gscript:, OT3-614): {present, running, vars}. */
async function vampireCheck(ctx, c) {
  const nonce = String(Date.now() % 1e9);
  for (const until = Date.now() + 30_000; Date.now() < until;) {
    await c.cmd(`gscript:vampirecheck:${nonce}`);
    for (const again = Math.min(until, Date.now() + 6_000); Date.now() < again;) {
      const raw = String(await c.eval('window.omw.state.globalScript||""'));
      if (raw) { const p = JSON.parse(raw); if (String(p.id).toLowerCase() === 'vampirecheck' && String(p.nonce) === nonce) return p; }
      await ctx.sleep(500);
    }
  }
  return null;
}
const rowExpr = (idA) => `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(idA))}]||{})`;
const hourOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"'))).gameHour;
// OT3-1096: the hour A's SKY is drawn at. A's hour-by-hour sleeps move A's own clock (what its
// scripts read) in full, and the sky stays on the shared sun the peer burns by (world.lua skyHour;
// an engine before OT3-1096 has no skyHour and its clock is its sky).
const skyHourOf = async (c) => {
  const sky = Number(await c.eval('String(window.omw.state.skyHour||"")') || NaN);
  return Number.isFinite(sky) ? sky : hourOf(c);
};
/** One real night (sleep: = the engine's rest per hour plus the clock), then frames to see it. */
async function sleepFor(ctx, c, hours) {
  await c.eval("window.omw.state.slept = ''; 1");
  await c.cmd(`sleep:${hours}`);
  await c.waitFor('String(window.omw.state.slept||"") !== ""', STEP, `${c.name}: the engine answered sleep:${hours}`);
  assert.notEqual(String(await c.eval('window.omw.state.slept')), '-1', `${c.name}: the engine has no mp.restHours (a bake without the sleep binding)`);
  await ctx.sleep(3_000); // VampireCheck runs on frames; the personal offset comes back as TimeOffset
}
/** Fill the bar to its base (a heal claim, SEAM) when it is below `frac` of it. */
async function refill(ctx, c, frac = 1) {
  const bars = await barsOf(c);
  if (bars && bars.b > 0 && bars.c < bars.b * frac) { await c.cmd(`sethp:${Math.round(bars.b)}`); return true; }
  return false;
}
/** Greet Arrille and close: { info, topics, goodbye, vampGreeting }. */
async function greet(ctx, c, side) {
  const r = await talkTo(ctx, c, MERCHANT, { side });
  const out = { info: String(r.info), topics: r.topics ?? [], goodbye: r.goodbye === true, vampGreeting: VAMP_GREETINGS.has(String(r.info)) };
  await goodbye(c).catch(() => bot(c, 'close', { allowFail: true }));
  await ctx.sleep(1_500);
  return out;
}
const hurtSince = (b0, b1) => !!(b0 && b1 && b1.c < b0.c - 0.5);
/** OT3-824: refill `c` every 1.5 s until the returned stop() (Bal Ur's daedra outlast the statue). */
function keepFull(ctx, c) {
  let on = true;
  const run = (async () => { while (on) { await refill(ctx, c, 0.95).catch(() => {}); await ctx.sleep(1_500); } })();
  return async () => { on = false; await run; };
}
/** OT3-824: wait for MS_VampireCure `stage` on `c`; a death fails at once with the killer's blows. */
async function untilStage(ctx, c, stage, ms, what) {
  for (const until = Date.now() + ms; Date.now() < until;) {
    if (await c.eval(stageExpr(CURE, stage))) return;
    noDeaths(ctx, `${CURE} ${stage}`);
    await ctx.sleep(2_000);
  }
  noDeaths(ctx, `${CURE} ${stage}`);
  assert.fail(`timeout (${ms}ms) waiting for: ${what}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const findings = [];
  let a = await ctx.launchClient('vamp-a', '', { ...BOOT, startCell: SHOP });
  const b = await ctx.launchClient('vamp-b', '', { ...BOOT, startCell: SHOP });
  for (const [c, mark] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', LONG, `${c.name}: journal synced`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
  }
  for (const c of [a, b]) await heldByPeer(c, SHOP);
  ctx.log(`clock: A ${await hourOf(a)} h, B ${await hourOf(b)} h ([time] scale 0)`);
  assert.equal(vampView(await recordOf(ctx, MA)).blood, false, 'A starts with the blood already');
  const check0 = await vampireCheck(ctx, a);
  ctx.log(`VampireCheck on A at the start: ${JSON.stringify(check0)}`);
  if (!check0?.running) {
    // OT3-823: expected on a ?start= boot (bypass new game, CharGenState -1: Main's
    // `if ( CharGenState == 1 ) StartScript VampireCheck` never runs, vanilla OpenMW too). A real
    // new character goes through --new-game and CharGenState 1. Not a finding (780a3d98 try 2).
    seam(ctx, a, `VampireCheck is not running on a ?start= character (${JSON.stringify(check0)}; the bypass boot skips Main's CharGenState 1 block): started with mwscript: StartScript VampireCheck`);
    await a.cmd(`mwscript:${SHOP_VIA}:StartScript VampireCheck`);
    await ctx.sleep(2_000);
  }

  // --- 1. infection by the vampires' own blows.
  seam(ctx, a, 'toughened with sethpbase:/sethp: (6 steps) so a level-1 character lives through the tomb');
  let [baseA] = await Promise.all([toughen(ctx, a, 6), toughen(ctx, b, 3)]);
  // cd895b59/a8e57a07 reruns (diag/s728.md): toughening does not survive a relog (the fresh
  // browser comes back at the character's own base health), and A's second death came 6.5-7 s
  // after a respawn with no peer blow (likely the sun on an untoughened vampire). A is toughened
  // again after every relog (B never relogs; its toughening stands).
  const retoughenA = async (why) => { baseA = await toughen(ctx, a, 6); ctx.log(`  A re-toughened after ${why}: max ${baseA}`); };
  ctx.log(`A's base health ${baseA}`);
  seam(ctx, a, `moved into ${TOMB} beside its vampires with mwscript: PositionCell`);
  await scriptMove(ctx, a, SHOP_VIA, `Player->PositionCell -338 450 -190 0 "${TOMB}"`, TOMB_RE, 'A reached the tomb');
  await heldByPeer(a, TOMB);
  await refill(ctx, a);
  let target = null;
  for (const v of VAMPS) if (await a.eval(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(v)}];return !!r&&r.dead!==true;})()`)) { target = v; break; }
  assert.ok(target, `none of the tomb's vampires stands for A: ${await a.eval('window.omw.state.actorProbe||""')}`);
  await moveNear(ctx, a, target, { reach: 220 });
  let natural = false, refills = 0, hurt = 0;
  const t0 = Date.now();
  let lastBars = await barsOf(a), lastHurtAt = Date.now();
  while (Date.now() - t0 < INFECT_MS) {
    await ctx.sleep(2_000);
    if ((await cellOf(a)).toLowerCase() !== TOMB.toLowerCase()) {
      findings.push(`A left the tomb during the infection fight (cell "${await cellOf(a)}": died and respawned?)`);
      break;
    }
    const bars = await barsOf(a);
    if (hurtSince(lastBars, bars)) { hurt++; lastHurtAt = Date.now(); }
    lastBars = bars;
    if (await refill(ctx, a, 0.45)) { refills++; lastBars = null; }
    const v = vampView(await recordOf(ctx, MA));
    if (v.blood) { natural = true; break; }
    if (Date.now() - lastHurtAt > 30_000) { // nobody is hitting A: stand by another vampire
      lastHurtAt = Date.now();
      const next = VAMPS[(VAMPS.indexOf(target) + 1) % VAMPS.length];
      if (await a.eval(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(next)}]`)) { target = next; await moveNear(ctx, a, target, { reach: 220 }).catch((e) => ctx.log(`  (${e.message})`)); }
    }
  }
  ctx.log(`infection: ${natural ? 'by the vampires' : 'NOT by the vampires'} after ${Math.round((Date.now() - t0) / 1000)} s, ${hurt} bar falls seen, ${refills} refills (SEAM: sethp:)`);
  if (natural) {
    const v = vampView(await recordOf(ctx, MA));
    assert.equal(v.src, 'p', `the stored blood did not come from the peer's avatar (spellSrc ${v.src})`);
  } else {
    ctx.log(`WARNING: ${INFECT_MS / 60_000} minutes among the tomb's vampires passed no ${BLOOD} to A's avatar (fDiseaseXferChance 2.5 % a hit, ${hurt} falls seen): AddSpell on A's engine instead`);
    seam(ctx, a, `mwscript: Player->AddSpell "${BLOOD}" (no natural infection)`);
    await a.cmd(`mwscript:${TOMB_VIA}:Player->AddSpell "Vampire Blood Quarra"`);
    const v = await recordUntil(ctx, MA, (x) => x.blood);
    assert.ok(v.blood, `even the AddSpell did not reach the stored spellbook: ${JSON.stringify(v)}`);
  }
  await refill(ctx, a);

  // --- 2. into the tradehouse; the nights.
  seam(ctx, a, 'moved to the tradehouse with mwscript: PositionCell');
  await scriptMove(ctx, a, TOMB_VIA, `Player->PositionCell ${SHOP_SPOT} 0 "${SHOP}"`, SHOP_RE, 'A reached the tradehouse');
  await heldByPeer(a, SHOP);
  await refill(ctx, a);
  const idA0 = String(await a.eval('window.omw.state.playerId'));
  await b.waitFor(`${rowExpr(idA0)}.x !== undefined`, LONG, 'B draws A in the tradehouse');
  assert.equal(await b.eval(`${rowExpr(idA0)}.vamp`), false, "B's row of A says vampire before A turned (or the page has no `vamp` field: an engine baked before OT3-649's mirror)");
  let check = await vampireCheck(ctx, a);
  ctx.log(`VampireCheck after the infection: ${JSON.stringify(check?.vars)}`);
  // OT3-791: Tribunal's dbattackScript rolls a Dark Brotherhood ambush on every rest (GetPCSleep,
  // Random 100: 20% at level 1, PlaceAtPC db_assassin1b) until TR_dbAttack >= 50. A rests five
  // days here: on d28601ee an assassin killed A in the shop on both tries, kept killing A at the
  // respawn point, and pulled Arrille into the fight (B's greeting then refused busy_combat;
  // opentes3-work/diag/s728.md). The script's own exit, as s453 does (OT3-757); this scenario is
  // about vampirism.
  await a.cmd('quest:tr_dbattack:50');
  await a.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()==="tr_dbattack"&&v>=50)`,
    STEP, 'TR_DBAttack reads 50 (the ambush script stands down)');
  await sleepFor(ctx, a, 24);
  check = await vampireCheck(ctx, a);
  const count1 = Number(check?.vars?.daycount ?? -1);
  ctx.log(`night 1: hour ${await hourOf(a)}, VampireCheck ${JSON.stringify(check?.vars)}`);
  assert.equal(Number(check?.vars?.hasdisease), 1, `VampireCheck on A does not see the disease after a night (vars ${JSON.stringify(check?.vars)}; running ${check?.running})`);

  // the relog mid-incubation: disease and count kept?
  a = await relogFresh(ctx, a, 'vamp-a', BOOT);
  await a.waitFor(`${SHOP_RE}.test(String(window.omw.state.cell||""))`, LONG, 'A came back in the tradehouse');
  await heldByPeer(a, SHOP);
  await retoughenA('the relog mid-incubation');
  assert.ok(vampView(await recordOf(ctx, MA)).blood, 'the relog shed the blood from the stored record');
  check = await vampireCheck(ctx, a);
  ctx.log(`after the relog: VampireCheck ${JSON.stringify(check)}`);
  assert.ok(check?.running, `VampireCheck is not running after A's relog (${JSON.stringify(check)})`);
  if (Number(check?.vars?.daycount ?? -1) < count1) findings.push(`the relog reset VampireCheck's day count (${count1} -> ${check?.vars?.daycount})`);

  let nights = 1;
  for (; nights < 7 && Number((await vampireCheck(ctx, a))?.vars?.daycount ?? 0) < 3; nights++) await sleepFor(ctx, a, 24);
  check = await vampireCheck(ctx, a);
  ctx.log(`after ${nights} nights: hour ${await hourOf(a)}, VampireCheck ${JSON.stringify(check?.vars)}`);
  assert.ok(Number(check?.vars?.daycount ?? 0) >= 3, `three days of rest did not count three days on A's engine (VampireCheck ${JSON.stringify(check?.vars)}): which clock moved? (OT3-346/417)`);

  const vampireNow = hasExpr('globalVars', 'pcvampire', 1);
  let woke = false;
  for (let i = 0; i < 8 && !woke; i++) {
    await sleepFor(ctx, a, 1);
    const box = await bot(a, 'msgbox', { allowFail: true });
    if (box.msgbox) { ctx.log(`  the dream: buttons ${JSON.stringify(box.msgboxButtons)}`); await bot(a, 'msgbox:0', { allowFail: true }); }
    woke = await a.waitFor(vampireNow, 5_000, 'PCVampire').then(() => true, () => false);
  }
  if (!woke) {
    ctx.log('WARNING: eight one-hour sleeps after day three never woke A: starting Vampire_Quarra_PC as state 10 does');
    findings.push('VampireCheck never woke the sleeping A after day three (GetPCSleep under sleep:, OT3-714)');
    seam(ctx, a, 'mwscript: StartScript Vampire_Quarra_PC (the GetPCSleep wake did not fire)');
    await a.cmd(`mwscript:${SHOP_VIA}:StartScript Vampire_Quarra_PC`);
    await a.waitFor(vampireNow, STEP, "A's PCVampire never reached 1 (Vampire_Quarra_PC)");
  }
  let rec = await recordUntil(ctx, MA, (x) => x.pcvampire === 1 && x.abilities.length === ABILITIES.length && !!x.face);
  ctx.log(`A turned (${woke ? 'woken by VampireCheck' : 'by the hook'}): stored ${JSON.stringify(rec)}`);
  assert.equal(rec.pcvampire, 1, `the stored PCVampire is ${rec.pcvampire}, not 1`);
  assert.deepEqual(rec.abilities, ABILITIES, `the stored spellbook lacks the clan's abilities: ${JSON.stringify(rec.abilities)}`);
  assert.equal(rec.blood, false, 'the blood is still in the stored spellbook after the change');
  assert.ok(rec.face, 'the stored appearance names no vampireSpell (the face would not reach other players)');

  noDeaths(ctx, 'B saw the face');
  // --- 3. B sees the face.
  let idA = String(await a.eval('window.omw.state.playerId'));
  await b.waitFor(`${rowExpr(idA)}.vamp === true`, LONG, "B's puppet of A never carried the Vampirism effect (puppets[].vamp)");
  ctx.log('ok: B sees A as a vampire');

  noDeaths(ctx, 'the greetings');
  // --- 4. townspeople.
  const b1 = await greet(ctx, b, 0);
  // cd895b59 rerun (diag/s728.md): A's PcVampire greeting (INFO 22154188692129820500) is vanilla's
  // "Begone, fiend": ModFight 50 + Goodbye. Arrille went 30 -> 80 and killed the level-1 A (then
  // A died again after the respawn), so 'the relog' failed on A's deaths. A is kept at full health
  // around the greeting, then Arrille is stood down (A's mwscript: ModFight -50, StopCombat) and
  // the scenario waits for his Fight back at 30 before B's second greeting and the relog. (That
  // hostility being shared, and the second death, are the game's: a ticket with the phase agent.)
  let fullA = true;
  const refillA = (async () => { while (fullA) { await a.cmd(`sethp:${Math.round(baseA)}`).catch(() => {}); await ctx.sleep(1_500); } })();
  const a1 = await greet(ctx, a, Math.PI);
  seam(ctx, a, "Arrille stood down after his 'Begone, fiend' (ModFight 50) with mwscript: ModFight -50 and StopCombat");
  await a.cmd(`mwscript:${MERCHANT}:ModFight -50`);
  await a.cmd(`mwscript:${MERCHANT}:StopCombat`);
  const calm = `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}];return !!r&&typeof r.fight==="number"&&r.fight<=30;})()`;
  const stoodDown = await a.waitFor(calm, 30_000, 'x').then(() => true, () => false);
  fullA = false; await refillA;
  if (!stoodDown) findings.push(`Arrille's Fight did not come back to 30 after A's stand-down (probe ${await a.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]||null)`)})`);
  await ctx.sleep(6_000); // time for a renewed attack on A to show before the death check
  noDeaths(ctx, "A's greeting and Arrille's stand-down");
  const b2 = await greet(ctx, b, 0);
  ctx.log(`Arrille: B before ${JSON.stringify(b1)}; A ${JSON.stringify(a1)}; B after ${JSON.stringify(b2)}`);
  if (!a1.vampGreeting) findings.push(`Arrille greeted the vampire A with INFO ${a1.info}, not a PcVampire greeting (topics ${JSON.stringify(a1.topics)})`);
  for (const [w, g] of [['before', b1], ['after A', b2]]) {
    if (g.vampGreeting || g.goodbye || g.topics.length === 0) findings.push(`Arrille did not answer B normally ${w} (INFO ${g.info}, goodbye ${g.goodbye}, topics ${g.topics.length})`);
  }

  noDeaths(ctx, 'the relog');
  // --- 5. a relog as a vampire.
  a = await relogFresh(ctx, a, 'vamp-a', BOOT);
  await a.waitFor(`${SHOP_RE}.test(String(window.omw.state.cell||""))`, LONG, 'A came back in the tradehouse');
  await heldByPeer(a, SHOP);
  await retoughenA('the relog as a vampire');
  await a.waitFor(vampireNow, LONG, 'A came back from the relog not a vampire (PCVampire)');
  idA = String(await a.eval('window.omw.state.playerId'));
  await b.waitFor(`${rowExpr(idA)}.vamp === true`, LONG, "after A's relog B's puppet of A has no vampire face");
  ctx.log('ok: the relog kept the vampire');

  // --- 6. the sun.
  const hour = await skyHourOf(a);
  assert.ok(hour >= 8 && hour <= 18, `A's sky reads ${hour} h: not daylight, the sun step cannot mean anything ([time] scale 0 should hold the new world's 09:00)`);
  await snapTo(ctx, a, { x: -220, y: 40, z: 140 }, { within: 250, what: 'the street door of the tradehouse' }); // its nearest load door is the street's
  await refill(ctx, a);
  await ctx.sleep(4_000);
  const in0 = await barsOf(a);
  await ctx.sleep(20_000);
  const in1 = await barsOf(a);
  ctx.log(`indoors over 20 s: ${JSON.stringify(in0)} -> ${JSON.stringify(in1)}`);
  assert.ok(in0 && in1 && in1.c >= in0.c - 0.5, `A lost health indoors (${JSON.stringify(in0)} -> ${JSON.stringify(in1)}): the sun burns in an interior`);
  await throughDoor(ctx, a, /^-?\d+,-?\d+$/, 'the street outside the tradehouse');
  const out0 = await barsOf(a);
  let out1 = out0;
  for (const until = Date.now() + 40_000; Date.now() < until && !hurtSince(out0, out1);) { await ctx.sleep(2_000); out1 = await barsOf(a); }
  ctx.log(`outdoors at ${await skyHourOf(a)} h of the sky (weather ${await a.eval('String(window.omw.state.weatherApplied||"")')}): ${JSON.stringify(out0)} -> ${JSON.stringify(out1)}`);
  assert.ok(hurtSince(out0, out1), `the sun did not burn the vampire A outdoors in daylight within 40 s (${JSON.stringify(out0)} -> ${JSON.stringify(out1)})`);
  await throughDoor(ctx, a, SHOP_RE, 'back into the tradehouse');
  await refill(ctx, a);

  // --- 7. the clan lair.
  seam(ctx, a, 'A and B moved to Druscashti with mwscript: PositionCell');
  await scriptMove(ctx, a, SHOP_VIA, `Player->PositionCell 330 -160 -995 0 "${LAIR}"`, LAIR_RE, 'A reached the Quarra lair');
  await scriptMove(ctx, b, SHOP_VIA, `Player->PositionCell 330 -40 -995 0 "${LAIR}"`, LAIR_RE, 'B reached the Quarra lair');
  await heldByPeer(b, LAIR);
  for (const c of [a, b]) await refill(ctx, c);
  await ctx.sleep(2_000);
  for (const c of [a, b]) await c.eval("window.omw.state.lastHitTaken = ''; 1");
  const [la0, lb0] = [await barsOf(a), await barsOf(b)];
  let aHit = false, bHit = false, bHitAt = 0;
  for (const until = Date.now() + 45_000; Date.now() < until && !(bHit && Date.now() - bHitAt > 15_000);) {
    await ctx.sleep(1_000);
    if (!aHit) aHit = hurtSince(la0, await barsOf(a)) || String(await a.eval('window.omw.state.lastHitTaken||""')) !== '';
    if (!bHit && (hurtSince(lb0, await barsOf(b)) || String(await b.eval('window.omw.state.lastHitTaken||""')) !== '')) { bHit = true; bHitAt = Date.now(); }
  }
  ctx.log(`the Quarra lair: B attacked ${bHit}, A (Quarra) attacked ${aHit}; bars A ${JSON.stringify(la0)} -> ${JSON.stringify(await barsOf(a))}, B ${JSON.stringify(lb0)} -> ${JSON.stringify(await barsOf(b))}`);
  assert.ok(bHit, 'B (no vampire) was not attacked in the Quarra lair within 45 s: the lair is passive for everyone (shared Fight, OT3-353)');
  if (aHit) findings.push('A, a Quarra vampire, was attacked in the Quarra lair (the clan scripts set one shared Fight from the peer\'s player, not from A: OT3-353)');
  await scriptMove(ctx, b, LAIR_VIA, `Player->PositionCell ${SHOP_SPOT} 0 "${SHOP}"`, SHOP_RE, 'B went back to the tradehouse');

  // --- 8. the cure.
  seam(ctx, a, `moved to ${BALUR} with mwscript: PositionCell`);
  await scriptMove(ctx, a, LAIR_VIA, `Player->PositionCell 3380 -3720 -235 0 "${BALUR}"`, BALUR_RE, 'A reached the shrine of Molag Bal');
  // OT3-824 (780a3d98 try 1, diag/s728-780a3d98.md): Bal Ur, Underground holds a golden saint
  // (Fight 90), a bonelord (Fight 100) and in_dae_dremora_lev-2 (Morrowind.esm); Derar Hlervu is
  // Fight 30 and never fought. The saint reached A 22 s after arrival and hit 13-32 a blow;
  // VampireMolag's chain (three Player->Say lines, each waiting on SayDone) outlasted A's 410
  // health, A died before Journal 30, respawned at -2,-9, and the statue's local script stopped
  // with its cell. Try 2 shows a blow does not break SayDone (the chain finished under the
  // saint's blows), so A is just kept full until the cure, and a death fails at once by name.
  seam(ctx, a, `kept full with sethp: in ${BALUR} until ${CURE} 50 (golden saint Fight 90, bonelord Fight 100, levelled dremora: vanilla hostiles) so VampireMolag's lines can play out`);
  const stopFull = keepFull(ctx, a);
  try {
    seam(ctx, a, `quest: ${CURE} 20 (Derar Hlervu's "lifeless one" line)`);
    await a.cmd(`quest:${CURE}:20`);
    await a.waitFor(stageExpr(CURE, 20), STEP, `A's journal never read ${CURE} 20 (quest: hook)`);
    await a.cmd(`activate:${STATUE}`);
    await untilStage(ctx, a, 30, 120_000, `the statue never gave the task: ${CURE} 30 (VampireMolag OnActivate, three Player->Say lines)`);
    ctx.log('ok: Molag Bal set the task (30) on the real activation');
    seam(ctx, a, `quest: ${CURE} 40 (Molag Grunda and Nomeg Gwai killed in Dubdilla)`);
    await a.cmd(`quest:${CURE}:40`);
    await a.waitFor(stageExpr(CURE, 40), STEP, `A's journal never read ${CURE} 40 (quest: hook)`);
    await a.cmd(`activate:${STATUE}`);
    await untilStage(ctx, a, 50, 120_000, `the statue never cured A: ${CURE} 50 (VampireMolag at 40)`);
  } finally { await stopFull(); }
  await a.waitFor(hasExpr('globalVars', 'pcvampire', -1), STEP, "A's PCVampire never became -1 (Vampire_Cure_PC)");
  rec = await recordUntil(ctx, MA, (x) => x.pcvampire === -1 && x.abilities.length === 0 && !x.face);
  ctx.log(`A cured: stored ${JSON.stringify(rec)}`);
  assert.equal(rec.pcvampire, -1, `the stored PCVampire is ${rec.pcvampire} after the cure, not -1`);
  assert.deepEqual(rec.abilities, [], `the cure left vampire abilities in the stored spellbook: ${JSON.stringify(rec.abilities)} (curecheck kept a protected spell?)`);
  assert.equal(rec.face, null, `the stored appearance still names ${rec.face}: others would keep seeing the face`);
  await scriptMove(ctx, a, STATUE, `Player->PositionCell ${SHOP_SPOT} 0 "${SHOP}"`, SHOP_RE, 'A went back to the tradehouse');
  idA = String(await a.eval('window.omw.state.playerId'));
  await b.waitFor(`${rowExpr(idA)}.x !== undefined && ${rowExpr(idA)}.vamp === false`, LONG, "B's puppet of the cured A still carries the Vampirism effect");
  ctx.log('ok: B sees the cured A with a mortal face');

  // --- 9. the cure survives a relog; B never held any of it.
  a = await relogFresh(ctx, a, 'vamp-a', BOOT);
  await a.waitFor(hasExpr('globalVars', 'pcvampire', -1), LONG, 'A came back from the relog with PCVampire not -1');
  await retoughenA('the last relog');
  idA = String(await a.eval('window.omw.state.playerId'));
  await b.waitFor(`${rowExpr(idA)}.x !== undefined`, LONG, 'B draws A after the last relog');
  await ctx.sleep(5_000);
  assert.equal(await b.eval(`${rowExpr(idA)}.vamp`), false, 'after the relog B sees the vampire face again');
  rec = vampView(await recordOf(ctx, MA));
  assert.deepEqual({ pcvampire: rec.pcvampire, abilities: rec.abilities, face: rec.face }, { pcvampire: -1, abilities: [], face: null }, `the relog brought vampirism back: ${JSON.stringify(rec)}`);
  const recB = vampView(await recordOf(ctx, MB));
  ctx.log(`B's record: ${JSON.stringify(recB)}`);
  assert.ok(recB.pcvampire !== 1 && recB.pcvampire !== -1 && !recB.blood && recB.abilities.length === 0 && !recB.face, `B's record took part of A's vampirism: ${JSON.stringify(recB)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));

  // OT3-789: the peer reads an avatar's spells by the record id; a spell add that landed must not
  // be retried five times and logged as lost. A's three relogs, the blood and the clan abilities
  // all go through that add, so any such line is a failure (the respawn case is the Lua test's).
  const lost = String(ctx.serverLogTail(1e9)).split('\n').filter((l) => /did not take after \d+ adds/.test(l));
  assert.equal(lost.length, 0, `the peer's avatar lost spells (OT3-789): ${lost.slice(0, 3).map((l) => l.slice(0, 240)).join(' | ')}`);

  // --- the findings, last.
  assert.deepEqual(findings, [], `vampirism in a shared world:\n  ${findings.join('\n  ')}`);
  ctx.log(`PASS: A caught the blood ${natural ? 'from the vampires\' blows' : '(hook)'}, turned ${woke ? 'in their sleep' : '(hook)'}, burned outdoors only, was cured at Molag Bal's statue, and B saw the face come and go; B's record never changed`);
}
