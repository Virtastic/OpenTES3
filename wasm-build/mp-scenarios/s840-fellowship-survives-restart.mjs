// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s840: A FELLOWSHIP IS A GROUP THAT LASTS (OT3-650, the OT3-424 decision).
//   1. A founds a fellowship from the Social window's command (social:FellowshipCreate:<name>);
//      the page's fellowship mirror shows it with A as leader.
//   2. A invites B by username; B's mirror lists the invite, B joins by its id; both rosters
//      show the two of them, both online.
//   3. B talks on the fellowship channel (chatx:fellowship::<text>): A hears it on that channel.
//   4. DEPLOY: A logs out, the server is restarted on the same data, B rejoins by itself and A
//      logs in again in a fresh browser; the fellowship comes back from the social store with the same name, the same leader and the
//      same two members, and the line B said before the restart is replayed to A.
//   5. B leaves: A's roster drops to one at once.
// Free data is enough (nothing is simulated). Needs an engine bake (client Lua) and the server
// with OT3-650. Unrun at commit time (node --check only).
import assert from 'node:assert/strict';

export const timeoutMs = 10 * 60_000;
const STEP = 30_000;
const LONG = 180_000;
const FS = "JSON.parse(window.omw.state.fellowship||'{}')";
const say = (c, channel, to, text) => c.eval(`window.omw.send(${JSON.stringify(`chatx:${channel}:${to}:${text}`)})`);
const result = async (c, op) => {
  await c.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === ${JSON.stringify(op)}`, STEP, `${c.name}: ${op} was answered`);
  return JSON.parse(await c.eval('window.omw.state.socialResult'));
};
const heardOn = (channel, text) => `(JSON.parse(window.omw.state.chatLog||'[]')).some(function(l){ return l && l.channel === ${JSON.stringify(channel)} && l.text === ${JSON.stringify(text)}; })`;

export default async function run(ctx) {
  const a = await ctx.launchClient('fel-a', '');
  const b = await ctx.launchClient('fel-b', '');
  for (const c of [a, b]) await c.waitFor("window.omw.state.state === 'Joined'", LONG, `${c.name}: joined`);
  // OT3-650: the invite resolves the player's NAME (social.ts targetAcct -> roster.findByName), which
  // the page keeps as window.__omwSelfName (s845, s650, s370, s654 invite or mail by it). The old
  // read, profileUsername || selfName, is the onboarding handle a harness account never sets and a
  // mirror no script writes: both tries of d28601ee stopped here (opentes3-work/diag/s840.md).
  const nameB = String(await b.eval("window.omw.state.profileUsername || window.__omwSelfName || ''"));
  assert.ok(nameB !== '', 'B has a name to be invited by (profileUsername or __omwSelfName)');
  const title = `Tea ${String(ctx.runId).replace(/[^A-Za-z0-9]/g, '').slice(-8) || 'Drinkers'}`;

  // 1. Found it.
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:FellowshipCreate:${title}`);
  const made = await result(a, 'FellowshipCreate');
  assert.equal(made.ok, true, `FellowshipCreate refused: ${made.detail}`);
  await a.waitFor(`${FS}.id > 0 && ${FS}.youLead === true`, STEP, 'A sees the new fellowship and leads it');
  const fid = Number(await a.eval(`${FS}.id`));

  // 2. Invite and join.
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:FellowshipInvite:${nameB}`);
  const inv = await result(a, 'FellowshipInvite');
  assert.equal(inv.ok, true, `FellowshipInvite refused: ${inv.detail}`);
  await b.waitFor(`(${FS}.invites||[]).some(function(i){ return i.id === ${fid}; })`, STEP, 'B sees the invite in the fellowship mirror');
  await b.cmd(`social:FellowshipAccept:${fid}`);
  for (const c of [a, b]) {
    await c.waitFor(`${FS}.id === ${fid} && (${FS}.members||[]).length === 2 && ${FS}.online === 2`, STEP, `${c.name}: the roster shows both members online`);
  }
  ctx.log('ok: founded, invited, joined; both rosters show two online');

  // 3. The channel.
  const line = `kettle ${Date.now() % 100000}`;
  await say(b, 'fellowship', '', line);
  await a.waitFor(heardOn('fellowship', line), STEP, 'A heard B on the fellowship channel');
  ctx.log('ok: the fellowship channel carries a line');

  // 4. Restart. A logs out first and comes back in a FRESH browser afterwards, so a fellowship
  //    line in A's feed can only be the server's replay (the engine keeps its own chat buffer
  //    across a reconnect, which would make a rejoined client's feed prove nothing).
  a.close();
  const beforeB = Number(await b.eval('window.omw.state.reconnectTotal || 0'));
  await ctx.serverRestart({ downMs: 4_000 });
  await b.waitFor(`Number(window.omw.state.reconnectTotal || 0) > ${beforeB}`, LONG, 'B redialled after the restart');
  await b.waitFor("window.omw.state.state === 'Joined'", LONG, 'B rejoined after the restart');
  const a2 = await ctx.launchClient('fel-a', '');
  await a2.waitFor("window.omw.state.state === 'Joined'", LONG, 'A logged in again after the restart');
  for (const c of [a2, b]) {
    await c.waitFor(`${FS}.id === ${fid} && (${FS}.members||[]).length === 2`, STEP, `${c.name}: the fellowship came back from the store after the restart`);
  }
  assert.equal(String(await a2.eval(`${FS}.name`)), title, 'the name survived the restart');
  assert.equal(await a2.eval(`${FS}.youLead === true`), true, 'A still leads after the restart');
  await a2.waitFor(heardOn('fellowship', line), STEP, 'the fellowship line said before the restart was replayed to A');
  ctx.log('ok: the restart kept the roster, the leader and the channel scrollback');

  // 5. Leave.
  await b.cmd('social:FellowshipLeave:');
  await b.waitFor(`(${FS}.id||0) === 0`, STEP, 'B is out');
  await a2.waitFor(`(${FS}.members||[]).length === 1`, STEP, 'A sees B leave at once');
  const errs = a2.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a fellowship keeps its roster and its channel across a restart');
}
