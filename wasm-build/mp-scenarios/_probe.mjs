// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A PICK THAT WAITS. Scenarios used to read the actor probe once, right after
// `puppetedActors > 0` first turned true, and choose a mark from it; the probe fills over the
// frames that follow, and a client at a few seconds a frame handed back an empty or partial
// one -- 'need a living NPC both see' on a scenario that had passed ten sweeps (#130 s114,
// #132 s119). Read again until the pick lands or the budget is spent; the last probes are
// returned either way, so a failure can still say what each client saw.
export async function pickUntil(ctx, read, pick, timeoutMs = 60_000, everyMs = 2_000) {
  let probes = [], found;
  for (const by = Date.now() + timeoutMs; ;) {
    probes = await read();
    found = pick(...probes);
    if (found || Date.now() >= by) return { found, probes };
    await ctx.sleep(everyMs);
  }
}

// THE AVATAR IS WHERE WE ARE (OT3-300). In the replay model the server accepts the peer's pose
// and hands it back (PlayerStateBatch), so a fresh small selfDivergence proves the avatar rules
// our pose. In the WoW model ([limits] clientAuthority, the default since 1.7.0) the server never
// accepts the peer's pose (connection.ts handleAvatarMoveBatch) and sends the owner no batch
// except on a refused move: selfDivergence is never written and that wait can only time out
// (s138 in target-6). There the avatar is placed from our accepted poses; the one thing a
// scenario can see is the peer's '[mp] avatar #<id> follow-teleport to (x,y,z) ok=true' after
// a cell change. A same-cell snap logs nothing: then the wait is a fixed settle. `at` = {x, y, r}
// also requires our own pose within r of (x, y). Returns { wow, via }.
export async function avatarRules(ctx, c, ms, label, { at = null, divergence = 96, near = 512, settleMs = 10_000 } = {}) {
  const atExpr = at ? `(function(){ var p = JSON.parse(window.omw.state.pose||"null"); return !!p && Math.hypot(p.x - (${Math.round(at.x)}), p.y - (${Math.round(at.y)})) < ${at.r}; })()` : 'true';
  await c.waitFor(`window.omw.state.clientAuthority === 'true' || window.omw.state.clientAuthority === 'false'`, Math.min(ms, 30_000), 'the movement model is known');
  const wow = (await c.eval("String(window.omw.state.clientAuthority||'')")) === 'true';
  if (!wow) {
    await c.eval("if (window.omw.state) window.omw.state.selfDivergence = null; 'cleared';");
    await c.waitFor(`${atExpr} && typeof window.omw.state.selfDivergence === "string" && Number(window.omw.state.selfDivergence) < ${divergence}`, ms, label);
    return { wow, via: 'divergence' };
  }
  if (at) await c.waitFor(atExpr, ms, label);
  let id = null;
  try {
    for (const line of String(ctx.serverLogTail(100_000)).split('\n')) {
      if (line.includes('"player.authed"') && line.includes(`"name":${JSON.stringify(c.name)}`)) {
        const m = /"id":(\d+)/.exec(line); if (m) id = m[1];
      }
    }
  } catch { /* no server log: match any avatar */ }
  const re = new RegExp(`\\[mp\\] avatar #${id ?? '\\d+'} follow-teleport to \\((-?\\d+),(-?\\d+),(-?\\d+)\\) ok=true`, 'g');
  for (const by = Date.now() + settleMs; ;) {
    const me = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
    if (me) {
      let peer = '';
      try { peer = String(ctx.peerLogFull?.() ?? ''); } catch { /* no peer log: settle */ }
      for (const m of peer.matchAll(re)) {
        if (Math.hypot(Number(m[1]) - me.x, Number(m[2]) - me.y, Number(m[3]) - me.z) <= near) return { wow, via: 'follow-teleport' };
      }
    }
    if (Date.now() >= by) return { wow, via: 'settle' };
    await ctx.sleep(1_000);
  }
}

/** UP, AND LEFT THERE. The server can answer one death twice, 0.3 s apart (s170 on update 1, finding 2807): whoever snapped at
 *  the first health above 0 was put back by the second answer. After a respawn, before the first move: true once the pose has
 *  stood still for `stillMs` (a swimmer bobs, so 60 units), false when it never did within `ms`; that is said, and no fault here. */
export async function settledAfterRespawn(ctx, c, { stillMs = 2_000, ms = 20_000, every = 250 } = {}) {
  let from = null, since = Date.now(), moves = 0;
  for (const by = Date.now() + ms; Date.now() < by; await ctx.sleep(every)) {
    const at = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
    if (!at || !from || Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z) > 60) {
      if (at && from) moves++;
      from = at; since = Date.now();
    } else if (Date.now() - since >= stillMs) {
      if (moves) ctx.log(`  ${c.name}: moved ${moves} more time(s) after standing up, still now`);
      return true;
    }
  }
  ctx.log(`  ${c.name}: not still for ${stillMs} ms within ${ms / 1000} s of standing up; going on`);
  return false;
}

/** A snap into another outdoor cell, up to `tries` times. More than one only for the first move after a respawn: the second answer
 *  to a death puts the body back into the old cell; anywhere else a move the server undoes is a fault. Every snap that did not hold
 *  is said. Returns how many it took, or 0 when the last did not hold either: the caller's own wait then fails. */
export async function snapAcross(ctx, c, { x, y, z }, label, { tries = 1, waitMs = 10_000, holdMs = 1_500 } = {}) {
  const there = `(function(){ var p = JSON.parse(window.omw.state.pose || "null"); return !!p && Math.floor(p.x / 8192) === ${Math.floor(x / 8192)} && Math.floor(p.y / 8192) === ${Math.floor(y / 8192)}; })()`;
  for (let n = 1; n <= tries; n++) {
    await c.cmd(`snapto:${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
    const came = await c.waitFor(there, waitMs, 'the new cell').then(() => true, () => false);
    if (came) { await ctx.sleep(holdMs); if (await c.eval(there)) return n; }
    ctx.log(`  ${c.name} ${label}: snap ${n} of ${tries} ${came ? 'landed, and the body was put back' : `did not land within ${waitMs / 1000} s`}; pose ${await c.eval('window.omw.state.pose')}`);
  }
  return 0;
}
