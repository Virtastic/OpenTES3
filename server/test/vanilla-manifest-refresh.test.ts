// OT3-278 (tables): a server-generated vanilla-manifest.json is refreshed when the data changes;
// an operator's own manifest is never touched.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureVanillaManifest } from '../src/data/vanilla-manifest';

test('regenerated when the masters change; an operator manifest wins', async () => {
  const shared = mkdtempSync(join(tmpdir(), 'vm-shared-'));
  const data = mkdtempSync(join(tmpdir(), 'vm-data-'));
  writeFileSync(join(data, 'Morrowind.esm'), 'TES3 one');
  assert.equal(await ensureVanillaManifest(shared, data), true);
  const first = JSON.parse(readFileSync(join(shared, 'vanilla-manifest.json'), 'utf8'));
  assert.equal(first.stamp.generatedBy, 'server');
  assert.equal(await ensureVanillaManifest(shared, data), false, 'unchanged data: kept');
  writeFileSync(join(data, 'Morrowind.esm'), 'TES3 another edition');
  utimesSync(join(data, 'Morrowind.esm'), new Date(2), new Date(2));
  assert.equal(await ensureVanillaManifest(shared, data), true, 'changed data: regenerated');
  const second = JSON.parse(readFileSync(join(shared, 'vanilla-manifest.json'), 'utf8'));
  assert.notDeepEqual(second.files, first.files);
  writeFileSync(join(shared, 'vanilla-manifest.json'), JSON.stringify({ files: [] }));
  writeFileSync(join(data, 'Morrowind.esm'), 'TES3 third');
  assert.equal(await ensureVanillaManifest(shared, data), false, 'operator manifest (no stamp) is never replaced');
});
