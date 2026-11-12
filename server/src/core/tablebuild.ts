// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278 (tables): "regenerate the tables for the current load order", the operator command
// behind POST /admin/api/tables/regenerate. Runs tools/build-tables.sh over the list the server
// derives from its own mod configuration (tables.ts tableContentList: the peer's content= lines)
// into a NEW directory <shared>/tables/<build>, and only when that build succeeded swaps the
// <shared>/tables/current symlink to it (a rename: atomic, a reader sees the old set or the new,
// never half of one). resolveTablesDir prefers that set on the next start; the running world
// keeps the tables it booted with (restart to load the new set).

import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface RegenResult { ok: boolean; message: string; dir?: string; output?: string }

let running = false;

export async function regenerateTables(opts: {
  sharedDir: string;
  dataDir: string;
  list: readonly { name: string; path: string }[];
  toolsDir?: string;
  buildId?: string;
  encoding?: string;
  now?: Date;
}): Promise<RegenResult> {
  if (running) return { ok: false, message: 'a table build is already running' };
  if (opts.list.length === 0) return { ok: false, message: 'no content list: the server has no valid game data' };
  running = true;
  try {
    const root = join(opts.sharedDir, 'tables');
    const name = `build-${(opts.now ?? new Date()).toISOString().replace(/[:.]/g, '-')}`;
    const dir = join(root, name);
    mkdirSync(root, { recursive: true });
    const listFile = join(root, `${name}.content-list`);
    writeFileSync(listFile, opts.list.map((e) => e.path).join('\n') + '\n');
    const tools = opts.toolsDir ?? join(process.cwd(), 'tools');
    const args = [join(tools, 'build-tables.sh'), opts.dataDir, dir, '--content-list', listFile,
      '--build-id', opts.buildId ?? 'dashboard', '--encoding', opts.encoding ?? 'win1252'];
    const { code, output } = await new Promise<{ code: number | null; output: string }>((resolve) => {
      const p = spawn('sh', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      const keep = (b: Buffer) => { out = (out + b.toString()).slice(-20000); };
      p.stdout.on('data', keep); p.stderr.on('data', keep);
      p.on('error', (err) => resolve({ code: -1, output: String(err) }));
      p.on('close', (c) => resolve({ code: c, output: out }));
    });
    rmSync(listFile, { force: true });
    if (code !== 0) {
      rmSync(dir, { recursive: true, force: true });
      return { ok: false, message: `the table build failed (exit ${code}); the current tables are unchanged`, output };
    }
    // Atomic swap: a new symlink under a temp name, renamed over `current`.
    const current = join(root, 'current');
    let previous: string | undefined;
    try { previous = readlinkSync(current); } catch { previous = undefined; }
    const tmp = join(root, `.current-${name}`);
    symlinkSync(name, tmp);
    renameSync(tmp, current);
    // Keep the new set and the one before it (a rollback is a symlink away); drop older builds.
    for (const e of readdirSync(root)) {
      if (e.startsWith('build-') && e !== name && e !== previous) rmSync(join(root, e), { recursive: true, force: true });
    }
    return { ok: true, message: `tables built for ${opts.list.map((e) => e.name).join(', ')}; restart the world to load them`, dir, output };
  } finally {
    running = false;
  }
}
