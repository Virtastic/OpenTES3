// OT3-3577: after a rollback the older server refuses a word in [fx] off that it does not know, and does not start. docs/OPS-RECOVERY.md
// lists those words; the list was once eight words short. Here it is held against config.ts: a new word of [fx] off has to go in there.
// [fx] on is another matter: the live release does not read that key, so a word only for it (applecap, cardtier) stops nothing and stays out.
// When January is the live release: LIVE becomes that release's FX_EFFECTS, and the paragraph names what came after it.
//
// Run: npx tsx --test test/fxrollbackwords.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FX_ASKED, FX_EFFECTS } from '../src/config';

const DOC = fileURLToPath(new URL('../../docs/OPS-RECOVERY.md', import.meta.url));
const skip = existsSync(DOC) ? false : 'docs/ is not here (the server image)'; // read inside the tests only: the image is built without docs/

/** FX_EFFECTS of the live release, 40fbfa0f6 (git show 40fbfa0f6:server/src/config.ts). */
const LIVE = `ssao godrays volfog hdr adapt filmic caustics foam uwcolor pbr gennormals bloom vd24k grass
  startbytes exact wgappear wgfadehold wgkeep wgshipped
  lampamb lampshadow roomshape lavalight peoplecap moonlight suncap lampcolour daycolour contact smaa distland seastate shore ghosts
  stars grasstint wind grain relief ownstage todease blizzard mirror farlamps farhills plume watercut rainlite lowfog animblend idlegestures`.split(/\s+/);

/** The paragraph about [fx] off: its words, and the whole of it. */
function paragraph(doc: string): { words: string[]; text: string } {
  const text = /^\*\*A word in `\[fx\] off` that only January knows[^]*?(?=\n\s*\n)/m.exec(doc)?.[0] ?? '';
  const list = /New since Christmas:([^.]*)\./.exec(text)?.[1] ?? '';
  return { words: [...list.matchAll(/`(\w+)`/g)].map((m) => m[1]!), text };
}

/** What is wrong with a list of words, against what config.ts takes in [fx] off. */
function faults(words: string[], off: readonly string[]): string[] {
  return [
    ...off.filter((w) => !LIVE.includes(w) && !words.includes(w)).map((w) => `missing: ${w}`),
    ...words.filter((w) => !off.includes(w)).map((w) => `config.ts does not take it in [fx] off: ${w}`),
    ...words.filter((w) => LIVE.includes(w)).map((w) => `the live release knows it: ${w}`),
    ...words.filter((w, i) => words.indexOf(w) !== i).map((w) => `twice: ${w}`),
  ];
}

test('docs/OPS-RECOVERY.md names every word of [fx] off that stops the older server, and no other', { skip }, () => {
  const { words } = paragraph(readFileSync(DOC, 'utf8'));
  assert.ok(words.length, 'the paragraph "A word in `[fx] off` that only January knows ... New since Christmas: ..." is there');
  assert.deepEqual(faults(words, FX_EFFECTS), []);
});

test('it says that [fx] on is not read by the older server, which is why the words only for that key are not in the list', { skip }, () => {
  const { text, words } = paragraph(readFileSync(DOC, 'utf8'));
  assert.match(text.replace(/\s+/g, ' '), /`\[fx\] on` and the other new keys are not read by the older server/);
  const onlyOn = FX_ASKED.filter((w) => !(FX_EFFECTS as readonly string[]).includes(w));
  assert.deepEqual(words.filter((w) => (onlyOn as string[]).includes(w)), []);
});

test('the check itself sees a missing word, a wrong one, a live one and a double one', () => {
  const off = [...LIVE, 'newlook', 'second'];
  const doc = (list: string) => `x\n\n**A word in \`[fx] off\` that only January knows stops the older server:** it does not start. New since Christmas:\n${list}. More \`config.toml\`.\n\ny \`second\`\n`;
  const of = (list: string) => faults(paragraph(doc(list)).words, off);
  assert.deepEqual(of('`newlook`,\n`second`'), []);
  assert.deepEqual(of('`newlook`'), ['missing: second'], 'a word further down in the document does not count');
  assert.deepEqual(of('`newlook`, `second`, `applecap`'), ['config.ts does not take it in [fx] off: applecap']);
  assert.deepEqual(of('`newlook`, `second`, `ssao`'), ['the live release knows it: ssao']);
  assert.deepEqual(of('`newlook`, `second`, `second`'), ['twice: second']);
});
