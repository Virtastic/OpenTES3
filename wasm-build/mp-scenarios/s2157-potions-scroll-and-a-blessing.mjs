// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2157: POTIONS, SCROLLS AND A BLESSING (findings 1370, 1371 and 1375; OT3-2477, OT3-2478, OT3-2530). A plays,
// B stands by in Seyda Neen and looks at A.
//   1. 1371: A drinks two Standard Rising Force Potions (30 s each), 14 s apart. B's copy of A carries two effects,
//      then one, then none. Before the fix it carried one, and none once the first had run out. (The body that fights
//      takes the same message by the same code, MP_AvatarActiveSpells; B's copy is the one a harness can read.)
//   2. 1370: a Scroll of Healing (10 points a second for 5 s) heals 50 on the bars the sim peer reports, not 100.
//   3. 1370: a Scroll of Invisibility: B's copy of A takes the effect. Before the fix an item's magic was not shown.
//   4. 1375: Tralas Rendas's blessing in Maar Gan's shrine, `Cast "shrine_maargan_npc_sp" Player`, reaches A.
// SEAMS (logged): the items by give:, the health to heal by sethpbase: (s146), the way to Maar Gan by PositionCell,
// and the blessing's result line by mwscript: inside a granted conversation (the line needs a pilgrim's quest).
// Two scrolls are cast as a player does it: chosen in the magic menu, the spell stance, the use key (s146).
// SERVER: the generated content-table.json (written here, then a restart: dialogueCasts). Script classes stay off:
// none of the three needs them. RETAIL DATA + managed peer + TEST_HOOKS. Needs an engine rebake, a peer and a server
// with the three findings. Unrun at commit.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptMove } from './_contract.mjs';
import { RETAIL, ROOT, STEP, seydaPair } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000; // about 7 expected; the table, the restart and both boots count

const LEVITATE = 'p_levitation_s', LEVITATE_S = 30, GAP_S = 14;
const HEAL = 'sc_healing', HEAL_POINTS = 50, HIDE = 'sc_invisibility';
const PRIEST = 'tralas rendas', BLESSING = 'shrine_maargan_npc_sp', SHRINE = 'Maar Gan, Shrine';
const PRIEST_AT = { x: -1838, y: 1331, z: 920 }; // Morrowind.esm

/** The real content table for this run's server (s429). */
function writeContentTable(ctx) {
  const data = join(ROOT, 'play', 'mwdata'), out = join(ctx.serverDataDir, 'content-table.json');
  const esms = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(data, f)).filter((p) => existsSync(p));
  execFileSync(process.execPath, [join(ROOT, 'server', 'tools', 'gen-content-table.mjs'), '--out', out, ...esms], { stdio: 'pipe' });
  return JSON.parse(readFileSync(out, 'utf8'));
}
const bars = async (c) => { const m = /^(\d+)\/(\d+)$/.exec(String(await c.eval('window.omw.state.selfStats'))); return m && { c: Number(m[1]), b: Number(m[2]) }; };
async function ask(c, cmd, key) {
  await c.eval(`window.omw.state.${key} = null; 'cleared'`);
  await c.cmd(cmd);
  await c.waitFor(`typeof window.omw.state.${key} === 'string'`, 10_000, `${c.name}: ${cmd} answered`);
  return String(await c.eval(`window.omw.state.${key}`));
}
const activesOf = async (c) => (await ask(c, 'actives', 'actives')).split(',').filter(Boolean);
async function castScroll(ctx, c, id) {
  await c.cmd(`give:${id}`);
  await ctx.sleep(1_500);
  await c.cmd(`selectench:${id}`);
  await ctx.sleep(1_000);
  assert.equal(await ask(c, 'selected', 'selected'), `item:${id}`, `${id} is chosen in the magic menu`);
  await c.cmd('stance:spell');
  await ctx.sleep(700);
  await c.cmd('press:400');
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 1370: 'a scroll heals once, and a friend sees the invisibility a scroll gives',
    1371: 'the second of two identical potions outlives the first on the shared body',
    1375: 'a blessing given in talk reaches the player' });
  await v.play(async () => {
    const [a, b] = await v.need('both in Seyda Neen', async () => {
      const table = writeContentTable(ctx);
      assert.ok((table.dialogueCasts ?? []).some((r) => r[0] === PRIEST && r[2] === BLESSING), 'the table holds the priest\'s line');
      await ctx.serverRestart({ downMs: 1_000 });
      const pair = await seydaPair(ctx, ['magic-a', 'magic-b']);
      for (const c of pair) await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name} is settled`);
      return pair;
    });
    const row = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(await a.eval('window.omw.state.playerId')))}]||{})`;
    const seen = async () => JSON.parse(await b.eval(`JSON.stringify(${row}.actives||[])`));
    await v.need('B sees A, with no magic on', async () => {
      await b.waitFor(`${row}.x !== undefined`, 120_000, 'B has a copy of A');
      await b.waitFor(`(${row}.actives||[]).length === 0`, STEP, 'no effect on it');
    });

    await v.beat([1371], 'B sees two potions run, then the second alone, then none', async () => {
      ctx.log(`SEAM: two ${LEVITATE} by give:`);
      await a.cmd(`give:${LEVITATE}`); await a.cmd(`give:${LEVITATE}`);
      await ctx.sleep(1_500);
      await a.cmd(`use:${LEVITATE}`);
      await b.waitFor(`(${row}.actives||[]).length === 1`, 10_000, 'the first potion on B\'s copy of A');
      await ctx.sleep(GAP_S * 1000);
      await a.cmd(`use:${LEVITATE}`);
      const counts = [];
      for (const end = Date.now() + (LEVITATE_S + 25) * 1000; Date.now() < end; await ctx.sleep(700)) {
        const n = (await seen()).length;
        if (counts.at(-1) !== n) { counts.push(n); ctx.log(`  B's copy of A carries ${n}`); }
        if (n === 0) break;
      }
      assert.equal(counts.filter((n, i) => i > 0 || n !== 1).join(','), '2,1,0', `the number of effects over time was ${counts}`);
    }, { ms: 120_000 });

    await v.beat([1370], 'a Scroll of Healing heals its 50 points once', async () => {
      const at = await bars(a);
      ctx.log(`SEAM: room to heal by sethpbase: (${at.c}/${at.b})`);
      await a.cmd(`sethpbase:${at.b + 60}`);
      await a.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[1]) >= ${at.b + 58}`, STEP, 'the maximum rose');
      const low = await bars(a);
      assert.ok(low.b - low.c >= HEAL_POINTS + 8, `room for more than one heal is needed (${low.c}/${low.b})`);
      await castScroll(ctx, a, HEAL);
      await a.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[0]) > ${low.c + 3}`, STEP, 'the heal began');
      await ctx.sleep(12_000); // five seconds of it, and the reports after it
      const now = await bars(a), got = now.c - low.c;
      ctx.log(`  ${low.c} -> ${now.c} of ${now.b}`);
      assert.ok(Math.abs(got - HEAL_POINTS) <= 4, `the scroll healed ${got}, not ${HEAL_POINTS}`);
    }, { ms: 120_000 });

    await v.beat([1370], 'B sees A fade by a Scroll of Invisibility', async () => {
      const had = (await seen()).length;
      await castScroll(ctx, a, HIDE);
      await b.waitFor(`(${row}.actives||[]).length > ${had}`, 20_000, 'the scroll\'s effect on B\'s copy of A');
      ctx.log(`  the copy: ${await b.eval(`JSON.stringify(${row}.fade||null)`)}`);
      await b.waitFor(`Number((${row}.fade||{}).inv) > 0`, 10_000, 'and it is drawn faded');
    }, { ms: 60_000 });

    await v.need('A in the shrine of Maar Gan', async () => {
      ctx.log('SEAM: to Maar Gan by PositionCell');
      await scriptMove(ctx, a, 'fargoth', `Player->PositionCell ${PRIEST_AT.x} ${PRIEST_AT.y + 110} ${PRIEST_AT.z} 0 "${SHRINE}"`, /maar gan, shrine/i, 'in the shrine');
      await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(PRIEST)}]`, 60_000, 'the priest is there');
      await ctx.sleep(3_000); // the count below is this room's by now
      await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 60_000, 'the sim peer holds the priest');
    });
    await v.beat([1375], 'Tralas Rendas\'s blessing reaches A', async () => {
      assert.ok(!(await activesOf(a)).includes(BLESSING), 'no blessing yet');
      for (let i = 0; i < 3; i++) {
        await a.cmd(`dlg:${PRIEST}`);
        if (await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 10_000, 'the talk is granted').then(() => true, () => false)) break;
        assert.ok(i < 2, `the talk was not granted: ${await a.eval('window.omw.state.dialogueLock')}`);
      }
      ctx.log('SEAM: the result line by mwscript:');
      await a.cmd(`mwscript:${PRIEST}:Cast "${BLESSING}" Player`);
      await ctx.sleep(1_000);
      await a.cmd('dlg:release');
      let on = [];
      for (const end = Date.now() + 25_000; Date.now() < end && !on.includes(BLESSING); await ctx.sleep(1_000)) on = await activesOf(a);
      assert.ok(on.includes(BLESSING), `the blessing never came (on A: ${on})`);
    }, { ms: 90_000 });
    assert.deepEqual([...a.luaErrors(), ...b.luaErrors()], [], 'no Lua error');
  });
}
