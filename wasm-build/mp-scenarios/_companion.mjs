// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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
