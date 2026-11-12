// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-305: runs INSIDE AN OLD BUILD'S TREE (test/upgradefixture.ts extracts `git archive <commit>
// server/src server/test/helpers.ts` into a temp dir, links the current node_modules and copies this
// file to <old>/server/test/__oldbuild.mjs). Everything it writes or reads goes through THAT build's
// own code: its startServer, its TestClient, its AccountStore / PlayerStore / CellStore, and (when
// the build has it) its `/quest set ... effects` path (core/quest-effects.ts + content-table.ts).
// Plain .mjs so the current tree's tsc never sees imports that only resolve in the old tree.
//
//   node --import tsx test/__oldbuild.mjs gen  <spec.json> <out.json>
//   node --import tsx test/__oldbuild.mjs read <spec.json> <out.json>
// SYNTHETIC DATA ONLY: every name, key and doc comes from the spec.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const [cmd, specPath, outPath] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
const has = (p) => existsSync(new URL(p, import.meta.url));
process.env.OMW_NO_PROBATION = '1';
if (spec.tables) process.env.OMW_PHASE_TABLES = spec.tables;

const { startServer } = await import('../src/server.ts');
const { TestClient } = await import('./helpers.ts');
const { AccountStore } = await import('../src/core/accounts.ts');
const { PlayerStore } = await import('../src/persist/playerstore.ts');
const { CellStore } = await import('../src/persist/cellstore.ts');

const worldDir = join(spec.root, 'worlds', spec.worldId);
const manifest = spec.list.map((name, idx) => ({ name, idx, size: 1000 + idx }));

async function boot() {
  return startServer({
    requireGameData: false, dataDir: worldDir, sharedDir: spec.root, worldId: spec.worldId, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: spec.peerPassword }, simPeer: { enabled: false }, limits: { loginPerMinPerIp: 100000, maxConnsPerIp: 1000 } },
  });
}

async function peer(port, again = false) {
  const c = await TestClient.connect(port);
  c.system = true;
  c.hello(manifest);
  await c.waitJson('SessionHelloOk');
  // gen registers the peer's account; every later boot logs in to it, as the real peer does.
  c.sendJson({ t: again ? 'SessionLoginRequest' : 'SessionRegister', account: 'simpeer-world', password: spec.peerPassword, serverPassword: spec.peerPassword });
  await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  return c;
}

async function charIdOf(accounts, account) {
  const a = await accounts.get(account);
  return a?.characters?.[0]?.id;
}

async function gen() {
  mkdirSync(join(spec.root, 'gamedata'), { recursive: true });
  for (const f of spec.gamedata) writeFileSync(join(spec.root, 'gamedata', f), 'synthetic');
  const out = { commit: spec.commit, chars: {}, features: {} };

  // 1. Live: the old server registers the accounts (argon2, its own account docs and character
  //    ids) and its peer's hello stamps the world's content list.
  const server = await boot();
  const p = await peer(server.port);
  for (const a of spec.accounts) {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew(a.account, a.password, manifest);
    if (a.cell) c.sendCellChange(a.cell, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((pl) => pl.accountKey === a.account.toLowerCase() && (!a.cell || pl.cellKey === a.cell)), 'arrived');
    c.close();
  }
  await new Promise((r) => setTimeout(r, 300));
  p.close();
  await server.close();

  // 2. Offline, through the old stores: what play / staff tools would have left behind.
  const accounts = new AccountStore(spec.root);
  for (const a of spec.accounts) out.chars[a.account] = await charIdOf(accounts, a.account);
  for (const x of spec.extraChars ?? []) {
    const acct = await accounts.get(x.account);
    const ch = accounts.createCharacter(acct, x.name);
    out.chars[x.ref] = typeof ch === 'string' ? undefined : ch.id;
  }
  if (accounts.close) await accounts.close();
  const keyOf = (ref) => out.chars[ref] ?? ref;

  const players = new PlayerStore(spec.root, spec.worldId);
  for (const op of spec.players) {
    const key = keyOf(op.char);
    if (op.raw) { players.update(key, (d) => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, op.raw); }); continue; }
    if (await players.get(key) === undefined) players.update(key, () => {});
    players.update(key, (d) => {
      for (const [k, v] of Object.entries(op.set ?? {})) d[k] = v;
      if (op.name) d.appearance = { ...(d.appearance ?? {}), name: op.name };
      for (const [cell, ref, fact] of op.wireFacts ?? []) ((d.facts ??= {})[cell] ??= {})[ref] = fact;
    });
  }
  await players.flushAll();

  // `/quest set <who> <Q> <n> effects`, when this build has it: the facts it wrote are keyed
  // straight from phase-refs.json (the scanner's file numbering) -- the bug a1d0e331 fixed.
  out.features.questEffects = has('../src/core/quest-effects.ts');
  out.questSet = [];
  if (out.features.questEffects && spec.tables) {
    const { QuestEffects } = await import('../src/core/quest-effects.ts');
    const { ContentTable } = await import('../src/core/content-table.ts');
    const { setFact, clearFact } = await import('../src/phase/facts.ts');
    const table = await ContentTable.load(spec.root, spec.tables);
    const qe = new QuestEffects({
      effectTables: () => table.effectTables,
      refsById: (id) => table.phaseRefsOf(id),
      facts: (k) => players.getCached(k)?.facts,
      load: async (k) => (await players.get(k)) !== undefined,
      persist: async (k) => { await players.flushKey(k); },
      online: () => false,
      set: (k, c, r, f) => setFact(players, k, c, r, f),
      clear: (k, c, r) => clearFact(players, k, c, r),
    });
    for (const op of spec.players) {
      for (const [q, i] of op.questSet ?? []) {
        const key = keyOf(op.char);
        players.update(key, (d) => { (d.journal ??= {})[q] = Math.max(d.journal[q] ?? 0, i); });
        const r = await qe.apply(key, q, i);
        out.questSet.push({ char: key, quest: q, index: i, set: (r?.set ?? []).map((s) => [s.cellKey, s.refKey, s.fact]) });
      }
    }
  }
  // Bulk characters (no account: orphans, as erased-account leftovers are).
  const bulk = spec.bulk;
  if (bulk) {
    for (let i = 0; i < bulk.n; i++) {
      const key = `bulk-${String(i).padStart(5, '0')}`;
      const stage = [0, 10, 20][i % 3];
      players.update(key, (d) => {
        d.appearance = { name: `Bulk ${i}`, race: 'dark elf' };
        d.stats = { level: 1 + (i % 30) };
        d.position = { cellKey: bulk.cell, x: i, y: 0, z: 0 };
        if (stage) d.journal = { [bulk.quest]: stage };
        if (bulk.factsEach) d.facts = { [bulk.cell]: Object.fromEntries(Array.from({ length: bulk.factsEach }, (_, j) => [`c:${10000 + j}:1`, { t: 'disabled' }])) };
        if (bulk.factsEach && bulk.scannerEvery && i % bulk.scannerEvery === 0) d.facts[bulk.cell][bulk.scannerKey] = { t: 'dead' };
        d.memberVars = { [bulk.cell]: { 'c:20000:1': { v: i } } };
        d.dispositions = { 'c:20001:1': { cellKey: bulk.cell, d: i % 100 } };
        d.talkedTo = ['c:20002:1', 'c:20003:2'];
        // A played character's doc is tens of KB (the boot pass parses and rewrites each one whole).
        if (bulk.pad) {
          d.inventory = Array.from({ length: 80 }, (_, j) => ({ id: `rh_item_${j}`, n: 1 + (j % 5) }));
          d.journalLog = Array.from({ length: 150 }, (_, j) => ({ q: `rh_q${j % 40}`, i: (j % 10) * 10, d: 16, m: 7, dm: j }));
          d.topics = Array.from({ length: 200 }, (_, j) => `rh topic ${j}`);
          d.explored = Array.from({ length: 300 }, (_, j) => `${j % 40},${Math.floor(j / 40)}`);
          d.spells = Array.from({ length: 40 }, (_, j) => `rh_spell_${j}`);
          d.stats.skills = Object.fromEntries(Array.from({ length: 27 }, (_, j) => [`skill${j}`, 30 + j]));
        }
      });
    }
  }
  await players.close();

  const cells = new CellStore(worldDir, true);
  await cells.ready();
  for (const c of spec.cells) {
    const d = await cells.get(c.cellKey);
    for (const [k, v] of Object.entries(c.doc)) d[k] = Array.isArray(v) ? [...v] : (v && typeof v === 'object' ? { ...(d[k] ?? {}), ...v } : v);
    cells.markDirty(c.cellKey);
  }
  for (const [ref, n] of spec.kills ?? []) for (let i = 0; i < n; i++) cells.bumpKill(ref);
  out.contentList = cells.contentList?.();
  await cells.flushAll();
  await cells.close();
  writeFileSync(outPath, JSON.stringify(out, null, 2));
}

// THE ROLLBACK QUESTION: can this (old) build open a data dir, read every character and cell,
// boot on it and let a character in?
async function read() {
  const out = { commit: spec.commit, players: {}, cells: {}, ok: true, errors: [] };
  try {
    const players = new PlayerStore(spec.root, spec.worldId);
    const db = new DatabaseSync(join(spec.root, 'players.db'), { readOnly: true });
    const keys = db.prepare('SELECT key FROM players').all().map((r) => r.key);
    db.close();
    for (const k of keys) {
      const d = await players.get(k);
      if (spec.readKeys?.includes(k)) out.players[k] = d;
    }
    out.playerCount = keys.length;
    await players.close();
    const cells = new CellStore(worldDir, true);
    await cells.ready();
    for (const c of spec.readCells ?? []) out.cells[c] = await cells.get(c);
    out.kills = Object.fromEntries((spec.kills ?? []).map(([ref]) => [ref, cells.killCount(ref)]));
    out.contentList = cells.contentList?.();
    await cells.close();
    const server = await boot();
    const p = await peer(server.port, true);
    for (const a of spec.loginAs ?? []) {
      const c = await TestClient.connect(server.port);
      c.hello(manifest);
      await c.waitJson('SessionHelloOk');
      c.login(a.account, a.password);
      const w = await c.waitJson('SessionWelcome');
      out.login = { ...(out.login ?? {}), [a.account]: { ok: w.t === 'SessionWelcome', position: w.playerRecord?.position ?? null } };
      c.close();
    }
    p.close();
    await server.close();
  } catch (e) {
    out.ok = false;
    out.errors.push(String(e && e.stack || e));
  }
  writeFileSync(outPath, JSON.stringify(out, null, 2));
}

if (cmd === 'gen') await gen();
else if (cmd === 'read') await read();
else throw new Error(`unknown command ${cmd}`);
setTimeout(() => process.exit(0), 50).unref();
