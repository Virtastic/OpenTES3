// OT3-1063 (finding 171): a shrine's open question (QuestionState 10/20) is never filed or replayed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
// @ts-ignore -- a plain .mjs tool, no types
import { menuLocals, menuLocalRefs } from '../tools/scan-quests.mjs';
import { ContentTable } from '../src/core/content-table';
import { memberReplay, withoutMenuWaits } from '../src/phase/viewmirror';

const SHRINE = `Begin shrineImperial
short button
short QuestionState
if ( OnActivate == 0 )
	if ( QuestionState == 0 )
		Return
	endif
endif
if ( QuestionState == 0 )
	MessageBox "Would you like to make a donation of %.0f and receive a blessing?" donation "Yes" "No"
	set QuestionState to 10
endif
if ( QuestionState == 10 )
	Set button to GetButtonPressed
	if ( button == 0 )
		MessageBox "What blessing do you ask for?" "Cure Disease" "Cure Blight"
		set QuestionState to 20
	elseif ( button == 1 )
		set QuestionState to 0
	endif
	Return
endif
if ( QuestionState == 20 )
	Set button to GetButtonPressed
	Set QuestionState to 0
endif
end`;

test('menuLocals: the shrine question states, not a doOnce', () => {
  assert.deepEqual(menuLocals(SHRINE), { questionstate: [10, 20] });
  const plant = 'short doOnce\nshort messageOn\nshort button\nif ( doOnce == 0 )\nMessageBox "Plant?" "Yes" "No"\nset messageOn to 1\nset doOnce to 1\nendif\nif ( messageOn == 1)\nset button to GetButtonPressed\nendif';
  assert.deepEqual(menuLocals(plant), { messageon: [1] });
});

test('menu-wait values are neither replayed nor kept by the content table', () => {
  const placed = new Map([['1:5', { id: 'furn_imp_altar_cure_01', cell: 'fort frostmoth, imperial cult shrine' }]]);
  const table = menuLocalRefs(placed, new Map([['shrineimperial', SHRINE]]), new Map([['shrineimperial', ['furn_imp_altar_cure_01']]]));
  const ct = ContentTable.defaults();
  ct.setMenuLocals(table);
  const ck = 'Fort Frostmoth, Imperial Cult Shrine';
  assert.equal(ct.isMenuWait(ck, '1:5', 'QuestionState', 10), true);
  assert.equal(ct.isMenuWait(ck, '1:5', 'QuestionState', 0), false);
  const stuck = { '1:5': { QuestionState: 10, other: 3 } };
  assert.deepEqual(withoutMenuWaits(ck, stuck, ct.isMenuWait.bind(ct)), { '1:5': { other: 3 } });
  const r = memberReplay({ [ck]: stuck }, () => new Set(['questionstate', 'other']), () => false, ct.isMenuWait.bind(ct));
  assert.deepEqual(r, { [ck]: { '1:5': { other: 3 } } });
});

test('retail: Fort Frostmoth altar and the temple shrines are found', { skip: !existsSync(process.env.OMW_MWDATA ? `${process.env.OMW_MWDATA}/Bloodmoon.esm` : '/nonexistent') }, async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs');
  const texts = new Map<string, string>();
  for (const f of ['Morrowind.esm', 'Bloodmoon.esm']) for (const rec of readRecords(`${process.env.OMW_MWDATA}/${f}`)) {
    if (rec.type === 'SCPT') texts.set((sub(rec, 'SCHD') as Buffer).toString('latin1', 0, 32).replace(/\0.*/s, '').toLowerCase(), zstr(sub(rec, 'SCTX')));
  }
  assert.deepEqual(menuLocals(texts.get('shrineimperial')), { questionstate: [10, 20] });
  assert.deepEqual(menuLocals(texts.get('shrinetemple')), { questionstate: [10, 20] });
});
