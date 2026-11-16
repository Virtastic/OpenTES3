// OT3-278: [mods] allowLua (default true = today's behaviour) leaves mods' .omwscripts out when false.
import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveMods, setAllowLuaMods, type ModDoc } from '../src/core/mods';
import { loadConfig } from '../src/config';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const doc = {
  version: 2, entries: [],
  mods: [{ slug: 'm', name: 'M', archive: 'm.zip', source: '', installedAt: '', enabled: true, files: 2, bytes: 1,
    plugins: [{ file: 'M.esp', enabled: true }, { file: 'm.omwscripts', enabled: true }], archives: [] }],
} as unknown as ModDoc;

test('allowLua: default true keeps .omwscripts; false drops them', () => {
  assert.equal(loadConfig(tmpDir('lua-cfg-')).mods.allowLua, true);
  assert.ok(resolveMods(doc).content.includes('m.omwscripts'));
  setAllowLuaMods(false);
  try {
    const c = resolveMods(doc).content;
    assert.ok(c.includes('M.esp') && !c.includes('m.omwscripts'));
  } finally { setAllowLuaMods(true); }
});
