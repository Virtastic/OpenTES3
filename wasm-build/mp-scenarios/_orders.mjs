// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// SET IT WHERE IT COUNTS, AND SEE THAT IT ARRIVED (OT3-3764). The simulator has the people and the creatures, and it has
// the players' health. What a scenario sets on its own page only is gone with the simulator's next word, and until then the
// page reads back what the scenario itself put there. So:
//   - `mwscript:<who>:SetHealth 600` (runLine) is run as a line of a conversation, and such a line is no order: health, magicka,
//     fatigue, attributes, skills, spells and the Fight, Flee, Alarm and Hello of a person or creature change on this page alone.
//     Run as a script that every player's engine runs for itself (mwscriptas:), the same line is an order: the page does not
//     touch the number, the server passes it on, the simulator does it. `orderAs`, `weaken`, `strengthen`.
//   - `sethp:5` takes nothing from a player: the server takes a raise from a page, and no loss. A script's
//     Player->ModCurrentHealth is a loss it does take. `loseHealth`.
// server/test/rightside.test.ts refuses the old way in every new scenario. It needs [sharing] scriptClasses, as players have it.
import { SCRATCH } from './_mwread.mjs';
import { srvEvents } from './_phase.mjs';
import { barsOf } from './_journey.mjs';
import { runLine, seam } from './_trib.mjs';
import { Unjudged, low, until } from './_parts.mjs';

/** A script of the game that runs on every player's engine and that the server has no rule of its own for (s1481, s1581, s2228). */
export const ORDER_SCRIPT = 'matchmakefons';

/** `line` on `who`, run as `script`, until the server has passed the order on or `over()`. */
export async function orderAs(ctx, c, script, who, line, kind, over = async () => false) {
  seam(ctx, c, `${line} on ${who}, as ${script}`);
  const sent = () => srvEvents(ctx, 'world.script_order', 1e9).filter((e) => e.kind === kind && low(e.script) === script).length, had = sent();
  for (let i = 0; i < 3; i++) {
    if (await over()) return;
    await c.cmd(`mwscriptas:${script}:${who}:${line}`);
    if (await until(ctx, async () => sent() > had || await over(), 12_000)) return;
  }
  throw new Unjudged(`the server passed no "${line}" on to the simulator`);
}
/** What the engine of `c` says of the health of `who`; null: it knows nobody of that name. After an order it is the simulator's number. */
export async function askHealth(ctx, c, who) {
  const re = new RegExp(`\\[mp\\] mpTestRunResult: ran; ${SCRATCH} = (-?[\\d.]+)`, 'i'), gone = new RegExp(`mpTestRunScript: no ref of ${who}`, 'i'), n = c.logMatches(re).length, g = c.logMatches(gone).length;
  await c.cmd(`mwscript:${who}:Set ${SCRATCH} to GetHealth`);
  const line = await until(ctx, () => c.logMatches(re)[n] ?? (c.logMatches(gone).length > g ? 'gone' : null), 10_000, 150);
  if (!line) throw new Unjudged(`the engine of ${c.name} does not say how ${who} is`);
  return line === 'gone' ? null : Number(re.exec(line)[1]);
}
async function arrived(ctx, c, who, is, over, wanted) {
  let health = null;
  if (!await until(ctx, async () => await over() || ((health = await askHealth(ctx, c, who)) !== null && is(health)), 15_000, 1_000)) throw new Unjudged(`${who} has ${health} health, not ${wanted}: the order did not reach the simulator`);
}
/** `who` down to `most` health, as the simulator tells the page, or `over()`. */
export async function weaken(ctx, c, script, who, most, over = async () => false) {
  await orderAs(ctx, c, script, who, `SetHealth ${most}`, 'stat', over);
  await arrived(ctx, c, who, (h) => h <= most, over, most);
}
/** `who` up to `most` health. Somebody may be striking at them: more than half of the way there is there. */
export async function strengthen(ctx, c, script, who, most, over = async () => false) {
  const was = await askHealth(ctx, c, who);
  if (was === null) throw new Unjudged(`${c.name} does not see ${who}`);
  if (was >= most) return;
  await orderAs(ctx, c, script, who, `SetHealth ${most}`, 'stat', over);
  await arrived(ctx, c, who, (h) => h > (was + most) / 2, over, most);
}

/** Runs in the page: the least health the simulator has said since (window.omw.state.selfStats is its word alone). */
function watchLeast(w) {
  if (w.__least) w.clearInterval(w.__least.id);
  const l = w.__least = { at: 1e9 };
  l.id = w.setInterval(() => { const n = parseFloat(w.omw.state.selfStats); if (n < l.at) l.at = n; }, 50);
}
/** Player `c` down to `to` health by a script's loss, run on the content ref `via` beside them. True when the simulator has said so, however short it was. */
export async function loseHealth(ctx, c, via, to) {
  const now = await barsOf(c);
  if (!now) throw new Unjudged(`${c.name} has no health bar`);
  if (now.c <= to) return true;
  await c.eval(`(${watchLeast})(window)`);
  try {
    seam(ctx, c, `health from ${now.c} to ${to} by Player->ModCurrentHealth`);
    await runLine(ctx, c, via, `Player->ModCurrentHealth -${Math.round(now.c - to)}`);
    return !!await until(ctx, async () => Number(await c.eval('window.__least.at')) <= to + 1, 15_000);
  } finally { await c.eval('clearInterval(window.__least.id)').catch(() => {}); }
}
