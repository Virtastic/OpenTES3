// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1782 (OT3-2024, finding 537): AN ENEMY'S ARROW FLIES ON YOUR SCREEN. NPCs and creatures shoot on
// the sim peer; until now nobody was shown the shot, so a bow was drawn and the hit came from
// nowhere. The peer's engine now notes the launch (projectilemanager.cpp noteLaunch), actors.lua
// sends ActorProjectile, the server relays it, and the player's engine flies a cosmetic copy from
// its puppet of the archer.
//
// A retail `skeleton archer` (Morrowind.esm: long bow, iron arrows, Fight 90) is raised beside the
// player with the scriptspawn: test hook (s345), once the player stands on the spot: the hook takes the
// place they are in at that moment. Proof: the player's engine flew an arrow (iron, or a better one
// from the archer's levelled 50) from an actor's copy (projFlownLast, whose shooter key starts with `a`
// for an actor and is a player id for a friend's shot, s520), while the player shot nothing (projSent 0).
// Written without a run: needs a rebaked engine and peer.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapTo } from './_dayone.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const SPOT = { x: -12500, y: -53100, z: 512 }; // cell -2,-7
const RECORD = 'skeleton archer';

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-7');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const a = await ctx.launchClient('bot-a', '', BOOT);
  await snapTo(ctx, a, SPOT, { cell: '-2,-7', what: 'the open ground of -2,-7' });
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, 'the peer holds -2,-7');
  await a.cmd('scriptspawn:' + RECORD);
  await a.waitFor(`Object.values(JSON.parse(window.omw.state.netObjects||"{}")).some((r) => String(r).toLowerCase() === ${JSON.stringify(RECORD)})`,
    60_000, 'the archer stands on the player\'s screen');
  const flew = '/^arrow:[^:]+:a/.test(String(window.omw.state.projFlownLast||""))';
  try {
    await a.waitFor(flew, 120_000, 'the archer\'s arrow flies on the player\'s screen');
  } finally {
    ctx.log(`projFlown=${await a.eval('window.omw.state.projFlown||"0"')} last=${await a.eval('window.omw.state.projFlownLast||""')} `
      + `projSent=${await a.eval('window.omw.state.projSent||"0"')} bars=${await a.eval('window.omw.state.selfStats||""')}`);
  }
  assert.equal(Number(await a.eval('window.omw.state.projSent||0')), 0, 'the player shot nothing: the arrow is the archer\'s');
  ctx.log('ok: an enemy\'s arrow flew on the player\'s screen');
}
