// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s710: THE QUEST-COMPLETABILITY MATRIX (OT3-645; QUESTBOT.md "Plan"). Plays the generated plan
// of every quest (server/tools/quest-plans.mjs: per stage the NPC, the topic, the choices, the
// INFO that must answer and the stage that must follow) through the quest bot's real dialogue
// clicks, alone or with a second player one stage behind, and prints one row per quest:
//   played        every stage reached by talking (and the kills/scripts the plan names)
//   seams         reached, with hooks for what talking cannot do; each seam is listed
//   blocked@N     stage N was not reached; the row says what answered instead (the INFO id
//                 names the filter that decided) or what failed
// plus the faction rank-ups (the faction's own rank table met by seams, then the real
// "advancement" line with PCRaiseRank) and the readmissions after an expulsion (PCExpell as a
// seam, then the real PCClearExpelled line). Every "blocked" row becomes a ticket.
//
// A MEASUREMENT, NOT A GATE: it SKIPs unless QUEST_MATRIX=1 (like s470's MEASURE_ON), because a
// full matrix is hours of play. It fails only when the runner itself is broken (nothing could be
// played) or, with QUEST_MODE=pair, when one character's step moved the other's journal or purse
// (a delta across that step: _isolation.mjs, OT3-864).
//   QUEST_MATRIX=1 SCENARIOS=s710 [QUEST_MODE=solo|pair] [QUEST_PRESET=<slice>] [QUEST_FILTER=<regex on the plan id>]
//     [QUEST_KINDS=quest,rank,readmit] [QUEST_LIMIT=n] [QUEST_BUDGET_MIN=720]
//     [QUEST_PLANS=<plans.json or its dir>] [QUEST_OUT=<file>] (relative paths: to the checkout) [HARNESS_SCRIPT_CLASSES=1] \
//     [QUEST_FRESH=0] (default: a fresh character per plan; 0 = one character plays every plan) \
//     [QUEST_KEEPALIVE=0] (default: sethp: refills keep the character alive, a KEPT ALIVE seam; OT3-892) \
//     (QUEST_PRESET: main, guilds, houses, imperial, tribunal, bloodmoon, misc -- _qmrun.mjs PRESETS,
//     every plan in exactly one; ci/jenkins/run-quest-matrix.sh plays them all and merges, OT3-645;
//     the group `fullgame` is every slice, the whole game, OT3-1030: one s710 run of it overruns the
//     budget in pair, so run-quest-matrix.sh --presets fullgame plays it slice by slice) \
//     ... bash ci/jenkins/run-harness.sh      (the full command: CLAUDE.md "Build and sweep commands")
// The plans are generated at the start from play/mwdata into a temp dir (nothing from retail
// data goes into git); the matrix is written as JSON to QUEST_OUT, by default
// quest-matrix/<run id>-<mode>.json under the checkout (gitignored), and each row is logged as
// a "MATRIX" line. Run it twice, script classes off and on (HARNESS_SCRIPT_CLASSES=1), and diff.
// Repeatable on the pinned sweep worktree: the plans depend only on the data and the tool.
//
// THE HOOKS, plainly (each is logged as a SEAM on the row it served):
//   travel     mwscript:<a ref in the current cell>:Player->PositionCell (or Position) to the
//              speaker's placed spot (s460/s431's route), then the bot's moveNear snap
//   topic      topic: (the engine's AddTopic) when the NPC does not offer the plan's topic: the
//              line that teaches it is not played (s455)
//   journal    quest:   global gvar:   item mwscript Player->AddItem (or give:)   faction faction:
//   skill      setskill:   attribute / PC reputation / faction reputation / expulsion / disposition:
//              an mwscript: line (Player->SetStrength, SetReputation, ModPCFacRep, PCExpell,
//              ModDisposition on the speaker)   local mvar:   level setlevel:   dead + kill: hitn: blows through the peer (OT3-881)
//   escort     before a talk with an escort (`escort`), the cell's hostiles (Fight >= 80) killed
//              through the holder, a CLEARED seam (OT3-936; off with QUEST_KEEPALIVE=0)
//   hour       rest: to the hour a speaker's script needs (a local it sets from GameHour), under
//              [rules] restSky = "personal" (OT3-888)
//   script     a stage a script sets: waited for, then a cell change and back, then quest:
//   hook       a stage nothing playable sets: quest:
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - mwscript: runs Player->PositionCell from any content ref of the current cell (a door is
//     preferred; the plan names one per cell), and Player->Position from an interior lands in
//     the exterior (MWScript OpPosition does); the cell mirror then reads the plan's cell key.
//   - the speaker stands near the placed spot the ESM gives it (townsfolk wander: moveNear
//     follows the probe); an NPC disabled at the start that some line Enables (the plan's
//     `enableable`) is enabled as a seam when it is not seen; one disabled here for the
//     character that nothing enables is reported blocked; one enabled but elsewhere (a line moved
//     it, a follower left behind) is FETCHed to the plan's spot with PositionCell, a seam (OT3-872).
//   - the approach measures 3D like the Activate, tries other sides, then WARPs beside the NPC,
//     and refuses to follow a body out of the world (_dialogue.mjs moveNear, OT3-870).
//   - EACH PLAN ON A FRESH CHARACTER (OT3-865): the 349d6da7 solo run played 128 plans on one
//     character and most of its 89 blocks were earlier plans' doing (the endgame reached by the
//     2nd plan's script hooks, Caius disabled by a2_4_milogone, Eydis and Lorbumol fighting after
//     fg_killcronies 10, Nibani killed): _qmrun.mjs. QUEST_FRESH=0 is the old one-character run.
// RETAIL DATA (+ Tribunal/Bloodmoon for their rows) + the managed peer + TEST_HOOKS. Unrun at
// commit time.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join } from 'node:path';
import { BOOT, RETAIL, ROOT } from './_phase.mjs';
import { countOf, factionOf, hasExpr } from './_journey.mjs';
import { snap, stepLeaks } from './_isolation.mjs';
import { adoptOpenTalk, afterHit, awayFrom, backToSpeaker, creditsOf, DEATH_LOG_MS, deathsOf, diedNote, diedSince, emptyVerdict, fallbackPath, fetchLine, followerNote, followerReady, freshPerPlan, greetingInfo, hourNear, keepAliveHp, keepAliveOn, keptAliveNote, killHit, killSpots, seamWhen, viasFor, leaveAhead, matrixPath, moodMissing, offSpot, questFilter, restHoursTo, seamOrder, splitWhy, stepPassed, talkAgainAfterDeath, unofferedTopic, unseenAction, questOf } from './_qmrun.mjs';
import { localsOf } from './_mwread.mjs';
import { bot, changeCellAndBack, choose, clearWindows, closeAll, dispositionOf, goodbye, pickTopic, stageExpr, stageOf, talkTo, teachTopic } from './_dialogue.mjs';
import { toughen } from './_journey.mjs';
import { toughenSteps } from './_qmrun.mjs'; // OT3-909
import { RESET_REAL_MS, resetNote, SHARED_RESET_HOURS, sharedReset } from './_qmrun.mjs'; // OT3-933
import { matrixTotals } from './_qmrun.mjs'; // OT3-645
import { teachBeforeTrip } from './_qmrun.mjs'; // OT3-935
import { notTalkable, notTalkableNote } from './_qmrun.mjs';
import { CLEAR_MAX, clearedNote, clearsFor, hostilesAround, planActors } from './_qmrun.mjs'; // OT3-936
import { presetFilter } from './_qmrun.mjs'; // OT3-645: the named slices
import { besideSpot, dropLines } from './_qmrun.mjs'; // OT3-903
import { killSeamWhen, noteInWhy, severalKinds, stageCame, stagesReached } from './_qmrun.mjs';

export const managedPeer = true;
// OT3-888: an `hour` seam rests this character's own clock (rest:). Under the shipped "shared" sky
// only whole days of a rest offset reach the client, so the hour would slew back before the talk.
export const serverRules = '\n[rules]\nrestSky = "personal"\n';
export const bootTimeoutMs = 420_000;
const BUDGET_MIN = Number(process.env.QUEST_BUDGET_MIN ?? 720);
export const timeoutMs = BUDGET_MIN * 60_000;
const ON = /^(1|true|on|yes)$/i.test(process.env.QUEST_MATRIX ?? '');
const MODE = process.env.QUEST_MODE === 'pair' ? 'pair' : 'solo';
// QUEST_FILTER is a regex on the plan id, or a name from _qmrun.mjs NAMED_FILTERS (phase1, OT3-438).
const FILTER = questFilter(process.env);
// OT3-645: QUEST_PRESET names a slice of the full matrix (_qmrun.mjs PRESETS; the slices hold every
// plan exactly once); QUEST_FILTER narrows it further. An unknown name throws here, at load.
const PRESET = presetFilter(process.env);
/** The plans this run plays (and lists): kind, preset, filter. */
const selected = (p) => KINDS.has(p.kind) && (!PRESET || PRESET(p)) && (!FILTER || FILTER.test(p.id));
const KINDS = new Set((process.env.QUEST_KINDS ?? 'quest,rank,readmit').split(',').map((s) => s.trim()));
const LIMIT = Number(process.env.QUEST_LIMIT ?? 0) || Infinity;
const FRESH = freshPerPlan(process.env);
const KEEPALIVE = keepAliveOn(process.env); // OT3-892: QUEST_KEEPALIVE=0 lets the character die
const STAGE_MS = 15_000;
// After a death a script of the story counts may still be on its way: colonyAssassin runs its own timers, 10 s and 3 s and 2 s,
// before it asks who is dead (co_12 100 on 1152f3dc: it came there in the second the wait ended).
const DEATH_MS = 40_000;
/** Wait for the stage a death writes. A window that opens meanwhile stops the scripts (MenuMode) and is closed after 3 s.
 *  Resolves '' once it is written, else what stood on the page. */
async function afterDeath(ctx, c, plan, step, seams) {
  const said = [];
  for (const until = Date.now() + DEATH_MS; Date.now() < until;) {
    if (await c.waitFor(doneExpr(plan, step), 3_000, 'stage').then(() => true, () => false)) { if (said.length) seams.push(`CLOSED ${said.join(', ')} while ${step.script} was at work`); return ''; }
    const mode = String(await c.eval('window.omw.state.uiMode||"none"'));
    if (mode !== 'none' && await clearWindows(ctx, c, `after the death of ${step.npc}`)) said.push(mode);
  }
  return `; windows closed meanwhile: ${said.join(', ') || 'none'}; now ${String(await c.eval('window.omw.state.uiMode||"none"'))}`;
}
const ATTR_CMD = { strength: 'SetStrength', intelligence: 'SetIntelligence', willpower: 'SetWillpower', agility: 'SetAgility', speed: 'SetSpeed', endurance: 'SetEndurance', personality: 'SetPersonality', luck: 'SetLuck' };
const OUTDOOR = /^-?\d+,-?\d+$/;
/** The waits no state answers. s2073 (the fast matrix, which plays these same steps) turns `states`
 *  on: `settle` then ends as soon as the cell's actors stand still in the probe, and a poll looks
 *  more often. This scenario keeps the times its recorded runs were measured with. */
export const PACE = { states: false, move: 3_000, snap: 1_500, seam: 500, global: 1_500, poll: 1_000, wait: 20_000, holds: 2_500, back: 20_000, rise: 40_000, forced: 6_000 };
async function settle(ctx, c, ms) {
  if (!PACE.states) return ctx.sleep(ms);
  const t0 = Date.now();
  let last = null, same = 0;
  await ctx.sleep(300);
  while (Date.now() - t0 < ms) {
    const now = String(await c.eval('Object.keys(JSON.parse(window.omw.state.actorProbe||"{}")).sort().join()+"|"+(window.omw.state.puppetedActors||0)'));
    same = now === last && !now.startsWith('|') ? same + 1 : 0;
    if (same >= 2) return;
    last = now;
    await ctx.sleep(150);
  }
}

const lc = (s) => String(s ?? '').toLowerCase();
const cellNow = async (c) => lc(await c.eval('window.omw.state.cell||""'));
/** How many times the server logged this character's death (OT3-884, _qmrun.mjs deathsOf). */
const deathCount = (ctx, c) => (ctx.deathsOf ? ctx.deathsOf(c.name) : deathsOf(ctx.serverLogTail ? ctx.serverLogTail(1e9) : '', c.name)); // ctx.deathsOf: s2073's running tally
/** The deaths of `rec` the server put down to this character (_qmrun.mjs creditsOf). */
const credits = (ctx, c, rec) => creditsOf(ctx.serverLogTail ? ctx.serverLogTail(32e6) : '', c.name, rec); // some minutes: the whole log of a long matrix is no string any more
/** This client's probe row for a record (null when it lists none). */
const probeRow = async (c, rec) => JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}')[rec] ?? null;
/** The client's game clock in absolute hours (world.lua gameTime.abs), NaN when unread. */
const gameAbs = async (c) => { try { return Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').abs); } catch { return NaN; } };
/** The retail start on Seyda Neen's dry land (s149): where a reset wait steps out to (OT3-933). */
const START = { cell: '-2,-9', pos: [-12288, -69632, 77] };

/** OT3-933: a victim lying dead here that this character did not kill (`want`: the GetDeadCount
 *  that would make it its own) is another character's shared kill: wait for the 2 h reset by the
 *  game clock, leaving for the retail start and coming back to `spot` ({ cell, pos }) once it is
 *  due (the cell entry the server forgets the death at). Resolves null when nothing lies dead or
 *  the death is this character's, else { stood, note } (_qmrun.mjs sharedReset / resetNote). */
async function awaitSharedReset(ctx, c, cells, rec, want, spot) {
  const row = await probeRow(c, rec);
  const own = (await deadCount(c, rec)) >= want || credits(ctx, c, rec) >= want; // the server's word: the page's mirror can miss one
  if (sharedReset({ dead: !!row && row.dead === true, own, startH: 0, nowH: 0 }) === 'none') return null;
  const startH = await gameAbs(c), t0 = Date.now();
  ctx.log(`  (${c.name}: ${rec} lies dead here and is not this character's kill (GetDeadCount below ${want}): waiting for the ${SHARED_RESET_HOURS} h shared reset from game hour ${startH})`);
  let trips = 0;
  const done = async (stood) => ({ stood, note: resetNote({ rec, startH, nowH: await gameAbs(c), trips, ms: Date.now() - t0, stood }) });
  for (;;) {
    if (await c.eval(standing(rec))) return done(true);
    const act = Date.now() - t0 > RESET_REAL_MS ? 'over' : sharedReset({ dead: true, own: false, startH, nowH: await gameAbs(c), trips });
    if (act === 'over') return done(false);
    if (act === 'trip' && spot?.cell && spot?.pos) {
      trips++;
      await goTo(ctx, c, cells, START.cell, START.pos).catch((e) => ctx.log(`  (${c.name}: reset trip out: ${e.message.slice(0, 160)})`));
      await ctx.sleep(2_000);
      await goTo(ctx, c, cells, spot.cell, spot.pos);
      for (const until = Date.now() + PACE.back; Date.now() < until && !(await c.eval(standing(rec)));) await ctx.sleep(1_000);
      continue;
    }
    if (act === 'trip') trips++; // nowhere to come back to: the probe alone decides
    await ctx.sleep(5_000);
  }
}

export function loadPlans(ctx) {
  let file = process.env.QUEST_PLANS; // inside the checkout when the harness runs in its container
  if (file && !isAbsolute(file)) file = join(ROOT, file);
  if (file && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'plans.json');
  if (!file) {
    const out = mkdtempSync(join(tmpdir(), 'ot3-645-plans-'));
    execFileSync(process.execPath, [join(ROOT, 'server', 'tools', 'quest-plans.mjs'), '--out-dir', out, '--data-dir', join(ROOT, 'play', 'mwdata')], { stdio: 'inherit' });
    file = join(out, 'plans.json');
  }
  ctx.log(`plans: ${file}`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Run one MWScript line on a ref of the current cell: the first of _qmrun.mjs viasFor (OT3-891:
 *  never a hidden marker, never a leveled spawn) the hook finds. It says
 *  "no ref of X" for one switched off for this character (or gone), and the next is asked at once. */
async function runVia(ctx, c, cells, line, not = null) {
  const here = await cellNow(c), vias = viasFor(here, cells, JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}'));
  if (!vias.length && !not) throw new Error(`no ref to run a script line on in "${here}" (no via in the plans, no content actor in the probe)`);
  c.qmNoRef ??= new Set();
  const open = vias.filter((v) => !c.qmNoRef.has(`${here}|${v}`) && !not?.includes(v));
  for (const via of open.length || not ? open : vias) {
    const said = () => c.logMatches(/mpTestRunScript: /).map((l) => l.toLowerCase()).filter((l) => l.includes(`: ${via} id=`) || l.includes(`no ref of ${via}`));
    const had = said().length;
    await c.cmd(`mwscript:${via}:${line}`);
    let got = [];
    for (const until = Date.now() + VIA_MS; Date.now() < until && !(got = said().slice(had)).length;) await ctx.sleep(100);
    if (!got.some((l) => l.includes(`no ref of ${via}`))) return via;
    c.qmNoRef.add(`${here}|${via}`);
    ctx.log(`  (${c.name}: no ref of ${via} in "${here}" for this character: the line goes to another)`);
  }
  if (not) return null; // the mover has another way
  return vias.at(-1);
}
const MOVE_MS = 10_000; // a move takes 3 s on the busy box
/** What the page says a character that does not move is doing: a window up, a conversation, its health. */
export const pageSays = async (c) => String(await c.eval('(() => { const s = window.omw.state; return "window " + (s.uiMode || "none") + ", conversation " + (s.dialogueLock || "none") + ", health " + (s.selfStats || "?") + ", restarting " + (s.serverRestarting || "no"); })()').catch((e) => `the page did not answer: ${e.message}`));
const HIDDEN_MS = 15_000;
const VIA_MS = 6_000; // the hook looks for 3 s before it says so (global.lua retry.again)

/** Stand at `pos` in cell `key`: a snap inside the same worldspace, else a script move. */
export async function goTo(ctx, c, cells, key, pos, side = 0) {
  const z = pos[2], [x, y] = besideSpot(key, pos, side);
  const here = await cellNow(c);
  const target = cells[key] ?? { name: key, interior: !OUTDOOR.test(key) };
  if (here === key || (OUTDOOR.test(key) && OUTDOOR.test(here))) {
    await c.cmd(`snapto:${x},${y},${z + 10}`);
    await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(key)}`, 60_000, `${c.name} snapped into ${key}`);
    await settle(ctx, c, PACE.snap);
    return 'snap';
  }
  const line = target.interior ? `Player->PositionCell ${x} ${y} ${z + 10} 0 ${JSON.stringify(target.name)}` : `Player->Position ${x} ${y} ${z + 10} 0`;
  // The line runs on something beside the character, and that can be switched off for them (co_9 20 stood
  // 90 s at the Raven Rock mine, whose door is not built yet). So: another ref after MOVE_MS without a move,
  // and when none is left, out through the nearest load door (door:enter asks no ref to be on) and on from there.
  const there = `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(key)}`, tried = [], said = [];
  const within = (expr, ms, what) => c.waitFor(expr, ms, what).then(() => true, () => false);
  for (let doors = 0; ;) {
    const via = await runVia(ctx, c, cells, line, tried), last = !via && doors > 0;
    if (via) tried.push(via);
    if (via && await within(there, MOVE_MS, `${c.name} moved to "${key}"`)) break;
    if (await cellNow(c) === key) break; // it was only slow
    said.push(`${via ? `${via} ran the line` : 'no ref took the line'} (${await pageSays(c)})`);
    if (last || tried.length > 4) {
      if (said.some((x) => x.includes('ran the line')) && await within(there, 3 * MOVE_MS, `${c.name} moved to "${key}"`)) break;
      throw new Error(`${c.name} could not be moved from "${here}" to "${key}": ${said.join('; ')} (${line}; console: ${c.logMatches(/mpTestRunScript|nearestContentRef|door:enter/).slice(-2).join(' | ')})`);
    }
    await clearWindows(ctx, c, `before the next way to "${key}"`);
    if (!via) {
      doors++;
      const from = await cellNow(c);
      await c.cmd('door:enter');
      await within(`String(window.omw.state.cell||"").toLowerCase() !== ${JSON.stringify(from)}`, MOVE_MS, `${c.name} left "${from}"`);
      ctx.log(`  (${c.name}: nothing in "${from}" takes the line: out through the nearest load door, now in "${await cellNow(c)}")`);
      if (await cellNow(c) !== key) tried.length = 0;
      else { await c.cmd(`snapto:${x},${y},${z + 10}`); break; }
    }
  }
  await settle(ctx, c, PACE.move); // the cell's actors arrive in the probe
  return 'move';
}

/** Meet one seam with its hook; returns its label for the row. `held.written`: whether the journal has the stage of a script or kill
 *  step, as an expression: then the victims still open are over, whoever struck them (the guards of bm_skaalattack 20). */
async function applySeam(ctx, c, cells, s, step, held = {}) {
  const label = JSON.stringify(s);
  let extra = ''; // what happened on the way (a death during the kill: OT3-889)
  const runLine = async (line) => runVia(ctx, c, cells, line);
  switch (s.k) {
    case 'journal': {
      // A journal never goes back: a stage this character is already past is met, and the line decides.
      const have = await stageOf(c, s.quest);
      if (have !== undefined && Number(have) > s.value) { extra = `; already at ${have}`; break; }
      await c.cmd(`quest:${s.quest}:${s.value}`);
      await c.waitFor(stageExpr(s.quest, s.value), 20_000, `${c.name}: seam ${label}`);
      break;
    }
    case 'global': await c.cmd(`gvar:${s.name}:${s.value}`); await ctx.sleep(PACE.global); break;
    case 'worn': { // the thing itself, put on by the inventory's own click: its script sets the value, and takes back one written from outside
      extra = await haveOne(ctx, c, s.id);
      const on = async () => (await wornNow(c)).map(lc).includes(s.id);
      if (!(await on())) await c.cmd(`use:${s.id}`);
      for (const until = Date.now() + 20_000; Date.now() < until && !(await on());) await ctx.sleep(PACE.poll);
      if (!(await on())) throw new Error(`timeout: ${c.name}: seam ${label}: it wears ${(await wornNow(c)).join(', ') || 'nothing'}`);
      if (s.drawn) { // and in the hand (colonyBaro): one order right after a cast can be lost
        const out = async () => String(await c.eval('window.omw.state.stance||""')) === 'weapon';
        for (const until = Date.now() + 15_000; Date.now() < until && !(await out());) { await c.cmd('stance:weapon'); await ctx.sleep(PACE.poll); }
        if (!(await out())) throw new Error(`timeout: ${c.name}: seam ${label}: ${s.id} was not drawn`);
      }
      if (!s.name) break;
      // Somebody's local (theranaSkirtScript: Therana.wearingClothes), or a global.
      const read = async () => (s.npc ? Number((await localsOf(c, s.npc, 10_000).catch(() => null))?.vars?.[s.name]) === 1 : !!(await c.eval(hasExpr('globalVars', s.name, 1))));
      let ok = false;
      for (const until = Date.now() + 15_000; !(ok = await read()) && Date.now() < until;) await ctx.sleep(PACE.poll);
      if (!ok) extra += `; WORN, but ${s.npc ? `${s.npc}'s ` : ''}${s.name} does not read 1 on this page: the script of ${s.id} did not run`;
      break;
    }
    case 'spell': // the speaker's script asks the character for it every frame (korstScript: "werewolf blood"), and sets a local written from outside back
      await runLine(`Player->AddSpell ${JSON.stringify(s.id)}`);
      await ctx.sleep(PACE.global);
      break;
    case 'led': { // their own script looks how near they stand to a placed thing (Aldam Berendus and the third torch)
      await goTo(ctx, c, cells, s.cell, s.pos);
      if (!(await c.waitFor(standing(s.npc), 5_000, `${s.npc} along`).then(() => true, () => false))) {
        await runVia(ctx, c, cells, fetchLine(s.npc, cells[s.cell] ?? { name: s.cell, interior: !OUTDOOR.test(s.cell) }, s.pos));
        extra += '; FETCHED: a follower stays behind our trip';
      }
      let got = null;
      for (const until = Date.now() + 2 * PACE.wait; Date.now() < until && got !== s.value; await ctx.sleep(PACE.poll)) got = Number((await localsOf(c, s.npc, 10_000).catch(() => null))?.vars?.[s.name]);
      if (got !== s.value) throw new Blocked(`${s.npc} was led to ${s.pos} in ${s.cell}, and their script says ${s.name} ${got}, not ${s.value}`);
      break;
    }
    case 'put': { // planted there by hand: the container opened, the things moved in, closed; its own script sees them
      for (const id of s.items) extra += await haveOne(ctx, c, id);
      await goTo(ctx, c, cells, s.cell, s.pos);
      await c.eval('window.omw.state.chestAdopted = window.omw.state.chestPut = ""; 1');
      if (s.lock) await c.cmd(`mwscript:${s.container}:Unlock`); // Jeanne's chest: a player picks it
      await c.cmd(`chest:adopt:${s.container}`);
      await c.waitFor('String(window.omw.state.chestAdopted||"") !== ""', 20_000, `${c.name}: seam ${label}: ${s.container} is here`);
      await c.cmd('chest:open');
      await ctx.sleep(PACE.global);
      for (const id of s.items) {
        await c.cmd(`chest:put:${id}`);
        await c.waitFor(`String(window.omw.state.chestPut||"").toLowerCase().indexOf(${JSON.stringify(`${id}=moved`)}) === 0`, 20_000, `${c.name}: seam ${label}: ${id} moved into ${s.container} (${await c.eval('String(window.omw.state.chestPut||"")')})`);
      }
      await clearWindows(ctx, c, `after ${s.container}`);
      await ctx.sleep(PACE.global); // some frames of the container's script
      extra += `; PUT ${s.items.join(', ')} into ${s.container} by chest:put:`;
      break;
    }
    case 'vampire': { // OT3-2378: the script the game itself ends the disease with (_vampclan.mjs turnInto)
      const script = `Vampire_${s.clan[0].toUpperCase()}${s.clan.slice(1)}_PC`;
      if (step?.cell && await cellNow(c) === step.cell) { // an earlier plan left it in the lair, among those who attack an outsider
        await goTo(ctx, c, cells, START.cell, START.pos);
        extra = `; out of "${step.cell}" first`;
      }
      await runLine(`StartScript ${script}`);
      const mark = ctx.serverLogSince?.(Number.MAX_SAFE_INTEGER).mark, known = () => /"event":"state\.vampire_changed"/.test(ctx.serverLogSince(mark).text);
      await c.waitFor(hasExpr('globalVars', 'pcvampire', 1), 20_000, `${c.name}: seam ${label}: ${script} made no vampire`);
      // Before anybody travels: a lair attacks whoever the server does not know as one of its clan.
      if (mark !== undefined) { for (const until = Date.now() + 10_000; Date.now() < until && !known();) await ctx.sleep(250); if (!known()) extra += '; the server logged no state.vampire_changed within 10 s'; }
      break;
    }
    case 'item': {
      // The server pays a victim's quest items itself (core/questloot.ts): what this step's own kill brought
      // counts, or a line that wants exactly one finds two (MS_Warlords 40: Soscean's sword).
      // `total`: somebody felled in an earlier step carried it, so the body may have paid it already.
      if (s.total) for (const until = Date.now() + Math.min(5_000, PACE.wait); (await countOf(c, s.id)) < s.total && Date.now() < until;) await ctx.sleep(PACE.poll);
      const now = await countOf(c, s.id), had = s.total ? s.total - s.n : Math.min(held[s.id] ?? now, now), n = had + s.n - now;
      if (n <= 0) { extra = '; the kill brought it'; break; }
      if (s.total) extra = '; the body had not paid it'; // a container or corpse the player would search
      if (n <= 3 && s.id !== 'gold_001') for (let i = 0; i < n; i++) await c.cmd(`give:${s.id}`);
      else await runLine(`Player->AddItem ${JSON.stringify(s.id)} ${n}`);
      for (const until = Date.now() + PACE.wait; Date.now() < until && (await countOf(c, s.id)) < had + s.n;) await ctx.sleep(PACE.poll);
      { const has = await countOf(c, s.id); if (has < had + s.n) throw new Error(`timeout: ${c.name}: seam ${label}: the pack holds ${has} of ${had + s.n} ${s.id}`); } // co_3a 20: no ref took AddItem, and the line for fewer answered
      break;
    }
    case 'faction':
      await c.cmd(`faction:${s.id}:${s.rank}`);
      for (const until = Date.now() + 20_000; Date.now() < until && !(Number(String((await factionOf(c, s.id)) ?? '0|').split('|')[0]) >= s.rank);) await ctx.sleep(PACE.poll);
      break;
    case 'skill': await c.cmd(`setskill:${s.id}:${Math.max(5, s.value)}`); break;
    case 'attribute': await runLine(`Player->${ATTR_CMD[s.id] ?? 'SetStrength'} ${Math.max(30, s.value)}`); break;
    case 'reputation': if (s.value > 0) await runLine(`Player->ModPCFacRep ${s.value} ${JSON.stringify(s.faction)}`); break;
    case 'pcreputation': await runLine(`Player->SetReputation ${s.value}`); break;
    case 'expel':
      await runLine(`Player->PCExpell ${JSON.stringify(s.faction)}`);
      for (const until = Date.now() + 20_000; Date.now() < until && !String((await factionOf(c, s.faction)) ?? '').endsWith('|true');) await ctx.sleep(PACE.poll);
      break;
    case 'disposition': await c.cmd(`mwscript:${s.npc ?? step.npc}:ModDisposition ${s.value}`); break;
    case 'local': {
      const who = s.npc ?? step.npc, reads = async () => Number((await localsOf(c, who, 10_000).catch(() => null))?.vars?.[s.name]);
      if (s.beat) { // fists until their own script says it is enough (Hroldar the Strange: 50 points of breath left)
        let blows = 0;
        for (; blows < 30 && await reads() !== s.value; blows++) { await c.cmd(`hitnfat:${who}:40`); await ctx.sleep(PACE.global); }
        const won = await reads() === s.value;
        extra += `; ${blows} blow(s) with the fist, and the script ${won ? 'set it' : 'did not: written by mvar:'}`;
        // Their script opens the talk itself with that blow; when it is this step's, playTalk hears it out (co_2 50: shut, it never came again).
        if (won) { if (!(step.forced && lc(step.npc) === lc(who))) await clearWindows(ctx, c, `after ${who} gave up`); break; }
      }
      await c.cmd(`mvar:${who}:${s.name}:${s.value}`);
      break;
    }
    case 'clothes': { // hh_crassius wants nothing on, Neminda's door costly clothes
      if (s.value > COSTLY.worth) break;
      if (s.value > 0) await c.cmd(`equip:${COSTLY.id}:${COSTLY.slot}`);
      else for (const id of await wornNow(c)) await runLine(`Player->RemoveItem ${JSON.stringify(id)} 1`);
      const done = async () => { const w = await wornNow(c); return s.value > 0 ? w.map(lc).includes(COSTLY.id) : w.length === 0; };
      for (const until = Date.now() + 20_000; Date.now() < until && !(await done());) await ctx.sleep(PACE.poll);
      if (!(await done())) throw new Error(`timeout: ${c.name}: seam ${label}: it wears ${(await wornNow(c)).join(', ') || 'nothing'}`);
      break;
    }
    case 'level': await c.cmd(`setlevel:${s.value}`); break;
    case 'health': { // the line counts the character's health in points: raised by legal steps, then set to just that
      await toughen(ctx, c, toughenSteps(await c.eval('String(window.omw.state.selfStats||"")'), { target: s.value }));
      await c.cmd(`sethpbase:${s.value}`);
      await c.cmd(`sethp:${s.value}`);
      const bars = async () => String(await c.eval('String(window.omw.state.selfStats||"")'));
      for (const until = Date.now() + 20_000; Date.now() < until && Number((await bars()).split('/')[0]) !== s.value;) await ctx.sleep(PACE.poll);
      extra += `; health ${await bars()}`;
      break;
    }
    case 'soul': { // Llunela Hleran's greeting counts the strong souls carried: the gems, not her local
      const gem = 'misc_soulgem_grand', had = await countOf(c, gem);
      for (let i = 0; i < s.n; i++) await runLine(`Player->AddSoulGem ${JSON.stringify(s.id)} ${JSON.stringify(gem)}`);
      for (const until = Date.now() + 20_000; Date.now() < until && (await countOf(c, gem)) < had + s.n;) await ctx.sleep(PACE.poll);
      break;
    }
    case 'talk': { // the line that brings a victim out (Athyn Sarethi's greeting: Arsyn Salas and Gragus Lleran)
      if (s.stands) await applySeam(ctx, c, cells, s.stands, step); // the line's own quest, just before it
      await goTo(ctx, c, cells, s.cell, s.pos);
      for (const x of await bringNpc(ctx, c, cells, s)) extra += `; ${x}`;
      if (s.topic) await teachTopic(c, s.topic);
      let r = await talkTo(ctx, c, s.npc, { side: 0 });
      if (s.topic) r = await pickTopic(c, s.topic, { allowFail: true });
      if (!answered(r, s.expectInfo)) throw new Blocked(`seam ${label}: answered by INFO ${r.info}`);
      await closeAll(c);
      if (s.leave) { // the script it starts waits for a new cell; the step's own trip leads back
        await c.cmd('door:enter');
        await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(s.cell)}`, 30_000, `${c.name}: seam ${label}: out of ${s.cell} through a door`);
        await ctx.sleep(PACE.global);
        extra += `; went out to ${await cellNow(c)} (the script it starts waits for a new cell)`;
      }
      break;
    }
    case 'hour': {
      // OT3-888: a local the speaker's script sets from GameHour (sleeperScript's sleeperOn): rest
      // this character's clock there, and the script writes the local the line wants.
      const hourOf = async () => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').gameHour);
      const h0 = await hourOf();
      const n = restHoursTo(h0, s.value);
      if (n > 0) await c.cmd(`rest:${n}`);
      for (const until = Date.now() + 30_000; Date.now() < until && !hourNear(await hourOf(), s.value);) await ctx.sleep(PACE.poll);
      const h1 = await hourOf();
      if (!hourNear(h1, s.value)) throw new Error(`timeout: ${c.name}: seam ${label}: GameHour ${h0} -> ${h1} after rest:${n}, not ${s.value}`);
      await ctx.sleep(1_500); // a frame of the speaker's script at the new hour
      break;
    }
    case 'dead': {
      // OT3-871: the 80f43aa0 runs killed nobody. killnpc ran 3 s after the cell change, before
      // the peer's actors were puppeted here ("no actor with record"), and deadOrGone passed on
      // "gone" (not in the probe): every Dead filter after it read 0 (25 of the 40 "answered by
      // INFO" blocks). Now the victim must be seen, and the seam holds only when this client's
      // own GetDeadCount (the killCountOf mirror) reaches the count the filter wants.
      // OT3-881: and the kill goes through the peer (killThroughHolder): killnpc killed only
      // this client's puppet, which the peer stood back up (12 blocks on 8f7a1778).
      const n = Math.max(1, Number(s.n ?? 1));
      // OT3-884: n bodies may stand in several cells (FG_RatHunt: one cave rat in Drarayne Thelas'
      // house, two in her storage); the 8f7a1778+2d2a7e16 runs killed the one and struck at nothing
      // ("mpTestHit: no victim"). Each cell is visited in turn and as many bodies as stand there
      // are killed, until the count is reached.
      let k = await deadCount(c, s.npc), byServer = false;
      const written = async () => !!held.written && !!(await c.eval(held.written).catch(() => false));
      const spots = killSpots(s), route = [...spots]; // a place where all of them lie dead for this character comes last (a friend's kill: fg_rathunt)
      for (const spot of route) {
        if (k >= n || await written()) break;
        // OT3-889: the cell's hostiles can kill the character mid-kill (Navil Ienith in Dren's villa,
        // b6_omanihort pair A: 12 blows from Seyda Neen, "no victim"): the spot is visited again, once.
        for (let again = 0; ; again++) {
          // OT3-892: deaths are counted BEFORE the trip. Rels Tenim (Shallit, fg_tenimbounty A) killed
          // the character between the standing wait and the first blow, and Zallay Subaddamael (his
          // yurt, a2_1_kurapli_zallay A) before the standing wait passed: the first struck 12 times
          // from Seyda Neen, the second waited 60 s there for him, and neither travelled again.
          const died0 = deathCount(ctx, c);
          try {
            if (spot.cell && spot.pos) await goTo(ctx, c, cells, spot.cell, spot.pos);
            // The blow that killed the character's last opponent may have landed before the character fell: the count
            // says so after the respawn, and the body lying here is their own kill, which never stands again
            // (ms_trerayna_bounty on fa9f1157: 456 s of waiting for "somebody else's" corpse, then blocked).
            if (again > 0 && ((k = await deadCount(c, s.npc)) >= n || await written())) break;
            // A victim only a line of the game brings (the pack rats Rerlas Mon sells): brought the same way.
            if (s.bring) for (let i = k; i < n; i++) await runLine(`PlaceAtPC ${JSON.stringify(s.npc)} 1 256 1`);
            // One the game hides from the start and no line of the plan's path brings (planner: `hidden`).
            // (A script the story just started may be bringing them: colonyAssassin takes some seconds for Capiton Popillius.)
            if (s.hidden) for (const until = Date.now() + HIDDEN_MS; Date.now() < until && !(await c.eval(standing(s.npc)));) await ctx.sleep(500);
            if (s.hidden && !(await c.eval(standing(s.npc)))) { await runLine(`${JSON.stringify(s.npc)}->Enable`); extra += '; ENABLED by mwscript: (hidden from the start of the game)'; }
            if (!spot.later && route.indexOf(spot) < route.length - 1) {
              for (const until = Date.now() + 10 * PACE.global; Date.now() < until && !(await c.eval(standing(s.npc)));) await ctx.sleep(PACE.poll);
              if (!(await c.eval(standing(s.npc))) && await c.eval(lyingDead(s.npc))) { route.push({ ...spot, later: true }); extra += `; PASSED BY ${spot.cell}: dead there already`; break; }
            }
            // The probe keeps one row per record (the holder's first body), so only a cell's first kill
            // waits for a standing one; mpTestHit itself picks the nearest living body each time.
            // OT3-933: a body another character killed lies dead until the 2 h shared reset.
            const missed = async () => { const m = credits(ctx, c, s.npc); if (m > k) { k = m; byServer = true; } return k >= n; };
            if (k === 0 && await c.eval(lyingDead(s.npc)) && !(await c.eval(standing(s.npc))) && await missed()) break; // fell with another within one write of the mirror
            await c.waitFor(held.written ? `(${standing(s.npc)}) || (${held.written})` : standing(s.npc), 60_000, `${c.name}: seam ${label}: ${s.npc} seen standing in ${spot.cell ?? 'this cell'}`).catch(async (e) => {
              if ((k = await deadCount(c, s.npc)) >= n || await missed()) return; // somebody else killed the rest, and it counted for this character
              const r = await awaitSharedReset(ctx, c, cells, s.npc, k + 1, spot);
              if (!r) throw e;
              if (!r.stood) throw new Blocked(`seam ${label}: ${r.note}`);
              extra += `; ${r.note}`;
            });
            for (let here = 0; here < spot.count && k < n && !(await written()); here++, k++) await killThroughHolder(ctx, c, s.npc, k + 1, `seam ${label}`, died0, held.written);
            break;
          } catch (e) {
            if (!(e.died || diedSince(died0, deathCount(ctx, c))) || again >= 1) throw e;
            extra += `; DIED during the kill (respawned in "${await cellNow(c)}"): travelled again`;
            await ctx.sleep(8_000); // the respawn teleport lands first
            // OT3-909: the cell's defenders strike harder than a level-1 maximum (Galos Farethi's
            // katana in Dren's villa): the second try fights toughened, raised where the respawn stands.
            const tough = toughenSteps(String(await c.eval('window.omw.state.selfStats||""')), { keepAlive: KEEPALIVE });
            if (tough > 0) extra += `; TOUGHENED to max ${await toughen(ctx, c, tough)} before the second try`;
            k = await deadCount(c, s.npc);
          }
        }
        k = await deadCount(c, s.npc);
        if (byServer) k = Math.max(k, credits(ctx, c, s.npc));
      }
      const over = k < n && await written();
      if (over) extra += `; STAGE ${step.stage} WRITTEN: ${credits(ctx, c, s.npc)} of ${n} ${s.npc} credited by the server, ${await deadCount(c, s.npc)} by the page's mirror; nobody else is looked for`;
      else if (k < n) throw new Error(`timeout: ${c.name}: seam ${label}: GetDeadCount ${s.npc} reached ${k} of ${n} after ${spots.length} spot(s)`);
      // The page counts a death it saw before the server has said so, and takes the server's count when it comes:
      // the count must still stand a moment later (fg_corprusstalker 90: Berwen greeted with it and then had no line).
      if (byServer && !over) extra += `; CREDITED BY THE SERVER: ${k} of ${n} ${s.npc}, which the page's mirror missed`;
      for (const until = Date.now() + PACE.holds; Date.now() < until && !over && !byServer;) {
        await ctx.sleep(PACE.poll / 4);
        const now = await deadCount(c, s.npc);
        if (now >= n) continue;
        extra += `; the count of ${s.npc} FELL BACK from ${n} to ${now} after the kill`;
        for (const back = Date.now() + PACE.holds * 2; Date.now() < back && (await deadCount(c, s.npc)) < n;) await ctx.sleep(PACE.poll / 4);
        // One death counted twice (ms_badpets 150: six pack rats counted, five dead): the one that still stands is struck too.
        for (let k2 = await deadCount(c, s.npc); k2 < n && await c.eval(standing(s.npc)); k2 = await deadCount(c, s.npc)) { await killThroughHolder(ctx, c, s.npc, k2 + 1, `seam ${label}`); extra += ', one more was killed'; }
        if ((await deadCount(c, s.npc)) < n) throw new Error(`timeout: ${c.name}: seam ${label}: GetDeadCount ${s.npc} fell back from ${n} to ${now} and stayed there`);
        break;
      }
      if (s.counts) { // what the victims' own script adds up for this character (trollsdead 8): never written by a hook
        const reads = async () => (s.counts.npc ? Number((await localsOf(c, s.counts.npc, 10_000).catch(() => null))?.vars?.[s.counts.name]) >= s.counts.value : !!(await c.eval(hasExpr('globalVars', s.counts.name, s.counts.value))));
        let ok = false;
        for (const until = Date.now() + PACE.wait; !(ok = await reads()) && Date.now() < until;) await ctx.sleep(PACE.poll);
        extra += ok ? `; ${s.counts.name} reads ${s.counts.value} by their script` : `; COUNTED WRONG: ${s.counts.name} does not read ${s.counts.value} on this page after the last death`;
      }
      break;
    }
    default: break; // unsupported: logged, the step decides
  }
  await ctx.sleep(PACE.seam);
  return s.k === 'unsupported' ? `UNSUPPORTED ${s.what}` : label + extra;
}

/** OT3-881: kill one more body of `rec` the way a player does, through the sim peer that owns it
 *  (hitn: blows relayed to the holder, _qmrun.mjs killHit), until this character's GetDeadCount
 *  (the killCountOf mirror of the server's WorldKillCount) reaches `want`. Throws with what the
 *  client and the server said when it does not within 30 s. */
async function killThroughHolder(ctx, c, rec, want, label, died0 = deathCount(ctx, c), written = '') {
  const until = Date.now() + 30_000;
  let hitAt = 0, hits = 0;
  for (;;) {
    const act = afterHit({ tally: await deadCount(c, rec), want, sinceHitMs: Date.now() - hitAt });
    if (act === 'done' || (written && await c.eval(written).catch(() => false))) return hits;
    // OT3-889: a character the cell's hostiles killed strikes from where the respawn put it ("no
    // victim" for 30 s): said at once, and the caller travels again. OT3-892: before the first blow
    // too, from the caller's count taken before its trip (fg_tenimbounty A: 12 blows from Seyda Neen).
    if (act === 'hit' && diedSince(died0, deathCount(ctx, c))) {
      throw Object.assign(new Error(`${c.name}: ${label}: the character died after ${hits} blow(s) at ${rec} (player.death; respawned in "${await cellNow(c)}")`), { died: true });
    }
    if (Date.now() > until) {
      const said = c.logMatches(/mpTestHit|combat:/).slice(-3).join(' | ');
      const srv = (ctx.serverLogTail ? ctx.serverLogTail(4000) : '').split('\n').filter((l) => /combat\.(drop|held)|CombatHit|world\.kill|ActorDeath/.test(l)).slice(-3).join(' | ');
      throw new Error(`timeout: ${c.name}: ${label}: no GetDeadCount ${rec} of ${want} after ${hits} blow(s) through the holder (killCountOf ${await c.eval('window.omw.state.killCountOf||"(unset)"')}; probe row ${JSON.stringify(JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[rec] ?? null)}; client: ${said || '-'}; server: ${srv || '-'})`);
    }
    if (act === 'hit') { await c.cmd(killHit(rec)); hitAt = Date.now(); hits++; }
    await ctx.sleep(500);
  }
}

/** A living actor of that record in this client's probe. */
const standing = (rec) => `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];return !!r&&r.dead!==true;})()`;
const lyingDead = (rec) => `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];return !!r&&r.dead===true;})()`;
/** This client's GetDeadCount for the record, as actors.lua mirrors it (killCountOf "<rec>=<n>"). */
async function deadCount(c, rec) {
  const m = /^(.*)=(\d+)$/.exec(String(await c.eval(`(window.__qmKills||{})[${JSON.stringify(lc(rec))}]||window.omw.state.killCountOf||""`)));
  return m && lc(m[1]) === lc(rec) ? Number(m[2]) : 0;
}
/** From here on the page keeps the last count of EVERY record, not only of the last that died (_qmrun.mjs severalKinds). */
const COUNT_ALL = `(function(){if(window.__qmKills)return 1;var all=window.__qmKills={},s=window.omw.state,v=s.killCountOf;
var put=function(x){v=x;var m=/^(.*)=(\\d+)$/.exec(String(x||""));if(m)all[m[1].toLowerCase()]=String(x);};put(v);
Object.defineProperty(s,"killCountOf",{configurable:true,enumerable:true,get:function(){return v;},set:put});return 1;})()`;

/** The worth of the clothes for a line that asks for costly ones (PcClothingModifier): the ring alone is 240. */
const COSTLY = { id: 'exquisite_ring_01', slot: 12, worth: 240 };
const wornNow = async (c) => String(await c.eval('window.omw.state.equippedIds||""')).split(',').map((x) => x.trim()).filter(Boolean);
/** How often a line behind a roll of Random100 is asked for. The rarest a plan asks for has 9 chances in 100
 *  (hospitality_papers, 61 to 69): 25 askings missed it one time in ten. */
export const ROLLS = 75;
/** True when the wanted line answered, or one that writes the same stage (bm_morale 55: the guards'
 *  thanks for a second bottle). */
const heard = (r, step) => [step.expectInfo, ...(step.sameInfo ?? [])].some((id) => answered(r, id));
/** ... and what to say when it was another line than the plan's. */
const otherLine = (r, step) => (answered(r, step.expectInfo) ? [] : [`OTHER LINE, same result: INFO ${r.info} answered for ${step.expectInfo}`]);
const answered = (r, want) => [String(r.info), ...((r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info)))].includes(String(want));

/** One of `id` in the pack; what to say about it. */
async function haveOne(ctx, c, id) {
  if (await countOf(c, id) > 0) return '';
  await c.cmd(`give:${id}`);
  for (const until = Date.now() + 20_000; Date.now() < until && (await countOf(c, id)) < 1;) await ctx.sleep(PACE.poll);
  return '; given';
}
/** True on the page once a script's stage is there, or a later one of the same plan (_qmrun.mjs stagesReached). */
const reachedExpr = (plan, step) => stagesReached(plan, step).map((n) => stageExpr(questOf(plan), n)).join(' || ');
/** Wait for what a step must leave behind. */
function doneExpr(plan, step) {
  if (step.expectRank) return `(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f){if(k.toLowerCase()===${JSON.stringify(plan.faction)})return Number(String(f[k]).split("|")[0])>=${Number(step.expectRank)};}return false;})()`;
  if (step.expectReadmit) return `(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f){if(k.toLowerCase()===${JSON.stringify(plan.faction)})return String(f[k]).split("|")[2]==="false";}return false;})()`;
  if (step.oneOf) return `(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j){if(k.toLowerCase()===${JSON.stringify(String(questOf(plan)).toLowerCase())})return ${JSON.stringify(step.oneOf)}.indexOf(Number(j[k]))>=0||Number(j[k])>${Math.max(...step.oneOf)};}return false;})()`; // both dead: 85 is not 80 or 90
  return `(${stageExpr(questOf(plan), step.stage)}||(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j){if(k.toLowerCase()===${JSON.stringify(String(questOf(plan)).toLowerCase())})return Number(j[k])>${Number(step.stage)};}return false;})())`;
}

/** A speaker or victim the probe does not list once we stand at its spot (OT3-872,
 *  _qmrun.mjs unseenAction): enable it when a line of the data Enables it (the plan's
 *  `enableable`; the Cavern of the Incarnate's ghosts, which only the Moon-and-Star's pickup
 *  enables), say so when it is disabled here for this character, and fetch it to the plan's spot
 *  when it is enabled but elsewhere (a line moved it: Caius's "orders" sends Mehra Milo to the
 *  holding cells; a follower the cell round trip left behind). Each is a seam on the row.
 *  Returns the seam labels; throws Blocked when nothing brought it. */
async function bringNpc(ctx, c, cells, step) {
  const seams = [];
  const tried = [];
  const seenExpr = `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(step.npc)}]`;
  for (;;) {
    const seen = await c.waitFor(seenExpr, tried.length ? 10_000 : 30_000, `${c.name} sees ${step.npc}`).then(() => true, () => false);
    const off = JSON.parse(String(await c.eval('window.omw.state.actorProbeOff||"{}"')) || '{}');
    const row = seen ? await probeRow(c, step.npc) : null;
    const dead = !!row && row.dead === true && !(Number(row.n) > 1);
    const act = unseenAction({ seen, dead, disabled: !!off[step.npc] && !(step.follows && !tried.includes('fetch')), enableable: !!step.enableable, tried });
    if (act === 'ok') return seams;
    // OT3-889: Sondaale of Shimmerene, the escort, killed by Telasero's dreamers (pair B: "no-npc").
    if (act === 'dead') {
      // OT3-933: another character's shared kill (pair B one step behind A: fg_vas's Daris Adram)
      // stands again after the 2 h reset; this character's own death of it (a `dead` fact) does not.
      const r = tried.includes('reset') ? null : await awaitSharedReset(ctx, c, cells, step.npc, 1, { cell: step.cell, pos: step.pos });
      if (r?.stood) { tried.push('reset'); seams.push(r.note); continue; }
      throw new Blocked(r ? r.note : `${step.npc} lies dead in ${await cellNow(c)} (hp ${row.hp}): killed there before this step, by no seam of the plan`);
    }
    tried.push(act);
    if (act === 'enable') {
      await runVia(ctx, c, cells, `${JSON.stringify(step.npc)}->Enable`);
      seams.push(`ENABLE ${step.npc} by mwscript: (not seen; a script or line enables it)`);
    } else if (act === 'fetch') {
      const target = cells[step.cell] ?? { name: step.cell, interior: !OUTDOOR.test(step.cell) };
      const line = fetchLine(step.npc, target, step.pos);
      await runVia(ctx, c, cells, line);
      seams.push(`FETCH ${step.npc} to ${step.cell} by mwscript: (enabled but not here: moved by a line or a script, or a follower left elsewhere)`);
    } else if (act === 'disabled') {
      throw new Blocked(`${step.npc} is disabled in ${step.cell} for this character (actorProbeOff)${tried.includes('enable') ? ', also after an Enable: their own script hides them again' : ' and no line or script the plan knows of enables them'}`);
    } else {
      throw new Blocked(`${step.npc} not seen in ${step.cell} (${tried.join(', ')} tried; console: ${c.logMatches(/mpTestRunScript/).slice(-2).join(' | ')})`);
    }
    await ctx.sleep(2_000);
  }
}

/** One step for one character. Resolves { seams: [...] } or throws Blocked.
 *  OT3-889: a death since the last step (a cell's hostiles: Telasero's dreamers after fg_telasero
 *  70, the antechamber's witches after b2_ahemmusasafe 20) is a seam, and the step waits for the
 *  respawn to land before it travels, from where it put the character; a block in a step the
 *  character died in says so first (_qmrun.mjs diedNote). The count is per character (c.qmDeaths). */
export class Blocked extends Error {}
export async function playStep(ctx, c, cells, plan, step, side) {
  const now = deathCount(ctx, c);
  const before = c.qmDeaths ?? now;
  const pre = [];
  if (now > before) {
    await ctx.sleep(8_000); // the respawn teleport lands first
    pre.push(`DIED (player.death x${now - before} since the last step: respawned in "${await cellNow(c)}"; this step travels from there)`);
  }
  c.qmDeaths = now;
  const stopKeepAlive = KEEPALIVE ? keepAlive(ctx, c) : async () => '';
  try {
    const got = await playStepHere(ctx, c, cells, plan, step, side);
    await noteFollowers(c, plan, step);
    const kept = await stopKeepAlive();
    return { seams: [...pre, ...got.seams, ...(kept ? [kept] : [])] };
  } catch (e) {
    const kept = await stopKeepAlive();
    const note = diedNote(deathCount(ctx, c) - before, await cellNow(c).catch(() => '?'));
    if (note || kept) e.message = note + (kept ? `[${kept}] ` : '') + e.message;
    const at = await stageOf(c, questOf(plan)).catch(() => undefined); // where it really stands, so that nobody has to guess
    e.message = noteInWhy(e.message, `; the journal of ${questOf(plan)} stands at ${at ?? 'nothing'}`);
    throw e;
  } finally {
    c.qmDeaths = deathCount(ctx, c);
  }
}

/** OT3-892: keep the character alive while a step plays. A fresh level-1 character (about 40
 *  health) dies in the lairs the plans send it to (Rels Tenim, Fight 90, level 19; Zallay
 *  Subaddamael's two-hander; Telasero's dreamers), which is the game, not the product. Every
 *  second the client's own mirror (selfStats "cur/max") is read, and a living character below its
 *  maximum is set back to it with sethp: (the restoration the server budgets, 4x the maximum per
 *  10 s). The returned stop() resolves the step's KEPT ALIVE seam ('' when nothing fell), with the
 *  lowest health seen, so a blow that should not have come stays on the row. */
function keepAlive(ctx, c) {
  const st = { on: true, refills: 0, low: Infinity, max: 0 };
  let wake = () => {}; // stop() ends the second's sleep: up to a second of every step was spent waiting for it
  const run = (async () => {
    while (st.on) {
      try {
        const stats = String(await c.eval('window.omw.state.selfStats||""'));
        const m = /^(-?[\d.]+)\/(-?[\d.]+)$/.exec(stats);
        if (m) { st.low = Math.min(st.low, Number(m[1])); st.max = Math.max(st.max, Number(m[2])); }
        const hp = keepAliveHp(stats);
        if (hp !== null) { await c.cmd(`sethp:${hp}`, 10_000); st.refills++; }
      } catch { /* a closed page or a loading screen: the next second tries again */ }
      if (st.on) await Promise.race([ctx.sleep(1_000), new Promise((r) => { wake = r; })]);
    }
  })();
  return async () => { st.on = false; wake(); await run; return keptAliveNote(st); };
}
/** Are the script classes on in this run (HARNESS_SCRIPT_CLASSES)? */
const classesOn = (env) => /^(1|true|on|yes)$/i.test(env.HARNESS_SCRIPT_CLASSES ?? '');
/** The victims of a step that rise again (the spriggans of Raven Rock: deathvar 3 each). A body whose script does
 *  not raise it (the script classes are off) is said so, and the step goes on to its hook. */
async function fellAll(ctx, c, cells, step) {
  const said = [];
  for (const v of step.falls) {
    let k = 0;
    for (let again = 0; ; again++) { // the others they fight beside can kill the character: once more, toughened, as at every other kill (OT3-889, 909)
      const died0 = deathCount(ctx, c);
      try {
        await goTo(ctx, c, cells, v.cell, v.pos);
        for (; k < v.n; k++) {
          const up = await c.waitFor(standing(v.npc), k ? PACE.rise : 60_000, `${c.name}: ${v.npc} standing for death ${k + 1}`).then(() => true, () => false);
          if (!up && diedSince(died0, deathCount(ctx, c))) throw Object.assign(new Error(`${c.name}: ${step.script}: the character died before ${v.npc} was seen`), { died: true });
          if (!up) break;
          await killThroughHolder(ctx, c, v.npc, (await deadCount(c, v.npc)) + 1, `${step.script}: ${v.npc}, death ${k + 1}`, died0);
          await ctx.sleep(PACE.global);
        }
        break;
      } catch (e) {
        if (again >= 2 || !(e.died || diedSince(died0, deathCount(ctx, c)))) throw e;
        await ctx.sleep(8_000); // the respawn teleport lands first
        said.push(`DIED at ${v.npc}, death ${k + 1} (player.death; respawned in "${await cellNow(c)}"): travelled again`);
        const tough = toughenSteps(String(await c.eval('window.omw.state.selfStats||""')), { keepAlive: KEEPALIVE });
        if (tough > 0) said.push(`TOUGHENED to max ${await toughen(ctx, c, tough)} before the next try at ${v.npc}`);
      }
    }
    said.push(k === v.n ? `KILLED ${v.npc} ${k} times` : `KILLED ${v.npc} ${k} of ${v.n} times: it did not stand up again`);
  }
  return said;
}
/** OT3-2308: the character goes where the script runs on them, activates the thing or fights its owner, and the
 *  script writes the stage. Whatever goes wrong here is said, and the step goes on to its hook as before. */
async function reachScript(ctx, c, cells, step, done) {
  const r = step.reach, said = [`WENT to ${r.npc} for ${step.script}`];
  try {
    await goTo(ctx, c, cells, r.cell, r.pos);
    if (r.strike) {
      const up = await c.waitFor(standing(r.npc), 60_000, `${c.name}: ${r.npc} standing for ${step.script}`).then(() => true, () => false);
      if (!up) said.push('nobody standing there');
      else if (r.strike.dead) said.push(`KILLED by ${await killThroughHolder(ctx, c, r.npc, (await deadCount(c, r.npc)) + 1, `${step.script}: ${r.npc}`)} blow(s)`);
      else { // down to the points its script asks, never past them: a blow is a little less than what is left there
        const blow = r.strike.fatigue ? `hitnfat:${r.npc}:400` : `hitn:${r.npc}:${Math.max(1, Math.floor(r.strike.below * 0.9))}`;
        let hits = 0;
        for (const until = Date.now() + 60_000; Date.now() < until && !(await done()); hits++) { await c.cmd(blow); await ctx.sleep(PACE.poll * 2); }
        said.push(`${hits} blow(s) of ${blow.slice(blow.lastIndexOf(':') + 1)}${r.strike.fatigue ? ' to the breath' : ''}`);
      }
    } else if (r.touch && !(await done())) {
      await c.cmd(`activate:${r.npc}`);
      said.push('activated it');
      await ctx.sleep(PACE.global);
    } else if (r.cast && !(await done())) { // their script looks for the spell on them (edras_oril: invisible)
      await c.waitFor(standing(r.npc), 60_000, `${c.name}: ${r.npc} standing for ${step.script}`);
      await c.cmd(`castspellat:${r.cast}:${r.npc}`);
      said.push(`${r.cast} put on them by castspellat:`);
    }
    for (const until = Date.now() + 8_000; Date.now() < until && !(await done());) await ctx.sleep(PACE.poll);
    if (r.touch || r.strike || r.cast) await clearWindows(ctx, c, `after ${r.npc}`);
    if (r.takes) said.push(await haveOne(ctx, c, r.npc) ? 'it did not come into the pack: given' : 'it is in the pack');
  } catch (e) {
    said.push(`stopped: ${String(e.message).slice(0, 160)}`);
  }
  return `${said.join(', ')}${await done() ? `: it wrote ${(step.oneOf ?? [step.stage]).join(' or ')}` : ''}`;
}
/** Has a speaker who fights (Fight >= 80) begun this step's talk by their own script? Dagoth Gares speaks to whoever comes near, and whoever
 *  leaves that window is attacked, in the original too: a player goes on talking (a2_2_6thhouse 49, both friends, 24 December). */
async function theirsAndHostile(c, step) {
  if (step.act !== 'talk') return false;
  if (!adoptOpenTalk({ mode: await c.eval('window.omw.state.uiMode||"none"'), lock: await lockNow(c), npc: step.npc, firstTalk: true })) return false;
  return Number((await probeRow(c, step.npc).catch(() => null))?.fight) >= 80;
}
async function playStepHere(ctx, c, cells, plan, step, side) {
  const seams = [];
  const fail = (why) => { throw new Blocked(why); };
  if (plan.needs && !c.can?.includes(plan.needs)) fail(`not played here: the plan needs a ${plan.needs}, for which the browser has no command (the model plays it: questmodel.ts)`);
  if (severalKinds(step)) await c.eval(COUNT_ALL).catch(() => {}); // a kill step, or a script that waits for them (bm_skaalattack 20)
  // A window the last step left up (a ForceGreeting on arrival, a conversation open across the
  // dead seam's trip: 80f43aa0's "window-open:Dialogue") goes before anything moves (OT3-872).
  // Not the one the speaker of this very step has begun by script, when closing it means a fight (theirsAndHostile).
  if (await theirsAndHostile(c, step)) ctx.log(`  (${c.name}: ${step.npc} has begun the talk of this step already: it goes on)`);
  else await clearWindows(ctx, c, 'from the last step');
  // An earlier step's line set a later stage as well (OT3-865: b5_sarethihort 5 read 10): this
  // stage was passed through, not missed.
  const at = await stageOf(c, questOf(plan));
  if (stepPassed(at, step)) { ctx.log(`  (${c.name}: ${plan.id} already at ${at}: step ${step.act} ${step.stage} passed)`); return { seams }; }
  if (step.act === 'hook') {
    seams.push(`HOOK stage ${step.stage} (${step.why})`);
    await c.cmd(`quest:${questOf(plan)}:${step.stage}`);
    await c.waitFor(reachedExpr(plan, step), 20_000, `${c.name}: hook ${plan.id} ${step.stage}`);
    return { seams };
  }
  if (step.act === 'script') {
    const done = () => c.eval(reachedExpr(plan, step)); // one death, two ends (co_9a); or the script has already gone on (bm_beasts 40, 50)
    for (const s of step.seams ?? []) seams.push(await applySeam(ctx, c, cells, s, step, { written: reachedExpr(plan, step) })); // whom the thing works for (the scroll: a werewolf)
    // An item's own script writes it: the item is carried, and used or put on when the script asks for that.
    if (step.item) {
      const how = await haveOne(ctx, c, step.item);
      await ctx.sleep(PACE.global); // some frames of its script in the pack
      if (step.use && !(await done())) await c.cmd(`use:${step.item}`);
      seams.push(`${step.use ? 'USED' : 'CARRIED'} ${step.item}${how}: ${step.script} runs on it`);
    }
    if (step.reach && !(await done())) seams.push(await reachScript(ctx, c, cells, step, done));
    // Everybody whose third death it waits for: each is killed, and killed again when their script has raised them.
    if (step.falls) seams.push(...await fellAll(ctx, c, cells, step));
    // It counts the days itself (the stronghold is built in six): they pass by rest, and the script is seen to run.
    const dayNow = async () => { const t = JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}'); return `${t.month}/${t.day}`; };
    let rested = 0;
    for (; step.days && rested < step.days + 2 && !(await done()); rested++) {
      const day = await dayNow();
      await c.cmd('rest:24');
      for (const until = Date.now() + 30_000; Date.now() < until && await dayNow() === day;) await ctx.sleep(250);
      for (const until = Date.now() + 3_000; Date.now() < until && !(await done());) await ctx.sleep(PACE.poll); // some frames of the script on the new day
    }
    if (rested) seams.push(`RESTED ${rested} day${rested > 1 ? 's' : ''} by rest:24 for ${step.script}${await done() ? `, which wrote ${step.stage}` : ''}`);
    for (const until = Date.now() + 8_000; Date.now() < until && !(await done());) await ctx.sleep(PACE.poll);
    if (!(await done())) {
      await changeCellAndBack(ctx, c, { settleMs: 2_000 }).catch((e) => ctx.log(`  (${c.name}: no cell change for ${step.script}: ${e.message})`));
      for (const until = Date.now() + 8_000; Date.now() < until && !(await done());) await ctx.sleep(PACE.poll);
    }
    if (step.item) await clearWindows(ctx, c, `after ${step.item}`); // a book or a scroll opened itself
    if (step.use && !(await done())) throw new Blocked(`${step.script} did not write ${step.stage} though ${step.item} was used (journal ${await stageOf(c, questOf(plan))}): no hook stands in for that`);
    // Before the hook, which would set back a character that has gone another way.
    const now = await stageOf(c, questOf(plan)), came = stageCame(now, plan, step);
    if (came === 'other') fail(`${step.script} went another way: the journal stands at ${now}, a stage this plan does not play, not at ${step.stage}`);
    if (came === 'past') seams.push(`STAGE ${step.stage}: ${step.script} had already gone on to ${now}`);
    else if (!(await done())) {
      // All dead by the server's word, and the script has written nothing: that is to be looked at, not set by a hook.
      if (seams.some((x) => x.includes('; CREDITED BY THE SERVER: '))) fail(`${step.script} did not write ${step.stage} (journal ${now ?? 'nothing'}) though the server credited every victim to this character: no hook stands in for that`);
      // With script classes on her script raises her (finding 184): who never stood, or stayed down too soon, is the game's fault or the
      // trial's, and a hook would call the row passed (co_10 in a party on 24 December: 0 of 3 for all four, "seams").
      const down = seams.filter((x) => /^KILLED .* \d+ of \d+ times: it did not stand up again$/.test(x));
      if (down.length && classesOn(process.env)) fail(`${step.script} did not write ${step.stage} (journal ${now ?? 'nothing'}): ${down.join('; ')}: no hook stands in for that with script classes on`);
      seams.push(`SCRIPT ${step.script} did not set ${step.stage}: set by quest:`);
      await c.cmd(`quest:${questOf(plan)}:${step.stage}`);
      await c.waitFor(reachedExpr(plan, step), 20_000, `${c.name}: hook ${plan.id} ${step.stage}`);
      // What the script would have set with it (Stronghold 1 brings Bugdul gro-Kharbush).
      for (const x of step.also ?? []) { await c.cmd(`gvar:${x.name}:${x.value}`); seams.push(`${x.name} = ${x.value} by gvar:, as ${step.script} sets with it`); }
      if (step.also?.length) await ctx.sleep(PACE.global);
    }
    return { seams };
  }
  // Somebody who follows the character is with them, or where they were last together: not at home (Botrir at
  // 50, whose place there this character's story has emptied).
  const planned = step;
  if (step.follows && !step.seams?.some((s) => s.k === 'led' && s.npc === step.npc)) step = { ...step, ...await whereWith(c, step) };
  if (step.act === 'kill') {
    // OT3-892: the victim or its cell's hostiles can kill the character on the way in or before the
    // first blow (the dead seam's Rels Tenim and Zallay, 2771453d pair A): deaths are counted before
    // the trip, and after one the kill step travels again from the respawn, once.
    // One death with two endings (the Morag Tong contracts: bill_mt_writoran writes 80 when the
    // killing was seen and 90 when not): the plan lists both, the character can only have one.
    const other = plan.steps.slice(0, plan.steps.indexOf(planned)).find((x) => x.act === 'kill' && x.npc === step.npc && x.script === step.script);
    if (other && Number(await stageOf(c, questOf(plan))) >= other.stage) { // (killCountOf names only the last record killed)
      seams.push(`OTHER ENDING of the death of ${step.npc}: ${step.script} wrote ${await stageOf(c, questOf(plan))}, not ${step.stage}`);
      return { seams };
    }
    const todo = new Set(seamOrder(step.seams)); // what the death's script asks besides the death: once, whatever tries it takes
    for (let again = 0; ; again++) {
      const died0 = deathCount(ctx, c);
      try {
        await killStep(ctx, c, cells, step, side, seams, died0, todo, reachedExpr(plan, step));
        break;
      } catch (e) {
        // Others fight there too (the plaza guards): the script counted the last death while we looked for one more to kill.
        if (await c.eval(reachedExpr(plan, step)).catch(() => false)) { seams.push(`STAGE ${step.stage} written by ${step.script} while the runner looked for one more ${step.npc} (${String(e.message).slice(0, 120)})`); break; }
        if (again >= 1 || !(e.died || diedSince(died0, deathCount(ctx, c)))) {
          if (e instanceof Blocked) throw e;
          fail(`${step.npc} did not die: ${e.message}`);
        }
        await ctx.sleep(8_000); // the respawn teleport lands first
        seams.push(`DIED at the kill of ${step.npc} (player.death; respawned in "${await cellNow(c)}"): travelled again`);
        // OT3-909: the kill step's second try fights toughened too, as the dead seam's does.
        const tough = toughenSteps(String(await c.eval('window.omw.state.selfStats||""')), { keepAlive: KEEPALIVE });
        if (tough > 0) seams.push(`TOUGHENED to max ${await toughen(ctx, c, tough)} before the second try at ${step.npc}`);
      }
    }
    // The stage or a later one (OT3-884): ulyneFollow's ForceGreeting plays Ulyne's greeting at once
    // and its line writes FG_Vas 80 over the 70 before we look (the 8f7a1778+2d2a7e16 runs read 80).
    // OT3-910: a block says what the follower's script saw (followNow), not only the journal.
    const seen = await afterDeath(ctx, c, plan, step, seams);
    if (seen) fail(`the death of ${step.npc} did not set ${step.stage} (${step.script}; journal ${await stageOf(c, questOf(plan))}${seen}${step.follower ? `; follower ${step.follower}: ${followerNote(await followerLocals(c, step.follower))}` : ''})`);
    return { seams };
  }
  return playTalk(ctx, c, cells, plan, step, side, seams);
}

/** Where a follower is: beside us now, else where this character last had them near, else the plan's place. */
async function whereWith(c, step) {
  const here = async () => { const p = JSON.parse(String(await c.eval('window.omw.state.pose||"null"'))); return p && [p.x, p.y, p.z].map(Math.round); };
  if (await c.waitFor(standing(step.npc), 5_000, `${step.npc} beside us`).then(() => true, () => false)) { const row = await probeRow(c, step.npc); return { cell: await cellNow(c), pos: row ? [row.x, row.y, row.z].map(Math.round) : await here() }; }
  return c.qmWith?.get(step.npc) ?? {};
}
/** Whom the speaker's own script wants near before they let anybody talk (spuriousScript: Saenus Lusius within
 *  512). Our trip is a teleport and leaves a follower behind; in the game they walk in together. The distance
 *  is then the real one, and the calm the script's own. */
async function companion(ctx, c, cells, step) {
  if (await c.waitFor(standing(step.beside), 5_000, `${step.beside} beside us`).then(() => true, () => false)) return [`BESIDE ${step.beside} came along to ${step.cell}`];
  await runVia(ctx, c, cells, fetchLine(step.beside, cells[step.cell] ?? { name: step.cell, interior: !OUTDOOR.test(step.cell) }, step.pos));
  await c.waitFor(standing(step.beside), 20_000, `${step.beside} here`).catch(() => { throw new Blocked(`${step.beside}, who follows the character, is not seen in ${step.cell} after the fetch`); });
  return [`FETCH follower ${step.beside} to ${step.cell} by mwscript: (${step.npc} is calm only with them within ${step.within})`];
}
/** What the page shows of the two from the moment we go there: how far apart, and his Fight. Each change once, with its second. Whether his
 *  script was late because the companion's copy was, or did not speak beside them, is read from this. Ends with the returned function. */
function besideTrace(ctx, c, step) {
  const t0 = Date.now(), said = [];
  let on = true, last = '';
  const run = (async () => {
    while (on) {
      const [me, them] = [await probeRow(c, step.npc).catch(() => null), await probeRow(c, step.beside).catch(() => null)];
      const u = me && them ? Math.hypot(me.x - them.x, me.y - them.y, me.z - them.z) : null;
      const now = `${step.beside} ${u === null ? (them ? 'here' : 'not here') : u <= step.within ? 'near' : 'far'}, Fight ${me?.fight ?? '?'}`;
      if (now !== last && said.length < 12) { last = now; said.push(`+${((Date.now() - t0) / 1000).toFixed(1)} s ${now}${u === null ? '' : ` (${Math.round(u)} u)`}`); }
      if (on) await ctx.sleep(200);
    }
  })();
  return async () => { on = false; await run; return `SEEN beside ${step.npc}: ${said.join('; ')}`; };
}
/** ... and the speaker calmed by it, or what is wrong: with the companion that near it is no fault of the plan. */
async function calmed(ctx, c, step, struckDown = () => false) {
  let me = null, them = null;
  const near = () => (me && them ? Math.round(Math.hypot(me.x - them.x, me.y - them.y, me.z - them.z)) : null);
  for (const until = Date.now() + PACE.wait; Date.now() < until; await ctx.sleep(500)) {
    if (struckDown()) throw new Blocked(`${step.npc} struck the character down before they were calm`);
    me = await probeRow(c, step.npc).catch(() => null); them = await probeRow(c, step.beside).catch(() => null);
    if (me && Number(me.fight) < 80) return `CALM ${step.npc}: Fight ${me.fight}, ${step.beside} ${near() ?? '?'} u away`;
  }
  const own = await followerLocals(c, step.npc).catch(() => null); // has his script said it (doOnce)?
  throw new Blocked(`STILL HOSTILE: ${step.npc} has Fight ${me?.fight ?? '?'} with ${step.beside} ${near() ?? '?'} u away${near() !== null && near() <= step.within ? `, within the ${step.within} their script asks: a defect of the game` : `, and their script asks for ${step.within}`}; their locals ${JSON.stringify(own)}`);
}
/** Remember who of the plan's later steps follows us from here. */
async function noteFollowers(c, plan, step) {
  for (const npc of new Set(plan.steps.slice(plan.steps.indexOf(step) + 1).filter((x) => x.follows).map((x) => x.npc))) {
    const row = await probeRow(c, npc).catch(() => null);
    if (row && !row.dead) (c.qmWith ??= new Map()).set(npc, { cell: await cellNow(c), pos: [row.x, row.y, row.z].map(Math.round) });
  }
}

/** A kill step's trip and blows (OT3-892: split out so a death travels again). Throws Blocked, or
 *  killThroughHolder's error ({ died: true } when the character died). */
async function killStep(ctx, c, cells, step, side, seams, died0, todo = new Set(), written = '') {
  const apply = async (...when) => { for (const s of [...todo]) if (when.includes(killSeamWhen(s, step.seams))) { seams.push(await applySeam(ctx, c, cells, s, step, { written })); todo.delete(s); } };
  const fail = (why) => { throw new Blocked(why); };
  // OT3-910: a follower still beside us (solo: the recruit's cell) is left only once it follows:
  // a hostile there pulls it into a fight, and the package our puppet holds when we leave is the
  // one the stage's script reads in the victim's cell. The keep-alive runs through the wait.
  if (step.follower && await c.eval(standing(step.follower))) {
    const l = await followerWait(ctx, c, step.follower, 30_000);
    if (!followerReady(l)) seams.push(`FOLLOWER ${step.follower} not following before the trip (${followerNote(l)} after 30 s)`);
  }
  await apply('before');
  await apply('trip');
  if (seams.some((x) => x.includes(`; STAGE ${step.stage} WRITTEN: `))) return; // the guards had the last one too
  await goTo(ctx, c, cells, step.cell, step.pos, side);
  await apply('here');
  // Laid dead there by a line's script (SadriThief: Tadera Andules, SetHealth 0): the body is found, not made.
  if (step.laid) {
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(step.npc)}]`, 30_000, `${step.npc} lies in ${step.cell}`).catch(() => fail(`${step.npc}, laid dead by a script, is not seen in ${step.cell}`));
    if ((await probeRow(c, step.npc))?.dead === true) { seams.push(`FOUND ${step.npc} dead in ${step.cell}, as the script laid them`); await lookAt(ctx, c, step.npc); return; }
    seams.push(`${step.npc} STANDS in ${step.cell} though a script laid them dead (SetHealth 0)`);
  }
  seams.push(...await bringNpc(ctx, c, cells, step));
  await apply('speaker');
  // A death that counts only for somebody who has been led (rabinna_death: hasfollowed): it follows first.
  if (step.led) {
    const led = async (ms) => { for (const until = Date.now() + ms; ;) { const l = await localsOf(c, step.npc, 10_000).catch(() => null); if (Number(l?.vars?.[step.led]) >= 1) return true; if (Date.now() >= until) return false; await ctx.sleep(1_000); } };
    if (!(await led(3_000))) {
      await c.cmd(`mwscript:${step.npc}:AiFollow Player 0 0 0 0 0 0 0 0 0`);
      seams.push(`FOLLOW ${step.npc} ordered again by mwscript: (${step.script} counts its death only once it has followed: ${step.led})`);
      if (!(await led(20_000))) seams.push(`FOLLOW ${step.npc}: ${step.led} still not set on this client after a new AiFollow`); // the stage says whether the peer saw it
    }
  }
  // OT3-871: what the stage's script tests besides the death. A GetPCCell: the player must stand
  // there (bolvynScript writes B5_VenimHort 50 only in the Arena Pit, RedoranMurdered elsewhere).
  if (step.pcCell && !(await cellNow(c)).startsWith(step.pcCell)) fail(`the stage needs the player in "${step.pcCell}" at ${step.npc}'s death (${step.script}); we stand in "${await cellNow(c)}"`);
  // A follower (ulyneFollow writes FG_Vas 70 only while Ulyne Henim follows): our travel is a
  // teleport she cannot follow, so she is fetched beside us before the kill (a seam).
  if (step.follower) {
    await runVia(ctx, c, cells, fetchLine(step.follower, cells[step.cell] ?? { name: step.cell, interior: !OUTDOOR.test(step.cell) }, step.pos));
    seams.push(`FETCH follower ${step.follower} to ${step.cell} by mwscript: (the stage needs it following)`);
    await c.waitFor(standing(step.follower), 30_000, `${c.name}: follower ${step.follower} here`).catch(() => fail(`follower ${step.follower} not seen in ${step.cell} after the fetch`));
    // OT3-910: and it must FOLLOW on this client, or the death is spent on a script that takes its
    // else branch. Not following: the follow is ordered again the way Ulyne's line ordered it (her
    // INFO's AiFollow Player, run as a dialogue result: the client's follow claim to the holder).
    let l = await followerWait(ctx, c, step.follower, 10_000);
    if (!followerReady(l)) {
      await c.cmd(`mwscript:${step.follower}:AiFollow Player 0 0 0 0 0 0 0 0 0`);
      seams.push(`FOLLOW ${step.follower} ordered again by mwscript: (${followerNote(l)} after the fetch; ${step.script} needs it following)`);
      l = await followerWait(ctx, c, step.follower, 20_000);
      if (!followerReady(l)) fail(`follower ${step.follower} does not follow on this client after the fetch and a new AiFollow (${followerNote(l)}): ${step.script} would not see ${step.npc}'s death`);
    }
  }
  // OT3-881: through the peer that owns the body (killnpc killed only our puppet: the peer never
  // saw the death, so bolvynScript's OnDeath and ulyneFollow's GetDeadCount never ran there).
  // A greeting that opened by itself on the way (Falco's, whenever the character is far) stops every script that asks for MenuMode.
  await clearWindows(ctx, c, `before the blow at ${step.npc}`);
  // Their script asks for the means, not for a blow (Carnius' arrows: poisoned and blind), and lets them die itself.
  if (step.means) {
    const had = await deadCount(c, step.npc), gone = async () => (await deadCount(c, step.npc)) > had || (await probeRow(c, step.npc))?.dead === true;
    for (let again = 0; again < 2 && !(await gone()); again++) {
      for (const spell of step.means) { await c.cmd(`castspellat:${spell}:${step.npc}`); await ctx.sleep(PACE.global); }
      for (const until = Date.now() + 15_000; Date.now() < until && !(await gone());) await ctx.sleep(PACE.poll);
    }
    seams.push(`CAST ${step.means.join(' and ')} at ${step.npc} by castspellat: (${step.script} asks for both), ${await gone() ? 'who fell' : 'who STANDS'}`);
    return;
  }
  if (!seams.includes(`KILL ${step.npc} by hitn: through the holder`)) seams.push(`KILL ${step.npc} by hitn: through the holder`);
  await killThroughHolder(ctx, c, step.npc, (await deadCount(c, step.npc)) + 1, `kill ${step.npc}`, died0, written);
  // Whom the victim's own script calls in (Navil Ienith, once hit: Ranes, a copy of this character's own):
  // the last of the two deaths writes the stage.
  if (step.then) {
    await c.waitFor(standing(step.then), 30_000, `${step.then} called in`).catch(() => fail(`${step.script} called no ${step.then} in (PlaceAtPC) that this page shows`));
    const row = await probeRow(c, step.then);
    await killThroughHolder(ctx, c, step.then, (await deadCount(c, step.then)) + 1, `kill ${step.then}`, deathCount(ctx, c));
    seams.push(`KILL ${step.then} by hitn: too, called in by ${step.script} (body ${row?.id ?? '?'}, GetDeadCount ${await deadCount(c, step.then)})`);
  }
  // SadriTadera writes MS_Thief 60 when the body is looked at.
  if (step.activate) await lookAt(ctx, c, step.npc);
}
const lookAt = async (ctx, c, npc) => { await ctx.sleep(1_000); await c.cmd(`activate:${npc}`); await ctx.sleep(1_500); await closeAll(c).catch(() => {}); };

/** OT3-910: the follower's local script on this client (lscript:), or null when the hook did not
 *  answer. */
const followerLocals = (c, rec) => localsOf(c, rec, 10_000).catch(() => null);
/** OT3-910: wait up to `ms` for the follower's script to see a Follow package; the last answer. */
async function followerWait(ctx, c, rec, ms) {
  let l = null;
  for (const until = Date.now() + ms; ;) {
    l = await followerLocals(c, rec);
    if (followerReady(l) || Date.now() >= until) return l;
    await ctx.sleep(2_000);
  }
}

/** A talk step (OT3-892: split out of playStepHere with the kill step). */
async function playTalk(ctx, c, cells, plan, step0, side, seams) {
  const fail = (why) => { throw new Blocked(why); };
  let step = step0;
  // talk. The seams that travel (a `dead` seam walks to its victim) first, then the speaker's
  // cell, then the rest: the 349d6da7 run talked in the victim's cell ("not seen", OT3-865).
  const ordered = seamOrder(step.seams);
  const trips = ordered.filter((s) => seamWhen(s) === 'trip');
  // OT3-935: a first conversation that can open on its own as we come near (a Hello line's
  // ForceGreeting) lists only the topics known when it opens: teach the plan's topic before the trip.
  const taughtEarly = teachBeforeTrip(step)
    ? await teachIfUnknown(ctx, c, step, seams, `before the trip to ${step.npc} (${step.helloGreets ? `its Hello line ${step.helloGreets} ForceGreets as we come near` : 'firstTalk'})`)
    : false;
  const deaths = () => deathCount(ctx, c);
  let died = deaths();
  let arrived = died; // OT3-911: the deaths counted when the character last stood by the speaker
  const held = {}; // the step's items before its kills
  if (trips.length) for (const s of ordered) if (s.k === 'item' && s.id !== 'gold_001') held[s.id] = await countOf(c, s.id);
  for (const s of trips) seams.push(await applySeam(ctx, c, cells, s, step));
  if (step.noBounty) { // the line is for somebody with no price on their head
    await c.cmd('bounty:0');
    seams.push('BOUNTY of these deaths taken off by bounty: as if paid');
  }
  if (step.bounty) { // ... or for somebody who has one (town_balmora 30)
    await c.cmd(`bounty:${step.bounty}`);
    seams.push(`BOUNTY ${step.bounty} set by bounty:`);
  }
  // What can decide who stands where comes before anybody is looked for (_qmrun.mjs seamWhen).
  const after = ordered.slice(trips.length);
  for (const s of after) if (seamWhen(s) === 'before') seams.push(await applySeam(ctx, c, cells, s, step, held));
  let inCell = after.filter((s) => seamWhen(s) === 'here');
  // A speaker a script puts at one of several places (CO_9: Carnius Magius waits in one of three): each
  // is looked at until he stands there; when he is at none, the last one's bringNpc says so or fetches him.
  for (const spot of step.spots ?? []) {
    step = { ...step0, cell: spot.cell, pos: spot.pos };
    await goTo(ctx, c, cells, step.cell, step.pos, side);
    if (await c.waitFor(standing(step.npc), 15_000, `${step.npc} at ${step.cell}`).then(() => true, () => false)) break;
  }
  // OT3-871: a seam ON the speaker (ModDisposition, a local) runs on the nearest ref of its record,
  // so the speaker is brought here first (bringNpc: seen, enabled or fetched): 3 s after the cell
  // change it was not yet puppeted, and Enar Releth's +80 and Nar gro-Shagramph's +60 went nowhere.
  // OT3-884: a seam's victim can kill the character (Dagoth Hlevul, a1_sleepers_neldris): the
  // server respawns it elsewhere, and the trip on from a cell it no longer stands in goes nowhere.
  // A death since the seams is logged and the trip made again, from where the respawn put it.
  // He strikes until his script sees the companion, and one blow is more than a level 1 character has (bm_smugglers 90, three times in four).
  // The half minute it takes also gives the page time to place the companion; without it we jumped twice within a second, as no player does.
  if (step.beside) {
    const tough = toughenSteps(String(await c.eval('window.omw.state.selfStats||""')), { keepAlive: KEEPALIVE });
    if (tough > 0) seams.push(`TOUGHENED to max ${await toughen(ctx, c, tough)} before going to ${step.npc}`);
  }
  for (let tries = 0; ; tries++) {
    let brought = null, err = null;
    const seen = step.beside ? besideTrace(ctx, c, step) : null;
    try {
      // They walk in together: whoever comes in alone is struck down in two seconds (Gualtierus Spurius and a level 1 character).
      // After a death the first look is without that fetch: a player walks back in, and whoever followed them is still there or is not.
      if (step.beside && !tries && await cellNow(c) !== step.cell) await runVia(ctx, c, cells, fetchLine(step.beside, cells[step.cell] ?? { name: step.cell, interior: !OUTDOOR.test(step.cell) }, step.pos)).catch(() => {});
      const begun = !step.beside && await theirsAndHostile(c, step); // they stand before each other
      if (!begun) await goTo(ctx, c, cells, step.cell, step.pos, side);
      if (step.beside) seams.push(...await companion(ctx, c, cells, step));
      for (; inCell.length; inCell = inCell.slice(1)) seams.push(await applySeam(ctx, c, cells, inCell[0], step, held));
      brought = begun ? [] : await bringNpc(ctx, c, cells, step);
      // Inside the tries: one blow of his can kill before he is calm, and the judging then went on from the respawn (bm_smugglers 90).
      if (step.beside) brought = [...brought, await calmed(ctx, c, step, () => deaths() > died)];
    } catch (e) { err = e; }
    if (seen) seams.push(await seen());
    const now = deaths();
    if (now > died && tries < 2) {
      seams.push(`DIED (player.death x${now - died} since the seams: respawned; travelled to ${step.cell} again)`);
      died = now;
      await ctx.sleep(8_000); // the respawn teleport lands first
      continue;
    }
    if (err) { if (seen) err.message += ` [${seams.at(-1)}]`; throw err; }
    seams.push(...brought);
    arrived = now;
    break;
  }
  const there = arrived; // the deaths from here on are the talk's
  const enough = () => notTalkable(there, deathCount(ctx, c));
  const giveUp = async () => { if (enough()) throw new Blocked(notTalkableNote(step.npc, deathCount(ctx, c) - there, (await probeRow(c, step.npc).catch(() => null))?.fight)); };
  for (const s of after) if (seamWhen(s) === 'speaker') seams.push(await applySeam(ctx, c, cells, s, step, held));
  // Only when this character's own journal stands at just this stage: a window alone, or a later stage (his death), is no talk heard.
  if (step.forced && after.some((s) => s.beat)) {
    const heardOut = async () => stageCame(await stageOf(c, questOf(plan)), plan, step) === 'here';
    for (const until = Date.now() + PACE.forced; Date.now() < until && !(await heardOut());) await ctx.sleep(PACE.poll);
    if (await heardOut()) { await goodbye(c).catch(() => closeAll(c)); seams.push(`HEARD the talk ${step.npc} began when beaten: the journal stands at ${step.stage}`); return { seams }; }
  }
  // OT3-936: an escort is kept alive as the character is: the cell's hostiles die first.
  if (clearsFor(step, KEEPALIVE)) { const cleared = await clearAround(ctx, c, plan, step); if (cleared) seams.push(cleared); }
  // OT3-911: back to the speaker after a death or a move since the arrival (solo a1_sleepers_neldris
  // on f8a771dc: Hlevul's kill logged its player.death only after the trip on to Neldris, and the
  // respawn put the character in Seyda Neen during the journal seam), once per talk.
  let backed = false;
  const travelBack = async (reason, what) => {
    backed = true;
    await closeAll(c).catch(() => {});
    // The death log lags the death (state.death_unconfirmed, the 5 s resend): wait for it, so the
    // seam names a death rather than a move, and for the respawn teleport to land after it.
    for (const until = Date.now() + DEATH_LOG_MS; reason !== 'lost' && Date.now() < until && !(deathCount(ctx, c) > arrived);) await ctx.sleep(1_000);
    const n = deathCount(ctx, c) - arrived;
    if (n > 0) await ctx.sleep(8_000);
    const cause = n > 0 ? `player.death x${n} since the arrival` : reason === 'lost' ? `no living ${step.npc} found` : 'no death logged';
    seams.push(`BACK to ${step.npc} (${what}; ${cause}; stood in "${await cellNow(c)}"): travelled to ${step.cell} again`);
    try {
      await goTo(ctx, c, cells, step.cell, step.pos, side);
      seams.push(...await bringNpc(ctx, c, cells, step));
    } catch (e) {
      // pair fg_telasero 75: Sondaale lies dead after the dreamers' fight; say it with the cause.
      e.message = `back to ${step.npc} (${what}; ${cause}): ${e.message}`;
      throw e;
    }
    arrived = deathCount(ctx, c);
  };
  if (awayFrom(await cellNow(c), step.cell)) await travelBack('away', 'away from the speaker before the talk');
  // OT3-898: a death DURING the conversation (solo b2_ahemmusasafe 30 on 358f964e: Ald Daedroth's
  // antechamber took the character from 1/35 to 0 between the greeting and choice 2, the respawn
  // closed the window, and the step blocked as "choice 2: no-dialogue") is the lair, not the plan:
  // the talk is made again from the respawn, twice at most, unless the stage was set before it died.
  let r;
  for (let life = 0; ; life++) {
    const dLife = deathCount(ctx, c);
    try {
      r = await converseUntil(ctx, c, cells, plan, step, side, seams, taughtEarly, enough);
      if (r === null) return { seams }; // the speaker's own ForceGreeting played the step
      break;
    } catch (e) {
      if (!(e instanceof Blocked)) throw e;
      if (!stepPassed(await stageOf(c, questOf(plan)), step)) await giveUp();
      if (!talkAgainAfterDeath(life, dLife, deathCount(ctx, c))) {
        const why = backToSpeaker({ retried: backed, arrived, now: deathCount(ctx, c), cell: await cellNow(c), stepCell: step.cell, why: e.message });
        if (!why) throw e;
        if (stepPassed(await stageOf(c, questOf(plan)), step)) { await closeAll(c).catch(() => {}); return { seams }; }
        await travelBack(why, `the talk failed, "${e.message.slice(0, 120)}"`);
        continue;
      }
      await closeAll(c).catch(() => {});
      await ctx.sleep(8_000); // the respawn teleport lands first
      if (stepPassed(await stageOf(c, questOf(plan)), step)) {
        seams.push(`DIED (player.death after ${plan.id} read ${step.stage}, in the conversation with ${step.npc}: respawned in "${await cellNow(c)}")`);
        return { seams };
      }
      seams.push(`DIED (player.death in the conversation with ${step.npc}, "${e.message.slice(0, 120)}": respawned in "${await cellNow(c)}"; travelled to ${step.cell} and talked again)`);
      await goTo(ctx, c, cells, step.cell, step.pos, side);
      seams.push(...await bringNpc(ctx, c, cells, step));
      arrived = deathCount(ctx, c);
    }
  }
  const ok = await c.waitFor(doneExpr(plan, step), STAGE_MS, 'done').then(() => true, () => false);
  // Nobody leaves an open menu in this game: what the plan does not answer later is declined now, or it
  // would open every later talk with this speaker.
  if (r.inChoice && step.leave !== undefined) await choose(c, step.leave, { allowFail: true });
  await goodbye(c).catch(() => closeAll(c));
  if (!ok) fail(step.stage !== undefined ? `INFO ${r.info} answered but the journal reads ${await stageOf(c, questOf(plan))}, not ${step.stage}` : `the ${plan.kind} did not take: factions ${JSON.stringify(await factionOf(c, plan.faction))}`);
  return { seams };
}

/** OT3-936: kill the living hostiles (Fight >= 80) this client's probe lists around an escort,
 *  through the holder (killThroughHolder: hitn: blows, the kill seams' way), nearest to it first,
 *  CLEAR_MAX at most; never an actor the plan needs. Resolves the CLEARED seam ('' when none stood).
 *  A kill that fails is named on the seam, not a block: the talk decides; a death is the step's. */
async function clearAround(ctx, c, plan, step) {
  const keep = [...planActors(plan)];
  const killed = [], failed = [], tried = [];
  for (let n = 0; n < CLEAR_MAX; n++) {
    const probe = JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');
    const [rec] = hostilesAround(probe, { escort: step.npc, keep, tried });
    if (!rec) break;
    ctx.log(`  (${c.name}: ${rec} (Fight ${probe[rec].fight}) stands near the escort ${step.npc}: killed through the holder first)`);
    const died0 = deathCount(ctx, c);
    try {
      await killThroughHolder(ctx, c, rec, (await deadCount(c, rec)) + 1, `clear ${rec} around ${step.npc}`, died0);
      killed.push(rec);
    } catch (e) {
      tried.push(rec);
      failed.push(`${rec} (${e.message.slice(0, 140)})`);
      if (e.died) break; // the step's death handling travels again
    }
    await ctx.sleep(1_000); // the probe row of the next body
  }
  return clearedNote({ escort: step.npc, cell: await cellNow(c), killed, failed });
}

const lockNow = async (c) => { try { return JSON.parse(String(await c.eval('window.omw.state.dialogueLock||"null"'))); } catch { return null; } };

/** Teach a talk step's topic when this character does not know it yet (OT3-888); `when` goes on
 *  the seam. Resolves true when it taught it. */
async function teachIfUnknown(ctx, c, step, seams, when) {
  await c.cmd('topics');
  await ctx.sleep(500);
  if (String(await c.eval('window.omw.state.topics||""')).toLowerCase().split(',').includes(step.topic)) return false;
  await teachTopic(c, step.topic);
  seams.push(`TOPIC "${step.topic}" taught with topic: ${when}`);
  return true;
}

/** The conversation, held again while a roll of Random100 gives the word to another line (`again`:
 *  Main rolls it every frame, "little advice" has a dozen lines on it): a player asks again too. */
async function converseUntil(ctx, c, cells, plan, step, side, seams, taughtEarly, enough) {
  for (let n = 1; ; n++) {
    try {
      const r = await converse(ctx, c, cells, plan, step, side, seams, taughtEarly, enough);
      if (n > 1) ctx.log(`  (${c.name}: ${step.npc} gave the line at the ${n}th asking: it hangs on Random100)`);
      return r;
    } catch (e) {
      if (!step.again || !e.otherLine) throw e;
      if (n >= ROLLS) { e.message += ` (asked ${n} times)`; throw e; }
      await goodbye(c).catch(() => closeAll(c));
      await ctx.sleep(300); // a few frames of Main
    }
  }
}

/** One conversation of a talk step (OT3-898: split out so a death in it talks again): the talk,
 *  the topic and the choices. Resolves the last report, or null when the speaker's own
 *  ForceGreeting already played the step (OT3-888). Throws Blocked. */
async function converse(ctx, c, cells, plan, step, side, seams, taughtEarly = false, enough = () => false) {
  const fail = (why) => { throw new Blocked(why); };
  // OT3-888: a topic only the first conversation can ask (`firstTalk`: the Grand Inquisitor's later
  // greetings are SetFight 100 and Goodbye) is taught BEFORE it when not known, never after.
  // OT3-935: playTalk taught it before the trip already (taughtEarly); a teach here, with the
  // speaker's window already open, comes too late for that window's list, and the block says so.
  let taughtBefore = !!taughtEarly;
  let lateTeach = false;
  if (!taughtBefore && step.topic && step.firstTalk) {
    const open = adoptOpenTalk({ mode: await c.eval('window.omw.state.uiMode||"none"'), lock: await lockNow(c), npc: step.npc, firstTalk: true });
    taughtBefore = await teachIfUnknown(ctx, c, step, seams, 'before the first conversation (firstTalk)');
    lateTeach = open && taughtBefore;
  }
  // A line asked in the talk of the one before it (`before`): what either needs is taught first, since a
  // new talk would begin with another greeting.
  for (const x of step.before ? [...step.before, step] : []) if (x.topic) await teachIfUnknown(ctx, c, { ...step, topic: x.topic }, seams, 'before a talk of several questions');
  let r;
  // OT3-889: a death at the talk (A in Ald Daedroth's antechamber: the window opened and a dead
  // player's client tore it down, "closed-again") travels again, twice at most; a speaker drawn on
  // another floor than its placed spot (the peer's Blatta Hateria in the harbour under her deck:
  // the warp beside her fell to the seabed) is fetched back to that spot, once.
  for (let again = 0, fetched = false, asked = false; ; again++) {
    const d0 = deathCount(ctx, c);
    try { r = await talkTo(ctx, c, step.npc, { side, firstTalk: !!step.firstTalk || await theirsAndHostile(c, step), helloGreets: step.helloGreets, stop: enough }); break; } catch (e) {
      if (enough()) throw new Blocked(notTalkableNote(step.npc, 'several', (await probeRow(c, step.npc).catch(() => null))?.fight)); // playTalk says how many
      if (again < 2 && deathCount(ctx, c) > d0) {
        await ctx.sleep(8_000); // the respawn teleport lands first
        seams.push(`DIED (player.death at the talk to ${step.npc}: respawned in "${await cellNow(c)}"; travelled to ${step.cell} again)`);
        await goTo(ctx, c, cells, step.cell, step.pos, side);
        seams.push(...await bringNpc(ctx, c, cells, step));
        continue;
      }
      // Refused because the server did not have them out yet for this character (Dralora Favelnim, switched on a
      // second and a half before the click, co_7 30): a player clicks again.
      const lock = await lockNow(c);
      if (!asked && lock?.granted === false && ['absent_in_phase', 'busy_combat'].includes(lock.reason)) { // or the fight had ended a moment before (co_2 50)
        asked = true;
        await ctx.sleep(3_000);
        await clearWindows(ctx, c, `before the second click on ${step.npc}`);
        seams.push(`CLICKED ${step.npc} A SECOND TIME after 3 s: the first click was refused (${lock.reason})`);
        continue;
      }
      const row = await probeRow(c, step.npc);
      if (!fetched && /could not get within/.test(e.message) && offSpot(row, step.pos)) {
        fetched = true;
        const target = cells[step.cell] ?? { name: step.cell, interior: !OUTDOOR.test(step.cell) };
        await runVia(ctx, c, cells, fetchLine(step.npc, target, step.pos));
        seams.push(`FETCH ${step.npc} back to its spot by mwscript: (drawn at z ${Math.round(row.z)}${Number.isFinite(row.hz) ? `, its holder's at z ${Math.round(row.hz)}` : ''}, placed at ${Math.round(step.pos[2])}: another floor)`);
        await ctx.sleep(3_000);
        continue;
      }
      fail(`talk to ${step.npc}: ${e.message.slice(0, 200)}; ${await talkFacts(c, step.npc)}`);
    }
  }
  const greet = r; // what the conversation opened with (its greeting INFO, or adopted)
  // OT3-891: the greeting is the first response that is not a voice bark (2771453d named an Attack
  // voice line, said after the greeting, as the Grand Inquisitor's greeting).
  const greetSaid = () => ` (greeting INFO ${greetingInfo(greet) || '?'}${greet?.adopted ? ', a conversation it opened itself' : ''}${greet?.goodbye ? ', Goodbye only' : ''}${taughtBefore ? '; topic taught before the talk' : ''}${lateTeach ? ', after its window had opened: its list was built without it' : ''})`;
  // A character with a past may be liked less than the line asks: the plan was worked out for a new one, and its own
  // disposition seams were set before. A player would win them over.
  for (let tries = 0, was = r.disposition; tries < 3; tries++) {
    // (a greeting that has answered may have cooled the speaker itself: Divayth Fyr, a2_3_corpruskiller 30, -40)
    const up = !step.topic && heard(r, step) ? 0 : moodMissing(step, r.disposition);
    if (!up) { if (tries) seams.push(`LIKING: ${step.npc} at ${was}, the line asks for ${step.mood}: raised by ModDisposition`); break; }
    await c.cmd(`mwscript:${step.npc}:ModDisposition ${up}`);
    await ctx.sleep(300);
    if (step.topic) { const d = await dispositionOf(c, step.npc).catch(() => undefined); r = { ...r, disposition: d }; } // the topics are asked in this very talk
    else { // the greeting itself hangs on it
      await goodbye(c).catch(() => closeAll(c));
      try { r = await talkTo(ctx, c, step.npc, { side }); } catch (e) { fail(`talk to ${step.npc} again: ${e.message.slice(0, 200)}`); }
    }
  }
  // Finding 436: a menu this character left without an answer opens again in place of the greeting. When
  // it is one of this step's own, the talk goes on from there: a topic cannot be asked over it.
  const asks = [...(step.before ?? []), step];
  let from = { ask: -1, choice: -1 };
  if (r.inChoice) asks.forEach((x, ask) => [x.expectInfo, ...(x.choices ?? []).map((ch) => ch.expectInfo)].forEach((id, k) => { if ((k > 0 || asks[0].topic) && answered(r, id)) from = { ask, choice: k }; }));
  const isPast = (ask, choice = 0) => ask < from.ask || (ask === from.ask && choice <= from.choice);
  if (from.ask >= 0) ctx.log(`  (${c.name}: ${step.npc} asks again what was left unanswered (INFO ${r.info}): the talk goes on from there)`);
  for (const [ask, x] of (step.before ?? []).entries()) {
    if (x.topic && !isPast(ask)) {
      r = await pickTopic(c, x.topic, { allowFail: true });
      if (!r.ok) fail(`topic "${x.topic}" (stage ${x.stage}, in the same talk): ${r.result}${greetSaid()}`);
    }
    if (!isPast(ask) && !heard(r, x)) fail(`${x.topic ? `"${x.topic}"` : 'the greeting'} (stage ${x.stage}, in the same talk) was answered by INFO ${r.info}, the plan wants ${x.expectInfo}`);
    for (const [k, ch] of (x.choices ?? []).entries()) {
      if (isPast(ask, k + 1)) continue;
      r = await choose(c, ch.n, { allowFail: true });
      if (!r.ok || !heard(r, ch)) fail(`choice ${ch.n} (stage ${x.stage}, in the same talk): ${r.ok ? `answered by INFO ${r.info}, the plan wants ${ch.expectInfo}` : r.result}`);
    }
  }
  const mine = asks.length - 1;
  if (step.before && !isPast(mine) && step.topic && !(r.topics ?? []).includes(step.topic)) fail(`${step.npc} does not offer "${step.topic}" in the talk of stage ${step.before.at(-1).stage} (offered ${JSON.stringify(r.topics)})${greetSaid()}`);
  if (step.topic && !isPast(mine)) {
    if (!(r.topics ?? []).includes(step.topic)) {
      if (unofferedTopic(step, taughtBefore || !!greet?.adopted) === 'fail') fail(`${step.npc} does not offer "${step.topic}" in the first conversation even taught before it (offered ${JSON.stringify(r.topics)})${greetSaid()}`);
      await goodbye(c).catch(() => closeAll(c));
      await teachTopic(c, step.topic);
      seams.push(`TOPIC "${step.topic}" taught with topic:`);
      try { r = await talkTo(ctx, c, step.npc, { side }); } catch (e) { fail(`talk to ${step.npc} again: ${e.message.slice(0, 200)}`); }
      if (!(r.topics ?? []).includes(step.topic)) {
        // Which greeting answered says why (an empty list: a greeting that ends the talk, a
        // refusal; 80f43aa0: Berwen, "offered []").
        fail(`${step.npc} does not offer "${step.topic}" even once taught (offered ${JSON.stringify(r.topics)}${r.inChoice ? ', it waits for an answer first' : ''}; greeting INFO ${r.info || '?'}${r.goodbye ? ', Goodbye only' : ''}${r.adopted ? ', a conversation it opened itself' : ''}; disposition ${r.disposition ?? '?'})`);
      }
    }
    r = await pickTopic(c, step.topic, { allowFail: true });
    if (!r.ok) fail(`topic "${step.topic}": ${r.result}${greetSaid()}`);
  }
  // OT3-883: the disposition the filter read goes with the reason (a disposition seam that did
  // not hold was told apart from a planner miss only by rerunning).
  const disp = (x) => (x?.disposition === undefined ? '' : ` (disposition ${x.disposition})`);
  if (!isPast(mine) && !heard(r, step) && step.forced && stepPassed(await stageOf(c, questOf(plan)), step)) {
    // OT3-888: the speaker's own ForceGreeting played the step before our Activate (sleeperScript
    // at night): its result has run, and our talk heard the next greeting.
    await goodbye(c).catch(() => closeAll(c));
    seams.push(`FORCED greeting: ${plan.id} read ${step.stage} before our Activate (INFO ${r.info} answered it)`);
    return null;
  }
  // The line that ends this step answered at once, with no choice before it (co_2 40: Falco Galenus to a character
  // good with bare hands).
  const end = step.choices?.at(-1);
  if (!isPast(mine) && !heard(r, step) && end && heard(r, end)) { seams.push(`OTHER LINE, same result: INFO ${r.info} answered for choice ${end.n} (${end.expectInfo}) at once`); return r; }
  if (!isPast(mine) && !heard(r, step)) throw Object.assign(new Blocked(`${step.topic ? `"${step.topic}"` : 'the greeting'} was answered by INFO ${r.info}, the plan wants ${step.expectInfo}${disp(r)}`), { otherLine: true });
  if (!isPast(mine)) seams.push(...otherLine(r, step));
  for (const [k, ch] of (step.choices ?? []).entries()) {
    if (isPast(mine, k + 1)) continue;
    r = await choose(c, ch.n, { allowFail: true });
    if (!r.ok) fail(`choice ${ch.n}: ${r.result} (choices ${JSON.stringify(r.choices)})`);
    if (!heard(r, ch)) fail(`choice ${ch.n} was answered by INFO ${r.info}, the plan wants ${ch.expectInfo}${disp(r)}`);
    seams.push(...otherLine(r, ch));
  }
  return r;
}
/** What the page knows about a talk that did not open, and its last lines about it (va_vamphunter 10 on fa9f1157:
 *  Dhaunayne stood calm, the server granted the talk twice, no window came). */
async function talkFacts(c, npc) {
  const row = await probeRow(c, npc).catch(() => null), l = await localsOf(c, npc, 5_000).catch(() => null);
  const is = JSON.parse(String(await c.eval('(() => { const s = window.omw.state, g = JSON.parse(s.globalVars || "{}"), f = {}; for (const k in g) if (/^(pcvampire|vampclan|pcwerewolf)$/i.test(k)) f[k.toLowerCase()] = g[k]; return JSON.stringify({ p: s.pose || "null", f, w: s.playerPhase || "" }); })()').catch(() => '{}')) || '{}');
  const p = JSON.parse(is.p ?? 'null'), d = p && row ? Math.round(Math.hypot(p.x - row.x, p.y - row.y, p.z - row.z)) : '?';
  const tail = c.logMatches(/^/).filter((x) => /\[mp\]|\[bot\]|dialog/i.test(x)).slice(-10);
  return `${await pageSays(c)}, character ${JSON.stringify(is.f ?? {})}; ${row ? `${npc} ${d} u away, ${row.dead ? 'dead' : 'alive'} (hp ${row.hp}), Fight ${row.fight}, ${String(row.id ?? '').startsWith('@') ? 'a copy of this character\'s own' : 'the placed body'}${row.puppet ? ', moved by its holder' : ''}${l?.vars ? `, its script ${JSON.stringify(l.vars).slice(0, 160)}` : ''}` : `${npc} not in the probe`} (paralysis and the AI package are not on the page)\n--- last logs ---\n${tail.join('\n')}`;
}
export const verdictOf = (row) => (row.blocked ? `blocked@${row.blockedAt}` : row.seams.length ? 'seams' : 'played');

export default async function run(ctx) {
  if (!ON) { ctx.log('SKIP: a measurement run (set QUEST_MATRIX=1; QUESTBOT.md "The matrix")'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const t0 = Date.now();
  const { plans: all, cells } = loadPlans(ctx);
  const order = { quest: 0, rank: 1, readmit: 2 };
  const plans = all.filter((p) => selected(p) && p.steps.length > 0)
    .sort((x, y) => order[x.kind] - order[y.kind] || String(x.steps[0]?.cell ?? '').localeCompare(String(y.steps[0]?.cell ?? '')) || x.id.localeCompare(y.id))
    .slice(0, LIMIT);
  ctx.log(`${plans.length} plans to play (${MODE}${process.env.QUEST_PRESET ? `, preset ${process.env.QUEST_PRESET}` : ''}), of ${all.length}; budget ${BUDGET_MIN} min`);
  // A fresh character per plan by default (OT3-865, _qmrun.mjs): a new account, a new browser.
  const join1 = async (label) => {
    const c = await ctx.launchClient(label, '', { ...BOOT, stallLookMs: 12_000 });
    await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, `${c.name}: journal synced`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the peer holds the start cell`);
    return c;
  };
  let a = await join1('qm-a');
  let b = MODE === 'pair' ? await join1('qm-b') : null;
  let fresh = true; // the characters above have played nothing yet
  ctx.log(FRESH ? 'a fresh character per plan (QUEST_FRESH=0: one for the whole run)' : 'one character plays every plan (QUEST_FRESH=0)');
  const rows = [];
  const leaks = [];
  const dropSeen = new Set(); // OT3-903: drop lines already said
  // A plan with no step: nothing in the data sets any of its stages the runner could reach.
  for (const p of all.filter((x) => selected(x) && x.steps.length === 0)) {
    rows.push({ id: p.id, kind: p.kind, exp: p.exp, line: p.line, planned: p.class, verdict: emptyVerdict(p), seams: [], why: JSON.stringify(p.skipped ?? []).slice(0, 300) });
    ctx.log(`MATRIX ${emptyVerdict(p)} ${p.id} [${p.kind} ${p.exp} ${p.line}] skipped: ${JSON.stringify(p.skipped ?? []).slice(0, 300)}`);
  }
  for (const plan of plans) {
    if (Date.now() - t0 > (BUDGET_MIN - 10) * 60_000) { rows.push({ id: plan.id, kind: plan.kind, exp: plan.exp, line: plan.line, planned: plan.class, verdict: 'not-run', seams: [] }); continue; }
    if (FRESH && !fresh) {
      const n = rows.length;
      a.close(); if (b) b.close();
      await ctx.sleep(2_000);
      a = await join1(`qm-a${n}`);
      if (b) b = await join1(`qm-b${n}`);
    }
    fresh = false;
    const row = { id: plan.id, kind: plan.kind, exp: plan.exp, line: plan.line, planned: plan.class, seams: [], stage: null };
    const rowB = b ? { seams: [], stage: null } : null;
    if (b) {
      // Carried in, not a leak: both characters play every plan in the same order, so earlier
      // plans' seams, greetings and topic lines may already have moved this quest for B (OT3-864).
      const carried = await stageOf(b, questOf(plan));
      if (carried !== undefined && carried !== null) ctx.log(`  (${plan.id}: B starts at stage ${carried}, carried in from earlier plans)`);
    }
    for (const step of plan.steps) {
      const watchB = !!b && !rowB.blocked;
      // A's step must leave B alone: B's journal and purse across A's step only (_isolation.mjs).
      const bBefore = watchB ? snap(await stageOf(b, questOf(plan)), await countOf(b, 'gold_001')) : null;
      if (!row.blocked) try {
        const got = await playStep(ctx, a, cells, plan, step, 0);
        row.seams.push(...got.seams);
        row.stage = step.stage ?? row.stage;
        // OT3-898: A leaves for its next step's cell before B plays this one, as a solo character
        // does at once. Left standing through B's step, A held Telasero's lower level open around
        // Sondaale (pair fg_telasero on 358f964e): the dreamers killed her in A's sight after the
        // escort ended, and Hrundi's "dead" line (GetDeadCount, no journal filter) took stage 100.
        const ahead = b ? leaveAhead(step, plan.steps[plan.steps.indexOf(step) + 1]) : null;
        if (ahead) await goTo(ctx, a, cells, ahead.cell, ahead.pos, 0).catch((e) => ctx.log(`  (${a.name}: no trip ahead to ${ahead.cell}: ${e.message.slice(0, 160)})`));
      } catch (e) {
        const w = splitWhy(e.message); if (w.tail) ctx.log(`  (${a.name} last logs: ${w.tail})`);
        row.blocked = true; row.blockedAt = step.stage ?? step.act; row.why = w.why;
        if (!(e instanceof Blocked)) row.why = `runner: ${row.why}`;
        await closeAll(a).catch(() => {});
      }
      if (watchB) {
        leaks.push(...stepLeaks(questOf(plan), step, 'A', 'B', bBefore, snap(await stageOf(b, questOf(plan)), await countOf(b, 'gold_001'))));
        // ... and B, one stage behind and beside A, plays the same step, which must leave A alone.
        const aBefore = snap(await stageOf(a, questOf(plan)), await countOf(a, 'gold_001'));
        try {
          const got = await playStep(ctx, b, cells, plan, step, Math.PI);
          rowB.seams.push(...got.seams);
          rowB.stage = step.stage ?? rowB.stage;
        } catch (e) {
          const w = splitWhy(e.message); if (w.tail) ctx.log(`  (${b.name} last logs: ${w.tail})`);
          rowB.blocked = true; rowB.blockedAt = step.stage ?? step.act; rowB.why = w.why;
          if (!(e instanceof Blocked)) rowB.why = `runner: ${rowB.why}`;
          await closeAll(b).catch(() => {});
        }
        leaks.push(...stepLeaks(questOf(plan), step, 'B', 'A', aBefore, snap(await stageOf(a, questOf(plan)), await countOf(a, 'gold_001'))));
      }
      if (row.blocked && (!b || rowB.blocked)) break;
      if (row.blocked && b) continue; // B goes on alone: how far a second character gets
    }
    row.verdict = verdictOf(row);
    if (rowB) { rowB.verdict = verdictOf(rowB); row.b = rowB; }
    rows.push(row);
    ctx.log(`MATRIX ${row.verdict} ${plan.id} [${plan.kind} ${plan.exp} ${plan.line} planned=${plan.class}]${rowB ? ` B=${rowB.verdict}` : ''}${row.blocked ? ` why: ${row.why}` : ''}${rowB?.blocked ? ` B why: ${rowB.why}` : ''}${row.seams.length ? ` seams: ${row.seams.join('; ')}` : ''}`);
    // OT3-903: a placed NPC off its spot during this plan, from the peer's log and the clients'
    // consoles, said on a pass too (_qmrun.mjs DROP_LINE).
    for (const l of dropLines(ctx.peerLogTail ? ctx.peerLogTail(20_000) : '', dropSeen)) ctx.log(`  (OT3-903 peer: ${l})`);
    for (const cl of [a, b].filter(Boolean)) for (const l of dropLines(cl.logTail ? cl.logTail(5_000) : '', dropSeen)) ctx.log(`  (OT3-903 ${cl.name}: ${l})`);
  }
  const totals = matrixTotals(rows);
  const totalsB = b ? matrixTotals(rows, 'b') : undefined; // OT3-645: the second character's too
  const out = matrixPath(process.env, ROOT, ctx.runId, MODE, { join, isAbsolute });
  const body = JSON.stringify({ mode: MODE, fresh: FRESH, scriptClasses: process.env.HARNESS_SCRIPT_CLASSES ?? '', filter: process.env.QUEST_FILTER ?? '', preset: process.env.QUEST_PRESET ?? '', totals, ...(totalsB ? { totalsB } : {}), leaks, rows }, null, 1) + '\n';
  const write = (f) => { mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, body); ctx.log(`matrix written to ${f}`); };
  try { write(out); } catch (e) {
    // OT3-865: a host path the harness container cannot see (349d6da7: EACCES on mkdir).
    const alt = fallbackPath(ROOT, out, { join, basename });
    ctx.log(`(the matrix could not be written to ${out}: ${e.message}; writing ${alt} instead)`);
    try { write(alt); } catch (e2) { ctx.log(`(nor to ${alt}: ${e2.message})`); }
  }
  ctx.log(`MATRIX TOTALS ${JSON.stringify(totals)}${totalsB ? ` B ${JSON.stringify(totalsB)}` : ''}; leaks ${leaks.length}`);
  for (const l of leaks) ctx.log(`LEAK ${l}`);
  const playedAny = rows.some((r) => r.verdict === 'played' || r.verdict === 'seams');
  assert.ok(plans.length === 0 || playedAny, `not one plan could be played: the runner is broken (first rows: ${JSON.stringify(rows.slice(0, 3))})`);
  assert.deepEqual(leaks, [], 'one character\'s steps moved the other\'s state');
  ctx.log(`PASS: ${rows.length} plans, ${JSON.stringify(totals)}`);
}
