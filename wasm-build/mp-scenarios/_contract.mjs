// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-511: THE FIRST CONTRACT OF A FACTION, FOR TWO PLAYERS. The skeleton s480-s488 share (the
// audit's Phase 1 exit: "the first contract of each faction passes for two players"). s436 did
// the Fighters Guild with the faction:/quest: hooks; these play the join and the contract through
// the quest bot (_dialogue.mjs, QUESTBOT.md): every topic, choice and goodbye is the dialogue
// window's own click handler, so the INFO filters and result scripts of Morrowind.esm run.
//
// A scenario hands run() a spec:
//   { tag, cell, mark: [a, b], faction,
//     join:  { npc, steps, viaRaise? }   -- steps after talkTo: { topic } | { choice: n }
//            | { npc, seam: rank, why }  -- (OT3-1030) a mid-line contract whose joiner stands
//                                           elsewhere: the faction: hook at `rank` (1-based),
//                                           logged; `npc` is who the run waits to see
//     take:  { npc, steps, quest, stage, gets?: [[item, n]] }   (null: the join took it)
//     work:  async (ctx, c, h) => ...    -- what the player does between taking and handing in
//     hand:  { npc, steps, stage, takes?: [[item, n]], gets?: [[item, n]] }
//     dress?: async (ctx, c) => ...      -- after the join and after the relog: what a member
//                                           must wear to be spoken to (the Legion's uniform)
//     promote?: async (ctx, c) => ...    -- (OT3-1030) after the join and dress, before the take:
//                                           the rank and earlier stages a mid-line contract needs
//                                           (logged seams: faction:, quest:), once per character
//     peerless?: true                    -- no sim peer needed
//     beforeTake?: async (ctx, c) => ... -- OT3-1030: after the join, before the contract is
//                                           taken (each player once): the earlier stages of a
//                                           main-quest errand the join cannot write (s1100-s1119)
//     afterA?, afterRelog?, afterB?: async (ctx, { a, b }) => ...   (OT3-851) extra checks after
//                                           step 3 (A handed in), step 5 (fresh logins) and step 6
//                                           (B handed in): a contract whose hand-in moves a story
//                                           global (Bloodmoon's ColonyState) asserts it there }
// and run() does, for the two characters A and B standing in `cell`:
//   1. both talk to the joiner AT ONCE (a conversation is not a lock, OT3-155) and join by the
//      real choice; if the INFO that answers is the requirements refusal (a ?start= character
//      may not meet the rank-0 skills), the join falls back to the faction: hook, LOGGED.
//   2. both take the contract by the real topic: each engine journal reads take.stage and each
//      got take.gets.
//   3. A does the work and hands in: A reads hand.stage, lost hand.takes, got hand.gets.
//      B, beside A and not in a party: journal still take.stage, no reward, still a member.
//   4. THE SERVER'S RECORD (players.db) holds A at hand.stage, B at take.stage.
//   5. both log out and in with fresh browsers: each engine shows its own stage and membership.
//   6. B does its own work and hands in: B reaches hand.stage; A's state is unchanged.
// A step the bot cannot take is a SEAM: the spec's work() logs it with seam() so a reader of
// the run log sees how much of the contract was really played.
// Library, not a scenario (leading underscore).
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, countOf, docByGlobal, factionOf, give, hasExpr, pick, relogFresh } from './_journey.mjs';
import { choose, goodbye, pickTopic, stageExpr, stageOf, talkTo, teachTopic } from './_dialogue.mjs';

export const MARK = 'FreedSlavesCounter'; // a story global no faction contract reads: tells the stored records apart

export const joined = async (c, faction) => { const f = await factionOf(c, faction); return f !== undefined && f !== null && String(f) !== ''; };
export const seam = (ctx, c, what) => ctx.log(`SEAM (${c.name}): ${what}`);

/** A character's faction standing as its engine reports it (quests.lua factionFingerprint
 *  "rank|reputation|expelled", rank 1-based, 0 = not a member), or null. OT3-1030. */
export async function standingOf(c, faction) {
  const f = await factionOf(c, faction);
  if (f === undefined || f === null || String(f) === '') return null;
  const [rank, reputation, expelled] = String(f).split('|');
  return { rank: Number(rank), reputation: Number(reputation ?? 0), expelled: expelled === 'true' };
}
/** The server's record of a character's standing in `faction` ({ rank, reputation? }), found by
 *  the MARK story global the run set on it; null when it holds none. OT3-1030. */
export async function storedStanding(ctx, mark, faction) {
  const d = await docByGlobal(ctx, MARK, mark);
  assert.ok(d, `the server's record of the character marked ${MARK} = ${mark} was not found`);
  return pick(d.factions ?? {}, faction) ?? null;
}

/** Set a skill's or an attribute's base (setskill:/setattr: hooks) and read it back (skillof:/
 *  attrof:), logged as a seam: what training or levelling would have given. OT3-1030. */
export async function setStat(ctx, c, kind, id, value, why) {
  seam(ctx, c, `${kind} ${id} set to ${value} (${why})`);
  const [set, read, key] = kind === 'skill' ? ['setskill', 'skillof', 'skillOf'] : ['setattr', 'attrof', 'attrOf'];
  await c.cmd(`${set}:${id}:${value}`);
  for (const until = Date.now() + STEP; ; await ctx.sleep(500)) {
    await c.eval(`window.omw.state[${JSON.stringify(key)}] = ''; 'cleared'`);
    await c.cmd(`${read}:${id}`);
    await c.waitFor(`String(window.omw.state[${JSON.stringify(key)}]||"") !== ""`, 10_000, `${c.name}: ${read}:${id} answered`);
    const v = parseFloat(String(await c.eval(`window.omw.state[${JSON.stringify(key)}]`)));
    if (v === Number(value)) return;
    assert.ok(Date.now() < until, `${c.name}: ${kind} ${id} reads ${v} after ${set}:${id}:${value}`);
  }
}

/** A conversation with `npc`, then `steps` in order. `{ topic }` asks about a topic; when the
 *  NPC does not offer it (no earlier line taught the keyword: a ?start= character has heard
 *  nothing), the conversation is closed, the topic is taught to the ENGINE with the topic: hook
 *  (teachTopic: learntopic: only feeds the topic sync and never reached the window, s457) and
 *  the conversation reopened, since the window reads its topic list when it opens; that is
 *  logged. `{ choice }` answers the open menu by value. `{ greets }` (an INFO id or a list,
 *  OT3-1030) checks the greeting the conversation opened with. Leaves the conversation open when
 *  keepOpen; returns the last report. */
export async function converse(ctx, c, npc, steps, { side = 0, keepOpen = false } = {}) {
  const open = async () => {
    const r = await talkTo(ctx, c, npc, { side });
    // s717 (d28601ee): an open window with no grant was an unarbitrated activation; say which.
    await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `${c.name} was not granted a conversation with ${npc}`)
      .catch(async (e) => {
        throw new Error(`${e.message.split('\n')[0]} | dialogueLock=${await c.eval('window.omw.state.dialogueLock||""')} uiMode=${await c.eval('window.omw.state.uiMode||""')}`
          + ` target=${JSON.parse(String(await c.eval('window.omw.state.botDialogue||"null"')) || 'null')?.npc ?? '?'}`
          + ` | ${c.logMatches(/testActivateNpc|dialogue lock: .* no address/).slice(-2).join(' | ')}`);
      });
    return r;
  };
  let r = await open();
  for (const s of steps) {
    if (s.topic) {
      if (!(r.topics ?? []).includes(s.topic)) {
        ctx.log(`  (${c.name}: ${npc} does not offer "${s.topic}" (offered ${JSON.stringify(r.topics)}): taught with topic: and the conversation reopened)`);
        await goodbye(c);
        await teachTopic(c, s.topic);
        r = await open();
      }
      r = await pickTopic(c, s.topic, { expectInfo: s.expectInfo ?? null });
    } else if (s.greets !== undefined) {
      // As _dialogue.mjs checkInfo: a nearby NPC's voice line may come last in the responses.
      const want = [s.greets].flat().map(String);
      const said = [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
      assert.ok(said.some((i) => want.includes(i)), `${c.name}: ${npc} greeted with INFO ${r.info}, expected ${want.join(' or ')} (responses ${JSON.stringify(r.responses)})`);
    } else if (s.choice !== undefined) {
      assert.ok(r.inChoice || (r.choices ?? []).length > 0, `${c.name}: ${npc} opened no choice menu before choice ${s.choice} (info ${r.info}, responses ${JSON.stringify(r.responses)})`);
      r = await choose(c, s.choice, { expectInfo: s.expectInfo ?? null });
    }
  }
  if (!keepOpen) await goodbye(c).catch(() => {});
  return r;
}

/** Move by an MWScript line run on the nearest ref of `viaRec` (the mwscript: test hook, s460):
 *  `Player->PositionCell x y z 0 "<interior>"`, or `Player->Position x y z 0` for an exterior
 *  (the player is moved to the exterior cell at those coordinates). Waits for `cellRe`. */
export async function scriptMove(ctx, c, viaRec, line, cellRe, what) {
  // OT3-511 (s484, sweep of 2026-11-17): after a relog the client re-asserts the logged-out spot
  // for 8 s (global.lua restorePositionTick), and a PositionCell inside that window was undone
  // 0.4 s later: B "arrived" in Maelkashishi and was back in Ald-ruhn, Temple before Bulfim
  // could be seen. Wait the hold out first (restoreHold '1' while it re-asserts; an engine
  // without the mirror reads "" and falls through to the bounce check below).
  await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, `${c.name}: the restore hold never lapsed`)
    .catch(() => ctx.log(`  (${c.name}: the restore hold still reads on after 20 s; moving anyway)`));
  const here = `${cellRe}.test(String(window.omw.state.cell||""))`;
  for (let attempt = 1; ; attempt++) {
    await c.cmd(`mwscript:${viaRec}:${line}`);
    await c.waitFor(here, 60_000, `${c.name}: ${what} (mwscript: ${line}; console: ${c.logMatches(/mpTestRunScript/).slice(-2).join(' | ')})`);
    await ctx.sleep(3_000);
    if (await c.eval(here)) return;
    const now = await c.eval('String(window.omw.state.cell||"")');
    assert.ok(attempt < 3, `${c.name}: ${what} did not stick: moved, then back in "${now}" (${attempt} tries; restoreHold=${await c.eval('String(window.omw.state.restoreHold||"")')})`);
    ctx.log(`  (${c.name}: ${what}: the move was undone (now in "${now}"); waiting 9 s and moving again)`);
    await ctx.sleep(9_000);
  }
}

/** Give `n` of `item` one by one (give: hook) and log it as a seam: where the player would have
 *  found, bought or stolen it is not played. */
export async function handOver(ctx, c, item, n, where) {
  seam(ctx, c, `${n} ${item} given with give: (${where})`);
  await give(ctx, c, item, n);
}

/** A faction rank by the faction: hook (1-based, as the factions mirror reports it), logged as a
 *  seam; waits until the engine reports it. OT3-1030. */
export async function seamRank(ctx, c, faction, rank, why) {
  seam(ctx, c, `${faction} rank ${rank} by the faction: hook (${why})`);
  await c.cmd(`faction:${faction}:${rank}`);
  for (const until = Date.now() + STEP; Date.now() < until && (await standingOf(c, faction))?.rank !== rank;) await ctx.sleep(500);
  assert.equal((await standingOf(c, faction))?.rank, rank, `${c.name} is not ${faction} rank ${rank} after the faction: hook`);
}

/** Join `spec.faction` by the real dialogue; the faction: hook (rank 1) only when the answer
 *  was the refusal. Returns true when the real dialogue did it. */
export async function joinFaction(ctx, c, spec, side) {
  const j = spec.join;
  await converse(ctx, c, j.npc, j.steps, { side, keepOpen: true }).catch((e) => ctx.log(`  (${c.name}: the join conversation stopped: ${e.message})`));
  for (const until = Date.now() + 10_000; Date.now() < until && !(await joined(c, spec.faction));) await ctx.sleep(500);
  await goodbye(c).catch(() => {});
  if (await joined(c, spec.faction)) return true;
  ctx.log(`WARN: ${c.name}: the real join did not make ${c.name} a member of ${spec.faction} (factions: ${JSON.stringify(await factionOf(c, spec.faction))}); the rank-0 requirements refusal answered? joining through the faction: hook`);
  await c.cmd(`faction:${spec.faction}:1`);
  for (const until = Date.now() + STEP; Date.now() < until && !(await joined(c, spec.faction));) await ctx.sleep(500);
  assert.ok(await joined(c, spec.faction), `${c.name} is not a member of ${spec.faction} even after the faction: hook`);
  return false;
}

async function takeContract(ctx, c, spec, side) {
  const t = spec.take;
  if (t.npc) await converse(ctx, c, t.npc, t.steps, { side });
  await c.waitFor(stageExpr(t.quest, t.stage), STEP, `${c.name}: taking the contract did not write ${t.quest} ${t.stage} (engine journal ${JSON.stringify(await stageOf(c, t.quest))})`);
  for (const [item, n] of t.gets ?? []) assert.ok(await countOf(c, item) >= n, `${c.name}: the contract did not hand over ${n} ${item}`);
}

async function finishContract(ctx, c, spec, side, h) {
  const t = spec.take, f = spec.hand;
  const before = new Map();
  for (const [item] of [...(f.takes ?? []), ...(f.gets ?? [])]) before.set(item, await countOf(c, item));
  if (spec.work) await spec.work(ctx, c, h);
  const mid = new Map();
  for (const [item] of [...(f.takes ?? []), ...(f.gets ?? [])]) mid.set(item, await countOf(c, item));
  await converse(ctx, c, f.npc, f.steps, { side });
  await c.waitFor(stageExpr(t.quest, f.stage), STEP, `${c.name}: the hand-in did not write ${t.quest} ${f.stage} (engine journal ${JSON.stringify(await stageOf(c, t.quest))})`);
  await ctx.sleep(2_000);
  for (const [item, n] of f.takes ?? []) {
    const now = await countOf(c, item);
    assert.equal(now, mid.get(item) - n, `${c.name}: the hand-in took ${mid.get(item) - now} ${item}, not ${n}`);
  }
  for (const [item, n] of f.gets ?? []) {
    const now = await countOf(c, item);
    assert.ok(now >= before.get(item) + n, `${c.name}: the reward ${n} ${item} did not arrive (${before.get(item)} -> ${now})`);
  }
}

const storedOf = async (ctx, spec, mark) => {
  const d = await docByGlobal(ctx, MARK, mark);
  assert.ok(d, `the server's record of the character marked ${MARK} = ${mark} was not found`);
  return { stage: pick(d.journal ?? {}, spec.take.quest), member: pick(d.factions ?? {}, spec.faction) !== undefined };
};

export async function run(ctx, spec) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!spec.peerless && !ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: spec.cell };
  const t = spec.take, f = spec.hand;
  const label = (w) => `${spec.tag}-${w}`;
  let a = await ctx.launchClient(label('a'), '', boot);
  let b = await ctx.launchClient(label('b'), '', boot);
  const [MA, MB] = spec.mark;
  for (const [c, mark] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(spec.join.npc)}]`, 180_000, `${c.name} sees ${spec.join.npc} in "${spec.cell}" (cell "${await c.eval('String(window.omw.state.cell||"")')}")`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    assert.equal(await joined(c, spec.faction), false, `${c.name} already belongs to ${spec.faction}`);
    assert.equal(await stageOf(c, t.quest), undefined, `${c.name} already has ${t.quest}`);
    if (spec.prepare) await spec.prepare(ctx, c);
  }

  // --- 1. both join, talking to the joiner at once.
  if (spec.join.seam !== undefined) {
    for (const c of [a, b]) await seamRank(ctx, c, spec.faction, spec.join.seam, spec.join.why ?? 'the line before this contract is not played');
    ctx.log(`ok: both put in ${spec.faction} at rank ${spec.join.seam} by the faction: hook`);
  } else {
    const real = await Promise.all([joinFaction(ctx, a, spec, 0), joinFaction(ctx, b, spec, Math.PI)]);
    ctx.log(`ok: both joined ${spec.faction} (${real.map((x) => (x ? 'real dialogue' : 'faction: hook')).join(', ')})`);
  }
  if (spec.dress) for (const c of [a, b]) await spec.dress(ctx, c);
  if (spec.beforeTake) for (const c of [a, b]) await spec.beforeTake(ctx, c);
  if (spec.promote) for (const c of [a, b]) await spec.promote(ctx, c);

  // --- 2. both take the contract.
  await takeContract(ctx, a, spec, 0);
  await takeContract(ctx, b, spec, Math.PI);
  ctx.log(`ok: both took ${t.quest} (${t.stage})`);
  const bGets = new Map();
  for (const [item] of f.gets ?? []) bGets.set(item, await countOf(b, item));

  // --- 3. A finishes; B is untouched.
  await finishContract(ctx, a, spec, 0, { who: 'a', other: b });
  ctx.log(`ok: A handed in ${t.quest} (${f.stage})`);
  await ctx.sleep(6_000);
  assert.equal(await stageOf(b, t.quest), t.stage, `A's hand-in moved B's journal to ${await stageOf(b, t.quest)} (they are not in a party)`);
  for (const [item] of f.gets ?? []) assert.equal(await countOf(b, item), bGets.get(item), `B received A's reward (${item})`);
  assert.ok(await joined(b, spec.faction), `B is no longer a member of ${spec.faction} after A's hand-in`);
  if (spec.afterA) await spec.afterA(ctx, { a, b });

  // --- 4. the server's record.
  const [sa, sb] = [await storedOf(ctx, spec, MA), await storedOf(ctx, spec, MB)];
  ctx.log(`stored: A ${JSON.stringify(sa)}, B ${JSON.stringify(sb)}`);
  assert.deepEqual(sa, { stage: f.stage, member: true }, "the server's record of A is not the finished contract");
  assert.deepEqual(sb, { stage: t.stage, member: true }, "the server's record of B is not the open contract");

  // --- 5. fresh logins.
  a = await relogFresh(ctx, a, label('a'), boot);
  b = await relogFresh(ctx, b, label('b'), boot);
  if (spec.dress) for (const c of [a, b]) await spec.dress(ctx, c);
  assert.equal(await stageOf(a, t.quest), f.stage, 'A came back without the finished contract');
  assert.equal(await stageOf(b, t.quest), t.stage, "B came back with A's progress, or lost its own");
  for (const c of [a, b]) assert.ok(await joined(c, spec.faction), `${c.name} came back outside ${spec.faction}`);
  ctx.log('ok: both came back with their own contract');
  if (spec.afterRelog) await spec.afterRelog(ctx, { a, b });

  // --- 6. B's contract was still B's to finish.
  await finishContract(ctx, b, spec, Math.PI, { who: 'b', other: a });
  await ctx.sleep(5_000);
  assert.equal((await storedOf(ctx, spec, MB)).stage, f.stage, "B finished its own contract and the server did not keep it");
  assert.equal(await stageOf(a, t.quest), f.stage, "B's finish changed A's journal");
  if (spec.afterB) await spec.afterB(ctx, { a, b });
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: two players joined ${spec.faction} and took ${t.quest} by real dialogue; each finished on their own, and the record and a relog kept each one's own stage`);
}
