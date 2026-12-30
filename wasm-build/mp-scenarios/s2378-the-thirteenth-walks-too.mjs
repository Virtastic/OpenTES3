// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2378: ON A FAST COMPUTER THE THIRTEENTH WALKS TOO (finding 1912, OT3-2996), [limits] lodNearRoomAvatars = 40. CROWD bots with faces and clothes (bots/soak.ts) walk about in the middle of Seyda Neen,
// all of them near A, who stands in the street. Every five seconds a line: how many the page walks, its frames a second, its own time a frame, its view distance.
//   OFF (0, the control, what players have): never more than NEAR = 12, for OFF_MS. Fewer than twelve, or more, and the part is NOT JUDGED.
//   ON: more than twelve in at least half of the lines of the second half of ON_MS, never more than 40; and over the last minutes the page still makes MIN_FPS = 48 frames a second or as many as without the switch.
// RED: nobody more is walked by a page that makes FAST = 58 frames; or the page walks them and gets slow. A computer that does not make 58 with twelve walked says NOTHING: NOT JUDGED (that is what the
// setting is made for). So: the graphics card, one lane, an idle machine. The table is for reading: do the walked people and the view distance take the spare time from each other in turns?
// THE SWITCH IS ON ot3-jan-walk AND NOT YET HERE: until then the scenario is a SKIP, and red when it is named (S2378_ONLY=191201).
// NOT PLAYED: a middling computer (the finding wants one seen as well), a crowd that leaves, what one of them costs (s43 with S43_NEAR_MAX).
// server/test/s2378plan.test.ts has the judging. RETAIL DATA + managed peer + TEST_HOOKS. SERVER CONFIG: content off, as in s43: bots carry no game files. About 13 minutes, a guess. Unrun at commit time.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { ROOT } from './_phase.mjs';
import { Unjudged, inTree, runParts, until } from './_parts.mjs';
import { control, rulesOff, turn } from './_switch.mjs';
import { quantile } from './_measure.mjs';
import { reachPose, setupCamera, viewDistNow } from './_fixedpose.mjs';
import { placeNamed } from '../drawup.mjs';

export const ROOM = [['limits', 'lodNearRoomAvatars', '0', '40']];
export const CROWD = 30, NEAR = 12, FAST = 58, MIN_FPS = 48, OFF_MS = 90_000, ON_MS = 180_000;
export const managedPeer = true;
export const serverRules = `\n[server]\nmaxPlayers = ${2 * CROWD + 16}\n\n[content]\nenforce = "off"\n\n[limits]\nmaxConnsPerIp = ${4 * CROWD + 16}\nloginPerMinPerIp = 100000\n${rulesOff(ROOM)}`;
export const bootTimeoutMs = 420_000;
export const CLAIMS = { 191201: 'a page with time to spare walks more than twelve of the people round it, and stays fast' };
export const NEEDS = { 191201: ['openmw/files/data/scripts/mp/global.lua', 'function kit.nearRoom('] };
export const { ORDER, EXTRA } = inTree([191201], NEEDS);
export const LIMIT_MS = { 191201: 22 * 60_000 };
export const timeoutMs = 24 * 60_000;

// As s470: without Chrome's own 60 frames a second, under which a page has 16.7 ms to spare or nothing.
const BOOT = { retail: true, joinTimeoutMs: 420_000, chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] };

/** Lines of the table [{ near, fps }]: `near`, as many were walked in at least half of the second half's lines; `most`, in any line; and the page's frames a second over the second half. */
export function told(rows) {
  const late = rows.slice(Math.floor(rows.length / 2)), near = late.map((r) => r.near).sort((a, b) => b - a), fps = late.map((r) => r.fps).filter((f) => f > 0);
  return { near: near[Math.ceil(near.length / 2) - 1] ?? 0, most: Math.max(0, ...rows.map((r) => r.near)), fps: fps.length ? quantile(fps, 0.5) : 0 };
}
/** true when the pass without the switch shows what players have on a computer with time to spare, else what it showed. */
export function asToday({ near, most, fps }) {
  if (most > NEAR) return `${most} were walked at one time`;
  if (near !== NEAR) return `${near} are walked`;
  return fps >= FAST || `this computer makes ${fps} frames a second with ${NEAR} walked, and has no time to spare`;
}
/** What is wrong with the pass with the switch on, or null. */
export function wrong(off, on) {
  if (on.near <= NEAR) return `with ${off.fps} frames a second before, no more than ${on.near} are walked for most of the time (${on.most} at one time)`;
  if (on.most > 40) return `${on.most} were walked, and 40 is the most`;
  return on.fps >= Math.min(MIN_FPS, off.fps) ? null : `${on.near} are walked, and the page makes ${on.fps} frames a second (${off.fps} before)`;
}

/** The crowd comes, the page is watched for `ms`, and the crowd goes. */
async function crowd(ctx, P, a, tag, ms) {
  const said = [], bots = spawn('npx', ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', '-2,-9', '--layout', 'cluster', '--dressed',
    '--bots', String(CROWD), '--minutes', '12', '--prefix', `s78${tag}_`], { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let gone = null;
  for (const s of [bots.stdout, bots.stderr]) s.on('data', (d) => said.push(String(d)));
  bots.on('error', (e) => { gone = String(e); });
  bots.on('exit', (code) => { gone ??= `ended with ${code}`; });
  const stop = async () => { if (gone === null) try { process.kill(-bots.pid, 'SIGTERM'); } catch { /* gone */ } };
  P.stops.push(stop);
  const look = () => a.eval('JSON.stringify([Object.keys(JSON.parse(window.omw.state.puppets||"{}")).length, JSON.parse(window.omw.state.puppetTiers||"{}").near||0, window.__fps||0, window.__frameMs||0])').then(JSON.parse);
  const all = await until(ctx, async () => gone !== null || (await look())[0] >= CROWD, 240_000, 2_000);
  if (all !== true || gone !== null) throw new Unjudged(`the crowd is not there: ${(await look())[0]} of ${CROWD}${gone ? `, the bots ${gone}: ${said.join('').slice(-300)}` : ''}`);
  await ctx.sleep(15_000); // their clothes
  const rows = [];
  for (const end = Date.now() + ms; Date.now() < end;) {
    const row = { near: 0, fps: 0, ms: 0 };
    for (let i = 0; i < 10; i++) { // a batch holds only who has moved since the last
      const [, near, fps, took] = await look();
      row.near = Math.max(row.near, near);
      Object.assign(row, { fps, ms: took });
      await ctx.sleep(500);
    }
    rows.push(row);
    ctx.log(`   ${tag} ${String(rows.length * 5).padStart(3)} s: ${row.near} walked, ${row.fps} frames a second, ${row.ms} ms each, view distance ${JSON.stringify(await viewDistNow(a))}`);
  }
  if (gone !== null) throw new Unjudged(`the bots ${gone} before the end`);
  await stop();
  const r = told(rows);
  ctx.log(`   ${tag}: ${r.near} walked for half of the second half or longer, ${r.most} at the most, ${r.fps} frames a second`);
  return r;
}

export const PARTS = {
  async 191201(ctx, P) {
    const a = await P.setup('A in the street', async () => {
      await turn(ctx, ROOM, false);
      const c = await ctx.launchClient('s78-a', '', BOOT);
      P.on(c);
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, 'A sees Seyda Neen');
      await setupCamera(ctx, c);
      const at = placeNamed('seyda-street');
      await reachPose(ctx, c, { ...at.spot, yaw: at.yaw, pitch: at.pitch });
      return c;
    });
    let off;
    await control(P, 'twelve are walked, by a page with time to spare', async () => { off = await crowd(ctx, P, a, 'off', OFF_MS); return asToday(off); });
    await P.setup('the switch on', () => turn(ctx, ROOM, true, [a]));
    const on = await P.setup('the same crowd again', () => crowd(ctx, P, a, 'on', ON_MS)), bad = wrong(off, on);
    if (bad) P.fault(bad);
  },
};
export const LOOKS = { 191201: [[], [], /player\.leave|peer|SERVER_FULL/] };

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2378', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2378_ONLY);
