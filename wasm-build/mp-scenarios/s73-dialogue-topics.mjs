// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s73: a dialogue topic one player learns stays THAT player's (OT3-51, rewritten).
//
// v1 relayed topics because the journal was shared. Since OT3-51 the journal, the globals and
// the topics are per character: TopicsLearned is persisted on the learner's own doc and never
// relayed (core/quests.ts topics()). So A learning a topic must NOT reach B -- and the TES3MP
// "infinite topic packet spam" loop this scenario used to guard against cannot start, because
// nothing crosses at all: A must never get its own topic back either.
//
// RETAIL, and the reason is worth writing down because the first version of this file asserted
// the opposite. "A topic is just a record id" is wrong: it is a RECORD. addTopic looks the id
// up in the ESM store and throws "topic record not found" if it is not there, and the Example
// Suite ships no Morrowind dialogue at all -- so on demo content the player never learns the
// topic and nothing downstream can possibly work. That is what this scenario found on its first
// run, by checking the LOCAL fact before blaming the network.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BOOT = { retail: true, joinTimeoutMs: 420_000 };



export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (a topic is a RECORD, and the example suite has none)');
    return;
  }
  const [a, b] = await Promise.all([
    ctx.launchClient('topic-a', '', BOOT),
    ctx.launchClient('topic-b', '', BOOT),
  ]);

  // What B has APPLIED from other players. This is the only outward signal the receiving half
  // of topic sync has: addTopic leaves nothing a script can read back, which is why this
  // feature went unproven for so long and why s73 skipped behind a wrong explanation.
  const appliedOn = async (c) =>
    JSON.parse(await c.eval("window.omw.state.topicsApplied||'[]'"));

  const beforeB = await appliedOn(b);
  ctx.log(`  B has applied ${beforeB.length} remote topics so far`);

  // A REAL topic record from Morrowind.esm (the file holds 1698; these were verified by parsing
  // it directly rather than guessed). The id has to be real because the RECEIVER calls addTopic,
  // which throws on an unknown record -- so a made-up id would test nothing on B's side.
  const TOPIC = 'little advice';

  // 'learntopic:', not 'topic:'. The latter calls addTopic, which is invisible to the collection
  // quests.lua diffs, so nothing would ever be broadcast. This marks it locally learned for the
  // diff and lets the real path run: diff -> TopicsLearned -> stored on A's doc, never relayed.
  await a.eval(`window.omw.send('learntopic:${TOPIC}')`);
  ctx.log(`  A learned ${TOPIC}`);

  // Long enough for a relay round trip to have happened if one were going to.
  await ctx.sleep(10_000);
  const afterB = await appliedOn(b);
  assert.ok(!afterB.includes(TOPIC), `B applied ${TOPIC} from A -- topics are per character (OT3-51) and must not be relayed`);
  const appliedOnA = await appliedOn(a);
  assert.ok(!appliedOnA.includes(TOPIC),
    `A applied its OWN topic back -- something echoed it: ${JSON.stringify(appliedOnA)}`);
  ctx.log('  ok: the topic stayed with A; nothing crossed or bounced back');
}
