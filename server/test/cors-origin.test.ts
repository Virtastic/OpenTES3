import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { corsOrigin } from '../src/net/http';

// OT3-104: the upload/front-door CORS answer is per request origin, never a fixed old origin,
// and every answer carries Vary: Origin so a cache cannot hand one origin's headers to another.
function run(headers: Record<string, string>): Map<string, string> {
  const set = new Map<string, string>();
  const req = { headers, socket: { remoteAddress: '203.0.113.9' } } as unknown as IncomingMessage;
  const res = { setHeader: (k: string, v: string) => { set.set(k.toLowerCase(), v); } } as unknown as ServerResponse;
  corsOrigin(req, res);
  return set;
}

test('OT3-104: play.opentes3.com page uploading to its own host is allowed, with Vary: Origin', () => {
  const h = run({ host: 'play.opentes3.com', origin: 'http://play.opentes3.com' });
  assert.equal(h.get('vary'), 'Origin');
  assert.equal(h.get('access-control-allow-origin'), 'http://play.opentes3.com');
});

test('OT3-104: an unlisted origin gets no ACAO but still Vary: Origin', () => {
  const h = run({ host: 'play.opentes3.com', origin: 'https://evil.example' });
  assert.equal(h.get('vary'), 'Origin');
  assert.equal(h.has('access-control-allow-origin'), false);
});

test('OT3-104: no Origin header (same-site fetch, curl) still varies on Origin', () => {
  const h = run({ host: 'play.opentes3.com' });
  assert.equal(h.get('vary'), 'Origin');
  assert.equal(h.has('access-control-allow-origin'), false);
});

test('OT3-586: a loopback page is not echoed on the public host', () => {
  for (const origin of ['http://localhost:8000', 'http://127.0.0.1:3000', 'http://[::1]:5173']) {
    const h = run({ host: 'play.opentes3.com', origin });
    assert.equal(h.has('access-control-allow-origin'), false, origin);
    assert.equal(h.get('vary'), 'Origin');
  }
});

test('OT3-586: local dev (loopback page, loopback gateway on another port) is still allowed', () => {
  assert.equal(run({ host: 'localhost:8080', origin: 'http://localhost:8000' }).get('access-control-allow-origin'), 'http://localhost:8000');
  assert.equal(run({ host: '127.0.0.1:8080', origin: 'http://localhost:8000' }).get('access-control-allow-origin'), 'http://localhost:8000');
  assert.equal(run({ host: '[::1]:8080', origin: 'http://[::1]:8000' }).get('access-control-allow-origin'), 'http://[::1]:8000');
});
