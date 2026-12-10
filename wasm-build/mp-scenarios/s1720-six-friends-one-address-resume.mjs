// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1720: SIX FRIENDS BEHIND ONE ADDRESS RESUME AFTER A RESTART (OT3-1063 finding 310, OT3-1745).
//
// Every harness client dials from the same address, which is exactly a household or a LAN party.
// A graceful restart parks a resume ticket for each, and all six redial with it at once. Before
// 0d6ab751a a resume drew on the per-IP PASSWORD budget ([limits] loginPerMinPerIp, 5 a minute),
// so the sixth got RATE, which net.lua treats as terminal: the fatal modal, no ticket fallback.
// Proof: all six rejoin by themselves, no modal, no RATE, and the server logs no auth RATE.
import assert from 'node:assert/strict';

const N = 6;

export default async function run(ctx) {
  const cs = [];
  for (let i = 0; i < N; i++) cs.push(await ctx.launchClient(`household-${i + 1}`));
  for (const [i, c] of cs.entries()) await c.waitFor('window.omw.state.state === "Joined"', 180_000, `friend ${i + 1} joined`);
  await ctx.sleep(3000); // poses reach the server, so every session is in-world (resumable)

  const before = await Promise.all(cs.map((c) => c.eval('Number(window.omw.state.reconnectTotal || 0)')));
  const back = ctx.serverRestart({ downMs: 6000 });
  await Promise.all(cs.map((c, i) => c.waitFor('window.omw.state.serverRestarting === "1"', 8000, `friend ${i + 1}: SHUTDOWN read as a restart`)));
  await back;

  for (const [i, c] of cs.entries()) {
    await c.waitFor(`Number(window.omw.state.reconnectTotal || 0) > ${before[i]}`, 30_000, `friend ${i + 1} redialled`);
    await c.waitFor('window.omw.state.state === "Joined"', 120_000, `friend ${i + 1} rejoined by itself`);
    const s = await c.eval(`({ err: window.omw.state.lastError || '', modal: !!document.getElementById('mp-error-modal') })`);
    ctx.log(`friend ${i + 1}: ${JSON.stringify(s)}`);
    assert.equal(s.modal, false, `friend ${i + 1}: the fatal modal was shown (${s.err})`);
    assert.ok(!/RATE|too many auth/i.test(s.err), `friend ${i + 1}: refused RATE on the resume (${s.err})`);
  }
  const tail = String(ctx.serverLogTail(400_000));
  const refused = tail.split('\n').filter((l) => /conn\.auth_failed/.test(l) && /RATE/.test(l));
  assert.equal(refused.length, 0, `the server refused a resume RATE:\n${refused.slice(0, 3).join('\n')}`);
  ctx.log(`ok: ${N} friends from one address resumed after a restart, none refused RATE`);
}
