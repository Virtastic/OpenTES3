// OT3-278 (false-positives F1): the retail load doors whose destination is in the SAME cell more
// than 1024 u away (trapdoors, Dwemer lifts). connection.ts accepts a same-cell jump that lands on
// one of these destinations right after a door activation. Usage:
//   node tools/same-cell-doors.mjs <dir with Morrowind.esm, Tribunal.esm, Bloodmoon.esm> > src/core/same-cell-doors.json
import { readRecords, zstr } from './esm-reader.mjs';
const dir = process.argv[2];
const out = {};
for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) for (const r of readRecords(`${dir}/${f}`)) {
  if (r.type !== 'CELL') continue;
  let cellName = '', interior = false, gx = 0, gy = 0, i = 0;
  for (; i < r.subs.length; i++) {
    const [s, d] = r.subs[i]; if (s === 'FRMR') break;
    if (s === 'NAME') cellName = zstr(d);
    if (s === 'DATA' && d.length >= 12) { interior = (d.readUInt32LE(0) & 1) === 1; gx = d.readInt32LE(4); gy = d.readInt32LE(8); }
  }
  const key = interior ? cellName : `${gx},${gy}`;
  let cur = null;
  const flush = () => {
    if (!cur || !cur.dest || !cur.pos) return;
    const same = interior ? (cur.dnam && cur.dnam.toLowerCase() === cellName.toLowerCase())
      : (!cur.dnam && Math.floor(cur.dest[0] / 8192) === gx && Math.floor(cur.dest[1] / 8192) === gy);
    if (!same || Math.hypot(cur.dest[0] - cur.pos[0], cur.dest[1] - cur.pos[1], cur.dest[2] - cur.pos[2]) <= 1024) return;
    (out[key] ??= []).push(cur.dest.map((v) => Math.round(v)));
  };
  for (; i < r.subs.length; i++) {
    const [s, d] = r.subs[i];
    if (s === 'FRMR') { flush(); cur = {}; continue; }
    if (!cur) continue;
    if (s === 'DODT') cur.dest = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)];
    if (s === 'DNAM') cur.dnam = zstr(d);
    if (s === 'DATA' && d.length === 24) cur.pos = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)];
  }
  flush();
}
delete out['ToddTest'];
process.stdout.write(JSON.stringify(out, null, 0).replace(/\],"/g, '],\n"') + '\n');
