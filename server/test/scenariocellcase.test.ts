// OT3-1010: A SCENARIO NEVER WAITS FOR AN INTERIOR BY ITS RECORD NAME ON THE PAGE'S CELL MIRROR.
// window.omw.state.cell is shared.cellKeyOf (global.lua puppetTick): "x,y" outdoors, the
// LOWER-CASED name indoors. s905 waited 300 s for `=== "Imperial Prison Ship"`, which can never
// be true (and s1000's chargen leg did the same until OT3-249). This reads every harness .mjs as
// text and flags a mirror comparison (=== / !==) that is not lower-cased on the mirror's side
// against a literal, or a same-file constant (NAME or NAME.prop), with an upper-case letter in it.
// Skips when the wasm-build tree is absent (the peer image's server/-only copy).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const DIRS = [WB, join(WB, 'mp-scenarios')];

/** Module-level string constants: `const A = '...'`, `const A = 'x', B = "y"`, and object
 *  literals on one line (`const P = { cell: '...' }` -> "P.cell"). */
export function stringConstsOf(src: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of src.matchAll(/^(?:export\s+)?(?:const|let)\s+([^\n]*)/gm)) {
    const line = m[1]!;
    const obj = /^([A-Za-z_$][\w$]*)\s*=\s*\{(.*)\}\s*;?\s*$/.exec(line);
    if (obj) {
      for (const p of obj[2]!.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(?:'([^']*)'|"([^"]*)")/g)) out.set(`${obj[1]}.${p[1]}`, p[2] ?? p[3]!);
      continue;
    }
    for (const d of line.matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*=\s*(?:'([^']*)'|"([^"]*)")\s*(?=[,;]|$)/g)) out.set(d[1]!, d[2] ?? d[3]!);
  }
  return out;
}

// The mirror, optionally wrapped as String(window.omw.state.cell||"") and lower-cased, then the
// operator and its right side: ${JSON.stringify(X)}, ' + JSON.stringify(X), or a quoted literal.
const CMP = /window\.omw\.state\.cell\b(?:\s*\|\|\s*(?:""|''))?\s*\)?(\.toLowerCase\(\))?\s*(===|!==)\s*(?:\$\{JSON\.stringify\(([\w$.]+)\)\}|['"`]\s*\+\s*JSON\.stringify\(([\w$.]+)\)|"(?!\s*\+)([^"]*)"|'(?!\s*\+)([^']*)')/g;

/** Every mirror comparison whose right side is a known name with an upper-case letter while the
 *  mirror side is not lower-cased: [{ line, value }]. */
export function caseBugsOf(src: string): { line: number; value: string }[] {
  const consts = stringConstsOf(src);
  const bad: { line: number; value: string }[] = [];
  src.split('\n').forEach((text, i) => {
    for (const m of text.matchAll(CMP)) {
      if (m[1]) continue; // lower-cased on the mirror's side
      const ref = m[3] ?? m[4];
      const value = ref !== undefined ? consts.get(ref) : (m[5] ?? m[6]);
      if (value !== undefined && /[A-Z]/.test(value)) bad.push({ line: i + 1, value });
    }
  });
  return bad;
}

test('caseBugsOf flags the old s905 wait and passes the lower-cased ones', () => {
  const old = "const SHIP = 'Imperial Prison Ship';\n"
    + 'await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SHIP)}`, 300_000, "on the ship");\n';
  assert.deepEqual(caseBugsOf(old), [{ line: 2, value: 'Imperial Prison Ship' }]);
  const fixed = "const SHIP = 'Imperial Prison Ship';\nconst SHIP_KEY = SHIP.toLowerCase();\n"
    + 'await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(SHIP_KEY)}`, 300_000, "on the ship");\n';
  assert.deepEqual(caseBugsOf(fixed), []);
  // literals, the ' + JSON.stringify form, object props, and exteriors (no letters) are all read
  assert.equal(caseBugsOf(`await a.waitFor('String(window.omw.state.cell||"") === "Balmora, Guild of Mages"', 1, 'x');`).length, 1);
  assert.equal(caseBugsOf("const S = \"Seyda Neen, Arrille's Tradehouse\", N = 'x';\nawait b.waitFor('String(window.omw.state.cell||\"\") !== ' + JSON.stringify(S), 1, 'x');").length, 1);
  assert.equal(caseBugsOf("const P = { cell: 'Addamasartus', outsideCell: '-1,-9' };\nw(`window.omw.state.cell === ${JSON.stringify(P.cell)}`);").length, 1);
  assert.equal(caseBugsOf("const P = { cell: 'Addamasartus', outsideCell: '-1,-9' };\nw(`window.omw.state.cell === ${JSON.stringify(P.outsideCell)}`);").length, 0);
  assert.equal(caseBugsOf('w(\'String(window.omw.state.cell||"") === "-2,-7"\');').length, 0);
  // a value read back from the mirror itself (not a constant) is not judged, nor is the
  // closing quote of a ' + JSON.stringify(<expression>) taken for a literal (s456)
  assert.equal(caseBugsOf("w('String(window.omw.state.cell||\"\") !== ' + JSON.stringify(await cellOf(b)), LONG, 'A never left');").length, 0);
  assert.equal(caseBugsOf('const inside = await cellOf(a);\nw(`String(window.omw.state.cell||"") === ${JSON.stringify(inside)}`);').length, 0);
});

test('OT3-1010: no harness scenario waits for an interior on the cell mirror by its record-case name', { skip: !existsSync(join(WB, 'mp-scenarios')) && 'no wasm-build tree' }, () => {
  const bad: string[] = [];
  let scanned = 0;
  for (const dir of DIRS) {
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.mjs'))) {
      scanned++;
      for (const b of caseBugsOf(readFileSync(join(dir, f), 'utf8'))) bad.push(`${f}:${b.line} compares the mirror with "${b.value}" (the mirror is lower case indoors)`);
    }
  }
  assert.ok(scanned > 100, `scanned ${scanned} harness modules`);
  assert.deepEqual(bad, []);
  const s905 = readFileSync(join(WB, 'mp-scenarios', 's905-boat-to-seyda-neen.mjs'), 'utf8');
  srcMatch(s905, /toLowerCase\(\) === \$\{JSON\.stringify\(SHIP_KEY\)\}/, 's905 waits for the ship by its lower-case key');
});
