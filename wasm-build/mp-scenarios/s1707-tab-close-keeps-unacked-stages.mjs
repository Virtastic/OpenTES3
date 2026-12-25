// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1707 (OT3-1063 finding 405, OT3-1803): JOURNAL STAGES THE SERVER NEVER ACKNOWLEDGED SURVIVE A
// CLOSED TAB. The outbox kept its un-acknowledged one-shots in the page's Lua memory only, so a tab
// closed (or crashed, or killed in the background) before the Ack took them along and the next
// login rolled the character back. Now the durable tail is written through to localStorage
// (omwmp:outbox:<character>) and the next page's first Welcome replays the entries above the ack.
// Proof: the page's socket goes silent (WebSocket.prototype.send swallowed: a dead link, nothing
// reaches the server, so nothing is acknowledged), five journal stages are written, the stored
// journal is checked to hold them, the tab is reloaded (same browser profile, so the same
// localStorage), and after the rejoin: the engine journal has every stage, the stored journal is
// cleared by the ack, the restore ran once, and the server's journalLog holds each stage exactly once.
// Written, not run (needs an engine rebake with 6da7e1add).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { stageExpr, stageOf } from './_dialogue.mjs';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const STEP = 120_000;
// Retail journal DIALs at stage 10 (Journal is unconditional); none is touched by the start.
const STAGES = ['mv_wanderingpilgrim', 'mv_missingcompanion', 'mv_traderabandoned', 'mv_strayedpilgrim', 'mv_poorpilgrim'];

const STORED = `(function(){var n={};for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k.indexOf('omwmp:outbox:')===0){try{var j=JSON.parse(localStorage.getItem(k));(j.entries||[]).forEach(function(e){if(e.name==='JournalEntry'){var q=String(e.body&&(e.body.quest||e.body.questId||e.body.id)||'').toLowerCase();n[q]=(n[q]||0)+1;}});}catch(e){}}}return JSON.stringify(n);})()`;

function serverLog(ctx, quests) {
  const db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'), { readOnly: true });
  try {
    const counts = {};
    for (const r of db.prepare('SELECT doc FROM players').all()) {
      const d = JSON.parse(r.doc);
      for (const e of d.journalLog ?? []) {
        const q = String(e.q).toLowerCase();
        if (quests.includes(q) && e.i === 10) counts[q] = (counts[q] ?? 0) + 1;
      }
    }
    return counts;
  } finally { db.close(); }
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('bot-a', '', BOOT);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', STEP, 'the character is settled');
  await ctx.sleep(4_000);

  // A dead link: every frame the page sends from now on is swallowed, so the server never sees
  // (or acknowledges) the stages below.
  await a.eval(`(function(){var o=WebSocket.prototype.send;window.__s1707mute=true;WebSocket.prototype.send=function(d){if(window.__s1707mute)return;return o.call(this,d);};return 'muted';})()`);
  for (const q of STAGES) await a.cmd(`quest:${q}:10`);
  for (const q of STAGES) await a.waitFor(stageExpr(q, 10), 20_000, `${q} 10 is in the engine journal`);
  await a.waitFor(`Object.keys(JSON.parse(${STORED})).length >= ${STAGES.length}`, 15_000, 'the un-acknowledged stages are in the stored outbox journal');
  const stored = JSON.parse(await a.eval(STORED));
  ctx.log(`stored outbox journal before the close: ${JSON.stringify(stored)}`);
  for (const q of STAGES) assert.equal(stored[q], 1, `${q} is stored once (got ${stored[q]})`);

  // The tab closes before any Ack (a reload is the same page lifetime ending; the profile, and so
  // localStorage, is kept). The reload also drops the patched send.
  await a.reload();
  await a.waitFor('window.omw.state.state === "Joined"', 300_000, 'back in the world after the reload');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', STEP, 'the character is restored');
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
  const missing = [];
  for (const q of STAGES) if (Number(await stageOf(a, q) ?? 0) !== 10) missing.push(q);
  assert.deepEqual(missing, [], `stage(s) lost with the closed tab: ${missing.join(', ')}`);
  await a.waitFor(`Object.keys(JSON.parse(${STORED})).length === 0`, 30_000, 'the replay was acknowledged and the stored journal cleared');

  // Write-behind: give the server time to flush the doc, then read journalLog.
  let counts = {};
  for (let i = 0; i < 20; i++) {
    counts = serverLog(ctx, STAGES);
    if (STAGES.every((q) => counts[q])) break;
    await ctx.sleep(2_000);
  }
  ctx.log(`server journalLog counts: ${JSON.stringify(counts)}`);
  for (const q of STAGES) assert.equal(counts[q], 1, `${q} 10 is in the server's journal exactly once (got ${counts[q] ?? 0})`);
  a.close();
  ctx.log('PASS: stages the server never acknowledged survive a closed tab and arrive exactly once');
}
