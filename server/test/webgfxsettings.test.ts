// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-917: the web build's graphics defaults, run as the page runs them. index.html builds the
// engine's defaults layer (settings.cfg) per quality tier; this lifts that block out of the page,
// runs it in a vm for each tier, and checks the values that decide how the world looks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../../', import.meta.url));
const indexPath = join(root, 'play', 'index.html');
const defaultsPath = join(root, 'openmw', 'files', 'settings-default.cfg');
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const both = existsSync(indexPath) && existsSync(defaultsPath) ? {} : { skip: 'play/ or openmw/ is not part of the server image' };

type Cfg = Map<string, Map<string, string>>;

function parseCfg(text: string): Cfg {
  const out: Cfg = new Map();
  let sec = '';
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1] ?? ''; if (!out.has(sec)) out.set(sec, new Map()); continue; }
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    out.get(sec)!.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return out;
}

/** The page's settings block, from the render size to the settings.cfg write, run as it is. */
function pageSettings(search: string, opts: { mp?: boolean } = {}): Cfg {
  const html = readFileSync(indexPath, 'utf8');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const src = html.slice(at, end);
  const ctx: Record<string, unknown> = {
    window: {},
    navigator: { deviceMemory: 8, hardwareConcurrency: 8 },
    location: { search },
    ENV: opts.mp ? { OPENMW_MP_URL: 'wss://x/w/vvardenfell' } : {},
    append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
  };
  vm.runInNewContext(`${src}\nthis.__out = settingsCfg;`, ctx);
  return parseCfg(String(ctx.__out));
}

const num = (cfg: Cfg, sec: string, key: string): number => {
  const v = cfg.get(sec)?.get(key);
  assert.ok(v !== undefined, `[${sec}] ${key} is set`);
  return Number(v);
};

for (const tier of ['low', 'mid', 'high']) {
  test(`${tier}: the land fog ends at the view distance, so the vista edge sits in fog`, page, () => {
    const cfg = pageSettings(`?tier=${tier}`, { mp: true });
    const vd = num(cfg, 'Camera', 'viewing distance');
    assert.equal(cfg.get('Fog')!.get('use distant fog'), 'true');
    const start = num(cfg, 'Fog', 'distant land fog start');
    const end = num(cfg, 'Fog', 'distant land fog end');
    assert.ok(end <= vd, `fog end ${end} <= view distance ${vd} (else the far plane cuts the land unfogged)`);
    assert.ok(end >= vd * 0.9, `fog end ${end} reaches the edge of the ${vd} vista`);
    assert.ok(start < end && start >= vd * 0.5, `fog start ${start} keeps the near scene clear`);
  });
}

test('high keeps the fog it was tuned with', page, () => {
  const cfg = pageSettings('?tier=high', { mp: true });
  assert.equal(num(cfg, 'Fog', 'distant land fog start'), 12288);
  assert.equal(num(cfg, 'Fog', 'distant land fog end'), 16384);
});

test('?vd=N moves the fog with the view distance', page, () => {
  const cfg = pageSettings('?tier=low&vd=10000', { mp: true });
  assert.equal(num(cfg, 'Camera', 'viewing distance'), 10000);
  assert.equal(num(cfg, 'Fog', 'distant land fog end'), 10000);
  assert.equal(num(cfg, 'Fog', 'distant land fog start'), 7500);
});

test('?modernfog=0 still turns the distant fog off', page, () => {
  const cfg = pageSettings('?tier=mid&modernfog=0', { mp: true });
  assert.equal(cfg.get('Fog')!.get('use distant fog'), 'false');
  assert.equal(cfg.get('Fog')!.has('distant land fog end'), false);
});

test('every key the page writes is a real engine setting in its section', both, () => {
  const defaults = parseCfg(readFileSync(defaultsPath, 'utf8'));
  for (const search of ['?tier=low', '?tier=mid', '?tier=high&aa=4&rs=0.5']) {
    for (const mp of [false, true]) {
      const cfg = pageSettings(search, { mp });
      for (const [sec, kv] of cfg) {
        for (const key of kv.keys()) {
          assert.ok(defaults.get(sec)?.has(key), `[${sec}] ${key} (${search}${mp ? ', mp' : ''}) exists in settings-default.cfg`);
        }
      }
    }
  }
});
