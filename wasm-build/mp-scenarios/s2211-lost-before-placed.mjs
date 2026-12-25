// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2211 (finding 1839, OT3-3016, only read so far; draft by the finder): A CONNECTION LOST BETWEEN JOINING AND BEING PLACED KEEPS ITS SCREEN.
// The loading screen's finish() asks every 200 ms, 20 s at most, whether the character stands where they left. "Reconnecting" goes up on
// the same screen after 5 s of silence, and the old wait takes it down when its 20 s are over: the player sees a world and cannot move.
// PASS: once up, a screen stays for as long as the client is not Joined. NOT JUDGED: the loading screen was down already when the server
// died (the moment was missed), three boots long; the character was already placed.
// A FAIL IS EXPECTED on every page before the mend (none is committed). RETAIL DATA, one client, no peer: 45 s after the last boot. Unrun.
import { BOOT, RETAIL } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CLAIMS = { 1839: 'the "Reconnecting" screen stays until the connection is back' };
export const WATCH_MS = 45_000, TRIES = 3;
const LOOK = `JSON.stringify({ net: String(window.omw.state.state || ''), up: !!window.__omwLoading.up(), restored: String(window.omw.state.restored || ''), label: String((document.getElementById('ld-status') || {}).textContent || '') })`;

/** What the looks after the server died say: { at, net, up, label } each, `at` in ms. */
export function judge(looks) {
  const shown = looks.findIndex((s) => s.net !== 'Joined' && s.up && s.label === 'Reconnecting');
  if (shown < 0) return { judged: false, why: 'the "Reconnecting" screen never came up' };
  const gone = looks.slice(shown).find((s) => s.net !== 'Joined' && !s.up);
  const last = looks[looks.length - 1];
  if (!gone && last.at - looks[shown].at < 25_000) return { judged: false, why: `the screen was watched for ${Math.round((last.at - looks[shown].at) / 1000)} s only` };
  return { judged: true, fault: gone ? `it was gone ${gone.at} ms after the server died, with the connection ${gone.net}` : null, shownAt: looks[shown].at };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const first = await v.need('a character with a saved place', async () => {
      const c = await ctx.launchClient('bot-early', '', BOOT);
      await c.cmd('snapto:-11000,-70500,300');
      await ctx.sleep(8_000); // the place is saved
      return c;
    });
    first.close();
    let missed = '';
    for (let i = 0; i < TRIES; i++) {
      await ctx.sleep(3_000);
      const a = await ctx.launchClient('bot-early', '', { ...BOOT, waitExpr: `!!(window.omw && window.omw.state && window.omw.state.state === 'Joined' && window.__omwLoading)` });
      const now = JSON.parse(await a.eval(LOOK));
      if (!now.up) { missed = `the loading screen was down already at the join (${JSON.stringify(now)})`; ctx.log(`try ${i + 1}: ${missed}`); a.close(); continue; }
      ctx.serverKill();
      const t0 = Date.now(), looks = [];
      let was = '';
      while (Date.now() - t0 < WATCH_MS) {
        const s = { at: Date.now() - t0, ...JSON.parse(await a.eval(LOOK)) }, says = `${s.up ? `"${s.label}"` : 'no screen'}, connection ${s.net}, placed ${s.restored || 'no'}`;
        if (says !== was) ctx.log(`${s.at} ms: ${was = says}`);
        looks.push(s);
        await ctx.sleep(250);
      }
      await a.screenshot(new URL('../harness-out/s2211-end.png', import.meta.url).pathname).catch(() => {});
      const { judged, why, fault, shownAt } = judge(looks);
      if (!judged) v.skip(1839, why);
      else if (fault) v.fail(1839, fault);
      else v.ok(1839, `up from ${shownAt} ms on`);
      return;
    }
    v.skip(1839, missed);
  });
}
