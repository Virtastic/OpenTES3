// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s845: MAIL WITH ATTACHMENTS BETWEEN TWO CHARACTERS WHO ARE NEVER ONLINE TOGETHER (OT3-650,
// decision OT3-424). The ticket's acceptance: an item passes by letter with no duplication or
// loss across a server restart.
//   1. B logs in once (so its character exists), its mailbox arrives at join (the Mail tab's
//      mirror), and B logs out.
//   2. A, alone, is given a dagger and gold and sends B a letter carrying one dagger and 50 gold
//      (social:MailSend, the wire the Mail tab's Send button uses). A's pack loses exactly that;
//      the letter on disk (players.db table mail) holds it in escrow. A logs out.
//   3. The server is KILLED (a crash, not a stop) and comes back.
//   4. B, alone, finds the letter in its mailbox, opens Social > Mail and clicks "collect" on
//      the letter's card: B's pack gains exactly one dagger and 50 gold; the letter on disk is
//      empty. A second collect (the dupe attempt) is refused and gains nothing.
//   5. B relogs: the dagger and gold are still there exactly once (the server's copy).
// RETAIL DATA REQUIRED (the harness boot). [mail] is off by default; this scenario turns it on.
// WRITTEN WITHOUT A RUN (node --check only): needs an engine baked with this commit's client
// Lua (social.lua MP_MailBox, global.lua mail ops, player.lua MailSend) and the page's Mail tab.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { GOLD, STEP, countOf, countUntil, give, joinFresh, relogFresh } from './_journey.mjs';

export const bootTimeoutMs = 420_000;
export const serverRules = '\n[mail]\nenabled = true\n';
// The WEAP record id (Morrowind.esm), with its space: 'iron_dagger' is only the mesh's name
// (w\W_iron_dagger.nif), and give: refused it as an unknown ID on the first run (d28601ee,
// opentes3-work/diag/s845.md). Every other scenario says 'iron dagger'.
const ITEM = 'iron dagger';
const nameOf = async (c) => String(await c.eval('window.__omwSelfName || ""'));
const mailOf = async (c) => JSON.parse(await c.eval('window.omw.state.mail || "{}"'));
const resultOf = async (c) => JSON.parse(await c.eval('window.omw.state.mailResult || "{}"'));
/** Waits for a MailResult newer than `seq` for `op`; returns it. */
async function resultAfter(c, op, seq, what) {
  await c.waitFor(`(function(){ var r = JSON.parse(window.omw.state.mailResult || '{}'); return r.op === ${JSON.stringify(op)} && Number(r.seq || 0) > ${Number(seq)}; })()`,
    STEP, what);
  return resultOf(c);
}
async function letterRow(ctx, toName) {
  const { DatabaseSync } = await import('node:sqlite');
  const { join } = await import('node:path');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'), { readOnly: true });
  try { return db.prepare('SELECT id, escrow, from_name FROM mail WHERE to_name = ? ORDER BY id DESC LIMIT 1').get(toName) ?? null; }
  finally { db.close(); }
}

const PLACEHOLDERS = new Set(['adventurer', 'new character']); // the slot labels before a name (accounts.ts PLACEHOLDER_NAMES)
async function characterNameOf(ctx, account) {
  assert.ok(account, 'B has no account name (__omwSelfName)');
  const { DatabaseSync } = await import('node:sqlite');
  const { join } = await import('node:path');
  let names = [];
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    const db = new DatabaseSync(join(ctx.serverDataDir, 'accounts.db'), { readOnly: true });
    try {
      names = db.prepare("SELECT json_extract(c.value, '$.name') AS n FROM accounts, json_each(accounts.doc, '$.characters') c WHERE accounts.key = lower(?)")
        .all(account).map((r) => String(r.n ?? ''));
    } finally { db.close(); }
    const real = names.find((n) => n && !PLACEHOLDERS.has(n.toLowerCase()));
    if (real) return real;
  }
  throw new Error(`B's character (account ${account}) still has no real name in accounts.db after ${STEP / 1000} s: ${JSON.stringify(names)}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }

  // --- 1. B exists, then leaves.
  let b = await ctx.launchClient('mail-b', '', BOOT);
  await b.waitFor('window.omw.state.journalSynced === "true"', STEP, 'B: JournalSync consumed');
  // OT3-650: a letter is addressed to a CHARACTER (mail.ts -> accounts.characterByName), not to the
  // account the page knows (window.__omwSelfName is the mpuser): cd895b59 refused it no_such_player
  // both tries. B's character name is read from the server's accounts.db by B's account, once the
  // slot no longer carries a placeholder (chargen, or the session name a refused one is swapped for).
  const bName = await characterNameOf(ctx, await nameOf(b));
  await b.waitFor('!!window.omw.state.mail', STEP, 'B: the mailbox arrived at join ([mail] enabled: the Mail tab mirror)');
  b.close();
  await ctx.sleep(3_000);

  // --- 2. A alone sends the letter.
  const a = await ctx.launchClient('mail-a', '', BOOT);
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: JournalSync consumed');
  await give(ctx, a, ITEM, 1);
  await give(ctx, a, GOLD, 1, 'give:gold_100');
  await a.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP,
    'the server acknowledged the dagger and gold given to A (the letter is checked against its copy of the pack)');
  const dagA = await countOf(a, ITEM), goldA = await countOf(a, GOLD);
  const seqA = Number((await resultOf(a)).seq || 0);
  await a.cmd(`social:MailSend:${bName}:${JSON.stringify({ subject: 's845', body: 'for you', items: [{ id: ITEM, n: 1 }], gold: 50 })}`);
  const sent = await resultAfter(a, 'Send', seqA, 'A: the server answered the letter (MailResult Send)');
  assert.equal(sent.ok, true, `A's letter was refused: ${JSON.stringify(sent)}`);
  assert.equal(await countUntil(ctx, a, ITEM, (n) => n === dagA - 1), dagA - 1, "the dagger did not leave A's pack");
  assert.equal(await countUntil(ctx, a, GOLD, (n) => n === goldA - 50), goldA - 50, "50 gold did not leave A's pack");
  const row = await letterRow(ctx, bName);
  assert.ok(row && row.escrow, `no letter holding the attachments on disk for ${bName}: ${JSON.stringify(row)}`);
  const escrow = JSON.parse(row.escrow);
  assert.deepEqual(escrow.items.map((i) => `${i.id}:${i.n}`).sort(), [`${GOLD}:50`, `${ITEM}:1`], `the escrow holds ${row.escrow}`);
  const mailId = Number(row.id);
  a.close();
  await ctx.sleep(3_000);

  // --- 3. A crash between the send and the collect.
  await ctx.serverRestart({ crash: true });
  ctx.log('  server killed and restarted');

  // --- 4. B alone collects through the Mail tab.
  b = await joinFresh(ctx, 'mail-b', BOOT);
  await b.waitFor(`(JSON.parse(window.omw.state.mail || '{}').mails || []).some(function(m){ return Number(m.id) === ${mailId}; })`, STEP,
    "B: the letter is in B's mailbox after the crash");
  const letter = (await mailOf(b)).mails.find((m) => Number(m.id) === mailId);
  assert.equal(Number((await mailOf(b)).unseen) >= 1, true, 'the letter is unread');
  assert.equal(letter.body, 'for you');
  const dagB = await countOf(b, ITEM), goldB = await countOf(b, GOLD);
  await b.eval("window.omw.send('openui:social')");
  await b.waitFor("document.getElementById('omw-social').classList.contains('show')", STEP, 'B: the social panel opened');
  await b.eval(`(function(){ var t = document.querySelector('#omw-social [data-t="mail"]'); if (t) t.click(); return !!t; })()`);
  await b.waitFor(`document.querySelector('#omw-social [data-mail="${mailId}"]') !== null`, STEP, 'B: the Mail tab shows the letter as a card');
  const seqB = Number((await resultOf(b)).seq || 0);
  const clicked = await b.eval(`(function(){ var c = document.querySelector('#omw-social [data-mail="${mailId}"]'); if (!c) return 'no card';
    var bs = c.querySelectorAll('button'); for (var i = 0; i < bs.length; i++) if (bs[i].textContent === 'collect') { bs[i].click(); return 'clicked'; } return 'no button'; })()`);
  assert.equal(clicked, 'clicked', `the letter card has no collect button (${clicked}; buttons: ${await b.eval(`JSON.stringify(Array.from(document.querySelectorAll('#omw-social [data-mail="${mailId}"] button')).map(function(x){ return x.textContent; }))`)})`);
  const got = await resultAfter(b, 'Collect', seqB, 'B: the server answered the collect');
  assert.equal(got.ok, true, `the collect was refused: ${JSON.stringify(got)}`);
  assert.equal(await countUntil(ctx, b, ITEM, (n) => n === dagB + 1), dagB + 1, 'B did not gain exactly one dagger');
  assert.equal(await countUntil(ctx, b, GOLD, (n) => n === goldB + 50), goldB + 50, 'B did not gain exactly 50 gold');
  assert.equal((await letterRow(ctx, bName))?.escrow ?? null, null, 'the letter on disk still holds items after the collect');

  // The dupe attempt: the same collect again.
  const seqB2 = Number((await resultOf(b)).seq || 0);
  await b.cmd(`social:MailCollect:${mailId}`);
  const again = await resultAfter(b, 'Collect', seqB2, 'B: the server answered the second collect');
  assert.equal(again.ok, false, `a second collect was granted: ${JSON.stringify(again)}`);
  await ctx.sleep(3_000);
  assert.equal(await countOf(b, ITEM), dagB + 1, 'the second collect added a dagger');
  assert.equal(await countOf(b, GOLD), goldB + 50, 'the second collect added gold');

  // --- 5. Relog: the server's copy has them once.
  await b.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, "B's outbox drained before the relog");
  b = await relogFresh(ctx, b, 'mail-b', BOOT);
  assert.equal(await countUntil(ctx, b, ITEM, (n) => n === dagB + 1), dagB + 1, 'after the relog B does not hold exactly one more dagger');
  assert.equal(await countUntil(ctx, b, GOLD, (n) => n === goldB + 50), goldB + 50, 'after the relog B does not hold exactly 50 more gold');
  ctx.log(`ok: ${ITEM} and 50 gold went from A to ${bName} by letter across a crash, once`);
  b.close();
}
