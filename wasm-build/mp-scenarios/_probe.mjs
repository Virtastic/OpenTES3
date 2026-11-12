// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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
