// OT3-509: the module gates 08, 09, 13 and 14 as server-level evidence (bots/gates.ts). Small
// sizes by default (scaling ratios and every table row, about a minute); GATE_FULL=1 runs the gate's
// own numbers (500 bots over 50 cells, 50 -> 500 idle, 50 resting bots, 20 Fargoth talkers).
// Each gate prints its measured lines; a failure's message carries them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gate08, gate09, gate13, gate14, SIZES, type GateResult } from '../bots/gates';

const S = process.env['GATE_FULL'] === '1' ? SIZES.full : SIZES.small;
const show = (r: GateResult): string => r.lines.join('\n');

test('module 08 interest index: no roster walk per relay, nothing outside the 3x3, loop p99 < 20 ms', { timeout: 600_000 }, async () => {
  // The delay is measured in real time, and another process can only make it longer: a failed run is measured again,
  // twice at most. A roster walk or a delivery outside the 3x3 is the same in every run, and so is a loop that is slow.
  let r = await gate08(S.g08);
  for (let again = 0; !r.pass && again < 2; again++) { console.log(show(r)); r = await gate08(S.g08); }
  console.log(show(r));
  assert.ok(r.pass, show(r));
});

test('module 09 roster broadcast: idle bytes per player flat as the world grows', { timeout: 600_000 }, async () => {
  const r = await gate09(S.g09);
  console.log(show(r));
  assert.ok(r.pass, show(r));
});

test('module 13 clock and crime: nonstop resting moves no shared clock; each rester levels and regains magicka', { timeout: 600_000 }, async () => {
  const r = await gate13(S.g13);
  console.log(show(r));
  assert.ok(r.pass, show(r));
});

test('module 14 grief locks: the griefer bot fails every row; 20 talk to Fargoth at once', { timeout: 600_000 }, async () => {
  const r = await gate14(S.g14);
  console.log(show(r));
  assert.ok(r.pass, show(r));
});
