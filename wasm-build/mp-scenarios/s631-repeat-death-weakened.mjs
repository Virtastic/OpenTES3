// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s631 (OT3-175): A SECOND DEATH WITHIN FIVE MINUTES COMES BACK WEAKENED, AND NOTHING IS LOST.
// Death costs no items. The server's respawn plugin (plugins/builtin/respawn.ts) marks the
// PlayerResurrect of a second death inside 5 minutes, from level 5, with weakened: true; the
// client (global.lua -> player.lua MP_DoResurrect) then sets health, magicka and fatigue to half
// their base instead of full. test/respawn.test.ts proves the server's rule with a fake API;
// nothing proved the rest of the chain: a real death on the peer-ruled body, the flag on the
// wire, the client applying it, and the peer's avatar rebuild (AvatarResurrect) not handing the
// health back in the same breath.
//
// Asserted, for a level-6 character drowned twice in a row (s77's honest death, _death.mjs):
//   1. the first death's respawn.sent says weakened:false and the player comes back at full;
//   2. the second, inside 5 minutes, says weakened:true; the client comes back at about half
//      health (<= 55% of base, > 0), the peer's own report of the body agrees once settled
//      (a rebuild at full would undo the debuff), and the player is told why in chat;
//   3. nothing carried is lost across both deaths (the pack's gold and a given iron dagger).
// RETAIL DATA + an engine baked with TEST_HOOKS=1 + the managed peer (s77).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drown } from './_death.mjs';
import { countOf, give, srv } from './_journey.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const managedPeer = true; // s77: the sea bed is out of a hand-started peer's range
export const serverRules = `
[content]
enforce = "off"
`;

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const LEVEL = 6;
const parse = (s) => { const m = /^(-?\d+)\/(\d+)$/.exec(String(s ?? '')); return m ? { cur: Number(m[1]), base: Number(m[2]) } : null; };
const peerBars = async (c) => parse(await c.eval('window.omw.state.selfStats'));
const clientHp = async (c) => Number(await c.eval('window.omw.state.hp||"NaN"'));
const chatSays = async (c, re) => JSON.parse(await c.eval('window.omw.state.chatLog||"[]"')).some((m) => re.test(String(m.text ?? '')));
// Two things carried through both deaths: the pack's gold and one item given for the purpose.
const KEPT = ['gold_001', 'iron dagger'];

async function dieOnce(ctx, c, n) {
  // Counted from here, not from the start: a first death answered twice (finding 2807) stood for the second one.
  const before = srv(ctx, 'respawn.sent').length;
  await drown(c, ctx);
  const by = Date.now() + 300_000;
  let lastSaid = 0;
  while (Date.now() < by && srv(ctx, 'respawn.sent').length <= before) {
    if (Date.now() - lastSaid > 20_000) {
      lastSaid = Date.now();
      ctx.log(`  death ${n}: waiting to drown (peer ${await c.eval('window.omw.state.selfStats')}, client hp ${await c.eval('window.omw.state.hp')})`);
    }
    await ctx.sleep(1_000);
  }
  const sent = srv(ctx, 'respawn.sent');
  assert.ok(sent.length > before, `death ${n}: the server logged no respawn.sent (never drowned, or the death never reached the server)`);
  await c.cmd('walk:0,0,1'); // let go of the sneak-hold drown() left running
  await c.waitFor('(function(){var m=/^(\\d+)\\//.exec(window.omw.state.selfStats||""); return !!m && Number(m[1]) > 0;})()',
    STEP, `death ${n}: the peer reports a living avatar after the respawn`);
  await ctx.sleep(6_000); // the respawn teleport, the avatar rebuild and the first bar reports settle
  return sent[before];
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent'); return; }
  const peer = ctx.startSimPeer('-2,-9');
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset)'); return; }
  const a = await ctx.launchClient('twice', '', BOOT);
  await a.waitFor("window.omw.state.selfStats !== undefined", 300_000, 'the peer reports this player\'s bars (MP_SelfStats)');
  // One level at a time, each step waited for on the server's roster: the server refuses a
  // jump of more than one (#369, state.implausible_gain level_jump) and keeps its own level, so
  // a straight setlevel:6 left the server at 1 and the debuff waived (sweep of 1d545cd5).
  const serverLevel = async () => (await ctx.serverStatus()).players.find((p) => p.name === a.name)?.level;
  for (let lvl = 2; lvl <= LEVEL; lvl++) {
    await a.cmd(`setlevel:${lvl}`);
    let got;
    for (const until = Date.now() + STEP; Date.now() < until;) {
      got = await serverLevel();
      if (got === lvl) break;
      await ctx.sleep(300);
    }
    if (got !== lvl) {
      const said = srv(ctx, 'state.implausible_gain').slice(-3).map((e) => JSON.stringify(e)).join(' | ') || 'none';
      throw new Error(`the server never took level ${lvl} (its roster says ${got}); refusals: ${said}`);
    }
  }
  await a.cmd('levelof');
  await a.waitFor(`window.omw.state.levelOf === "${LEVEL}"`, STEP, `the character is level ${LEVEL} (the debuff is waived below 5)`);
  await give(ctx, a, 'iron dagger', 1);
  const items0 = {};
  for (const id of KEPT) items0[id] = await countOf(a, id);
  ctx.log(`level ${LEVEL}; bars ${await a.eval('window.omw.state.selfStats')}; carrying ${JSON.stringify(items0)}`);

  // --- 1. the first death is free.
  const first = await dieOnce(ctx, a, 1);
  ctx.log(`death 1: respawn.sent via=${first.via} weakened=${first.weakened}; client hp ${await clientHp(a)}, peer ${await a.eval('window.omw.state.selfStats')}`);
  assert.equal(first.weakened, false, 'the first death was weakened: only a second one within 5 minutes may be');
  const full = await peerBars(a);
  assert.ok(full && full.cur >= full.base * 0.9, `after the first death the player came back at ${full?.cur}/${full?.base}, not full`);

  // --- 2. the second, inside 5 minutes, comes back at half.
  const t1 = Date.now();
  const second = await dieOnce(ctx, a, 2);
  const gap = Math.round((Date.now() - t1) / 1000);
  ctx.log(`death 2 (${gap} s later): respawn.sent via=${second.via} weakened=${second.weakened}; client hp ${await clientHp(a)}, peer ${await a.eval('window.omw.state.selfStats')}`);
  assert.ok(gap < 290, `the second death took ${gap} s: past the 5-minute window, so this run cannot judge the debuff (machine too slow)`);
  assert.equal(second.weakened, true, 'the second death within 5 minutes was not marked weakened by the server');
  const base = full.base;
  const hp = await clientHp(a);
  assert.ok(hp > 0 && hp <= base * 0.55, `the client came back at ${hp}/${base} after the second death: expected about half (weakened)`);
  const peerNow = await peerBars(a);
  assert.ok(peerNow && peerNow.cur > 0 && peerNow.cur <= base * 0.55,
    `the peer's avatar reports ${peerNow?.cur}/${peerNow?.base} after the second death: the body rebuild handed the health back, undoing the debuff`);
  assert.ok(await chatSays(a, /return weakened/), 'the player was not told why they came back weakened (server chat line)');

  // --- 3. nothing was lost.
  const lost = [];
  for (const id of KEPT) { const n = await countOf(a, id); if (n < items0[id]) lost.push(`${id} ${items0[id]}->${n}`); }
  assert.deepEqual(lost, [], `items were lost across two deaths: ${lost.join(', ')}`);
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors during the deaths:\n' + errs.join('\n'));
  ctx.log('PASS: first death free, second within 5 minutes back at half health (client and peer agree), nothing lost');
}
