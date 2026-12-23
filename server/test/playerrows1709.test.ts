// Finding 1709: the Players tab is the only way to trade with, challenge, mute, block or report somebody,
// and it showed the first 100 who had joined. The page's own function, over a full world.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const PAGE = new URL('../../play/index.html', import.meta.url);
const skip = existsSync(PAGE) ? false : 'play/ not present (server-only image build)';
type Row = { id: number; name: string };

test('1709: all 255 others of a full world are in the Players tab, by name', { skip }, () => {
  const html = readFileSync(PAGE, 'utf8');
  const m = /\/\*PLAYERROWS\*\/([\s\S]*?)\/\*END PLAYERROWS\*\//.exec(html);
  assert.ok(m, 'PLAYERROWS block present');
  const rows = new Function(`${m![1]}; return omwPlayerRows;`)() as (l: Row[]) => Row[];
  const list = Array.from({ length: 255 }, (_, i) => ({ id: i + 1, name: `P${String((i * 97) % 255).padStart(3, '0')}` }));
  list[254]!.name = 'anna'; // the last one in, standing beside you
  const before = list.map((p) => p.id).join();
  const out = rows(list);
  assert.equal(out.length, 255);
  assert.equal(out[0]!.name, 'anna', 'the case of a name does not matter');
  assert.ok(out.slice(1).every((p, i, a) => i === 0 || a[i - 1]!.name <= p.name), 'in order');
  assert.equal(list.map((p) => p.id).join(), before, 'the roster itself is left alone');
  assert.ok(!/others\.slice\(0,/.test(html), 'and the tab draws them all');
});
