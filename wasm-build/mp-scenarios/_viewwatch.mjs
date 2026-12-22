// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1398: WHAT A CLIENT SAW JUST BEFORE ITS VIEW WAS NOT A NUMBER. OSG then writes some thousand lines a
// second, the page never answers again, and the log's tail shows the flood alone. The harness holds every line of the run:
// this prints the ones before the first bad one, and the camera as it was, a few times a second, until the page fell
// silent. Reads only: nothing is asked of the engine. Library, not a scenario (leading underscore).
export const BAD = /Refused, not a number|Not a number, found by OSG|detected NaN/;

/** The lines around the first bad one, or undefined. `lines`: the whole run, in order. */
export function aroundFirstBad(lines, before = 70, after = 60) {
  const at = lines.findIndex((l) => BAD.test(l));
  return at < 0 ? undefined : { at, before: lines.slice(Math.max(0, at - before), at), after: lines.slice(at, at + after) };
}

/** The samples worth printing: the last `n`, and of the older ones one in every `every`. */
export const thin = (rows, n = 30, every = 25) => rows.filter((_, i) => i >= rows.length - n || i % every === 0);

const EXPR = 'JSON.stringify({ pose: window.omw.state.pose || "", cell: window.omw.state.cell || "", puppets: window.omw.state.puppets || "", chat: String(window.omw.state.chatLog || "").slice(-80) })';

/** Samples each client every `ms` until stop(). A page that does not answer is left alone after one question. */
export function watchViews(clients, ctx, ms = 200) {
  const rows = new Map(clients.map((c) => [c, []]));
  let on = true;
  const loops = clients.map(async (c) => {
    for (; on; await ctx.sleep(ms)) {
      const asked = new Date().toISOString().slice(11, 23);
      let late;
      const said = await Promise.race([
        c.eval(EXPR).catch((e) => `error: ${String(e).slice(0, 120)}`),
        new Promise((r) => { late = setTimeout(() => r(undefined), 20_000); }),
      ]);
      clearTimeout(late);
      rows.get(c).push(`${asked} ${said === undefined ? 'NO ANSWER in 20 s: the page is stuck since' : said}`);
      if (said === undefined) return;
    }
  });
  return {
    async stop() {
      on = false;
      await Promise.race([Promise.all(loops), ctx.sleep(1_000)]);
      for (const c of clients) {
        const hit = aroundFirstBad(c.logTail(1e9).split('\n'));
        const stuck = rows.get(c).at(-1)?.includes('NO ANSWER') === true;
        if (!hit && !stuck) { ctx.log(`view of ${c.name}: every value a number (${rows.get(c).length} samples)`); continue; }
        ctx.log(`VIEW OF ${c.name} NOT A NUMBER or stuck. Its samples (pose: body, cam: camera):\n${thin(rows.get(c)).join('\n')}`);
        if (hit) ctx.log(`its log, ${hit.before.length} lines before the first bad one (line ${hit.at}):\n${hit.before.join('\n')}\n>>> THE FIRST BAD LINE\n${hit.after.join('\n')}`);
        else ctx.log(`its log has no such line; the end:\n${c.logTail(60)}`);
      }
    },
  };
}
