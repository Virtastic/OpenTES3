// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-719: the names and texts of player-made records reach other players, so they go through
// the public-channel word filter at RecordCreate (masked, the author told why), and staff can
// list what an account typed (moderation.db record_texts, /records).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { startServer } from '../src/server';
import { makeChatFilter } from '../src/core/chat';
import { screenRecordTexts } from '../src/core/m7';
import { Moderation, RECORD_TEXT_LOG_CHARS, RECORD_TEXTS_PER_ACCOUNT } from '../src/core/moderation';
import { AdminAudit } from '../src/core/admin-audit';
import { Admin } from '../src/core/admin';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const filter = makeChatFilter(['grief'], true)!;

test('screen: a listed word or a link is masked, control and bidi characters leave a name, an honest name is untouched', () => {
  const potion = { name: 'Grief‮ Brew', value: 3 };
  assert.deepEqual(screenRecordTexts(potion, filter), [{ field: 'name', raw: 'Grief‮ Brew', masked: true }]);
  assert.equal(potion.name, '***** Brew', 'the stored copy is the filtered one');
  const book = { name: 'Notes', text: 'Go to www.spam.example now<BR>\r\nGrief' };
  const t = screenRecordTexts(book, filter);
  assert.deepEqual(t.map((x) => [x.field, x.masked]), [['name', false], ['text', true]]);
  assert.equal(book.text, `Go to ${'*'.repeat('www.spam.example'.length)} now<BR>\r\n*****`, 'a book keeps its line breaks');
  const honest = { name: 'Restore Health' };
  assert.deepEqual(screenRecordTexts(honest, filter), [{ field: 'name', raw: 'Restore Health', masked: false }]);
  assert.equal(honest.name, 'Restore Health');
  const noFilter = { name: 'A\u0007B' };
  assert.deepEqual(screenRecordTexts(noFilter), [{ field: 'name', raw: 'A\u0007B', masked: false }]);
  assert.equal(noFilter.name, 'AB', 'sanitized even with no word filter');
  assert.deepEqual(screenRecordTexts({ value: 1 }, filter), [], 'no text, nothing to log');
  assert.deepEqual(screenRecordTexts([], filter), []);
});

const POTION = (name: string) => ({ name, model: 'meshes\\m\\misc_potion_bargain_01.nif', icon: 'm\\tx_potion_bargain_01.tga', weight: 0.5,
  value: 12, isAutocalc: false, effects: [{ id: 'restorehealth', range: 0, area: 0, magnitudeMin: 8, magnitudeMax: 8, duration: 4 }] });

test('RecordCreate over the wire: the name others see is masked, the author is told, staff list what was typed', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60, chatFilterWords: ['grief'] } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Brewer');
  await c.waitEvent('RecordsSync');
  c.sendEvent('RecordCreate', { tempId: 1, kind: 'potion', data: POTION('Grief Brew') });
  const told = (await c.waitEvent('ChatMessage', (v) => /word filter/.test(String((v as { text?: unknown }).text)))).value as { channel: string; text: string };
  assert.equal(told.channel, 'server');
  srcMatch(told.text, /name of your potion .* masked \("\*\*\*\*\* Brew"\)/);
  const ack = (await c.waitEvent('RecordCreateAck')).value as { tempId: number; recordNetId: string };
  assert.equal(ack.tempId, 1, 'masked, not refused: the author keeps the item');
  c.sendEvent('RecordCreate', { tempId: 2, kind: 'potion', data: POTION('Restore Brew') });
  const honest = ((await c.waitEvent('RecordCreateAck', (v) => (v as { tempId: number }).tempId === 2)).value as { recordNetId: string }).recordNetId;

  // Another player shown the item gets the masked name.
  const d = await TestClient.connect(server.port);
  await d.joinAsNew('Buyer');
  await d.waitEvent('RecordsSync');
  c.sendEvent('ChatSend', { channel: 'global', text: ack.recordNetId });
  const sync = (await d.waitEvent('RecordsSync', (v) => ((v as { records: unknown[] }).records ?? []).length > 0)).value as
    { records: { recordNetId: string; data: { name: string } }[] };
  assert.equal(sync.records[0]!.recordNetId, ack.recordNetId);
  assert.equal(sync.records[0]!.data.name, '***** Brew');

  // Staff: the text as typed, newest first, the masked one marked.
  const moderation = new Moderation(dataDir, { chatLog: false, retentionDays: 14, contextLines: 3 });
  const rows = moderation.recordTexts.listFor('brewer');
  assert.deepEqual(rows.map((r) => [r.recordNetId, r.field, r.text, r.masked, r.name, r.kind]),
    [[honest, 'name', 'Restore Brew', false, 'Brewer', 'potion'], [ack.recordNetId, 'name', 'Grief Brew', true, 'Brewer', 'potion']]);
  assert.deepEqual(moderation.recordTexts.listFor('buyer'), []);

  const accounts = { keyForUsername: (n: string) => n.toLowerCase(), get: async (k: string) => (k === 'brewer' ? { name: 'Brewer', rank: 0 } : undefined) };
  const roster = { findByName: () => undefined, activeForAccount: () => undefined };
  const admin = new Admin({ audit: new AdminAudit(dataDir), allow: () => true, motd: () => '', setMotd: () => {}, moderation, accounts, roster } as never);
  const staff = { id: 9, name: 'Mod', accountKey: 'mod', rank: 1 } as Player;
  const out = String(await admin.exec(staff, 'records', ['Brewer']));
  srcMatch(out, /Brewer: 2 custom record text\(s\)/);
  srcMatch(out, new RegExp(`${ack.recordNetId} \\(Brewer\\) name: "Grief Brew" \\[masked\\]`));
  srcMatch(out, new RegExp(`${honest} \\(Brewer\\) name: "Restore Brew"$`, 'm'));
  srcMatch(String(await admin.exec(staff, 'records', [])), /usage/i);
  srcMatch(String(await admin.exec(staff, 'records', ['Nobody'])), /No account named/);
  srcMatch(String(await admin.exec({ ...staff, rank: 0 } as Player, 'records', ['Brewer'])), /rank|permission|staff/i);
  c.close(); d.close();
  await c.closed; await d.closed;
});

test('record texts are bounded: a long book text is cut (its length kept), an account keeps its newest rows', () => {
  const moderation = new Moderation(tmpDataDir(), { chatLog: false, retentionDays: 14, contextLines: 3 });
  const row = (i: number, text = `n${i}`) => ({ tsMs: i, account: 'a', name: 'A', kind: 'book', recordNetId: `mp_book_${i}`, field: 'text' as const, text, masked: false });
  moderation.recordTexts.record([row(0, 'x'.repeat(RECORD_TEXT_LOG_CHARS + 10))]);
  const [first] = moderation.recordTexts.listFor('a', 1);
  assert.equal(first!.text.length, RECORD_TEXT_LOG_CHARS);
  assert.equal(first!.chars, RECORD_TEXT_LOG_CHARS + 10);
  moderation.recordTexts.record(Array.from({ length: RECORD_TEXTS_PER_ACCOUNT + 5 }, (_, i) => row(i + 1)));
  moderation.recordTexts.record([{ ...row(0), account: 'b' }]);
  const kept = moderation.recordTexts.listFor('a', 500);
  assert.equal(kept[0]!.text, `n${RECORD_TEXTS_PER_ACCOUNT + 5}`, 'newest first');
  const count = (moderation.reports.handle.prepare("SELECT COUNT(*) AS n FROM record_texts WHERE account = 'a'").get() as { n: number }).n;
  assert.equal(Number(count), RECORD_TEXTS_PER_ACCOUNT, 'the oldest rows go');
  assert.equal(moderation.recordTexts.listFor('b').length, 1, 'another account is untouched');
});
