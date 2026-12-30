// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Mages in a row who all cast the same bolt at the ground before them, for what their magic costs a page that looks on (wasm-build/mp-scenarios/s2450, part 10).
// They say what a page says when its player casts: CombatCast as the hands go up, CombatProjectile a second later, once every CYCLE_MS each, which is as fast as anybody casts.
// Nothing is hit and nothing is claimed. For a server started for the purpose on this machine, never for the live one.
//   npx tsx bots/mages.ts --port <n> --bots 10 --cell=-2,-9 --at=x,y,z --plan "none;shockball;fireball" --seconds 34
// `--at` = the middle of the ground they aim at; they stand APART units from each other, BACK units south of it, and look north. "PHASE <spell>" is printed when a part begins.
import { pathToFileURL } from 'node:url';
import { TestClient } from '../test/helpers';
import { outfit } from './soak-plan';

export const CYCLE_MS = 2_000, HANDS_MS = 1_000, APART = 60, BACK = 420, SPEED = 1, HAND = 100; // speed: a bolt's is a factor, 1 is the usual one
export type P3 = { x: number; y: number; z: number };
/** Where mage `i` of `n` stands, and the way their bolt goes: to the ground straight before them. */
export function placeOf(i: number, n: number, at: P3): { x: number; y: number; z: number; from: P3; dir: P3 } {
  const x = at.x + (i - (n - 1) / 2) * APART, y = at.y - BACK, len = Math.hypot(BACK, HAND);
  return { x, y, z: at.z, from: { x, y: y + 30, z: at.z + HAND }, dir: { x: 0, y: BACK / len, z: -HAND / len } };
}
/** When, in ms after a part begins, mage `i` of `n` raises their hands: spread over the cycle, so that ten bolts are never one burst. */
export const castsAt = (i: number, n: number, seconds: number): number[] => {
  const out: number[] = [];
  for (let t = Math.round((i * CYCLE_MS) / n); t + HANDS_MS < seconds * 1_000; t += CYCLE_MS) out.push(t);
  return out;
};
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, ms)));

async function main(): Promise<void> {
  const arg = (name: string): string => {
    const i = process.argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`)), a = process.argv[i];
    const v = a?.includes('=') ? a.slice(a.indexOf('=') + 1) : process.argv[i + 1];
    if (i < 0 || !v) throw new Error(`--${name} is missing`);
    return v;
  };
  const n = Number(arg('bots')), port = Number(arg('port')), seconds = Number(arg('seconds')), cell = arg('cell'), plan = arg('plan').split(';');
  const [x, y, z] = arg('at').split(',').map(Number) as [number, number, number];
  if (![n, port, seconds, x, y, z].every(Number.isFinite)) throw new Error('a number is wrong');
  const mages: { c: TestClient; id: number; at: ReturnType<typeof placeOf> }[] = [];
  for (let i = 0; i < n; i++) {
    const c = await TestClient.connect(port), name = `mage_${i}`, at = placeOf(i, n, { x, y, z }), o = outfit(i);
    const { playerId } = await c.joinAsNew(name);
    c.sendEvent('PlayerAppearance', { ...o.appearance, name });
    c.sendEvent('PlayerInventory', { items: o.worn.map(([, id]) => ({ id, n: 1 })) });
    c.sendEvent('PlayerEquipment', { slots: new Map<number, string>(o.worn) });
    c.sendCellChange(cell, at.x, at.y, at.z);
    mages.push({ c, id: playerId, at });
  }
  const beat = setInterval(() => { for (const m of mages) m.c.sendMove({ x: m.at.x, y: m.at.y, z: m.at.z }); }, 100);
  await nap(5_000);
  for (const spellId of plan) {
    const t0 = Date.now();
    console.log(`PHASE ${spellId}`);
    if (spellId !== 'none') {
      await Promise.all(mages.map(async (m, i) => {
        for (const t of castsAt(i, n, seconds)) {
          await nap(t0 + t - Date.now());
          m.c.sendEvent('CombatCast', { spellId, casterId: m.id, kind: 'spell' });
          await nap(t0 + t + HANDS_MS - Date.now());
          m.c.sendEvent('CombatProjectile', { kind: 'magic', spellId, from: m.at.from, dir: m.at.dir, speed: SPEED, casterId: m.id });
        }
      }));
    }
    await nap(t0 + seconds * 1_000 - Date.now());
  }
  console.log('PHASE over');
  clearInterval(beat);
  for (const m of mages) m.c.ws.close();
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(0), (e) => { console.error(String(e)); process.exit(1); });
