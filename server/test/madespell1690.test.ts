// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1690 and 1691: spells of the spellmaker the server refused although the game made them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { spellmakerCost, validateRecord } from '../src/core/recordschema';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

// MGEF base costs of the retail data for the cheapest, a middling and a dear effect.
const MAGIC = { costs: { light: 0.2, nighteye: 0.2, detectanimal: 0.75, firedamage: 5, levitate: 3 }, fEffectCostMult: 0.5,
  fEnchantmentConstantDurationMult: 100, fEnchantmentMult: 0.1 };
const fx = (id: string, magnitudeMin: number, magnitudeMax: number, duration: number, range = 0, area = 0) =>
  ({ id, magnitudeMin, magnitudeMax, duration, range, area });

/** The window's own sum, in float (spellcreationdialog.cpp notifyEffectsChanged, spellutil.cpp calcEffectCost). */
function windowCost(effects: ReturnType<typeof fx>[]): number {
  const f = Math.fround;
  let y = 0;
  for (const e of effects) {
    const base = f((MAGIC.costs as Record<string, number>)[e.id]!);
    let x = f(0.5 * (e.magnitudeMin + e.magnitudeMax));
    x = f(x * f(f(0.1) * base));
    x = f(x * (1 + e.duration));
    x = f(x + f(f(f(0.05) * Math.max(1, e.area)) * base));
    y = f(y + Math.max(1, f(x * 0.5)));
    if (e.range === 2) y = f(y * 1.5);
  }
  return Math.trunc(y);
}

test('finding 1690: a Light or Night Eye of a range costs what the window says and is accepted; a cheaper one is not', () => {
  const spell = (cost: number, effects: unknown[]) => ({ name: 's', type: 0, cost, isAutocalc: false, effects });
  const light = [fx('light', 5, 20, 60)];
  assert.equal(windowCost(light), 7);
  assert.equal(validateRecord('spell', spell(7, light), undefined, { magic: MAGIC }), undefined);
  assert.equal(validateRecord('spell', spell(7, light)), undefined, 'nor without the content table');
  assert.equal(validateRecord('spell', spell(3, light), undefined, { magic: MAGIC })?.why, 'cost below the spellmaker floor');
  assert.equal(validateRecord('spell', spell(10, [fx('firedamage', 50, 50, 10)]), undefined, { magic: MAGIC })?.why, 'cost below the spellmaker floor');
  let n = 0;
  for (const id of Object.keys(MAGIC.costs)) for (const min of [1, 7, 50, 100]) for (const max of [1, 20, 100]) for (const d of [1, 30, 333, 1440])
    for (const range of [0, 1, 2]) for (const area of [0, 50]) {
      if (max < min) continue;
      const list = [fx(id, min, max, d, range, area), fx('nighteye', 1, max, d)];
      const cost = windowCost(list);
      assert.equal(validateRecord('spell', spell(cost, list), undefined, { magic: MAGIC }), undefined, JSON.stringify(list));
      assert.ok(Math.abs(spellmakerCost(list, MAGIC) - cost) <= 1, JSON.stringify(list));
      n++;
    }
  assert.ok(n > 500);
});

test('finding 1691: two friends make the same spell under the same name, and both have it at the next login', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } as never });
  t.after(() => server.close());
  const body = { name: 'Fireball', type: 0, cost: 40, isAutocalc: false, effects: [fx('firedamage', 5, 20, 3, 2, 10)] };
  const made: string[] = [], chars: string[] = [];
  for (const name of ['Ann', 'Bob']) {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    chars.push(String((await c.joinAsNew(name)).welcome['characterId']));
    c.sendEvent('RecordCreate', { tempId: 1, kind: 'spell', data: body as never });
    const id = ((await c.waitEvent('RecordCreateAck')).value as { recordNetId: string }).recordNetId;
    // The same page asks again after a dropped line (finding 554): the same id.
    c.sendEvent('RecordCreate', { tempId: 2, kind: 'spell', data: body as never });
    assert.equal(((await c.waitEvent('RecordCreateAck', (v) => (v as { tempId: number }).tempId === 2)).value as { recordNetId: string }).recordNetId, id);
    made.push(id);
    c.sendEvent('PlayerSpellbook', { add: [id], remove: [] });
    c.sendEvent('ChatSend', { text: `said ${name}` });
    await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === `said ${name}`);
    assert.equal(c.inbox.events.some((e) => e.name === 'StateRefused'), false, `${name}'s own spell was refused`);
  }
  await server.flush();
  for (const i of [0, 1]) assert.deepEqual(readPlayerDoc(dataDir, chars[i]!)?.['spells'], [made[i]]);
});
