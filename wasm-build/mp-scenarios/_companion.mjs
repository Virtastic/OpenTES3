// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// GO TO THE COMPANION YOU JUST RECRUITED. The claim stacks Follow on the holder's NPC, and
// an unactivated Follow stands still: aifollow.cpp activates only with the leader within
// followDistance + 384 and in sight, checked every 0.5 s on the peer. So from the claim on
// the NPC stops wandering and the recruiter's puppet copy converges on where the peer really
// has it -- which is the first moment a scenario can trust the probe. Before that it could
// not: an in-suite client runs at a fraction of 1 fps, so the pre-dialogue read was seconds
// old and the snapto landed the avatar a few slow frames later still, ~1000 u behind a
// WALKING wanderer (s114 in #112/#113: 1135 u, 1063 u; s117 in #113: 1081 u -- one
// standing still, fargoth in #111, passed). Re-reading before the dialogue could not help:
// the re-read was just as stale. In play the player walks over to the companion; this is
// that walk. Library, not a scenario (leading underscore).
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export async function goToCompanion(ctx, a, rec, start) {
  // Settled = three reads 3 s apart within 30 u. A slow client can hand back the same mirror
  // twice with no frame between, so one quiet interval proves nothing; two do.
  let at = null, quiet = 0;
  for (let i = 0; i < 20 && quiet < 2; i++) {
    await ctx.sleep(3_000);
    const q = (await probeOf(a))[rec];
    if (!q) continue;
    quiet = at && dist2(q, at) < 30 ? quiet + 1 : 0;
    at = q;
  }
  if (quiet < 2) throw new Error(`"${rec}" never held still after the recruit claim (A's copy still moving 60 s later)`);
  ctx.log(`"${rec}" settled at (${Math.round(at.x)},${Math.round(at.y)}), ${Math.round(dist2(at, start))} u from the pre-dialogue read`);
  await a.cmd(`snapto:${Math.round(at.x + 80)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
  // The avatar's teleport follows A's PlayerCellChange a few slow frames later (3-7 s in
  // #113), then AiFollow needs one of its 0.5 s checks: hold here long enough for both.
  await ctx.sleep(10_000);
  return at;
}

/** WHAT AN ACTOR'S AI STACK HOLDS, on this client: the followprobe: hook's answer for the first
 *  active actor of `rec` ("active=<type> followTargets=<n> [first=<record>/player=<bool>]
 *  pkg:<type> ..."; companion.lua mpTestFollowProbe, test builds). On a client the stack is
 *  state only (a puppet's AI is off): Follow is there while the server relays a follow claim for
 *  it (actors.lua MP_ActorAI), Combat while its holder says it fights a player. The mirror is
 *  cleared first, so the answer is this call's. */
export async function aiProbe(c, rec, timeoutMs = 20_000) {
  await c.eval('window.omw.state.followProbe = ""; 1');
  await c.cmd(`followprobe:${rec}`);
  await c.waitFor('String(window.omw.state.followProbe||"").length > 0', timeoutMs, `${c.name}: the followprobe: hook answered for "${rec}" (is it an active actor here?)`);
  return String(await c.eval('window.omw.state.followProbe'));
}
/** Polls aiProbe until `pred(answer)`; returns the last answer and whether it held. */
export async function aiProbeUntil(ctx, c, rec, pred, timeoutMs = 60_000) {
  let said = '';
  for (const until = Date.now() + timeoutMs; ;) {
    said = await aiProbe(c, rec).catch((e) => `ERR:${e.message}`);
    if (pred(said)) return { ok: true, said };
    if (Date.now() > until) return { ok: false, said };
    await ctx.sleep(1_000);
  }
}

/** THE SHARE WINDOW, by hooks (s1337's steps, which passed; a bot cannot click the window). The page keeps the row of
 *  an actor under the object's own id, never its content ref: "o:<id>", or "n:<net>" for one a script placed. */
export async function shareCount(c, rec, item) {
  const at = (await probeOf(c))[rec];
  if (!at) return -1;
  const row = JSON.parse(await c.eval('window.omw.state.containerItems||"{}"'))[at.net ? `n:${at.net}` : `o:${at.id}`];
  if (!row) return -1; // no row yet
  const all = Array.isArray(row) ? row.map((i) => [i?.id, i?.n]) : Object.entries(row);
  return all.filter(([id]) => String(id).toLowerCase() === item).reduce((n, [, k]) => n + Number(k ?? 0), 0);
}
/** Opens the share of `rec`, waits until its row holds `want` of `item`, then says each hook of `act`
 *  (share:give:<id>, share:take:<id>) and closes. The last count, whether it is `want` or not; -1 = no row came. */
export async function shareHolds(ctx, c, rec, item, want, { act = [], timeoutMs = 30_000 } = {}) {
  await c.eval('window.omw.state.barterGold = ""; 1');
  await c.cmd(`svc:open:Companion:${rec}`);
  await ctx.sleep(3_000); // the window's own answer, not the row of the last time
  const said = String(await c.eval('window.omw.state.barterGold||""'));
  if (/^(bad-mode|no-npc)/.test(said)) throw new Error(`${c.name}: no share window: ${rec} is not here (${said})`);
  let have = await shareCount(c, rec, item);
  for (const until = Date.now() + timeoutMs; have !== want && Date.now() < until;) { await ctx.sleep(1_000); have = await shareCount(c, rec, item); }
  for (const cmd of act) { await c.cmd(cmd); await ctx.sleep(400); }
  await c.cmd('svc:close:Companion');
  await ctx.sleep(4_000); // the close files the moves, and the server answers with the row
  return have;
}
