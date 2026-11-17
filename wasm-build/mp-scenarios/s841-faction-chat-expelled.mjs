// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s841: A FACTION HAS ITS OWN CHAT CHANNEL, AND AN EXPELLED MEMBER LOSES IT (OT3-650, the
// OT3-424 decision: "faction chat channels per in-game guild membership").
//   1. A and B join the Fighters Guild (the faction: hook, what PCJoinFaction does). Each page's
//      factionChannels mirror then lists the guild, named from the game data with the rank name.
//   2. A speaks on the guild's tab (chatx:faction:<id>:<text>): B's feed holds the line on the
//      faction channel, with the faction and A's rank on it.
//   3. B is expelled (the factionexpel: hook, what PCExpell does). B's mirror loses the channel,
//      A's next line does not reach B, and B's own line is refused ("not a member").
// THE HOOKS, plainly: joining and expelling are test hooks (no driver can click dialogue yet,
// OT3-404); the chat is the real page command.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: types.NPC.expel is what PCExpell does and the
// quests.lua faction diff reports it as FactionUpdate{expelled=true}; under [limits] harness the
// server takes the declared join without the plausibility check.
// RETAIL DATA (the faction records) + an engine baked with TEST_HOOKS=1. Unrun at commit time
// (node --check only).
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
const STEP = 30_000;
const FACTION = 'fighters guild';
const FC = "JSON.parse(window.omw.state.factionChannels||'[]')";
const hasChannel = `${FC}.some(function(c){ return String(c.id).toLowerCase() === ${JSON.stringify(FACTION)}; })`;
const say = (c, text) => c.eval(`window.omw.send(${JSON.stringify(`chatx:faction:${FACTION}:${text}`)})`);
const lineOn = (text) => `(JSON.parse(window.omw.state.chatLog||'[]')).filter(function(l){ return l && l.channel === 'faction' && l.text === ${JSON.stringify(text)}; })`;
const serverSaid = (re) => `(JSON.parse(window.omw.state.chatLog||'[]')).some(function(l){ return l && l.channel === 'server' && ${re}.test(l.text||''); })`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('fc-a', '', BOOT);
  const b = await ctx.launchClient('fc-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);
    await c.cmd(`faction:${FACTION}:1`);
    await c.waitFor(hasChannel, STEP, `${c.name}: the ${FACTION} channel was never offered (FactionChannels after the join)`);
  }
  const row = JSON.parse(await a.eval(`JSON.stringify(${FC}.find(function(c){ return String(c.id).toLowerCase() === ${JSON.stringify(FACTION)}; }))`));
  assert.equal(row.name, 'Fighters Guild', `the channel is named from the game data (${JSON.stringify(row)})`);
  assert.equal(row.rank, 1);
  assert.ok(String(row.rankName || '') !== '', `the rank is named from the game data (${JSON.stringify(row)})`);
  ctx.log(`ok: both see the channel: ${row.name}, rank ${row.rank} (${row.rankName})`);

  const first = `to the guild ${Date.now() % 100000}`;
  await say(a, first);
  await b.waitFor(`${lineOn(first)}.length > 0`, STEP, 'B heard A on the Fighters Guild channel');
  const got = JSON.parse(await b.eval(`JSON.stringify(${lineOn(first)}[0])`));
  assert.equal(String(got.faction).toLowerCase(), FACTION);
  assert.equal(got.rank, 1, 'the line carries the speaker\'s rank');
  ctx.log('ok: a guild line reached the other member with the faction and the rank');

  await b.cmd(`factionexpel:${FACTION}`);
  await b.waitFor(`!(${hasChannel})`, STEP, 'B was expelled but still has the channel (FactionChannels)');
  const second = `after the expulsion ${Date.now() % 100000}`;
  await say(a, second);
  await a.waitFor(`${lineOn(second)}.length > 0`, STEP, 'A\'s own copy of the second line');
  await ctx.sleep(3_000);
  assert.equal(Number(await b.eval(`${lineOn(second)}.length`)), 0, 'an expelled member still hears the guild channel');
  await say(b, 'let me back in');
  await b.waitFor(serverSaid('/not a member/i'), STEP, 'B\'s line on the channel was not refused');
  await ctx.sleep(2_000);
  assert.equal(Number(await a.eval(`${lineOn('let me back in')}.length`)), 0, 'an expelled member\'s line reached the guild');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the guild has its channel; an expelled member loses it both ways');
}
