// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// PAGE SWITCHES AND THE WEBGPU BAKE. WebGPU draws only with the shaders that were baked. A page switch of
// keycheck.json's `dev` group asks for others: the page then reloads on WebGL2 (wgsl-miss), and a WebGPU run is
// void. The first solo quest matrix in browsers was, for ?noshadow=1 (2026-12-22, OT3-2188).
// server/test/bakeswitch.test.ts holds every scenario to this.
import { readFileSync } from 'node:fs';
import { webgpuRun } from './_wgproof.mjs';

const KEYCHECK = JSON.parse(readFileSync(new URL('../webgpu/keycheck.json', import.meta.url), 'utf8'));

/** The switches of a page query ('&tier=low&noshadow=1') the WebGPU bake has no shaders for, as 'name=value'. */
export function offBake(query, keycheck = KEYCHECK) {
  const out = [], tier = /[?&]tier=(low|mid|high)(?:&|#|$)/.exec(String(query ?? ''))?.[1] ?? 'high'; // what the harness machine gets
  for (const m of String(query ?? '').matchAll(/[?&]([a-z0-9]+)=([^&#]*)/gi)) {
    if (keycheck.partly?.[`${m[1]}=${m[2]}`]?.[tier] === 'water') out.push(`${m[1]}=${m[2]}`); // OT3-1189: not on this tier
    if (!Object.hasOwn(keycheck.switches.dev, m[1])) continue;
    const held = keycheck.devBaked?.[m[1]];
    if (!held || !new RegExp(held).test(m[2])) out.push(`${m[1]}=${m[2]}`);
  }
  return out;
}

/** The cheapest picture for a scenario that does not judge it: on WebGPU with shadows, which are in every baked shader. */
export const lowGfx = (env = process.env) => (webgpuRun(env) ? '&tier=low' : '&tier=low&noshadow=1');
