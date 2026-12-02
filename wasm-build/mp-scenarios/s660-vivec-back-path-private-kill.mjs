// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s660: THE MAIN QUEST'S BACK PATH STARTS WITH A PRIVATE KILL OF VIVEC (OT3-644).
//
// Vanilla lets a player kill Vivec at any time, take Wraithguard from his body and have Yagrum
// Bagarn make it usable (CX_BackPath). In the shared world `vivec_god` is a protected story actor
// and no journal stage ever licenses the blow (OT3-164: "spared"), so the back path could not
// start. Decision (DECISIONS-V2 OT3-644, [phases] storyUnlicensedFork = true, the default): an
// unlicensed blow on a story actor forks into the attacker's own world like a licensed one.
//
//   1. A (no main-quest stage) strikes Vivec once: the peer withholds the blow and asks for the
//      fork ("vivec_god: blow from ... withheld, fight forks"), never "spared"; the server forks
//      (phase.fork refId=vivec_god, attacker A).
//   2. A's next blows land on A's copy until Vivec is dead (or gone) on A's screen; the fork ends
//      with the kill and A holds a `dead` fact on his ref.
//   3. B, beside A the whole time, never saw Vivec lose health or die, still talks to him, holds
//      no fact on him, and the shared world recorded no death of him (no world.kill). B's kill
//      tally did not move.
//   4. THE UNIQUE DWEMER ARTIFACT (OT3-644 acceptance, added after s660 passed on d28601ee without
//      it). Vivec carries misc_wraithguard_no_equip (Morrowind.esm CREA vivec_god NPCO). A takes it
//      from A's own corpse right after the kill (loot: hook, the container window's take), or the
//      server pays it as A's quest corpse loot; either way A's pack holds it. Whether the server
//      filed it as quest loot and whether A's screen showed the essential-kill notice stay logged.
//   5. RELOG AND A SERVER RESTART (s242's route). A closes the tab and comes back; then the server
//      restarts (SIGTERM, its peer with it) and both clients redial. Vivec is still dead or gone
//      on A's screen and standing on B's, A's dead fact is still listed and B still holds none,
//      and A still carries the artifact.
//   6. YAGRUM BAGARN (CX_BackPath, Morrowind.esm "mythopoeic enchantments"). A goes to the
//      Corprusarium Bowels (PositionCell from the palace: SEAM, the trip to Tel Fyr is not
//      played) and talks to Yagrum with the artifact: topic -> choice 2 ("Can you restore it?")
//      -> choice 5 (show "Vivec's Plan" and "Dagoth Ur's Plans") writes CX_BackPath 1; asked again
//      with Kagrenac's Planbook and Journals it writes 25; asked again (localdaysPassed >= 1) and
//      at full health >= 230 he offers "Please activate Wraithguard" (1): the artifact becomes
//      Wraithguard_jury_rig and CX_BackPath reads 50 (55/60/65 are his lower-health lines,
//      accepted and logged). SEAMS, logged: the four books by give: (two lie in this palace, two
//      in Dwemer ruins); the two topics taught by topic: (the greeting's hyperlinks); A's health
//      raised by toughen (Yagrum refuses a weak character and the first equip costs 200-225).
//      If his WaitOneDay counter reads 0 on A's engine ("Patience!"), it is set by mvar: (SEAM).
//   7. A equips the fixed Wraithguard (ouch_wraithguard): wraithguardEquipped becomes 1, it is
//      worn, and A survives the first-equip shock (no player.death for A).
//   8. B at the end: B's engine journal is the one B started with (no CX_BackPath, no B8 stage),
//      B's kill tally and bounty did not move.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Vivec, Palace of Vivec" is a valid ?start= cell and the managed peer anchors it.
//   - the hitn: hook's damage reaches a story original through the same onHit chain as melee
//     (s200 step 4), and a level-1 character with +60 health outlasts Vivec's copy for the four
//     blows of 900 the kill takes (a death of A is reported in the failure text).
// RETAIL DATA + the managed sim peer + TEST_HOOKS.
// FIRST SWEEP (1d545cd5): the fork worked (phase.fork vivec_god, attacker A; A's copy at 2999
// after the 1-point blow), but every 3000-point blow was refused by the server's sanity bound
// (combat.dropped "damage.health over cap": [limits] maxHitDamage = 1000), so Vivec never died;
// and the +400 health raise was refused as one base step (MAX_BASE_STEP 60: "refused base_step:
// implausible"). Now blows of 900 (Vivec has 3000: four do it) and the default +60 raise.
import assert from 'node:assert/strict';
import { raisePool } from './_dayone.mjs';
import { choose, closeAll, goodbye, pickTopic, stageOf, talkTo, teachTopic } from './_dialogue.mjs';
import { barsOf, countOf, countUntil, give, hasExpr, toughen } from './_journey.mjs';
import { BOOT, RETAIL, STEP, acctName, deadOrGoneExpr, factsOf, hasFact, ownerToken, peerLines, relog, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { jump, seam } from './_trib.mjs';

export const managedPeer = true;
// OT3-1448: Vivec's Wrath kills A between blows (A respawns in the Palace), and since OT3-1077 an
// NPC whose threat table empties heals to full ([aggro] resetHeal, the MMO reset: sweep of 2cdbf4ea,
// "aggro reset: vivec_god fights=0 healed=1" after each death, 3000 hp against 900 a blow, so A's
// copy never died). That reset is the product's and s1310 proves it; this scenario is about the
// private kill and the back path, so it keeps the damage across A's deaths as before.
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n[phases]\nstoryUnlicensedFork = true\n[aggro]\nresetHeal = false\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
const CELL = 'Vivec, Palace of Vivec';
const NPC = 'vivec_god';
const DMG = 900; // under [limits] maxHitDamage (1000), the server's bound on a relayed blow
// The back path (Morrowind.esm): Vivec's inventory, Yagrum's cell and the INFO chain's items.
const ARTIFACT = 'misc_wraithguard_no_equip';
const FIXED = 'wraithguard_jury_rig';
const QUEST = 'CX_BackPath';
const YAGRUM = 'yagrum bagarn';
const BOWELS = 'Corprusarium Bowels';
const BESIDE_YAGRUM = { x: 1140, y: 5250, z: 12000 }; // he stands at 1227,5333,11990
const PALACE_ANCHOR = 'furn_de_lecturn'; // the palace's lectern (4,674,-329), for jump()'s PositionCell
const BOOKS = ['bk_vivecs_plan', 'bk_Dagoth_Urs_Plans', "bk_kagrenac'sjournal_excl", "bk_kagrenac'splans_excl"];
const TOPICS = ['unique dwemer artifact', 'mythopoeic enchantments'];
const HP_GOAL = 290; // >= 230 for Yagrum's best line, and the first equip costs 200-225
const OWNER_PASS = 'a-long-enough-passphrase'; // _phase.mjs ownerToken's (s242)
async function ownerLogin(ctx) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/admin/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `owner-${ctx.runId}@example.com`, password: OWNER_PASS }) });
  if (r.status !== 200) throw new Error(`the owner could not sign in again after the restart (${r.status}: ${await r.text()})`);
  return (await r.json()).token;
}
const journalOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.journalEngine||"{}"')));
const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
const backPathStage = (c) => stageOf(c, QUEST);

const probeOf = async (c) => (JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[NPC]) || null;
const deadOrGone = `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}];return !r||r.dead===true;})()`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  let a = await ctx.launchClient('vb-a', '', boot);
  const b = await ctx.launchClient('vb-b', '', boot);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the Palace of Vivec (the managed peer anchors it)`);
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}];return !!r&&r.dead!==true;})()`, 120_000,
      `${c.name} sees Vivec standing in "${await c.eval('String(window.omw.state.cell||"")')}"`);
  }
  const token = await ownerToken(ctx);
  await raisePool(a).catch((e) => ctx.log(`  (A's health was not raised: ${e.message})`));
  await ctx.sleep(5_000); // two StoryLicense pushes: the peer maps both avatars and reads `open`
  const hpB0 = (await probeOf(b)).hp;
  const tallyB0 = String(await b.eval('window.omw.state.killCountOf||""'));
  const journalB0 = await journalOf(b);
  const bountyB0 = await bountyOf(b);
  const peerFrom = peerLines(ctx).length;

  // --- 1. one blow: withheld and forked, never spared.
  const forksBefore = srvEvents(ctx, 'phase.fork').length;
  await a.cmd(`hitn:${NPC}:1`);
  let fork;
  try {
    fork = await waitSrv(ctx, 'phase.fork', (ev) => ev.slice(forksBefore).find((e) => String(e.refId).toLowerCase() === NPC), STEP, `A's blow forked ${NPC}`);
  } catch (e) {
    const peer = peerLines(ctx).slice(peerFrom).filter((l) => l.toLowerCase().includes(NPC)).slice(-8).join('\n    ') || 'none';
    throw new Error(`${e.message}\n  peer on ${NPC}:\n    ${peer}\n`
      + '  ("spared a hit" here = the peer did not get StoryLicense open=true, or an engine without OT3-644\'s forkrule.lua)');
  }
  const idA = Number(await a.eval('window.omw.state.playerId'));
  assert.equal(Number(fork.attacker), idA, `the fork's attacker is not A (${fork.attacker} vs ${idA})`);
  ctx.log(`fork ${fork.id}: ${NPC} (${fork.refKey}) in phase ${fork.phase}`);

  // --- 2. A kills their own copy.
  for (let i = 0; i < 12 && !(await a.eval(deadOrGone)); i++) { await a.cmd(`hitn:${NPC}:${DMG}`); await ctx.sleep(1_500); }
  try {
    await a.waitFor(deadOrGone, STEP, 'Vivec is dead on A\'s screen (A\'s own copy)');
  } catch (e) {
    throw new Error(`${e.message}\n  A's bars ${await a.eval('String(window.omw.state.selfStats||"")')}; Vivec on A ${JSON.stringify(await probeOf(a))}`);
  }
  // 4 (taken now, asserted below): the artifact off A's own corpse before anything hides it.
  if (await a.eval(`((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]||{}).dead === true)`)) {
    await a.eval('window.omw.state.lootTest = ""; 1');
    await a.cmd(`loot:${NPC}:${ARTIFACT}`);
    await a.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, 'the loot: hook answered on Vivec\'s corpse').catch(() => {});
    ctx.log(`A takes ${ARTIFACT} from the corpse: ${await a.eval('String(window.omw.state.lootTest||"no answer")')}`);
  } else {
    ctx.log(`Vivec's corpse is not on A's screen (gone): ${ARTIFACT} can only come as quest corpse loot`);
  }
  const peerNew = peerLines(ctx).slice(peerFrom);
  assert.equal(peerNew.filter((l) => /story actor vivec_god spared a hit/i.test(l)).length, 0, 'the peer spared an unlicensed blow on Vivec (OT3-644 open licence not applied)');
  await waitSrv(ctx, 'phase.fork_end', (ev) => ev.some((e) => e.id === fork.id && e.why === 'killed'), STEP, `A's fork of ${NPC} ended with the kill`);
  const fa = await factsOf(ctx, token, acctName(ctx, 'vb-a'));
  assert.ok(hasFact(fa, fork.cellKey, fork.refKey, 'dead'), `A holds no dead fact on Vivec: ${JSON.stringify(fa).slice(0, 500)}`);

  // --- 3. B: Vivec untouched, talking, no fact, no shared death, no tally.
  await ctx.sleep(3_000);
  const vb = await probeOf(b);
  ctx.log(`Vivec on B after A's kill: hp=${vb && vb.hp} (before ${hpB0}) dead=${vb && vb.dead}`);
  assert.ok(vb && vb.dead === false, 'Vivec died on the bystander\'s screen: the kill was not private');
  assert.ok(vb.hp >= hpB0, `Vivec lost health on B's screen (${hpB0} -> ${vb.hp})`);
  // vivec_god is a CREA record (OT3-765): since the creature handler a talk to him takes the
  // dialogue lock like an NPC's (s933 asserts the grant); the proof here stays B's own Dialogue
  // window on the living original. The sweep of 58613fc9 failed here only because the dlg: hook
  // took NPC records alone.
  await b.cmd(`dlg:${NPC}`);
  await b.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', STEP, 'B still talks to Vivec (a Dialogue window opened on B)')
    .catch(async (e) => { throw new Error(`${e.message}\n  B's dialogueLock ${await b.eval('window.omw.state.dialogueLock||""')}; Vivec on B ${JSON.stringify(await probeOf(b))}`); });
  await closeAll(b);
  await b.cmd('dlg:release');
  const fb = await factsOf(ctx, token, acctName(ctx, 'vb-b'));
  assert.ok(!hasFact(fb, fork.cellKey, fork.refKey), `B holds a fact on Vivec: ${JSON.stringify(fb).slice(0, 500)}`);
  assert.equal(srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === NPC).length, 0, 'the SHARED world recorded a death of Vivec');
  assert.equal(String(await b.eval('window.omw.state.killCountOf||""')), tallyB0, "B's kill tally moved for A's private kill");

  // --- 4. the unique Dwemer artifact is A's.
  const loot = srvEvents(ctx, 'quest.corpse_loot').filter((e) => /wraithguard/i.test(String(e.item)));
  ctx.log(`Wraithguard as A's quest loot from the body: ${loot.length ? JSON.stringify(loot.slice(-2)) : 'no quest.corpse_loot line names it'}`);
  ctx.log(`A's screen, essential-kill notice: ${a.logMatches(/prophecy|sKilledEssential/i).length} line(s)`);
  const held = await countUntil(ctx, a, ARTIFACT, (n) => n >= 1, STEP);
  assert.ok(held >= 1, `A does not carry ${ARTIFACT} after killing Vivec (loot: answered "${await a.eval('String(window.omw.state.lootTest||"")')}", `
    + `${loot.length} quest.corpse_loot line(s)): the back path has nothing to bring Yagrum`);
  assert.equal(await countOf(b, ARTIFACT), 0, `B carries ${ARTIFACT}: A's kill paid the bystander`);
  const errs = [...a.luaErrors()];

  // --- 5. relog A, then a server restart: still dead for A alone.
  const screens = async (cA, when) => {
    await cA.waitFor(deadOrGoneExpr(NPC), 60_000, `${when}: Vivec is dead or gone on A's screen (A's fact)`);
    await b.waitFor(standingExpr(NPC), 60_000, `${when}: Vivec stands on B's screen (not B's fact)`);
    ctx.log(`ok (${when}): Vivec dead/gone for A, standing for B`);
  };
  // Vivec is the palace's ONLY peer actor (actor.relay_stats on 780a3d98: one actor's 20 Hz, 600
  // frames per 30 s). Dead for A, his phase-tagged stream goes to B alone, so A puppets nothing
  // here and puppetedActors > 0 is never true for A (s242's wait assumes a populated cell). "The
  // peer is back" is proved for A on the server instead: the new peer holds the palace again and
  // spawned A's avatar; B's puppet count proves the stream itself.
  a = await relog(ctx, a, 'vb-a', boot, { puppets: false });
  await screens(a, 'after A relogged');
  const before = { a: Number(await a.eval('window.omw.state.reconnectTotal||0')), b: Number(await b.eval('window.omw.state.reconnectTotal||0')) };
  // OT3-832: THE REDIALLED PAGE'S RESTORE IS ITS OWN SIGNAL. The same page redials after the
  // restart, so `restored` (identity.lua applyPhase2's last line, never cleared) still says the
  // last session's "1", and `baselineReady` is no better: global.lua chargenTick sends
  // MP_ChargenDone on the first Joined tick, as soon as restoreTick has forwarded the record,
  // which sets it to "1" while the record's stats pass is still 0.5 s (a few frames at 1 fps)
  // away. On 0eac52f8 both tries passed the old baselineReady wait 0.1 s after A's join_world;
  // toughen's sethpbase:90 went out next, applyPhase2 then wrote the record's base 30 over it
  // (and seeded the diff cache from it), the claim never left the client, and Yagrum met A at 30
  // health. Cleared here and waited for below: only this session's applyPhase2 writes it again.
  // OT3-844 (full sweep on 75690b46, both tries): THE PEER BARS MIRROR IS THE LAST SESSION'S TOO.
  // selfStats is written only by MP_SelfStats, so after the redial it still said the old peer's
  // 95/95 (raisePool's raise) until the restarted peer's first report: 2-3 s at one lane, longer
  // under two. barsOf read it, toughen stepped 95 -> 155, and the server, whose record and new
  // avatar hold 30 (simpeer.avatar_bars_reseeded 30/30), refused "base_step hp 30 -> 155" (a
  // step > MAX_BASE_STEP 60) on every try; the ladder stopped at 95 and Yagrum met A at 30.
  // Cleared with `restored` and waited for below: only this session's peer writes it again.
  for (const c of [a, b]) await c.eval('window.omw.state.restored = ""; window.omw.state.selfStats = ""; 1');
  const restartAt = new Date().toISOString();
  await ctx.serverRestart({ downMs: 4_000 });
  for (const [c, k] of [[a, 'a'], [b, 'b']]) {
    await c.waitFor(`Number(window.omw.state.reconnectTotal || 0) > ${before[k]}`, 60_000, `${c.name} noticed the restart and redialled`);
    await c.waitFor('window.omw.state.state === "Joined"', 180_000, `${c.name} rejoined by itself`);
    await c.waitFor('String(window.omw.state.restored||"") === "1"', 120_000, `${c.name}'s rejoin record applied after the restart (applyPhase2)`);
  }
  await b.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${b.name} puppets the Palace of Vivec again (the server's peer is back)`);
  const peerSince = (re) => (es) => es.find((e) => String(e.ts) > restartAt && re.test(String(e.text ?? '')));
  await waitSrv(ctx, 'simpeer.output', peerSince(/actor authority GRANTED for vivec, palace of vivec/i), 120_000,
    'the restarted peer holds the Palace of Vivec again');
  const nameA = acctName(ctx, 'vb-a');
  await waitSrv(ctx, 'simpeer.output', peerSince(new RegExp(`puppet spawned for ${nameA}\\b`)), 120_000,
    `the restarted peer spawned A's avatar (${nameA})`);
  await screens(a, 'after the server restart');
  const token2 = await ownerLogin(ctx);
  const fa2 = await factsOf(ctx, token2, acctName(ctx, 'vb-a'));
  assert.ok(hasFact(fa2, fork.cellKey, fork.refKey, 'dead'), `A's dead fact on Vivec did not survive the relog and restart: ${JSON.stringify(fa2).slice(0, 500)}`);
  const fb2 = await factsOf(ctx, token2, acctName(ctx, 'vb-b'));
  assert.ok(!hasFact(fb2, fork.cellKey, fork.refKey), `B holds a fact on Vivec after the restart: ${JSON.stringify(fb2).slice(0, 500)}`);
  assert.ok(await countUntil(ctx, a, ARTIFACT, (n) => n >= 1, STEP) >= 1, `A lost ${ARTIFACT} across the relog and the restart`);

  // --- 6. Yagrum Bagarn.
  await a.waitFor('/^-?[0-9.]+\\/-?[0-9.]+$/.test(String(window.omw.state.selfStats||""))', 120_000,
    "the restarted peer reports A's bars (selfStats of this session)");
  const bars0 = await barsOf(a);
  const steps = Math.max(0, Math.ceil((HP_GOAL - (bars0?.b ?? 95)) / 60));
  seam(ctx, a, `health ${JSON.stringify(bars0)} raised by ${steps} toughen step(s) toward ${HP_GOAL} (Yagrum's >= 230 line; the first equip costs 200-225)`);
  const hpMax = await toughen(ctx, a, steps);
  seam(ctx, a, `${BOOKS.join(', ')} by give: (two lie in this palace, two in Dwemer ruins)`);
  for (const id of BOOKS) await give(ctx, a, id);
  await jump(ctx, a, PALACE_ANCHOR, BOWELS, BESIDE_YAGRUM, 'the trip to Tel Fyr is not played');
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(YAGRUM)}]`, 300_000, `A sees Yagrum Bagarn in "${BOWELS}"`);
  await a.cmd(`sethp:${hpMax}`); // "perfect health" for his conditions
  const greet = await talkTo(ctx, a, YAGRUM);
  ctx.log(`Yagrum's greeting: INFO ${greet.info}, topics ${JSON.stringify(greet.topics)}`);
  seam(ctx, a, `topics ${TOPICS.join(', ')} by topic: (his greeting's hyperlinks)`);
  for (const t of TOPICS) await teachTopic(a, t);
  await ctx.sleep(1_000);
  await pickTopic(a, TOPICS[0]);
  const explain = await pickTopic(a, TOPICS[1]);
  assert.ok((explain.choices ?? []).includes(2), `Yagrum offered no "Can you restore the artifact?" (2): choices ${JSON.stringify(explain.choices)}, INFO ${explain.info}`);
  const ask = await choose(a, 2);
  assert.ok((ask.choices ?? []).includes(5), `Yagrum did not offer to read "Vivec's Plan" and "Dagoth Ur's Plans" (5): choices ${JSON.stringify(ask.choices)}, INFO ${ask.info}`);
  await choose(a, 5);
  await a.waitFor(`(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j){if(k.toLowerCase()==="cx_backpath")return Number(j[k])>=1;}return false;})()`,
    STEP, `CX_BackPath never started (Yagrum's choice 5 writes 1; reads ${JSON.stringify(await backPathStage(a))})`);
  ctx.log(`CX_BackPath ${await backPathStage(a)} (Yagrum read the plans)`);
  await pickTopic(a, TOPICS[1]);
  await a.waitFor(`(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j){if(k.toLowerCase()==="cx_backpath")return Number(j[k])>=25;}return false;})()`,
    STEP, `CX_BackPath never reached 25 with Kagrenac's Planbook and Journals (reads ${JSON.stringify(await backPathStage(a))})`);
  ctx.log(`CX_BackPath ${await backPathStage(a)} (Yagrum took Kagrenac's books)`);
  let ready = await pickTopic(a, TOPICS[1]);
  if (!(ready.choices ?? []).includes(1)) {
    seam(ctx, a, `Yagrum answered INFO ${ready.info} without "Please activate Wraithguard" (choices ${JSON.stringify(ready.choices)}): his localdaysPassed set to 2 by mvar: and full health again`);
    await goodbye(a);
    await a.cmd(`mvar:${YAGRUM}:localdayspassed:2`);
    await a.cmd(`sethp:${hpMax}`);
    await ctx.sleep(2_000);
    await talkTo(ctx, a, YAGRUM);
    ready = await pickTopic(a, TOPICS[1]);
  }
  assert.ok((ready.choices ?? []).includes(1), `Yagrum never offered "Please activate Wraithguard" (1): choices ${JSON.stringify(ready.choices)}, INFO ${ready.info}, A's bars ${JSON.stringify(await barsOf(a))}`);
  await choose(a, 1);
  await a.waitFor(`(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j){if(k.toLowerCase()==="cx_backpath")return Number(j[k])>=50;}return false;})()`,
    STEP, `Yagrum's activation wrote no CX_BackPath 50-65 (reads ${JSON.stringify(await backPathStage(a))})`);
  const stage = await backPathStage(a);
  ctx.log(`CX_BackPath ${stage} (50 = his >= 230 line; 55/60/65 = the riskier lines)`);
  assert.ok([50, 55, 60, 65].includes(Number(stage)), `CX_BackPath reads ${stage}, not one of Yagrum's activation stages`);
  assert.ok(await countUntil(ctx, a, FIXED, (n) => n >= 1, STEP) >= 1, `Yagrum's activation did not hand A ${FIXED}`);
  assert.equal(await countUntil(ctx, a, ARTIFACT, (n) => n === 0, STEP), 0, `Yagrum did not take ${ARTIFACT}`);
  await goodbye(a);

  // --- 7. A equips the fixed Wraithguard and survives the shock.
  await a.cmd(`sethp:${hpMax}`);
  await ctx.sleep(2_000);
  const hpBefore = (await barsOf(a))?.c;
  const deaths0 = srvEvents(ctx, 'player.death').filter((e) => e.name === a.name).length;
  // OT3-836: the equip: hook GRANTS its own copy (mpGrantItem) before it equips, so with Yagrum's
  // copy still in the pack there are two script-carrying jury rigs and ouch_wraithguard of the
  // unworn one writes wraithguardEquipped 0 every frame (s660 on cac7cf57 try 1). Dropping
  // Yagrum's copy first does not work either: the jury rig is BOUND (a quest item, OT3-178), the
  // server refuses the drop (world.bound_drop_refused) and the client puts it back, so the pack
  // reads 1, 0, 1 and the grant made two again (75690b46). Equip Yagrum's own copy, as a player
  // does from the inventory: use: sends UseItem for the item in the pack, and nothing is granted.
  assert.equal(await countOf(a, FIXED), 1, `A holds ${await countOf(a, FIXED)} ${FIXED} before the equip, not exactly Yagrum's one`);
  await a.cmd(`use:${FIXED}`);
  await a.waitFor(`(window.omw.state.equippedIds||"").toLowerCase().indexOf(${JSON.stringify(FIXED)}) >= 0`, STEP, `A wears ${FIXED}`);
  assert.equal(await countUntil(ctx, a, FIXED, (n) => n === 1, STEP), 1, `A holds ${await countOf(a, FIXED)} ${FIXED} after the equip, not exactly one`);
  await a.waitFor(hasExpr('globalVars', 'wraithguardEquipped', 1), STEP, 'wraithguardEquipped never became 1 (ouch_wraithguard did not see the equip)');
  await ctx.sleep(5_000);
  const hpAfter = (await barsOf(a))?.c;
  ctx.log(`the first-equip shock: health ${hpBefore} -> ${hpAfter} (ouch_wraithguard: -200 to -225)`);
  assert.equal(srvEvents(ctx, 'player.death').filter((e) => e.name === a.name).length, deaths0, 'A died equipping the fixed Wraithguard');
  assert.ok(hpAfter == null || hpAfter > 0, `A's health is ${hpAfter} after the equip`);

  // --- 8. B: journal, tally and bounty as B started.
  const journalB1 = await journalOf(b);
  for (const k of new Set([...Object.keys(journalB0), ...Object.keys(journalB1)])) {
    assert.equal(journalB1[k], journalB0[k], `B's journal moved on ${k}: ${journalB0[k]} -> ${journalB1[k]}`);
  }
  assert.equal(await stageOf(b, QUEST), undefined, `B's journal holds ${QUEST}`);
  assert.equal(String(await b.eval('window.omw.state.killCountOf||""')), tallyB0, "B's kill tally moved by the end");
  assert.equal(await bountyOf(b), bountyB0, "B's bounty moved");

  errs.push(...a.luaErrors(), ...b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: Vivec died for A alone (through a relog and a restart); A took the artifact, Yagrum fixed it (CX_BackPath), A wears it; B untouched');
}
