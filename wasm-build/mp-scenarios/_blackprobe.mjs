// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A picture with black land in it, looked into while it is there (wasm-build/black-probe.mjs): which draws, and by which input.
import { readFileSync, writeFileSync } from 'node:fs';
import { BLACK_PROBE_DOC, BLACK_WATCH_DOC, blackReport, probeExpr } from '../black-probe.mjs';
import { blackLand, blackPoints, decodePng } from '../image-diff.mjs';

/** Client options with the probe in the page. */
export const withProbe = (opts) => ({ ...opts, newDocScript: `${opts.newDocScript ?? ''}\n${BLACK_PROBE_DOC}\n${BLACK_WATCH_DOC}` });

/** What watchInputs has counted in this page: vertex inputs from memory, and what they did to others. */
export const watched = (c) => c.eval('JSON.stringify(globalThis.__blackWatch ?? null)').then((t) => JSON.parse(t));

/**
 * The client's frame, black by its picture `png` (the file's bytes), looked into: the lines go to the log, everything to `json`, and a second picture
 * says whether the black stays. Never throws: a walk goes on without it.
 */
export async function lookIntoBlack(ctx, c, what, json, png) {
  try {
    const r = JSON.parse(await c.evalAsync(probeExpr({ points: png ? blackPoints(decodePng(png)) : [] })));
    writeFileSync(json, `${JSON.stringify({ what, client: c.name, ...r }, null, 1)}\n`);
    for (const l of blackReport(r)) ctx.log(`  BLACK ${what}: ${l}`);
    await ctx.sleep(3000);
    const again = json.replace(/\.json$/, '-after.png');
    await c.screenshot(again);
    ctx.log(`  BLACK ${what}: 3 s later ${(blackLand(decodePng(readFileSync(again))).share * 100).toFixed(1)}% is black; all of it in ${json}`);
    return r;
  } catch (e) {
    ctx.log(`  BLACK ${what}: not looked into: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`);
    return null;
  }
}
