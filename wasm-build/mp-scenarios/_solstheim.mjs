// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-646: shared steps for the Bloodmoon main-quest beats s720-s726 (two players: A plays the
// beat, B stands beside A without it, then B plays the same beat). Library, not a scenario
// (leading underscore). Built only from hooks and helpers other scenarios already use, named
// beside each one: the quest bot (_dialogue.mjs), scriptMove (_contract.mjs, s484/s486), the
// facts listing (_phase.mjs, s462), the stored records (_journey.mjs, s445), bot:msgbox (s450).
// Ids only: no dialogue or journal text from the game is copied here.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT, factsOf, realTables } from './_phase.mjs';
import { STEP, docByGlobal, hasExpr, pick } from './_journey.mjs';
import { bot, choose, goodbye, pickTopic, stageExpr, stageOf, talkTo, teachTopic } from './_dialogue.mjs';
import { MARK, scriptMove, seam } from './_contract.mjs';

export { MARK, seam };
export const BLOODMOON = RETAIL && existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'));
/** Logs the SKIP and returns true when Bloodmoon.esm (and Morrowind.esm) are absent. */
export function skipWithoutBloodmoon(ctx) {
  if (BLOODMOON) return false;
  ctx.log('SKIP: Morrowind.esm + Bloodmoon.esm required in play/mwdata');
  return true;
}
/** The scanner's real tables for the server (phase-refs.json etc.), as s445/s462. */
export const tablesEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const acct = (ctx, label) => `${label}-${ctx.runId}`;

/** Two characters booted into `cell` (?start=), journals synced, the room simulated by the peer,
 *  each marked with its own story global (MARK = FreedSlavesCounter) so the server's stored
 *  records can be told apart (s445). Returns [a, b]. */
export async function pairIn(ctx, cell, tag, marks) {
  const boot = { ...BOOT, startCell: cell };
  const a = await ctx.launchClient(`${tag}-a`, '', boot);
  const b = await ctx.launchClient(`${tag}-b`, '', boot);
  for (const [c, m] of [[a, marks[0]], [b, marks[1]]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: "${cell}" is simulated (puppetedActors; cell "${await c.eval('String(window.omw.state.cell||"")')}")`);
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: marker global set`);
  }
  return [a, b];
}

/** Waits for the engine journal to read `quest` `n`; the failure says what it reads instead. */
export async function stageIs(c, quest, n, what, ms = STEP) {
  try { await c.waitFor(stageExpr(quest, n), ms, what); }
  catch (e) { throw new Error(`${c.name}: ${what}: ${quest} reads ${JSON.stringify(await stageOf(c, quest))}, not ${n} (${e.message.split('\n')[0]})`); }
}
/** A hook-set earlier stage, logged as a seam (the beat it stands for is not played here). */
export async function seamStage(ctx, c, quest, n, why) {
  seam(ctx, c, `${quest} ${n} set with quest: (${why})`);
  await c.cmd(`quest:${quest}:${n}`);
  await stageIs(c, quest, n, `the quest: hook did not land`);
}
/** A hook-set story global, logged as a seam. */
export async function seamGlobal(ctx, c, name, v, why) {
  seam(ctx, c, `${name} = ${v} set with gvar: (${why})`);
  await c.cmd(`gvar:${name}:${v}`);
  await c.waitFor(hasExpr('globalVars', name, v), STEP, `${c.name}: gvar:${name}:${v} did not land`);
}
/** The globals mirror, lower-cased names -> values, for the named ones only. */
export async function globalsOf(c, names) {
  const g = JSON.parse(await c.eval('window.omw.state.globalVars||"{}"'));
  return Object.fromEntries(names.map((n) => [n.toLowerCase(), pick(g, n) ?? 0]));
}

/** Into an interior through an MWScript PositionCell run on the nearest ref of `via` in the cell
 *  the player stands in (the mwscript: hook, scriptMove: s484/s486/s460). */
export const goInto = (ctx, c, via, cell, at) => scriptMove(ctx, c, via,
  `Player->PositionCell ${Math.round(at.x)} ${Math.round(at.y)} ${Math.round(at.z)} 0 ${JSON.stringify(cell)}`,
  new RegExp(`^${cell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), `placed in ${cell}`);
/** Out to an exterior position (Player->Position moves to the exterior cell at those coordinates). */
export const goOut = (ctx, c, via, at, cellKey) => scriptMove(ctx, c, via,
  `Player->Position ${Math.round(at.x)} ${Math.round(at.y)} ${Math.round(at.z)} 0`,
  new RegExp(`^${cellKey}$`), `placed outside in ${cellKey}`);

// ---------------------------------------------------------------- the server's records
/** The stored character marked `mark` (players.db, read-only). */
export async function storedOf(ctx, mark) {
  const d = await docByGlobal(ctx, MARK, mark);
  assert.ok(d, `the server's record of the character marked ${MARK} = ${mark} was not found`);
  return d;
}
export const storedStage = (d, quest) => pick(d?.journal ?? {}, quest);
export const storedSpells = (d) => (d?.spells ?? []).map((s) => String(typeof s === 'string' ? s : s?.id ?? '').toLowerCase());
export const storedGlobal = (d, name) => pick(d?.globals ?? {}, name);

/** The refKeys of `cellKey` (case-insensitive) on which the character holds a fact of type `t`
 *  (GET /admin/api/facts, the s462 shape: cells -> facts -> {refKey, fact: {t}}). */
export async function factSet(ctx, token, label, cellKey, t) {
  const f = await factsOf(ctx, token, acct(ctx, label));
  const s = new Set();
  for (const c of f?.cells ?? []) {
    if (String(c.cellKey).toLowerCase() !== String(cellKey).toLowerCase()) continue;
    for (const x of c.facts ?? []) if (x.fact?.t === t) s.add(x.refKey);
  }
  return s;
}
/** The wire refKeys of the refs in `cellKey` whose base record runs one of `scripts`
 *  (script-classes.json attachedTo; phase-refs.json), as s462's refsRunning. [] without tables. */
export function refsRunning(cellKey, scripts) {
  const d = realTables();
  if (!d) return [];
  const classes = JSON.parse(readFileSync(join(d, 'script-classes.json'), 'utf8'));
  const ids = new Set(scripts.flatMap((s) => classes[s]?.attachedTo ?? []).map((id) => String(id).toLowerCase()));
  const all = JSON.parse(readFileSync(join(d, 'phase-refs.json'), 'utf8'));
  const refs = Object.entries(all).find(([c]) => c.toLowerCase() === String(cellKey).toLowerCase())?.[1] ?? {};
  return Object.entries(refs).filter(([, r]) => ids.has(String(r.id).toLowerCase()))
    .map(([k]) => { const [, n, i] = /^c:(\d+):(\d+)$/.exec(k); return `c:${n}:${Number(i) + 1}`; });
}
/** The wire refKeys of every phase-relevant ref of record `recordId` in `cellKey`. */
export function refsOf(cellKey, recordId) {
  const d = realTables();
  if (!d) return [];
  const all = JSON.parse(readFileSync(join(d, 'phase-refs.json'), 'utf8'));
  const refs = Object.entries(all).find(([c]) => c.toLowerCase() === String(cellKey).toLowerCase())?.[1] ?? {};
  return Object.entries(refs).filter(([, r]) => String(r.id).toLowerCase() === String(recordId).toLowerCase())
    .map(([k]) => { const [, n, i] = /^c:(\d+):(\d+)$/.exec(k); return `c:${n}:${Number(i) + 1}`; });
}

// ---------------------------------------------------------------- script message boxes (s450)
/** The script message box on screen: { msgbox, msgboxText, msgboxButtons } (bot:msgbox). */
export const boxOf = (c) => bot(c, 'msgbox', { what: 'the message box on screen' });
/** Waits for a message box with `buttons` buttons (any count when null); its report, or null. */
export async function waitBox(ctx, c, { buttons = null, ms = 30_000 } = {}) {
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(500)) {
    const r = await boxOf(c);
    if (r.msgbox && (buttons === null || (r.msgboxButtons ?? []).length === buttons)) return r;
  }
  return null;
}
/** Press button `n` (GetButtonPressed's numbering) of the box on screen by its click event. */
export const pressBox = (c, n) => bot(c, `msgbox:${Number(n)}`, { what: `message box button ${n}` });

/** Waits for the stored record to say what `pred(doc)` wants; returns the last doc either way. */
export async function storedUntil(ctx, mark, pred, ms = 20_000) {
  let d = null;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) {
    d = await docByGlobal(ctx, MARK, mark);
    if (d && pred(d)) return d;
  }
  return d;
}

// ---------------------------------------------------------------- one conversation, every line named
/** OT3-1030 (s1220-s1222): converse() with the GREETING checked too. Opens one conversation with
 *  `npc`; when `greeting` is given, the INFO that greeted must be it (a greeting whose result says
 *  Goodbye closes the window: then `steps` must be empty). Then `steps` in the same conversation:
 *  `{ topic, info }` asks a topic and wants INFO `info`; `{ choice, info }` answers the open menu.
 *  A topic the NPC does not offer is taught with topic: and the conversation reopened (logged, as
 *  converse); the reopened greeting is not checked again. Every `info` is also pinned against the
 *  ESMs by the scenario's plan test (server/test/bloodmoon-lines.test.ts, LINES). */
export async function talkLines(ctx, c, npc, { greeting = null, steps = [], side = 0, keepOpen = false, firstTalk = false } = {}) {
  const granted = () => c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `${c.name} was not granted a conversation with ${npc}`);
  // firstTalk: a conversation the NPC's own ForceGreeting opened is taken as the talk (talkTo).
  let r = await talkTo(ctx, c, npc, { side, firstTalk });
  if (greeting !== null) {
    const got = [String(r.info), ...(Array.isArray(r.responses) ? r.responses.filter((x) => x && x.type !== 'voice').map((x) => String(x.info)) : [])];
    assert.ok(r.adopted || got.includes(String(greeting)), `${c.name}: ${npc} greeted with INFO ${r.info}, not ${greeting} (responses ${JSON.stringify(r.responses)})`);
    if (r.adopted) ctx.log(`  (${c.name}: ${npc}'s conversation was already open (a ForceGreeting): its greeting INFO is not in the report)`);
  }
  if (steps.length === 0) { if (!keepOpen) await goodbye(c).catch(() => {}); return r; }
  await granted();
  for (const s of steps) {
    if (s.topic) {
      if (!(r.topics ?? []).includes(s.topic)) {
        ctx.log(`  (${c.name}: ${npc} does not offer "${s.topic}" (offered ${JSON.stringify(r.topics)}): taught with topic: and the conversation reopened)`);
        await goodbye(c).catch(() => {});
        await teachTopic(c, s.topic);
        r = await talkTo(ctx, c, npc, { side });
        await granted();
      }
      r = await pickTopic(c, s.topic, { expectInfo: s.info ?? null });
    } else if (s.choice !== undefined) {
      assert.ok(r.inChoice || (r.choices ?? []).length > 0, `${c.name}: ${npc} opened no choice menu before choice ${s.choice} (info ${r.info}, responses ${JSON.stringify(r.responses)})`);
      r = await choose(c, s.choice, { expectInfo: s.info ?? null });
    }
  }
  if (!keepOpen) await goodbye(c).catch(() => {});
  return r;
}
/** The engine's value of story global `name` (0 when the mirror has none: the content default). */
export async function gOf(c, name) { return Number((await globalsOf(c, [name]))[name.toLowerCase()] ?? 0); }
/** Waits for the engine's global `name` to read `v`; the failure says what it reads. */
export async function globalIs(c, name, v, what, ms = STEP) {
  const expr = `(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g){if(k.toLowerCase()===${JSON.stringify(name.toLowerCase())})return Number(g[k])===${Number(v)};}return ${Number(v)}===0;})()`;
  try { await c.waitFor(expr, ms, what); }
  catch (e) { throw new Error(`${c.name}: ${what}: ${name} reads ${await gOf(c, name)}, not ${v} (${e.message.split('\n')[0]})`); }
}

export function noLuaErrors(...clients) {
  const errs = clients.flatMap((c) => c.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
}
