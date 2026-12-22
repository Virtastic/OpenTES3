// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1046: A GUILD LINE FOR TWO PLAYERS, FROM THE QUEST PLANS. s1430-s1435 play the guild quests
// the hand-written s1120-s1124 left out (the Mages' escorts, necromancers and vampire cure, the
// Thieves' Bal Molagmer chain) on one skeleton: the plan's own steps (server/tools/quest-plans.mjs
// writes them from the ESMs; each scenario's STEPS is that plan, and server/test/guildline1046.test.ts
// pins every npc, topic, choice and INFO id against the retail masters) are played by REAL dialogue
// clicks (the quest bot, QUESTBOT.md), and what the plan cannot play is a SEAM, logged:
//   journal quest: | faction faction: | item give: (or Player->AddItem) | global gvar: | local mvar:
//   dead      a kill through the peer's holder (killUntil: hitn: blows), as the plan's seam names
//   move      a step with act 'move': PositionCell/Position to a cell (the walk is not played)
//   script    a step with act 'script': waits for the script's own stage write, else quest: (logged)
// The protocol, for the two characters A and B (both members of the line's guild, both marked):
//   1. A plays every step while B stands by; after EACH step B's watched journals must not have
//      moved (a FINDING otherwise: A's progress reached B), and spec.after(h) may compare the two
//      characters' worlds (an NPC enabled, disabled, dead or kept for one only).
//   2. The server's stored records: A holds the line's final stages, B none (players.db).
//   3. Both relog with fresh browsers: A keeps its stages, B is still at none.
//   4. B plays every step on its own copy of the world (the NPCs A killed or disabled stand for B,
//      per spec.before/after), and A's stages must not move.
//   5. Stored records: both final. Lua errors none. Findings collected, then failed together.
// Optional: spec.start { cell, rec } (where both begin), spec.prepare(ctx, c), spec.afterRelog({ ctx, a, b, f }), and
// step.more [{ topic, expectInfo }] (topics asked in the same conversation, after the choices).
// A hook h = { ctx, who: 'a'|'b', c, other, step, f, i, first } is handed to spec.before(h) and
// spec.after(h) around every step. Library, not a scenario (leading underscore).
import assert from 'node:assert/strict';
import { RETAIL, killUntil, standingExpr } from './_phase.mjs';
import { STEP, barsOf, countOf, factionOf, toughen } from './_journey.mjs';
import { clearWindows, stageOf } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { RESET_REAL_MS, SHARED_RESET_HOURS, fetchLine, viaFor } from './_qmrun.mjs';
import { MARKS, findings, pair, relogBoth, sameAs, seam, snapshotOf, stored, storedStage } from './_trib.mjs';

const lc = (s) => String(s ?? '').toLowerCase();
const OUTDOOR = /^-?\d+,-?\d+$/;
const atLeast = (quest, stage) => `(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j){if(k.toLowerCase()===${JSON.stringify(lc(quest))})return Number(j[k])>=${Number(stage)};}return false;})()`;

/** The client's game clock in absolute hours (world.lua gameTime.abs), NaN when unread. */
const gameAbs = async (c) => { try { return Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').abs); } catch { return NaN; } };
export const cellNow = async (c) => lc(await c.eval('window.omw.state.cell||""'));
const probeOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');
const offOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.actorProbeOff||"{}"')) || '{}');
/** How this character's engine draws a record: standing | dead | disabled | absent. */
export async function view(c, rec) {
  const p = (await probeOf(c))[rec];
  if (p) return p.dead ? 'dead' : 'standing';
  return (await offOf(c))[rec] ? 'disabled' : 'absent';
}
/** Wait (up to ms) until `rec` reads `want` on c; resolves with the last view. */
export async function viewUntil(ctx, c, rec, want, ms = 20_000) {
  let v = await view(c, rec);
  for (const until = Date.now() + ms; Date.now() < until && v !== want;) { await ctx.sleep(1_000); v = await view(c, rec); }
  return v;
}

async function viaHere(c, cells) {
  const pick = viaFor(await cellNow(c), cells, await probeOf(c));
  if (pick) return pick;
  throw new Error(`no ref to run a script line on in "${await cellNow(c)}" (no via in the plans, no content actor in the probe)`);
}

/** Stand at `pos` in cell `key`: a snap inside one worldspace, else a script move (s710 goTo). */
export async function goTo(ctx, c, cells, key, pos, side = 0) {
  const [x0, y0, z] = pos;
  const x = Math.round(x0 + 60 * Math.cos(side)), y = Math.round(y0 + 60 * Math.sin(side));
  const here = await cellNow(c);
  const target = cells[key] ?? { name: key, interior: !OUTDOOR.test(key) };
  if (here === key || (OUTDOOR.test(key) && OUTDOOR.test(here))) {
    await c.cmd(`snapto:${x},${y},${z + 10}`);
    await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(key)}`, 60_000, `${c.name} snapped into ${key}`);
    await ctx.sleep(1_500);
    return;
  }
  const via = await viaHere(c, cells);
  const line = target.interior ? `Player->PositionCell ${x} ${y} ${z + 10} 0 ${JSON.stringify(target.name)}` : `Player->Position ${x} ${y} ${z + 10} 0`;
  seam(ctx, c, `from "${here}" to "${key}" by ${line.split(' ')[0].replace('Player->', '')} on ${via} (the walk is not played)`);
  await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, '').catch(() => {});
  await c.cmd(`mwscript:${via}:${line}`);
  await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(key)}`, 90_000, `${c.name} moved from "${here}" to "${key}"`)
    .catch((e) => { e.message += ` (mwscript:${via}:${line}; console: ${c.logMatches(/mpTestRunScript|nearestContentRef/).slice(-2).join(' | ')})`; throw e; });
  await ctx.sleep(3_000); // the cell's actors arrive in the probe
}

/** Kills every living `rec` around `c`: the hook strikes the nearest one and says when there is none left. */
export async function clearOf(ctx, c, rec, max = 8) {
  seam(ctx, c, `every ${rec} around ${c.name} killed by hitn:`);
  const none = () => c.logMatches(/mpTestHit: no victim/).length;
  for (let i = 0; i < max; i++) {
    const n = none();
    await c.cmd(`hitn:${rec}:400`);
    await ctx.sleep(1_500);
    if (none() > n) return;
  }
  ctx.log(`  (${c.name}: still a living ${rec} in the cell after ${max} blows)`);
}

/** Meet one plan seam with its hook; each is logged. */
export async function applySeam(ctx, c, spec, s, step, h = null) {
  const cells = spec.cells;
  const label = JSON.stringify(s);
  switch (s.k) {
    case 'journal': {
      if (((await stageOf(c, s.quest)) ?? -1) >= s.value) return;
      seam(ctx, c, `${s.quest} ${s.value} by the quest: hook (${step.quest} ${step.stage}'s earlier line is not played here)`);
      await c.cmd(`quest:${s.quest}:${s.value}`);
      await c.waitFor(atLeast(s.quest, s.value), 20_000, `${c.name}: seam ${label}`);
      return;
    }
    case 'faction': {
      const have = Number(String((await factionOf(c, s.id)) ?? '0|').split('|')[0]);
      if (have >= s.rank) return;
      seam(ctx, c, `${s.id} rank ${s.rank} by the faction: hook`);
      await c.cmd(`faction:${s.id}:${s.rank}`);
      for (const until = Date.now() + 20_000; Date.now() < until && !(Number(String((await factionOf(c, s.id)) ?? '0|').split('|')[0]) >= s.rank);) await ctx.sleep(500);
      return;
    }
    case 'global':
      seam(ctx, c, `global ${s.name} = ${s.value} by the gvar: hook`);
      await c.cmd(`gvar:${s.name}:${s.value}`); await ctx.sleep(1_500); return;
    case 'local':
      seam(ctx, c, `${s.npc ?? step.npc}'s local ${s.name} = ${s.value} by the mvar: hook`);
      await c.cmd(`mvar:${s.npc ?? step.npc}:${s.name}:${s.value}`); await ctx.sleep(1_500); return;
    case 'disposition': // on the speaker, so in the speaker's cell (s710's applySeam)
      await goTo(ctx, c, cells, step.cell, step.pos, h?.who === 'b' ? Math.PI : 0);
      seam(ctx, c, `${s.npc ?? step.npc}'s disposition raised by ${s.value} (the persuasion is not played)`);
      await c.cmd(`mwscript:${s.npc ?? step.npc}:ModDisposition ${s.value}`); await ctx.sleep(1_500); return;
    case 'item': {
      const had = await countOf(c, s.id);
      if (had >= s.n) return;
      seam(ctx, c, `${s.n - had} ${s.id} given (where the player finds, steals or buys it is not played)`);
      if (s.n - had <= 3 && s.id !== 'gold_001') for (let i = had; i < s.n; i++) await c.cmd(`give:${s.id}`);
      else await c.cmd(`mwscript:${await viaHere(c, cells)}:Player->AddItem ${JSON.stringify(s.id)} ${s.n - had}`);
      for (const until = Date.now() + 20_000; Date.now() < until && (await countOf(c, s.id)) < s.n;) await ctx.sleep(1_000);
      assert.ok((await countOf(c, s.id)) >= s.n, `${c.name}: the item seam ${label} did not arrive`);
      return;
    }
    case 'dead': {
      seam(ctx, c, `${s.npc} killed by hitn: blows through the peer's holder (the fight is not played)`);
      const key = lc(s.cell);
      // Before the way in, not beside the victim: a hostile one (Fight 90) and the others of its lair are on a new
      // character's 40 health at once, and the ladder takes some 12 s a step.
      // Measured, not remembered: the base lasts over a relog, and a second ladder out in the wild costs a minute there.
      if (!((await barsOf(c))?.b >= 200)) await toughen(ctx, c, 4);
      await goTo(ctx, c, cells, key, s.pos);
      await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(s.npc)}]`, 90_000, `${c.name} sees ${s.npc} in "${s.cell}"`);
      let v = await view(c, s.npc);
      if (v === 'dead' && h?.who === 'b') {
        // A body A left: a private kill must not show for B (a FINDING); a shared one (a hostile
        // quest victim, OT3-270) is forgotten after the 2 game hour reset (OT3-933): waited for.
        const kind = spec.kills?.[s.npc] ?? 'private';
        if (kind === 'private') h.f.add(`${c.name} finds ${s.npc} lying dead in "${s.cell}": A's kill of a non-hostile quest NPC is shared, not A's own`);
        else {
          ctx.log(`  (${c.name}: ${s.npc} lies dead from A's kill: a shared reset death (OT3-933); waiting for the ${SHARED_RESET_HOURS} h reset by the game clock)`);
          // Waited out in another cell: the lair's other hostiles would have four minutes with this character, and the
          // server forgets the death at the entry after the reset.
          const away = spec.steps.find((x) => x.cell && x.cell !== key);
          assert.ok(away, 'no other cell in the line to step out to');
          await goTo(ctx, c, cells, away.cell, away.pos);
          const abs0 = await gameAbs(c);
          for (const until = Date.now() + RESET_REAL_MS; Date.now() < until && !((await gameAbs(c)) >= abs0 + SHARED_RESET_HOURS + 0.1);) await ctx.sleep(10_000);
          await goTo(ctx, c, cells, key, s.pos);
          await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(s.npc)}]`, 90_000, `${c.name} sees ${s.npc} again`);
          v = await view(c, s.npc);
          if (v === 'dead') h.f.add(`${c.name}: ${s.npc} did not stand again after the shared reset (A's kill)`);
        }
      }
      if (v === 'dead') { ctx.log(`  (${c.name}: ${s.npc} is already dead here: no blow struck)`); return; }
      const k = await killUntil(ctx, c, s.npc, { dmg: 400, every: 1_500, budgetMs: 180_000 });
      assert.ok(k.n >= 0, `${c.name} could not kill ${s.npc} (${k.how}${k.why ? `: ${k.why}` : ''})`);
      await c.cmd('bounty:0');
      await clearWindows(ctx, c, `after killing ${s.npc}`).catch(() => {});
      return;
    }
    default:
      throw new Error(`${c.name}: no hook for the plan seam ${label}`);
  }
}

/** One step of the line, for one character. */
async function playStep(ctx, h, spec) {
  const { c, step, who } = h;
  const side = who === 'a' ? 0 : Math.PI;
  for (const s of step.seams ?? []) await applySeam(ctx, c, spec, s, step, h);
  if (step.act === 'move') {
    await goTo(ctx, c, spec.cells, step.cell, step.pos, side);
    await clearWindows(ctx, c, 'after the move').catch(() => {});
    return;
  }
  if (step.act === 'script') {
    if (step.cell) await goTo(ctx, c, spec.cells, step.cell, step.pos, side);
    for (const until = Date.now() + (step.waitMs ?? 40_000); Date.now() < until && !(await c.eval(atLeast(step.quest, step.stage)));) await ctx.sleep(1_000);
    if (!(await c.eval(atLeast(step.quest, step.stage)))) {
      seam(ctx, c, `${step.quest} ${step.stage} by the quest: hook (${step.script} did not write it within ${(step.waitMs ?? 40_000) / 1000} s)`);
      if (step.expectScript) h.f.add(`${c.name}: ${step.script} did not write ${step.quest} ${step.stage} by itself`);
      await c.cmd(`quest:${step.quest}:${step.stage}`);
    }
    await c.waitFor(atLeast(step.quest, step.stage), STEP, `${c.name}: ${step.quest} ${step.stage}`);
    // Some of these scripts end with a ForceGreeting (ulyneFollow): not left open over the next trip.
    await ctx.sleep(2_000);
    await clearWindows(ctx, c, `after ${step.script}`).catch(() => {});
    return;
  }
  await goTo(ctx, c, spec.cells, step.cell, step.pos, side);
  await clearWindows(ctx, c, `before ${step.npc}`).catch(() => {});
  if (step.fetch) {
    const row = (await probeOf(c))[step.npc];
    if (!row || row.dead) {
      const target = spec.cells[step.cell] ?? { name: step.cell, interior: !OUTDOOR.test(step.cell) };
      seam(ctx, c, `${step.npc} fetched to "${step.cell}" by PositionCell (the escort may not have followed through the cell change)`);
      await c.cmd(`mwscript:${await viaHere(c, spec.cells)}:${fetchLine(step.npc, target, step.pos)}`);
      await ctx.sleep(4_000);
    }
  }
  const steps = [];
  if (step.topic) steps.push({ topic: step.topic, expectInfo: [step.expectInfo, ...(step.mayAnswerFirst ?? [])] });
  for (const ch of step.choices ?? []) steps.push({ choice: ch.n, expectInfo: ch.expectInfo });
  // OT3-1039: topics asked in the SAME conversation, for a speaker who talks once (Sinyaramen: s1724).
  for (const m of step.more ?? []) steps.push({ topic: m.topic, expectInfo: m.expectInfo });
  await converse(ctx, c, step.npc, steps, { side });
  await c.waitFor(atLeast(step.quest, step.stage), STEP, `${c.name}: ${step.npc}'s line did not write ${step.quest} ${step.stage} (journal ${JSON.stringify(await stageOf(c, step.quest))})`);
  await ctx.sleep(1_500);
}

/** A character plays the whole line; `other`'s watched journals are checked after every step. */
async function playAll(ctx, spec, who, c, other, f, otherBase) {
  for (const [i, step] of spec.steps.entries()) {
    const h = { ctx, who, c, other, step, f, i, first: i === 0 };
    ctx.log(`--- ${c.name}: step ${i + 1}/${spec.steps.length}: ${step.act === 'move' ? `move to ${step.cell}` : step.act === 'script' ? `${step.script} -> ${step.quest} ${step.stage}` : `${step.npc} "${step.topic ?? '(greeting)'}" -> ${step.quest} ${step.stage}`}`);
    if (spec.before) await spec.before(h);
    await playStep(ctx, h, spec);
    const now = await snapshotOf(other, { quests: spec.watch });
    f.add(sameAs(otherBase, now, other.name, `${c.name} did step ${i + 1} (${step.quest} ${step.stage})`));
    if (spec.after) await spec.after(h);
  }
}

export default async function playLine(ctx, spec) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const first = spec.steps.find((s) => s.npc);
  // spec.start { cell, rec }: a quiet room to begin in, when the line's first cell is no place for a new character
  // (s1722-s1724: a vampire lair, before spec.prepare has made the character one of the clan).
  const startCell = spec.start?.cell ?? spec.cells[first.cell]?.name ?? first.cell;
  const startRec = spec.start?.rec ?? first.npc;
  let { a, b, boot } = await pair(ctx, spec.tag, startCell);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(startRec), 180_000, `${c.name} sees ${startRec} in "${startCell}"`);
    for (const m of spec.members ?? []) await applySeam(ctx, c, spec, { k: 'faction', id: m.id, rank: m.rank ?? 1 }, { quest: 'membership', stage: 0, npc: first.npc });
    for (const q of spec.watch) assert.equal(await stageOf(c, q), undefined, `${c.name} already has ${q}`);
  }
  if (spec.prepare) for (const c of [a, b]) await spec.prepare(ctx, c);
  const base = { a: await snapshotOf(a, { quests: spec.watch }), b: await snapshotOf(b, { quests: spec.watch }) };

  // --- 1. A plays the line while B stands by.
  await playAll(ctx, spec, 'a', a, b, f, base.b);
  const last = spec.steps.filter((s) => s.quest && s.stage !== undefined);
  const finals = new Map();
  for (const s of last) finals.set(s.quest, s.stage);
  for (const [q, st] of finals) assert.ok((await stageOf(a, q)) >= st, `A's ${q} reads ${await stageOf(a, q)}, not ${st}`);
  ctx.log(`ok: A played ${spec.steps.length} steps (${[...finals].map(([q, st]) => `${q} ${st}`).join(', ')}); B's journals did not move`);

  // --- 2. the server's records.
  await ctx.sleep(6_000);
  const [sa, sb] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  for (const [q, st] of finals) {
    if (!(storedStage(sa, q) >= st)) f.add(`A's stored record holds ${q} ${storedStage(sa, q)}, not ${st}`);
    if (storedStage(sb, q) !== undefined) f.add(`B's stored record holds ${q} ${storedStage(sb, q)} after only A played`);
  }

  // --- 3. fresh logins.
  [a, b] = await relogBoth(ctx, a, b, spec.tag, boot);
  for (const [q, st] of finals) {
    if (!((await stageOf(a, q)) >= st)) f.add(`A came back with ${q} ${await stageOf(a, q)}, not ${st}`);
    if ((await stageOf(b, q)) !== undefined) f.add(`B came back with ${q} ${await stageOf(b, q)} (A's progress)`);
  }
  const aDone = await snapshotOf(a, { quests: spec.watch });
  if (spec.afterRelog) await spec.afterRelog({ ctx, a, b, f });

  // --- 4. B plays the same line on its own copy of the world.
  await playAll(ctx, spec, 'b', b, a, f, aDone);
  for (const [q, st] of finals) assert.ok((await stageOf(b, q)) >= st, `B's ${q} reads ${await stageOf(b, q)}, not ${st}`);

  // --- 5. both final.
  await ctx.sleep(6_000);
  const [ta, tb] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  for (const [q, st] of finals) {
    if (!(storedStage(ta, q) >= st)) f.add(`A's stored ${q} is ${storedStage(ta, q)} after B played`);
    if (!(storedStage(tb, q) >= st)) f.add(`B's stored ${q} is ${storedStage(tb, q)}, not ${st}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check(spec.what);
  ctx.log(`PASS: ${spec.what}: A and B each played ${spec.steps.length} steps by real dialogue on their own world; the records and a relog kept each one's own stages`);
}
