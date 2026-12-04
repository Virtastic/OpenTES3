// OT3-1063 (finding 154): where the engine puts a player who fell into the void in an interior.
// Scene::playerMoved resets them with World::findInteriorPosition, which (no ESM4 coc marker in
// retail) picks the destination of a load door that leads INTO the cell. This lists, for every
// retail interior, every such destination, so connection.ts can accept the reset's same-cell jump
// when it lands on one. Usage:
//   node tools/interior-entries.mjs <dir with Morrowind.esm, Tribunal.esm, Bloodmoon.esm> > src/core/interior-entries.json
import { readRecords, zstr } from './esm-reader.mjs';
const dir = process.argv[2];
const out = {};
for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(`${dir}/${f}`)) {
  if (r.type !== 'CELL') continue;
  let i = 0;
  for (; i < r.subs.length; i++) if (r.subs[i][0] === 'FRMR') break;
  let cur = null;
  const flush = () => {
    if (!cur || !cur.dest || !cur.dnam) return;
    const list = (out[cur.dnam] ??= []);
    const p = cur.dest.map((v) => Math.round(v));
    if (!list.some((q) => q[0] === p[0] && q[1] === p[1] && q[2] === p[2])) list.push(p);
  };
  for (; i < r.subs.length; i++) {
    const [s, d] = r.subs[i];
    if (s === 'FRMR') { flush(); cur = {}; continue; }
    if (!cur) continue;
    if (s === 'DODT') cur.dest = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)];
    if (s === 'DNAM') cur.dnam = zstr(d);
  }
  flush();
}
delete out['ToddTest'];
const keys = Object.keys(out).sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1);
process.stdout.write('{\n' + keys.map((k) => `${JSON.stringify(k)}:${JSON.stringify(out[k])}`).join(',\n') + '\n}\n');
