// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 666: the cell being loaded is named to the page as its loading screen starts, and the worker
// fetches its files four at a time beside the engine's own reads. The models, that is: which textures
// they use came back to the page as a message, and the page answered with a second request. A page
// blocked in that very load hears no message until it is over, so every texture of a journey, a Recall
// or a crossing was read one at a time. The worker now knows where the textures are, and goes on
// by itself. Runs the real page and worker source of play/streamfs.js, with the page deaf.

import test from 'node:test';
import assert from 'node:assert/strict';
import { bsa, game, skip, until } from './streamfsgame';

const CHUNK = 2048 * 1024;
const nif = (tex: string, size = 4000) => { const b = new Uint8Array(size); b.set(new TextEncoder().encode(tex), size >> 1); return b; };
const at = (g: { fetched: string[] }, f: string) => g.fetched.indexOf(f);

test('finding 666: the textures of the cell being loaded are fetched while the page is blocked in the load', { skip, timeout: 20_000 }, async () => {
  const g = game({ 'meshes/x/dock.nif': nif('Tx_dock.tga'), 'textures/tx_dock.dds': new Uint8Array(500), 'textures/tx_dock.tga': new Uint8Array(500) });
  g.blocked.on = true;
  g.SF.prefetchPaths(['meshes/x/dock.nif'], undefined, true);
  await until('the texture is fetched', () => g.fetched.includes('textures/tx_dock.dds@0'));
  assert.ok(!g.fetched.includes('textures/tx_dock.tga@0'), '.dds preferred, as the engine resolves it');
  g.unblock();
  assert.equal(g.fetched.length, 2, 'and not fetched again once the page hears');
});

test('finding 666: as the engine finds them: a loose file over an archive, a later archive over an earlier one', { skip, timeout: 20_000 }, async () => {
  const far = (files: Record<string, Uint8Array>) => bsa({ 'textures/pad.dds': new Uint8Array(CHUNK), ...files }); // past the directory's chunk
  const g = game({
    'Morrowind.bsa': far({ 'textures/a.dds': new Uint8Array(CHUNK), 'textures/b.dds': new Uint8Array(CHUNK) }),
    'Bloodmoon.bsa': far({ 'textures/b.dds': new Uint8Array(CHUNK) }),
    'textures/a.dds': new Uint8Array(500),
    'meshes/m.nif': nif('a.tga\0b.tga\0textures\\c.dds'),
  });
  await g.SF.preload([{ path: '/mwdata/Morrowind.bsa', offs: [0] }, { path: '/mwdata/Bloodmoon.bsa', offs: [0] }]);
  g.fetched.length = 0;
  g.blocked.on = true;
  g.SF.prefetchPaths(['meshes/m.nif'], undefined, true);
  await until('both textures', () => g.fetched.includes('textures/a.dds@0') && g.fetched.some((f) => f.startsWith('Bloodmoon.bsa')));
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!g.fetched.some((f) => f.startsWith('Morrowind.bsa')), 'neither from the archive that is overridden');
});

test('finding 666: the nearest models\' textures come before the farthest models, and what is stored is not fetched again', { skip, timeout: 20_000 }, async () => {
  const files: Record<string, Uint8Array> = { 'textures/near.dds': new Uint8Array(500), 'textures/had.dds': new Uint8Array(500) };
  const models = Array.from({ length: 24 }, (_, i) => `meshes/m${i}.nif`);
  models.forEach((m, i) => { files[m] = nif(i === 0 ? 'near.dds\0had.dds' : 'none.dds'); });
  const g = game(files);
  g.SF.prefetchPaths(['textures/had.dds'], false);
  await until('stored', () => g.store.size === 1);
  g.blocked.on = true;
  g.SF.prefetchPaths(models, undefined, true);
  await until('all', () => models.every((m) => at(g, `${m}@0`) >= 0) && at(g, 'textures/near.dds@0') >= 0);
  assert.ok(at(g, 'textures/near.dds@0') < at(g, 'meshes/m12.nif@0'), g.fetched.join(' '));
  assert.equal(g.fetched.filter((f) => f === 'textures/had.dds@0').length, 1);
});

test('finding 666: a renewed address reaches the worker\'s list', { skip, timeout: 20_000 }, async () => {
  const g = game({ 'meshes/m.nif': nif('a.dds'), 'meshes/n.nif': nif('b.dds'), 'textures/a.dds': new Uint8Array(500), 'textures/b.dds': new Uint8Array(500), 'moved/b.dds': new Uint8Array(500) });
  g.SF.prefetchPaths(['meshes/m.nif'], undefined, true);
  await until('the first load', () => g.fetched.includes('textures/a.dds@0'));
  g.SF.setUrl('/mwdata/textures/b.dds', 'mwdata/moved/b.dds');
  g.blocked.on = true;
  g.SF.prefetchPaths(['meshes/n.nif'], undefined, true);
  await until('the second load', () => g.fetched.includes('moved/b.dds@0'));
});
