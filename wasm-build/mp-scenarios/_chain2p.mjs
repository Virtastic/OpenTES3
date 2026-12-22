// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1056: A DATA-DRIVEN TWO-PLAYER QUEST CHAIN. s1410-s1419 share it. Where _contract.mjs
// plays ONE contract (join, take, work, hand in) for two players, a quest LINE (Kaye's three
// jobs, the oracle's four, the East Empire Company's colony) is several quests with several
// NPCs; this runs a list of steps for A and B and, after EVERY step, checks the other player did
// not move: no journal stage of any quest the spec tracks, no item the step gave or took.
//
// A spec (see s1410-s1419):
//   { tag, start: { cell, npc }, marks: [a, b], expansion?: 'Bloodmoon.esm', peerAt?: '-3,-2',
//     places: { key: { npc, cell, x, y, z, door? } },   -- where a step moves BOTH players (the NPC the
//                                                  spot is 60 u from; the plan test pins it).
//                                                  `door`: a door record of the cell, to leave it by
//                                                  when its NPC is dead or disabled for a character
//     quests: [lower-case journal ids tracked for leaks], globals?: [story globals tracked],
//     joins?: [{ faction, npc, steps } | { faction, seam: rank }],
//     dress?, prepare?: async (ctx, c) => ...,    -- once per character after the joins
//     steps: [...], afterRelog?: async (ctx, { a, b, f, expected }) => ... }
// A step is one of
//   { seam: 'quest', quest, stage, who?, why }      the quest: hook, logged
//   { seam: 'gvar', name, value, who?, why }        the gvar: hook, logged
//   { seam: 'item', id, n, who?, why }              the give: hook, logged
//   { seam: 'rank', faction, rank, who?, why }      the faction: hook, logged
//   { seam: 'local', npc, name, value, who?, why }  the mvar: hook (an NPC script local), logged
//   { seam: 'disp', npc, value, who?, why }         ModDisposition up to `value`, logged
//   { move: key, who? }                             PositionCell/Position beside places[key].npc
//   { kill: npc, at?: key, who?: 'a', toughen?: n, why?, shared? }   real blows (hitn:) until the body is down,
//                                                   then bounty:0; a death the SHARED world records
//                                                   (world.kill) is a finding; the other player's
//                                                   view of the NPC is checked in `check`
//                                                   (shared: a victim hostile by default, see killStep)
//   { run: async (ctx, { a, b, f, expected, handle, moveTo, places }) => ... }   anything else
//   { talk: npc, topic?, greets?, expectInfo?, choices?: [{ n, expectInfo }], who?, reaches?:
//     [quest, stage], notInfo?: [INFO ids this character must NOT be answered with], gets?: [[item, n]], takes?: [[item, n]], b?: { ...overrides for B },
//     soft?: true (a refusal, or an NPC the character cannot find, is a FINDING, not a stop),
//     check?: async (ctx, { c, who, other, f }) => ... }
//   `who` is 'ab' (default: A, then B, each checked against the other), 'ba', 'a' or 'b'. A step
//   that names `reaches` waits for that stage on the engine journal of the player it ran for and
//   records it as the stage the server must hold. A step that names `greets` checks the INFO the
//   conversation opened with (the NPC's greeting by that character's own state).
// The runner ends with: the server's record of each character holds exactly the stages the steps
// reached; fresh logins keep them; a tracked quest nobody reached for a character is still unset.
// Library, not a scenario (leading underscore).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { STEP, countOf, countUntil, hasExpr, give, relogFresh, toughen } from './_journey.mjs';
import { closeAll, dispositionOf, goodbye, stageExpr, stageOf } from './_dialogue.mjs';
import { MARK, converse, handOver, joinFaction, scriptMove, seam, seamRank, standingOf } from './_contract.mjs';
import { findings, stageNow, stored, storedStage } from './_trib.mjs';
import { sharedKill } from './_mqk.mjs';

const sees = (npc) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}]`;
const reOf = (cell) => {
  const ext = /^(-?\d+), ?(-?\d+)$/.exec(cell);
  return ext ? new RegExp(`^${ext[1]}, ?${ext[2]}$`) : new RegExp(`^${cell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
};
const isExterior = (cell) => /^-?\d+, ?-?\d+$/.test(cell);
const SIDE = { a: 0, b: Math.PI };

/** The per-character plan test (server/test/s1410plan.test.ts) reads these: every INFO id a spec
 *  quotes, with the NPC and topic it is said under, and the stage the line writes (if any). */
export function quotedLines(spec) {
  const out = [];
  const push = (o) => o && out.push(o);
  for (const j of spec.joins ?? []) for (const s of j.steps ?? []) if (s.expectInfo) push({ id: s.expectInfo, npc: j.npc, topic: s.topic ?? null });
  for (const s of spec.steps) {
    if (!s.talk) continue;
    for (const v of [s, s.b].filter(Boolean)) {
      const last = [];
      if (v.expectInfo) last.push({ id: v.expectInfo, npc: s.talk, topic: v.topic ?? s.topic ?? null, step: s });
      if (v.greets) last.push({ id: v.greets, npc: s.talk, topic: null, step: s, greets: true });
      for (const c of v.choices ?? []) if (c.expectInfo) last.push({ id: c.expectInfo, npc: s.talk, topic: null, step: s, choice: c.n });
      out.push(...last);
    }
  }
  return out;
}

const converseSteps = (v, base) => {
  const steps = [];
  const topic = v.topic ?? base.topic;
  const info = v.expectInfo ?? base.expectInfo;
  const greets = v.greets ?? base.greets;
  if (topic) steps.push({ topic, expectInfo: info ?? null });
  else if (info) steps.push({ greets: info });
  if (greets) steps.push({ greets });
  for (const c of v.choices ?? base.choices ?? []) steps.push({ choice: c.n, expectInfo: c.expectInfo ?? null });
  return steps;
};

/** Into the Legion's uniform (s482's dress): a member out of uniform is answered goodbye-only. */
export async function legionDress(ctx, c) {
  if ((await countOf(c, 'imperial_chain_cuirass')) < 1) await handOver(ctx, c, 'imperial_chain_cuirass', 1, "Darius's join gives it (s482)");
  await c.cmd('equip:imperial_chain_cuirass:1');
  const worn = await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, 'uniform').then(() => true, () => false);
  if (!worn) {
    seam(ctx, c, 'the equipped imperial_chain_cuirass did not set WearingLegionUni 1; set with gvar:');
    await c.cmd('gvar:WearingLegionUni:1');
    await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, `${c.name}: WearingLegionUni 1`);
  }
}

/** A faction's reputation as the engine reports it (0 outside it). */
export const repOf = async (c, faction) => (await standingOf(c, faction))?.reputation ?? 0;

export async function runChain(ctx, spec) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (spec.expansion && !existsSync(join(ROOT, 'play', 'mwdata', spec.expansion))) { ctx.log(`SKIP: Morrowind.esm + ${spec.expansion} required in play/mwdata`); return; }
  if (!ctx.startSimPeer(spec.peerAt ?? '-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const boot = { ...BOOT, startCell: spec.start.cell };
  const label = (w) => `${spec.tag}-${w}`;
  let a = await ctx.launchClient(label('a'), '', boot);
  let b = await ctx.launchClient(label('b'), '', boot);
  const people = () => ({ a, b });
  const handle = (w) => (w === 'a' ? a : b);
  const expected = { a: {}, b: {} };
  const here = { a: spec.start.npc, b: spec.start.npc };
  const spot = { a: null, b: null }; // the places key each player was last moved to
  const places = spec.places ?? {};
  const tracked = [...new Set(spec.quests)];

  for (const [w, mark] of [['a', spec.marks[0]], ['b', spec.marks[1]]]) {
    const c = handle(w);
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(sees(spec.start.npc), 180_000, `${c.name} sees ${spec.start.npc} in "${spec.start.cell}" (cell "${await c.eval('String(window.omw.state.cell||"")')}")`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    for (const q of tracked) assert.equal(await stageOf(c, q), undefined, `${c.name} already holds ${q} ${await stageOf(c, q)} before the run`);
  }

  const snap = async (c) => Object.fromEntries(await Promise.all(tracked.map(async (q) => [q, (await stageNow(c, q)) ?? null])));
  /** What each step must leave alone on the player it did not run for. */
  const sameStages = (who, before, after, what) => {
    for (const q of tracked) if (before[q] !== after[q]) f.add(`${who}'s ${q} moved ${before[q]} -> ${after[q]} when ${what}`);
  };

  // --- joins, dress, prepare: both players, each on their own.
  for (const j of spec.joins ?? []) {
    if (j.seam !== undefined) for (const c of [a, b]) await seamRank(ctx, c, j.faction, j.seam, j.why ?? 'the line before this one is not played');
    else {
      const real = await Promise.all([joinFaction(ctx, a, { faction: j.faction, join: j }, 0), joinFaction(ctx, b, { faction: j.faction, join: j }, Math.PI)]);
      ctx.log(`ok: both joined ${j.faction} (${real.map((x) => (x ? 'real dialogue' : 'faction: hook')).join(', ')})`);
    }
  }
  if (spec.dress) for (const c of [a, b]) await spec.dress(ctx, c);
  if (spec.prepare) for (const c of [a, b]) await spec.prepare(ctx, c);

  const viaOf = async (c, w) => {
    const names = [here[w], spec.start.npc, ...Object.values(places).map((p) => p.npc)];
    for (const n of names) if (await c.eval(standingExpr(n))) return n;
    // A private kill or a per-character Disable can leave none of them here, and the mwscript: hook
    // runs only on an enabled ref: the cell's door, else anyone standing here.
    if (places[spot[w]]?.door) return places[spot[w]].door;
    const any = await c.eval('(function(){var p=JSON.parse(window.omw.state.actorProbe||"{}");for(var k in p)if(p[k].dead!==true)return k;return "";})()');
    return any || here[w];
  };
  /** Beside places[key].npc; { wait: false } for an NPC the character may NOT see (a per-viewer enable). */
  async function moveTo(c, w, key, { wait = true } = {}) {
    const p = places[key];
    assert.ok(p, `no place "${key}" in the spec`);
    const re = reOf(p.cell);
    if (!(await c.eval(`${re}.test(String(window.omw.state.cell||"")) && ${sees(p.npc)}`))) {
      const line = isExterior(p.cell) ? `Player->Position ${p.x} ${p.y} ${p.z} 0` : `Player->PositionCell ${p.x} ${p.y} ${p.z} 0 "${p.cell}"`;
      await scriptMove(ctx, c, await viaOf(c, w), line, re, `placed beside ${p.npc} in "${p.cell}"`);
    }
    if (wait) await c.waitFor(sees(p.npc), 120_000, `${c.name} sees ${p.npc}`);
    here[w] = p.npc;
    spot[w] = key;
  }

  async function seamStep(s) {
    for (const w of (s.who ?? 'ab').split('')) {
      const c = handle(w), o = handle(w === 'a' ? 'b' : 'a');
      const before = await snap(o);
      if (s.seam === 'quest') {
        seam(ctx, c, `${s.quest} ${s.stage} by the quest: hook (${s.why ?? 'not played'})`);
        await c.cmd(`quest:${s.quest}:${s.stage}`);
        await c.waitFor(stageExpr(s.quest, s.stage), STEP, `${c.name}: quest: did not write ${s.quest} ${s.stage}`);
        expected[w][s.quest] = s.stage;
      } else if (s.seam === 'gvar') {
        seam(ctx, c, `${s.name} = ${s.value} by the gvar: hook (${s.why ?? 'not played'})`);
        await c.cmd(`gvar:${s.name}:${s.value}`);
        await c.waitFor(hasExpr('globalVars', s.name, s.value), STEP, `${c.name}: ${s.name} never read ${s.value}`);
      } else if (s.seam === 'item') {
        seam(ctx, c, `${s.n ?? 1} ${s.id} given with give: (${s.why ?? 'not played'})`);
        const n0 = await countOf(c, s.id);
        if (s.id === 'gold_001' && s.n % 100 === 0) { // by the hundred (s483): 2500 single coins do not arrive in time
          for (let i = 0; i < s.n / 100; i++) await c.cmd('give:gold_100');
          await countUntil(ctx, c, s.id, (x) => x >= n0 + s.n, 30_000);
        } else await give(ctx, c, s.id, s.n ?? 1);
        assert.ok((await countOf(c, s.id)) >= n0 + (s.n ?? 1), `${c.name}: give:${s.id} did not arrive`);
      } else if (s.seam === 'local') {
        seam(ctx, c, `${s.npc}'s local ${s.name} = ${s.value} by the mvar: hook (${s.why ?? 'not played'})`);
        await c.cmd(`mvar:${s.npc}:${s.name}:${s.value}`);
        await ctx.sleep(1_000);
      } else if (s.seam === 'rank') {
        await seamRank(ctx, c, s.faction, s.rank, s.why ?? 'not played');
      } else if (s.seam === 'disp') {
        let d = await dispositionOf(c, s.npc);
        if (d < s.value) {
          seam(ctx, c, `${s.npc}'s disposition ${d} raised to ${s.value} with ModDisposition (${s.why ?? 'persuasion is not played'})`);
          await c.cmd(`mwscript:${s.npc}:ModDisposition ${s.value - d}`);
          for (const until = Date.now() + STEP; Date.now() < until && (d = await dispositionOf(c, s.npc)) < s.value; await ctx.sleep(1_000));
          assert.ok(d >= s.value, `${c.name}: ${s.npc}'s disposition stays ${d} after ModDisposition`);
        }
      } else throw new Error(`unknown seam "${s.seam}"`);
      await ctx.sleep(1_000);
      sameStages(w === 'a' ? 'B' : 'A', before, await snap(o), `${w === 'a' ? 'A' : 'B'}'s ${s.seam} seam ran`);
    }
  }

  async function talkStep(s) {
    const order = (s.who ?? 'ab').split('');
    for (const w of order) {
      const c = handle(w), o = handle(w === 'a' ? 'b' : 'a');
      const v = w === 'b' && s.b ? s.b : {};
      const base = s;
      const where = places[s.at] ? s.at : null;
      const soft = !!s.soft;
      try {
        if (where) await moveTo(c, w, where);
        else if (!(await c.eval(sees(s.talk)))) await c.waitFor(sees(s.talk), soft ? 20_000 : 120_000, `${c.name} sees ${s.talk}`);
      } catch (e) {
        if (!soft) throw e;
        f.add(`${c.name} cannot find ${s.talk} (${String(e.message).split('\n')[0]})`);
        continue;
      }
      const before = await snap(o);
      const goods = [...(s.gets ?? []), ...(s.takes ?? [])].map(([id]) => id);
      const oGoods = Object.fromEntries(await Promise.all(goods.map(async (id) => [id, await countOf(o, id)])));
      const mine = Object.fromEntries(await Promise.all(goods.map(async (id) => [id, await countOf(c, id)])));
      // soft: an escort or a shared NPC may refuse a character; what it says instead is a
      // finding, and the run goes on without that stage for it.
      const reach = v.reaches ?? s.reaches;
      try {
        // A step that only asks what must NOT be answered with another's line: no answer at all
        // (the topic filtered out for this character) is the pass; the bot's "failed" is that.
        const mustBeSilent = !!s.notInfo && !(v.expectInfo ?? base.expectInfo) && !(v.greets ?? base.greets) && !(v.choices ?? base.choices);
        let said = null;
        try {
          said = await converse(ctx, c, s.talk, converseSteps(v, base), { side: SIDE[w] });
        } catch (e) {
          if (!mustBeSilent) throw e;
          ctx.log(`  (${c.name}: ${s.talk} has no answer to "${s.topic ?? 'greeting'}": ${String(e.message).split('\n')[0].slice(0, 120)})`);
          await closeAll(c).catch(() => {});
        }
        if (s.notInfo) {
          const heard = [String(said?.info), ...((said?.responses ?? []).map((x) => String(x?.info)))];
          for (const id of s.notInfo) if (heard.includes(String(id))) f.add(`${c.name}: ${s.talk} answered "${s.topic ?? 'greeting'}" with INFO ${id}, the other character's line`);
        }
        if (reach) {
          await c.waitFor(stageExpr(reach[0], reach[1]), STEP, `${c.name}: ${s.talk}'s "${s.topic ?? s.expectInfo}" did not write ${reach[0]} ${reach[1]} (engine ${JSON.stringify(await stageOf(c, reach[0]))})`);
          expected[w][reach[0]] = reach[1];
        }
      } catch (e) {
        if (!soft) throw e;
        f.add(`${c.name} could not do what ${order[0] === 'a' ? 'A' : 'B'} did with ${s.talk}: ${String(e.message).split('\n')[0]}`);
        await goodbye(c).catch(() => {});
        await closeAll(c).catch(() => {});
      }
      await ctx.sleep(2_000);
      for (const [id, n] of s.gets ?? []) assert.ok((await countOf(c, id)) >= mine[id] + n, `${c.name}: ${s.talk} did not hand over ${n} ${id} (${mine[id]} -> ${await countOf(c, id)})`);
      for (const [id, n] of s.takes ?? []) assert.equal(await countOf(c, id), mine[id] - n, `${c.name}: ${s.talk} did not take ${n} ${id}`);
      for (const id of goods) if ((await countOf(o, id)) !== oGoods[id]) f.add(`${w === 'a' ? 'B' : 'A'}'s ${id} count moved ${oGoods[id]} -> ${await countOf(o, id)} when ${w === 'a' ? 'A' : 'B'} talked to ${s.talk}`);
      sameStages(w === 'a' ? 'B' : 'A', before, await snap(o), `${w === 'a' ? 'A' : 'B'} talked to ${s.talk} (${s.topic ?? 'greeting'})`);
      if (s.check) await s.check(ctx, { c, who: w, other: o, f, expected });
    }
  }

  const tough = new Set();
  const killedBy = {}; // record -> who killed it (shared steps)
  // `shared: true` = the victim is hostile by default (AI Fight >= 80, forkrule.lua HOSTILE_FIGHT): no
  // blow forks it, its death is the shared world's (world.kill), the tally is the killer's alone, and the
  // body lies there for everybody until it is due again two game hours on (four minutes at timescale
  // 30). The next killer waits for that. Without `shared` a world.kill of the victim is a finding.
  async function killStep(s) {
    for (const w of (s.who ?? 'a').split('')) {
      const c = handle(w);
      if (s.at) await moveTo(c, w, s.at);
      if (!tough.has(w)) { tough.add(w); await toughen(ctx, c, s.toughen ?? 3); }
      await c.waitFor(standingExpr(s.kill), s.shared ? 360_000 : 120_000, `${c.name} sees ${s.kill} standing`);
      const kills0 = srvEvents(ctx, 'world.kill').length;
      const k = await killUntil(ctx, c, s.kill, { dmg: 400, every: 1_500, budgetMs: 240_000 });
      assert.ok(k.n >= 0, `${c.name} never killed ${s.kill} (${k.how}${k.why ? `: ${k.why}` : ''})`);
      await c.cmd('bounty:0');
      const shared = srvEvents(ctx, 'world.kill').slice(kills0).filter((e) => String(e.refId).toLowerCase() === s.kill.toLowerCase()).length;
      if (s.shared) {
        if (!shared) f.add(`${s.kill} is hostile to everybody and its death at ${c.name}'s hands is not the shared world's (no world.kill)`);
        const o = handle(w === 'a' ? 'b' : 'a');
        const had = killedBy[s.kill]?.has(w === 'a' ? 'b' : 'a');
        await sharedKill(ctx, c, had ? [] : [o], s.kill);
        (killedBy[s.kill] ??= new Set()).add(w);
      } else if (shared) f.add(`the shared world recorded ${shared} death(s) of ${s.kill} (world.kill) when ${c.name} killed it: one character's kill ${s.why ?? ''}was everyone's`);
      ctx.log(`ok: ${c.name} killed ${s.kill} (${k.n} blows, ${k.how})`);
    }
  }

  let n = 0;
  for (const s of spec.steps) {
    n++;
    if (s.seam) await seamStep(s);
    else if (s.move) {
      await Promise.all((s.who ?? 'ab').split('').map((w) => moveTo(handle(w), w, s.move)));
    } else if (s.talk) await talkStep(s);
    else if (s.kill) await killStep(s);
    else if (s.run) await s.run(ctx, { ...people(), f, expected, handle, moveTo, places });
    else throw new Error(`step ${n}: not a seam, move, talk, kill or run`);
    if (s.log) ctx.log(`ok: ${s.log}`);
  }

  // --- the leak check: each engine holds exactly the stages its own steps reached.
  const engineIs = async (c, w) => {
    for (const q of tracked) {
      const want = expected[w][q];
      const got = (await stageNow(c, q)) ?? undefined;
      if (got !== want) f.add(`${w.toUpperCase()}'s engine holds ${q} ${got}, the steps reached ${want}`);
    }
  };
  await engineIs(a, 'a'); await engineIs(b, 'b');

  // --- the server's record.
  for (const [w, mark] of [['a', spec.marks[0]], ['b', spec.marks[1]]]) {
    let d = null;
    for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
      d = await stored(ctx, mark);
      if (Object.entries(expected[w]).every(([q, st]) => storedStage(d, q) === st)) break;
    }
    for (const q of tracked) if (storedStage(d, q) !== expected[w][q]) f.add(`the server's record of ${w.toUpperCase()} holds ${q} ${storedStage(d, q)}, the steps reached ${expected[w][q]}`);
  }
  ctx.log(`ok: the server's records hold each character's own stages (A ${JSON.stringify(expected.a)}, B ${JSON.stringify(expected.b)})`);

  // --- fresh logins.
  a = await relogFresh(ctx, a, label('a'), boot);
  b = await relogFresh(ctx, b, label('b'), boot);
  if (spec.dress) for (const c of [a, b]) await spec.dress(ctx, c);
  await engineIs(a, 'a'); await engineIs(b, 'b');
  if (spec.afterRelog) await spec.afterRelog(ctx, { a, b, f, expected });
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check(spec.what ?? spec.tag);
  ctx.log(`PASS: ${spec.pass ?? `${spec.tag}: two players each kept their own stages through the steps, the record and a relog`}`);
}
