// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// One journey through many findings, one verdict line for each. Library, not a scenario.
//   const v = verdicts(ctx, { 690: 'the doors to the Heart stay open after a relog', ... });
//   await v.play(async () => {
//     await v.beat([690], 'the doors', async () => { assert... });   // a throw fails 690 and the journey goes on
//     await v.need('into the chamber', async () => { ... });         // a throw ends the journey: the rest is NOT JUDGED
//   });
// play() always prints the lines, "VERDICT <n> PASS|FAIL|NOT JUDGED: ...", and then throws unless all are PASS. A
// finding passes when at least one beat judged it and none failed. NOT JUDGED is no pass: nothing was proved. PASS SO FAR: the journey
// ended before its end, so a later beat of that finding may be missing (s2134 on 60271e3a: one of four was played, and the line said PASS).
export function verdicts(ctx, claims) {
  const rows = new Map(Object.entries(claims).map(([n, what]) => [Number(n), { what, ok: 0, fails: [], skipped: [] }]));
  const row = (n) => { const r = rows.get(Number(n)); if (!r) throw new Error(`finding ${n} is not in this journey's claims`); return r; };
  const why = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
  let ended = null, cut = false; // cut: play() itself ended early, not a need() the scenario caught
  const v = {
    fail(n, msg) { row(n).fails.push(msg); ctx.log(`FINDING ${n}: ${msg}`); },
    ok(n, msg = '') { row(n).ok++; ctx.log(`ok ${n}${msg ? `: ${msg}` : ''}`); },
    /** The check could not be made (the draugr was dead first): neither a pass nor a fail. */
    skip(n, msg) { row(n).skipped.push(msg); ctx.log(`not judged ${n}: ${msg}`); },
    /** One check of one or more findings. True when it held. `ms`: how long it may take at most. */
    async beat(nums, what, fn, { ms = 0 } = {}) {
      for (const n of nums) row(n);
      let timer;
      try {
        const work = Promise.resolve().then(fn);
        await (ms > 0 ? Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`not done in ${Math.round(ms / 1000)} s`)), ms); })]) : work);
        for (const n of nums) v.ok(n, what);
        return true;
      } catch (e) {
        for (const n of nums) v.fail(n, `${what}: ${why(e)}`);
        return false;
      } finally { clearTimeout(timer); }
    },
    /** A step the rest of the journey stands on. */
    async need(what, fn) {
      try { return await fn(); } catch (e) { ended ??= `${what}: ${why(e)}`; throw e; }
    },
    lines() {
      return [...rows].map(([n, r]) => {
        const said = r.fails.length ? `FAIL: ${r.fails.join(' | ')}` : r.ok ? `PASS${cut ? ` SO FAR, the journey ended early (${ended})` : ''}: ${r.what}`
          : `NOT JUDGED: ${r.skipped.join(' | ') || (ended ? `the journey ended first (${ended})` : 'no beat judged it')}`;
        return `VERDICT ${n} ${said}`;
      });
    },
    async play(fn) {
      let thrown = null;
      try { await fn(); } catch (e) { thrown = e; cut = true; ended ??= why(e); }
      const lines = v.lines(), bad = lines.filter((l) => !/^VERDICT \d+ PASS/.test(l));
      for (const l of lines) ctx.log(l);
      ctx.log(`VERDICTS: ${lines.length - bad.length} of ${lines.length} pass`);
      if (thrown || bad.length) throw new Error([...(thrown ? [`the journey ended early: ${ended}`] : []), ...bad].join('\n  '), thrown ? { cause: thrown } : undefined);
    },
  };
  return v;
}
