// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1398: WHAT A CLIENT SAW JUST BEFORE ITS VIEW WAS NOT A NUMBER. OSG then writes some thousand lines a
// second, the page never answers again, and the log's tail shows the flood alone. The harness holds every line of the run:
// this prints the ones before the first bad one, and the camera as it was, a few times a second, until the page fell
// silent. Reads only: nothing is asked of the engine. Library, not a scenario (leading underscore).
import { loadSymbols } from '../frame-profile.mjs';

export const BAD = /Refused, not a number|Not a number, found by OSG|detected NaN/;

/** The lines around the first bad one, or undefined. `lines`: the whole run, in order. */
export function aroundFirstBad(lines, before = 70, after = 60) {
  const at = lines.findIndex((l) => BAD.test(l));
  return at < 0 ? undefined : { at, before: lines.slice(Math.max(0, at - before), at), after: lines.slice(at, at + after) };
}

/** The samples worth printing: the last `n`, and of the older ones one in every `every`. */
export const thin = (rows, n = 30, every = 25) => rows.filter((_, i) => i >= rows.length - n || i % every === 0);

const EXPR = 'JSON.stringify({ pose: window.omw.state.pose || "", cell: window.omw.state.cell || "", puppets: window.omw.state.puppets || "", chat: String(window.omw.state.chatLog || "").slice(-80) })';

/** Runs IN THE PAGE. The engine's lines pass console.log / console.warn on the engine's own call stack, so the stack of the
 *  first bad one names the camera that was looking (OSG's own text does not), also in a build without finding 1398's lines.
 *  One report for each different stack and for each new pose after it, and the flood is cut off at 300 lines. */
export function tapConsole(win, con) {
  if (win.__viewWatch) return 'already';
  const w = win.__viewWatch = { lines: 0, cut: 0, stacks: [], poses: [] };
  const bad = /Refused, not a number|Not a number, found by OSG|detected NaN/;
  const flood = /detected NaN|depth=|matrix=\{|nan|W\]\s*\}?\s*$/;
  try { Error.stackTraceLimit = 100; } catch { /* the short one */ }
  for (const k of ['log', 'warn']) {
    const say = con[k].bind(con);
    con[k] = (...a) => {
      const line = String(a[0]);
      if (bad.test(line)) {
        const stack = String(new Error().stack), key = (stack.match(/wasm-function\[\d+\]/g) ?? [stack]).join();
        const pose = String(win.omw?.state?.pose ?? '');
        const report = (what) => say(`[viewwatch] ${what} at ${new Date().toISOString().slice(11, 23)}, bad lines so far ${w.lines}: ${line.slice(0, 200)} | pose ${pose} | puppets ${win.omw?.state?.puppets ?? ''}\n${stack}`);
        if (w.stacks.length < 8 && !w.stacks.includes(key)) { w.stacks.push(key); report(`stack ${w.stacks.length}`); }
        else if (w.poses.length < 6 && !w.poses.includes(pose)) report('new pose');
        if (!w.poses.includes(pose)) w.poses.push(pose);
      }
      if (w.stacks.length > 0 && flood.test(line) && ++w.lines > 300) { w.cut++; return; }
      say(...a);
    };
  }
  return 'tapped';
}

/** wasm-function[N] -> its name, by the table of the engine that ran (play/openmw.js.symbols, put there by run-harness.sh). */
export function named(text, names) {
  return names ? text.replace(/(?:at )?\S*wasm-function\[(\d+)\]\S*/g, (_, n) => `at ${names.get(Number(n)) ?? '?'} [${n}]`) : text;
}

/** Samples each client every `ms` until stop(). A page that does not answer is left alone after one question. */
export function watchViews(clients, ctx, ms = 200) {
  const rows = new Map(clients.map((c) => [c, []]));
  let on = true;
  const tapped = clients.map((c) => c.eval(`(${tapConsole})(window, console)`).catch((e) => ctx.log(`${c.name}: its console could not be tapped: ${e}`)));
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
      let names;
      try { names = loadSymbols() ?? undefined; } catch { /* the numbers then */ }
      await Promise.race([Promise.all(tapped), ctx.sleep(1_000)]);
      await Promise.race([Promise.all(loops), ctx.sleep(1_000)]);
      for (const c of clients) {
        const all = c.logTail(1e9);
        const hit = aroundFirstBad(all.split('\n'));
        const reports = all.split(/\n(?=\[)/).filter((l) => l.includes('[viewwatch]'));
        const stuck = rows.get(c).at(-1)?.includes('NO ANSWER') === true;
        if (!hit && !stuck) { ctx.log(`view of ${c.name}: every value a number (${rows.get(c).length} samples)`); continue; }
        ctx.log(`VIEW OF ${c.name} NOT A NUMBER or stuck. Its samples (pose: body, cam: camera):\n${thin(rows.get(c)).join('\n')}`);
        if (reports.length) ctx.log(`who was looking (the engine's call stack at the first bad line):\n${named(reports.join('\n'), names)}`);
        if (hit) ctx.log(`its log, ${hit.before.length} lines before the first bad one (line ${hit.at}):\n${hit.before.join('\n')}\n>>> THE FIRST BAD LINE\n${hit.after.join('\n')}`);
        else ctx.log(`its log has no such line; the end:\n${c.logTail(60)}`);
      }
    },
  };
}
