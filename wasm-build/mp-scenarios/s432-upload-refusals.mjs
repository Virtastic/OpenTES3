// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s432: THE UPLOAD GATE REFUSES THE WRONG FILES AND SAYS WHY. A new player proves they own
// the game by uploading the three ESMs; the server checks them by hash and only then serves
// its own copy. Ticket OT3-158 (audit player-journey-and-test-coverage.md, missing scenario #2:
// "wrong ESM version, missing expansion, cancelled upload; assert visible message").
// s96 proves the hosted-file routes fail closed for a non-owner; the unit tier
// (locker-esm.test.ts) proves the hash rules. No browser had ever stood in front of the wizard
// with the wrong folder: every scenario boots with ?mpauto=1 and never sees it.
//
// HOW REAL HASHES ARE AVOIDED. The server accepts the hashes of ITS OWN copies (the vanilla
// manifest is generated from <data>/gamedata at gateway boot). The scenario writes three small
// stand-in "ESMs" there before the gateway starts, so the "genuine" bytes are known to the test
// and no retail file is read. An .esm without its .bsa is not a playable install, so the world
// itself keeps running on the bundled demo data (as in s96).
//
// PART 1, THE WIZARD IN A BROWSER (play/index.html, #lkwiz). A page opened the way the
// launcher's "verify my copy" opens it (#locker=<gateway>&mplocker=<session>, no world): the
// wizard shows the three files. The ownership boxes are ticked with real clicks; the files are
// handed to the page's own file input (the `lkwiz-file` fallback picker; a headless browser
// cannot drive the OS folder dialog) and its `change` handler runs the real pipeline: classify,
// hash (SubtleCrypto), attest, authorize, upload, verify.
//   a. MISSING EXPANSION: Morrowind.esm and Tribunal.esm, no Bloodmoon.esm. The red note names
//      Bloodmoon; nothing is attested or uploaded; the wizard stays open and can retry.
//   b. WRONG VERSION: all three, but Morrowind.esm with other bytes (a different release, a
//      modified file). Its row reads "not accepted", the other two "uploaded", the red note
//      names Morrowind.esm and says to use an unchanged copy; the page did not reboot into the game.
//   c. CANCELLED PICK: the folder dialog dismissed (the picker's AbortError). No error, the
//      wizard stays as it was and the button still works.
// PART 2, WHAT THE SERVER KEPT (the gateway's HTTP routes, with the same session):
//   d. after a-c the account does NOT own the game (/locker/needed owned=false) and the hosted
//      manifest is a 404 for it;
//   e. A LYING CLIENT: the genuine size and hash are CLAIMED for Morrowind.esm, other bytes are PUT. The
//      server's own read of the object refuses it (/locker/uploaded ok=false, not-recognized, an
//      OT3-369 detail with the size the server MEASURED, not the claimed one);
//   f. A CANCELLED UPLOAD: authorized, never PUT (the tab was closed mid-upload), then
//      confirmed: refused, still not an owner;
//   g. THE GENUINE FILE: uploaded and verified; with Tribunal and Bloodmoon already verified in
//      (b) the account now owns the game and the manifest answers 200. The gate was closed for
//      the right reason, not for every reason.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a page with #mplocker and no world shows the wizard in the harness's browser (the harness
//     comment on launchClient says #mplocker "killed the client outright" for a MULTIPLAYER
//     boot; here nothing is meant to boot: the wizard holds the engine back by design).
//   - assigning a DataTransfer's files to the hidden input and dispatching `change` runs the
//     page's handler (it does in Chrome).
//   - the browser's cross-origin PUT of the two accepted files to the gateway's blob route is
//     allowed (CORS for 127.0.0.1 origins, fsstorage.ts blobRoutes).
//   - the gateway's world still boots with three .esm files and no .bsa in gamedata (s96 boots
//     with one).
// SERVER CONFIG: a gateway on the scenario's own data dir (as s96); [locker] defaults.
// No retail data and no sim peer needed. Unrun at commit time.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { harnessSession, startGatewayAndClient } from './_gateway.mjs';

const GW_PORT = 18740; // below the 18860..19210 band the other gateway scenarios use; worlds at +2000
const STEP = 30_000;
// The server's "genuine" copies (stand-ins; see the header), and a different Morrowind.esm.
const GENUINE = {
  'Morrowind.esm': 'TES3 stand-in Morrowind '.repeat(180),
  'Tribunal.esm': 'TES3 stand-in Tribunal '.repeat(90),
  'Bloodmoon.esm': 'TES3 stand-in Bloodmoon '.repeat(120),
};
const OTHER_RELEASE = 'TES3 a different release of Morrowind '.repeat(111);
const sha = (s) => createHash('sha256').update(s).digest('hex');

export default async function run(ctx) {
  const lib = join(ctx.serverDataDir, 'gamedata');
  mkdirSync(lib, { recursive: true });
  for (const [name, body] of Object.entries(GENUINE)) writeFileSync(join(lib, name), body);

  const host = await startGatewayAndClient(ctx, { gwPort: GW_PORT, name: 'upl-host' });
  try {
    const base = `http://127.0.0.1:${GW_PORT}`;
    const account = `upl-new-${ctx.runId}`;
    const token = await harnessSession(GW_PORT, account);
    const authed = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const api = async (method, path, body) => {
      const r = await fetch(base + path, { method, headers: authed, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      return { status: r.status, body: await r.json().catch(() => null) };
    };
    const needed = await api('GET', '/locker/needed');
    assert.equal(needed.status, 200, `/locker/needed answered ${needed.status}: ${JSON.stringify(needed.body)} (is the locker enabled on the gateway?)`);
    assert.deepEqual((needed.body.files || []).map((f) => f.name), Object.keys(GENUINE), `the checklist is not the three ESMs: ${JSON.stringify(needed.body.files)}`);
    assert.ok((needed.body.files || []).every((f) => f.size > 0), `the server derived no manifest from its own copies (sizes ${JSON.stringify(needed.body.files)}): nothing could ever be accepted`);
    assert.equal(needed.body.owned, false, 'a brand-new account already owns the game');

    // ---------------------------------------------------------------- PART 1: the wizard.
    const page = await ctx.launchClient('upl-wizard', '', {
      rawPath: `/index.html?nomw&skipintro=1#locker=${encodeURIComponent(base)}&mplocker=${encodeURIComponent(token)}`,
      anyRenderer: true, // the wizard stands before the game
      noAuto: true, noJoin: true,
    });
    await page.waitFor(`document.getElementById('lkwiz').classList.contains('show')`, 60_000,
      `the upload wizard never opened (#lkwiz.show); page log: ${await page.eval(`(document.getElementById('log')||{}).textContent||''`).then((t) => String(t).slice(-400), () => 'unreadable')}`);
    const rows = await page.eval(`Array.from(document.querySelectorAll('#lkwiz-list .wz-li .nm')).map(function(e){return e.textContent;})`);
    assert.deepEqual(rows, Object.keys(GENUINE), `the wizard's checklist rows are ${JSON.stringify(rows)}`);
    assert.equal(await page.eval(`document.getElementById('lkwiz-pick').disabled`), true, 'the folder button is enabled before the ownership boxes are ticked');
    for (const id of ['eula-own', 'eula-legal', 'eula-understand']) await page.click('#' + id);
    await page.waitFor(`document.getElementById('lkwiz-pick').disabled === false`, 5_000, 'ticking the three ownership boxes did not enable the folder button');

    const note = async () => JSON.parse(await page.eval(`JSON.stringify({ text: document.getElementById('lkwiz-note').textContent, cls: document.getElementById('lkwiz-note').className })`));
    const rowState = async () => JSON.parse(await page.eval(`JSON.stringify(Array.from(document.querySelectorAll('#lkwiz-list .wz-li')).map(function(li){ return { name: li.querySelector('.nm').textContent, cls: li.className, st: li.querySelector('.st').textContent }; }))`));
    // Hand files to the page's own input, as a pick would.
    const pick = (files) => page.eval(`(function(){
      var dt = new DataTransfer();
      ${JSON.stringify(files)}.forEach(function(f){ dt.items.add(new File([f.body], f.name)); });
      var input = document.getElementById('lkwiz-file');
      input.files = dt.files;
      input.dispatchEvent(new Event('change'));
      return input.files.length;
    })()`);
    const stillWizard = async (what) => assert.equal(await page.eval(`document.getElementById('lkwiz').classList.contains('show')`), true, `${what}: the wizard closed`);

    // OT3-837: #log keeps only its last 400 lines, and the ?nomw engine booting behind the wizard
    // prints through the same append(); a boot landing during step b trimmed the refusal line away
    // before it was read (gate g40c-rc1). Record every wizard line as it is appended instead.
    await page.eval(`(function(){ window.__s432wiz = []; var el = document.getElementById('log'); if (!el) return 'no #log';
      new MutationObserver(function(ms){ ms.forEach(function(m){ m.addedNodes.forEach(function(n){ var t = String(n.textContent || '');
        if (t.indexOf('[locker] wizard:') >= 0) window.__s432wiz.push(t); }); }); }).observe(el, { childList: true }); return 'observing'; })()`);
    // a. a folder without Bloodmoon.
    await pick([{ name: 'Morrowind.esm', body: GENUINE['Morrowind.esm'] }, { name: 'Tribunal.esm', body: GENUINE['Tribunal.esm'] }]);
    // Finding 2159 (549fcf3b7): Morrowind there and an expansion not: the page names the expansion, not a file, and does not
    // send the player back to the folder they have just picked.
    await page.waitFor(`/Bloodmoon/.test(document.getElementById('lkwiz-note').textContent)`, STEP, 'a folder with no Bloodmoon.esm drew no message naming it');
    const na = await note();
    ctx.log(`a. missing expansion: "${na.text}"`);
    assert.match(na.text, /^Morrowind is in that folder, but Bloodmoon is not\./, `the note does not say what is there and what is not: "${na.text}"`);
    assert.match(na.text, /needs this expansion/, `the note does not say that the server needs it: "${na.text}"`);
    assert.ok(!/Tribunal/.test(na.text), `the note names an expansion that is there: "${na.text}"`);
    assert.match(na.cls, /\berr\b/, 'the missing-file note is not shown as an error');
    assert.equal((await api('GET', '/locker/files')).body.files.length, 0, 'files were uploaded from a folder the wizard called incomplete');
    await stillWizard('a');
    assert.equal(await page.eval(`document.getElementById('lkwiz-pick').disabled`), false, 'after an incomplete folder the button is dead: the player cannot try again');

    // b. all three, Morrowind.esm from another release.
    await pick([{ name: 'Morrowind.esm', body: OTHER_RELEASE }, { name: 'Tribunal.esm', body: GENUINE['Tribunal.esm'] }, { name: 'Bloodmoon.esm', body: GENUINE['Bloodmoon.esm'] }]);
    await page.waitFor(`/not a file the server knows/.test(document.getElementById('lkwiz-note').textContent)`, 60_000,
      `a Morrowind.esm with the wrong bytes drew no refusal (note: "${(await note()).text}"; rows: ${JSON.stringify(await rowState())})`);
    const nb = await note(), rb = await rowState();
    ctx.log(`b. wrong version: "${nb.text}" rows ${JSON.stringify(rb)}`);
    assert.match(nb.text, /Morrowind\.esm/, 'the refusal does not name the refused file');
    assert.match(nb.text, /unchanged copy, then try again/i, 'the refusal does not say what to do (use an unchanged copy)'); // finding 1715
    assert.ok(!/Tribunal\.esm|Bloodmoon\.esm/.test(nb.text), `the refusal blames files that were accepted: "${nb.text}"`);
    const row = (n) => rb.find((r) => r.name === n) || {};
    assert.match(row('Morrowind.esm').cls || '', /\berr\b/, `the Morrowind.esm row is not marked refused: ${JSON.stringify(row('Morrowind.esm'))}`);
    assert.equal(row('Morrowind.esm').st, 'not accepted', `the Morrowind.esm row reads "${row('Morrowind.esm').st}"`);
    for (const n of ['Tribunal.esm', 'Bloodmoon.esm']) assert.match(row(n).cls || '', /\bdone\b/, `the genuine ${n} was not accepted in the same pick: ${JSON.stringify(row(n))}`);
    await stillWizard('b');
    assert.equal(await page.eval(`document.getElementById('lkwiz-pick').textContent`), 'Try again', 'after a refusal the button does not offer to try again');
    const wizLines = JSON.parse(await page.eval(`JSON.stringify(window.__s432wiz || [])`));
    assert.ok(page.logMatches(/\[locker\] wizard: This is not a file the server knows/).length > 0 || wizLines.some((t) => /not a file the server knows/.test(t))
      || /not a file the server knows/.test(await page.eval(`(document.getElementById('log')||{}).textContent||''`)),
      `the refusal was not written to the page log (the operator would never see it); wizard lines appended: ${JSON.stringify(wizLines)}`);

    // c. the folder dialog dismissed.
    const before = await note();
    await page.eval(`window.showDirectoryPicker = function(){ return Promise.reject(new DOMException('The user aborted a request.', 'AbortError')); }; 'stubbed'`);
    await page.click('#lkwiz-pick');
    await ctx.sleep(1_500);
    const nc = await note();
    ctx.log(`c. cancelled pick: note "${nc.text}"`);
    assert.equal(nc.text, before.text, 'cancelling the folder dialog changed the message (a cancel is not an error)');
    await stillWizard('c');
    assert.equal(await page.eval(`document.getElementById('lkwiz-pick').disabled`), false, 'cancelling the folder dialog left the button disabled');
    assert.equal(await page.eval(`(location.hash + ' ' + (window.__omwBootFrag || '')).indexOf('mwdata=1')`), -1, 'the page rebooted onto the hosted data without ownership');

    // ---------------------------------------------------------------- PART 2: what the server kept.
    // d. not an owner.
    const afterWizard = await api('GET', '/locker/needed');
    assert.equal(afterWizard.body.owned, false, 'two of three ESMs made the account an owner');
    const manifest = () => fetch(`${base}/mwdata-manifest.json`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.status);
    assert.equal(await manifest(), 404, 'the hosted manifest is served to an account that has not proven ownership');
    const verified = (await api('GET', '/locker/files')).body.files.filter((f) => f.verified).map((f) => f.name).sort();
    assert.deepEqual(verified, ['Bloodmoon.esm', 'Tribunal.esm'], `the server verified ${JSON.stringify(verified)} from the wizard's pick`);

    // e. the genuine file claimed (its size AND its hash), other bytes sent. The PUT cap is a
    // maximum, so the shorter OTHER_RELEASE lands. The refusal must come from the server's own
    // read of the object: reason not-recognized, and the OT3-369 detail names the file and the
    // size the server MEASURED (OTHER_RELEASE.length), never the size the client claimed.
    const claim = { name: 'Morrowind.esm', size: GENUINE['Morrowind.esm'].length, sha256: sha(GENUINE['Morrowind.esm']) };
    assert.notEqual(claim.size, OTHER_RELEASE.length, 'test setup: the claimed and the sent sizes must differ');
    const lie = await api('POST', '/locker/authorize-upload', claim);
    assert.equal(lie.body.ok, true, `a claim of the genuine hash was not even authorized: ${JSON.stringify(lie.body)}`);
    const putLie = await fetch(lie.body.url, { method: 'PUT', body: OTHER_RELEASE });
    assert.ok(putLie.ok, `the PUT of the lying upload answered ${putLie.status}`);
    const lieDone = await api('POST', '/locker/uploaded', claim);
    ctx.log(`e. lying client: ${JSON.stringify(lieDone.body)}`);
    assert.equal(lieDone.body?.ok, false, `the server took the client's word for the hash: ${JSON.stringify(lieDone.body)}`);
    assert.equal(lieDone.body.reason, 'not-recognized', `the lying upload was refused for the wrong reason: ${JSON.stringify(lieDone.body)}`);
    assert.deepEqual(Object.keys(lieDone.body).sort(), ['detail', 'ok', 'reason'], `the refusal carries unexpected fields: ${JSON.stringify(lieDone.body)}`);
    assert.match(String(lieDone.body.detail), new RegExp(`^Morrowind\\.esm: yours is a ${OTHER_RELEASE.length}-byte copy`),
      `the refusal does not report the size the server read (${OTHER_RELEASE.length}) for Morrowind.esm: ${JSON.stringify(lieDone.body)}`);
    assert.ok(!String(lieDone.body.detail).includes(`${claim.size}-byte`), `the refusal echoes the CLAIMED size ${claim.size}: the server took the client's word: ${JSON.stringify(lieDone.body)}`);
    assert.ok(!String(lieDone.body.detail).includes(claim.sha256), 'the refusal leaks an accepted hash');
    assert.match(String(lieDone.body.detail), /accepts /, `the refusal does not say which release this server accepts (OT3-369): ${JSON.stringify(lieDone.body)}`);
    const keptLie = (await api('GET', '/locker/files')).body.files.filter((f) => f.name === 'Morrowind.esm');
    assert.deepEqual(keptLie, [], `the lying upload was recorded: ${JSON.stringify(keptLie)}`);
    assert.equal((await api('GET', '/locker/needed')).body.owned, false, 'a lying upload made the account an owner');

    // f. authorized, never sent.
    const real = { name: 'Morrowind.esm', size: GENUINE['Morrowind.esm'].length, sha256: sha(GENUINE['Morrowind.esm']) };
    const auth = await api('POST', '/locker/authorize-upload', real);
    assert.equal(auth.body.ok, true, `the genuine file was not authorized: ${JSON.stringify(auth.body)}`);
    const never = await api('POST', '/locker/uploaded', real);
    assert.equal(never.body.ok, false, `an upload that never happened was confirmed: ${JSON.stringify(never.body)}`);
    assert.equal((await api('GET', '/locker/needed')).body.owned, false, 'a cancelled upload made the account an owner');
    assert.equal(await manifest(), 404, 'the hosted manifest opened after a cancelled upload');

    // g. the genuine file.
    const auth2 = await api('POST', '/locker/authorize-upload', real);
    const put = await fetch(auth2.body.url, { method: 'PUT', body: GENUINE['Morrowind.esm'] });
    assert.ok(put.ok, `the PUT of the genuine file answered ${put.status}`);
    const done = await api('POST', '/locker/uploaded', real);
    assert.deepEqual(done.body, { ok: true }, `the genuine file was refused: ${JSON.stringify(done.body)}`);
    assert.equal((await api('GET', '/locker/needed')).body.owned, true, 'all three verified and the account is still not an owner');
    assert.equal(await manifest(), 200, 'an owner is still refused the hosted manifest');
    assert.deepEqual(page.jsErrors(), [], 'the wizard page threw');
    ctx.log('PASS: a missing expansion, a wrong version and a cancelled pick each said what happened and kept the gate closed; a lying and a cancelled upload were refused by the server; the genuine files opened it');
  } finally {
    host.stop();
  }
}
