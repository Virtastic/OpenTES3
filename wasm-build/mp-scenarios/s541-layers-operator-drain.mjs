// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s541: THE OPERATOR DRAINS A LAYER (OT3-503 Stage 4, [gateway.layers] on at softCap 1).
//   1. A in layer 0, B in layer 1 (placement as s540);
//   2. the dashboard: the overview lists both layers with their players and leases;
//      POST /admin/api/layers/drain without a reason is refused;
//   3. the owner drains layer 1 into layer 0: B is moved (redirect + reboot) and is joined in
//      layer 0, layer 1 is empty, and layer 1's audit names the operator.
// Unrun at commit time: needs the tier2 server and an engine bake (net.lua redirect,
// index.html watchLayerRedirect). Free data is enough.
import assert from 'node:assert/strict';
import { startGatewayAndClient } from './_gateway.mjs';
import { L0, L1, LAYER_RULES, addPlacedClient, ownerAuth, waitInLayer, waitPlayers } from './_layers.mjs';

const GW_PORT = 19270;
export const bootTimeoutMs = 420_000;
export const serverRules = LAYER_RULES;

export default async function run(ctx) {
  const a = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'drn-a' });
  const base = `http://127.0.0.1:${GW_PORT}/admin/api`;
  try {
    await a.client.waitFor('window.omw.state.state === "Joined"', 300_000, 'A is joined');
    await waitPlayers(ctx, GW_PORT, L0, 1, 'A plays in layer 0');
    const b = await addPlacedClient(ctx, GW_PORT, 'drn-b');
    assert.equal(b.layer, L1, `B opens layer 1 (placed in ${b.layer})`);
    await b.client.waitFor('window.omw.state.state === "Joined"', 300_000, 'B is joined in layer 1');
    await waitPlayers(ctx, GW_PORT, L1, 1, 'B plays in layer 1');

    const auth = await ownerAuth(GW_PORT);
    const o = await (await fetch(`${base}/overview`, { headers: auth })).json();
    const rows = (o.layers || []).map((l) => `${l.id}:${l.playerCount}`).sort();
    assert.deepEqual(rows, [`${L0}:1`, `${L1}:1`].sort(), `the overview has a row per layer (${JSON.stringify(o.layers)})`);
    assert.ok((o.players || []).some((p) => p.layer === L1), 'B\'s player row names layer 1');

    const noReason = await fetch(`${base}/layers/drain`, { method: 'POST', headers: auth, body: JSON.stringify({ from: L1, to: L0 }) });
    assert.equal(noReason.status, 400, 'a drain needs a reason');
    const drain = await fetch(`${base}/layers/drain`, { method: 'POST', headers: auth, body: JSON.stringify({ from: L1, to: L0, reason: 's541 retire layer 1' }) });
    const body = await drain.json();
    assert.equal(drain.status, 200, JSON.stringify(body));
    assert.match(String(body.message), /1 player\(s\) moved/, `the drain moved B (${body.message})`);
    await waitInLayer(ctx, GW_PORT, b.client, L0, 2, 'B is drained into layer 0');
    await waitPlayers(ctx, GW_PORT, L1, 0, 'layer 1 is empty');

    // Layer 1's own audit, through the per-layer proxy: the operator, not the gateway, did it.
    const audit = await (await fetch(`${base}/layer/${L1}/audit?cmd=layer`, { headers: auth })).json();
    const row = (audit.rows || []).find((r) => r.outcome === 'ok');
    assert.ok(row && /layers-owner/.test(String(row.actorName)), `the drain is audited under the operator (${JSON.stringify(audit.rows)})`);
    ctx.log('ok: the operator drained layer 1 into layer 0 and the move is audited');
  } finally {
    await a.stop();
  }
}
