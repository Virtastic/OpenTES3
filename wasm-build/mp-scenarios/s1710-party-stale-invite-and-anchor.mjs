// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1710: PARTY EDGES 300/301 IN PLAY (OT3-1746, OT3-1747). Three friends, A, B and D.
//   1. Finding 300: A (unpartied) invites B. Before B answers, D invites A and A accepts: A is now a
//      plain member of D's party. B's accept of A's stale invite is REFUSED and B stays unpartied
//      (before: B landed in D's party, which D never invited them to).
//   2. Finding 301: D (leader) syncs the party's story to A (PartySync). A leaves; D re-invites A and A
//      accepts: the party's anchor is D, not A again (before: the old anchor row silently re-applied).
// Social only; no retail data, no sim peer needed beyond the gateway default. Peer rebuild with 8e8aff5d5.
// Unrun at commit time (node --check only).
import assert from 'node:assert/strict';
import { startGatewayAndClient, addClient } from './_gateway.mjs';

const STEP = 30_000;
const GW_PORT = 19710;
export const bootTimeoutMs = 420_000;

async function ask(c, op, arg) {
  await c.eval("window.omw.state.socialResult = ''; 'cleared'");
  await c.cmd(`social:${op}:${arg}`);
  await c.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === ${JSON.stringify(op)}`, STEP, `${c.name}: ${op} answered`);
  return JSON.parse(await c.eval('window.omw.state.socialResult'));
}
const party = async (c) => JSON.parse(String(await c.eval("window.omw.state.party||'{}'")));

export default async function run(ctx) {
  const host = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'pe-a' });
  try {
    const gb = await addClient(ctx, GW_PORT, { name: 'pe-b' });
    const gd = await addClient(ctx, GW_PORT, { name: 'pe-d' });
    const a = host.client, b = gb.client, d = gd.client;
    const tag = String(ctx.runId).replace(/[^a-z0-9]/gi, '').slice(-6);
    const A = `pa${tag}`, B = `pb${tag}`, D = `pd${tag}`;
    for (const [c, h] of [[a, A], [b, B], [d, D]]) {
      await c.cmd(`profile:${h}@example.com:${h}`);
      await c.waitFor('window.omw.state.profileOk !== undefined', STEP, `${h} profile answered`);
      await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${h} joined`);
    }

    // --- 1. finding 300.
    assert.ok((await ask(a, 'PartyInvite', B)).ok, 'A invites B');
    await b.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, 60_000, 'B got A\'s invite');
    const fromA = JSON.parse(await b.eval("window.omw.state.partyInvites||'[]'"))[0].acct;
    assert.ok((await ask(d, 'PartyInvite', A)).ok, 'D invites A');
    await a.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, 60_000, 'A got D\'s invite');
    const fromD = JSON.parse(await a.eval("window.omw.state.partyInvites||'[]'"))[0].acct;
    assert.ok((await ask(a, 'PartyAccept', fromD)).ok, 'A joins D\'s party');
    for (const c of [a, d]) await c.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${c.name} sees D's party of two`);
    const late = await ask(b, 'PartyAccept', fromA);
    assert.equal(late.ok, false, 'B\'s accept of a stale invite from a non-leader must be refused (finding 300)');
    await new Promise((r) => setTimeout(r, 3000));
    assert.equal(((await party(b)).members || []).length, 0, 'B is in no party');
    assert.equal(((await party(d)).members || []).length, 2, 'D\'s party is still two');
    ctx.log('ok: finding 300, the stale invite was refused');

    // --- 2. finding 301.
    const acctA = fromA; // A's wire id, as B's invite row named it
    const sync = await ask(d, 'PartySync', acctA);
    assert.ok(sync.ok, `PartySync refused: ${sync.detail}`);
    await d.waitFor(`((JSON.parse(window.omw.state.party||'{}').phase||{}).anchorName) === ${JSON.stringify(A)}`, STEP, 'A is the anchor');
    assert.ok((await ask(a, 'PartyLeave', '')).ok, 'A leaves');
    await d.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 0`, STEP, 'a party of one disbands');
    assert.ok((await ask(d, 'PartyInvite', A)).ok, 'D re-invites A');
    await a.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, 60_000, 'A got the re-invite');
    assert.ok((await ask(a, 'PartyAccept', JSON.parse(await a.eval("window.omw.state.partyInvites||'[]'"))[0].acct)).ok, 'A rejoins');
    await d.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, 'D sees A back');
    await d.waitFor(`((JSON.parse(window.omw.state.party||'{}').phase||{}).anchorName) === ${JSON.stringify(D)}`, STEP, 'the anchor is D, not A again (finding 301)');
    ctx.log('ok: finding 301, the re-invited ex-anchor is not the anchor');
  } finally {
    host.stop();
  }
}
