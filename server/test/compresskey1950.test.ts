// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1950: [limits] compressMessages = false: the server does not take a player's offer to compress messages, so nothing
// waits for the compressor. Without the key all is as it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const BIG = 'much the same '.repeat(400);
for (const [what, limits, on] of [['no key', {}, true], ['true', { compressMessages: true }, true], ['false', { compressMessages: false }, false]] as const) {
  test(`compressMessages, ${what}: ${on ? 'the offer is taken' : 'nothing is negotiated, and big messages arrive whole and in order'}`, async (t) => {
    const s = await startServer({ requireGameData: false, dataDir: tmpDataDir(t as never), port: 0, host: '127.0.0.1', configOverride: { limits } as never });
    t.after(() => s.close());
    const c = await TestClient.connect(s.port); // offers permessage-deflate, as a browser does
    t.after(() => c.close());
    assert.equal(c.ws.extensions, on ? 'permessage-deflate' : '');
    await c.joinAsNew('Walker');
    const conn = s.roster.findByName('Walker')!.peer as unknown as { plainUntil: number; ws: { _socket: { bytesWritten: number } }; sendEvent(n: string, b: unknown): void };
    conn.plainUntil = 0; // past the login, which is never compressed
    const before = conn.ws._socket.bytesWritten;
    for (let k = 0; k < 3; k++) conn.sendEvent('ChatMessage', { from: 'x', text: `${k} ${BIG}` });
    const got = (): string[] => c.inbox.events.filter((e) => JSON.stringify(e).includes('much the same')).map((e) => /"text":"(\d) much/.exec(JSON.stringify(e))![1]!);
    await c.waitUntil(() => got().length === 3, 'all three', 15_000);
    assert.deepEqual(got(), ['0', '1', '2']);
    const wrote = conn.ws._socket.bytesWritten - before;
    assert.ok(on ? wrote < BIG.length : wrote > 3 * BIG.length, `${wrote} bytes for three messages of ${BIG.length}`);
  });
}
