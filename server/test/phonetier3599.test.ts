// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3599: Chrome says 8 GB for a phone as for a computer, so phones were given the high quality, and two families of phone
// chips (Samsung Xclipse, Imagination PowerVR) got it without any limit. The page's own settings block is run for each device.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

const url = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(url) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(url) ? readFileSync(url, 'utf8') : '';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const CHROME = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0';
const UA = {
  phone: `Mozilla/5.0 (Linux; Android 10; K) ${CHROME} Mobile Safari/537.36`,
  tablet: `Mozilla/5.0 (Linux; Android 10; K) ${CHROME} Safari/537.36`,
  linux: `Mozilla/5.0 (X11; Linux x86_64) ${CHROME} Safari/537.36`,
  windows: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36`,
  mac: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${CHROME} Safari/537.36`,
  cros: `Mozilla/5.0 (X11; CrOS aarch64 14541.0.0) ${CHROME} Safari/537.36`,
  foxPhone: 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0',
  foxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0',
};
const GL = {
  adreno: 'ANGLE (Qualcomm, Adreno (TM) 840, OpenGL ES 3.2)', mali: 'ANGLE (ARM, Mali-G715, OpenGL ES 3.2)',
  immortalis: 'ANGLE (ARM, Immortalis-G925, OpenGL ES 3.2)',
  xclipse: 'ANGLE (Samsung Electronics Co., Ltd., Samsung Xclipse 950, OpenGL ES 3.2)', powervr: 'ANGLE (Imagination Technologies, PowerVR DXT-48-1536, OpenGL ES 3.2)',
  snapdragonX: 'ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) X1-45 GPU (0x37314430) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  uhd: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', rtx: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  freedreno: 'ANGLE (freedreno, FD690, OpenGL ES 3.2)', panfrost: 'ANGLE (Mesa, Mali-G610 (Panfrost), OpenGL ES 3.1)', // Mesa's drivers, as Chrome names them
};
interface Device { ua: string; platform?: string; gl: string; touch?: number; mem?: number; info?: object; search?: string; picked?: string }
function boot({ ua, platform, gl, touch = 0, mem = 8, info, search = '', picked }: Device): { tier: string; gpu: string; lru: number; view: string; shadows: string; log: string } {
  const at = html.indexOf('var rW = (typeof window!=='), end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const log: string[] = [];
  const ctx: Record<string, Any> = {
    window: { __omwGlRenderer: gl, __omwFxOff: [], ...(info ? { __omwRenderer: { chosen: 'webgpu', fellBack: false, adapterInfo: info } } : {}) }, omwGl: { renderer: gl }, OMW_HDR_TIER_DEFAULTS: true,
    navigator: { userAgent: ua, ...(platform ? { userAgentData: { platform } } : {}), maxTouchPoints: touch, hardwareConcurrency: 8, ...(mem ? { deviceMemory: mem } : {}) },
    localStorage: { getItem: (k: string) => (k === 'opentes3.quality' && picked) || null, setItem: () => {}, removeItem: () => {} }, sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    location: { search }, ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: (s: string) => log.push(s), StreamFS: { engineOpts: () => [], applySetting: (c: string) => c },
  };
  const block = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html)![1];
  vm.runInNewContext(`${block}\n${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  const value = (key: string): string => new RegExp(`^${key} = (.*)$`, 'm').exec(String(ctx.__out))?.[1] ?? '';
  return { tier: ctx.window.__omwTier.tier, gpu: ctx.window.__omwTier.gpu, lru: ctx.window.__omwLruDefault, view: value('viewing distance'), shadows: value('shadow map resolution'), log: log.find((l) => l.startsWith('[tier]')) ?? '' };
}
const LOW = { tier: 'low', lru: 48, view: '8192.0', shadows: '2048' };
const four = (d: Device) => { const { tier, lru, view, shadows } = boot(d); return { tier, lru, view, shadows }; };

test('a phone or an Android tablet starts on low whatever its memory, with every chip, renderer and browser', opts, () => {
  const devices: Record<string, Device> = {
    'Adreno, 8 GB': { ua: UA.phone, platform: 'Android', gl: GL.adreno, touch: 5 },
    'Mali, 8 GB': { ua: UA.phone, platform: 'Android', gl: GL.mali, touch: 5 },
    'Mali, 4 GB, low as before': { ua: UA.phone, platform: 'Android', gl: GL.mali, touch: 5, mem: 4 },
    'Immortalis': { ua: UA.phone, platform: 'Android', gl: GL.immortalis, touch: 5 },
    'Xclipse': { ua: UA.phone, platform: 'Android', gl: GL.xclipse, touch: 5 },
    'PowerVR': { ua: UA.phone, platform: 'Android', gl: GL.powervr, touch: 5 },
    'Xclipse on WebGPU': { ua: UA.phone, platform: 'Android', gl: '', touch: 5, info: { vendor: 'samsung', architecture: 'rdna-3' } },
    'a phone that hides its chip': { ua: UA.phone, platform: 'Android', gl: '', touch: 5 },
    'Firefox, which reports no memory': { ua: UA.foxPhone, gl: 'Adreno (TM) 650, or similar', touch: 5, mem: 0 },
    'a tablet with a pen': { ua: UA.tablet, platform: 'Android', gl: GL.adreno, touch: 10 },
    'a tablet that asks for the desktop site': { ua: UA.linux, platform: 'Linux', gl: GL.xclipse, touch: 10 },
    'the same in Firefox': { ua: UA.foxLinux, gl: GL.adreno, touch: 10, mem: 0 },
  };
  for (const [name, d] of Object.entries(devices)) assert.deepEqual(four(d), LOW, name);
  assert.match(boot(devices['Adreno, 8 GB']!).log, /^\[tier\] low .* phone$/);
});

test('no computer falls to low by it: Windows, Mac, Linux, Chromebooks, and Android on a computer\'s chip', opts, () => {
  const devices: Record<string, Device> = {
    'a Snapdragon laptop, Windows': { ua: UA.windows, platform: 'Windows', gl: GL.snapdragonX, touch: 10 },
    'the same on WebGPU': { ua: UA.windows, platform: 'Windows', gl: GL.snapdragonX, touch: 10, info: { vendor: 'qualcomm', architecture: 'adreno-7xx' } },
    'an older one': { ua: UA.windows, platform: 'Windows', gl: 'ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) 690 GPU Direct3D11 vs_5_0 ps_5_0, D3D11)', touch: 10 },
    'a Windows tablet with Intel': { ua: UA.windows, platform: 'Windows', gl: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', touch: 10 },
    'a gaming computer': { ua: UA.windows, platform: 'Windows', gl: GL.rtx },
    'a Mac': { ua: UA.mac, platform: 'macOS', gl: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)' },
    'a Chromebook with Mali': { ua: UA.cros, platform: 'Chrome OS', gl: GL.mali, touch: 10 },
    'a Chromebook with Adreno': { ua: UA.cros, platform: 'Chromium OS', gl: GL.adreno, touch: 10 },
    'a Linux laptop with a touch screen': { ua: UA.linux, platform: 'Linux', gl: GL.uhd, touch: 10 },
    'a Snapdragon laptop with Linux (Mesa)': { ua: UA.linux, platform: 'Linux', gl: GL.freedreno, touch: 10 },
    'a small Linux computer with Mali (Mesa)': { ua: UA.linux, platform: 'Linux', gl: GL.panfrost, touch: 10 },
    'Android on a Snapdragon X': { ua: UA.tablet, platform: 'Android', gl: 'ANGLE (Qualcomm, Adreno (TM) X1-85, OpenGL ES 3.2)', touch: 10 },
    'Android on Intel': { ua: UA.tablet, platform: 'Android', gl: GL.uhd, touch: 10 },
  };
  for (const [name, d] of Object.entries(devices)) {
    const b = boot(d);
    assert.equal(b.tier, 'high', name); assert.equal(b.lru, 192, `${name}: its cache`); assert.doesNotMatch(b.log, /phone/, name);
  }
});

test('whoever asks for a quality has it, on a phone too', opts, () => {
  const phone: Device = { ua: UA.phone, platform: 'Android', gl: GL.xclipse, touch: 5 };
  for (const tier of ['low', 'mid', 'high']) assert.equal(boot({ ...phone, search: `?tier=${tier}` }).tier, tier);
  assert.deepEqual(four({ ...phone, search: '?tier=high' }), { tier: 'high', lru: 192, view: '24576.0', shadows: '4096' }, 'asked for by name: all of it');
  assert.equal(boot({ ...phone, search: '?igpucap=0' }).tier, 'high', 'the switch back to the rule by memory');
  assert.equal(boot({ ...phone, search: '?vd=12288' }).view, '12288.0', 'a single setting');
  // OT3-1258: Options, Video, Detail Level. The picture is the player's, within the limits of built-in graphics; the streaming cache stays the phone's.
  assert.deepEqual(four({ ...phone, picked: 'high' }), { tier: 'high', lru: 48, view: '12288.0', shadows: '2048' });
  assert.deepEqual(four({ ...phone, picked: 'mid' }), { tier: 'mid', lru: 48, view: '12288.0', shadows: '2048' });
  for (const gl of ['', 'Brave']) assert.deepEqual(four({ ...phone, gl, picked: 'high' }), { tier: 'high', lru: 48, view: '12288.0', shadows: '2048' }, `a hidden chip, "${gl}"`);
  assert.match(boot({ ...phone, picked: 'high' }).log, / chosen auto=low phone$/);
});

test('Samsung\'s and Imagination\'s chips count as built-in graphics', opts, () => {
  for (const gl of [GL.xclipse, GL.powervr, GL.immortalis]) assert.equal(boot({ ua: UA.phone, platform: 'Android', gl, touch: 5 }).gpu, 'igpu', gl);
  for (const vendor of ['samsung', 'img-tec']) assert.equal(boot({ ua: UA.phone, platform: 'Android', gl: '', touch: 5, info: { vendor, architecture: '' } }).gpu, 'igpu', vendor);
});
