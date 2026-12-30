// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Brings up a device and runs indirect-draws.mjs with it, on whatever thread this is loaded (draws.html).
import { run, CASES, WHY } from './indirect-draws.mjs';

const say = (k, v) => fetch('/say', { method: 'POST', body: JSON.stringify({ k, v }) });

// ?plan=decide: what the verdict of measure.mjs needs, twice, the second time in the opposite order. 1764 draws all visible come along
// because the module compares every other picture with them; 8000 say what a thousand more draws cost.
const DECIDES = /^(nothing|recorded 1764 (100|25)%.*|compacted (249|29) 25%.*) x[14]$|^recorded (1764|8000) 50%.* x1$/;

export async function host(where, canvas, search) {
  const q = new URLSearchParams(search), soft = q.get('soft') === '1', only = q.get('only'), seconds = Number(q.get('seconds')) || (soft ? 1 : 4);
  const adapter = await navigator.gpu.requestAdapter(soft ? { forceFallbackAdapter: true } : { powerPreference: q.get('power') || 'high-performance' });
  if (!adapter) throw new Error(`${where}: no adapter`);
  const device = await adapter.requestDevice({ requiredFeatures: adapter.features.has('timestamp-query') ? ['timestamp-query'] : [] });
  const i = adapter.info || {};
  await say(`${where} adapter`, { vendor: i.vendor, architecture: i.architecture, description: i.description, fallback: i.isFallbackAdapter });
  const decide = q.get('plan') === 'decide', wanted = decide ? (n) => DECIDES.test(n) : only ? (n) => n.includes(only) : undefined;
  if (decide) CASES.push({ way: 'compacted', n: 249, share: 0.25, tris: 285000 });
  // ?plan=why: what the price of a recorded draw is made of (whyLine in measure.mjs), twice, without MSAA.
  const why = q.get('plan') === 'why', cases = why ? WHY : CASES;
  for (const round of decide || why ? [1, 2] : [undefined]) {
    const at = round ? `${where} ${round}` : where;
    const rows = await run({ device, queue: device.queue, context: canvas.getContext('webgpu'), format: navigator.gpu.getPreferredCanvasFormat(),
      log: () => {}, mark: (name, on) => say('mark', `${at} ${name} ${on ? 'on' : 'off'}`), seconds, allowSoftware: soft,
      adapterName: q.get('name') || undefined, only: wanted, cases, ...(why ? { sampleCounts: [1] } : {}) });
    if (rows[0] && rows[0].refused) { await say('refused', rows[0]); throw new Error('refused'); }
    for (const r of rows) await say(`${where} row`, round ? { round, ...r } : r);
    await say(`${where} summary`, { rows: rows.length, wrong: rows.filter((r) => r.wrong).length });
    cases.reverse();
  }
  device.destroy();
}

if (typeof document === 'undefined') self.onmessage = async (e) => {
  try { await host('worker', e.data.canvas, e.data.search); } catch (err) { if (err.message !== 'refused') await say('worker failed', `${err.name}: ${err.message}`.slice(0, 300)); }
  self.postMessage('done');
};
