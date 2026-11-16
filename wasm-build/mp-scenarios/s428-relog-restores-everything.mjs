// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s428: A RELOG RESTORES EVERYTHING, AND NOTHING THAT HAPPENS ONCE HAPPENS AGAIN.
// Ticket OT3-158 (journey scenarios); state-completeness audit findings F1 (timed effects,
// 7100b078), F2 (partial skill progress, 26ee7ee9), F9 (the restore gate, ddb9bf6c); s203 (journal,
// globals, faction), s159 (attribute damage), s206/s360 (a per-character fact) each cover one
// piece with its own character. This is ONE character carrying all of it through ONE logout and
// a FRESH login (the tab closed, a new browser: not a resume).
//
// Set on the character, then compared after the relog:
//   a. a journal stage (ms_nuccius 100) and how many journal entries the SERVER holds for it;
//   b. a story global (FreedSlavesCounter);
//   c. a known topic ("little advice": replayed by JournalSync, mirrored as topicsApplied);
//   d. a faction rank (Fighters Guild, rank 2);
//   e. a per-character fact: Vodunius Nuccius, disabled for this character once ms_nuccius is 100
//      (his own script, or the setenabled: hook as in s206), stays disabled;
//   f. a drained attribute (Strength damage 15);
//   g. a timed effect: Vintage Comberry Brandy (Fortify Strength 30 / Drain Agility 30 for 360 s)
//      is still an active effect, and the bottle is not back in the pack;
//   h. partial skill progress: six real jumps raise Acrobatics' progress; the server's record of
//      it is read from players.db. After the relog ONE more jump is made: the stored progress
//      must then be above what six jumps had earned (an engine that came back at 0 would
//      declare roughly a sixth of it);
//   i. a weapon with wear: an iron longsword at condition 150 (granted worn: givecond:).
// One-time things that must NOT fire again: the restore gate opens on `open:restored` (MWScript
// was held until the restore landed, never on the 20 s safety timeout); the journal stage is
// still exactly 100 and the server's journal log for the quest did not grow; Vodunius does not
// stand up and get disabled a second time (no second phase.capture for him after the relog).
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the jump hook makes real jumps that earn Acrobatics use on the owner's engine, and six of
//     them do not complete a skill point (2% each at skill 5, less above).
//   - the 360 s effect outlasts the logout: it is drunk last, 14 s before the tab closes (the
//     active-effect save beat is 10 s), and offline time does not count against it.
//   - Strength damage 15 with the brandy's Fortify Strength running does not trip the cure
//     check (nothing is cured here).
//   - players.db is readable while the server runs (s197 reads it the same way).
// SERVER CONFIG: a one-ref phase table for Vodunius (OMW_PHASE_TABLES, as s206/s360).
// RETAIL DATA + a simulating sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BOOT, RETAIL, SEYDA, VODUNIUS, disabledExpr, goneExpr, srvEvents, standingExpr, tinyTables } from './_phase.mjs';
import { STEP, LONG, countOf, factionOf, give, globalOf, hasExpr, relogFresh, stageOf } from './_journey.mjs';

export const serverEnv = () => ({ OMW_PHASE_TABLES: tinyTables({
  'phase-load-order.json': ['Morrowind.esm'],
  'phase-refs.json': { [SEYDA]: { [VODUNIUS.ref]: { id: VODUNIUS.id, ops: ['disable', 'removeitem'], stages: [`${VODUNIUS.quest}:${VODUNIUS.stage}`] } } },
}) });
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const STORY = 'FreedSlavesCounter', STORY_VALUE = 9;
const TOPIC = 'little advice';
const FACTION = 'fighters guild', RANK = 2;
const ATTR = 'strength', DAMAGE = 15;
const BRANDY = 'p_vintagecomberrybrandy1';
const SKILL = 'acrobatics', JUMPS = 6;
const SWORD = 'iron longsword', WORN = 150;

async function ask(c, cmd, key, what) {
  await c.eval(`if (window.omw.state) window.omw.state[${JSON.stringify(key)}] = null; 'cleared';`);
  await c.cmd(cmd);
  await c.waitFor(`typeof window.omw.state[${JSON.stringify(key)}] === 'string'`, 15_000, `${c.name}: ${what} (${cmd} -> ${key})`);
  return String(await c.eval(`window.omw.state[${JSON.stringify(key)}]`));
}
const attrOf = async (c) => { const [base, damage, modifier] = (await ask(c, `attrof:${ATTR}`, 'attrOf', 'the attribute read answered')).split('/').map(Number); return { base, damage, modifier }; };
const activesOf = async (c) => (await ask(c, 'actives', 'actives', 'the active-spell read answered')).split(',').filter(Boolean);
const conditionOf = async (c) => Number((await ask(c, `itemstate:${SWORD}`, 'itemState', 'the item-state read answered')).split('/')[0]);
const skillBase = async (c) => Number(await ask(c, `skillof:${SKILL}`, 'skillOf', 'the skill read answered'));
/** This character's stored record (players.db): the one doc that holds the quest. */
function doc(ctx) {
  const db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'), { readOnly: true });
  try {
    const all = db.prepare('SELECT doc FROM players').all().map((r) => JSON.parse(r.doc));
    const docs = all.filter((d) => Object.keys(d.journal ?? {}).some((q) => q.toLowerCase() === VODUNIUS.quest));
    return docs.length === 1 ? docs[0] : null;
  } finally { db.close(); }
}
const progressOf = (d) => Number(d?.stats?.skillProgress?.[SKILL] ?? 0);
const logLen = (d) => (d?.journalLog ?? []).filter((e) => String(e.q).toLowerCase() === VODUNIUS.quest).length;
async function jump(ctx, c, n) {
  for (let i = 0; i < n; i++) { await c.cmd('jump'); await ctx.sleep(2_500); } // up and back on the ground before the next
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('all-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppets Seyda Neen (the peer holds it)');
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A consumed JournalSync');
  const V = VODUNIUS.id;
  await a.waitFor(standingExpr(V), LONG, `A sees ${V} standing before the quest`);

  // --- a, e: the quest stage and the fact it causes.
  await a.cmd(`quest:${VODUNIUS.quest}:${VODUNIUS.stage}`);
  await a.waitFor(hasExpr('journalEngine', VODUNIUS.quest, VODUNIUS.stage), STEP, `A's journal at ${VODUNIUS.quest} ${VODUNIUS.stage}`);
  try { await a.waitFor(goneExpr(V), 15_000, 'voduniusscript disabled him'); }
  catch { await a.cmd(`setenabled:${V}:0`); await a.waitFor(goneExpr(V), STEP, `${V} never left A's screen (his script did not run and the setenabled: hook did nothing)`); }
  // --- b, c, d.
  await a.cmd(`gvar:${STORY}:${STORY_VALUE}`);
  await a.waitFor(hasExpr('globalVars', STORY, STORY_VALUE), STEP, `A's ${STORY} = ${STORY_VALUE}`);
  await a.cmd(`learntopic:${TOPIC}`);
  await a.cmd(`faction:${FACTION}:${RANK}`);
  await a.waitFor(`Object.keys(JSON.parse(window.omw.state.factions||"{}")).some((k)=>k.toLowerCase()===${JSON.stringify(FACTION)})`, STEP, `A joined ${FACTION}`);
  await ctx.sleep(1_500);
  const faction0 = await factionOf(a, FACTION);
  assert.ok(String(faction0).startsWith(`${RANK}|`), `A's ${FACTION} rank is not ${RANK} (mirror "${faction0}")`);
  // --- i: the worn sword. It ARRIVES worn (givecond:), the way a looted or picked-up blade does:
  // a new stack's first state is the client's. setcond: on a sword the server already held a
  // pristine state for was a client-side lowering, which the Phase 4D one-writer rule ignores
  // (wear is the peer's: playerstate.ts PlayerInventory merge), and the avatar's next report
  // (800) was forwarded back over it -- 800 !== 150 at 1e15ed9f. Real wear happens on the
  // avatar and reaches the doc through the same per-stack state this relog restores.
  await give(ctx, a, SWORD, 1, `givecond:${SWORD}:${WORN}`);
  await ctx.sleep(1_000);
  assert.equal(await conditionOf(a), WORN, `the givecond: hook did not grant the ${SWORD} worn to ${WORN}`);
  // Past a client snapshot (2 s) and the avatar's next item-state report (2 s, forwarded back):
  // the wear must be what the server and the body hold, not just this engine's copy.
  await ctx.sleep(6_000);
  assert.equal(await conditionOf(a), WORN, `the ${SWORD}'s wear did not survive the avatar's report (the server or the peer put it back to new)`);
  // --- h: six jumps.
  const skill0 = await skillBase(a);
  await jump(ctx, a, JUMPS);
  assert.equal(await skillBase(a), skill0, `SCENARIO ASSUMPTION: ${JUMPS} jumps completed an ${SKILL} point (${skill0} -> ${await skillBase(a)}); the progress comparison below needs a partial point`);
  // --- f: the drained attribute.
  const attr0 = await attrOf(a);
  await a.cmd(`damageattr:${ATTR}:${DAMAGE}`);
  await ctx.sleep(500);
  assert.equal((await attrOf(a)).damage, DAMAGE, 'the damageattr: hook did not take locally');
  // --- g: the timed effect, last.
  await give(ctx, a, BRANDY);
  const brandy0 = await countOf(a, BRANDY);
  await a.cmd(`use:${BRANDY}`);
  let on = false;
  for (const until = Date.now() + 15_000; Date.now() < until && !on;) { on = (await activesOf(a)).some((id) => id.toLowerCase() === BRANDY); if (!on) await ctx.sleep(500); }
  assert.ok(on, `drinking ${BRANDY} left no active effect (actives: ${JSON.stringify(await activesOf(a))})`);
  await ctx.sleep(14_000); // the 10 s active-effect save beat, the progression and inventory diffs, the doc write
  const before = doc(ctx);
  assert.ok(before, 'the server holds no single character record with the quest: players.db could not be read, or the journal never reached it');
  const progress0 = progressOf(before), journalLog0 = logLen(before);
  ctx.log(`before the relog: server-held ${SKILL} progress ${progress0}, ${journalLog0} journal log entr(ies) for ${VODUNIUS.quest}, saved actives ${JSON.stringify((before.actives ?? []).map((x) => x.id))}`);
  assert.ok(progress0 > 0, `the server holds no ${SKILL} progress after ${JUMPS} jumps (stats.skillProgress: ${JSON.stringify(before.stats?.skillProgress ?? null)}): the jumps earned nothing, or progress is not declared`);
  const captures0 = srvEvents(ctx, 'phase.capture').filter((e) => e.refKey === VODUNIUS.key).length;

  // --- the relog: the tab closed, a fresh browser.
  a = await relogFresh(ctx, a, 'all-a', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppets Seyda Neen again');
  await a.waitFor('String(window.omw.state.restoreGate||"").startsWith("open:")', LONG, 'the restore gate never opened after the relog');
  assert.equal(await a.eval('String(window.omw.state.restoreGate||"")'), 'open:restored', 'MWScript was released by the safety timeout, not by the restore: scripts ran against an empty journal');

  const bad = [];
  const check = (ok, msg) => { if (!ok) bad.push(msg); };
  check((await stageOf(a, VODUNIUS.quest)) === VODUNIUS.stage, `a. journal ${VODUNIUS.quest} is ${await stageOf(a, VODUNIUS.quest)}, not ${VODUNIUS.stage}`);
  check((await globalOf(a, STORY)) === STORY_VALUE, `b. ${STORY} is ${await globalOf(a, STORY)}, not ${STORY_VALUE}`);
  const topics = JSON.parse(await a.eval("window.omw.state.topicsApplied||'[]'")).map((t) => String(t).toLowerCase());
  check(topics.includes(TOPIC), `c. the topic "${TOPIC}" was not replayed at join (topicsApplied holds ${topics.length} topics)`);
  check((await factionOf(a, FACTION)) === faction0, `d. ${FACTION} standing is "${await factionOf(a, FACTION)}", was "${faction0}"`);
  check(await a.eval(disabledExpr(V)), `e. ${V} is not disabled for this character after the relog (actorProbe/actorProbeOff)`);
  const attr1 = await attrOf(a);
  check(attr1.damage === DAMAGE && attr1.base === attr0.base, `f. ${ATTR} came back base ${attr1.base} damage ${attr1.damage}, was base ${attr0.base} damage ${DAMAGE}`);
  const actives1 = await activesOf(a);
  check(actives1.some((id) => id.toLowerCase() === BRANDY), `g. the ${BRANDY} effect is not active after the relog (actives: ${JSON.stringify(actives1)})`);
  check((await countOf(a, BRANDY)) === brandy0 - 1, `g. the pack holds ${await countOf(a, BRANDY)} ${BRANDY}, expected ${brandy0 - 1} (the drunk bottle came back, or another went)`);
  check((await conditionOf(a)) === WORN, `i. the ${SWORD} came back at condition ${await conditionOf(a)}, not ${WORN}`);
  check((await skillBase(a)) === skill0, `h. ${SKILL} base is ${await skillBase(a)}, was ${skill0}`);
  // h: one more jump, then the server's record must exceed what six jumps had earned.
  await jump(ctx, a, 1);
  let progress1 = 0;
  for (const until = Date.now() + STEP; Date.now() < until;) { progress1 = progressOf(doc(ctx)); if (progress1 > progress0) break; await ctx.sleep(2_000); }
  check(progress1 > progress0, `h. after one more jump the server holds ${SKILL} progress ${progress1}; six jumps before the relog had earned ${progress0}: the engine came back with the progress zeroed`);
  // Nothing fired twice.
  await ctx.sleep(8_000);
  const after = doc(ctx);
  check(logLen(after) === journalLog0, `once: the server's journal log for ${VODUNIUS.quest} grew from ${journalLog0} to ${logLen(after)} entr(ies) across the relog`);
  check((await stageOf(a, VODUNIUS.quest)) === VODUNIUS.stage, `once: the journal stage moved to ${await stageOf(a, VODUNIUS.quest)} after the relog`);
  const captures1 = srvEvents(ctx, 'phase.capture').filter((e) => e.refKey === VODUNIUS.key).length;
  check(captures1 === captures0, `once: ${V} was disabled again after the relog (${captures1 - captures0} new phase.capture line(s)): he stood up and his script ran a second time`);
  check(await a.eval(disabledExpr(V)), `once: ${V} is back on the screen 8 s after the relog`);
  ctx.log(`after the relog: ${bad.length === 0 ? 'everything matched' : bad.length + ' mismatch(es)'}`);
  assert.deepEqual(bad, [], 'the relog did not restore the character:\n  ' + bad.join('\n  '));
  assert.deepEqual(a.luaErrors(), [], 'Lua errors on the relogged client');
  ctx.log('PASS: journal, global, topic, faction rank, a per-character fact, attribute damage, a timed effect, skill progress and item wear all survived a fresh login, and nothing ran twice');
}
