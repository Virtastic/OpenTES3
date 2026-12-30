// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1050, OT3-1051: A TABLE-DRIVEN TWO-PLAYER QUEST PLAYER FOR TRIBUNAL. Shared by s1450-s1454.
// Library, not a scenario (leading underscore).
//
// A scenario is a table of STEPS, one list per character per round. Every step is one real
// conversation (or one real kill) in the NPC's own cell; what the run does not play is a logged
// SEAM (`pre`: a quest: / gvar: / give: / ModDisposition hook, the same ones s714-s719 use). After
// EVERY step the library asks the two questions the whole ticket is about:
//   - did the character that did NOT act move? Its journal (the watched quests), its story globals
//     and its weather overrides must read exactly what they read after its own last step
//     (_trib.mjs sameAs), and its pack must hold the same count of every item the step paid out;
//   - did the actor get what the data says (the stage written, the items paid)?
// Before a step talks to an NPC (or kills one) the character must SEE that actor standing: an NPC
// the other character spoke to, robbed or killed is still there for this one (a shared actor, a
// private story). A wrong answer is a FINDING (collected, the scenario fails at the end naming every
// one); the step then continues with the hook so one run names every seam it crossed.
// The two characters run in turn: round 1, A's list then B's list; later rounds swap or repeat.
// At the end both relog, each must come back at its own last stage of every quest, and players.db
// (told apart by the marker story global) must agree.
// WRITTEN WITHOUT A RUN (no harness in the authoring session).
import assert from 'node:assert/strict';
import { standingExpr, waitClasses } from './_phase.mjs';
import { countOf, countUntil, give, toughen } from './_journey.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { closeAll } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { clearFoes, go, slay } from './_daedric.mjs';
import { RESET_REAL_MS, SHARED_RESET_HOURS } from './_qmrun.mjs';
import { MARKS, findings, globalByHook, pair, relogBoth, sameAs, seam, skipped, runLine, snapshotOf, stageByHook, stageNow, stageWithin, stored, storedGlobal, storedHas, storedStage } from './_trib.mjs';

export { findings, seam, skipped };

/** A static placed once in each cell the Tribunal tables move between (Morrowind/Tribunal.esm), for
 *  go()'s PositionCell hook: it needs an ENABLED content ref near the player. Pinned by tribplan. */
export const ANCH = {
  'mournhold, royal palace throne room': 'in_mh_throne_room_01',
  "mournhold, royal palace: barenziah's chambers": 'light_bar8_unique',
  'mournhold, royal palace: courtyard': 'ex_mh_palace_courtyard',
  "mournhold, royal palace: guards' quarters": 'in_mh_corner_01',
  'mournhold, museum of artifacts': 'in_mh_int_entrance_01',
  'maar gan, outpost': 'furn_bannerd_wa_shop_d4_02',
  "mournhold, craftsmen's hall": 'in_mh_doorjamb_01',
  "bamz-amschend, radac's forge": 'furn_dwrv_bookshelf00',
  'mournhold temple: high chapel': 'in_mh_temple_01',
  'mournhold temple: office of the lord archcanon': 'in_mh_int_center_01',
  'mournhold temple: reception area': 'furn_de_r_table_03',
  'mournhold temple: infirmary': 'in_mh_temple_tower_01',
  'mournhold temple: hall of ministry': 'in_mh_temple_tower_01',
  'mournhold temple: basement': 'furn_de_rope_03',
  'mournhold, great bazaar': 'ex_mh_road_03',
  'mournhold, godsreach': 'ex_mh_sewer_trapdoor_01',
  'mournhold, the winged guar': 'in_mh_int_rail_01',
  'mournhold, temple courtyard': 'ex_mh_wall_02',
  'mournhold, llethan manor': 'in_mh_int_stairs_01',
  'mournhold, bookseller': 'in_mh_int_corner_02',
  'mournhold, pawnbroker': 'in_mh_int_corner_02',
  'mournhold, trader': 'in_mh_int_corner_02',
  'mournhold, secret office': 'furn_de_rug_big_08',
  "mournhold, geon auline's house": 'in_mh_int_entrance_01',
  'mournhold, vacant manor': 'in_mh_int_entrance_01',
  "mournhold, ignatius flaccus' house": 'in_mh_int_stairs_01',
  'mournhold, thendas manor': 'in_mh_int_entrance_01',
  'mournhold, sadri manor': 'in_mh_wall_01_sadri',
  'mournhold, andoren manor': 'in_mh_int_center_01',
  'mournhold, velas manor': 'in_mh_int_stairs_01',
  'old mournhold: west sewers': 'in_m_sewer_bend',
  'old mournhold: residential sewers': 'in_m_sewer_fountain_01',
};

const low = (s) => String(s).toLowerCase();
const gameAbs = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').abs);

/** The seam hooks a step runs before it talks. Each is logged. */
async function applyPre(ctx, c, p) {
  if (p.quest) await stageByHook(ctx, c, p.quest[0], p.quest[1], p.why ?? 'a stage this run does not play');
  else if (p.gvar) await globalByHook(ctx, c, p.gvar[0], p.gvar[1], p.why ?? 'a story global this run does not play');
  else if (p.item && p.own) { // the game gives it (a body's quest thing, core/questloot.ts); a second one by the hook, and a line that asks for exactly one is not said
    const n = await countUntil(ctx, c, p.item[0], (x) => x >= p.item[1], 60_000);
    ctx.log(`   ${c.name} has ${n} x ${p.item[0]} (${p.why ?? 'given by the game'})`);
    if (n !== p.item[1]) throw new Error(`${c.name} has ${n} x ${p.item[0]}, not ${p.item[1]}: ${p.why ?? 'the game gives it'}`);
  } else if (p.item) {
    seam(ctx, c, `${p.item[1]} x ${p.item[0]} by the give: hook (${p.why ?? 'an item this run does not play'})`);
    await give(ctx, c, p.item[0], p.item[1]);
  } else if (p.disp) {
    seam(ctx, c, `${p.disp[0]}'s disposition +${p.disp[1]} by ModDisposition on it (${p.why ?? "the planner's seam"})`);
    await c.cmd(`mwscript:${p.disp[0]}:ModDisposition ${p.disp[1]}`);
    await ctx.sleep(2_000);
  } else if (p.bring) { // a companion the game walks here: fetched, so his script finds him in reach
    const [rec, cell, x, y, z] = p.bring;
    seam(ctx, c, `${rec} put at ${x}, ${y}, ${z} in "${cell}" (${p.why ?? 'the walk with the companion is not played'})`);
    await runLine(ctx, c, p.via, `${JSON.stringify(rec)}->PositionCell ${x} ${y} ${z} 0 ${JSON.stringify(cell)}`);
    await ctx.sleep(5_000);
  } else throw new Error(`unknown pre ${JSON.stringify(p)}`);
}

const talkSteps = (talk) => talk.map(([k, info]) => (typeof k === 'number' ? { choice: k, expectInfo: info } : k === 'greets' ? { greets: info } : { topic: k, expectInfo: info }));

/**
 * @param spec { tag, start, quests: string[], globals: string[], rounds: [{ a: Step[], b: Step[] }], expect?: { a?, b? } }
 *   Step: { q, stage, npc, cell, at: [x,y,z], talk: [[topic|choiceNumber, infoId]...], pre?: [], gets?: [item], soft?: true, why? }
 *      or { kill: rec, cell, at, pre? }   or { pre: [...] } (hooks only)
 *      or { near: true, q, stage, cell, at } (a script that writes the stage when the player stands there)
 *      or { use: rec, q, stage, cell, at } (a script that writes it when the player activates `rec`: the activate: hook)
 *   A step may say `clear: true`: the hostiles around its place are killed first (clearFoes), never its own actor.
 *   tough: steps of toughen() for both characters before the first step (a level 1 character has about 40 health).
 *   anchors: more ANCH rows; skip(ctx): the skip guard of another land (_solsplay.mjs); both optional.
 *   expect.<who>: { globals: { name: value }, items: [id] } checked live and in players.db at the end.
 */
export async function playTwo(ctx, spec) {
  if ((spec.skip ?? skipped)(ctx)) return;
  const anch = { ...ANCH, ...(spec.anchors ?? {}) };
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, spec.tag, spec.start);
  if (spec.classes) for (const c of [a, b]) await waitClasses(c);
  if (spec.tough) await Promise.all([toughen(ctx, a, spec.tough), toughen(ctx, b, spec.tough)]);
  const who = { a, b };
  const watch = { quests: spec.quests, globals: spec.globals };
  const last = {}; // the stage each character's own plays ended each quest on
  const exp = { a: await snapshotOf(a, watch), b: await snapshotOf(b, watch) };
  const seen = new Set();
  const find = (m) => { if (m && !seen.has(m)) { seen.add(m); f.add(m); } };
  const fallbacks = [];

  const walk = async (c, st, at) => {
    const cell = low(await c.eval('window.omw.state.cell||""'));
    if (st.near) await go(ctx, c, anch, st.cell, { x: at[0], y: at[1], z: at[2] + 10 }, `the walk to where ${st.q} ${st.stage} is written`);
    else if (cell !== low(st.cell)) await go(ctx, c, anch, st.cell, { x: at[0] + 120, y: at[1], z: at[2] + 10 }, `the walk to ${st.npc ?? st.kill ?? st.use}`);
  };

  // A talk in the cell the step before ended in, but on the far side of it (s1743: from the caverns' entry down to Gualtierus
  // Spurius, 7,400 units off and 1,003 lower): the approach follows nobody more than 1,000 above or below (_qmrun FELL_DZ).
  const stepUp = async (c, st) => {
    const me = JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');
    if (!st.talk || !me || (Math.hypot(me.x - st.at[0], me.y - st.at[1]) < 3_000 && Math.abs(me.z - st.at[2]) < 500)) return;
    await closeAll(c).catch(() => {}); // his forced greeting may be open already
    await go(ctx, c, anch, st.cell, { x: st.at[0] + 120, y: st.at[1], z: st.at[2] + 10 }, `the walk through the cell to ${st.npc}`);
  };

  // A hostile-by-default quest actor that stands for everyone (AI Fight >= 80, no script enables it) dies for the world and is
  // back two game hours on (OT3-270). The next character waits that out where it is, before the way in: `after` names the record.
  const killed = new Map();
  const sitOut = async (key, c, rec) => {
    const k = killed.get(low(rec));
    if (!k || k.by === key) return;
    ctx.log(`  (${c.name}: waiting for the ${SHARED_RESET_HOURS} h reset of ${rec}, the other character's kill)`);
    for (const until = Date.now() + RESET_REAL_MS; Date.now() < until && !((await gameAbs(c)) >= k.at + SHARED_RESET_HOURS + 0.1);) await ctx.sleep(5_000);
  };

  const play = async (key, st) => {
    const c = who[key], other = who[key === 'a' ? 'b' : 'a'], ok = key === 'a' ? 'b' : 'a';
    const label = `${c.name}${st.q ? ` ${st.q} ${st.stage}` : ''} ${st.npc ?? st.kill ?? st.use ?? (st.near ? 'the walk' : 'hooks')}`;
    ctx.log(`-- ${label}`);
    const items = Object.fromEntries(await Promise.all((st.gets ?? []).map(async (i) => [i, await countOf(other, i)])));
    if (st.after) await sitOut(key, c, st.after);
    if (st.cell) await walk(c, st, st.at);
    // Twice: clearFoes takes each record id once, and two bodies of one record may stand there.
    if (st.clear) for (let i = 0; i < 2 && await clearFoes(ctx, c, { keep: [st.npc ?? st.kill ?? ''] }); i++) await ctx.sleep(1_000);
    for (const p of st.pre ?? []) {
      await applyPre(ctx, c, p);
      if (p.quest) { last[key] ??= {}; last[key][low(p.quest[0])] = Math.max(last[key][low(p.quest[0])] ?? 0, p.quest[1]); }
    }
    if (st.cell) await stepUp(c, st); // after the pre: a hostile speaker is calmed by the companion a `bring` puts beside him
    const who_ = st.npc ?? st.kill;
    if (who_) {
      const stands = await c.waitFor(standingExpr(who_), 60_000, 'x').then(() => true, () => false);
      if (!stands) find(`${c.name} does not see ${who_} standing in "${st.cell}" before ${st.q ?? 'the kill'} ${st.stage ?? ''}: the other character's turn changed an actor this one has not met`);
    }
    let played = true;
    if (st.kill) {
      await closeAll(c).catch(() => {}); // a ForceGreeting may have opened on the way (Krish)
      await slay(ctx, c, st.kill);
      killed.set(low(st.kill), { by: key, at: await gameAbs(c) });
      // As _chain2p and _guildline do: a killing someone saw sends every Ordinator of the later rooms after the player, and the
      // arrest speaks first (s1453: Ilnori Faustus dies among the craftsmen, then the bazaar and the courtyard).
      await ctx.sleep(2_000);
      const price = Number(await c.eval('window.omw.state.bounty||"0"')) || 0;
      if (price > 0) seam(ctx, c, `the bounty of ${price} for ${st.kill} set to 0 by the bounty: hook (the arrest is not played)`);
      await c.cmd('bounty:0');
    }
    else if (st.use) {
      const hit = await activateAnswer(ctx, c, st.use);
      if (hit.missed) find(`${c.name} finds no ${st.use} in "${st.cell}" to activate`);
    }
    else if (st.talk) {
      try {
        await converse(ctx, c, st.npc, talkSteps(st.talk), { side: key === 'a' ? 0 : Math.PI });
      } catch (e) {
        if (!st.soft) throw e;
        played = false;
        await closeAll(c).catch(() => {});
        fallbacks.push(`${label}: ${String(e.message).split('\n')[0]}`);
        ctx.log(`UNPLAYED (${label}): the conversation failed (${String(e.message).split('\n')[0]}); the stage comes from the quest: hook`);
      }
    }
    if (st.q && st.stage !== undefined) {
      if (played && !(await stageWithin(c, st.q, st.stage, 60_000))) {
        find(`${c.name}: ${label} did not write ${st.q} ${st.stage} (engine journal ${await stageNow(c, st.q)})`);
        played = false;
      }
      if (!played) await stageByHook(ctx, c, st.q, st.stage, st.soft ? 'a creature speaker the harness could not talk to' : 'the dialogue did not write it: FINDING above');
      if (!played && st.soft) for (const i of st.gets ?? []) await applyPre(ctx, c, { item: [i, 1], why: 'the unplayed line pays it' });
      last[key] ??= {};
      last[key][low(st.q)] = st.stage;
    }
    await ctx.sleep(1_500);
    // The actor got what the data says, and the other character did not.
    if (played) for (const i of st.gets ?? []) {
      if ((await countOf(c, i)) < 1) find(`${c.name} holds no ${i} after ${label}`);
      const n = await countOf(other, i);
      if (n !== items[i]) find(`${other.name}'s ${i} went ${items[i]} -> ${n} when ${c.name} played ${label}: a reward leaked to the other character`);
    }
    const o1 = await snapshotOf(other, watch);
    find(sameAs(exp[ok], o1, other.name, label));
    exp[ok] = o1;
    exp[key] = await snapshotOf(c, watch);
  };

  for (const [i, round] of spec.rounds.entries()) {
    ctx.log(`== round ${i + 1}`);
    for (const key of ['a', 'b']) for (const st of round[key] ?? []) await play(key, st);
  }

  // --- the live end state, then relog and players.db.
  for (const key of ['a', 'b']) {
    const c = who[key];
    for (const [n, v] of Object.entries(spec.expect?.[key]?.globals ?? {})) {
      const got = (await snapshotOf(c, { quests: [], globals: [n] })).globals[n];
      if (String(got ?? 0) !== String(v)) find(`${c.name}'s ${n} reads ${got} after the run (${v} expected)`);
    }
  }
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, spec.tag, boot);
  who.a = a; who.b = b;
  for (const [key, c, m] of [['a', a, MARKS.a], ['b', b, MARKS.b]]) {
    const d = await stored(ctx, m);
    for (const [q, s] of Object.entries(last[key] ?? {})) {
      assert.equal(await stageNow(c, q), s, `${c.name}'s journal after the relog: ${q} ${await stageNow(c, q)}, want ${s}`);
      assert.equal(storedStage(d, q), s, `${c.name}'s stored ${q}: ${storedStage(d, q)}, want ${s}`);
    }
    for (const q of spec.quests) if (!(low(q) in (last[key] ?? {})) && (await stageNow(c, q)) !== null)
      find(`${c.name} came back from the relog with ${q} at ${await stageNow(c, q)}: it never played that quest`);
    for (const [n, v] of Object.entries(spec.expect?.[key]?.globals ?? {})) {
      const got = storedGlobal(d, n);
      if (String(got ?? 0) !== String(v)) find(`${c.name}'s stored ${n} is ${got} (${v} expected)`);
    }
    for (const i of spec.expect?.[key]?.items ?? []) {
      if ((await countOf(c, i)) < 1) find(`${c.name} came back from the relog without ${i}`);
      if (!storedHas(d, i)) find(`${c.name}'s stored record holds no ${i}`);
    }
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  if (fallbacks.length) ctx.log(`UNPLAYED steps (logged for the ticket): ${fallbacks.join(' | ')}`);
  f.check(spec.what ?? spec.tag);
  ctx.log(`PASS: ${spec.pass ?? spec.tag}`);
}
