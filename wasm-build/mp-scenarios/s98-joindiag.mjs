// s98: a RETAIL client joins, and says so. Boots ONE client waiting only for the engine to report a
// session state (not for Joined), then traces the session as it progresses and asserts where it
// ends. Exists because a retail client rendered fine (smoke PASS) yet never joined -- the boot
// was healthy and the failure was in the session handshake, which a boot-only check cannot
// distinguish. The trace is kept: when this fails, it is the first thing to read.
//
// S98_WALK=<seconds> (OT3-2566): afterwards the walk key goes down, 8 s after the loading screen went, and stays down that
// long. In the lab Firefox on WebGPU stopped twice at just that moment (2026-12-23, software driver) and in no start in
// which nobody walked. The run is red when the browser stops answering, no new frame comes, or the character never moved
// (then nothing was tested). A crash of Firefox is named by firefox-cdp.mjs, its dump is in harness-out/.
import assert from 'node:assert/strict';
import { LOADING_CLEAR } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
const W = { key: 'w', code: 'KeyW', keyCode: 87 };

/** What is wrong with a walk: looks = [{ s, frames, x, y } or { s, silent: true }], the first one from before the key went down. */
export function walkProblems(looks) {
  const silent = looks.find((l) => l.silent);
  if (silent) return [`the browser stopped answering ${silent.s} s after the key went down`];
  const out = [], first = looks[0];
  for (let i = 1; i < looks.length; i++) if (looks[i].frames <= looks[i - 1].frames) { out.push(`no new frame between ${looks[i - 1].s} and ${looks[i].s} s`); break; }
  const far = Math.max(...looks.map((l) => Math.hypot(l.x - first.x, l.y - first.y)));
  if (!(far >= 100)) out.push(`NOT JUDGED: the character moved ${Math.round(far)} units, so nobody walked`);
  return out;
}

export async function walk(ctx, c, seconds) {
  await c.waitFor(LOADING_CLEAR, 120_000, 'the loading screen cleared');
  const shown = Date.now();
  await c.dismissTour?.(2_000);
  await c.eval('(function(){ window.__s98 = 0; (function f(){ window.__s98++; requestAnimationFrame(f); })(); return 1; })()');
  let down = 0;
  const look = async () => {
    const s = down ? Math.round((Date.now() - down) / 1000) : 0;
    const v = await Promise.race([c.eval(`JSON.stringify([window.__s98, JSON.parse(window.omw.state.pose || '{}')])`).catch(() => null), ctx.sleep(20_000).then(() => null)]);
    if (!v) return { s, silent: true };
    const [frames, p] = JSON.parse(v);
    return { s, frames, x: p.x || 0, y: p.y || 0 };
  };
  await ctx.sleep(Math.max(0, 8_000 - (Date.now() - shown)));
  const looks = [await look()];
  down = Date.now();
  ctx.log(`the walk key goes down ${((down - shown) / 1000).toFixed(1)} s after the loading screen went, for ${seconds} s`);
  const held = c.keyHold(W, seconds * 1000).then(() => true, () => false);
  while (Date.now() - down < seconds * 1000 && !looks.at(-1).silent) { await ctx.sleep(4_000); looks.push(await look()); }
  // four seconds after the last look, like the others: a look in the same moment sees the same frame and says nothing (2026-12-24, 2,560 frames drawn and red)
  if (!looks.at(-1).silent) { await held; await ctx.sleep(4_000); looks.push(await look()); }
  ctx.log(`walk: ${looks.map((l) => (l.silent ? `${l.s}s silent` : `${l.s}s f${l.frames} ${Math.round(l.x)},${Math.round(l.y)}`)).join(' | ')}`);
  assert.deepEqual(walkProblems(looks), []);
  ctx.log(`PASS: ${seconds} s of walking, the browser draws and answers`);
}

export default async function run(ctx) {
  // retail:true -- must match s40/s41's boot, since the failure was retail-specific (the demo
  // path joins fine in ~37s).
  const c = await ctx.launchClient('diag', '', {
    retail: true,
    waitExpr: 'window.omw.state.state !== "boot"',
    waitWhat: 'the engine reported a session state',
    joinTimeoutMs: 420_000,
  });
  const deadline = Date.now() + 180_000;
  let last = null;
  let s = {};
  while (Date.now() < deadline) {
    s = await c.eval(`(() => { const o = window.omw.state; return { state: o.state, err: o.lastError,
      server: o.serverName, id: o.playerId }; })()`);
    const line = `state=${s.state} err=${s.err} server=${s.server} id=${s.id}`;
    if (line !== last) { ctx.log(line); last = line; }
    if (s.state === 'Joined' || s.state === 'Failed') break;
    await ctx.sleep(2000);
  }
  if (s.state !== 'Joined') { ctx.log('--- console tail ---'); ctx.log(c.logTail(40)); }
  assert.equal(s.state, 'Joined', `the retail client never joined (last: ${last})`);
  assert.ok(!s.err, `joined, but with an error on record: ${s.err}`);
  assert.ok(String(s.server ?? '').length > 0, 'the welcome named the server');
  assert.ok(Number(s.id) > 0, 'the welcome gave the client a player id');
  const seconds = Number(process.env.S98_WALK) || 0;
  if (seconds > 0) await walk(ctx, c, seconds);
}
