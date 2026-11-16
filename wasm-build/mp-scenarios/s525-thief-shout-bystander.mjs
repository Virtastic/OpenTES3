// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s525 (OT3-510): THE BYSTANDER HEARS "THIEF!". Theft is judged on the thief's own client, so its
// witness shouted to the thief alone. Now the thief's raise is tagged 'theft' (a witness saw it:
// the engine's 'theftseen' note), the server asks the peer, the peer's copy of the nearest NPC says 'thief', and the
// line its engine picked is relayed as ActorSay{voice, about=A}: B plays it on the puppet, A
// skips it (its own engine already played the shout). Same setup as s125.
import assert from 'node:assert/strict';

export const managedPeer = true;
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
const num = async (c, k) => Number(await c.eval(`window.omw.state.${k}||"0"`) || 0);

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
  const outside = await cellOf(a);
  for (const c of [a, b]) {
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(outside)}`, STEP, `${c.name} went inside`);
  }
  ctx.log(`both inside "${await cellOf(a)}"`);
  assert.equal(await num(a, 'bounty'), 0, 'A starts clean');
  await ctx.sleep(3_000);
  const heardBefore = await num(b, 'thiefSays');

  await a.cmd('takeowned');
  await a.waitFor('String(window.omw.state.takeOwned||"") !== ""', STEP, 'A picked something to steal');
  const what = await a.eval('window.omw.state.takeOwned');
  ctx.log(`A steals: ${what}`);
  assert.ok(!String(what).startsWith('none'), `nothing owned in this shop: ${what}`);
  await a.waitFor('Number(window.omw.state.bounty||"0") > 0', 60_000, 'A is wanted (the theft was judged)');

  const tail = () => (ctx.serverLogTail ? ctx.serverLogTail(4000) : '');
  try {
    await b.waitFor(`Number(window.omw.state.thiefSays||"0") > ${heardBefore}`, 20_000, 'B heard the witness shout "Thief!"');
  } catch (e) {
    // Which hop broke, read AFTER the wait (the tag on A's raise, the server's ask, the peer's pick).
    const t = tail();
    const reports = (t.match(/"event":"quest\.crime_client_report"[^}]*/g) || []).join(' | ') || 'none';
    const peer = (t.match(/\[mp\] thief shout[^"]*/g) || []).join(' | ') || 'none';
    throw new Error(`${e.message}\n  A's raises: ${reports}\n  server asked the peer: ${/quest\.thief_shout/.test(t)}\n  peer: ${peer}`);
  }
  assert.ok(/quest\.thief_shout/.test(tail()), 'the server asked the peer for the shout');
  await ctx.sleep(1_000);
  assert.equal(await num(a, 'thiefSays'), 0, 'A did not hear the relayed shout on top of its own');
  ctx.log(`ok: B heard ${await num(b, 'thiefSays')} thief line(s); A skipped ${await num(a, 'thiefOwnSkipped')} about itself`);
}
