// OT3-278 (wire F1): a player-made record carries only the fields an honest client sends for its
// kind. No script, no retail enchantment, no NaN; stored bodies from before are cleaned at load.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { startServer } from '../src/server';
import { RecordStore } from '../src/persist/recordstore';
import { validateRecord, sanitiseStoredRecord } from '../src/core/recordschema';
import { TestClient, tmpDataDir } from './helpers';

const boot = (t: test.TestContext, dataDir = tmpDataDir()) => startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
  configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } })
  .then((s) => { t.after(() => s.close()); return s; });

// What world.lua recordData() produces for an enchanter's ring and a brewed potion.
const HONEST_ENCH = { type: 3, charge: 0, cost: 12, isAutocalc: false,
  effects: [{ id: 'fortifyattribute', affectedAttribute: 'strength', range: 0, area: 0, magnitudeMin: 5, magnitudeMax: 5, duration: 0 }] };
const ring = (enchant: string) => ({ name: 'My Ring', model: 'meshes/c/c_ring_common01.nif', icon: 'icons/c/tx_ring_common01.dds',
  weight: 0.1, value: 300, type: 8, enchantCapacity: 10, enchant });
const HONEST_POTION = { name: 'Brew', model: 'meshes\\m\\misc_potion_bargain_01.nif', icon: 'm\\tx_potion_bargain_01.tga', weight: 0.5,
  value: 12, isAutocalc: false, effects: [{ id: 'restorehealth', range: 0, area: 0, magnitudeMin: 8, magnitudeMax: 8, duration: 4 }] };

test('schema: honest shapes pass, scripts / retail enchantments / NaN / bad paths do not', () => {
  assert.equal(validateRecord('enchantment', HONEST_ENCH), undefined);
  assert.equal(validateRecord('potion', HONEST_POTION), undefined);
  assert.equal(validateRecord('clothing', ring('mp_enchantment_1')), undefined);
  assert.equal(validateRecord('misc', {}), undefined);
  assert.equal(validateRecord('misc', []), undefined, 'an empty LSER table decodes as []');
  srcMatch(validateRecord('misc', { name: 'x', mwscript: 'MainQuestScript' })!.why, /mwscript/);
  srcMatch(validateRecord('clothing', ring('ring_artifact_enchant'))!.why, /enchant/);
  srcMatch(validateRecord('weapon', { chopMaxDamage: NaN })!.why, /finite/);
  srcMatch(validateRecord('armor', { model: '../../etc/passwd.nif' })!.why, /model/);
  srcMatch(validateRecord('spell', { name: 's', alwaysSucceedFlag: true })!.why, /flag/);
  srcMatch(validateRecord('spell', { name: 's', type: 1 })!.why, /type/, 'an ability is not spellmaker output');
  srcMatch(validateRecord('potion', { effects: [{ id: 'x', script: 'y' }] })!.why, /unknown effect field/);
  assert.equal(validateRecord('weapon', { chopMaxDamage: 9999 })!.beyondCaps, true);
  const s = sanitiseStoredRecord('misc', { name: 'x', mwscript: 'evil', value: 3 });
  assert.deepEqual(s, { data: { name: 'x', value: 3 }, dropped: ['mwscript'], quarantine: false });
  assert.equal(sanitiseStoredRecord('weapon', { chopMaxDamage: 9999 }).quarantine, true);
  assert.deepEqual(sanitiseStoredRecord('clothing', ring('ring_x')).dropped, ['enchant']);
});

test('RecordCreate over the wire: refused fields are said, own enchantment accepted, foreign one not', async (t) => {
  const server = await boot(t);
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Enchanter');
  await c.waitEvent('RecordsSync');
  c.sendEvent('RecordCreate', { tempId: 1, kind: 'misc', data: { name: 'trap', mwscript: 'evilscript' } });
  assert.deepEqual((await c.waitEvent('RecordCreateRefused')).value, { tempId: 1, reason: 'invalid field' });
  c.sendEvent('RecordCreate', { tempId: 2, kind: 'clothing', data: ring('blessed_ring_ench') });
  assert.deepEqual((await c.waitEvent('RecordCreateRefused')).value, { tempId: 2, reason: 'invalid field' });
  c.sendEvent('RecordCreate', { tempId: 3, kind: 'clothing', data: ring('mp_enchantment_999') });
  assert.deepEqual((await c.waitEvent('RecordCreateRefused')).value, { tempId: 3, reason: 'invalid field' }, 'one that does not exist');
  // The honest enchanter: the enchantment first, then the item naming its server id.
  c.sendEvent('RecordCreate', { tempId: 4, kind: 'enchantment', data: HONEST_ENCH });
  const ench = ((await c.waitEvent('RecordCreateAck')).value as { recordNetId: string }).recordNetId;
  c.sendEvent('RecordCreate', { tempId: 5, kind: 'clothing', data: ring(ench) });
  const ringAck = (await c.waitEvent('RecordCreateAck')).value as { tempId: number; recordNetId: string };
  assert.equal(ringAck.tempId, 5);
  c.sendEvent('RecordCreate', { tempId: 6, kind: 'potion', data: HONEST_POTION });
  assert.equal(((await c.waitEvent('RecordCreateAck')).value as { tempId: number }).tempId, 6);
  // Another player cannot borrow an enchantment it was never shown.
  const d = await TestClient.connect(server.port);
  await d.joinAsNew('Borrower');
  await d.waitEvent('RecordsSync');
  d.sendEvent('RecordCreate', { tempId: 1, kind: 'clothing', data: { ...ring(ench), name: 'Copy' } });
  assert.deepEqual((await d.waitEvent('RecordCreateRefused')).value, { tempId: 1, reason: 'invalid field' });
  // Shown the ring, a viewer gets its enchantment first (the receiver drops an unresolved one).
  const ringId = ringAck.recordNetId;
  c.sendEvent('ChatSend', { channel: 'global', text: ringId });
  const sync = (await d.waitEvent('RecordsSync', (v) => ((v as { records: unknown[] }).records ?? []).length > 0)).value as
    { records: { recordNetId: string }[] };
  assert.deepEqual(sync.records.map((r) => r.recordNetId), [ench, ringId]);
  c.close(); d.close();
  await c.closed; await d.closed;
});

test('a stored record from before the schema reaches engines without its script or retail enchantment', async (t) => {
  const dataDir = tmpDataDir();
  const fill = new RecordStore(dataDir);
  await fill.ready();
  await fill.create('misc', { name: 'old trap', mwscript: 'evilscript', value: 1 } as never, 'nobody');
  await fill.create('weapon', { name: 'old godsword', chopMaxDamage: 9999 } as never, 'nobody');
  await fill.close();
  const server = await boot(t, dataDir);
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Viewer');
  await c.waitEvent('RecordsSync');
  c.sendEvent('ChatSend', { channel: 'global', text: 'mp_misc_1 mp_weapon_2' });
  const sync = (await c.waitEvent('RecordsSync', (v) => ((v as { records: unknown[] }).records ?? []).length > 0)).value as
    { records: { recordNetId: string; data: Record<string, unknown> }[] };
  assert.deepEqual(sync.records.map((r) => r.recordNetId), ['mp_misc_1'], 'the out-of-bounds record is quarantined');
  assert.deepEqual(sync.records[0]!.data, { name: 'old trap', value: 1 });
  c.close();
  await c.closed;
});

// ---------------------------------------------------------------- OT3-581: retail maxima, the enchanting floor
import { enchantPoints, type MagicCosts } from '../src/core/recordschema';

const MAGIC: MagicCosts = { costs: { firedamage: 5, fortifyattribute: 1, restorehealth: 5 }, fEffectCostMult: 0.5, fEnchantmentConstantDurationMult: 100, fEnchantmentMult: 0.1 };
const fx = (id: string, mag: number, dur: number, range = 0) => ({ id, magnitudeMin: mag, magnitudeMax: mag, duration: dur, area: 0, range });

test('OT3-581: weapon damage, armour and capacity stop at the retail maxima, not 4x them', () => {
  const weapon = (dmg: number) => validateRecord('weapon', { name: 'x', slashMaxDamage: dmg });
  assert.equal(weapon(160), undefined, 'the largest retail weapon (Stendarr\'s hammer) still enchants');
  assert.equal(weapon(200)?.beyondCaps, true, '4 x 50 was accepted');
  assert.equal(validateRecord('armor', { name: 'x', baseArmor: 150 })?.beyondCaps, true);
  assert.equal(validateRecord('armor', { name: 'x', enchantCapacity: 100_000 })?.beyondCaps, true);
  assert.equal(validateRecord('weapon', { name: 'x', speed: 2.7 }), undefined, 'a retail glass dagger is 2.7');
});

test('OT3-581: enchant points follow the engine (running sum, target x1.5, constant effect x100)', () => {
  // ((10+10)*30 + 1) * 5 * 0.5 * 0.05 = 75.125 -> 75; on target x1.5 -> 112
  assert.equal(enchantPoints([fx('firedamage', 10, 30)], 0, MAGIC), 75);
  assert.equal(enchantPoints([fx('firedamage', 10, 30, 2)], 0, MAGIC), 112);
  // constant effect: duration is 100. ((100+100)*100+1)*1*0.025 = 500.025 -> 500
  assert.equal(enchantPoints([fx('fortifyattribute', 100, 0)], 3, MAGIC), 500);
  assert.equal(enchantPoints([fx('madeup', 1, 1)], 0, MAGIC), undefined, 'an effect the content does not cost');
});

test('OT3-581: a forged enchantment is refused: cost under the floor, or more points than the item holds', () => {
  const limits = { magic: MAGIC };
  const ench = (cost: number) => validateRecord('enchantment', { name: 'x', type: 2, cost, charge: 100, effects: [fx('firedamage', 10, 30)] }, undefined, limits);
  assert.equal(ench(75), undefined);
  assert.equal(ench(0)?.why, 'cost below the enchanting floor', 'a cast that costs nothing');
  // An 8-effect magnitude-100 constant effect (the god item) needs 8 x ~500 points; a capacity-50 ring holds 50.
  // OT3-1063: the capacity is the content item's, by its mesh (CAPS); the record's own is the gem's charge.
  const godPts = enchantPoints(Array.from({ length: 8 }, () => fx('fortifyattribute', 100, 0)), 3, MAGIC)!;
  const item = (cap: number) => validateRecord('clothing', { name: 'ring', model: 'meshes/c/c_ring_exquisite_1.nif', enchantCapacity: cap, enchant: 'mp_enchantment_1' }, () => true,
    { magic: CAPS, enchantPoints: () => godPts });
  assert.equal(item(50)?.why, "enchantment beyond the item's capacity", 'an exquisite ring holds 120 points, not 4,000');
  assert.equal(item(2000)?.why, "enchantment beyond the item's capacity", 'the record\'s own capacity is not believed');
  assert.equal(validateRecord('clothing', { name: 'ring', model: 'meshes/c/c_ring_exquisite_1.nif', enchantCapacity: 120, enchant: 'mp_enchantment_1' }, () => true,
    { magic: CAPS, enchantPoints: () => 75 }), undefined, 'an honest fit');
});

// OT3-1063 (release 7, s1335): the engine writes the GEM's charge into an enchanted item's capacity
// (applyEnchantment: mData.mEnchant = enchCharge). B's expensive ring (mEnchant 150, 15 points) with
// one point of Fire Damage for 10 s (2 points) and a mudcrab's soul (5) came back as capacity 0.5
// and was refused as "beyond the item's capacity" on every try: the ring never registered.
const CAPS: MagicCosts = { ...MAGIC, enchantCaps: { 'clothing|c/c_ring_expensive_1.nif': 150, 'clothing|c/c_ring_exquisite_1.nif': 1200 },
  enchantCapMax: { clothing: 1300 } };
test('OT3-1063: an honest enchanted item is judged by the capacity of the item it was made from, not the gem charge the engine stamps on it', () => {
  const pts = enchantPoints([fx('firedamage', 1, 10)], 2, MAGIC)!;
  assert.equal(pts, 2);
  const ring = (model: string, extra: MagicCosts = CAPS) => validateRecord('clothing', { name: 'Ring of B', model, icon: 'icons/c/tx_ring_expensive01.dds',
    weight: 0.1, value: 30, type: 8, enchantCapacity: 0.5, enchant: 'mp_enchantment_3' }, () => true, { magic: extra, enchantPoints: () => pts });
  assert.equal(ring('meshes/c/C_Ring_expensive_1.NIF'), undefined, 'the mudcrab-soul ring fits its 15 points');
  assert.equal(ring('meshes\\c\\c_ring_expensive_1.nif'), undefined, 'any spelling of the mesh path');
  assert.equal(ring('meshes/x/unknown.nif'), undefined, 'a mesh the content does not know: the largest of the kind');
  assert.equal(ring('meshes/c/c_ring_expensive_1.nif', MAGIC), undefined, 'no capacity table: not judged (never the gem charge)');
  const big = (model: string) => validateRecord('clothing', { name: 'x', model, enchantCapacity: 0.5, enchant: 'mp_enchantment_3' }, () => true,
    { magic: CAPS, enchantPoints: () => 16 });
  assert.equal(big('meshes/c/c_ring_expensive_1.nif')?.why, "enchantment beyond the item's capacity", '16 points on a 15-point ring');
});

// OT3-1063 finding 907: the cap was a Golden Saint's soul. The files hold two larger ones, and Azura's
// Star takes them (Soul Trap on Vivec and on Almalexia).
test('finding 907: an enchantment made with the soul of Vivec or Almalexia is accepted', () => {
  const ench = (charge: number) => validateRecord('enchantment', { name: 'x', type: 2, cost: 75, charge, effects: [fx('firedamage', 10, 30)] }, undefined, { magic: MAGIC });
  assert.equal(ench(400), undefined, 'a Golden Saint');
  assert.equal(ench(1000), undefined, 'Vivec');
  assert.equal(ench(1500), undefined, 'Almalexia');
  assert.equal(ench(1501)?.beyondCaps, true, 'more than any soul holds');
});

test('OT3-581: book text is bounded per account over the wire; the store keys bodies by a digest', async (t) => {
  const { BOOK_TEXT_BUDGET } = await import('../src/core/m7');
  const server = await boot(t);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Scribe');
  await c.waitEvent('RecordsSync');
  const per = 40_000;
  const fits = Math.floor(BOOK_TEXT_BUDGET / per);
  for (let i = 0; i < fits; i++) {
    c.sendEvent('RecordCreate', { tempId: i + 1, kind: 'book', data: { name: `b${i}`, text: `${i}`.padEnd(per, 'x') } });
    assert.equal(((await c.waitEvent('RecordCreateAck')).value as { tempId: number }).tempId, i + 1);
  }
  c.sendEvent('RecordCreate', { tempId: 99, kind: 'book', data: { name: 'over', text: 'y'.repeat(per) } });
  assert.deepEqual((await c.waitEvent('RecordCreateRefused')).value, { tempId: 99, reason: 'beyond caps' }, '40 KB x 1000 records per account was accepted');
});

test('OT3-581: the record store keys identical bodies by a digest, not the body', async () => {
  const store = new RecordStore(tmpDataDir());
  await store.ready();
  const body = { name: 'b', text: 'x'.repeat(40_000) };
  const r = await store.create('book', body, 'acct');
  assert.equal(store.findByContent('book', JSON.stringify(body))?.recordNetId, r.recordNetId);
  const keys = [...(store as unknown as { byContent: Map<string, unknown> }).byContent.keys()];
  assert.ok(keys.every((k) => k.length < 64), 'the content key held the whole body again');
  await store.close();
});

// s108: a record created with icon = '' reads back as the bare "icons/" (correctIconPath('')),
// and that is what world.lua recordData() sends. It was refused as 'bad icon path'.
test('schema: the engine\'s no-icon spelling ("icons/") passes, a directory-ish dodge does not', () => {
  const helmet = (icon: string) => ({ name: 'MP Test Helmet', model: 'meshes/marker_error.osgt', icon, type: 0,
    weight: 1, value: 1, health: 100, baseArmor: 5, enchantCapacity: 0 });
  for (const icon of ['', 'icons/', 'icons\\', 'icons', 'Icons/']) assert.equal(validateRecord('armor', helmet(icon)), undefined, icon);
  for (const icon of ['icons/x', 'icons//', '../icons/', 'icons/../']) srcMatch(validateRecord('armor', helmet(icon))!.why, /icon/, icon);
});
