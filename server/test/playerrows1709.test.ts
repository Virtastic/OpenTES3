// Finding 1709: the Players tab is the only way to trade with, challenge, mute, block or report somebody,
// and it showed the first 100 who had joined. Finding 1710: the list was drawn anew at every coming and going and
// moved under the pointer, so Block, Duel or Trade took the next person. The page's own functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const PAGE = new URL('../../play/index.html', import.meta.url);
const html = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';
const skip = html ? false : 'play/ not present (server-only image build)';
type P = { id: number; name: string };
type E = { key: string; p: P; here: boolean };
type Hand = { down(n: number): void; up(): void; held(n: number): boolean; changing(b: [string, number, number, number, number][], n: number): void; fresh(): void; refuses(x: number, y: number, key: string, n: number): boolean };
interface Fns { rows(held: E[], l: P[], gone?: string[]): E[]; spoke(lines: object[], letters: object[], me: string): string[]; sync(box: Box, rows: { sig: string; build(): Node1 }[]): number; hand(): Hand }
function fns(): Fns {
  const m = /\/\*PLAYERROWS\*\/([\s\S]*?)\/\*END PLAYERROWS\*\//.exec(html);
  assert.ok(m, 'PLAYERROWS block present');
  return new Function(`${m![1]}; return { rows: omwPlayerRows, spoke: omwSpokeNames, sync: omwRowsSync, hand: omwPanelHand };`)() as Fns;
}
class Node1 { at = new Map<string, string>(); constructor(readonly name: string) {}
  setAttribute(k: string, v: string) { this.at.set(k, v); } getAttribute(k: string) { return this.at.get(k) ?? null; } }
class Box { children: Node1[] = [];
  appendChild(n: Node1) { this.children.push(n); }
  replaceChild(n: Node1, old: Node1) { this.children[this.children.indexOf(old)] = n; }
  removeChild(n: Node1) { this.children.splice(this.children.indexOf(n), 1); } }
const names = (l: E[]) => l.map((e) => e.p.name).join(' ');
const world = (): P[] => Array.from({ length: 255 }, (_, i) => ({ id: i + 1, name: `P${String((i * 97) % 255).padStart(3, '0')}` }));

test('1709: all 255 others of a full world are in the Players tab, by name', { skip }, () => {
  const f = fns(), list = world();
  list[254]!.name = 'anna'; // the last one in, standing beside you
  const before = list.map((p) => p.id).join(), out = f.rows([], list);
  assert.equal(out.length, 255);
  assert.equal(out[0]!.p.name, 'anna', 'the case of a name does not matter');
  assert.ok(out.slice(1).every((e, i, a) => i === 0 || a[i - 1]!.p.name <= e.p.name), 'in order');
  assert.equal(list.map((p) => p.id).join(), before, 'the roster itself is left alone');
});

test('1710: nobody changes place while the list is open', { skip }, () => {
  const f = fns(), P = (...n: string[]): P[] => n.map((name, id) => ({ id, name }));
  let held = f.rows([], P('Cid', 'Ann', 'Bob'));
  assert.equal(names(held), 'Ann Bob Cid');
  held = f.rows(held, P('Cid', 'Bob', 'Aaron')); // Ann goes, Aaron comes
  assert.equal(names(held), 'Ann Bob Cid Aaron');
  assert.deepEqual(held.map((e) => e.here), [false, true, true, true], 'who left keeps the row, and can still be reported');
  held = f.rows(held, [{ id: 77, name: 'ANN' }, ...P('Cid', 'Bob', 'Aaron')]);
  assert.equal(names(held), 'ANN Bob Cid Aaron', 'back after a lost line, under a new number: the same row');
  assert.ok(held[0]!.here && held[0]!.p.id === 77);
  assert.equal(names(f.rows([], P('Cid', 'Bob', 'Aaron'))), 'Aaron Bob Cid', 'opened anew: in order');
  // Open for hours: those who left do not crowd out those who are here.
  let long = f.rows([], world());
  for (let k = 0; k < 40; k++) long = f.rows(long, world().map((p) => ({ id: p.id, name: `${k % 2}${p.name}` })));
  assert.ok(long.length <= 600 && long.filter((e) => e.here).length === 255, `${long.length} rows`);
});

test('1710: only the rows that changed are built', { skip }, () => {
  const f = fns(), box = new Box();
  const rows = (l: E[]) => l.map((e) => ({ sig: `${e.p.name}|${e.here}`, build: () => new Node1(e.p.name) }));
  let list = world(), held = f.rows([], list);
  assert.equal(f.sync(box, rows(held)), 255);
  const nodes = [...box.children];
  list = [...list.filter((p) => p.name !== 'P003'), { id: 900, name: 'A new one' }];
  held = f.rows(held, list);
  assert.equal(f.sync(box, rows(held)), 2);
  assert.equal(box.children.filter((n, i) => n === nodes[i]).length, 254, 'every other button is the one it was');
  assert.equal(f.sync(box, rows(held)), 0);
});

test('1710: nothing is drawn while a button is held, and a click just after a shift is not taken', { skip }, () => {
  const h = fns().hand();
  h.down(1000);
  assert.ok(h.held(1300));
  h.up();
  assert.ok(!h.held(1301));
  h.down(2000);
  assert.ok(!h.held(8000), 'a release that never came does not stop the panel for good');
  // Ann's button was at 40..60; a card came in above and Bob's is there now.
  h.changing([['Ann|Block', 0, 40, 100, 60], ['Bob|Block', 0, 60, 100, 80]], 9000);
  assert.ok(h.refuses(50, 50, 'Bob|Block', 9200), 'aimed at Ann, by mouse or by finger');
  assert.ok(!h.refuses(50, 50, 'Ann|Block', 9200), 'the same button is still there');
  assert.ok(h.refuses(50, 10, 'Eve|Join', 9200), 'a card that came in where there was no button');
  assert.ok(!h.refuses(50, 50, 'Bob|Block', 9500), 'half a second on it is a choice');
  h.changing([['Ann|Block', 0, 40, 100, 60]], 10_000);
  h.changing([['Bob|Block', 0, 40, 100, 60]], 10_100);
  assert.ok(h.refuses(50, 50, 'Bob|Block', 10_200), 'two changes in a row: the older one still counts');
  h.fresh();
  assert.ok(!h.refuses(50, 50, 'Eve|Block', 10_200), 'another tab was opened: nothing slid');
});

test('1710: the panel uses them', { skip }, () => {
  const at = html.indexOf('function renderSocial(force){'), body = html.slice(at, html.indexOf('FEATURE TOUR', at));
  assert.ok(/!force && hand\.held\(/.test(body) && /omwRowsSync\(rosterBox/.test(body) && /if \(!force\) hand\.changing\(buttonsNow\(\)/.test(body));
  assert.ok(/hand\.refuses\(/.test(html));
  assert.ok(/socialOpen = true; (?:omwPromptSeen\(\); )?rosterHeld = \[\]; hand\.fresh\(\);/.test(html) && /if \(t\[0\] === 'players'\) rosterHeld = \[\]; hand\.fresh\(\);/.test(html), 'in order again when opened');
});

test('2861: whoever said something and left before the list was opened is still in it, at the end', { skip }, () => {
  const f = fns(), P = (...n: string[]): P[] => n.map((name, id) => ({ id, name }));
  const said = [{ channel: 'world', from: 'Zed' }, { channel: 'whisper', from: 'Rude' }, { channel: 'whisper', from: 'Me', to: 'Cid' }, { channel: 'server', from: 'The server' },
    { channel: 'world', from: 'me' }, { channel: 'say', from: 'Bob' }, { channel: 'world', from: 'zed' }, {}];
  const gone = f.spoke(said, [{ from: 'Writer' }, { from: 'Cid', returned: true }], 'Me');
  assert.deepEqual(gone, ['zed', 'Bob', 'Rude', 'Writer'], 'newest first, everybody once');
  let held = f.rows([], P('Cid', 'Bob'), gone);
  assert.equal(names(held), 'Bob Cid zed Rude Writer');
  assert.deepEqual(held.map((e) => e.here), [true, true, false, false, false]);
  held = f.rows(held, P('Cid', 'Bob', 'Rude'));
  assert.equal(names(held), 'Bob Cid zed Rude Writer', 'back again: the same row');
  assert.ok(held[3]!.here);
  assert.equal(names(f.rows([], [], ['Rude'])), 'Rude', 'also with nobody else here');
});
