// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-861: s865 kills the south region's peer over and over while A, the only human in that
// region, stays in. A is in flight at every kill that lands after the restarted peer's hello, so
// with the OT3-278 peer crash quarantine on, two such kills KICK A ('Failed' !== 'Joined' in the
// 58414dd9 sweep: peer.crash_implicated strikes 2 -> peer.quarantine -> conn.disconnect KICKED).
// The scenario turns the quarantine off; this proves its serverRules really do that through the
// server's own config loader (a misspelt key or section would be a silent no-op), and that the
// quarantine itself would kick A on the second scripted crash otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../src/config';
import { PeerQuarantine, inbound } from '../src/core/peerquarantine';
import type { Peer } from '../src/core/players';

const SCENARIO = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's865-region-peer-dies-alone.mjs');
const opts = existsSync(SCENARIO) ? {} : { skip: 'wasm-build/ is not part of the server image' };

test('s865 serverRules load with the peer crash quarantine off and regionOutageAction keep', opts, async () => {
  const { serverRules } = await import(pathToFileURL(SCENARIO).href) as { serverRules: string };
  const dir = mkdtempSync(join(tmpdir(), 's865-rules-'));
  try {
    writeFileSync(join(dir, 'config.toml'), `${serverRules}\n[server]\npassword = "x"\n`);
    const cfg = loadConfig(dir);
    assert.equal(cfg.limits.peerCrashQuarantine, false);
    assert.equal(cfg.simPeer.regionOutageAction, 'keep');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('with the quarantine on, the lone player in flight at two scripted peer kills is kicked', () => {
  const kicked = (enabled: boolean): string[] => {
    let t = 1_000_000;
    const q = new PeerQuarantine({ enabled, ringSize: 64, inflightMs: 10_000, windowMs: 30 * 60_000, strikes: 2, now: () => t });
    const peer = q.wrap('south', { sendEvent: () => {}, sendBinary: () => true, sendBinaryFrame: () => true } as unknown as Peer);
    const out: string[] = [];
    for (let crash = 0; crash < 2; crash++) {
      // A's routine binary frames (bin:258 in the sweep's evidence) reach the peer, then the kill.
      inbound.current = { id: 2, account: 'bot-a', name: 'bot-a', label: 'bin:258' };
      try { peer.sendBinary(258, Buffer.alloc(4)); } finally { inbound.current = undefined; }
      t += 170;
      out.push(...q.onCrash('south').quarantine.map((x) => x.account));
      t += 18_000;
    }
    return out;
  };
  assert.deepEqual(kicked(true), ['bot-a'], 'OT3-278 kicks A on the second kill: why s865 must turn it off');
  assert.deepEqual(kicked(false), [], 'off: A stays in');
});
