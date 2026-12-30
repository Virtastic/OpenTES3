// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The front door (/): SSO sign-in, then the ticket goes to /join. v2 is one multiplayer world
// (CL4): no single-player branch, no password form, and one SSO error map for both pages.
//
// Static assertions because play.js is browser code with no module boundary to import: it
// runs inside an async IIFE against a live DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const play = readFileSync(join(process.cwd(), 'web', 'play.js'), 'utf8');

test('one mode: no single-player branch, no password form', () => {
  srcNoMatch(play, /singlePlayer|deploymentMode|cloud=1|pwForm|\/auth\/password/);
  // play/ is not part of the server image (the tier2 build runs this suite), so the launcher half
  // only runs where the checkout is whole.
  const launcherPath = join(process.cwd(), '..', 'play', 'launcher.html');
  if (existsSync(launcherPath)) {
    const launcher = readFileSync(launcherPath, 'utf8');
    srcNoMatch(launcher, /registration_disabled/, 'the error map lives in play.js only');
    // OT3-293: "/" is the chooser now; the sign-in page (and its error map) is /play.
    assert.ok(launcher.includes("location.replace('/play' + h);\n     return;"), '/join forwards its errors to the sign-in page, with what stands behind the code');
  }
  for (const c of ['email_unverified', 'signup_limited']) assert.ok(play.includes(c + ": '"), c);
});

test('multiplayer hands the ticket to the launcher, never dials /ws itself', () => {
  // Backlog 171: a multiplayer front door is a GATEWAY whose socket accepts only /w/<id>, so
  // booting #mp=wss://host/ws was a 502 forever. The launcher is what picks the world; it
  // reads the same #mpticket fragment an SSO round trip returns with.
  // Through /join: the launcher's multiplayer steps in door mode, never its demo chooser.
  srcMatch(play, /'\/join'\s*\+\s*`#mpticket=\$\{encodeURIComponent\(res\.ticket\)\}`/);
  srcNoMatch(play, /[#&]mp=\$\{/, 'nothing on this page may dial the gateway socket');
});

// --- the credential must not be left in the address bar ------------------------------------
//
// The fragment is the right way to CARRY a token: it is never sent to the server, never
// logged, never in a Referer. None of that argues for leaving it on screen afterwards. The
// multiplayer branch has always erased it; the cloud-locker boot never reached that code,
// because the scrub is gated on an mpticket and this door has no mp= at all. A 24h bearer for
// every /locker/* route — erase included — stayed in the address bar, in history, and in
// whatever profile sync copies history to.

// The player app lives outside the server package and is NOT copied into the server image, so
// in the container test gate there is nothing to read. Skipping is the honest answer there:
// these assert facts about the client, and the client is not part of that build. They still run
// in a checkout, which is where the file is edited.
const indexPath = join(process.cwd(), '..', 'play', 'index.html');
const index = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
const clientOpts = index === ''
  ? { skip: 'play/index.html is not part of the server image' }
  : {};

test('one online data path: the locker gate, then /mwdata (?nomw for tests)', clientOpts, () => {
  // CL5: no cloud door, no locker download, no backup toolbar, no folder saves. OT3-293 brings
  // back ONE single-player source, the player's own folder (?src=local), which never runs in
  // multiplayer (chooser.test.ts pins that).
  srcNoMatch(index, /cloud=1|setupFolderSaves|savetools|uploadMediaPack|\/locker\/download|__FORCE_NOMW/);
  srcNoMatch(index, /'launcher\.html/, 'launcher.html is /join now');
  assert.ok(index.includes("hf.push('mplocker=' + encodeURIComponent(TOKEN), 'mwdata=1');"), 'the gate reboots onto /mwdata');
});

test('the multiplayer scrub is still in place', clientOpts, () => {
  srcMatch(index, /window\.__omwBootFrag = String\(location\.hash \|\| ''\)\.replace\(\/\^#\/, ''\);/);
});

// --- the boot path (backlog 405/406/409/410) --------------------------------------------------

test('the F5 fragment keeps mpnew until chargen is done, then drops it', clientOpts, () => {
  // 405: stripping mpnew at stash time turned an F5 mid-creation into a --skip-menu boot whose
  // frame-1 chargenstate -1 was accepted as ChargenComplete -- a template forever.
  const stash = /sessionStorage\.setItem\('opentes3:bootfrag', window\.__omwBootFrag\.split\('&'\)\r?\n\s*\.filter\(function\(kv\)\{ return !\/\^\(([a-z|]+)\)=\/\.test\(kv\); \}\)/.exec(index);
  assert.ok(stash, 'the bootfrag stash filter moved');
  const dropped = String(stash[1]).split('|');
  assert.ok(!dropped.includes('mpnew'), 'mpnew must survive into the stash');
  assert.ok(dropped.includes('mpticket'), 'the ticket must not');
  srcMatch(index, /__omwCreationRecorded\(m\)\)\{[\s\S]{0,500}?filter\(function\(kv\)\{ return !\/\^mpnew=\/\.test\(kv\); \}\)/,
    'a finished creation must strip mpnew from the stash');
});

test('chargenDone drops mpnew from the address bar too: the ownership reboot leaves it there (OT3-688)', clientOpts, () => {
  // A new player's page is the one the ESM ownership gate rebooted with replaceState(.. + '#' + hf):
  // no ticket in that fragment, so nothing scrubs it, and it carries mpnew=1. The boot arguments
  // read mpnew from the LIVE fragment, so dropping it from sessionStorage alone left F5 after
  // creation booting --skip-menu --new-game on a finished character.
  srcMatch(index, /hf\.push\('mplocker=' \+ encodeURIComponent\(TOKEN\), 'mwdata=1'\);[\s\S]{0,400}?history\.replaceState\(null, '', location\.pathname \+ location\.search \+ '#' \+ hf\);\s*location\.reload\(\);/,
    'the ownership reboot no longer leaves its fragment in the address bar: this guard may be moot');
  srcMatch(index, /if \(\/\[#&\]mpnew=1\/\.test\(location\.hash \|\| ''\)\) \{[\s\S]{0,200}?window\.__omwNewGame = true;\s*return \['--skip-menu', '--new-game'\];\s*\}/,
    'the boot arguments no longer read mpnew from location.hash');
  const m = /OT3-688 MPNEW-HASH: BEGIN([\s\S]*?)OT3-688 MPNEW-HASH: END/.exec(index);
  assert.ok(m, 'one delimited block');
  const win: { __omwDropMpnewFromHash?: (loc: object, hist: object) => boolean } = {};
  vm.runInNewContext(m![1]!, { window: win });
  const drop = win.__omwDropMpnewFromHash!;
  const run = (hash: string, search = '') => {
    const calls: string[] = [];
    const changed = drop({ hash, search, pathname: '/index.html' }, { replaceState: (_s: unknown, _t: string, url: string) => { calls.push(url); } });
    return { changed, calls };
  };
  // The page after the ownership reboot, creation finished.
  const after = run('#mphome=ws%3A%2F%2Fh%2Fw%2Fv&mp=ws%3A%2F%2Fh%2Fw%2Fv&mpchar=c1&mpcharname=Nels&mpnew=1&mplocker=L&mwdata=1');
  assert.equal(after.changed, true);
  assert.deepEqual(after.calls, ['/index.html#mphome=ws%3A%2F%2Fh%2Fw%2Fv&mp=ws%3A%2F%2Fh%2Fw%2Fv&mpchar=c1&mpcharname=Nels&mplocker=L&mwdata=1']);
  srcNoMatch(after.calls[0]!, /[#&]mpnew=1/, 'what the next boot tests for --new-game');
  // Wherever it sits, and the query is kept.
  assert.deepEqual(run('#mpnew=1&mp=x', '?novid').calls, ['/index.html?novid#mp=x']);
  assert.deepEqual(run('#mp=x&mpnew=1').calls, ['/index.html#mp=x']);
  // Nothing to drop: the address bar is not touched (a scrubbed fragment, a returning character,
  // a key that only looks like it).
  for (const h of ['', '#', '#mp=x&mpchar=c1&mwdata=1', '#mp=x&xmpnew=1']) {
    const r = run(h);
    assert.equal(r.changed, false, h);
    assert.equal(r.calls.length, 0, h);
  }
  // Called where creation ends, after the stash is cleaned, and only then (finding 553: once).
  srcMatch(index, /if \(!recorded && window\.__omwCreationRecorded\(m\)\)\{\s*recorded = true;[\s\S]{0,200}?try \{\s*var bf = sessionStorage\.getItem\('opentes3:bootfrag'\);[\s\S]{0,300}?\} catch \(e\) \{\}\s*(?:\/\/[^\n]*\n\s*)*try \{ window\.__omwDropMpnewFromHash\(location, history\); \} catch \(e\) \{\}/);
});

test('a creation finished while the link is down is still a creation for the next boot (finding 553)', clientOpts, () => {
  // The opening runs on the player's own engine, so it can end with no connection. The page took
  // the engine's word (chargenDone) and dropped mpnew: a reload, or the rescue reboot, then booted
  // a finished-looking engine for an id the server had never seen finish, and what it stored as the
  // character was the engine's blank template, for good.
  const m = /OT3-688 MPNEW-HASH: BEGIN([\s\S]*?)OT3-688 MPNEW-HASH: END/.exec(index);
  const win: { __omwCreationRecorded?: (m: object) => boolean } = {};
  vm.runInNewContext(m![1]!, { window: win });
  const recorded = win.__omwCreationRecorded!;
  assert.equal(recorded({}), false);
  assert.equal(recorded({ chargenDone: '1' }), false, 'the engine only: the server has not been told');
  assert.equal(recorded({ chargenDone: '1', chargenReported: '1' }), true);
  const g = readFileSync(join(process.cwd(), '..', 'openmw', 'files', 'data', 'scripts', 'mp', 'global.lua'), 'utf8');
  srcMatch(g, /if chargenDone and not chargenReported and net\.state == 'Joined' then\s*mp\.sendEvent\('ChargenComplete', \{\}\)\s*mp\.set\('chargenReported', '1'\)/, 'said when it is sent on a joined session');
});

test('a rescue reboot mid-creation keeps mpnew, a character switch still drops it', clientOpts, () => {
  // The SSO auth rescue reboots into the SAME world through rebootIntoWorld. It used to drop
  // mpnew unconditionally, so a world restart during chargen booted the page without it: the
  // opening was skipped and the server stored a character with no race, class or sign.
  const fn = /async function rebootIntoWorld\(wsUrl\)\{[\s\S]*?\r?\n  \}/.exec(index);
  assert.ok(fn, 'rebootIntoWorld not found');
  srcMatch(fn[0], /var stillCreating = !swChar && !window\.__omwCreationRecorded\(window\.omw\.state\);/);
  srcMatch(fn[0], /if \(k === 'mpnew'\) return stillCreating;/);
  srcNoMatch(fn[0], /k !== 'mpnew'/, 'an unconditional mpnew drop is the bug');
});

test('an F5 into a deleted character goes to the character screen, not a dead world', clientOpts, () => {
  // A tab left open on a character deleted elsewhere restored its fragment on reload and
  // dialled that character's discarded world forever (404 each time).
  const block = /var mchS = [\s\S]*?location\.replace\('\/join#characters'\);/.exec(index);
  assert.ok(block, 'no stale-character check on the restored fragment');
  srcMatch(block[0], /fetch\('\/auth\/characters'/);
  srcMatch(block[0], /!\/\(\^\|&\)mpnew=\/\.test\(savedFrag\)/, 'a character in creation must be exempt');
  srcMatch(block[0], /sessionStorage\.removeItem\('opentes3:bootfrag'\)/);
});

test('the launcher no longer emits mpstart and index.html no longer boots with --start', clientOpts, () => {
  // 406: an unknown --start cell dies in the engine's own "Failed to start new game" box, so the
  // reboot-once retry in fatalOverlay was unreachable; __omwAwaitRestore holds the screen instead.
  const launcher = readFileSync(join(process.cwd(), '..', 'play', 'launcher.html'), 'utf8');
  srcNoMatch(launcher, /['&]mpstart=/);
  srcNoMatch(index, /\[#&\]mpstart=/, 'index.html must not read mpstart from the fragment');
  srcNoMatch(index, /omw-mpstart-retried/);
});

test('a failed openmw.data download and a failed syncfs both say so', clientOpts, () => {
  // 409: emscripten's loadPackage rejects with the package path and nothing else fires.
  // OT3-1072: the free demo's own package (openmw-demo.data) fails the same way and is named.
  // Finding 422: a dropped one reloads once first (clientpageerrors.test.ts runs both).
  srcMatch(index, /if \(\/openmw\(-demo\)\?\\\.data\/\.test\(__rj\)\) \{\r?\n\s*fatalOverlay\('Could not download the game'/);
  srcMatch(index, /\.test\(__rj\) \? 'The free demo' : 'Part of the game'/);
  // 410: FS.syncfs reports failure through its callback's err, which was ignored.
  // OT3-999 counts the flush first (__omwSyncStats); the err report must still be in the callback's opening lines.
  srcMatch(index, /FS\.syncfs\(false, function\(err\)\{(?:\r?\n[^\n]*){0,3}?\r?\n\s*if \(err\) append\(/);
});

// --- the browser loading the operator's mods ---------------------------------------------------
//
// OpenMW is unforgiving here in a way that is worth stating: registerArchives() THROWS on a
// fallback-archive= it cannot resolve, and content loading aborts on a missing content=. Either
// one reaches the player as a black screen with no message. So every name the client emits has
// to be a name it watched itself mount.

test('mods come from the server list, not from guessing at file names', clientOpts, () => {
  // buildLoadOrder only ever sees the TOP level of /mwdata, so a mod in its own folder would
  // mount and contribute nothing at all. The server knows which plugin belongs to which mod.
  srcMatch(index, /async function mountServerMods\(\)/);
  srcMatch(index, /omwFileFetch\('mwdata-mods\.json'\)/);
});

test('a mod whose plugin did not arrive is dropped whole, not half-loaded', clientOpts, () => {
  const fn = /async function mountServerMods\(\)\{[\s\S]*?\n       \}/.exec(index);
  assert.ok(fn, 'mountServerMods not found');
  srcMatch(fn[0], /did not arrive/);
  // The drop must happen BEFORE anything is pushed into the emitted lists.
  assert.ok(fn[0].indexOf('continue;') < fn[0].indexOf('out.dirs.push(root)'));
});

test('no mods, or an unreadable list, is an ordinary answer', clientOpts, () => {
  // 404 means this server has no mods. It must never be a reason to refuse the game.
  const fn = /async function mountServerMods\(\)\{[\s\S]*?\n       \}/.exec(index)!;
  srcMatch(fn[0], /if \(!r\.ok\) return out;/);
  srcMatch(fn[0], /catch \(e\) \{ return out; \}/);
});

test('two mods shipping one archive name are renamed apart on mount', clientOpts, () => {
  // Collections::getPath resolves a bare archive name with rbegin, so the last data= dir wins
  // and one of them would silently vanish. We own the filesystem path, and only openmw.cfg
  // refers to a BSA by name, so renaming on the way in costs nothing and removes the ambiguity.
  const fn = /async function mountServerMods\(\)\{[\s\S]*?\n       \}/.exec(index)!;
  srcMatch(fn[0], /claimed\[/);
  srcMatch(fn[0], /mod\.slug \+ '-' \+ base/);
});

test('mod data= lines come after the asset pack so a mod wins', clientOpts, () => {
  // The pack is a general-purpose optimisation; a mod the operator installed on purpose
  // should beat it. It used to be last among archives outright.
  const i = index.indexOf("if (window.__assetPack) cfg.push('data=/mods'");
  const j = index.indexOf("mods.dirs.forEach");
  assert.ok(i > 0 && j > i, 'mod dirs must be emitted after the asset pack');
});

test('a renamed archive is still emitted, under its new name', clientOpts, () => {
  // The rename existed to stop two mods' identically-named .bsa files collapsing into one.
  // `mounted` was keyed by the name we KEPT while archives were looked up by the name the
  // server declared, so the renamed one missed and was dropped — the exact outcome the rename
  // was there to prevent, and invisible because the first mod's archive still worked.
  const fn = /async function mountServerMods\(\)\{[\s\S]*?\n       \}/.exec(index)!;
  srcMatch(fn[0], /mounted\[f\.p\.toLowerCase\(\)\] = keep;/,
    'the lookup key must be what the server declared, not what we renamed it to');
});

// --- game data must not be re-downloaded every boot --------------------------------------------
//
// StreamFS chunks lived only in an in-memory LRU, so every session re-fetched every byte the
// engine touched (~300MB on a Balmora boot). Chunks now persist in the Cache API, keyed by the
// ORIGINAL mount URL and file size — stable across presigned-URL renewals, invalidated when a
// file is replaced with one of a different size.

const sfsPath = join(process.cwd(), '..', 'play', 'streamfs.js');
const sfs = existsSync(sfsPath) ? readFileSync(sfsPath, 'utf8') : '';
const sfsOpts = sfs === '' ? { skip: 'play/streamfs.js is not part of the server image' } : {};

test('fetched chunks persist in the Cache API', sfsOpts, () => {
  assert.ok(sfs.includes("caches.open('mwdata-chunks-v1')"), 'no persistent chunk cache');
  // Read back through cacheMatch, which has a deadline: a stalled Cache API must not hang the
  // read (prod 2026-10-19; behaviour pinned in wasm-build/streamfs-retry.test.mjs).
  assert.ok(sfs.includes('Promise.resolve().then(() => cacheRead(ckey))'), 'chunks are written but never read back');
  assert.ok(sfs.includes("const store = () => caches.open('mwdata-chunks-v1');"), 'cacheRead must read the chunk store');
});

test('the persistent key survives presigned-URL renewal and rejects expiring URLs', sfsOpts, () => {
  // Keyed by pathname+size, not the full URL: a locker URL is re-signed hourly and would never
  // hit twice, so query-carrying and cross-origin URLs must opt out entirely -- except a bare
  // ?v= version tag, which is how index.html mounts the hosted base game (behaviour pinned in
  // wasm-build/streamfs-retry.test.mjs).
  assert.ok(sfs.includes("u.origin === location.origin && (!u.search || /^\\?v=[\\w.-]+$/.test(u.search))"), 'presigned URLs must not persist');
  // Backlog 306: the mod manifest's mtime joins the key when given, so a re-installed file of
  // the same size does not serve the old chunks; retail (no mtime passed) keys as before.
  assert.ok(sfs.includes("u.pathname + u.search + '@' + size + (mtime ? '@' + mtime : '') + '@' + CHUNK"),
    'the key must be pathname, size, optional mtime, and chunk granularity');
  assert.ok(index.includes("StreamFS.mount(dest, 'mwdata/mods/' + mod.slug + '/' + f.p, f.s, f.m)"),
    'mod mounts pass the manifest mtime through');
});

// Backlog 300: a top-level .omwaddon/.omwgame/.omwscripts loaded on the peer (gamedata.ts
// CONTENT_EXT) and not in the browser, so every client was refused BAD_CONTENT.
test('buildLoadOrder accepts every content extension the peer does', clientOpts, () => {
  const fn = /function buildLoadOrder\(rootFiles\)\{[\s\S]*?\n       \}/.exec(index);
  assert.ok(fn, 'buildLoadOrder not found');
  srcMatch(fn[0], /\/\\\.\(esp\|omwaddon\|omwgame\|omwscripts\)\$\//);
  srcMatch(fn[0], /\/\\\.esm\$\/\.test\(lower\)\) modEsm/);
});

// Backlog 299: net.lua puts any page-supplied sha256 on the manifest entry. CL5: every v2
// client boots the server's own /mwdata copy and reports none (manifest.ts: served by the
// server's own data), so nothing in index.html sets OPENMW_MP_CONTENT_SHA256 any more.
test('net.lua still carries a page-supplied plugin sha256', clientOpts, () => {
  const lua = readFileSync(join(process.cwd(), '..', 'openmw', 'files', 'data', 'scripts', 'mp', 'net.lua'), 'utf8');
  assert.ok(lua.includes('sha256 = hashes[string.lower(name)]'), 'net.lua must put the hash on the manifest entry');
});

// Backlog 389: a sequential miss prefetches the next chunk of the same file in the worker.
test('streamfs prefetches the next chunk after a sequential miss', sfsOpts, () => {
  assert.ok(sfs.includes('if (m.next && m.pkey && !ahead)'), 'one outstanding prefetch, persistable URLs only');
  // Joined, not refetched (finding 667; streamfs-readahead.test.ts runs it), and what the read has left of its
  // time shrinks by the wait, so a stalled read-ahead cannot run it past the page's timeout (prod 2026-10-19).
  assert.ok(sfs.includes('(m.budget || BUDGET_MS) - (Date.now() - t0)'), 'the wait counts against the read\'s own time');
  assert.ok(sfs.includes('S.lastMiss.end === start'), 'sequential = this miss starts where the last one ended');
});

test('pages name their /admin/static assets by content hash (an edge cache cannot pin an old play.js)', async () => {
  const { versionAssetUrls, readWebFile } = await import('../src/net/admin/static');
  const html = versionAssetUrls(readFileSync(join(process.cwd(), 'web', 'play.html'), 'utf8'));
  const m = /src="\/admin\/static\/play\.js\?v=([0-9a-f]{12})"/.exec(html);
  assert.ok(m, 'play.js is referenced with ?v=<hash>');
  const { createHash } = await import('node:crypto');
  assert.equal(m[1], createHash('sha256').update(readWebFile('play.js')!.body).digest('hex').slice(0, 12));
  assert.equal(versionAssetUrls('<script src="/admin/static/nope.js"></script>'), '<script src="/admin/static/nope.js"></script>',
    'a missing file is left alone');
});

// OT3-700: the invite code is back (reversing OT3-40), on the themed sign-in page.
test('a refused invite says where to get one', () => {
  // The refusal note REPLACES the invite form's note (note() sets innerHTML), so the help link the
  // form showed vanished exactly when a player needed it (v1 prod 2026-10-19: 36 refusals).
  srcMatch(play, /note\(said \? esc\(said\) \+ \(code === 'invite_required' \? helpLink : ''\)/,
    'the invite_required refusal must carry the invite help link');
  assert.ok(play.indexOf('const helpLink') < play.indexOf("const err = /[#&]mperror="),
    'helpLink is defined before the refusal note uses it');
});

test('the invite link pre-fills the code, a typed one rides every provider link, and the field wears the theme', () => {
  srcMatch(play, /new URLSearchParams\(location\.search\)\.get\('invite'\)/, '/play?invite=CODE is read');
  srcMatch(play, /u\.searchParams\.set\('invite', code\)/, 'the code rides /auth/<provider>/start?invite=');
  srcMatch(play, /class="mw-input" id="inviteCode"/, 'the field is a theme input');
  srcMatch(play, /auth\.inviteRequired && \(!invited \|\| cameBack\)/, 'asked only on an invite-only server, and with a link only once a sign-in was refused (1251)');
  // A stale code is forgotten before the links are drawn (v1 s176).
  assert.ok(play.indexOf("sessionStorage.removeItem('opentes3:invite')") < play.indexOf('const carry'),
    'a refused code is dropped before the links are built');
});

// OT3-1011: "What you need" is the server's answer (/auth/providers hostedFiles + inviteRequired):
// the open beta says no invite and no upload; an invite-only server still says bring the invite.
function loadNeedPapers(): (a: unknown) => string {
  const m = /\n  function needPapers\(a\) \{[\s\S]*?\n  \}\n/.exec(play);
  assert.ok(m, 'play.js needPapers is missing');
  const ctx: { out?: (a: unknown) => string } = {};
  vm.runInNewContext(`${m[0]}; out = needPapers;`, ctx);
  return ctx.out!;
}

test('the front door says no invite and no upload on an open server, and bring your invite on an invite-only one', () => {
  const need = loadNeedPapers();
  const open = need({ allowRegistration: true, inviteRequired: false, hostedFiles: 'all' });
  srcMatch(open, /No invite code and no upload/);
  srcNoMatch(open, /Morrowind\.esm/);
  const invite = need({ allowRegistration: true, inviteRequired: true, hostedFiles: 'invited' });
  srcMatch(invite, /Your invite code/);
  srcMatch(invite, /Nothing to install or upload/);
  const inviteUpload = need({ allowRegistration: true, inviteRequired: true, hostedFiles: 'none' });
  srcMatch(inviteUpload, /Your invite code/);
  srcMatch(inviteUpload, /Morrowind\.esm, Tribunal\.esm and Bloodmoon\.esm/);
  const upload = need({ allowRegistration: true, inviteRequired: false, hostedFiles: 'none' });
  srcNoMatch(upload, /invite/i);
  srcMatch(upload, /Your own Morrowind/);
  srcMatch(need({ allowRegistration: true, inviteRequired: false, hostedFiles: 'invited' }), /invite link from this server skips/);
  srcMatch(need({ allowRegistration: false, inviteRequired: false, hostedFiles: 'all' }), /not taking new players/);
  // An older server that advertises no hostedFiles: never claims the files are free.
  srcMatch(need({ allowRegistration: true, inviteRequired: false }), /Your own Morrowind/);
  // Wired: the page fills the step from /auth/providers, and says it beside the buttons too.
  srcMatch(play, /papers\.innerHTML = needPapers\(auth\)/);
  srcMatch(play, /auth\.hostedFiles === 'all' && self\.isSecureContext/);
  const html = readFileSync(join(process.cwd(), 'web', 'play.html'), 'utf8');
  srcMatch(html, /<li id="needPapers">/);
  srcNoMatch(html, /Your invite code\.<\/b> Enter it/, 'the static page no longer assumes an invite');
  // The stated minimum age (DECISIONS-V2 OT3-425) is untouched by any of it.
  srcMatch(html, /You must be 13 or older to play\./);
});

test('the front door: sign-in buttons are never greyed, a lost state cookie retries once, Chromium only', () => {
  srcNoMatch(play, /aria-disabled|classList\.toggle\('off'/, 'returning players are never locked out of the buttons');
  srcMatch(play, /localStorage\.setItem\('opentes3:returning', '1'\)/, 'a sign-in that worked is remembered');
  srcMatch(play, /if \(code === 'state'\) \{[\s\S]*?opentes3:stateRetry[\s\S]*?location\.href = again/, 'state is retried');
  assert.ok(play.indexOf("if (code === 'state')") < play.indexOf('const said = {'), 'retried before it is said');
  srcMatch(play, /b\.brand === 'Chromium'/, 'the browser gate names the brand');
});

test('a boot that cannot get its memory yet retries, then says so', clientOpts, () => {
  // prod 2026-10-20: "WebAssembly.Memory(): could not allocate memory" right after the same
  // browser's previous game ended; the boot screen just sat there.
  assert.ok(index.includes('WebAssembly\.Memory\(\): could not allocate memory'), 'the allocation failure is recognised');
  assert.ok(index.includes("var MKEY = 'opentes3-mem-retries'"), 'retries are bounded per tab');
  assert.ok(index.includes("fatalOverlay('Not enough memory to start the game'"), 'past the retries it says what to do');
});

test('boot survives a cut download and an early resize, and preloads the most-missed files', clientOpts, () => {
  assert.ok(index.includes("var NKEY = 'opentes3-net-retry'"), 'a dropped download reloads once per tab');
  assert.ok(index.includes("fatalOverlay('The download was interrupted'"), 'then says so');
  srcMatch(index, /Module\._omw_set_resolution && Module\.__omwRunning !== undefined\)\)\{\s*window\.__omwResizePending = true/,
    'no resize reaches the engine before its first frame');
  assert.ok(index.includes("window.__omwResizePending = false; window.dispatchEvent(new Event('resize'))"), 'the held resize is replayed');
  assert.ok(index.includes('drcreak_opn|') && index.includes('menu_background\\.bik$/i'), 'the most-missed files are preloaded');
});

test('OT3-1058: a Discord invite help link reads "Need an invite code? Join our Discord", any other link "Get an invite code here."', () => {
  const i = play.indexOf('const helpLink');
  const block = play.slice(i, play.indexOf("const help = ", i));
  srcMatch(block, /discord\\.gg\|\(www\\.\)\?discord\(app\)\?\\.com/, 'Discord links are recognised');
  srcMatch(block, /Need an invite code\? <a href="\$\{esc\(auth\.inviteHelpUrl\)\}" rel="noopener">Join our Discord<\/a>/);
  srcMatch(block, /Get an invite code here\./, 'other https links keep the generic wording');
});
