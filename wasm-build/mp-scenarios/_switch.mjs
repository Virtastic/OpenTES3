// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A server setting that is off for players, played twice in one run: off (the control: it must show what players have today, or nothing was put to the test), then on. Library, not a scenario (s2371 on).
// A switch is [section, key, off, on], the values as they are written in config.toml.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './_phase.mjs';
import { restartAndRejoin } from './_systems.mjs';
import { Unjudged } from './_parts.mjs';

const CONFIG = readFileSync(join(ROOT, 'server/src/config.ts'), 'utf8');
/** Does the server of this tree know the setting? An older one refuses to start with it. */
export const known = ([, key]) => new RegExp(`['"]${key}['"]`).test(CONFIG);
/** The lines of a scenario's serverRules that set each switch this server knows to its `off`. */
export const rulesOff = (switches) => switches.filter(known).map(([section, key, off]) => `[${section}]\n${key} = ${off}\n`).join('');
/** config.toml with the switches turned; the same text when they are so already. Throws for one that is not in it. */
export function turned(text, switches, on) {
  return switches.reduce((t, [section, key, off, yes]) => {
    const line = new RegExp(`^${key} = .*$`, 'm');
    if (!line.test(t)) throw new Unjudged(`config.toml has no ${key} in [${section}]`);
    return t.replace(line, () => `${key} = ${on ? yes : off}`);
  }, text);
}
/** Turns the switches and starts the server anew; `clients` = everybody who is logged in: they come back by themselves. */
export async function turn(ctx, all, on, clients = []) {
  const switches = all.filter(known), older = all.filter((s) => !known(s)).map((s) => s[1]);
  if (!switches.length) throw new Unjudged(`this server does not know ${older.join(', ')}`);
  if (on && older.length) ctx.log(`   not turned, this server does not know them: ${older.join(', ')}`);
  const f = join(ctx.serverDataDir, 'config.toml'), was = readFileSync(f, 'utf8'), now = turned(was, switches, on);
  if (now === was) return;
  writeFileSync(f, now);
  ctx.log(`   the server again, with ${switches.map(([section, key, off, yes]) => `[${section}] ${key} = ${on ? yes : off}`).join(', ')}`);
  if (clients.length) await restartAndRejoin(ctx, clients); else await ctx.serverRestart({ downMs: 2_000 });
}
/** The pass with the switch off: `fn` says true when it saw what players have today, else what it saw. */
export async function control(P, what, fn) {
  await P.setup(`without the switch: ${what}`, async () => {
    const r = await fn();
    if (r !== true) throw new Unjudged(`it is not so (${r}): the switch would show nothing`);
  });
}
