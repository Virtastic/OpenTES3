// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-293 part 2: SINGLE PLAYER'S MODS MUST NOT MOVE ONE BYTE OF THE ONLINE CFG. The online
// client's openmw.cfg is built inline in play/index.html (buildLoadOrder + the hosted data
// path's waitCfg), and the peer refuses a client whose content list differs (BAD_CONTENT).
// This runs that exact code, cut out of the page, on a fixture with multiplayer on, and pins
// every line it writes. Written before single player's mod wiring touched the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

const PAGE = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const page = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';
const opts = page ? {} : { skip: 'play/ is not part of the server image' };

function cut(from: string, to: string): string {
  const a = page.indexOf(from);
  assert.ok(a >= 0, `missing: ${from}`);
  const b = page.indexOf(to, a);
  assert.ok(b > a, `missing after it: ${to}`);
  return page.slice(a, b + to.length);
}

export function onlineCfg(win: Record<string, unknown>, search = ''): { cfg: string; log: string[] } {
  const blo = cut('function buildLoadOrder(rootFiles){', "return { content: content, fbarch: fbarch };\n       }");
  const compose = cut("var mods = window.__serverMods || { dirs: [], content: [], archives: [] };",
    "FS.writeFile('/openmw.cfg', cfg.join('\\n'));");
  let written = '';
  const log: string[] = [];
  const ctx: Record<string, unknown> = {
    window: win, location: { search }, append: (t: string) => log.push(t), Map, Set,
    FS: { writeFile: (p: string, s: string) => { if (p === '/openmw.cfg') written = s; } },
    cfg: ['resources=./resources', 'data=./resources/vfs-mw', 'data-local=/userdata/data', 'user-data=/userdata',
      'data=/mwdata', 'config="/userdata/config/openmw"'],
  };
  vm.runInNewContext(withPageFns(page, `${blo}\n${compose}`), ctx);
  return { cfg: written, log };
}

const ROOT = new Map([
  ['morrowind.esm', 'Morrowind.esm'], ['tribunal.esm', 'Tribunal.esm'], ['bloodmoon.esm', 'Bloodmoon.esm'],
  ['morrowind.bsa', 'Morrowind.bsa'], ['tribunal.bsa', 'Tribunal.bsa'], ['bloodmoon.bsa', 'Bloodmoon.bsa'],
  ['zz.esp', 'ZZ.esp'], ['aa.esm', 'AA.esm'], ['lua.omwscripts', 'Lua.omwscripts'], ['extra.bsa', 'Extra.bsa'],
  ['readme.txt', 'readme.txt'],
]);

test('the online cfg for a fixture is pinned line for line', opts, () => {
  const { cfg } = onlineCfg({
    __omwMPEnabled: true, __mwRootFiles: ROOT, __assetPack: 'openmw-web-assets.bsa', __noMovies: false, __mwDisabled: ['Bloodmoon.esm'],
    __serverMods: { dirs: ['/mwmods/tr'], content: ['TR_Mainland.esm', 'TR_Faction.esp'], archives: ['TR.bsa'], groundcover: ['Vurt_Grass.esp'] },
  });
  assert.equal(cfg, [
    'resources=./resources', 'data=./resources/vfs-mw', 'data-local=/userdata/data', 'user-data=/userdata',
    'data=/mwdata', 'config="/userdata/config/openmw"',
    'fallback-archive=Morrowind.bsa', 'fallback-archive=Tribunal.bsa', 'fallback-archive=Bloodmoon.bsa', 'fallback-archive=Extra.bsa',
    'data=/mods', 'fallback-archive=openmw-web-assets.bsa',
    'data=/mwmods/tr', 'fallback-archive=TR.bsa',
    'content=Morrowind.esm', 'content=Tribunal.esm', 'content=AA.esm', 'content=Lua.omwscripts', 'content=ZZ.esp',
    'content=TR_Mainland.esm', 'content=TR_Faction.esp',
    'groundcover=Vurt_Grass.esp',
    'content=mp.omwscripts',
    'fallback=Movies_Company_Logo,bethesda logo.bik', 'fallback=Movies_Morrowind_Logo,mw_logo.bik', 'fallback=Movies_New_Game,mw_intro.bik',
  ].join('\n'));
});

test('online: the single-player cfg hook is absent, so nothing rewrites the pinned lines', opts, () => {
  // The page defines __omwSpFinishCfg only inside the single-player branch; with it undefined
  // the code above is exactly what runs online. And if it were (wrongly) defined online, the
  // fixture would show it: prove the hook is live in this cut by defining it.
  const base = { __omwMPEnabled: true, __mwRootFiles: ROOT, __serverMods: { dirs: [], content: [], archives: [] } };
  const plain = onlineCfg({ ...base }).cfg;
  const hooked = onlineCfg({ ...base, __omwSpFinishCfg: (l: string[]) => l.concat('# sp') }).cfg;
  assert.equal(hooked, `${plain}\n# sp`, 'the cut includes the guarded hook, and only it differs');
  srcNoMatch(plain, /omwsp|# sp/);
});
