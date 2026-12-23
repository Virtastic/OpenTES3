// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2889: how much the engine's Lua holds, and how many cells and objects, for every client of every scenario: one line when the
// client is closed, and one every five minutes. The engine puts the figures on the page every 10 s (globalThis.__omwCensus,
// OT3-2819, engine.cpp). They are fetched in the background and the last ones are printed: closing a page waits for nothing,
// because some scenarios close it at an exact moment.
export const CENSUS_EXPR = 'JSON.stringify([globalThis.__omwCensus || null, performance.now()])';
export const POLL_MS = 10_000, LINE_MS = 5 * 60_000;

/** "[census] s2217-….mjs a-1 at the end: 7.3 min, Lua 41.2 MB, 212 cells, 61022 refs, pictures 120 MB" */
export function censusLine(file, client, when, seen) {
  if (!seen) return `[census] ${file} ${client} ${when}: no figures (closed within seconds of starting, not in the game, or an engine without them)`;
  const [c, ms] = seen, n = (k) => c[k] ?? 0, mb = (k) => n(k) / 1048576;
  return `[census] ${file} ${client} ${when}: ${(ms / 60_000).toFixed(1)} min, Lua ${mb('Lua UsedMemory').toFixed(1)} MB, ${n('Cell Count')} cells, ${n('Ref Count')} refs, pictures ${mb('Image Bytes').toFixed(0)} MB`;
}

/** Watches one client until it is closed. The minutes are the page's own: a page that loads again starts from 0 (that is printed too). */
export function watchCensus(c, file, say = console.log) {
  let last = null, asking = false, told = 0;
  const ask = async () => {
    if (asking || c.stuck) return;
    asking = true;
    try {
      const [census, ms] = JSON.parse(await c.eval(CENSUS_EXPR));
      if (last && ms < last[1]) { say(censusLine(file, c.name, 'before the page loaded again', last)); last = null; told = 0; }
      if (census) last = [census, ms];
      if (last && last[1] - told >= LINE_MS) { told = last[1]; say(censusLine(file, c.name, 'so far', last)); }
    } catch { /* a page that is loading or gone: the last figures stand */ } finally { asking = false; }
  };
  const every = setInterval(ask, POLL_MS);
  every.unref?.();
  const close = c.close;
  let over = false;
  c.close = (...a) => {
    clearInterval(every);
    if (!over) { over = true; say(censusLine(file, c.name, 'at the end', last)); }
    return close.apply(c, a);
  };
}
