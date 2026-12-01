// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Shared steps for the OT3-1030 game-system scenarios s1240-s1259 (two players, a system each:
// training, crime and fines, Mark/Recall, the guild guide...). Library, not a scenario (leading
// underscore). Each scenario proves its system on three readings: this client's engine, the other
// client's view, and the server's stored record; then again after a relog and a server restart.
// WRITTEN WITHOUT A RUN: every step here is built from mirrors and hooks the neighbours already use
// (named beside each one).
import assert from 'node:assert/strict';
import { STEP, LONG, docByGlobal, hasExpr, pick, srvMatching } from './_journey.mjs';

/** A story global no system under test reads (s728, _contract.mjs): tells the stored records apart. */
export const MARK = 'FreedSlavesCounter';

/** Mark this client's character with `value` (gvar:, the globals mirror; s728). */
export async function markAs(c, value) {
  await c.cmd(`gvar:${MARK}:${value}`);
  await c.waitFor(hasExpr('globalVars', MARK, value), STEP, `${c.name}: marker global ${MARK} = ${value}`);
}

/** The stored character marked `value` (players.db; the write-behind lags a few s). */
export async function recordOf(ctx, value, ms = 20_000) {
  let d = await docByGlobal(ctx, MARK, value);
  for (const until = Date.now() + ms; !d && Date.now() < until;) { await ctx.sleep(1_000); d = await docByGlobal(ctx, MARK, value); }
  assert.ok(d, `the stored record marked ${MARK} = ${value} was not found`);
  return d;
}

/** Polls the stored record marked `value` until `pred(doc)`; the last doc either way. */
export async function recordUntil(ctx, value, pred, ms = 40_000) {
  let d = await recordOf(ctx, value);
  for (const until = Date.now() + ms; !pred(d) && Date.now() < until;) { await ctx.sleep(2_000); d = await recordOf(ctx, value); }
  return d;
}

/** How many of `id` a stored record's pack holds (s431's invCount). */
export const invCount = (doc, id) => (doc?.inventory ?? [])
  .filter((i) => String(i.id).toLowerCase() === String(id).toLowerCase()).reduce((s, i) => s + Number(i.n || 0), 0);

/** A stored record's skill base (doc.stats.skills, s431). NaN when absent. */
export const storedSkill = (doc, id) => Number(pick(doc?.stats?.skills ?? {}, id) ?? NaN);

/** The Training window lists skills by NAME ("Long Blade", "Hand-to-hand", lower-cased by the
 *  bot); bot:train: and skillof: take the engine's skill ID ("longblade", "handtohand"). */
export const skillIdOf = (name) => String(name).toLowerCase().replace(/[^a-z]/g, '');

/** A skill's base on this engine (skillof:, s431's reader). */
export async function skillOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.skillOf = null; 'cleared';");
  await c.cmd(`skillof:${id}`);
  await c.waitFor("typeof window.omw.state.skillOf === 'string'", 15_000, `${c.name}: skillof:${id} answered`);
  return Number(await c.eval('window.omw.state.skillOf'));
}

/** The game clock this engine shows, absolute hours (world.lua's gameTime mirror). */
export const clockOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"'))).abs);

/** The server's bounty on this character as the client mirrors it (quests.lua; s182/s652). */
export const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);

/** The player's login name on this server (the harness appends the run id to the label). */
export const nameOf = (ctx, label) => `${label}-${ctx.runId}`;

/** The server lines that would mean an honest act was taken for cheating (refusal, rubber-band,
 *  kick, anomaly, implausible), restricted to entries naming one of `names`. */
export const NOISE = /refus|rubber|kick|anomal|implausible/i;
export function noiseFor(ctx, names, re = NOISE) {
  return srvMatching(ctx, re).filter((e) => { const s = JSON.stringify(e); return names.some((n) => s.includes(n)); });
}

/** A SIGTERM server restart (a deploy; s242, s178): every client notices, redials and is Joined
 *  again by itself; `puppets` also waits for the cell's actors to come back (the managed peer). */
export async function restartAndRejoin(ctx, clients, { downMs = 4_000, puppets = true } = {}) {
  const before = await Promise.all(clients.map(async (c) => Number(await c.eval('window.omw.state.reconnectTotal||0'))));
  await ctx.serverRestart({ downMs });
  for (const [i, c] of clients.entries()) {
    await c.waitFor(`Number(window.omw.state.reconnectTotal || 0) > ${before[i]}`, LONG, `${c.name} noticed the restart and redialled`);
    await c.waitFor('window.omw.state.state === "Joined"', 180_000, `${c.name} rejoined by itself after the restart`);
    if (puppets) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets its cell again (the server's peer is back)`);
  }
  await ctx.sleep(5_000); // the join record (bounty, inventory grant, mark) lands after Joined
}
