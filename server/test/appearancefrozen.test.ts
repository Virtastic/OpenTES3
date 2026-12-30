// OT3-278 (wire F5): after creation, race / sex / birthsign / class / head / hair are the stored
// ones; a vampire spell must be in the character's own spellbook.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { onLog } from '../src/log';

// OT3-674: no sleeps. Every wait here was `sleep(100)` and then a read of what had arrived: on a
// loaded machine (the image build) 100 ms is not a bound, and a late echo read as a wrong one.
// A chat line rides the same socket in both directions, in order: once `watcher` has it, the server
// has handled everything `from` sent before it and `watcher` has everything that produced.
let fenceNo = 0;
async function fence(from: TestClient, watcher: TestClient = from): Promise<void> {
  const text = `fence-${++fenceNo}`;
  from.sendEvent('ChatSend', { text });
  await watcher.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
}
const LOOK = { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', isMale: true, class: 'warrior', name: 'Vel', birthsign: 'the warrior' };

test('a look changed after creation is put back; a vampire spell needs the spellbook', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  const { playerId } = await a.joinAsNew('Vel');
  await fence(a);
  const me = server.roster.get(playerId)!;
  assert.notEqual(me.inChargen, true, 'a joined test character is past creation');
  a.sendEvent('PlayerAppearance', LOOK); // the first look a character has is stored as sent
  await fence(a);
  const looks = () => a.inbox.events.filter((e) => e.name === 'PlayerAppearance').map((e) => e.value as Record<string, unknown>);
  a.sendEvent('PlayerAppearance', { ...LOOK, race: 'breton', birthsign: 'the lady', class: 'battlemage', isWerewolf: true, vampireSpell: 'vampire aundae specials' });
  await fence(a);
  const got = looks().at(-1)!;
  assert.equal(got['race'], 'dark elf');
  assert.equal(got['birthsign'], 'the warrior');
  assert.equal(got['class'], 'warrior');
  assert.equal(got['isWerewolf'], true, 'werewolf form is the game\'s nightly change: observed, not refused');
  assert.equal(got['vampireSpell'], undefined, 'a vampire spell the book does not hold');
  // The disease's progression puts the spell in the book: then the face follows.
  a.sendEvent('PlayerSpellbook', { add: ['vampire aundae specials'], remove: [] });
  await fence(a);
  assert.equal(looks().at(-1)!['vampireSpell'], 'vampire aundae specials');
  a.sendEvent('PlayerAppearance', { ...LOOK, name: 'Someone Else' }); // OT3-570: no rename after creation
  await fence(a);
  assert.equal(looks().at(-1)!['name'], 'Vel', 'the name is fixed after creation (OT3-570)');
});

// s183 (the real-chargen journey): a character IN creation picks race, class and sign one window
// at a time, so each new claim is taken; only after ChargenComplete is the look fixed. A slot is in
// creation when it is booted the launcher's way, under a provisional id.
test('in creation the race/class/sign picks are taken; after ChargenComplete they are fixed', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  a.hello();
  await a.waitJson('SessionHelloOk');
  a.register('Newbie', 'hunter22', { characterId: 'c' + 'cd'.repeat(12) }); // provisional = in creation
  const w = await a.waitJson('SessionWelcome');
  a.sendJson({ t: 'SessionReady' });
  await fence(a);
  const me = server.roster.get(w['playerId'] as number)!;
  assert.equal(me.inChargen, true, 'a provisional slot is in creation');
  const looks = () => a.inbox.events.filter((e) => e.name === 'PlayerAppearance').map((e) => e.value as Record<string, unknown>);
  const TEMPLATE = { ...LOOK, name: 'Vivia', birthsign: '', class: 'acrobat' };
  a.sendEvent('PlayerAppearance', TEMPLATE);
  await fence(a);
  const PICKED = { ...TEMPLATE, race: 'argonian', head: 'b_n_argonian_f_head_01', hair: 'b_n_argonian_f_hair01', birthsign: 'elfborn' };
  a.sendEvent('PlayerAppearance', PICKED);
  await fence(a);
  assert.equal(looks().at(-1)!['race'], 'argonian', 'no pick was put back while in creation');
  assert.equal(looks().at(-1)!['birthsign'], 'elfborn');
  a.sendEvent('ChargenComplete', {});
  await fence(a);
  assert.equal(me.inChargen, false);
  a.sendEvent('PlayerAppearance', { ...PICKED, race: 'breton', birthsign: 'the lady' });
  await fence(a);
  const got = looks().at(-1)!;
  assert.equal(got['race'], 'argonian', 'the race chosen in creation is the stored one');
  assert.equal(got['birthsign'], 'elfborn');
});

// OT3-609 (s222): a viewer (the sim peer is one) is only ever told the stored look. A different
// head and hair after creation must not reach it: a changed look makes the peer destroy and
// respawn the avatar (global.lua rebuildPuppet), which a haircut must never do.
test('a head/hair claimed after creation never reaches a viewer', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const mk = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('-2,-9', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, playerId };
  };
  const a = await mk('Vel');
  const viewer = await mk('Watcher');
  const isA = (v: unknown): boolean => (v as { id?: number }).id === a.playerId;
  a.c.sendEvent('PlayerAppearance', LOOK);
  await viewer.c.waitEvent('PlayerAppearance', isA);
  a.c.sendEvent('PlayerAppearance', { ...LOOK, head: 'b_n_dark elf_m_head_02', hair: 'b_n_dark elf_m_hair_02' });
  await fence(a.c, viewer.c);
  const seen = viewer.c.inbox.events.filter((e) => e.name === 'PlayerAppearance' && isA(e.value)).map((e) => e.value as Record<string, unknown>);
  assert.ok(seen.length >= 1);
  for (const v of seen) {
    assert.equal(v['head'], LOOK.head, 'the viewer was told a head the server put back');
    assert.equal(v['hair'], LOOK.hair, 'the viewer was told a hair the server put back');
  }
});

// OT3-809: the chargen template carries the engine's own name "player" before the player types one.
// OT3-798 refuses it as a name, but it is not a name the player chose: it is swapped for the
// session name without telling them it was refused. A name they type that is refused still is.
test('the engine\'s placeholder "player" is swapped quietly; a refused typed name is still explained', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  a.hello();
  await a.waitJson('SessionHelloOk');
  a.register('Newcomer', 'hunter22', { characterId: 'c' + 'ef'.repeat(12) }); // provisional = in creation
  await a.waitJson('SessionWelcome');
  a.sendJson({ t: 'SessionReady' });
  await fence(a);
  const refusals = () => a.inbox.events.filter((e) => e.name === 'ChatMessage'
    && (e.value as { code?: string }).code === 'srv.name.refused_in_world');
  const looks = () => a.inbox.events.filter((e) => e.name === 'PlayerAppearance').map((e) => e.value as Record<string, unknown>);
  a.sendEvent('PlayerAppearance', { ...LOOK, name: 'player', class: 'acrobat', birthsign: '' });
  await fence(a);
  assert.equal(refusals().length, 0, 'no refusal whisper for a name the player never typed');
  assert.notEqual(String(looks().at(-1)?.['name'] ?? '').toLowerCase(), 'player', 'the placeholder is not kept as the name');
  a.sendEvent('PlayerAppearance', { ...LOOK, name: 'Admin Vel', class: 'acrobat', birthsign: '' });
  await fence(a);
  assert.equal(refusals().length, 1, 'a typed name that is refused is still explained');
  // Finding 2837: during creation the page shows whispers only, and after it the name is fixed. Said as a server line, the
  // word came when nothing could be changed any more.
  const said = refusals()[0]!.value as { channel?: string; from?: string; text?: string };
  assert.equal(said.channel, 'whisper', 'seen while the name can still be changed');
  assert.equal(said.from, undefined, 'nobody whispered it');
  assert.match(String(said.text), /You appear as Newcomer for now\. You can still change it before your papers are stamped\./);
  // And it is so: another name is taken until creation ends.
  a.sendEvent('PlayerAppearance', { ...LOOK, name: 'Velara', class: 'acrobat', birthsign: '' });
  await fence(a);
  assert.equal(looks().at(-1)?.['name'], 'Velara');
});

// OT3-988: a name the server swapped (the placeholder, a refused name) or put back was never told
// to the client's engine, so its record kept the old name and the next look the game changed (a
// werewolf's moonrise) re-sent it: state.appearance_frozen fields "name". SelfName says which name
// was kept and which one it replaced; a resend with the kept name is no tamper.
test('a swapped name reaches the client (SelfName), and a werewolf resend with it is not frozen', async (t) => {
  const frozen: string[] = [];
  t.after(onLog((e) => { if (e.event === 'state.appearance_frozen') frozen.push(JSON.stringify(e)); }));
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  a.hello();
  await a.waitJson('SessionHelloOk');
  a.register('Newcomer', 'hunter22', { characterId: 'c' + 'ab'.repeat(12) }); // provisional = in creation
  await a.waitJson('SessionWelcome');
  a.sendJson({ t: 'SessionReady' });
  await fence(a);
  const names = () => a.inbox.events.filter((e) => e.name === 'SelfName').map((e) => e.value as { name?: string; was?: string });
  const looks = () => a.inbox.events.filter((e) => e.name === 'PlayerAppearance').map((e) => e.value as Record<string, unknown>);
  const TEMPLATE = { ...LOOK, name: 'player', class: 'acrobat', birthsign: '' };
  a.sendEvent('PlayerAppearance', TEMPLATE);
  await fence(a);
  assert.deepEqual(names(), [{ name: 'Newcomer', was: 'player' }], 'the placeholder swap is told to the client');
  const kept = names()[0]!.name!;
  // A refused typed name too: the client is told what replaced it.
  a.sendEvent('PlayerAppearance', { ...TEMPLATE, name: 'Admin Vel' });
  await fence(a);
  assert.deepEqual(names().at(-1), { name: 'Newcomer', was: 'Admin Vel' }, 'a refused name is told to the client');
  // A name the server takes is not answered.
  const told = names().length;
  a.sendEvent('PlayerAppearance', { ...TEMPLATE, name: 'Newcomer' });
  await fence(a);
  assert.equal(names().length, told, 'no SelfName for a name the server kept as sent');
  a.sendEvent('ChargenComplete', {});
  await fence(a);
  // The client applied the kept name (identity.applyServerName); its moonrise resend carries it.
  a.sendEvent('PlayerAppearance', { ...TEMPLATE, name: kept, isWerewolf: true });
  await fence(a);
  assert.deepEqual(frozen, [], 'the werewolf resend with the kept name is no tamper');
  assert.equal(looks().at(-1)!['isWerewolf'], true);
  assert.equal(looks().at(-1)!['name'], 'Newcomer');
  // A client that still sends another name after creation is put back AND told (OT3-570 + OT3-988).
  a.sendEvent('PlayerAppearance', { ...TEMPLATE, name: 'player', isWerewolf: true });
  await fence(a);
  assert.equal(frozen.length, 1, 'a different name after creation is still frozen');
  assert.deepEqual(names().at(-1), { name: 'Newcomer', was: 'player' }, 'and the client is told the stored name');
});

// OT3-988 (s405 on f04bb9d2, gate g40a): the session name the server swaps in is the account's
// handle, and a handle need not be a valid character name ("new-a-mx0oq7us" in the harness, a
// "bob42" in production: digits). Since SelfName put it on the engine, the next look the client
// sent in creation (the next pick, ~1 s after the join) carried it, characterNameRefusal refused
// the server's own name, and the player was whispered srv.name.refused_in_world for a name they
// never typed -- before Jiub's name window, and again on every later resend after a refused typed
// name. The session name echoed back is the swap's own result: taken quietly, nothing logged.
test('two creations at once: the session name echoed back after SelfName is never refused', async (t) => {
  const refusedLog: string[] = [];
  t.after(onLog((e) => { if (e.event === 'state.character_name_refused') refusedLog.push(JSON.stringify(e)); }));
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const mk = async (account: string, charHex: string) => {
    const c = await TestClient.connect(server.port); t.after(() => c.close());
    c.hello();
    await c.waitJson('SessionHelloOk');
    c.register(account, 'hunter22', { characterId: 'c' + charHex.repeat(12) }); // provisional = in creation
    await c.waitJson('SessionWelcome');
    c.sendJson({ t: 'SessionReady' });
    await fence(c);
    return c;
  };
  const a = await mk('new-a-mx0oq7us', 'a1');
  const b = await mk('new-b-mx0oq7us', 'b2');
  const refusals = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'ChatMessage'
    && (e.value as { code?: string }).code === 'srv.name.refused_in_world').length;
  const names = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'SelfName').map((e) => e.value as { name?: string; was?: string });
  const lastLook = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'PlayerAppearance').map((e) => e.value as Record<string, unknown>).at(-1);
  const TEMPLATE = { ...LOOK, name: 'player', class: 'acrobat', birthsign: '' };
  // Both send the template, interleaved: the placeholder is swapped for each one's handle.
  a.sendEvent('PlayerAppearance', TEMPLATE);
  b.sendEvent('PlayerAppearance', TEMPLATE);
  await fence(a); await fence(b);
  assert.deepEqual(names(a), [{ name: 'new-a-mx0oq7us', was: 'player' }]);
  assert.deepEqual(names(b), [{ name: 'new-b-mx0oq7us', was: 'player' }]);
  // Each engine applied it (identity.applyServerName): the next pick resends the look with it.
  a.sendEvent('PlayerAppearance', { ...TEMPLATE, name: 'new-a-mx0oq7us', race: 'argonian' });
  b.sendEvent('PlayerAppearance', { ...TEMPLATE, name: 'new-b-mx0oq7us', class: 'archer' });
  await fence(a); await fence(b);
  assert.deepEqual(refusedLog, [], 'the server refused its own session name');
  assert.equal(refusals(a) + refusals(b), 0, 'a refusal whisper for a name nobody typed');
  assert.equal(names(a).length + names(b).length, 2, 'no further SelfName for the echoed name');
  assert.equal(lastLook(a)?.['name'], 'new-a-mx0oq7us');
  assert.equal(lastLook(a)?.['race'], 'argonian', 'the echoed look is taken');
  // The names typed in Jiub's window land as typed.
  a.sendEvent('PlayerAppearance', { ...TEMPLATE, name: 'Vivia', race: 'argonian' });
  b.sendEvent('PlayerAppearance', { ...TEMPLATE, name: 'Nelsa', class: 'archer' });
  await fence(a); await fence(b);
  assert.equal(lastLook(a)?.['name'], 'Vivia');
  assert.equal(lastLook(b)?.['name'], 'Nelsa');
  assert.deepEqual(refusedLog, []);
  // A typed name that is refused is still explained once; the handle that replaced it, echoed by
  // the next pick, is not refused again.
  b.sendEvent('PlayerAppearance', { ...TEMPLATE, name: 'Admin Nelsa', class: 'archer' });
  await fence(b);
  assert.equal(refusals(b), 1, 'a refused typed name is explained');
  assert.deepEqual(names(b).at(-1), { name: 'new-b-mx0oq7us', was: 'Admin Nelsa' });
  b.sendEvent('PlayerAppearance', { ...TEMPLATE, name: 'new-b-mx0oq7us', class: 'archer', birthsign: "lady's favor" });
  await fence(b);
  assert.equal(refusals(b), 1, 'the echoed handle is not refused a second time');
  assert.equal(refusedLog.length, 1);
  assert.equal(lastLook(b)?.['birthsign'], "lady's favor");
});

// OT3-1063 (finding 024): a custom class's id is the engine's mint (Generated:0x<n>), rebuilt under a
// new mint on every relog; the class is its spec. Live on 3c every join of a custom-class character
// logged state.appearance_frozen fields "class" (a tamper count) for a class that never changed.
test('finding 024: a custom class under a new minted id is the same class; another spec is still put back', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const frozen: string[] = [];
  const off = onLog((e) => { if (e.event === 'state.appearance_frozen') frozen.push(String((e as Record<string, unknown>)['fields'])); });
  t.after(off);
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  await a.joinAsNew('Vel');
  await fence(a);
  const spec = { name: 'Sea Reaver', description: 'salt and steel', specialization: 'combat',
    attributes: ['strength', 'endurance'], majorSkills: ['longblade', 'block', 'heavyarmor', 'athletics', 'armorer'],
    minorSkills: ['axe', 'bluntweapon', 'mediumarmor', 'restoration', 'mercantile'] };
  const looks = () => a.inbox.events.filter((e) => e.name === 'PlayerAppearance').map((e) => e.value as Record<string, unknown>);
  a.sendEvent('PlayerAppearance', { ...LOOK, class: 'Generated:0x3', classSpec: spec });
  await fence(a);
  a.sendEvent('PlayerAppearance', { ...LOOK, class: 'Generated:0x11', classSpec: spec }); // the next session's mint
  await fence(a);
  assert.deepEqual(frozen, [], 'the same custom class under a new id is no tamper');
  assert.equal(looks().at(-1)!['class'], 'Generated:0x3', 'the stored id is kept');
  a.sendEvent('PlayerAppearance', { ...LOOK, class: 'Generated:0x12', classSpec: { ...spec, majorSkills: ['marksman', 'block', 'heavyarmor', 'athletics', 'armorer'] } });
  await fence(a);
  assert.deepEqual(frozen, ['class,classSpec'], 'another spec is a change, put back');
  assert.equal(looks().at(-1)!['class'], 'Generated:0x3');
  a.sendEvent('PlayerAppearance', { ...LOOK, class: 'warrior' });
  await fence(a);
  assert.equal(frozen.length, 2, 'a content class in place of the custom one is a change too');
});
