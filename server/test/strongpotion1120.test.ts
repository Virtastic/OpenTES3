// OT3-2158 (sp-with-friends 1120): a brewed potion is not a spellmaker spell. The engine has no
// slider for it: mwmechanics/alchemy.cpp updateEffects makes its strength from the brewer's
// Alchemy, Intelligence and Luck, the mortar and the effect's base cost, so Night Eye (cost 0.2)
// passes magnitude 100 at Alchemy 41 with a master's mortar, and a loop of Fortify Intelligence
// potions (allowed in the original) passes any fixed line. Judged by the spellmaker's 100 / 1440 s
// it was refused as "beyond caps", never got a server id and was gone at the next login.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { RecordStore } from '../src/persist/recordstore';
import { TestClient, tmpDataDir } from './helpers';

// Retail Morrowind.esm: MGEF base costs; fPotionStrengthMult 0.5, fPotionT1MagMult 1.5, fPotionT1DurMult 0.5.
const COSTS = { nighteye: 0.2, light: 0.2, fortifyfatigue: 0.5, fortifyattribute: 1, restorehealth: 5 };
type Brewer = { alchemy: number; intelligence: number; luck: number };
/** What the engine brews (no tool but the mortar), as world.lua recordData() sends it. */
function brew(b: Brewer, mortar: number, id: keyof typeof COSTS, extra: Record<string, unknown> = {}) {
  const x = (b.alchemy + 0.1 * b.intelligence + 0.1 * b.luck) * mortar * 0.5;
  const mag = Math.round(x / 1.5 / COSTS[id]), duration = Math.round(x / 0.5 / COSTS[id]);
  return { name: `Brew ${id} ${mag}`, model: 'meshes\\m\\misc_potion_bargain_01.nif', icon: 'icons\\m\\tx_potion_bargain_01.dds', weight: 0.5, value: 60,
    isAutocalc: false, effects: [{ id, range: 0, area: 0, magnitudeMin: mag, magnitudeMax: mag, duration, ...extra }] };
}
const INT = { affectedAttribute: 'intelligence' };

async function boot(t: test.TestContext, dataDir = tmpDataDir()) {
  writeFileSync(pathJoin(dataDir, 'content-table.json'), JSON.stringify({ magic: { costs: COSTS, fEffectCostMult: 0.5 } }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  return server;
}
async function brewer(port: number, name: string, b: Brewer) {
  const c = await TestClient.connect(port);
  await c.joinAsNew(name);
  await c.waitEvent('RecordsSync');
  c.sendEvent('PlayerAttributes', { intelligence: b.intelligence, luck: b.luck });
  c.sendEvent('PlayerSkills', { alchemy: b.alchemy });
  let temp = 0;
  const mint = async (data: Record<string, unknown>): Promise<string> => {
    const tempId = ++temp;
    c.sendEvent('RecordCreate', { tempId, kind: 'potion', data: data as never });
    const mine = (e: { name: string; value: unknown }) => (e.name === 'RecordCreateAck' || e.name === 'RecordCreateRefused') && (e.value as { tempId: number }).tempId === tempId;
    await c.waitUntil(() => c.inbox.events.some(mine), `an answer to potion ${tempId}`);
    const v = c.inbox.events.find(mine)!.value as { recordNetId?: string; reason?: string };
    return v.recordNetId ?? `refused: ${v.reason}`;
  };
  return { c, mint };
}

test('a brew of an ordinary alchemist past magnitude 100 is minted (Night Eye 120, Light)', async (t) => {
  const server = await boot(t);
  const b = { alchemy: 50, intelligence: 60, luck: 40 };
  const { c, mint } = await brewer(server.port, 'Alchemist', b);
  const potion = brew(b, 1.2, 'nighteye');
  assert.equal(potion.effects[0]!.magnitudeMax, 120);
  assert.match(await mint(potion), /^mp_potion_/);
  assert.match(await mint(brew(b, 2, 'light')), /^mp_potion_/, 'the secret master mortar');
  c.close(); await c.closed;
});

test('an alchemy loop: each Fortify Intelligence potion drunk makes the next brew stronger, and every one is minted', async (t) => {
  const server = await boot(t);
  const b = { alchemy: 100, intelligence: 100, luck: 100 };
  const { c, mint } = await brewer(server.port, 'Looper', b);
  let int = b.intelligence, key = 0, strongest = 0;
  for (let round = 0; round < 4; round++) {
    const p = brew({ ...b, intelligence: int }, 2, 'fortifyattribute', INT);
    const id = await mint(p);
    assert.match(id, /^mp_potion_/, `round ${round}: magnitude ${p.effects[0]!.magnitudeMax} with Intelligence ${int}`);
    // Eight of them, drunk one by one.
    c.sendEvent('PlayerItemAcquired', { id, n: 8 });
    const add = Array.from({ length: 8 }, () => ({ key: String(++key), id, effects: [0], mags: [p.effects[0]!.magnitudeMax] }));
    c.sendEvent('PlayerActiveSpells', { add, remove: [] });
    int += 8 * p.effects[0]!.magnitudeMax;
    strongest = p.effects[0]!.magnitudeMax;
  }
  assert.ok(strongest > 200, `the loop did climb (${strongest})`);
  c.close(); await c.closed;
});

test('a potion nobody could have brewed is still refused, whatever the client says of itself', async (t) => {
  const server = await boot(t);
  const b = { alchemy: 50, intelligence: 60, luck: 40 };
  const { c, mint } = await brewer(server.port, 'Forger', b);
  const forged = brew(b, 1, 'fortifyattribute', INT);
  forged.effects[0]!.magnitudeMin = forged.effects[0]!.magnitudeMax = 1000;
  assert.equal(await mint(forged), 'refused: beyond caps', 'Fortify Intelligence 1000 at Alchemy 50 with nothing running');
  const long = brew(b, 1, 'restorehealth');
  long.effects[0]!.duration = 1_000_000;
  assert.equal(await mint(long), 'refused: beyond caps', 'eleven days of Restore Health');
  c.close(); await c.closed;
});

test('a strong potion in the store is still delivered after a restart, not quarantined', async (t) => {
  const dataDir = tmpDataDir();
  const fill = new RecordStore(dataDir);
  await fill.ready();
  await fill.create('potion', brew({ alchemy: 100, intelligence: 100, luck: 100 }, 2, 'nighteye') as never, 'someone');
  await fill.close();
  const again = new RecordStore(dataDir);
  await again.ready();
  const rec = again.get('mp_potion_1');
  assert.ok(rec && !rec.quarantined, 'no engine would get it');
  await again.close();
});

// The next two checks the potion meets, on the same rig as abilityraise191.test.ts.
import { handleStateEvent, type StateCtx } from '../src/core/playerstate';
import type { Player } from '../src/core/players';
import { jsToL } from '../src/proto/lser';

function rig(mag: number) {
  const doc: Record<string, unknown> = {
    stats: { level: 20, attributes: { intelligence: 100, luck: 100 }, skills: { alchemy: 100 }, dynamic: { hp: { c: 100, b: 100 }, mp: { c: 100, b: 100 }, ft: { c: 200, b: 200 } } },
    spells: [], inventory: [{ id: 'mp_potion_1', n: 50 }],
  };
  const anomalies: string[] = [];
  const relayed: { add: { mags?: number[] }[] }[] = [];
  const effects = [{ id: 'fortifyattribute', affectedAttribute: 'intelligence', magnitudeMin: mag, magnitudeMax: mag, duration: 600 }];
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, f: (d: Record<string, unknown>) => void) => f(doc) },
    roster: { viewersAndPeers: (_k: string, f: (o: unknown) => void) => f({ id: 1, peer: { sendEvent: (_n: string, op: never) => relayed.push(op) } }) },
    recordOf: (id: string) => (id === 'mp_potion_1' ? { data: { effects } } : undefined),
    peerFor: () => undefined, noteAnomaly: (_a: string, k: string) => anomalies.push(k),
  } as unknown as StateCtx;
  const player = { id: 9, name: 'v', accountKey: 'acct-1120', charId: 'c1120', cellKey: '0,0', inWorld: true, peerStatsAt: Date.now(),
    peer: { sendEvent: () => {} } } as unknown as Player;
  const drink = (key: string) => handleStateEvent(ctx, player, 'PlayerActiveSpells', jsToL({ add: [{ key, id: 'mp_potion_1', effects: [0], mags: [mag] }], remove: [] }) as never);
  const claim = (b: number) => handleStateEvent(ctx, player, 'PlayerStatsDynamic', jsToL({ mp: { c: 100, b } }) as never);
  const base = () => (doc as { stats: { dynamic: { mp: { b: number } } } }).stats.dynamic.mp.b;
  return { anomalies, relayed, drink, claim, base };
}

test('strong potions drunk in a row reach the avatar whole (the magnitude budget was two of them)', () => {
  const r = rig(1800);
  for (let k = 1; k <= 5; k++) r.drink(String(k));
  assert.deepEqual(r.relayed.map((op) => op.add[0]!.mags), Array.from({ length: 5 }, () => [1800]));
  assert.deepEqual(r.anomalies, []);
});

test('the magicka maximum a brewed Fortify Intelligence gives is not a base_step; without one it is', () => {
  const r = rig(600);
  r.claim(700);
  assert.equal(r.base(), 100, 'nothing running explains it');
  assert.deepEqual(r.anomalies, ['base_step']);
  r.drink('1');
  r.claim(700);
  assert.equal(r.base(), 700);
  r.drink('2'); r.drink('3'); r.drink('4');
  r.claim(2500);
  assert.equal(r.base(), 2500, 'past the 2000 line of an unfortified character');
  assert.deepEqual(r.anomalies, ['base_step'], 'no new anomaly');
});
