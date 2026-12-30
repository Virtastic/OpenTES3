// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1743: the live per-effect kill list. [fx] off (validated against FX_EFFECTS, default empty)
// is published on GET /worlds as `fx: { off }`; the engine page reads it before openmw.js (whose
// preRun writes settings.cfg) loads, at most ~1.5 s, and treats each listed effect as its ?x=0.
// A player's explicit ?x= still wins (QA). Rolling an effect back = edit [fx] off + restart.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig, FX_EFFECTS } from '../src/config';
import { productKeys } from '../src/configcheck';
import { WorldSupervisor } from '../src/gateway/worlds';
import { fxPolicy, startDirectory } from '../src/gateway/directory';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = (): Any => {
  const m = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html);
  assert.ok(m, 'RENDERER block present');
  return new Function(`${m[1]}; return { OMW_FX_EFFECTS, omwFxOffNorm, omwFxSearch, omwGpuSwitches };`)();
};

test('[fx] off: empty by default, parsed, validated, deduplicated; configcheck line', () => {
  const dir = tmpDir('omw-fx-');
  const cfg = loadConfig(dir);
  assert.deepEqual(cfg.fx, { off: [] });
  const line = productKeys(cfg).find((k) => k.key === '[fx] off');
  assert.ok(line); assert.equal(line.value, line.ships);
  assert.deepEqual(loadConfig(dir, { fx: { off: ['ssao', 'godrays', 'ssao'] } }).fx, { off: ['ssao', 'godrays'] });
  assert.throws(() => loadConfig(dir, { fx: { off: ['lensflare'] } }), /\[fx\]\.off/, 'a name the page ignores would turn nothing off, silently');
  // Rows 33-36 (maintainer 2026-12-10): the new mid/high defaults are kill-listable too.
  assert.deepEqual(loadConfig(dir, { fx: { off: ['pbr', 'gennormals', 'bloom', 'vd24k'] } }).fx, { off: ['pbr', 'gennormals', 'bloom', 'vd24k'] });
  assert.deepEqual(loadConfig(dir, { fx: { off: ['farfriends'] } }).fx, { off: ['farfriends'] }); // OT3-3529
  // OT3-1127: what no browser does unasked; left out of the answer while it is empty.
  assert.deepEqual(loadConfig(dir, { fx: { on: ['dynres', 'dynres'] } }).fx, { off: [], on: ['dynres'] });
  assert.deepEqual(loadConfig(dir, { fx: { on: ['cardtier'] } }).fx, { off: [], on: ['cardtier'] }); // OT3-1134
  assert.deepEqual(loadConfig(dir, { fx: { on: ['calmflash'] } }).fx, { off: [], on: ['calmflash'] }); // OT3-1263
  assert.deepEqual(loadConfig(dir, { fx: { on: ['applecap'] } }).fx, { off: [], on: ['applecap'] }); // OT3-1229
  assert.deepEqual(loadConfig(dir, { fx: { on: ['truemem'] } }).fx, { off: [], on: ['truemem'] }); // OT3-3641
  assert.throws(() => loadConfig(dir, { fx: { on: ['ssao'] } }), /\[fx\]\.on/, 'a look is on per tier already');
  assert.deepEqual(fxPolicy([], '/shared', () => false, ['dynres'])(), { off: [], on: ['dynres'] });
  assert.deepEqual(fxPolicy([], '/shared', () => false)(), { off: [] });
  if (html) srcMatch(html, /window\.__omwFxOn = body\.fx && Array\.isArray\(body\.fx\.on\) \? body\.fx\.on : \[\];/);
  const old = tmpDir('omw-fx-old-');
  writeFileSync(join(old, 'config.toml'), '[fx]\noff = ["hdr"]\n');
  assert.deepEqual(loadConfig(old).fx, { off: ['hdr'] });
  const dflt = readFileSync(new URL('../config.default.toml', import.meta.url), 'utf8');
  srcMatch(dflt, /\n\[fx\]\n[\s\S]*?\noff = \[\]\n/);
});

test('GET /worlds publishes fx beside renderer', async (t) => {
  const worlds = new WorldSupervisor({
    settings: {
      worldsDir: tmpDir('omw-fx-w-'), gatewayPort: 8080, serverEntry: '/fake/server.mjs', nodeBin: '/fake/node',
      basePort: 42000, maxWorlds: 1, startTimeoutMs: 1000, restartBackoffMs: 1000, sharedDir: tmpDir('omw-fx-s-'),
    },
    spawner: () => { throw new Error('no worlds here'); },
    fetchStatus: async () => ({ playerCount: 0, connectedCount: 0, maxPlayers: 1, name: 'x' }),
  });
  const dir = await startDirectory({ worlds, host: '127.0.0.1', port: 0, fx: () => ({ off: ['ssao'] }) });
  const bare = await startDirectory({ worlds, host: '127.0.0.1', port: 0 });
  t.after(async () => { await dir.close(); await bare.close(); worlds.stopAll(); });
  const list = async (port: number) => (await (await fetch(`http://127.0.0.1:${port}/worlds`)).json()) as Record<string, unknown>;
  assert.deepEqual((await list(dir.port)).fx, { off: ['ssao'] });
  assert.equal('fx' in (await list(bare.port)), false);
});

test('the page and the server name the same effects', opts, () => {
  assert.deepEqual([...lib().OMW_FX_EFFECTS], [...FX_EFFECTS]);
});

test('omwFxSearch: a listed effect reads as ?x=0, an explicit ?x= wins', opts, () => {
  const { omwFxSearch, omwFxOffNorm } = lib();
  assert.equal(omwFxSearch('', []), '');
  assert.equal(omwFxSearch('', ['ssao', 'godrays']), '?ssao=0&godrays=0');
  assert.equal(omwFxSearch('?tier=high', ['hdr']), '?tier=high&hdr=0');
  assert.equal(omwFxSearch('?ssao=1&x=2', ['ssao', 'foam']), '?ssao=1&x=2&foam=0', 'QA ?ssao=1 keeps it on');
  assert.equal(omwFxSearch('?ssao=force', ['ssao']), '?ssao=force');
  assert.equal(omwFxSearch('?a=1', ['bogus', 7 as never]), '?a=1', 'unknown names are dropped');
  assert.deepEqual(omwFxOffNorm(null), []);
  assert.deepEqual(omwFxOffNorm({ off: 'ssao' }), []);
});

test('827, 829, 1420: the kill list reaches the engine\'s own switches through the flags it reads', opts, () => {
  const { omwFxSearch, omwGpuSwitches } = lib();
  const flags = (search: string, off: string[]): Record<string, unknown> => { const g = {}; omwGpuSwitches(omwFxSearch(search, off), g); return g; };
  assert.deepEqual(flags('?x=1', []), {}, 'nothing listed: the engine keeps its defaults');
  assert.deepEqual(flags('', ['wgappear', 'ssao']), { __omwWgpuAppear: false });
  assert.deepEqual(flags('', ['wgfadehold']), { __omwFadeHold: false });
  assert.deepEqual(flags('', ['wgkeep']), { __omwWgpuKeep: false });
  assert.deepEqual([flags('?wgappear=1', ['wgappear']), flags('?wgkeep=1', ['wgkeep'])], [{}, {}], 'an explicit ?wgappear=1 or ?wgkeep=1 keeps it on');
  srcMatch(html, /window\.__omwFx = \{ off: __fxOff \}; if \(__kill\) window\.__omwFx\.killstep = true; omwGpuSwitches\(__fxQ, window\);/);
});

// The settings writer's own switches, run on the kill-listed query string.
test('off list -> settings and chain: the page\'s switches read __fxQ', opts, () => {
  const { omwFxSearch } = lib();
  for (const re of [/\[\?&\]volfog=\(\[01\]\)\(\?:&\|\$\)\/\.exec\(__fxQ\)/, /\[\?&\]godrays=\(\[01\]\)\(\?:&\|\$\)\/\.exec\(__fxQ\)/,
    /\[\?&\]ssao=\(0\|1\|force\)\\b\/\.exec\(__fxQ\)/, /var __hdrPick = \(function\(\)\{\n\s*var q = __fxQ;/,
    /\[\?&\]bloom=\(\[01\]\)\(\?:&\|\$\)\/\.exec\(__fxQ\)/, /\[\?&\]gennormals=0\(\?:&\|\$\)\/\.test\(__fxQ\)\) return 0;/,
    /if \(on === null && \/\[\?&\]pbr=0\(\?:&\|\$\)\/\.test\(__fxQ\)\) on = false;/,
    /\[\?&\]vd24k=0\(\?:&\|\$\)\/\.test\(__fxQ\) && __vd > 16384\) __vd = 16384;/,
    /\[\?&\]caustics=\(\[01\]\)\(\?:&\|\$\)\/\.test\(__fxQ\)/, /\[\?&\]uwcolor=\(\[01\]\)\(\?:&\|\$\)\/\.test\(__fxQ\)/,
    /\[\?&\]foam=\(\[01\]\)\(\?:&\|\$\)\/\.test\(__fxQ\)/]) srcMatch(html, re);
  // The chain rule as the page writes it (high tier, SSAO and god rays on by default).
  const chain = (q: string, godraysTier = true): string => {
    const ao = (/[?&]ssao=(0|1|force)\b/.exec(q) || [])[1];
    const g = (/[?&]godrays=([01])(?:&|$)/.exec(q) || [])[1];
    const out: string[] = [];
    if (ao === 'force' || ao === '1' || ao !== '0') out.push('ssao');
    if (g ? g === '1' : godraysTier) out.push('godrays');
    out.push('adjustments');
    return out.join(',');
  };
  assert.equal(chain(omwFxSearch('', [])), 'ssao,godrays,adjustments');
  assert.equal(chain(omwFxSearch('', ['ssao'])), 'godrays,adjustments');
  assert.equal(chain(omwFxSearch('', ['ssao', 'godrays'])), 'adjustments');
  assert.equal(chain(omwFxSearch('?ssao=1', ['ssao', 'godrays'])), 'ssao,adjustments');
  // HDR: the writer's pick() on the same string.
  const hdr = (q: string) => { const hm = /[?&]hdr=(0|1|tier)(?:&|$)/.exec(q); return hm ? hm[1] : 'default'; };
  assert.equal(hdr(omwFxSearch('', ['hdr'])), '0');
  assert.equal(hdr(omwFxSearch('?hdr=1', ['hdr'])), '1');
});

test('boot ordering: GET /worlds (with fx) is read before openmw.js loads, with a timeout', opts, () => {
  srcMatch(html, /window\.__omwFxOff = omwFxOffNorm\(body\.fx\);/);
  srcMatch(html, /var early = fetchPolicy\(1500\);\n\s*window\.__omwFxReady = early;/);
  srcMatch(html, /Promise\.race\(\[window\.__omwFxReady, new Promise\(function\(r\)\{ setTimeout\(r, 2000\); \}\)\]\)/);
  srcMatch(html, /if \(sel && typeof sel\.then === 'function'\) sel = sel\.then\(function\(\)\{ return fxReady; \}/);
  srcMatch(html, /var __fxQ = omwFxSearch\(location\.search, __fxOff\);/);
});
