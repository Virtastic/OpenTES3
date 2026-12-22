// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2120: A FULL WORLD (OT3-1063 findings 1257, 1258; OT3-2406, OT3-2407). A world for one player: the second one waits
// in line longer than the 45 s after which the client used to give up, reads which number they are, and gets in by
// themselves, on the same page, once the first has left. Meanwhile the first drops for a moment and must get their
// place back before the one who waits.
import assert from 'node:assert/strict';

export const serverRules = '\n[server]\nmaxPlayers = 1\n';
const joined = 'window.omw.state.state === "Joined"';
const seen = `(function(){ var l = document.getElementById('loading'); return l && !l.classList.contains('hide') ? l.innerText.replace(/\\s+/g, ' ') : ''; })()`;

export default async function run(ctx) {
  const a = await ctx.launchClient('first');
  const b = await ctx.launchClient('waiting', '', { waitExpr: '/in line/.test(String(window.omw.state.worldQueue || ""))',
    waitWhat: 'told to wait in line', expectStuckLoading: true });
  await b.eval('window.__samePage = true');
  await b.waitFor(`/Waiting for a place.*number 1 in line/i.test(${seen})`, 20_000, 'the screen says which number in line');
  for (let i = 0; i < 6; i++) {
    await ctx.sleep(10_000);
    assert.notEqual(await b.eval('window.omw.state.state'), 'Failed', `${(i + 1) * 10} s in line: ${await b.eval('window.omw.state.lastError')}`);
  }

  const n = await a.eval('Number(window.omw.state.reconnectTotal || 0)');
  await ctx.serverRestart({ downMs: 3000 }); // both redial at once; the place is the first one's
  await a.waitFor(`Number(window.omw.state.reconnectTotal || 0) > ${n} && ${joined}`, 120_000, 'the first gets their place back');
  assert.notEqual(await b.eval('window.omw.state.state'), 'Joined', 'the one who waits did not take it');

  a.close();
  await b.waitFor(joined, 200_000, 'the next in line gets in'); // the closed tab's place is kept two minutes
  assert.equal(await b.eval('window.__samePage === true'), true, 'without a reload');
  await b.waitFor(`${seen} === ''`, 60_000, 'and sees the world');
}
