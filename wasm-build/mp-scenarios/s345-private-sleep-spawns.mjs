// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s345 (OT3-278): A SLEEPER'S SCRIPTED ATTACKER IS THEIRS ALONE.
//
// dbattackscript / sleepers run PlaceAtPC on GetPCSleep. With a peer simulating the cell the
// client's engine reports the spawn and the server has the peer make it. It used to be one SHARED
// net actor, deduplicated per record+cell for 5 s: two sleepers in one inn got one assassin, and
// everyone could see, fight and loot it. Now ([sharing] privateScriptSpawns, default on) each
// requesting character gets its own, shown only to them (and party members following them).
//
// Three clients in one peer-held cell: A and B "sleep" (the scriptspawn: test hook sends what the
// PlaceAtPC note sends), C stays awake. A and B must each build exactly one new net actor of the
// record, and C must build none. Needs the native peer: SKIP otherwise.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const SPOT = '-12500,-53100,512';
const RECORD = 'db_assassin1';

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-7');
  if (!simPeer) {
    ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).');
    return;
  }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const [a, b, c] = await Promise.all([
    ctx.launchClient('bot-a', '', BOOT),
    ctx.launchClient('bot-b', '', BOOT),
    ctx.launchClient('bot-c', '', BOOT),
  ]);
  for (const x of [a, b, c]) await x.cmd('snapto:' + SPOT);
  const mine = async (x) => Object.values(JSON.parse(await x.eval('window.omw.state.netObjects||"{}"')))
    .filter((r) => String(r).toLowerCase() === RECORD).length;
  // Let the cell's own levelled creatures be named first, then count from there.
  await a.waitFor('Number(window.omw.state.actorCount||0) > 0', 60_000, 'A sees cell actors');
  const base = { a: await mine(a), b: await mine(b), c: await mine(c) };

  await a.cmd('scriptspawn:' + RECORD);
  await b.cmd('scriptspawn:' + RECORD);
  const want = (n) => `Object.values(JSON.parse(window.omw.state.netObjects||"{}")).filter((r) => String(r).toLowerCase() === ${JSON.stringify(RECORD)}).length >= ${n}`;
  await a.waitFor(want(base.a + 1), 60_000, 'A built her assassin');
  await b.waitFor(want(base.b + 1), 60_000, 'B built his assassin');
  await new Promise((r) => setTimeout(r, 5000));
  const got = { a: await mine(a), b: await mine(b), c: await mine(c) };
  ctx.log(`assassins built: base=${JSON.stringify(base)} now=${JSON.stringify(got)}`);
  assert.equal(got.a - base.a, 1, 'A is shown exactly one assassin (hers)');
  assert.equal(got.b - base.b, 1, 'B is shown exactly one assassin (his: no cross-player dedupe)');
  assert.equal(got.c - base.c, 0, 'the awake bystander is shown neither');
  ctx.log('ok: two sleepers, two private assassins, none for the bystander');
}
