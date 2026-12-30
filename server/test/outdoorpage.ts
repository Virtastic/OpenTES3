// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The page's look table and the settings.cfg it writes, run as they are in play/index.html, for
// outdoorlooks.test.ts and outdoorplan.test.ts (OT3-1065).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

const url = new URL('../../play/index.html', import.meta.url);
export const hasPage = existsSync(url);
const html = hasPage ? readFileSync(url, 'utf8') : '';
const block = (): string => {
  const m = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html);
  assert.ok(m, 'RENDERER block present');
  return m[1]!;
};
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
export const pageLib = (): Any => new Function(`${block()}; return { omwOutdoorLooks, omwFxFromSettings, omwFxTelemetry, omwMegapixels };`)();
export const outdoorLooksOf = (): Record<string, { tiers: string }> => pageLib().omwOutdoorLooks();

/** The settings.cfg the page writes: its text, "Section/key" -> value, and fx = what telemetry would name. */
export function bootPage(search: string, { gl = '', off = [] as string[], on = undefined as undefined | string[], media = undefined as undefined | ((q: string) => { matches: boolean }) } = {}): { text: string; cfg: Map<string, string>; fx: Record<string, boolean> } {
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: { __omwGlRenderer: gl, __omwFxOff: off, __omwFxOn: on, matchMedia: media }, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {}, StreamFS: { applySetting: (c: string) => c, engineOpts: () => [] },
  };
  vm.runInNewContext(`${block()}\n${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx); // the block: OMW_FX_EFFECTS, which the [fx] off list needs
  const text = String(ctx.__out), cfg = new Map<string, string>();
  let sec = '';
  for (const raw of text.split('\n')) {
    const m = /^\[(.+)\]$/.exec(raw.trim());
    if (m) { sec = m[1] ?? ''; continue; }
    const eq = raw.indexOf('=');
    if (eq > 0) cfg.set(`${sec}/${raw.slice(0, eq).trim()}`, raw.slice(eq + 1).trim());
  }
  return { text, cfg, fx: pageLib().omwFxFromSettings(text) };
}
