// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-404: PLAY A QUEST THROUGH REAL DIALOGUE. Wraps the quest bot's page commands (player.lua
// 'bot:...' -> scripts/mp/questbot.lua -> mp.testDialogue, test builds only): each call runs the
// handler the dialogue or service window's own widget calls on a click and resolves with the
// bot's report -- the INFO id that answered, the choices open, the gold that moved, the NPC's
// purse and disposition -- or throws with what the engine said. Nothing here sets a journal
// stage or moves an item: what a scenario asserts afterwards got there through the game.
// How to script a quest line with it, and what it cannot do yet: QUESTBOT.md.
// Library, not a scenario (leading underscore).
import { poseOf, probeOf, snapBeside } from './_realfight.mjs';
import { adoptOpenTalk, afterTalk, aimAt, approachSides, describeStanding, retryReach, standing } from './_qmrun.mjs';

export const STEP = 30_000;
const lastReport = async (c) => JSON.parse(String(await c.eval('window.omw.state.bot||"null"')));

/** What the windows offer right now (topics, choices, mode, balance, destinations, trainings). */
export const dialogueOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.botDialogue||"null"')));

/** One bot command; resolves with its report. Throws when it did not succeed, unless
 *  `allowFail` (then the failed report is returned: `ok === false`, `result` says why). */
export async function bot(c, text, { timeoutMs = STEP, allowFail = false, what = '' } = {}) {
  const cmd = `bot:${text}`;
  const seq0 = (await lastReport(c))?.seq ?? 0;
  await c.cmd(cmd);
  await c.waitFor(
    `(function(){var r=JSON.parse(window.omw.state.bot||"null");return !!r&&r.seq>${Number(seq0)}&&r.cmd===${JSON.stringify(cmd)};})()`,
    timeoutMs, `${c.name}: the bot reported on ${cmd}${what ? ` (${what})` : ''}`);
  const r = await lastReport(c);
  if (!r.ok && !allowFail) {
    throw new Error(`[${c.name}] ${cmd} failed: ${r.result}${what ? ` (${what})` : ''}`
      + ` | mode=${r.mode} topics=${JSON.stringify(r.topics)} choices=${JSON.stringify(r.choices)}`
      + ` responses=${JSON.stringify(r.responses)} dialogueLock=${await c.eval('window.omw.state.dialogueLock||""')}`);
  }
  return r;
}

/** OT3-994: WHERE TO POINT THE CROSSHAIR, for an Activate that goes through the engine's own
 *  focus ray (a real key, or the touch Use button: ActionManager::activate -> Player::activate ->
 *  World::getFocusObject, a rendering ray from the CAMERA through the screen centre). The quest
 *  bot never needs it (its talk is activateBy), but a hand does: moveNear ends with `face:` at
 *  npc.z + 100, and player.lua measures `face:` from the hand (p.z + 100), so the view comes out
 *  LEVEL and the ray leaves the eye about EYE_Z up. On a short NPC (Fargoth, a Wood Elf male at
 *  height 0.9, ~115 u tall) a level ray at the eye goes over the head: no focus object, and the
 *  Activate does nothing (s991 on 01d9ab99: three Use taps 62 u from him, facing him, pitch 0, and
 *  no DialogueLock ever sent). This returns the `face:` target whose hand-measured direction is
 *  the eye's direction to the body's middle (npc.z + BODY_MID_Z): the ray then hits about the
 *  middle of the body at any distance; a wrong eye guess moves the hit by the same few units. */
export const EYE_Z = 120; // first-person camera above the feet, a height-1.0 race (approximate)
export const HAND_Z = 100; // player.lua face: measures from p.z + 100
export const BODY_MID_Z = 60; // about half of a 0.9-1.1 height body (128 u at 1.0)
export function bodyAim(npc, { eye = EYE_Z, mid = BODY_MID_Z } = {}) {
  return { x: Math.round(npc.x), y: Math.round(npc.y), z: Math.round(npc.z + mid - eye + HAND_Z) };
}
/** Where the camera ray of a `face:` at `aim` meets the vertical line through `npc` (z, world
 *  units): the eye's height plus the hand-measured slope over the flat distance. */
export function crosshairZAt(me, npc, aim, { eye = EYE_Z } = {}) {
  const d = Math.hypot(aim.x - me.x, aim.y - me.y);
  const dn = Math.hypot(npc.x - me.x, npc.y - me.y);
  if (!(d > 0)) return null;
  return me.z + eye + (aim.z - (me.z + HAND_Z)) * (dn / d);
}

/** Stand within the hand's reach of the NPC (a snap beside where this client draws it, with the
 *  hops the peer's avatar follows: _realfight.mjs snapBeside). Measured in 3D, as the quest bot's
 *  Activate measures it (questbot.lua findNpc). Each try re-aims at the NPC's live position and
 *  stands on another side of it (townsfolk wander; a wall, a bed or the other player can fill one
 *  side: _qmrun.mjs approachSides); after the last, a logged WARP right beside it. A body more
 *  than FELL_DZ above or below us is not followed: that is the world's fault, said as such.
 *  `side` (radians) picks where around the NPC; two players should take different sides. OT3-870.
 *  ctx.hopMs: the pause after a hop, before the look (s2073 shortens it: a miss is approached again). */
export async function moveNear(ctx, c, npc, { reach = 160, side = 0, tries = 3, at = null } = {}) {
  const seen = `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}]`;
  let t = await probeOf(c, npc);
  if (!t) {
    await c.waitFor(seen, 60_000, `${c.name} sees "${npc}"`);
    t = await probeOf(c, npc);
  }
  t = aimAt(t, at); // OT3-934: where the last Activate measured the body, over a lagging probe row
  let me = await poseOf(c);
  let s = standing(t, me, reach);
  let said = false;
  const look = async () => { t = (await probeOf(c, npc)) ?? t; me = await poseOf(c); s = standing(t, me, reach); };
  const fell = () => new Error(`[${c.name}] "${npc}" stands ${Math.round(Math.abs(s.dz))} u ${s.dz < 0 ? 'below' : 'above'} us, out of the world (${describeStanding(t, me)}): not followed`);
  for (const sd of approachSides(side, tries)) {
    if (s?.ok) break;
    if (s?.fell) throw fell();
    if (s && !said && Math.abs(s.dz) > 150) { // a body on another floor than its own spot: said once, it is the clue
      said = true;
      ctx.log(`  (${c.name}: "${npc}" stands ${Math.round(Math.abs(s.dz))} u ${s.dz < 0 ? 'below' : 'above'} us: ${describeStanding(t, me)})`);
    }
    await snapBeside(ctx, c, t, sd);
    await ctx.sleep(ctx.hopMs ?? 500);
    await look();
  }
  // A speaker who walks (Stentus Tullius: 180 units between the warp and the look) is followed: each warp
  // goes to where the body is now, a little ahead of it, until it is within reach or stands still.
  for (let warps = 0, was = null; !s?.ok && t && !s?.fell && warps < 8; warps++) {
    await look();
    const ahead = was ? { x: Math.max(-120, Math.min(120, (t.x - was.x) / 2)), y: Math.max(-120, Math.min(120, (t.y - was.y) / 2)) } : { x: 0, y: 0 };
    if (was && Math.hypot(t.x - was.x, t.y - was.y) < 30 && warps > 1) break; // it stands: another warp lands where the last did
    was = { x: t.x, y: t.y };
    if (warps) t = { ...t, x: t.x + ahead.x, y: t.y + ahead.y };
    if (!warps) ctx.log(`  (${c.name}: WARP beside "${npc}" after ${tries} approaches: ${describeStanding(t, me)})`);
    const spot = { x: Math.round(t.x + 35 * Math.cos(side)), y: Math.round(t.y + 35 * Math.sin(side)), z: Math.round(t.z + 8) };
    await c.cmd(`snapto:${spot.x},${spot.y},${spot.z}`);
    await c.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${spot.x}),p.y-(${spot.y}),p.z-(${spot.z}))<80;})()`, 10_000, 'the warp landed').catch(() => {});
    await ctx.sleep(ctx.hopMs ?? 500);
    await look();
  }
  if (s?.fell) throw fell();
  if (!s?.ok) throw new Error(`[${c.name}] could not get within ${reach} u of "${npc}" (${s ? Math.round(s.d) : '?'} u after ${tries} tries and a warp: ${describeStanding(t, me)})`);
  if (t) await c.cmd(`face:${Math.round(t.x)},${Math.round(t.y)},${Math.round(t.z + 100)}`); // look at who we talk to
  return s.d;
}

const lockOf = async (c) => { try { return JSON.parse(String(await c.eval('window.omw.state.dialogueLock||"null"'))); } catch { return null; } };

/** OT3-1007: WHOM AN OPEN CONVERSATION IS WITH, from the page's dialogueLock mirror (quests.lua
 *  mirrorLock: the record id of the NPC this client was granted, written before the grant re-runs
 *  the activation that opens the window). 'npc' when the grant names `npc`, 'other' when it names
 *  anyone else, null while nothing is granted (a forced greeting's request still on its way, a
 *  refusal, a release). An Activate by hand talks to whatever the crosshair is on: on 0ed264dd
 *  s991's Use aimed at Fargoth opened a Seyda Neen guard (the server's grant and park: ref
 *  c:128967:1; Fargoth is c:128964:1), and "a Dialogue window opened" was taken as his. */
export function talkPartner(lock, npc) {
  if (!lock || typeof lock !== 'object' || lock.granted !== true) return null;
  return String(lock.ref ?? '').toLowerCase() === String(npc ?? '').toLowerCase() ? 'npc' : 'other';
}

/** Close whatever window is up before a conversation (a ForceGreeting that opened as we arrived,
 *  a dialogue the last step left open across a cell change: the 80f43aa0 matrix's
 *  "window-open:Dialogue" for Hlireni Indavel, Persius Mercius and Duldrar Saren). Logged. */
export async function clearWindows(ctx, c, why = '') {
  const mode = String(await c.eval('window.omw.state.uiMode||"none"'));
  if (!mode || mode === 'none') return false;
  ctx.log(`  (${c.name}: a ${mode} window was open${why ? ` ${why}` : ''} (dialogueLock ${JSON.stringify(await lockOf(c))}): closing it)`);
  await closeAll(c);
  await c.waitFor('!window.omw.state.uiMode || window.omw.state.uiMode === "none"', 5_000, `${c.name}: the windows closed`).catch(() => {});
  return true;
}

/** Walk up (moveNear) and Activate the NPC; resolves once the Dialogue window is up, with the
 *  greeting's INFO id in `info` and the offered topic ids in `topics`. Any window left open is
 *  closed first; an NPC that stepped away between the approach and the Activate ("too-far") is
 *  approached again; a conversation with this NPC that keeps opening on its own (a script
 *  ForceGreeting) is taken as the talk (`adopted`, its greeting INFO is not in the report).
 *  _qmrun.mjs afterTalk decides. OT3-870, OT3-872.
 *  `firstTalk` (OT3-891): a conversation with this NPC already open before the Activate is taken as
 *  the talk, not closed: closing it spends TalkedToPC (_qmrun.mjs adoptOpenTalk). So is one a
 *  `helloGreets` speaker opened (OT3-896: its Hello voice line's ForceGreeting, played as we came
 *  near; the INFO id names that line). */
export async function talkTo(ctx, c, npc, opts = {}) {
  let r = null;
  let opened = 0;
  if (adoptOpenTalk({ mode: await c.eval('window.omw.state.uiMode||"none"'), lock: await lockOf(c), npc, firstTalk: !!opts.firstTalk, helloGreets: opts.helloGreets })) {
    const why = opts.helloGreets ? `: its Hello voice line ${opts.helloGreets} ForceGreets as we come near (vanilla)` : '';
    ctx.log(`  (${c.name}: a conversation with "${npc}" was open before our Activate${why} (dialogueLock ${JSON.stringify(await lockOf(c))}): taking it as the first talk, not closing it)`);
    r = await bot(c, 'topics', { what: `the conversation with "${npc}" already open`, allowFail: true });
    if (r.ok) return { ...r, adopted: true };
  }
  // OT3-934: after a too-far Activate, the next approach aims at the body it measured, closer.
  let tooFar = 0, aim = null;
  for (let i = 0; i < 4; i++) {
    if (i && opts.stop?.()) break; // the caller has seen enough (killed there twice)
    await clearWindows(ctx, c, `before talking to "${npc}"`);
    await moveNear(ctx, c, npc, tooFar ? { ...opts, at: aim, reach: retryReach(opts.reach, tooFar) } : opts);
    r = await bot(c, `talk:${npc}`, { timeoutMs: 45_000, allowFail: true });
    if (r.ok) break;
    const lock = await lockOf(c);
    if (/^window-open/.test(r.result)) opened++;
    const next = afterTalk(r, lock, npc, opened, !!opts.firstTalk);
    if (next === 'approach') {
      tooFar++;
      aim = r.npcAt ?? null;
      const where = r.npcAt ? ` (the Activate measured the body at ${JSON.stringify(r.npcAt)} from ${JSON.stringify(r.meAt)}, ${r.bodies} of it here${r.deadNearer ? ', a dead one nearer' : ''}; the probe: ${describeStanding(await probeOf(c, npc), await poseOf(c))})` : '';
      ctx.log(`  (${c.name}: "${npc}" was ${r.distance} u away at the Activate: approaching again${where})`);
      continue;
    }
    if (next === 'clear') { ctx.log(`  (${c.name}: ${r.result} at the Activate of "${npc}" (dialogueLock ${JSON.stringify(lock)}): closing it, Activating again)`); continue; }
    if (next === 'adopt') {
      ctx.log(`  (${c.name}: a conversation with "${npc}" opened on its own again (a ForceGreeting): taking it as the talk)`);
      r = { ...(await bot(c, 'topics', { what: `the conversation "${npc}" opened` })), adopted: true };
    }
    break;
  }
  if (!r.ok) {
    throw new Error(`[${c.name}] talking to "${npc}" failed: ${r.result}`
      + ` | dialogueLock=${await c.eval('window.omw.state.dialogueLock||""')} uiMode=${await c.eval('window.omw.state.uiMode||""')}`);
  }
  return r;
}

/** TEACH A TOPIC TO THE ENGINE, as a line that names it would (the topic: hook:
 *  types.Player.addTopic -> DialogueManager::addTopic, the engine's known-topic set). An NPC
 *  offers a topic only when the character knows it AND the NPC has a response for it.
 *  NOT learntopic: -- that one only marks the topic for the topic SYNC's diff
 *  (quests.testLearnTopic, the s73 seam); the engine never learns it, so no NPC offers it
 *  (s455, s457: "not-offered" with the topic missing from the list).
 *  The dialogue window builds its list when it opens and after each answer, so teach BEFORE
 *  talkTo (or reopen the conversation: _contract.mjs converse). The command is acknowledged
 *  once player.lua ran it, so the topic is known when this resolves; an id with no DIAL record
 *  prints "[mp] addTopic ... failed". */
export const teachTopic = (c, topic) => c.cmd(`topic:${topic}`);

/** The topic ids the NPC offers this character now (lower case). */
export const topicsOf = async (c) => (await bot(c, 'topics')).topics;

/** Ask about an offered topic. `expectInfo` (an INFO id, or a list of acceptable ones) fails the
 *  call when another response answered -- the report then shows which one did. */
export async function pickTopic(c, topic, { expectInfo = null, allowFail = false } = {}) {
  const r = await bot(c, `topic:${topic}`, { allowFail, what: `topic "${topic}"` });
  if (r.ok) checkInfo(c, r, expectInfo, `topic "${topic}"`);
  return r;
}

/** Answer the open choice menu. `n` is the choice's VALUE (the number after its text in the
 *  result script, what the next INFO's Choice filter tests), not its position. */
export async function choose(c, n, { expectInfo = null, allowFail = false } = {}) {
  const r = await bot(c, `choice:${Number(n)}`, { allowFail, what: `choice ${n}` });
  if (r.ok) checkInfo(c, r, expectInfo, `choice ${n}`);
  return r;
}

function checkInfo(c, r, expectInfo, what) {
  if (expectInfo == null) return;
  const want = Array.isArray(expectInfo) ? expectInfo.map(String) : [String(expectInfo)];
  // A nearby NPC's voice greeting ("hello" barked as the player passes) lands in the same
  // response list and can come last; it is never the answer to a topic or a choice, so a
  // non-voice response carrying the expected INFO counts (s472, sweep 4: Meril Hlaano's hello
  // after Dulnea Ralaal's "beds").
  const answered = [String(r.info), ...(Array.isArray(r.responses) ? r.responses.filter((x) => x && x.type !== 'voice').map((x) => String(x.info)) : [])];
  if (!answered.some((i) => want.includes(i))) {
    throw new Error(`[${c.name}] ${what} was answered by INFO ${r.info}, expected ${want.join(' or ')} (responses: ${JSON.stringify(r.responses)})`);
  }
}

/** The Goodbye button; resolves once the conversation is closed. */
export const goodbye = (c) => bot(c, 'bye', { what: 'goodbye' });

/** Click a service row of the open conversation: 'Barter', 'Travel', 'Training', 'SpellBuying',
 *  'SpellCreation', 'Enchanting', 'MerchantRepair'. Fails with 'refused' (and the refusal's INFO)
 *  when the NPC will not serve this character. */
export const openService = (c, mode, opts = {}) => bot(c, `service:${mode}`, { what: `the ${mode} window`, ...opts });

/** In an open Barter window: put `n` of the merchant's `item` into the offer. `price` in the
 *  report is what it changed the balance by (negative: we pay). */
export const buy = (c, item, n = 1, opts = {}) => bot(c, `barter:buy:${item}:${Number(n)}`, { what: `buy ${n} ${item}`, ...opts });
/** ...and `n` of our own `item`. */
export const sell = (c, item, n = 1, opts = {}) => bot(c, `barter:sell:${item}:${Number(n)}`, { what: `sell ${n} ${item}`, ...opts });
/** The Offer button at the price the window shows. `goldDelta` is the gold that moved on this
 *  client; a later refusal by the server (a lost race) is refunded after the report. */
export const offer = (c, opts = {}) => bot(c, 'barter:offer', { what: 'the Offer button', ...opts });

/** In an open Training window: train `skill` (a skill id such as 'longblade') once. */
export const train = (c, skill, opts = {}) => bot(c, `train:${skill}`, { timeoutMs: 45_000, what: `train ${skill}`, ...opts });

/** In an open Travel window: take the `dest`-th row (a number, from 1) or the row named `dest`
 *  (the cell name the window shows). Resolves once the player is somewhere else. */
export const travelTo = (c, dest, opts = {}) => bot(c, `travel:${dest}`, { timeoutMs: 90_000, what: `travel to ${dest}`, ...opts });

/** The NPC's disposition toward this character, as the dialogue window would show it. */
export const dispositionOf = async (c, npc) => (await bot(c, `disp:${npc}`)).disposition;

/** The NPC's barter gold as THIS client's engine holds it now (per character with
 *  `[economy] merchantPurse = "character"`). Works in any window. */
export const purseOf = async (c, npc) => (await bot(c, `disp:${npc}`)).purse;

/** Drop whatever window is up (cleanup in a failure path; a conversation ends with goodbye()). */
export const closeAll = (c) => bot(c, 'close', { allowFail: true });

/** The character's own journal index for `quest`, from the ENGINE's journal (undefined: none). */
export async function stageOf(c, quest) {
  const q = String(quest).toLowerCase();
  for (const [k, v] of Object.entries(JSON.parse(await c.eval('window.omw.state.journalEngine||"{}"')))) if (k.toLowerCase() === q) return v;
  return undefined;
}
/** An expression (for waitFor) that is true once the engine journal holds `quest` at `stage`. */
export const stageExpr = (quest, stage) => `(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j){if(k.toLowerCase()===${JSON.stringify(String(quest).toLowerCase())})return Number(j[k])===${Number(stage)};}return false;})()`;

/** How many of `item` the character carries (player.lua countof:). */
export async function countOf(c, item) {
  await c.eval('window.omw.state.countOf = ""; 1');
  await c.cmd(`countof:${item}`);
  await c.waitFor(`String(window.omw.state.countOf||"").indexOf(${JSON.stringify(item + '=')}) === 0`, STEP, `${c.name} counted ${item}`);
  return Number(String(await c.eval('window.omw.state.countOf')).slice(item.length + 1));
}
export const goldOf = (c) => countOf(c, 'gold_001');

/** LEAVE THE CELL AND COME BACK, for the ~200 scripts that act on the frame after a cell change
 *  (CellChanged). Through the nearest load door and back through the nearest one on the other
 *  side (door:enter, the s117 path); `settleMs` then lets the returning cell's scripts run.
 *  Throws when the way back leads somewhere else (the far side had a nearer door). */
export async function changeCellAndBack(ctx, c, { settleMs = 3_000 } = {}) {
  const cellOf = async () => String(await c.eval('window.omw.state.cell||""'));
  const home = await cellOf();
  await c.cmd('door:enter');
  await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(home)}`, STEP, `${c.name} left "${home}" through a door`);
  const away = await cellOf();
  await ctx.sleep(settleMs);
  await c.cmd('door:enter');
  await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(away)}`, STEP, `${c.name} left "${away}" again`);
  const back = await cellOf();
  if (back !== home) throw new Error(`[${c.name}] the door back from "${away}" led to "${back}", not "${home}"`);
  await ctx.sleep(settleMs);
  return { home, away };
}
