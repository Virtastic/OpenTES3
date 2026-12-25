// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The page's renderer selection (play/index.html RENDERER + RENDERER_BOOT) run against stubs, shared
// by renderer-select.test.ts, rtoom.test.ts and gpuloss.test.ts. ls / ss: a browser's and a tab's
// storage carried over from an earlier boot.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { existsSync, readFileSync } from 'node:fs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
export const indexUrl = new URL('../../play/index.html', import.meta.url);
export const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
export const rendererBlock = (name: string): string => {
  const m = new RegExp(`/\\*${name}\\*/([\\s\\S]*?)/\\*END ${name}\\*/`).exec(html);
  assert.ok(m, name + ' block present');
  return m[1]!;
};
const block = rendererBlock;

export function adapter(features: string[], info: Record<string, unknown> = { vendor: 'nvidia', architecture: 'ampere' }) {
  return { features: new Set(features), info, requestDevice: async () => ({ lost: new Promise(() => {}), destroy() {} }) };
}
export const gpu = (a: unknown) => ({ requestAdapter: async () => a });
export const HW = () => gpu(adapter(['texture-compression-bc']));

export function boot(search: string, opt: { stored?: string | null; gpu?: unknown; lost?: number; failed?: string;
  ls?: Map<string, string>; ss?: Map<string, string>; globals?: Record<string, unknown>;
  policy?: unknown; worlds?: () => Promise<unknown> } = {}) {
  const logs: [string, string | undefined][] = [], counted: string[] = [], overlays: string[] = [];
  const ls = opt.ls ?? new Map<string, string>(opt.stored ? [['opentes3.renderer', opt.stored]] : []);
  if (opt.policy) ls.set('opentes3.rendererPolicy', JSON.stringify(opt.policy));
  const fetched: string[] = [];
  const ss = opt.ss ?? new Map<string, string>(opt.lost ? [['opentes3.gpuLost', String(opt.lost)]] : []);
  if (opt.failed) ss.set('opentes3.gpuFallback', opt.failed);
  let gpuAsked = 0, reloaded = 0, synced = 0;
  // Canvases as far as the bring-up uses them: getContext answers with its own canvas's name,
  // listeners and dispatched events are recorded.
  const canvas = (name: string): Any => ({ name, width: 640, height: 360, style: {} as Record<string, string>,
    attrs: {} as Record<string, string>, listeners: {} as Record<string, ((e: unknown) => void)[]>, dispatched: [] as string[],
    setAttribute(k: string, v: string) { this.attrs[k] = v; },
    getContext(type: string) { return { canvas: name, type }; },
    addEventListener(t: string, f: (e: unknown) => void) { (this.listeners[t] ||= []).push(f); },
    dispatchEvent(e: { type: string }) { this.dispatched.push(e.type); return true; } });
  const main = canvas('main');
  const created: Any[] = [];
  const g: Any = {
    location: { search, reload: () => { reloaded++; } },
    navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0 Safari/537.36',
      get gpu() { gpuAsked++; return opt.gpu; } },
    localStorage: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => ls.set(k, v), removeItem: (k: string) => ls.delete(k) },
    sessionStorage: { getItem: (k: string) => ss.get(k) ?? null, setItem: (k: string, v: string) => ss.set(k, v), removeItem: (k: string) => ss.delete(k) },
    document: { getElementById: (id: string) => (id === 'canvas' ? main : null),
      createElement: () => { const c = canvas('hidden'); created.push(c); return c; }, body: { appendChild: () => {} } },
    Event: class { type: string; constructor(t: string) { this.type = t; } },
    // The lines the server counts (finding 1397) apart: every boot and every step writes one.
    append: (t: string, c?: string) => { if (/^\[renderer\] (boot|step|back) to=/.test(t)) counted.push(t); else logs.push([t, c]); },
    fatalOverlay: (t: string) => overlays.push(t),
    omwGpuOverlay: (t: string) => overlays.push(t),
    setTimeout: (f: () => void, ms?: number) => { if (ms !== 15000) f(); }, // 15000: the probe's patience (finding 1314)
    __omwSync: () => { synced++; },
  };
  if (opt.worlds) {
    const worlds = opt.worlds;
    g.fetch = (url: string) => { fetched.push(url); return worlds().then((body) => ({ ok: body !== undefined, json: async () => body })); };
  }
  g.window = g;
  Object.assign(g, opt.globals);
  vm.runInNewContext(`${block('RENDERER')}\n${block('RENDERER_BOOT')}`, g);
  return { g, logs, counted, overlays, ls, ss, main, fetched, created, gpuAsked: () => gpuAsked, reloaded: () => reloaded, synced: () => synced };
}
