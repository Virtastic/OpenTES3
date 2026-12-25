// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1770 (OT3-1063, findings 510-515): ONE PLAYER FINISHES A QUEST WHILE A CROWD STANDS IN THE SAME
// CELL. *** UNRUN at commit time. ***
//
// A is a real browser. S1770_BOTS (default 30) protocol bots (server/bots/soak.ts --attach --onecell
// --quests) stand in Seyda Neen with A and do what the soak bots do: move, talk to FARGOTH himself and
// write their own quest stages and his local for themselves, open containers, drop and pick up things.
// The bots do not fight, and nobody else is on Fargoth's quest: kills, escorts and a crowd on the same
// quest are covered on the server by server/test/crowdquests.test.ts, not here.
//
// Steps (Fargoth's ring, as s433: the real result scripts through the mwscript: hook, not clicks):
//   1. the crowd is there: A draws at least S1770_MIN_VISIBLE other players (default 5).
//   2. TALK: Fargoth talks to A although the bots talk to him all the time; the journal reads 10.
//   3. FETCH: the ring lies in the courtyard barrel for A.
//   4. REWARD: the hand-in is written to A: journal 100, ring gone.
//   5. the bots were still there at the end, and the server's record has the quest on A alone.
// The run also prints A's median frame rate and any phase.capped / fork_capped / escort_capped lines.
// RETAIL DATA + a simulating sim peer + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { BOOT, FARGOTH, RETAIL, ROOT, SEYDA, STEP, realTables, srvEvents } from './_phase.mjs';
import { countOf, countUntil, hasExpr, pick, stageOf, storedDocs } from './_journey.mjs';

const BOTS = Number(process.env.S1770_BOTS ?? 30);
const MIN_VISIBLE = Number(process.env.S1770_MIN_VISIBLE ?? 5);
const BOT_MINUTES = Number(process.env.S1770_BOT_MINUTES ?? 8);
export const serverRules = `\n[server]\nmaxPlayers = ${BOTS * 2 + 16}\n`
  + '\n[content]\nenforce = "off"\n' // the bots present the test manifest, not A's (s42)
  + `\n[limits]\nmaxConnsPerIp = ${BOTS * 4 + 16}\nloginPerMinPerIp = 100000\n`
  + '\n[sharing]\nquestEffectCheck = "observe"\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

const QUEST = 'ms_fargothring', RING = 'ring_keley', BARREL = 'chargen barrel fatigue', BARREL_AT = '-10700,-71800,200';
const F = FARGOTH.id;
const puppetCount = async (c) => Object.keys(JSON.parse(await c.eval('window.omw.state.puppets||"{}"'))).length;
const fpsOf = (c) => c.evalAsync('new Promise(function(r){var n=0,t0=performance.now();function f(){n++; if(performance.now()-t0<2000) requestAnimationFrame(f); else r(n/((performance.now()-t0)/1000));} requestAnimationFrame(f);})');
const talk = async (c, when) => {
  await c.cmd(`dlg:${F}`);
  await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `Fargoth did not talk to A in the crowd (${when})`);
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('crowd-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the cell actors (the peer holds Seyda Neen)');
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(F)}]`, 60_000, 'A does not see Fargoth');

  const [, index, contentFile] = FARGOTH.key.split(':');
  const out = [];
  const bots = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', SEYDA,
    '--layout', 'cluster', '--bots', String(BOTS), '--minutes', String(BOT_MINUTES), '--quests', '--quest-npc', `${index}:${contentFile}`, '--no-join-probe', '--prefix', 'crowd_'],
  { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [bots.stdout, bots.stderr]) s.on('data', (d) => out.push(String(d)));
  let gone; // the exit code once the bots have left
  bots.on('exit', (code) => { gone = code ?? -1; });
  const botsHere = (when) => assert.equal(gone, undefined, `the bots left before ${when} (exit ${gone}): nothing after it was tested in a crowd\n${out.join('').slice(-1500)}`);
  const fps = [];
  try {
    // 1. the crowd
    const until = Date.now() + 180_000;
    let seen = 0;
    while ((seen = await puppetCount(a)) < MIN_VISIBLE) {
      botsHere('A saw them');
      assert.ok(Date.now() < until, `A draws only ${seen} other players after 3 minutes (want ${MIN_VISIBLE})`);
      await ctx.sleep(2_000);
    }
    fps.push(await fpsOf(a));
    // 2. talk
    await talk(a, 'first talk');
    await a.cmd(`mwscript:${F}:Journal MS_FargothRing 10`);
    await a.waitFor(hasExpr('journalEngine', QUEST, 10), STEP, `asking about the ring did not write ${QUEST} 10`);
    assert.ok(!a.logMatches(/mpTestRunScript: engine built without OMW_TEST_HOOKS/).length, 'the engine has no mp.testRunResult: bake it with TEST_HOOKS=1');
    await a.cmd('dlg:release');
    // 3. fetch
    const home = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
    await a.cmd(`snapto:${BARREL_AT}`);
    await ctx.sleep(2_000);
    await a.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
    await a.cmd(`loot:${BARREL}:${RING}`);
    await a.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, 'the loot: hook never answered for the barrel');
    assert.equal(String(await a.eval('window.omw.state.lootTest')), 'moved:1', 'the barrel did not hold the ring for A');
    await ctx.sleep(6_000); // the take's answer and any undo
    assert.equal(await countOf(a, RING), 1, 'the ring A took from the barrel was taken back');
    await a.cmd(`snapto:${Math.round(home.x)},${Math.round(home.y)},${Math.round(home.z + 10)}`);
    await ctx.sleep(2_000);
    fps.push(await fpsOf(a));
    // 4. reward
    await talk(a, 'the hand-in');
    for (const line of ['Journal MS_FargothRing 100', `additem "${RING}" 1`, `player->removeitem "${RING}" 1`, 'moddisposition 50']) await a.cmd(`mwscript:${F}:${line}`);
    await a.waitFor(hasExpr('journalEngine', QUEST, 100), STEP, `the hand-in did not write ${QUEST} 100`);
    assert.equal(await countUntil(ctx, a, RING, (n) => n === 0, 10_000), 0, 'the ring did not leave the pack at the hand-in');
    await a.cmd('dlg:release');
    fps.push(await fpsOf(a));
    // 5. the crowd was there all along
    botsHere('A had finished');
    assert.ok(await puppetCount(a) >= MIN_VISIBLE, 'the crowd had left A\'s sight before the end');
    await ctx.sleep(4_000);
    assert.equal(await stageOf(a, QUEST), 100, 'the stage did not hold');
  } finally {
    if (gone === undefined) bots.kill('SIGTERM');
  }
  const on = (await storedDocs(ctx)).filter((d) => pick(d.journal ?? {}, QUEST) !== undefined);
  assert.equal(on.length, 1, `${on.length} stored characters hold ${QUEST}; only A was on it`);
  assert.equal(pick(on[0].journal, QUEST), 100, "the server's record of A is not at the end of the quest");
  for (const ev of ['phase.capped', 'phase.fork_capped', 'phase.escort_capped']) ctx.log(`${ev}: ${srvEvents(ctx, ev).length}`);
  ctx.log(`A's frame rate in the crowd (3 readings of 2 s): ${fps.sort((x, y) => x - y).map((f) => f.toFixed(1)).join(' / ')}`);
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log(`PASS: A finished Fargoth's ring with ${BOTS} other players in the cell`);
}
