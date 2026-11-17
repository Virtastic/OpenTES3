// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s741 (OT3-643): A LOCALIZED COPY PROVES OWNERSHIP; THE WORLD STAYS THE SERVER'S OWN. s432's
// gateway setup (the server's "genuine" masters are small stand-ins written into <data>/gamedata
// before the gateway boots, so no retail byte is read), plus a stand-in LOCALIZED Morrowind.esm
// accepted the way core/editions.ts accepts GOG's French and German masters: by the MD5 of the
// bytes the server reads back ([locker] esmHashes "Morrowind.esm:md5:<md5>:<size>", the same path the
// catalogue entries take). Through the gateway's HTTP routes:
//   a. /locker/needed tells the wizard which copies count: English, French or German, and that
//      the world is in English whatever the copy's language (acceptKnownEditions, on by default);
//   b. the localized Morrowind.esm, claimed with its own SHA-256 (which no list holds), is
//      authorized, uploaded and verified; with the genuine Tribunal and Bloodmoon the account owns
//      the game;
//   c. the hosted manifest then opens for it and serves the SERVER's Morrowind.esm (the stand-in
//      English master's size), never the localized one: the player plays on the server's data;
//   d. another account's Morrowind.esm of an edition nobody lists is refused, and the refusal
//      names the accepted editions (English, French and German GOTY with their sizes), no hash.
// Character creation on the hosted data is what every other gateway scenario covers once
// /locker/needed says owned; this one stops at the manifest. No retail data, no sim peer.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { harnessSession, startGatewayAndClient } from './_gateway.mjs';

const GW_PORT = 18742; // s432 is 18740; worlds at +2000
const GENUINE = {
  'Morrowind.esm': 'TES3 stand-in Morrowind '.repeat(180),
  'Tribunal.esm': 'TES3 stand-in Tribunal '.repeat(90),
  'Bloodmoon.esm': 'TES3 stand-in Bloodmoon '.repeat(120),
};
const LOCALIZED = 'TES3 stand-in Morrowind, version francaise '.repeat(97);
const UNKNOWN = 'TES3 a release nobody lists '.repeat(77);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const md5 = (s) => createHash('md5').update(s).digest('hex');
export const serverRules = `[locker]\nesmHashes = ["Morrowind.esm:md5:${md5(LOCALIZED)}:${LOCALIZED.length}"]`;

export default async function run(ctx) {
  const lib = join(ctx.serverDataDir, 'gamedata');
  mkdirSync(lib, { recursive: true });
  for (const [name, body] of Object.entries(GENUINE)) writeFileSync(join(lib, name), body);

  const host = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'loc-host' });
  try {
    const base = `http://127.0.0.1:${GW_PORT}`;
    const session = async (who) => {
      const token = await harnessSession(GW_PORT, `${who}-${ctx.runId}`);
      const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
      const api = async (method, path, body) => {
        const r = await fetch(base + path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
        return { status: r.status, body: await r.json().catch(() => null) };
      };
      return { token, api };
    };
    const putAndConfirm = async (api, claim, bytes) => {
      const auth = await api('POST', '/locker/authorize-upload', claim);
      if (!auth.body?.ok) return auth.body;
      const put = await fetch(auth.body.url, { method: 'PUT', body: bytes });
      assert.ok(put.ok, `the PUT of ${claim.name} answered ${put.status}`);
      return (await api('POST', '/locker/uploaded', claim)).body;
    };

    // a. what the wizard is told.
    const amelie = await session('loc-amelie');
    await amelie.api('POST', '/locker/attest', { files: [] });
    const needed = await amelie.api('GET', '/locker/needed');
    assert.equal(needed.status, 200, `/locker/needed answered ${needed.status}`);
    ctx.log(`a. editions: "${needed.body.editions}"`);
    assert.match(String(needed.body.editions), /English, French or German Game of the Year/, 'the wizard is not told which copies count');
    assert.match(String(needed.body.editions), /in English/, 'the wizard does not say the world stays in English');
    assert.equal(needed.body.owned, false);

    // b. the localized master, then the two genuine expansions.
    const claim = { name: 'Morrowind.esm', size: LOCALIZED.length, sha256: sha(LOCALIZED) };
    const loc = await putAndConfirm(amelie.api, claim, LOCALIZED);
    ctx.log(`b. localized Morrowind.esm: ${JSON.stringify(loc)}`);
    assert.deepEqual(loc, { ok: true }, `the localized master was refused: ${JSON.stringify(loc)}`);
    for (const n of ['Tribunal.esm', 'Bloodmoon.esm']) {
      const r = await putAndConfirm(amelie.api, { name: n, size: GENUINE[n].length, sha256: sha(GENUINE[n]) }, GENUINE[n]);
      assert.deepEqual(r, { ok: true }, `the genuine ${n} was refused: ${JSON.stringify(r)}`);
    }
    assert.equal((await amelie.api('GET', '/locker/needed')).body.owned, true, 'a localized Morrowind.esm with genuine expansions is not ownership');

    // c. the hosted copy is the server's.
    const mres = await fetch(`${base}/mwdata-manifest.json`, { headers: { authorization: `Bearer ${amelie.token}` } });
    assert.equal(mres.status, 200, 'an owner by a localized copy is refused the hosted manifest');
    const man = await mres.json();
    const entries = Array.isArray(man) ? man : (man.files ?? man.entries ?? []);
    const mw = entries.find((e) => String(e.p ?? e.name ?? '').toLowerCase() === 'morrowind.esm');
    ctx.log(`c. hosted Morrowind.esm: ${JSON.stringify(mw)}`);
    assert.ok(mw, `the hosted manifest has no Morrowind.esm: ${JSON.stringify(man).slice(0, 300)}`);
    assert.equal(Number(mw.s ?? mw.size), GENUINE['Morrowind.esm'].length, 'the hosted Morrowind.esm is not the server\'s own copy');

    // d. an edition nobody lists.
    const olaf = await session('loc-olaf');
    await olaf.api('POST', '/locker/attest', { files: [] });
    const refused = await olaf.api('POST', '/locker/authorize-upload', { name: 'Morrowind.esm', size: UNKNOWN.length, sha256: sha(UNKNOWN) });
    ctx.log(`d. unknown edition: ${JSON.stringify(refused.body)}`);
    assert.equal(refused.body?.ok, false);
    assert.equal(refused.body.reason, 'not-recognized');
    for (const want of [/English Game of the Year \(1\.6\.1820\), 79837557 bytes/, /French Game of the Year \(1\.6\.1820, GOG\), 80681814 bytes/,
      /German Game of the Year \(1\.6\.1820, GOG\), 80640776 bytes/]) {
      assert.match(String(refused.body.detail), want, `the refusal does not name an accepted edition: ${refused.body.detail}`);
    }
    assert.ok(!/[0-9a-f]{32}/.test(String(refused.body.detail)), 'the refusal leaks a hash');
    ctx.log('PASS: a localized master proved ownership and opened the server\'s own data; an unknown edition was refused by name');
  } finally {
    host.stop();
  }
}
